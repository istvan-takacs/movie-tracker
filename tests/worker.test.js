import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runReminders, localNow, createHandler } from '../worker/src/index.js';

async function rsaPem() {
    const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64');
    return `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----\n`;
}

const str = (v) => ({ stringValue: v });
const enc = (v) => (v == null ? { nullValue: null } : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } } : str(v));
const docOf = (path, data) => ({ name: `projects/p/databases/(default)/documents/${path}`, fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) });

function fakeFirestore(input) {
    const db = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    const writes = [];
    const fetchImpl = async (url, init = {}) => {
        if (url.startsWith('https://oauth2.googleapis.com/')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
        const path = decodeURIComponent(new URL(url).pathname.split('/documents/')[1]);
        if (init.method === 'PATCH' || init.method === 'DELETE') { writes.push([init.method, path, init.body ? JSON.parse(init.body) : null]); return new Response('{}'); }
        if (db[path] && !Array.isArray(db[path])) return new Response(JSON.stringify(docOf(path, db[path])));
        const list = Object.entries(db).filter(([k]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'));
        if (list.length) return new Response(JSON.stringify({ documents: list.map(([k, v]) => docOf(k, v)) }));
        return new Response('{}', { status: 404 });
    };
    return { fetchImpl, writes };
}

const db = {
    'pushSubscriptions/a': { uid: 'u1', endpoint: 'https://push.example/a', p256dh: 'x', auth: 'y', tz: 'Europe/London' },
    'pushSubscriptions/b': { uid: 'u1', endpoint: 'https://push.example/b', p256dh: 'x', auth: 'y', tz: 'America/New_York' },
    'pushSubscriptions/c': { uid: 'u1', endpoint: 'https://push.example/c', p256dh: 'x', auth: 'y', tz: 'Europe/London', lastSent: '2026-12-11' },
    'users/u1/meta/settings': { reminders: { day: true, week: true } },
    'users/u1/titles/movie_1': { status: 'watchlist', mediaType: 'movie', meta: { title: 'Kingfisher', cinemaDate: '2026-12-11' } },
    'users/u1/titles/movie_2': { status: 'watchlist', mediaType: 'movie', meta: { title: 'Low Tide', cinemaDate: '2026-12-18' } },
    'users/u1/titles/tv_9': { status: 'passed', mediaType: 'tv', meta: { title: 'Skipped', nextEpisode: { season: 4, episode: 1, airDate: '2026-12-11' } } },
};

test('local day and hour in a time zone', () => {
    assert.deepEqual(localNow(new Date('2026-12-11T09:30:00Z'), 'Europe/London'), { day: '2026-12-11', hour: 9 });
    assert.deepEqual(localNow(new Date('2026-12-11T09:30:00Z'), 'Not/AZone'), { day: '2026-12-11', hour: 9 });
});

test('the hourly run notifies devices where it is 9 in the morning, once a day', async () => {
    const { fetchImpl, writes } = fakeFirestore(db);
    const sent = [];
    const send = async (sub, msg) => { sent.push([sub.endpoint, msg.title, msg.url]); badges.push(msg.badge ?? null); return 201; };
    const badges = [];
    const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_SA_EMAIL: 'sa@p', FIREBASE_SA_KEY: await rsaPem(), APP_URL: 'https://app.test/' };
    const vapidKp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    env.VAPID_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', vapidKp.publicKey)).toString('base64url');
    env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', vapidKp.privateKey)).d;
    const r = await runReminders(env, { now: new Date('2026-12-11T09:05:00Z'), fetchImpl, send });
    assert.equal(r.checked, 3);
    assert.deepEqual(sent, [
        ['https://push.example/a', 'Kingfisher is in cinemas', 'https://app.test/#/title/movie_1'],
        ['https://push.example/a', 'In a week: Low Tide is in cinemas', 'https://app.test/#/title/movie_2'],
    ]);
    assert.deepEqual(writes.map(([m, p]) => [m, p]), [['PATCH', 'pushSubscriptions/a']]);
    assert.equal(writes[0][2].fields.lastSent.stringValue, '2026-12-11');
    assert.deepEqual(badges, [1, null], 'release day sets the icon number; the week-ahead note does not');
});

test('a subscription the push service has dropped is deleted', async () => {
    const { fetchImpl, writes } = fakeFirestore({ ...db, 'pushSubscriptions/b': undefined, 'pushSubscriptions/c': undefined });
    const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_SA_EMAIL: 'sa@p', FIREBASE_SA_KEY: await rsaPem() };
    const vapidKp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    env.VAPID_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', vapidKp.publicKey)).toString('base64url');
    env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', vapidKp.privateKey)).d;
    await runReminders(env, { now: new Date('2026-12-11T09:05:00Z'), fetchImpl, send: async () => 410 });
    assert.deepEqual(writes.map(([m, p]) => [m, p]), [['DELETE', 'pushSubscriptions/a']]);
});

test('calendar feed: unknown token is not found; known token serves the releases', async () => {
    const { fetchImpl } = fakeFirestore({ ...db, 'calendars/abcdefghijklmnopqrstuvwxyz0123456789': { uid: 'u1' } });
    const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_SA_EMAIL: 'sa@p', FIREBASE_SA_KEY: await rsaPem(), APP_URL: 'https://app.test/' };
    const handle = createHandler({ fetchImpl, now: () => Date.parse('2026-12-06T12:00:00Z') });
    assert.equal((await handle(new Request('https://w.test/cal/short.ics'), env)).status, 404);
    assert.equal((await handle(new Request('https://w.test/cal/zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz.ics'), env)).status, 404);
    const res = await handle(new Request('https://w.test/cal/abcdefghijklmnopqrstuvwxyz0123456789.ics'), env);
    const ics = await res.text();
    assert.equal(res.headers.get('content-type'), 'text/calendar; charset=utf-8');
    assert.match(ics, /SUMMARY:Kingfisher is in cinemas/);
    assert.doesNotMatch(ics, /Skipped/);
});

