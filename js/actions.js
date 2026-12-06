// Every change a reader makes goes through here. Changes they might regret
// show a toast with Undo, which restores only the fields the change touched.

import { store } from './store.js';
import { toast } from './ui.js';
import { details } from './api.js';
import { isoDay, fullDate } from './lib/dates.js';
import { migrateOldDoc, nextEpisodeAfter } from './lib/titles.js';

const C = 'titles';
export const get = (key) => store.get(C, key);
export const region = () => store.settings.region || defaultRegion();
export const services = () => store.settings.services || [];

export function defaultRegion() {
    const lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-GB';
    const m = /-([A-Z]{2})$/i.exec(lang);
    return m ? m[1].toUpperCase() : 'GB';
}

/** The fields of `key` that `patch` will change, as they are now (null when absent). */
function undoPatch(key, patch) {
    const doc = get(key) || {};
    const out = {};
    for (const k of Object.keys(patch)) out[k] = doc[k] === undefined ? null : doc[k];
    return out;
}

/** Strip a meta to what is worth storing. */
function metaOf(meta) {
    const { key, ...rest } = meta || {};
    return rest;
}

/** Apply a patch; show `message` with Undo. Returns the undo function. */
function change(key, patch, message) {
    const existed = !!get(key);
    const before = undoPatch(key, patch);
    store.save(C, key, patch);
    const undo = () => (existed ? store.save(C, key, before) : store.remove(C, key));
    if (message) toast(message, { undo });
    return undo;
}

function base(meta) {
    const doc = get(meta.key);
    return {
        tmdbId: meta.tmdbId,
        mediaType: meta.mediaType,
        meta: doc?.meta?.cast && !meta.cast ? { ...doc.meta, ...metaOf(meta), cast: doc.meta.cast } : metaOf(meta),
        ...(meta.cast ? { metaFetchedAt: new Date().toISOString() } : {}),
    };
}

export function addToWatchlist(meta, { quiet = false } = {}) {
    const now = new Date().toISOString();
    return change(meta.key, { ...base(meta), status: 'watchlist', addedAt: get(meta.key)?.addedAt || now, decidedAt: now },
        quiet ? null : `Added to watchlist: ${meta.title}.${meta.mediaType === 'tv' ? ' We will tell you about new seasons.' : ''}`);
}

export function removeFromWatchlist(meta) {
    change(meta.key, { status: get(meta.key)?.watches?.length ? 'watched' : null, decidedAt: new Date().toISOString() }, `Removed from watchlist: ${meta.title}.`);
}

/** Not interested: hidden from Discover and search for good. For a series, every season. */
export function pass(meta, { quiet = false } = {}) {
    return change(meta.key, { ...base(meta), status: 'passed', decidedAt: new Date().toISOString() },
        quiet ? null : `Passed on ${meta.title}.${meta.mediaType === 'tv' ? ' You will not see later seasons either.' : ''}`);
}

export function restore(meta) {
    change(meta.key, { status: null, decidedAt: new Date().toISOString() }, `${meta.title} can appear in Discover again.`);
}

/** A watch id that no other watch of this title has, even two logged in the same millisecond. */
function newWatchId(watches = []) {
    const taken = new Set(watches.map((w) => w.id));
    const base = `w${Date.now().toString(36)}`;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    return id;
}

/**
 * Log a watch: { watchedAt: 'YYYY-MM-DD', rating: 1–10 | null, where, rewatch, note }.
 * Saving takes the title off the watchlist.
 */
export function logWatch(meta, w) {
    const doc = get(meta.key);
    const watch = { id: newWatchId(doc?.watches), watchedAt: w.watchedAt || isoDay(), rating: w.rating || null, where: w.where || null, rewatch: !!w.rewatch, note: w.note?.trim() || null, loggedAt: new Date().toISOString() };
    const watches = [...(doc?.watches || []), watch];
    const patch = { ...base(meta), status: 'watched', watches, rating: w.rating || doc?.rating || null, addedAt: doc?.addedAt || watch.loggedAt };
    if (meta.mediaType === 'tv' && !w.rewatch) patch.finishedAt = watch.watchedAt;
    change(meta.key, patch, `Saved: ${meta.title}, watched ${fullDate(watch.watchedAt)}${watch.rating ? `, rated ${watch.rating} out of 10` : ''}.`);
}

