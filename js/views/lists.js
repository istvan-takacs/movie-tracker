// Lists: Watchlist (grouped by when you can watch) and Watched (by month),
// plus the titles you passed on.

import { html, icon, poster } from '../ui.js';
import { store } from '../store.js';
import { restore, services } from '../actions.js';
import { openLogWatch } from '../sheets/logWatch.js';
import { metaOf, statusBanner, whereLine, daysToGo, sectionHead, posterTile } from '../components.js';
import { releaseState, lastWatch, nextEpisodeAfter, episodesBehind, whereToWatch } from '../lib/titles.js';
import { fullDate, monthYear, daysUntil, shortDate } from '../lib/dates.js';
import { runtime, plural } from '../lib/format.js';
import { watchedTotals } from '../lib/stats.js';

const ui = { wl: 'all', wd: 'all', sort: 'date' };
const titles = () => [...store.titles.values()];

function listTabs(active) {
    const wl = titles().filter((t) => t.status === 'watchlist').length;
    const wd = titles().filter((t) => (t.watches || []).length || t.status === 'watched').length;
    const tab = (id, href, label, n) => html`<a href="${href}" class="big-tab" ${active === id ? html`aria-current="page"` : ''}><span class="big-tab-label">${label}</span><span class="big-tab-n">${n}</span></a>`;
    return html`<nav class="big-tabs" aria-label="List">${tab('watchlist', '#/lists', 'Watchlist', wl)}${tab('watched', '#/lists/watched', 'Watched', wd)}</nav>`;
}

function chips(group, options) {
    return html`<div class="chips h-scroll" role="group" aria-label="Filter">${options.map(([v, l]) => html`<button type="button" class="chip" aria-pressed="${String(ui[group] === v)}" data-action="chip" data-group="${group}" data-v="${v}">${l}</button>`)}</div>`;
}

function rowMeta(t, meta, state) {
    if (meta.mediaType === 'tv') {
        if (t.progress) {
            const behind = episodesBehind(meta, t.progress);
            return `Series · ${behind ? `${plural(behind, 'new episode')} for you` : 'up to date'}`;
        }
        if (state.kind === 'soon') return `Series · ${fullDate(state.date)}`;
        return `Series${meta.numberOfSeasons ? ` · ${plural(meta.numberOfSeasons, 'season')}` : ''}`;
    }
    if (state.kind === 'soon') return `Film · ${fullDate(state.date)}`;
    if (state.inCinemas) return `Film · in cinemas since ${shortDate(state.date)}`;
    return ['Film', runtime(meta.runtime) || meta.year].filter(Boolean).join(' · ');
}

function watchlist() {
    const mine = services();
    let items = titles().filter((t) => t.status === 'watchlist').map((t) => ({ t, meta: metaOf(t), state: releaseState(t.meta) }));
    if (ui.wl === 'movie' || ui.wl === 'tv') items = items.filter((x) => x.t.mediaType === ui.wl);
    if (ui.wl === 'mine') items = items.filter((x) => whereToWatch(x.meta, mine).mine);
    const groups = [
        ['Out now', items.filter((x) => x.state.kind === 'out').sort((a, b) => (b.t.addedAt || '').localeCompare(a.t.addedAt || ''))],
        ['This week', items.filter((x) => x.state.kind === 'soon' && daysUntil(x.state.date) <= 7)],
        ['Later', items.filter((x) => x.state.kind === 'soon' && daysUntil(x.state.date) > 7)],
        ['Date not announced', items.filter((x) => x.state.kind === 'unknown')],
    ].map(([label, list]) => [label, label === 'Out now' ? list : list.sort((a, b) => (a.state.date || '').localeCompare(b.state.date || ''))]).filter(([, l]) => l.length);
    const total = titles().filter((t) => t.status === 'watchlist').length;
    return html`
        ${chips('wl', [['all', 'All'], ['movie', 'Films'], ['tv', 'Series'], ['mine', 'On my services']])}
        ${statusBanner()}
        ${!total ? html`<div class="empty-block"><h2 class="display-md">Your watchlist is empty</h2><p>Add titles from Discover or Search. They are grouped here by when you can watch them.</p><a class="btn btn-primary" href="#/discover">Open Discover</a></div>` : ''}
        ${total && !groups.length ? html`<p class="muted pad-y pad-x">Nothing matches this filter.${ui.wl === 'mine' && !mine.length ? ' Choose your streaming services in Settings first.' : ''}</p>` : ''}
        ${groups.map(([label, list]) => html`<section class="block-sm" data-k="g-${label}">
            ${sectionHead(label, { action: html`<span class="count">${plural(list.length, 'title')}</span>` })}
            ${list.map(({ t, meta, state }) => html`<div class="list-row" data-k="${t.key}">
                <a class="list-main" href="#/title/${t.key}"><span class="list-poster">${poster(meta, { size: 'w154' })}</span>
                    <span class="list-text"><span class="row-title">${meta.title}</span><span class="row-meta">${rowMeta(t, meta, state)}</span>${t.dateChange ? html`<span class="row-meta accent">Date moved from ${shortDate(t.dateChange.from)}</span>` : ''}${whereLine(meta)}</span></a>
                ${state.kind === 'out' ? (meta.mediaType === 'tv' && t.progress ? html`<a class="btn btn-sm btn-outline-accent" href="#/title/${t.key}">Episodes</a>` : html`<button type="button" class="btn btn-sm btn-outline-accent" data-action="log" data-key="${t.key}" aria-label="Log a watch of ${meta.title}">Watched</button>`) : state.kind === 'soon' ? daysToGo(state.date) : ''}
            </div>`)}
        </section>`)}
        ${total ? html`<p class="muted small center pad-y pad-x">Open a title for more: remove it, mark it as not interested or share it.</p>` : ''}`;
}

