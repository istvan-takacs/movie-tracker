// Pure helpers about a saved title: release state, where to watch, series
// progress, and migrating documents from the first version of the app.

import { isoDay, daysBetween, addDays } from './dates.js';
import { keyOf } from './normalize.js';

/**
 * When a title is (or was) available to you.
 * kind: 'out' (watchable now), 'soon' (a date is set), 'unknown' (no date).
 */
const CINEMA_RUN_DAYS = 120;

export function releaseState(meta, now = new Date()) {
    const today = isoDay(now);
    if (!meta) return { kind: 'unknown', date: null };
    if (meta.mediaType === 'tv') {
        const next = meta.nextEpisode?.airDate;
        const first = meta.firstAirDate || meta.releaseDate;
        if (first && first > today) return { kind: 'soon', date: first, what: 'premiere' };
        if (next && next >= today && meta.nextEpisode?.episode === 1) return { kind: 'soon', date: next, what: 'season', season: meta.nextEpisode.season };
        if (first) return { kind: 'out', date: first };
        return { kind: 'unknown', date: null };
    }
    const dates = [meta.cinemaDate, meta.digitalDate, meta.releaseDate].filter(Boolean).sort();
    const past = dates.filter((d) => d <= today);
    // a cinema run ends with the digital release, or after 120 days when TMDB has no digital date
    const inCinemas = !!meta.cinemaDate && meta.cinemaDate <= today
        && (meta.digitalDate ? meta.digitalDate > today : daysBetween(meta.cinemaDate, today) <= CINEMA_RUN_DAYS);
    if (past.length) return { kind: 'out', date: past[past.length - 1], inCinemas };
    if (dates.length) return { kind: 'soon', date: dates[0], cinema: dates[0] === meta.cinemaDate };
    return { kind: 'unknown', date: null };
}

/**
 * Where to watch, as one short line and whether it is one of your services.
 * `services` is a list of provider ids.
 */
export function whereToWatch(meta, services = [], now = new Date()) {
    const p = meta?.providers;
    const mine = (p?.stream || []).find((x) => services.includes(x.id));
    if (mine) return { label: `On ${mine.name}, your service`, mine: true, provider: mine };
    const state = releaseState(meta, now);
    if (meta?.mediaType === 'movie' && state.inCinemas) return { label: 'In cinemas', mine: false };
    if (p?.stream?.length) return { label: `On ${p.stream[0].name}`, mine: false, provider: p.stream[0] };
    if (p?.rent?.length) return { label: 'Rent or buy', mine: false };
    if (p?.buy?.length) return { label: 'Buy', mine: false };
    if (state.kind === 'soon') return { label: state.cinema ? 'Coming to cinemas' : 'Coming soon', mine: false };
    return { label: '', mine: false };
}

/** The episode after `progress` ({season, episode}) in a series' seasons. */
export function nextEpisodeAfter(meta, progress) {
    const seasons = meta?.seasons || [];
    if (!seasons.length) return null;
    if (!progress) return { season: seasons[0].season, episode: 1 };
    const cur = seasons.find((s) => s.season === progress.season);
    if (cur && progress.episode < cur.episodes) return { season: progress.season, episode: progress.episode + 1 };
    const later = seasons.find((s) => s.season > progress.season && s.episodes > 0);
    return later ? { season: later.season, episode: 1 } : null;
}

/** Whether an episode has aired, using what the series meta knows. */
export function episodeAired(meta, ep, now = new Date()) {
    if (!ep) return false;
    const before = (a, b) => a.season < b.season || (a.season === b.season && a.episode <= b.episode);
    const last = meta?.lastEpisode;
    if (last && before(ep, last)) return true;
    const next = meta?.nextEpisode;
    if (next && next.season === ep.season && next.episode === ep.episode) return !!next.airDate && next.airDate <= isoDay(now);
    return false;
}