export function deleteWatch(meta, watchId) {
    const doc = get(meta.key);
    const watches = (doc?.watches || []).filter((w) => w.id !== watchId);
    const latestRated = [...watches].sort((a, b) => (b.watchedAt || '').localeCompare(a.watchedAt || '')).find((w) => w.rating);
    change(meta.key, { watches, rating: latestRated?.rating || null, status: watches.length ? doc.status : (doc.status === 'watched' ? null : doc.status) }, 'Watch deleted.');
}

/** Series progress. Marking an episode marks every earlier one. */
export function setProgress(meta, progress, { quiet = false } = {}) {
    const doc = get(meta.key);
    const patch = { ...base(meta), progress: progress || null, progressAt: new Date().toISOString() };
    if (!doc?.status || doc.status === 'passed') { patch.status = 'watchlist'; patch.addedAt = doc?.addedAt || patch.progressAt; }
    const label = progress ? `Season ${progress.season}, episode ${progress.episode} marked as watched.` : 'Progress cleared.';
    change(meta.key, patch, quiet ? null : label);
}

export function markNextEpisode(meta) {
    const next = nextEpisodeAfter(meta, get(meta.key)?.progress);
    if (next) setProgress(meta, next);
}

/** Fetch fresh details for a saved title and note a moved release date. Returns { meta, moved }. */
export async function refreshMeta(key, { fresh = false } = {}) {
    const doc = get(key);
    if (!doc) return null;
    const meta = await details(doc.mediaType, doc.tmdbId, region(), { fresh });
    if (!meta) return null;
    const patch = { meta: metaOf(meta), metaFetchedAt: new Date().toISOString() };
    const before = doc.meta?.releaseDate, after = meta.releaseDate;
    const moved = doc.status === 'watchlist' && before && after && before !== after && doc.meta?.providersRegion === meta.providersRegion;
    if (moved) patch.dateChange = { from: before, to: after, at: new Date().toISOString() };
    store.save(C, key, patch);
    return { meta, moved: !!moved };
}

/** Titles whose dates still matter: your watchlist, and series you watch. Watched films keep the details they have. */
const followed = () => [...store.titles.values()]
    .filter((t) => t.status === 'watchlist' || (t.mediaType === 'tv' && (t.status === 'watched' || t.progress) && t.status !== 'passed'))
    .sort((a, b) => (a.status === 'watchlist' ? -1 : 1) - (b.status === 'watchlist' ? -1 : 1));

/** Refresh followed titles whose details are missing or older than a week (at start-up). */
export async function refreshStale({ limit = 40 } = {}) {
    const week = Date.now() - 7 * 86400000;
    const stale = followed()
        .filter((t) => !t.metaFetchedAt || Date.parse(t.metaFetchedAt) < week || t.meta?.providersRegion !== region())
        .slice(0, limit);
    for (const t of stale) {
        try { await refreshMeta(t.key); } catch (e) { if (e.kind === 'network') break; }
    }
}

/**
 * Pull to refresh: ask TMDB again about every followed title, skipping the cache.
 * Returns { checked, moved, failed, offline }.
 */
export async function refreshFollowed({ limit = 80 } = {}) {
    const list = followed().slice(0, limit);
    let checked = 0, moved = 0, failed = 0, offline = false;
    // api.js runs six requests at a time, so these queue rather than flood
    await Promise.all(list.map(async (t) => {
        try {
            const r = await refreshMeta(t.key, { fresh: true });
            if (r) { checked++; if (r.moved) moved++; }
        } catch (e) {
            failed++;
            if (e.kind === 'network') offline = true;
        }
    }));
    return { checked, moved, failed, offline, total: list.length };
}

export function dismissDateChange(key) {
    store.save(C, key, { dateChange: null });
}

// ─── Moving data from the first version ─────────────────────────────
// The first version saved users/{uid}/movies/*. Those documents are only ever
// read, never changed or deleted. Each becomes a users/{uid}/titles/* document
// with every old field kept under `legacy`. The marker (settings.migratedAt) is
// written only after the server has confirmed the writes and every old document
// has a matching title; otherwise the move is retried on the next launch.

export const LEGACY_BACKUP_KEY = 'movie-tracker-first-version-backup';

