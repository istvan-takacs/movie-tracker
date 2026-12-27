// Movie Tracker Worker: release reminders.
//
//   GET  /cal/:token.ics   subscribed calendar of release days (the token is the secret)
//   POST /push/test        sends a test notification to the caller's devices (Firebase ID token)
//   GET  /health           status check
//   cron, every hour       at 9 in the morning in each device's time zone, sends that
//                          day's (and optionally next week's) release notifications
//
// Secrets (wrangler secret put …): FIREBASE_SA_EMAIL, FIREBASE_SA_KEY, VAPID_PRIVATE_KEY.
// Vars (wrangler.toml): FIREBASE_PROJECT_ID, ALLOWED_ORIGINS, APP_URL, VAPID_PUBLIC_KEY, TMDB_API_KEY.

import { verifyIdToken } from './firebaseAuth.js';
import { getDoc, listDocs, setStrings, deleteDoc } from './firestore.js';
import { importVapidKey, sendPush } from './webpush.js';
import { upcomingReleases, reminderSettings, notificationFor } from '../../js/lib/reminders.js';
import { buildIcs, releaseEvent } from '../../js/lib/calendar.js';
import { addDays } from '../../js/lib/dates.js';
import { withFreshDates, MAX_TITLES } from './freshDates.js';

const TITLE_FIELDS = ['status', 'mediaType', 'meta.title', 'meta.status', 'meta.releaseDate', 'meta.cinemaDate', 'meta.digitalDate', 'meta.firstAirDate', 'meta.nextEpisode', 'progress'];
const MAX_SUBSCRIPTIONS = 500;
const SEND_HOUR = 9;
const MAX_CALLS = 50; // outgoing calls Cloudflare's free plan allows per request or cron run

function json(body, status = 200, headers = {}) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
}

function corsHeaders(origin, env) {
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!origin || !allowed.includes(origin)) return {};
    return { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, GET, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400', vary: 'Origin' };
}

async function sha256Hex(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "2026-12-06" and the hour (0 to 23) in a time zone. */
export function localNow(now, timeZone) {
    let tz = timeZone;
    try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); } catch { tz = 'UTC'; }
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
    return { day, hour };
}

/** A user's reminder settings and titles, with release dates refreshed from TMDB. */
async function userData(env, uid, io, { today, limit = MAX_TITLES } = {}) {
    const [settings, saved] = await Promise.all([
        getDoc(env, `users/${uid}/meta/settings`, io),
        listDocs(env, `users/${uid}/titles`, { ...io, fields: TITLE_FIELDS }),
    ]);
    const titles = await withFreshDates(env, saved.map((t) => ({ ...t, key: t.id })), { region: settings?.region || 'GB', today, fetchImpl: io.fetchImpl, limit });
    return { settings: settings || {}, titles };
}

const vapidFor = async (env) => ({ publicKey: env.VAPID_PUBLIC_KEY, key: await importVapidKey(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY), subject: env.APP_URL || 'https://github.com/' });

const titleUrl = (env, key) => `${env.APP_URL || ''}#/${key ? `title/${key}` : 'lists'}`;

/**
 * One hourly run. Every device whose local time is 9 in the morning, and that
 * has not been handled today, gets the day's notifications. `deps` are
 * injectable for tests.
 */
export async function runReminders(env, { now = new Date(), fetchImpl = fetch, send = sendPush } = {}) {
    const io = { fetchImpl, now: now.getTime() };
    const subs = (await listDocs(env, 'pushSubscriptions', io)).slice(0, MAX_SUBSCRIPTIONS);
    const due = subs.map((s) => ({ s, ...localNow(now, s.tz) })).filter((x) => x.hour === SEND_HOUR && x.s.lastSent !== x.day && x.s.uid && x.s.endpoint);
    if (!due.length) return { checked: subs.length, sent: 0, failed: 0 };
    const vapid = await vapidFor(env);
    const users = new Map();
    // each device needs up to 3 calls (two messages, one save) and each person 2 reads;
    // refreshing dates gets what is left, so it can never cost anyone their reminder
    const people = new Set(due.map((x) => x.s.uid)).size;
    const limit = Math.floor((MAX_CALLS - 4 - due.length * 3 - people * 2) / people);
    let sent = 0, failed = 0;
    for (const { s, day } of due) {
        // one device failing (push service down, a Firestore hiccup) must not stop the rest
        try {
            if (!users.has(s.uid)) users.set(s.uid, await userData(env, s.uid, io, { today: day, limit }).catch(() => null));
            const data = users.get(s.uid);
            if (!data) { failed++; continue; }
            const prefs = reminderSettings(data.settings);
            const soon = upcomingReleases(data.titles, { kinds: prefs.kinds, from: day, days: 7 });
            const messages = [];
            const today = soon.filter((r) => r.date === day);
            // the app icon shows how many titles are out today
            if (prefs.day && today.length) messages.push({ ...notificationFor(today), badge: today.length });
            if (prefs.week) messages.push(notificationFor(soon.filter((r) => r.date === addDays(day, 7)), { weekAhead: true }));
            let gone = false;
            for (const m of messages.filter(Boolean)) {
                const status = await send(s, { title: m.title, body: m.body, url: titleUrl(env, m.key), tag: `${day}-${m.key || 'many'}`, ...(m.badge ? { badge: m.badge } : {}) }, vapid, { fetchImpl, now: now.getTime() });
                if (status === 404 || status === 410) { gone = true; break; }
                if (status >= 200 && status < 300) sent++;
            }
            if (gone) await deleteDoc(env, `pushSubscriptions/${s.id}`, io);
            else await setStrings(env, `pushSubscriptions/${s.id}`, { lastSent: day }, io);
        } catch (e) {
            // not marked as sent: the next hourly run has moved past 9, so this device simply misses today
            failed++;
            console.error('reminder_failed', s.id, e?.message || e);
        }
    }
    return { checked: subs.length, sent, failed };
}

