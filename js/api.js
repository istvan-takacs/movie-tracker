// TMDB and OMDb through one fetch helper: timeouts, error types, at most 6
// requests at once, in-flight sharing, and a cache in memory and IndexedDB that
// returns a stale copy when the network fails. One appended request fetches
// everything a title needs (the first version made 5 or 6 per card).

import { tmdbApiKey, omdbApiKey } from './config.js';
import { persistentCache } from './cache.js';
import { fromListItem, fromDetails, fromSeason, fromOmdb } from './lib/normalize.js';
import { isoDay, addDays } from './lib/dates.js';
import { newSeriesWindow } from './lib/titles.js';

const TMDB = 'https://api.themoviedb.org/3';
const HOUR = 3600000, DAY = 24 * HOUR;

// ─── Source status, shown as a banner instead of failing silently ─────
let status = 'unknown'; // unknown | ok | offline | down
const statusListeners = new Set();
export const sourceStatus = () => status;
export function onSourceStatus(fn) { statusListeners.add(fn); return () => statusListeners.delete(fn); }
function setStatus(s) {
    if (s === status) return;
    status = s;
    for (const fn of statusListeners) fn(s);
}

export class ApiError extends Error {
    constructor(kind, message, httpStatus) { super(message); this.kind = kind; this.httpStatus = httpStatus; }
}

// ─── Concurrency limit ───────────────────────────────────────────────
const MAX_ACTIVE = 6;
let active = 0;
const waiting = [];
async function slot(fn) {
    if (active >= MAX_ACTIVE) await new Promise((r) => waiting.push(r));
    active++;
    try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

async function fetchJson(url, { timeout = 12000 } = {}) {
    return slot(async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeout);
        try {
            let res;
            try { res = await fetch(url, { signal: ctrl.signal }); } catch (e) {
                throw new ApiError('network', navigator.onLine === false ? 'You are offline' : 'The request did not finish');
            }
            if (res.status === 429) throw new ApiError('rate_limited', 'Too many requests', 429);
            if (!res.ok) throw new ApiError(res.status >= 500 ? 'down' : 'http', `Request failed (${res.status})`, res.status);
            return await res.json();
        } finally { clearTimeout(timer); }
    });
}

// ─── Cache ───────────────────────────────────────────────────────────
const memory = new Map();
const inflight = new Map();

/** Fresh for `ttl`, kept (and served when offline) for `keep`. `force` asks again even when fresh. */
async function cached(key, ttl, fn, { keep = 30 * DAY, force = false } = {}) {
    const now = Date.now();
    let entry = memory.get(key);
    if (!entry) { entry = await persistentCache.get(key); if (entry) memory.set(key, entry); }
    if (entry && entry.freshUntil > now && !force) return entry.value;
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
        try {
            const value = await fn();
            const fresh = { value, freshUntil: Date.now() + ttl, keepUntil: Date.now() + keep };
            memory.set(key, fresh);
            persistentCache.set(key, fresh);
            setStatus('ok');
            return value;
        } catch (e) {
            if (e instanceof ApiError) setStatus(e.kind === 'network' ? 'offline' : e.kind === 'http' ? status : 'down');
            if (entry && !force && e instanceof ApiError && e.kind !== 'http') return entry.value; // stale beats nothing (a forced refresh says it failed)
            throw e;
        } finally { inflight.delete(key); }
    })();
    inflight.set(key, p);
    return p;
}

export async function clearCaches() {
    memory.clear();
    await persistentCache.clear();
}
export const pruneCache = () => persistentCache.prune();

function tmdbUrl(path, params = {}) {
    const u = new URL(TMDB + path);
    u.searchParams.set('api_key', tmdbApiKey);
    u.searchParams.set('language', 'en-GB');
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
    return u.href;
}
const tmdb = (path, params, ttl, opts) => cached(`tmdb:${path}?${new URLSearchParams(params)}`, ttl, () => fetchJson(tmdbUrl(path, params)), opts);

// ─── Discover ────────────────────────────────────────────────────────
const SORTS = {
    anticipated: { movie: 'popularity.desc', tv: 'popularity.desc' },
    date: { movie: 'primary_release_date.asc', tv: 'first_air_date.asc' },
    rated: { movie: 'vote_average.desc', tv: 'vote_average.desc' },
};

/**
 * One page of a Discover source. kind: cinema | streaming | series | seasons.
 * Returns { items, totalPages }.
 */
