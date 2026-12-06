// Every user-facing change, run through the real store (preview backend, kept
// in memory under Node) and the real api.js. Only the toast element and
// fetch() are stand-ins. Undo is checked through ui.js's own lastUndo.
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// ─── A toast host, enough for ui.toast() ─────────────────────────────
function fakeEl() {
    return { innerHTML: '', hidden: true, style: {}, classList: { add() {}, remove() {}, toggle() {} }, querySelector: () => fakeEl(), setPointerCapture() {} };
}
const toastHost = fakeEl();
globalThis.document = { addEventListener() {}, getElementById: (id) => (id === 'toast' ? toastHost : null), createElement: () => ({ click() {} }) };
globalThis.requestAnimationFrame = (fn) => fn();
mock.timers.enable({ apis: ['setTimeout'] }); // toasts hide after 6 seconds; don't wait for them

const { store, previewBackend } = await import('../js/store.js');
const actions = await import('../js/actions.js');
const { lastUndo, runLastUndo } = await import('../js/ui.js');

const lastToast = () => toastHost.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const film = (id, extra = {}) => ({ key: `movie_${id}`, tmdbId: id, mediaType: 'movie', title: `Film ${id}`, releaseDate: '2026-01-01', ...extra });
const series = (id, extra = {}) => ({ key: `tv_${id}`, tmdbId: id, mediaType: 'tv', title: `Series ${id}`, seasons: [{ season: 1, episodes: 2 }, { season: 2, episodes: 3 }], ...extra });
const doc = (key) => store.get('titles', key);

beforeEach(async () => {
    await store.attach(previewBackend()); // a fresh, empty library for every test
    Object.assign(lastUndo, { message: null, run: null, at: 0 });
});

test('adding to the watchlist, then Undo, leaves no trace of a title that was new', async () => {
    actions.addToWatchlist(film(1));
    assert.equal(doc('movie_1').status, 'watchlist');
    assert.ok(doc('movie_1').addedAt);
    assert.equal(lastToast(), 'Added to watchlist: Film 1. Undo');
    assert.equal(await runLastUndo(), true);
    assert.equal(doc('movie_1'), null);
});

test('a series added to the watchlist says new seasons will be announced', () => {
    actions.addToWatchlist(series(2));
    assert.match(lastToast(), /We will tell you about new seasons/);
});

test('Undo restores only what the change touched: a watched film put back on the watchlist stays watched', async () => {
    actions.logWatch(film(3), { watchedAt: '2025-05-01', rating: 8 });
    const addedAt = doc('movie_3').addedAt;
    actions.addToWatchlist(film(3));
    assert.equal(doc('movie_3').status, 'watchlist');
    await runLastUndo();
    assert.equal(doc('movie_3').status, 'watched');
    assert.equal(doc('movie_3').addedAt, addedAt);
    assert.equal(doc('movie_3').watches.length, 1, 'the watch is untouched');
});

test('taking a title off the watchlist: back to watched if you watched it, otherwise no status', () => {
    actions.addToWatchlist(film(4));
    actions.removeFromWatchlist(film(4));
    assert.equal(doc('movie_4').status, null);
    actions.logWatch(film(5), { watchedAt: '2025-01-01' });
    actions.addToWatchlist(film(5));
    actions.removeFromWatchlist(film(5));
    assert.equal(doc('movie_5').status, 'watched');
});

test('passing hides a title for good, quietly when asked; restoring brings it back to Discover', () => {
    actions.pass(series(6), { quiet: true });
    assert.equal(doc('tv_6').status, 'passed');
    toastHost.innerHTML = '';
    actions.pass(series(7));
    assert.match(lastToast(), /You will not see later seasons either/);
    actions.restore(series(7));
    assert.equal(doc('tv_7').status, null);
});

test('logging a watch: takes it off the watchlist, keeps the rating, and says what was saved', () => {
    actions.addToWatchlist(film(8));
    actions.logWatch(film(8), { watchedAt: '2025-03-14', rating: 9, note: '  great  ' });
    const d = doc('movie_8');
    assert.equal(d.status, 'watched');
    assert.equal(d.rating, 9);
    assert.equal(d.watches[0].note, 'great');
    assert.equal(lastToast(), 'Saved: Film 8, watched Friday 14 March 2025, rated 9 out of 10. Undo');
});