import { withFreshDates, needsFreshDates } from '../worker/src/freshDates.js';

test('release dates are refreshed from TMDB for titles whose dates still matter', async () => {
    const asked = [];
    const fetchImpl = async (url) => {
        asked.push(new URL(url).pathname);
        if (url.includes('/movie/1?')) {
            return new Response(JSON.stringify({ id: 1, title: 'Kingfisher', release_date: '2026-12-01', release_dates: { results: [{ iso_3166_1: 'GB', release_dates: [{ type: 3, release_date: '2026-12-18T00:00:00.000Z', certification: '15' }] }] } }));
        }
        return new Response('{}', { status: 404 });
    };
    const titles = [
        { key: 'movie_1', status: 'watchlist', mediaType: 'movie', meta: { title: 'Kingfisher', cinemaDate: '2026-12-11', releaseDate: '2026-12-11' } },
        { key: 'movie_2', status: 'watched', mediaType: 'movie', meta: { title: 'Old', releaseDate: '2001-01-01' } },
        { key: 'tv_3', status: 'watched', mediaType: 'tv', meta: { title: 'Gone', status: 'Ended' } },
        { key: 'tv_4', status: 'watchlist', mediaType: 'tv', meta: { title: 'Harbour', firstAirDate: '2027-03-01' } },
    ];
    assert.deepEqual(titles.map((t) => needsFreshDates(t, '2026-12-06')), [true, false, false, true]);
    const out = await withFreshDates({ TMDB_API_KEY: 'k' }, titles, { region: 'GB', today: '2026-12-06', fetchImpl });
    assert.deepEqual(asked.sort(), ['/3/movie/1', '/3/tv/4']);
    assert.equal(out[0].meta.cinemaDate, '2026-12-18', 'the moved cinema date wins');
    assert.equal(out[0].meta.title, 'Kingfisher');
    assert.equal(out[3].meta.firstAirDate, '2027-03-01', 'TMDB not answering keeps the saved date');
    assert.equal(await withFreshDates({}, titles, { today: '2026-12-06', fetchImpl }), titles, 'no key: unchanged');
});

// ─── Failures and the HTTP surface ───────────────────────────────────
async function testEnv() {
    const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_SA_EMAIL: 'sa@p', FIREBASE_SA_KEY: await rsaPem(), APP_URL: 'https://app.test/', ALLOWED_ORIGINS: 'https://app.test, http://localhost:8001' };
    const vapidKp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    env.VAPID_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', vapidKp.publicKey)).toString('base64url');
    env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', vapidKp.privateKey)).d;
    return env;
}

test('one device failing (push service unreachable) does not stop the others getting their reminder', async () => {
    const two = { ...db, 'pushSubscriptions/b': { ...db['pushSubscriptions/b'], tz: 'Europe/London' }, 'pushSubscriptions/c': undefined };
    const { fetchImpl, writes } = fakeFirestore(two);
    const sent = [];
    const send = async (sub) => { if (sub.endpoint.endsWith('/a')) throw new TypeError('fetch failed'); sent.push(sub.endpoint); return 201; };
    const origError = console.error; console.error = () => {};
    let r;
    try { r = await runReminders(await testEnv(), { now: new Date('2026-12-11T09:05:00Z'), fetchImpl, send }); } finally { console.error = origError; }
    assert.ok(sent.includes('https://push.example/b'), 'device b still gets its reminder');
    assert.deepEqual(writes.map(([m, p]) => [m, p]), [['PATCH', 'pushSubscriptions/b']], 'a is not marked as sent, so it is not skipped for good');
    assert.equal(r.failed, 1);
});