export async function discoverPage(kind, page, { region = 'GB', sort = 'anticipated', now = new Date() } = {}) {
    const today = isoDay(now);
    const s = SORTS[sort] || SORTS.anticipated;
    const rated = sort === 'rated' ? { 'vote_count.gte': 50 } : {};
    let data, mediaType = 'movie';
    if (kind === 'cinema') {
        data = await tmdb('/discover/movie', { region, with_release_type: '2|3', 'release_date.gte': addDays(today, -30), 'release_date.lte': addDays(today, 183), sort_by: s.movie, page, ...rated }, 6 * HOUR);
    } else if (kind === 'streaming') {
        data = await tmdb('/discover/movie', { region, watch_region: region, with_release_type: 4, with_watch_monetization_types: 'flatrate', 'release_date.gte': addDays(today, -90), 'release_date.lte': addDays(today, 90), sort_by: s.movie, page, ...rated }, 6 * HOUR);
    } else if (kind === 'series') {
        mediaType = 'tv';
        const w = newSeriesWindow(now);
        data = await tmdb('/discover/tv', { 'first_air_date.gte': w.from, 'first_air_date.lte': w.to, without_genres: '10763,10767', sort_by: s.tv, page, ...rated }, 6 * HOUR);
    } else if (kind === 'seasons') {
        mediaType = 'tv';
        data = await tmdb('/tv/on_the_air', { page }, 6 * HOUR);
    } else throw new Error(`Unknown kind ${kind}`);
    return { items: (data.results || []).map((r) => fromListItem(r, mediaType)).filter(Boolean), totalPages: Math.min(data.total_pages || 1, 500) };
}

export async function search(query, page = 1) {
    const q = query.trim();
    if (!q) return { items: [], total: 0 };
    const data = await cached(`tmdb:search:${q.toLowerCase()}:${page}`, DAY, () => fetchJson(tmdbUrl('/search/multi', { query: q, page, include_adult: 'false' })));
    const items = (data.results || []).filter((r) => r.media_type === 'movie' || r.media_type === 'tv').map((r) => fromListItem(r)).filter(Boolean);
    return { items, total: data.total_results || items.length, totalPages: data.total_pages || 1 };
}

/** What people are watching this week, films and series together (the empty Search screen). */
export async function trending() {
    const data = await tmdb('/trending/all/week', {}, 6 * HOUR);
    return (data.results || []).filter((r) => r.media_type === 'movie' || r.media_type === 'tv').map((r) => fromListItem(r)).filter(Boolean);
}

/** Everything about one title in one request. `fresh` skips the day-long cache (pull to refresh). */
export async function details(mediaType, id, region = 'GB', { fresh = false } = {}) {
    const append = mediaType === 'tv'
        ? 'aggregate_credits,videos,content_ratings,watch/providers,external_ids'
        : 'credits,videos,release_dates,watch/providers,external_ids';
    const raw = await tmdb(`/${mediaType === 'tv' ? 'tv' : 'movie'}/${id}`, { append_to_response: append }, DAY, { force: fresh });
    return fromDetails(raw, mediaType, region);
}

export async function season(id, n) {
    return fromSeason(await tmdb(`/tv/${id}/season/${n}`, {}, DAY));
}

/** Streaming services available in a country, most popular first. */
export async function providerList(region = 'GB') {
    const [movie, tv] = await Promise.all([
        tmdb('/watch/providers/movie', { watch_region: region }, 7 * DAY),
        tmdb('/watch/providers/tv', { watch_region: region }, 7 * DAY),
    ]);
    const byId = new Map();
    for (const p of [...(movie.results || []), ...(tv.results || [])]) {
        const prio = p.display_priorities?.[region] ?? p.display_priority ?? 999;
        const have = byId.get(p.provider_id);
        if (!have || prio < have.priority) byId.set(p.provider_id, { id: p.provider_id, name: p.provider_name, logoPath: p.logo_path, priority: prio });
    }
    return [...byId.values()].sort((a, b) => a.priority - b.priority);
}

// ─── OMDb (IMDb and Rotten Tomatoes): 1,000 requests a day ──────────
let omdbLimitedUntil = 0;
export async function omdb(imdbId) {
    if (!imdbId || !omdbApiKey || Date.now() < omdbLimitedUntil) return null;
    try {
        return await cached(`omdb:${imdbId}`, 7 * DAY, async () => {
            const raw = await fetchJson(`https://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${omdbApiKey}`);
            if (raw?.Error && /limit/i.test(raw.Error)) { omdbLimitedUntil = Date.now() + 6 * HOUR; throw new ApiError('rate_limited', raw.Error); }
            return fromOmdb(raw);
        }, { keep: 60 * DAY });
    } catch { return null; }
}

export const youtubeUrl = (key) => `https://www.youtube.com/watch?v=${encodeURIComponent(key)}`;
export const imdbUrl = (id) => `https://www.imdb.com/title/${encodeURIComponent(id)}/`;
export const tmdbPageUrl = (mediaType, id) => `https://www.themoviedb.org/${mediaType === 'tv' ? 'tv' : 'movie'}/${id}`;
