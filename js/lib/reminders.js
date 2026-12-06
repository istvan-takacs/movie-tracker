// Which release days get a reminder (calendar feed and notifications).
// Pure: used by the app and by the Worker. A passed title never qualifies.

import { addDays } from './dates.js';

export const DEFAULT_KINDS = { watchlist: true, seasons: true, streaming: false };

/**
 * titles: [{key, status, mediaType, meta, progress, watches}]
 * Returns [{key, title, date, kind: 'cinema'|'streaming'|'out'|'premiere'|'season', season?}] sorted by date.
 */
export function upcomingReleases(titles, { kinds = DEFAULT_KINDS, from, days = 183 } = {}) {
    const to = addDays(from, days);
    const inRange = (d) => !!d && d >= from && d <= to;
    const out = [];
    for (const t of titles) {
        const m = t.meta || {};
        // passed never reminds; no status only when you have watched episodes (taken off the list part-way through)
        if (t.status === 'passed' || (!t.status && !t.progress)) continue;
        const base = { key: t.key, title: m.title || 'Untitled' };
        if (t.mediaType === 'movie') {
            if (t.status !== 'watchlist') continue;
            if (kinds.watchlist) {
                const first = m.cinemaDate || m.digitalDate || m.releaseDate;
                if (inRange(first)) out.push({ ...base, date: first, kind: first === m.cinemaDate ? 'cinema' : 'out' });
            }
            if (kinds.streaming && m.cinemaDate && m.digitalDate && m.digitalDate > m.cinemaDate && m.cinemaDate < from && inRange(m.digitalDate)) {
                out.push({ ...base, date: m.digitalDate, kind: 'streaming' });
            }
            continue;
        }
        const firstAir = m.firstAirDate || m.releaseDate;
        if (kinds.watchlist && t.status === 'watchlist' && inRange(firstAir)) { out.push({ ...base, date: firstAir, kind: 'premiere' }); continue; }
        const next = m.nextEpisode;
        const following = t.status === 'watchlist' || t.status === 'watched' || !!t.progress;
        if (kinds.seasons && following && next?.episode === 1 && next.season > 1 && inRange(next.airDate)) {
            out.push({ ...base, date: next.airDate, kind: 'season', season: next.season });
        }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

/** Settings with defaults filled in: what to remind about, and when to notify. */
export function reminderSettings(settings = {}) {
    const r = settings.reminders || {};
    return {
        kinds: { watchlist: r.watchlist ?? DEFAULT_KINDS.watchlist, seasons: r.seasons ?? DEFAULT_KINDS.seasons, streaming: r.streaming ?? DEFAULT_KINDS.streaming },
        day: r.day ?? true,
        week: r.week ?? false,
    };
}

/** Notification text for the releases due on one day. */
export function notificationFor(releases, { weekAhead = false } = {}) {
    if (!releases.length) return null;
    const when = weekAhead ? 'In a week' : 'Today';
    if (releases.length === 1) return { title: weekAhead ? `In a week: ${reminderText(releases[0])}` : reminderText(releases[0]), body: 'Tap to see where to watch it.', key: releases[0].key };
    const names = releases.map((r) => r.title);
    const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return { title: `${when}: ${releases.length} releases`, body: list, key: null };
}

export function reminderText(r) {
    if (r.kind === 'cinema') return `${r.title} is in cinemas`;
    if (r.kind === 'streaming') return `${r.title} is out to stream or rent`;
    if (r.kind === 'premiere') return `${r.title} starts`;
    if (r.kind === 'season') return `${r.title}: season ${r.season} starts`;
    return `${r.title} is out`;
}
