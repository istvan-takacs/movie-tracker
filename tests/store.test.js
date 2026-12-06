// The store with a recording backend: writes apply locally first, the backend
// receives clean patches, and failures are reported without losing the change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store, clean, previewBackend } from '../js/store.js';

function recordingBackend({ fail = false } = {}) {
    const calls = [];
    const op = (name) => async (...args) => { calls.push([name, ...args]); if (fail) throw new Error('offline write refused'); };
    return {
        calls, mode: 'test', uid: 'u',
        async start(cb) { cb.onSettings({}); cb.onLoaded(); },
        write: op('write'), replace: op('replace'), remove: op('remove'), batch: op('batch'), writeSettings: op('writeSettings'),
    };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('clean drops undefined at every depth, arrays included (Firestore rejects it), but keeps null, which clears a field', () => {
    assert.deepEqual(clean({ a: undefined, b: null, c: { d: undefined, e: [1, undefined, { f: undefined }] } }), { b: null, c: { e: [1, {}] } });
});

test('save merges nested maps, replaces arrays, and null clears a field', async () => {
    const backend = recordingBackend();
    await store.attach(backend);
    await store.save('titles', 'movie_1', { status: 'watchlist', meta: { title: 'Heat', genres: ['Crime', 'Drama'], year: 1995 } });
    await store.save('titles', 'movie_1', { meta: { genres: ['Thriller'], nextEpisode: null }, status: null, extra: undefined });
    const doc = store.get('titles', 'movie_1');
    assert.equal(doc.key, 'movie_1');
    assert.equal(doc.meta.title, 'Heat', 'untouched nested fields survive');
    assert.deepEqual(doc.meta.genres, ['Thriller'], 'arrays are replaced, not merged');
    assert.equal(doc.status, null);
    assert.ok(!('extra' in doc));
    assert.deepEqual(backend.calls[1], ['write', 'titles', 'movie_1', { meta: { genres: ['Thriller'], nextEpisode: null }, status: null }], 'the backend gets the patch without undefined');
});

test('put replaces the whole document; put(null) and remove delete it', async () => {
    const backend = recordingBackend();
    await store.attach(backend);
    await store.save('titles', 'tv_2', { status: 'watched', rating: 8 });
    await store.put('titles', 'tv_2', { status: 'watchlist' });
    assert.deepEqual(store.get('titles', 'tv_2'), { status: 'watchlist', key: 'tv_2' });
    await store.put('titles', 'tv_2', null);
    assert.equal(store.get('titles', 'tv_2'), null);
    assert.deepEqual(backend.calls.map((c) => c[0]), ['write', 'replace', 'remove']);
});

test('batch applies merges, replacements and deletions together', async () => {
    const backend = recordingBackend();
    await store.attach(backend);
    await store.save('titles', 'a', { status: 'watchlist', meta: { title: 'A' } });
    await store.save('titles', 'b', { status: 'watched' });
    await store.batch([
        { collection: 'titles', key: 'a', patch: { meta: { year: 2001 } } },
        { collection: 'titles', key: 'b', remove: true },
        { collection: 'titles', key: 'c', doc: { status: 'passed', note: undefined } },
    ]);
    assert.deepEqual(store.get('titles', 'a').meta, { title: 'A', year: 2001 });
    assert.equal(store.get('titles', 'b'), null);
    assert.deepEqual(store.get('titles', 'c'), { status: 'passed', key: 'c' });
    assert.equal(backend.calls.at(-1)[0], 'batch');
});

test('many changes in one moment notify subscribers once', async () => {
    await store.attach(recordingBackend());
    await tick();
    let n = 0;
    const off = store.subscribe(() => n++);
    // no await between them: the same moment, as when one action makes several changes
    store.save('titles', 'x', { status: 'watchlist' });
    store.save('titles', 'y', { status: 'watchlist' });
    store.saveSettings({ region: 'GB' });
    await tick();
    off();
    assert.equal(n, 1);
});

test('a failed write is reported, and the change stays on screen (it is retried by Firestore)', async () => {
    await store.attach(recordingBackend({ fail: true }));
    const errors = [];
    const off = store.onError((e) => errors.push(e.message));
    const origError = console.error; console.error = () => {};
    try {
        await store.save('titles', 'z', { status: 'watchlist' });
        await tick();
    } finally { console.error = origError; off(); }
    assert.deepEqual(errors, ['offline write refused']);
    assert.equal(store.get('titles', 'z').status, 'watchlist');
});

test('saveSettingsConfirmed waits for the backend and rejects when it fails', async () => {
    await store.attach(recordingBackend({ fail: true }));
    await assert.rejects(store.saveSettingsConfirmed({ migratedAt: 'now' }), /refused/);
});

test('the preview backend works without localStorage (private mode) and merges like the store', async () => {
    const b = previewBackend();
    await store.attach(b);
    assert.equal(store.loaded, true);
    await store.save('titles', 'movie_9', { status: 'watchlist', meta: { title: 'Nine' } });
    await b.write('titles', 'movie_9', { meta: { year: 2009 } });
    await store.attach(b); // re-reading from the backend's own copy
    await tick();
    assert.deepEqual(store.get('titles', 'movie_9').meta, { title: 'Nine', year: 2009 });
});