/** How many aired episodes come after `progress`. */
export function episodesBehind(meta, progress) {
    const last = meta?.lastEpisode;
    if (!last) return 0;
    let count = 0;
    for (const s of meta.seasons || []) {
        if (s.season > last.season) break;
        const upto = s.season === last.season ? last.episode : s.episodes;
        for (let e = 1; e <= upto; e++) {
            if (!progress || s.season > progress.season || (s.season === progress.season && e > progress.episode)) count++;
        }
    }
    return count;
}

/** Days a title has been on the watchlist. */
export function daysOnList(title, now = new Date()) {
    return title?.addedAt ? daysBetween(title.addedAt.slice(0, 10), isoDay(now)) : null;
}

/** The latest watch of a title, or null. */
export function lastWatch(title) {
    const w = title?.watches || [];
    return w.length ? [...w].sort((a, b) => (b.watchedAt || '').localeCompare(a.watchedAt || ''))[0] : null;
}

/**
 * The first version of the app stored users/{uid}/movies/{id or tv_id} with
 * status interested | dismissed | seen. Returns the new title document.
 */
/**
 * Turns a first-version document (users/{uid}/movies/{id}) into a title.
 * Never drops a document: every old field is kept under `legacy`, the TMDB id
 * falls back to the document id ("123" or "tv_123"), and a document that still
 * cannot be read is kept as `legacy_<id>` with no status (hidden, but exported).
 */
export function migrateOldDoc(old) {
    if (!old || typeof old !== 'object') return null;
    const docId = String(old.id ?? '');
    const fromId = /^(tv_)?(\d+)$/.exec(docId);
    const tmdbId = Number(old.tmdbId) || (fromId ? Number(fromId[2]) : 0);
    const mediaType = old.mediaType === 'tv' || old._mediaType === 'tv' || (!old.mediaType && fromId?.[1]) ? 'tv' : 'movie';
    const str = (v) => (typeof v === 'string' ? v : null);
    const legacy = JSON.parse(JSON.stringify(old));
    const decidedAt = str(old.decidedAt) || str(old.seenAt) || new Date().toISOString();
    if (!tmdbId) {
        return {
            key: `legacy_${docId.replace(/[^\w-]/g, '_') || 'unknown'}`,
            status: null, addedAt: decidedAt, decidedAt, watches: [],
            meta: { title: str(old.title) || 'Untitled' },
            migratedFrom: docId, legacy,
        };
    }
    const status = { interested: 'watchlist', dismissed: 'passed', seen: 'watched' }[old.status] || null;
    const releaseDate = str(old.releaseDate);
    const key = keyOf(mediaType, tmdbId);
    const doc = {
        key,
        tmdbId,
        mediaType,
        status,
        addedAt: decidedAt,
        decidedAt,
        watches: [],
        meta: {
            key,
            tmdbId,
            mediaType,
            title: str(old.title) || str(old.name) || 'Untitled',
            year: releaseDate ? Number(releaseDate.slice(0, 4)) || null : null,
            releaseDate,
            firstAirDate: mediaType === 'tv' ? releaseDate : null,
            posterPath: str(old.posterPath),
            overview: str(old.overview) || '',
            genres: Array.isArray(old.genres) ? old.genres : [],
            voteAverage: Number(old.voteAverage) || 0,
            voteCount: Number(old.voteCount) || 0,
        },
        migratedFrom: docId,
        legacy,
    };
    if (status === 'watched') {
        const n = Number(old.rating);
        const rating = old.rating != null && Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(10, Math.round(n))) : null;
        const seenAt = str(old.seenAt);
        doc.watches = [{ id: 'w1', watchedAt: (seenAt || decidedAt).slice(0, 10), rating, where: null, rewatch: false, dateUnknown: !seenAt }];
        doc.rating = rating;
    }
    return doc;
}

/** Window for "new series": first aired in the last 60 days or in the next 6 months. */
export function newSeriesWindow(now = new Date()) {
    const today = isoDay(now);
    return { from: addDays(today, -60), to: addDays(today, 183) };
}
