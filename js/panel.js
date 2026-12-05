// Desktop side panel (1200 px and wider): choosing a title on Home, Search,
// Lists or Stats shows it beside the list instead of leaving the page.
// Phones and narrower windows open the title page as before.

import { html, icon, img, titleColour, morph } from './ui.js';
import { store } from './store.js';
import { whereLine } from './components.js';
import { metaFor, kindTag, metaLine, ticketLine, loadFor, omdbFor } from './views/title.js';
import { openLogWatch } from './sheets/logWatch.js';
import { addToWatchlist, removeFromWatchlist } from './actions.js';
import { releaseState } from './lib/titles.js';
import { plural, score, fmtNumber } from './lib/format.js';

const WIDE = typeof matchMedia === 'function' ? matchMedia('(min-width: 1200px)') : { matches: false, addEventListener() {} };
const VIEWS = new Set(['home', 'search', 'lists', 'stats']);

let selected = null;
let el = null;
let currentTab = null;
let shownKey = null;

export const panelWide = () => WIDE.matches;

/** Two ratings, as in the mockup: TMDB, then Rotten Tomatoes (or IMDb when there is no critics score). */
function scores(m) {
    const o = omdbFor(m.key);
    const tmdb = m.voteCount >= 10 && score(m.voteAverage)
        ? [score(m.voteAverage), `out of 10 from ${plural(m.voteCount, 'TMDB user')}`]
        : ['–', 'not enough TMDB ratings yet'];
    const second = o?.rottenTomatoes != null
        ? [`${o.rottenTomatoes}%`, 'of Rotten Tomatoes critics positive']
        : o?.imdbRating
            ? [o.imdbRating.toFixed(1), `out of 10 from ${o.imdbVotes ? fmtNumber(o.imdbVotes) + ' ' : ''}IMDb users`]
            : ['–', o === undefined && m.imdbId ? 'checking Rotten Tomatoes' : 'no Rotten Tomatoes score yet'];
    if (tmdb[0] === '–' && second[0] === '–' && releaseState(m).kind === 'soon') return html`<p class="muted">No ratings yet: it is not out.</p>`;
    return html`<div class="panel-scores" aria-label="Ratings">${[tmdb, second].map(([v, l]) => html`<div class="score"><span class="score-n${v === '–' ? ' none' : ''}">${v}</span><span class="score-l">${l}</span></div>`)}</div>`;
}

function render() {
    const m = selected && metaFor(selected);
    if (!m) return '';
    const doc = store.get('titles', m.key);
    const bg = img(m.backdropPath, 'w780');
    const onList = doc?.status === 'watchlist';
    const tl = ticketLine(m, doc);
    return html`<div class="panel-hero" style="--tint:${titleColour(m)}${bg ? `;--hero-img:url('${bg}')` : ''}">
            <button type="button" class="round-btn panel-close" data-p="close" aria-label="Close the side panel">${icon('close', 20)}</button>
            <span class="tag">${kindTag(m)}</span>
            <h2 class="display-lg panel-title">${m.title}</h2>
            <span class="hero-meta">${metaLine(m)}</span>
        </div>
        <div class="panel-body">
            ${whereLine(m)}
            ${tl ? html`<span class="ticket">${tl}</span>` : ''}
            ${scores(m)}
            <p class="panel-story">${m.overview || 'No story summary yet.'}</p>
            <div class="panel-actions">
                <button type="button" class="btn btn-primary" data-p="log">${doc?.watches?.length ? 'Log another watch' : 'Log a watch'}</button>
                <a class="btn btn-outline" href="#/title/${m.key}">Full details</a>
            </div>
            <button type="button" class="btn btn-ghost panel-list" data-p="list" aria-pressed="${String(onList)}">${icon(onList ? 'check' : 'lists', 18)}${onList ? 'On your watchlist' : 'Add to watchlist'}</button>
        </div>`;
}

function markTiles() {
    const root = document.getElementById('view');
    root?.querySelectorAll('a[href^="#/title/"]').forEach((a) => {
        const on = !!selected && panelOpen() && a.getAttribute('href') === `#/title/${selected}`;
        a.classList.toggle('selected', on);
        if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
}

const panelOpen = () => WIDE.matches && VIEWS.has(currentTab) && !!selected;

/** Repaints the panel; call after every render of the current view. */
export function paintPanel(tab = currentTab) {
    currentTab = tab;
    if (!el) return;
    const open = panelOpen();
    document.body.classList.toggle('has-panel', open);
    el.hidden = !open;
    if (open) {
        if (shownKey !== selected) { el.innerHTML = render().toString(); el.scrollTop = 0; shownKey = selected; }
        else morph(el, render());
    } else shownKey = null;
    markTiles();
}

function select(key) {
    selected = key;
    loadFor(key);
    paintPanel();
    el?.querySelector('.panel-close')?.focus({ preventScroll: true });
}

export function closePanel() {
    if (!selected) return;
    const key = selected;
    selected = null;
    paintPanel();
    document.querySelector(`#view a[href="#/title/${key}"]`)?.focus({ preventScroll: true });
}

export function initPanel() {
    el = document.getElementById('panel');
    if (!el) return;
    // a title link on a list opens the panel instead of the page
    document.getElementById('view').addEventListener('click', (e) => {
        if (!WIDE.matches || !VIEWS.has(currentTab) || e.defaultPrevented) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        const a = e.target.closest('a[href^="#/title/"]');
        if (!a || e.target.closest('button')) return;
        const key = a.getAttribute('href').slice('#/title/'.length);
        if (!/^(movie|tv)_\d+$/.test(key)) return;
        e.preventDefault();
        select(key);
    });
    el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-p]');
        if (!b) return;
        const m = metaFor(selected);
        if (b.dataset.p === 'close') closePanel();
        else if (b.dataset.p === 'log' && m) openLogWatch(m);
        else if (b.dataset.p === 'list' && m) {
            if (store.get('titles', m.key)?.status === 'watchlist') removeFromWatchlist(m); else addToWatchlist(m);
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && panelOpen() && !document.body.classList.contains('sheet-open')) closePanel();
    });
    WIDE.addEventListener?.('change', () => paintPanel());
}