test('a second watch without a rating keeps the earlier rating; a blank note is stored as nothing', () => {
    actions.logWatch(film(9), { watchedAt: '2025-01-01', rating: 7 });
    actions.logWatch(film(9), { watchedAt: '2026-01-01', note: '   ', rewatch: true });
    assert.equal(doc('movie_9').rating, 7);
    assert.equal(doc('movie_9').watches[1].note, null);
    assert.equal(doc('movie_9').watches.length, 2);
});

test('finishing a series records the day; a rewatch does not move it', () => {
    actions.logWatch(series(10), { watchedAt: '2026-02-01' });
    assert.equal(doc('tv_10').finishedAt, '2026-02-01');
    actions.logWatch(series(10), { watchedAt: '2026-06-01', rewatch: true });
    assert.equal(doc('tv_10').finishedAt, '2026-02-01');
});

test('deleting a watch: the rating falls back to the latest rated watch; no watches left means no status', () => {
    actions.logWatch(film(11), { watchedAt: '2024-01-01', rating: 6 });
    actions.logWatch(film(11), { watchedAt: '2025-01-01', rating: 9 });
    const [older, newer] = doc('movie_11').watches;
    assert.notEqual(older.id, newer.id, 'two watches logged in the same moment still have their own ids');
    actions.deleteWatch(film(11), newer.id);
    assert.equal(doc('movie_11').rating, 6);
    actions.deleteWatch(film(11), older.id);
    assert.equal(doc('movie_11').rating, null);
    assert.equal(doc('movie_11').status, null);
});

test('deleting the only watch of a title on the watchlist keeps it on the watchlist', () => {
    actions.logWatch(film(12), { watchedAt: '2024-01-01' });
    actions.addToWatchlist(film(12));
    actions.deleteWatch(film(12), doc('movie_12').watches[0].id);
    assert.equal(doc('movie_12').status, 'watchlist');
});

test('series progress: marking an episode follows the series, and the next episode crosses into the next season', () => {
    actions.markNextEpisode(series(13));
    assert.deepEqual(doc('tv_13').progress, { season: 1, episode: 1 });
    assert.equal(doc('tv_13').status, 'watchlist');
    actions.markNextEpisode(series(13));
    actions.markNextEpisode(series(13));
    assert.deepEqual(doc('tv_13').progress, { season: 2, episode: 1 });
    assert.equal(lastToast(), 'Season 2, episode 1 marked as watched. Undo');
});

test('marking progress on a passed series brings it back to the watchlist (you are clearly watching it)', () => {
    actions.pass(series(14), { quiet: true });
    actions.setProgress(series(14), { season: 1, episode: 2 });
    assert.equal(doc('tv_14').status, 'watchlist');
});

test('the last episode of the last season has no next episode, so nothing changes', () => {
    actions.setProgress(series(15), { season: 2, episode: 3 }, { quiet: true });
    const before = doc('tv_15').progressAt;
    actions.markNextEpisode(series(15));
    assert.equal(doc('tv_15').progressAt, before);
});

test('signing in to an account that has lists: titles from this phone fill gaps, never overwrite', () => {
    actions.addToWatchlist(film(16), { quiet: true });
    actions.logWatch(film(17), { watchedAt: '2025-01-01', rating: 8 });
    const n = actions.importTitles([
        { key: 'movie_16', status: 'watched', watches: [{ id: 'p', watchedAt: '2025-02-02' }] }, // watched beats watchlist
        { key: 'movie_17', status: 'watchlist' }, // already watched: kept as it is
        { key: 'movie_18', status: 'passed' }, // new here
    ]);
    assert.equal(n, 2);
    assert.equal(doc('movie_16').status, 'watched');
    assert.equal(doc('movie_17').status, 'watched');
    assert.equal(doc('movie_17').rating, 8);
    assert.equal(doc('movie_18').status, 'passed');
});