test('a device in an unknown time zone is treated as UTC rather than breaking the run', async () => {
    const { fetchImpl } = fakeFirestore({ ...db, 'pushSubscriptions/a': { ...db['pushSubscriptions/a'], tz: 'Mars/Olympus' }, 'pushSubscriptions/b': undefined, 'pushSubscriptions/c': undefined });
    const sent = [];
    await runReminders(await testEnv(), { now: new Date('2026-12-11T09:05:00Z'), fetchImpl, send: async (s) => { sent.push(s.endpoint); return 201; } });
    assert.ok(sent.length > 0);
});

test('no device due this hour means no Firestore reads beyond the subscriptions', async () => {
    const { fetchImpl } = fakeFirestore(db);
    let reads = 0;
    const counting = async (url, init) => { if (url.includes('/users/')) reads++; return fetchImpl(url, init); };
    const r = await runReminders(await testEnv(), { now: new Date('2026-12-11T03:00:00Z'), fetchImpl: counting, send: async () => 201 });
    assert.equal(r.sent, 0);
    assert.equal(reads, 0);
});

test('CORS: only the app itself may call the Worker from a browser', async () => {
    const handle = createHandler({ fetchImpl: async () => new Response('{}', { status: 404 }) });
    const env = await testEnv();
    const pre = (origin) => handle(new Request('https://w.test/push/test', { method: 'OPTIONS', headers: { origin } }), env);
    assert.equal((await pre('https://app.test')).headers.get('access-control-allow-origin'), 'https://app.test');
    assert.equal((await pre('http://localhost:8001')).headers.get('access-control-allow-origin'), 'http://localhost:8001');
    assert.equal((await pre('https://evil.example')).headers.get('access-control-allow-origin'), null);
});

test('the test notification needs a valid sign-in; without one it is refused with 401', async () => {
    const env = await testEnv();
    const handle = createHandler({ fetchImpl: async () => { throw new Error('must not be called'); }, verify: async (t) => { if (t !== 'good') throw new Error('bad_signature'); return 'u1'; } });
    const post = (headers) => handle(new Request('https://w.test/push/test', { method: 'POST', headers }), env);
    const none = await post({});
    assert.equal(none.status, 401);
    assert.equal((await post({ authorization: 'Bearer nope' })).status, 401);
    assert.equal((await post({ authorization: 'Basic good' })).status, 401, 'only Bearer tokens');
    assert.deepEqual(await none.json(), { error: 'unauthorized', reason: 'bad_signature' });
});

test('a signed-in test notification goes only to that person\'s devices', async () => {
    const pushed = [];
    const env = await testEnv();
    // real encryption needs real device keys
    const dev = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const p256dh = Buffer.from(await crypto.subtle.exportKey('raw', dev.publicKey)).toString('base64url');
    const auth = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
    const subs = Object.fromEntries(['a', 'b', 'c'].map((k) => [`pushSubscriptions/${k}`, { ...db[`pushSubscriptions/${k}`], p256dh, auth }]));
    const { fetchImpl: f2 } = fakeFirestore({ ...db, ...subs, 'pushSubscriptions/z': { ...subs['pushSubscriptions/a'], uid: 'someone-else', endpoint: 'https://push.example/z' } });
    const handle = createHandler({ fetchImpl: async (url, init) => (url.startsWith('https://push.example/') ? (pushed.push(url), new Response('', { status: 201 })) : f2(url, init)), verify: async () => 'u1' });
    const res = await handle(new Request('https://w.test/push/test', { method: 'POST', headers: { authorization: 'Bearer good' } }), env);
    assert.deepEqual(await res.json(), { sent: 3, devices: 3 });
    assert.deepEqual(pushed.sort(), ['https://push.example/a', 'https://push.example/b', 'https://push.example/c']);
});

test('calendar tokens that are too short, too long or have odd characters are not found, without reading Firestore', async () => {
    let reads = 0;
    const handle = createHandler({ fetchImpl: async () => { reads++; return new Response('{}', { status: 404 }); } });
    const env = await testEnv();
    for (const t of ['short', 'x'.repeat(65), `${'a'.repeat(40)}.ics`, `${'a'.repeat(40)}%2F..`]) {
        const res = await handle(new Request(`https://w.test/cal/${t}.ics`), env);
        assert.equal(res.status, 404, t);
    }
    assert.equal(reads, 0);
    assert.equal((await handle(new Request('https://w.test/nope'), env)).status, 404);
    assert.equal((await handle(new Request('https://w.test/push/test'), env)).status, 404, 'GET is not a route for the test notification');
});

