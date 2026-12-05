// Building the Discover deck: drop titles you already decided on, re-releases
// of old films, and (by default) every series that is not new.

import { isoDay, addDays } from './dates.js';
import { newSeriesWindow } from './titles.js';

/** A cinema "release" of a film first released long before: an anniversary re-release. */
export function isRerelease(item, now = new Date()) {
    if (item.mediaType !== 'movie' || !item.releaseDate) return false;
    return item.releaseDate < addDays(isoDay(now), -365);
}

/** A series whose first season is new (see newSeriesWindow). */
export function isNewSeries(item, now = new Date()) {
    if (item.mediaType !== 'tv') return false;
    const first = item.firstAirDate || item.releaseDate;
    if (!first) return true; // announced, no date yet
    const w = newSeriesWindow(now);
    return first >= w.from && first <= w.to;
}

/**
 * items: list metas. decided: a function key → title document (or null).
 * Passing on a series hides it for good: every later season too.
 */
export function buildDeck(items, { decided, seriesMode = 'new', skipped = new Set(), now = new Date() } = {}) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
        if (!item || seen.has(item.key)) continue;
        seen.add(item.key);
        if (skipped.has(item.key)) continue;
        const doc = decided?.(item.key);
        if (doc?.status) continue;
        if (isRerelease(item, now)) continue;
        if (item.mediaType === 'tv' && seriesMode === 'new' && !isNewSeries(item, now)) continue;
        out.push(item);
    }
    return out;
}
