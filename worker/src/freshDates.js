// Up-to-date release dates for the calendar and notifications, straight from
// TMDB, so reminders stay right even when the app has not been opened for a
// while. Only read: nothing is written back to your lists (the app refreshes
// its own copy when it opens).

import { fromDetails, parseKey } from '../../js/lib/normalize.js';
import { addDays } from '../../js/lib/dates.js';

const TMDB = 'https://api.themoviedb.org/3';
const CACHE_SECONDS = 12 * 3600;
const MAX_TITLES = 60;
const DATE_FIELDS = ['releaseDate', 'cinemaDate', 'digitalDate', 'firstAirDate', 'nextEpisode', 'status'];

/** Titles whose dates can still matter: watchlist films not long out, and series you follow that have not ended. */
export function needsFreshDates(t, today) {
    const m = t.meta || {};
    if (!parseKey(t.key) || t.status === 'passed') return false;
    if (t.mediaType === 'movie') {
        if (t.status !== 'watchlist') return false;
        const latest = [m.cinemaDate, m.digitalDate, m.releaseDate].filter(Boolean).sort().pop();
        return !latest || latest >= addDays(today, -120);
    }
    const following = t.status === 'watchlist' || t.status === 'watched' || !!t.progress;
    return following && m.status !== 'Ended' && m.status !== 'Canceled';
}

async function fetchDetails(env, key, region, { fetchImpl, cache }) {
    const { mediaType, tmdbId } = parseKey(key);
    const url = `${TMDB}/${mediaType}/${tmdbId}?api_key=${encodeURIComponent(env.TMDB_API_KEY)}${mediaType === 'movie' ? '&append_to_response=release_dates' : ''}`;
    const cacheKey = new Request(`https://cache.movie-tracker/tmdb/${mediaType}/${tmdbId}`);
    let raw = null;
    if (cache) { const hit = await cache.match(cacheKey); if (hit) raw = await hit.json(); }
    if (!raw) {
        const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
        if (!res.ok) return null;
        raw = await res.json();
        if (cache) await cache.put(cacheKey, new Response(JSON.stringify(raw), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${CACHE_SECONDS}` } }));
    }
    return fromDetails(raw, mediaType, region);
}

/**
 * Returns `titles` with fresh date fields for the ones that need them. A title
 * TMDB does not answer for keeps the dates it has.
 */
export async function withFreshDates(env, titles, { region = 'GB', today, fetchImpl = fetch, cache = null } = {}) {
    if (!env.TMDB_API_KEY) return titles;
    const due = titles.filter((t) => needsFreshDates(t, today)).slice(0, MAX_TITLES);
    const fresh = new Map();
    for (let i = 0; i < due.length; i += 6) {
        await Promise.all(due.slice(i, i + 6).map(async (t) => {
            try {
                const m = await fetchDetails(env, t.key, region, { fetchImpl, cache });
                if (m) fresh.set(t.key, m);
            } catch { /* keep the saved dates */ }
        }));
    }
    return titles.map((t) => {
        const m = fresh.get(t.key);
        if (!m) return t;
        const dates = Object.fromEntries(DATE_FIELDS.map((f) => [f, m[f] ?? null]));
        return { ...t, meta: { ...t.meta, ...dates } };
    });
}