function watched() {
    let items = titles().filter((t) => (t.watches || []).length || t.status === 'watched');
    const totals = watchedTotals(items);
    if (ui.wd === 'movie' || ui.wd === 'tv') items = items.filter((t) => t.mediaType === ui.wd);
    if (ui.wd === 'rewatch') items = items.filter((t) => (t.watches || []).length > 1 || (t.watches || []).some((w) => w.rewatch));
    if (ui.wd === 'unrated') items = items.filter((t) => !t.rating);
    const rows = items.map((t) => ({ t, w: lastWatch(t), meta: metaOf(t) }));
    const sorters = {
        date: (a, b) => (b.w?.dateUnknown ? '' : b.w?.watchedAt || '').localeCompare(a.w?.dateUnknown ? '' : a.w?.watchedAt || ''),
        rating: (a, b) => (b.t.rating || 0) - (a.t.rating || 0) || a.meta.title.localeCompare(b.meta.title),
        title: (a, b) => a.meta.title.localeCompare(b.meta.title),
    };
    rows.sort(sorters[ui.sort]);
    const sortLabel = { date: 'date watched, newest first', rating: 'your rating, highest first', title: 'title, A to Z' }[ui.sort];
    let groups;
    if (ui.sort === 'date') {
        const map = new Map();
        for (const r of rows) { const g = r.w && !r.w.dateUnknown ? monthYear(r.w.watchedAt) : 'Date not recorded'; if (!map.has(g)) map.set(g, []); map.get(g).push(r); }
        groups = [...map.entries()];
    } else groups = [[ui.sort === 'rating' ? 'By your rating' : 'A to Z', rows]];
    return html`
        <div class="chips-row">${chips('wd', [['all', 'All'], ['movie', 'Films'], ['tv', 'Series'], ['rewatch', 'Rewatches'], ['unrated', 'Not rated']])}<button type="button" class="btn btn-outline btn-icon" data-action="sort" aria-label="Sort. Sorted by ${sortLabel}">${icon('sort', 20)}</button></div>
        ${totals.films + totals.series ? html`<section class="totals" aria-label="Summary"><div class="num"><span class="num-n">${totals.films}</span><span class="num-l">${totals.films === 1 ? 'film' : 'films'}</span></div><div class="num"><span class="num-n">${totals.series}</span><span class="num-l">series</span></div><div class="num"><span class="num-n accent">${totals.averageRating ?? '–'}</span><span class="num-l">average rating out of 10</span></div></section>` : html`<div class="empty-block"><h2 class="display-md">Nothing watched yet</h2><p>Log a watch from any title, including films you saw years ago.</p><a class="btn btn-primary" href="#/search">Search for a title</a></div>`}
        ${groups.map(([label, list]) => html`<section class="block-sm" data-k="g-${label}">
            ${sectionHead(label, { action: html`<span class="count">${plural(list.length, 'title')}</span>` })}
            <div class="grid-3">${list.map(({ t, w, meta }) => posterTile(meta, { rating: t.rating || null, caption: w && !w.dateUnknown ? (meta.mediaType === 'tv' && t.finishedAt ? `Finished ${shortDate(w.watchedAt)}` : fullDate(w.watchedAt)) : 'Date not recorded', sub: t.rating ? '' : 'Not rated' }))}</div>
        </section>`)}
        <a class="row-link" href="#/lists/passed">Titles you are not interested in ${icon('next', 16)}</a>`;
}

function passed() {
    const items = titles().filter((t) => t.status === 'passed').sort((a, b) => (b.decidedAt || '').localeCompare(a.decidedAt || ''));
    return html`<header class="page-head">${html`<a class="round-btn plain" href="#/lists/watched" aria-label="Back">${icon('back', 22)}</a>`}<h1 class="display-lg">Not interested</h1><p class="muted">${plural(items.length, 'title')}. Hidden from Discover and Search. A series stays hidden whatever the season.</p></header>
        ${items.map((t) => { const meta = metaOf(t); return html`<div class="list-row" data-k="${t.key}"><a class="list-main" href="#/title/${t.key}"><span class="list-poster">${poster(meta, { size: 'w154' })}</span><span class="list-text"><span class="row-title">${meta.title}</span><span class="row-meta">${meta.mediaType === 'tv' ? 'Series' : 'Film'}${meta.year ? ` · ${meta.year}` : ''} · passed ${shortDate(t.decidedAt)}</span></span></a><button type="button" class="btn btn-sm btn-outline" data-action="restore" data-key="${t.key}">Show again</button></div>`; })}
        ${!items.length ? html`<p class="muted pad-y pad-x">Nothing here. Titles you pass on in Discover appear here.</p>` : ''}`;
}

export default {
    tab: 'lists',
    title: (r) => ({ watchlist: 'Watchlist', watched: 'Watched', passed: 'Not interested' }[r.params.list]),
    render(route) {
        const list = route.params.list;
        if (list === 'passed') return html`<div class="page page-lists">${passed()}</div>`;
        return html`<div class="page page-lists"><header class="page-head">${listTabs(list)}</header>${list === 'watched' ? watched() : watchlist()}</div>`;
    },
    handlers: {
        chip(el) { ui[el.dataset.group] = el.dataset.v; window.dispatchEvent(new Event('mt:rerender')); },
        sort() { ui.sort = { date: 'rating', rating: 'title', title: 'date' }[ui.sort]; window.dispatchEvent(new Event('mt:rerender')); },
        log(el) { const t = store.get('titles', el.dataset.key); if (t) openLogWatch(metaOf(t)); },
        restore(el) { const t = store.get('titles', el.dataset.key); if (t) restore(metaOf(t)); },
    },
};
