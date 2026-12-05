// Search: a sticky field at the top. Your own lists match as you type; TMDB is
// asked 400 ms after typing stops.

import { html, icon, poster, morph } from '../ui.js';
import { store } from '../store.js';
import { search } from '../api.js';
import { addToWatchlist, removeFromWatchlist } from '../actions.js';
import { openLogWatch } from '../sheets/logWatch.js';
import { metaOf, statusBanner } from '../components.js';
import { yearOf } from '../lib/dates.js';
import { remember } from './title.js';

const SEGS = [['all', 'All'], ['movie', 'Films'], ['tv', 'Series']];
const S = { q: '', seg: 'all', results: [], total: 0, loading: false, error: null, asked: '' };
const known = new Map(); // key → list meta, for actions on results

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function statusOf(key) {
    const d = store.get('titles', key);
    if (!d?.status) return null;
    if (d.status === 'watchlist') return { label: 'On your watchlist', cls: 'accent' };
    if (d.status === 'passed') return { label: 'You passed on this', cls: 'muted' };
    const w = [...(d.watches || [])].sort((a, b) => (b.watchedAt || '').localeCompare(a.watchedAt || ''))[0];
    return { label: `Watched${w && !w.dateUnknown ? ` in ${yearOf(w.watchedAt)}` : ''}${d.rating ? ` · you rated it ${d.rating} out of 10` : ''}`, cls: 'good' };
}

function rowHtml(m) {
    known.set(m.key, m);
    remember(m);
    const st = statusOf(m.key);
    const onList = store.get('titles', m.key)?.status === 'watchlist';
    const meta = [m.mediaType === 'tv' ? 'Series' : 'Film', m.year, m.genres?.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
    return html`<article class="result" data-k="${m.key}">
        <a class="result-main" href="#/title/${m.key}">
            <span class="result-poster">${poster(m, { size: 'w154' })}</span>
            <span class="result-text"><span class="display-sm">${m.title}</span><span class="row-meta">${meta}</span>${st ? html`<span class="result-status ${st.cls}">${st.label}</span>` : ''}</span>
        </a>
        <div class="result-actions">
            <button type="button" class="btn btn-sm ${onList ? 'btn-soft' : 'btn-primary'}" data-action="toggleList" data-key="${m.key}" aria-pressed="${String(onList)}">${icon(onList ? 'check' : 'lists', 16)}${onList ? 'On watchlist' : 'Add to watchlist'}</button>
            <button type="button" class="btn btn-sm btn-outline" data-action="log" data-key="${m.key}">Log a watch</button>
        </div>
    </article>`;
}

function localMatches() {
    const q = norm(S.q);
    if (q.length < 2) return [];
    return [...store.titles.values()].filter((t) => t.status && t.status !== 'passed' && norm(t.meta?.title).includes(q)).map(metaOf).slice(0, 5);
}

function resultsHtml() {
    if (!S.q.trim()) {
        return html`<p class="muted center pad-y">Search for any film or series to add it to your watchlist, or to log one you have already watched.</p>`;
    }
    const segOk = (m) => S.seg === 'all' || m.mediaType === S.seg;
    const local = localMatches().filter(segOk);
    const localKeys = new Set(local.map((m) => m.key));
    const remote = S.results.filter((m) => segOk(m) && !localKeys.has(m.key) && store.get('titles', m.key)?.status !== 'passed');
    const status = S.loading ? 'Searching…' : S.error ? (S.error.kind === 'network' ? 'You are offline. Only your own lists are searched.' : 'TMDB did not answer. Try again in a moment.') : S.asked ? html`Showing results for <strong>${S.asked}</strong> · ${remote.length + local.length} ${remote.length + local.length === 1 ? 'result' : 'results'}` : '';
    return html`<p class="search-status" role="status">${status}</p>
        ${local.length ? html`<h2 class="mini-head">In your lists</h2>${local.map(rowHtml)}` : ''}
        ${local.length && remote.length ? html`<h2 class="mini-head">From TMDB</h2>` : ''}
        ${remote.map(rowHtml)}
        ${S.asked && !S.loading && !remote.length && !local.length && !S.error ? html`<p class="muted center pad-y">Nothing found. Check the spelling, or try the original title.</p>` : ''}
        <p class="muted small center pad-y">Data from TMDB. Titles you passed on are hidden.</p>`;
}

let host = null, timer = null, seq = 0;
function update() { const el = host?.querySelector('#search-results'); if (el) morph(el, resultsHtml()); }

async function run() {
    const q = S.q.trim();
    const my = ++seq;
    if (!q) { S.results = []; S.asked = ''; update(); return; }
    S.loading = true; update();
    try {
        const r = await search(q);
        if (my !== seq) return;
        Object.assign(S, { results: r.items, total: r.total, error: null, asked: q });
    } catch (e) {
        if (my !== seq) return;
        S.error = e;
    } finally {
        if (my === seq) { S.loading = false; update(); }
    }
}

export default {
    tab: 'search',
    manual: true,
    title: () => 'Search',
    render() {
        return html`<div class="page page-search">
            <header class="page-head search-head">
                <h1 class="display-lg">Search</h1>
                <label class="search-field"><span class="visually-hidden">Search films and series</span>${icon('search', 20)}
                    <input type="search" id="search-input" value="${S.q}" placeholder="Search films and series" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" data-action="type" data-on="input">
                    <button type="button" class="icon-btn" data-action="clear" aria-label="Clear search" ${S.q ? '' : 'hidden'}>${icon('close', 20)}</button>
                </label>
                <div class="tabs-underline" role="tablist" aria-label="Type">${SEGS.map(([v, l]) => html`<button type="button" role="tab" aria-selected="${String(S.seg === v)}" data-action="seg" data-v="${v}">${l}</button>`)}</div>
            </header>
            ${statusBanner()}
            <div id="search-results" class="results">${resultsHtml()}</div>
        </div>`;
    },
    mount(root) {
        host = root;
        const input = root.querySelector('#search-input');
        if (!S.q) setTimeout(() => input?.focus({ preventScroll: true }), 50);
        const off = store.subscribe(() => update());
        return () => { host = null; off(); clearTimeout(timer); };
    },
    handlers: {
        type(el) {
            S.q = el.value;
            host.querySelector('[data-action=clear]').hidden = !S.q;
            update();
            clearTimeout(timer);
            timer = setTimeout(run, 400);
        },
        clear() {
            S.q = ''; S.results = []; S.asked = '';
            const input = host.querySelector('#search-input');
            input.value = ''; input.focus();
            host.querySelector('[data-action=clear]').hidden = true;
            update();
        },
        seg(el) {
            S.seg = el.dataset.v;
            host.querySelectorAll('[data-action=seg]').forEach((b) => b.setAttribute('aria-selected', String(b === el)));
            update();
        },
        toggleList(el) {
            const m = known.get(el.dataset.key);
            if (!m) return;
            if (store.get('titles', m.key)?.status === 'watchlist') removeFromWatchlist(m); else addToWatchlist(m);
        },
        log(el) { const m = known.get(el.dataset.key); if (m) openLogWatch(m); },
    },
};
