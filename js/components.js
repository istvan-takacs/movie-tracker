// Pieces shared by several views: the tab bar, headers, banners, title rows.

import { html, raw, icon, poster, where } from './ui.js';
import { sourceStatus } from './api.js';
import { store } from './store.js';
import { services } from './actions.js';
import { whereToWatch, releaseState } from './lib/titles.js';
import { fullDate, daysUntil } from './lib/dates.js';
import { runtime } from './lib/format.js';

export const TABS = [
    { tab: 'home', href: '#/', label: 'Home', icon: 'home' },
    { tab: 'discover', href: '#/discover', label: 'Discover', icon: 'discover' },
    { tab: 'search', href: '#/search', label: 'Search', icon: 'search' },
    { tab: 'lists', href: '#/lists', label: 'Lists', icon: 'lists' },
    { tab: 'stats', href: '#/stats', label: 'Stats', icon: 'stats' },
];

export function sectionHead(title, { action = '', note = '' } = {}) {
    return html`<div class="section-head"><h2>${title}</h2>${action}</div>${note ? html`<p class="section-note">${note}</p>` : ''}`;
}

/** TMDB unreachable or offline: say so instead of failing silently. */
export function statusBanner() {
    const s = sourceStatus();
    if (s === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        return html`<div class="banner" role="status">${icon('offline', 18)}<span>You are offline. Showing your saved lists. Changes will sync.</span></div>`;
    }
    if (s === 'down') return html`<div class="banner" role="status">${icon('offline', 18)}<span>TMDB is not answering right now. Showing what was saved earlier.</span></div>`;
    return '';
}

export const doc = (key) => store.get('titles', key);
export const metaOf = (d) => (d?.meta ? { ...d.meta, key: d.key, tmdbId: d.tmdbId, mediaType: d.mediaType } : null);

/** "Film · 1 hour 58 minutes" style line. */
export function kindLine(meta) {
    if (meta.mediaType === 'tv') {
        const n = meta.numberOfSeasons;
        return ['Series', n ? `${n} ${n === 1 ? 'season' : 'seasons'}` : null].filter(Boolean).join(' · ');
    }
    return ['Film', runtime(meta.runtime) || (meta.year ? String(meta.year) : null)].filter(Boolean).join(' · ');
}

export function whereLine(meta) {
    return where(whereToWatch(meta, services()));
}

/** Days until release, as a big number with its label. */
export function daysToGo(day) {
    const n = daysUntil(day);
    if (n == null || n < 0) return '';
    return html`<span class="days"><span class="days-n">${n === 0 ? 'Today' : n}</span><span class="days-l">${n === 0 ? 'out today' : n === 1 ? 'day to go' : 'days to go'}</span></span>`;
}

export function releaseLine(meta) {
    const s = releaseState(meta);
    if (s.kind !== 'soon') return '';
    if (meta.mediaType === 'tv') return s.what === 'season' ? `Season ${s.season} · ${fullDate(s.date)}` : `New series · ${fullDate(s.date)}`;
    return `${s.cinema ? 'In cinemas' : 'Streaming'} · ${fullDate(s.date)}`;
}

/** A poster tile linking to the title, with your rating in the corner. */
export function posterTile(meta, { rating = null, caption = '', sub = '' } = {}) {
    const label = [meta.title, rating ? `rated ${rating} out of 10` : null, caption].filter(Boolean).join(', ');
    return html`<a class="tile" href="#/title/${meta.key}" data-k="${meta.key}" aria-label="${label}">
        <span class="tile-poster">${poster(meta)}${rating ? html`<span class="badge" aria-hidden="true">${rating}</span>` : ''}</span>
        ${caption ? html`<span class="tile-caption" aria-hidden="true">${caption}</span>` : ''}${sub ? html`<span class="tile-sub" aria-hidden="true">${sub}</span>` : ''}
    </a>`;
}

export function backLink(href = '#/') {
    return html`<a class="round-btn" href="${href}" data-action="back" aria-label="Back">${icon('back', 22)}</a>`;
}

export { raw };