export function createHandler({ cache = null, fetchImpl = fetch, now = () => Date.now(), verify = verifyIdToken } = {}) {
    async function handleCalendar(env, token) {
        if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) return new Response('Not found', { status: 404 });
        const cacheKey = new Request(`https://cache.movie-tracker/cal/${await sha256Hex(token)}`);
        if (cache) { const hit = await cache.match(cacheKey).catch(() => null); if (hit) return hit; }
        const io = { fetchImpl, now: now() };
        const ref = await getDoc(env, `calendars/${token}`, io);
        if (!ref?.uid) return new Response('Not found', { status: 404 });
        const today = new Date(now()).toISOString().slice(0, 10);
        const { settings, titles } = await userData(env, ref.uid, io, { today });
        const releases = upcomingReleases(titles, { kinds: reminderSettings(settings).kinds, from: addDays(today, -30), days: 30 + 365 });
        const ics = buildIcs(releases.map((r) => releaseEvent(r, { appUrl: env.APP_URL || '' })), { now: new Date(now()) });
        const response = new Response(ics, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'max-age=300', 'content-disposition': 'inline; filename="releases.ics"' } });
        // caching is a bonus: failing to save must not lose the calendar
        if (cache) await cache.put(cacheKey, response.clone()).catch((e) => console.warn('calendar_cache', e?.message));
        return response;
    }

    async function handleTest(request, env, cors) {
        const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '')?.[1];
        let uid;
        try { uid = await verify(token, { projectId: env.FIREBASE_PROJECT_ID }); } catch (e) { return json({ error: 'unauthorized', reason: e.message }, 401, cors); }
        const io = { fetchImpl, now: now() };
        const mine = (await listDocs(env, 'pushSubscriptions', io)).filter((s) => s.uid === uid);
        if (!mine.length) return json({ sent: 0, devices: 0 }, 200, cors);
        const vapid = await vapidFor(env);
        let sent = 0;
        for (const s of mine) {
            const status = await sendPush(s, { title: 'Test notification', body: 'Release reminders will look like this.', url: titleUrl(env, null), tag: 'test' }, vapid, { fetchImpl, now: now() });
            if (status === 404 || status === 410) await deleteDoc(env, `pushSubscriptions/${s.id}`, io);
            else if (status >= 200 && status < 300) sent++;
        }
        return json({ sent, devices: mine.length }, 200, cors);
    }

    return async function handle(request, env) {
        const url = new URL(request.url);
        const cors = corsHeaders(request.headers.get('origin'), env);
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        try {
            const cal = /^\/cal\/([^/]+)\.ics$/.exec(url.pathname);
            if (cal && request.method === 'GET') return await handleCalendar(env, cal[1]);
            if (url.pathname === '/push/test' && request.method === 'POST') return await handleTest(request, env, cors);
            if (url.pathname === '/health') return json({ ok: true, calendar: !!env.FIREBASE_SA_KEY, notifications: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) }, 200, cors);
            return json({ error: 'not_found' }, 404, cors);
        } catch (e) {
            console.error('worker_error', e);
            return json({ error: 'worker_error', message: 'Something went wrong on the server.' }, 500, cors);
        }
    };
}

export default {
    fetch(request, env, ctx) {
        return createHandler({ cache: caches.default })(request, env, ctx);
    },
    scheduled(event, env, ctx) {
        ctx.waitUntil(runReminders(env, { now: new Date(event.scheduledTime) }).then((r) => console.log('reminders', JSON.stringify(r))).catch((e) => console.error('reminders_failed', e)));
    },
};