test('the export file leaves out the private calendar link', async () => {
    await store.saveSettings({ region: 'GB', calendarToken: 'secret-token-that-must-not-leak-0123456789' });
    actions.addToWatchlist(film(19), { quiet: true });
    let blob = null;
    const realBlob = globalThis.Blob;
    globalThis.Blob = class extends realBlob { constructor(parts, opts) { super(parts, opts); blob = this; } };
    const realUrl = URL.createObjectURL;
    URL.createObjectURL = () => 'blob:test';
    try { actions.exportAll(); } finally { globalThis.Blob = realBlob; URL.createObjectURL = realUrl; }
    const data = JSON.parse(await blob.text());
    assert.equal(data.settings.region, 'GB');
    assert.ok(!('calendarToken' in data.settings));
    assert.ok(!JSON.stringify(data).includes('secret-token'));
    assert.equal(data.titles.length, 1);
});

// ─── Pull to refresh (refreshFollowed) against a fake TMDB ───────────
function fakeTmdb(routes) {
    const asked = [];
    globalThis.fetch = async (url) => {
        const path = new URL(url).pathname.replace('/3', '');
        asked.push(path);
        const r = routes[path];
        if (r === 'network') throw new TypeError('fetch failed');
        if (typeof r === 'number') return new Response('{}', { status: r });
        if (!r) return new Response('{}', { status: 404 });
        return new Response(JSON.stringify(typeof r === 'function' ? r() : r));
    };
    return asked;
}
const movieJson = (id, date) => ({ id, title: `Film ${id}`, release_date: date, release_dates: { results: [{ iso_3166_1: 'GB', release_dates: [{ type: 3, release_date: `${date}T00:00:00.000Z` }] }] } });

test('pull to refresh asks about followed titles only, and counts moved dates', async () => {
    await store.saveSettings({ region: 'GB' });
    actions.addToWatchlist(film(101, { releaseDate: '2026-12-11', providersRegion: 'GB' }), { quiet: true });
    store.save('titles', 'movie_101', { meta: { providersRegion: 'GB' } });
    actions.logWatch(film(102), { watchedAt: '2025-01-01' });       // watched film: not followed
    actions.pass(series(103), { quiet: true });                      // passed series: never asked about
    actions.setProgress(series(104), { season: 1, episode: 1 }, { quiet: true }); // a series you watch
    const asked = fakeTmdb({
        '/movie/101': movieJson(101, '2027-02-05'),
        '/tv/104': { id: 104, name: 'Series 104', first_air_date: '2020-01-01', seasons: [] },
    });
    const r = await actions.refreshFollowed();
    assert.deepEqual(asked.sort(), ['/movie/101', '/tv/104']);
    assert.deepEqual(r, { checked: 2, moved: 1, failed: 0, offline: false, total: 2 });
    assert.deepEqual(doc('movie_101').dateChange && [doc('movie_101').dateChange.from, doc('movie_101').dateChange.to], ['2026-12-11', '2027-02-05']);
    assert.equal(doc('movie_101').meta.releaseDate, '2027-02-05');
});

test('pull to refresh skips the cache: pulling twice asks TMDB twice', async () => {
    actions.addToWatchlist(film(111), { quiet: true });
    const asked = fakeTmdb({ '/movie/111': movieJson(111, '2026-05-01') });
    await actions.refreshFollowed();
    await actions.refreshFollowed();
    assert.equal(asked.length, 2);
});

test('when TMDB fails during a pull, saved details are kept as they were (a stale copy is not passed off as fresh)', async () => {
    actions.addToWatchlist(film(121), { quiet: true });
    fakeTmdb({ '/movie/121': movieJson(121, '2026-07-01') });
    await actions.refreshFollowed();
    const fetchedAt = doc('movie_121').metaFetchedAt;
    fakeTmdb({ '/movie/121': 503 });
    const r = await actions.refreshFollowed();
    assert.deepEqual(r, { checked: 0, moved: 0, failed: 1, offline: false, total: 1 });
    assert.equal(doc('movie_121').metaFetchedAt, fetchedAt);
    assert.equal(doc('movie_121').meta.releaseDate, '2026-07-01');
});

test('offline during a pull is reported as offline', async () => {
    actions.addToWatchlist(film(131), { quiet: true });
    fakeTmdb({ '/movie/131': 'network' });
    const r = await actions.refreshFollowed();
    assert.equal(r.offline, true);
    assert.equal(r.checked, 0);
});

test('pulling with nothing followed asks nothing', async () => {
    const asked = fakeTmdb({});
    assert.deepEqual(await actions.refreshFollowed(), { checked: 0, moved: 0, failed: 0, offline: false, total: 0 });
    assert.equal(asked.length, 0);
});
