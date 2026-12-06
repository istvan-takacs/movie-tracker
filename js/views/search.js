// Search: a sticky field at the top. Your own lists match as you type; TMDB is
// asked 400 ms after typing stops. With nothing typed it shows your recent
// searches (kept on this device only) and what is trending this week.

import { html, icon, poster, morph } from '../ui.js';
import { store } from '../store.js';
import { search, trending } from '../api.js';
import { addToWatchlist, removeFromWatchlist } from '../actions.js';
import { openLogWatch } from '../sheets/logWatch.js';
import { metaOf, statusBanner } from '../components.js';
import { yearOf } from '../lib/dates.js';
import { remember } from './title.js';
import { RECENT_MAX, parseRecent, addRecent, normQuery } from '../lib/recent.js';

const SEGS = [['all', 'All'], ['movie', 'Films'], ['tv', 'Series']];
const S = { q: '', seg: 'all', results: [], total: 0, loading: false, error: null, asked: '' };
const known = new Map(); // key → list meta, for actions on results
const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const T = { items: null, failed: false, loading: false }; // trending this week

// ─── Recent searches: this device only, newest first (rules in lib/recent.js)
const RECENT_KEY = 'mt-recent-searches';
function recentSearches() {
    try { return parseRecent(localStorage.getItem(RECENT_KEY)); } catch { return []; }
}
function saveRecent(list) {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX))); } catch { /* storage full or blocked */ }
}
const rememberSearch = (q) => saveRecent(addRecent(recentSearches(), q));

const norm = normQuery;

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

function trendItem(m) {
    known.set(m.key, m);
    remember(m);
    const onList = store.get('titles', m.key)?.status === 'watchlist';
    return html`<a class="rail-item" href="#/title/${m.key}" data-k="t-${m.key}">${poster(m)}<span class="rail-title">${m.title}</span><span class="row-meta">${[m.mediaType === 'tv' ? 'Series' : 'Film', m.year].filter(Boolean).join(' · ')}</span>${onList ? html`<span class="result-status accent">On your watchlist</span>` : ''}</a>`;
}

function emptyHtml() {
    const recent = recentSearches();
    const segOk = (m) => S.seg === 'all' || m.mediaType === S.seg;
    const trend = (T.items || []).filter((m) => segOk(m) && store.get('titles', m.key)?.status !== 'passed').slice(0, 12);
    return html`${recent.length ? html`<section class="recent" aria-label="Recent searches" data-k="recent">
            <div class="mini-head-row"><h2 class="mini-head">Recent searches</h2><button type="button" class="link-btn" data-action="clearRecent">Clear all</button></div>
            <ul class="recent-list">${recent.map((q) => html`<li data-k="r-${q}">
                <button type="button" class="recent-q" data-action="recent" data-q="${q}">${icon('search', 18)}<span>${q}</span></button>
                <button type="button" class="icon-btn" data-action="forget" data-q="${q}" aria-label="Remove “${q}” from recent searches">${icon('close', 18)}</button>
            </li>`)}</ul>
        </section>` : html`<p class="muted center pad-y" data-k="hint">Search for any film or series to add it to your watchlist, or to log one you have already watched.</p>`}
        <section class="trending" aria-label="Trending this week" data-k="trending" tabindex="-1">
            <h2 class="mini-head">Trending this week</h2>
            ${trend.length ? html`<div class="h-scroll trend-rail">${trend.map(trendItem)}</div>${touch() ? html`<p class="muted small">Hold a poster to add it to your watchlist.</p>` : ''}`
                : T.loading || T.items === null && !T.failed ? html`<p class="muted small pad-y">Loading what people are watching…</p>`
                : html`<p class="muted small pad-y">${T.failed ? 'Trending titles could not be loaded. Check your connection.' : 'Nothing trending here right now.'}</p>`}
        </section>`;
}

async function loadTrending() {
    if (T.loading || T.items) return;
    T.loading = true; T.failed = false;
    try { T.items = await trending(); } catch { T.failed = true; } finally { T.loading = false; update(); }
}

function resultsHtml() {
    if (!S.q.trim()) return emptyHtml();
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
        // Enter (Search on the iPhone keyboard) searches now and closes the keyboard
        const onEnter = (e) => {
            if (e.key !== 'Enter' || e.isComposing) return;
            e.preventDefault();
            clearTimeout(timer);
            if (S.q.trim()) { rememberSearch(S.q); run(); }
            input.blur();
        };
        input?.addEventListener('keydown', onEnter);
        // opening a result keeps the search in your recent searches
        const onOpen = (e) => { if (S.asked && e.target.closest('#search-results a[href^="#/title/"]')) rememberSearch(S.asked); };
        root.addEventListener('click', onOpen);
        const off = store.subscribe(() => update());
        if (T.failed) T.items = null;
        loadTrending();
        return () => { host = null; off(); clearTimeout(timer); input?.removeEventListener('keydown', onEnter); root.removeEventListener('click', onOpen); };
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
        recent(el) {
            const q = el.dataset.q;
            S.q = q;
            const input = host.querySelector('#search-input');
            input.value = q;
            input.blur();
            host.querySelector('[data-action=clear]').hidden = false;
            rememberSearch(q);
            clearTimeout(timer);
            run();
        },
        forget(el) {
            saveRecent(recentSearches().filter((r) => r !== el.dataset.q));
            update();
            (host.querySelector('.recent-q') || host.querySelector('.trending'))?.focus({ preventScroll: true });
        },
        clearRecent() {
            saveRecent([]);
            update();
            host.querySelector('.trending')?.focus({ preventScroll: true });
        },
    },
};
