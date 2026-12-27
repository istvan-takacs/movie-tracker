// Up-to-date release dates for the calendar and notifications, straight from
// TMDB, so reminders stay right even when the app has not been opened for a
// while. Only read: nothing is written back to your lists (the app refreshes
// its own copy when it opens).

import { fromDetails, parseKey } from '../../js/lib/normalize.js';
import { addDays, daysBetween } from '../../js/lib/dates.js';

const TMDB = 'https://api.themoviedb.org/3';
// Cloudflare's free plan allows 50 outgoing calls per request, and Cache API
// calls count too. One call per title, and never more titles than this, leaves
// room for reading Firestore. Titles past the cap keep the dates the app saved.
export const MAX_TITLES = 30;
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

async function fetchDetails(env, key, region, fetchImpl) {
    const { mediaType, tmdbId } = parseKey(key);
    const url = `${TMDB}/${mediaType}/${tmdbId}?api_key=${encodeURIComponent(env.TMDB_API_KEY)}${mediaType === 'movie' ? '&append_to_response=release_dates' : ''}`;
    const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
    return res.ok ? fromDetails(await res.json(), mediaType, region) : null;
}

/** Days between today and the title's nearest known date; titles with no date come last. */
function distance(t, today) {
    const m = t.meta || {};
    const days = [m.cinemaDate, m.digitalDate, m.releaseDate, m.firstAirDate, m.nextEpisode?.airDate]
        .map((d) => daysBetween(today, d)).filter((n) => n != null).map(Math.abs);
    return days.length ? Math.min(...days) : Number.MAX_SAFE_INTEGER;
}

/**
 * Returns `titles` with fresh date fields for the ones that need them. A title
 * TMDB does not answer for keeps the dates it has. At most `limit` titles are
 * asked about, the ones with a date closest to today first.
 */
export async function withFreshDates(env, titles, { region = 'GB', today, fetchImpl = fetch, limit = MAX_TITLES } = {}) {
    if (!env.TMDB_API_KEY) return titles;
    const due = titles.filter((t) => needsFreshDates(t, today))
        .sort((a, b) => distance(a, today) - distance(b, today))
        .slice(0, Math.max(0, Math.min(limit, MAX_TITLES)));
    const fresh = new Map();
    for (let i = 0; i < due.length; i += 6) {
        await Promise.all(due.slice(i, i + 6).map(async (t) => {
            try {
                const m = await fetchDetails(env, t.key, region, fetchImpl);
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