test('a Firestore outage gives a 500 with a plain message, not a stack trace', async () => {
    const handle = createHandler({ fetchImpl: async (url) => (url.startsWith('https://oauth2') ? new Response(JSON.stringify({ access_token: 't', expires_in: 3600 })) : new Response('{}', { status: 503 })) });
    const origError = console.error; console.error = () => {};
    let res;
    try { res = await handle(new Request(`https://w.test/cal/${'a'.repeat(43)}.ics`), await testEnv()); } finally { console.error = origError; }
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'worker_error', message: 'Something went wrong on the server.' });
});

// ─── Cloudflare's 50 outgoing calls per request ──────────────────────
// fetch() and the Cache API share the budget; call 51 throws, as it does live.
function limited(input) {
    const { fetchImpl: firestore, writes } = fakeFirestore(input);
    const seen = { calls: 0, tmdb: [] };
    const spend = () => { if (++seen.calls > 50) throw new Error('Too many subrequests.'); };
    const fetchImpl = async (url, init) => {
        spend();
        if (!url.startsWith('https://api.themoviedb.org/')) return firestore(url, init);
        const id = Number(/movie\/(\d+)/.exec(url)[1]);
        seen.tmdb.push(id);
        return Response.json({ id, title: `Film ${id}`, release_date: '2026-12-20' });
    };
    const cache = { match: async () => { spend(); }, put: async () => { spend(); } };
    return { fetchImpl, cache, seen, writes, spend };
}
const bigList = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`users/u1/titles/movie_${i + 1}`, { status: 'watchlist', mediaType: 'movie', meta: { title: `Film ${i + 1}`, cinemaDate: i === n - 1 ? '2026-12-07' : '2027-03-01' } }]));

test('a long watchlist still gets its calendar within 50 outgoing calls', async () => {
    const token = 'a'.repeat(43);
    const { fetchImpl, cache, seen } = limited({ ...bigList(200), [`calendars/${token}`]: { uid: 'u1' }, 'users/u1/meta/settings': {} });
    const handle = createHandler({ fetchImpl, cache, now: () => Date.parse('2026-12-06T12:00:00Z') });
    const res = await handle(new Request(`https://w.test/cal/${token}.ics`), { ...(await testEnv()), TMDB_API_KEY: 'k' });
    assert.equal(res.status, 200);
    assert.equal((await res.text()).match(/BEGIN:VEVENT/g).length, 200, 'titles past the refresh cap are still in the calendar');
    assert.ok(seen.calls <= 50, `${seen.calls} calls`);
    assert.ok(seen.tmdb.includes(200), 'the title released soonest is refreshed, wherever it is in the list');
});

test('a calendar that cannot be cached is still served', async () => {
    const token = 'a'.repeat(43);
    const { fetchImpl } = limited({ ...bigList(2), [`calendars/${token}`]: { uid: 'u1' } });
    const cache = { match: async () => { throw new Error('no cache'); }, put: async () => { throw new Error('no cache'); } };
    const origWarn = console.warn; console.warn = () => {};
    let res;
    try { res = await createHandler({ fetchImpl, cache, now: () => Date.parse('2026-12-06T12:00:00Z') })(new Request(`https://w.test/cal/${token}.ics`), await testEnv()); } finally { console.warn = origWarn; }
    assert.equal(res.status, 200);
});

test('refreshing dates never uses up the calls needed to send reminders', async () => {
    const devices = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`pushSubscriptions/d${i}`, { uid: 'u1', endpoint: `https://push.example/${i}`, p256dh: 'x', auth: 'y', tz: 'Europe/London' }]));
    const list = { ...bigList(100), 'users/u1/titles/movie_500': { status: 'watchlist', mediaType: 'movie', meta: { title: 'Out today', cinemaDate: '2026-12-20' } } };
    const { fetchImpl, seen, writes, spend } = limited({ ...devices, ...list, 'users/u1/meta/settings': { reminders: { day: true, week: true } } });
    const r = await runReminders({ ...(await testEnv()), TMDB_API_KEY: 'k' }, { now: new Date('2026-12-20T09:05:00Z'), fetchImpl, send: async () => { spend(); return 201; } });
    assert.equal(r.failed, 0);
    assert.equal(writes.length, 10, 'every device is handled');
    assert.ok(seen.calls <= 50, `${seen.calls} calls`);
});