const withTimeout = (promise, ms) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timed out'), { kind: 'timeout' })), ms)),
]);

function keepBackup(legacy) {
    try { localStorage.setItem(LEGACY_BACKUP_KEY, JSON.stringify({ savedAt: new Date().toISOString(), uid: store.uid, movies: legacy })); } catch { /* quota or blocked */ }
}

/** Plans the move: which titles to write, and the key each old document ends up under. */
export function planLegacyMove(legacy, have) {
    const ops = [];
    const keyFor = new Map();
    const taken = new Set();
    for (const old of legacy) {
        let doc = migrateOldDoc(old);
        if (!doc) continue;
        if (taken.has(doc.key)) {
            // two old documents for one title: keep the second one too, hidden
            doc = { ...doc, key: `legacy_${String(old.id).replace(/[^\w-]/g, '_')}`, status: null };
        }
        taken.add(doc.key);
        keyFor.set(String(old.id), doc.key);
        const existing = have(doc.key);
        const { key, ...rest } = doc;
        if (!existing) ops.push({ collection: C, key, doc: rest });
        else if (!existing.legacy) ops.push({ collection: C, key, patch: { legacy: rest.legacy, migratedFrom: rest.migratedFrom } });
    }
    return { ops, keyFor };
}

/**
 * Moves first-version documents once. Returns { ok, moved, total } or
 * { ok: false, reason } (nothing is marked, so it runs again next launch).
 */
export async function migrateLegacy({ timeout = 30000 } = {}) {
    if (store.settings.migratedAt || !store.backend?.readLegacy) return { ok: true, moved: 0, total: 0, skipped: true };
    let legacy;
    try { legacy = await withTimeout(store.backend.readLegacy(), timeout); } catch (e) { console.warn('[migrate] read', e); return { ok: false, reason: 'read' }; }
    if (legacy.length) keepBackup(legacy);
    const { ops, keyFor } = planLegacyMove(legacy, get);
    try {
        if (ops.length) await withTimeout(store.batchConfirmed(ops), timeout);
    } catch (e) { console.warn('[migrate] write', e); return { ok: false, reason: 'write' }; }
    const missing = legacy.filter((old) => !get(keyFor.get(String(old.id))));
    if (missing.length) { console.warn('[migrate] missing', missing.map((m) => m.id)); return { ok: false, reason: 'count' }; }
    const moved = ops.filter((o) => o.doc).length;
    try {
        await withTimeout(store.saveSettingsConfirmed({ migratedAt: new Date().toISOString(), migratedCount: moved, legacyCount: legacy.length }), timeout);
    } catch (e) { console.warn('[migrate] marker', e); /* everything is moved; the check simply runs again next time */ }
    return { ok: true, moved, total: legacy.length };
}

/** Downloads everything the first version saved, read fresh from the server, or the copy kept on this device. */
export async function downloadFirstVersion() {
    let movies = null;
    let from = 'server';
    try { movies = await withTimeout(store.backend.readLegacy(), 20000); } catch { /* offline */ }
    if (!movies) {
        try { movies = JSON.parse(localStorage.getItem(LEGACY_BACKUP_KEY) || 'null')?.movies || null; from = 'this device'; } catch { /* corrupt */ }
    }
    if (!movies) { toast('Could not reach your saved data. Check your connection and try again.'); return; }
    const data = { app: 'Movie Tracker', version: 1, source: `users/{uid}/movies, read from ${from}`, downloadedAt: new Date().toISOString(), count: movies.length, movies };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `movie-tracker-first-version-${isoDay()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** After signing in to an existing Google account: keep what the anonymous account had. */
export function importTitles(docs) {
    const ops = [];
    for (const d of docs) {
        const have = get(d.key);
        if (have?.status && !(have.status === 'watchlist' && d.status === 'watched')) continue;
        const { key, ...rest } = d;
        ops.push({ collection: C, key, patch: rest });
    }
    if (ops.length) store.batch(ops);
    return ops.length;
}

export function exportAll() {
    const { calendarToken: _private, ...settings } = store.settings;
    const data = { app: 'Movie Tracker', version: 2, exportedAt: new Date().toISOString(), settings, titles: [...store.titles.values()] };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `movie-tracker-${isoDay()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export const saveSettings = (patch) => store.saveSettings(patch);
