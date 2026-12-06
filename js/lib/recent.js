// Recent searches: newest first, no repeats (ignoring case and accents), at
// most 8, nothing shorter than 2 letters. Pure, so the Search view and tests
// share it; the view keeps the list in localStorage on this device only.

export const RECENT_MAX = 8;

/** Lower case, accents and punctuation removed: "Amélie!" and "amelie" match. */
export const normQuery = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Reads a stored list, tolerating anything (missing, corrupt, wrong types). */
export function parseRecent(raw, max = RECENT_MAX) {
    let v;
    try { v = JSON.parse(raw || '[]'); } catch { return []; }
    return Array.isArray(v) ? v.filter((q) => typeof q === 'string' && q.trim()).slice(0, max) : [];
}

/** The list with `query` at the front. Returns the list unchanged for a query under 2 letters. */
export function addRecent(list, query, max = RECENT_MAX) {
    const q = (query || '').trim();
    if (q.length < 2) return list.slice(0, max);
    return [q, ...list.filter((r) => normQuery(r) !== normQuery(q))].slice(0, max);
}
