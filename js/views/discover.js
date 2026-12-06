// Discover: one title at a time with everything you need to decide, then
// Pass, Later or Want to watch (buttons, swipes or arrow keys).

import { html, icon, poster, img, titleColour, morph, toast, openSheet, closeSheet, initials } from '../ui.js';
import { store } from '../store.js';
import { discoverPage, details, omdb, youtubeUrl, sourceStatus } from '../api.js';
import { addToWatchlist, pass, region, services, saveSettings } from '../actions.js';
import { buildDeck } from '../lib/discover.js';
import { releaseState } from '../lib/titles.js';
import { fullDate } from '../lib/dates.js';
import { runtime, plural, score, fmtNumber } from '../lib/format.js';
import { statusBanner } from '../components.js';
import { remember } from './title.js';

const CHIPS = [['all', 'All'], ['cinema', 'In cinemas'], ['streaming', 'Streaming'], ['series', 'New series']];
const SORTS = [['anticipated', 'Most anticipated'], ['date', 'Release date'], ['rated', 'Highest rated']];

const S = {
    chip: 'all', sort: 'anticipated', deck: [], i: 0, pages: {}, loading: false, error: null, exhausted: false,
    enriched: new Map(), omdb: new Map(), more: false, skipped: new Set(), configKey: null,
};

const seriesMode = () => store.settings.seriesMode || 'new';
const sourcesFor = (chip) => {
    const tv = seriesMode() === 'both' ? ['series', 'seasons'] : ['series'];
    return { all: ['cinema', 'streaming', ...tv], cinema: ['cinema'], streaming: ['streaming'], series: tv }[chip];
};

function reset() {
    Object.assign(S, { deck: [], i: 0, pages: {}, error: null, exhausted: false, more: false });
    S.configKey = `${S.chip}|${S.sort}|${seriesMode()}|${region()}`;
}

let host = null; // the view root while mounted

async function loadMore() {
    if (S.loading || S.exhausted) return;
    S.loading = true; update();
    const key = S.configKey;
    try {
        const kinds = sourcesFor(S.chip).filter((k) => !S.pages[k] || S.pages[k].page < S.pages[k].total);
        if (!kinds.length) { S.exhausted = true; return; }
        let fresh = [];
        // keep fetching until a page adds something (whole pages can be titles you already decided on)
        for (let tries = 0; tries < 4 && !fresh.length; tries++) {
            const results = await Promise.all(kinds.map(async (k) => {
                const page = (S.pages[k]?.page || 0) + 1;
                const r = await discoverPage(k, page, { region: region(), sort: S.sort });
                S.pages[k] = { page, total: r.totalPages };
                return r.items.map((it) => ({ ...it, source: k }));
            }));
            if (key !== S.configKey) return;
            // interleave the sources so All mixes cinema, streaming and series
            const mixed = [];
            for (let n = 0; n < Math.max(...results.map((r) => r.length)); n++) for (const r of results) if (r[n]) mixed.push(r[n]);
            const have = new Set(S.deck.map((d) => d.key));
            fresh = buildDeck(mixed.filter((m) => !have.has(m.key)), { decided: (k) => store.get('titles', k), seriesMode: seriesMode(), skipped: S.skipped });
            if (kinds.every((k) => S.pages[k].page >= S.pages[k].total)) break;
        }
        S.deck.push(...fresh);
        if (!fresh.length) S.exhausted = true;
        S.error = null;
    } catch (e) {
        S.error = e;
    } finally {
        S.loading = false;
        update();
        enrichAround();
    }
}

async function enrich(item) {
    if (!item || S.enriched.has(item.key)) return;
    S.enriched.set(item.key, null); // pending
    try {
        const meta = await details(item.mediaType, item.tmdbId, region());
        S.enriched.set(item.key, meta);
        if (current()?.key === item.key) update();
        if (meta?.imdbId) {
            const r = await omdb(meta.imdbId);
            S.omdb.set(item.key, r || false);
            if (current()?.key === item.key) update();
        } else S.omdb.set(item.key, false);
    } catch { S.enriched.delete(item.key); }
}

function enrichAround() {
    for (let n = S.i; n < S.i + 3; n++) enrich(S.deck[n]);
    if (S.deck.length - S.i < 6) loadMore();
}

const current = () => S.deck[S.i] || null;
const full = (item) => ({ ...item, ...(S.enriched.get(item.key) || {}), source: item.source, key: item.key });

// ─── Card ────────────────────────────────────────────────────────────

function kindTag(m) {
    if (m.mediaType === 'tv') return m.source === 'seasons' ? 'New season' : 'New series';
    return m.source === 'streaming' ? 'Streaming' : 'In cinemas';
}

function whenLine(m) {
    if (m.mediaType === 'tv') {
        const s = releaseState(m);
        if (m.source === 'seasons' && m.nextEpisode) return `Season ${m.nextEpisode.season}, episode ${m.nextEpisode.episode} on ${fullDate(m.nextEpisode.airDate)}`;
        if (s.kind === 'soon') return `Episode 1 on ${fullDate(s.date)}`;
        if (m.nextEpisode?.airDate) return `New episodes · next on ${fullDate(m.nextEpisode.airDate)}`;
        return m.firstAirDate ? `Started ${fullDate(m.firstAirDate)}` : 'Date not announced';
    }
    const s = releaseState(m);
    const mine = (m.providers?.stream || []).find((p) => services().includes(p.id));
    if (m.source === 'streaming') {
        const d = m.digitalDate || m.releaseDate;
        const where = mine?.name || m.providers?.stream?.[0]?.name;
        return where ? `On ${where}${s.kind === 'soon' ? ` from ${fullDate(d)}` : ''}` : (d ? `Streaming from ${fullDate(d)}` : 'Streaming');
    }
    if (s.kind === 'soon') return `In cinemas ${fullDate(s.date)}`;
    return m.cinemaDate ? `In cinemas since ${fullDate(m.cinemaDate)}` : (m.releaseDate ? `Released ${fullDate(m.releaseDate)}` : 'Date not announced');
}

function metaLine(m) {
    if (m.mediaType === 'tv') {
        return ['Series', m.numberOfSeasons ? plural(m.numberOfSeasons, 'season') : null, m.numberOfEpisodes ? plural(m.numberOfEpisodes, 'episode') : null, m.certification ? `certificate ${m.certification}` : null].filter(Boolean).join(' · ');
    }
    return [m.year, runtime(m.runtime), m.certification ? `certificate ${m.certification}` : null].filter(Boolean).join(' · ');
}

function scores(m) {
    const o = S.omdb.get(m.key);
    const pending = o === undefined && S.enriched.get(m.key) !== undefined;
    const tmdb = m.voteCount >= 10 && score(m.voteAverage)
        ? [score(m.voteAverage), `out of 10 from ${plural(m.voteCount, 'TMDB user')}`]
        : ['–', 'not enough TMDB ratings yet'];
    const imdb = o?.imdbRating ? [o.imdbRating.toFixed(1), `out of 10 from ${o.imdbVotes ? fmtNumber(o.imdbVotes) + ' ' : ''}IMDb users`] : ['–', pending ? 'checking IMDb' : 'no IMDb rating yet'];
    const rt = o?.rottenTomatoes != null ? [`${o.rottenTomatoes}%`, 'of Rotten Tomatoes critics positive'] : ['–', pending ? 'checking Rotten Tomatoes' : 'no Rotten Tomatoes score yet'];
    if ([tmdb, imdb, rt].every(([v]) => v === '–') && !pending) {
        return html`<p class="muted no-scores">${releaseState(m).kind === 'soon' ? 'No ratings yet: it is not out.' : 'No ratings yet from TMDB, IMDb or Rotten Tomatoes.'}</p>`;
    }
    return [tmdb, imdb, rt].map(([v, l]) => html`<div class="score"><span class="score-n${v === '–' ? ' none' : ''}">${v}</span><span class="score-l">${l}</span></div>`);
}

function whereChips(m) {
    const p = m.providers;
    const chips = [];
    for (const s of p?.stream || []) chips.push({ label: s.name, mine: services().includes(s.id) });
    chips.sort((a, b) => b.mine - a.mine);
    if (p?.rent?.length || p?.buy?.length) chips.push({ label: p.rent?.length ? 'Rent or buy' : 'Buy', mine: false });
    return chips.slice(0, 4).map((c) => html`<span class="where-chip${c.mine ? ' mine' : ''}"><span class="dot" aria-hidden="true"></span>${c.label}</span>`);
}

function storyHtml(m) {
    const story = m.overview || 'No story summary yet.';
    if (story.length <= 120) return html`<p class="story">${story}</p>`;
    const short = story.slice(0, story.lastIndexOf(' ', 120)) + '…';
    return html`<p class="story">${S.more ? story : short} <button type="button" class="link-btn" data-action="toggleStory" aria-expanded="${String(S.more)}">${S.more ? 'Less' : 'More'}</button></p>`;
}

function cardHtml() {
    const item = current();
    if (!item) {
        if (S.loading) return html`<div class="dcard dcard-empty" aria-busy="true"><p class="muted">Finding titles…</p></div>`;
        if (S.error) return html`<div class="dcard dcard-empty"><h2 class="display-md">Could not load titles</h2><p class="muted">${S.error.kind === 'network' ? 'You seem to be offline. Your lists still work.' : 'TMDB did not answer. Try again in a moment.'}</p><button type="button" class="btn btn-primary" data-action="retry">Try again</button></div>`;
        return html`<div class="dcard dcard-empty"><h2 class="display-md">You are all caught up</h2><p class="muted">You have decided on every title here. Try another tab or sort, or come back in a few days.</p><button type="button" class="btn btn-outline" data-action="openFilters">Change the sort</button></div>`;
    }
    const m = full(item);
    remember(m);
    const enriched = !!S.enriched.get(item.key);
    const credit = m.mediaType === 'tv' ? (m.creators?.length ? ['Created by', m.creators.join(', ')] : null) : (m.directors?.length ? ['Directed by', m.directors.join(', ')] : null);
    const bg = img(m.backdropPath, 'w780');
    return html`<article class="dcard" data-k="${m.key}" aria-label="${m.title}">
        <a class="dcard-top" href="#/title/${m.key}" style="--tint:${titleColour(m)}${bg ? `;--hero-img:url('${bg}')` : ''}" aria-label="Open details for ${m.title}">
            <span class="dcard-poster">${poster(m, { size: 'w185' })}</span>
            <span class="dcard-head">
                <span class="dcard-tags"><span class="tag">${kindTag(m)}</span><span class="dcard-pos">Title ${S.i + 1} of ${S.deck.length}${S.exhausted ? '' : ' so far'}</span></span>
                <span class="display-md dcard-title">${m.title}</span>
                <span class="dcard-line">${metaLine(m) || ' '}</span>
                ${m.genres?.length ? html`<span class="dcard-line">${m.genres.slice(0, 3).join(', ')}</span>` : ''}
                <span class="ticket ticket-sm">${whenLine(m)}</span>
            </span>
        </a>
        <div class="dcard-body">
            <div class="scores" aria-label="Ratings">${scores(m)}</div>
            ${enriched ? html`${whereChips(m).length ? html`<div class="where-chips">${whereChips(m)}</div>` : ''}
            ${credit ? html`<p class="credit"><span class="muted">${credit[0]}</span> <strong>${credit[1]}</strong></p>` : ''}
            ${m.cast?.length ? html`<div class="cast-row h-scroll" aria-label="Cast">${m.cast.slice(0, 8).map((c) => html`<span class="cast-mini"><span class="cast-face" aria-hidden="true">${c.profilePath ? html`<img src="${img(c.profilePath, 'w185')}" alt="" loading="lazy">` : initials(c.name)}</span><span class="cast-name">${c.name}</span><span class="cast-role">${c.character}</span></span>`)}</div>` : ''}` : html`<p class="muted loading-line">Loading cast and where to watch…</p>`}
            ${storyHtml(m)}
            ${m.trailer ? html`<a class="btn btn-outline btn-sm" href="${youtubeUrl(m.trailer.key)}" target="_blank" rel="noopener">${icon('play', 16)}Watch the trailer</a>` : ''}
        </div>
    </article>`;
}

function update() {
    if (!host) return;
    const card = host.querySelector('#discover-card');
    if (card) morph(card, cardHtml());
    const banner = host.querySelector('#discover-banner');
    if (banner) morph(banner, statusBanner());
    host.querySelectorAll('[data-decide]').forEach((b) => { b.disabled = !current(); });
}

// ─── Deciding ────────────────────────────────────────────────────────

function decide(kind, { from = '' } = {}) {
    const item = current();
    if (!item) return;
    const m = full(item);
    const at = S.i;
    let undo = null, message;
    if (kind === 'want') { undo = addToWatchlist(m, { quiet: true }); message = `Added to watchlist: ${m.title}.${m.mediaType === 'tv' ? ' We will tell you about new seasons.' : ''}`; }
    else if (kind === 'pass') { undo = pass(m, { quiet: true }); message = `Passed on ${m.title}.${m.mediaType === 'tv' ? ' You will not see later seasons either.' : ''}`; }
    else { S.skipped.add(m.key); message = `Saved for later: ${m.title}. It comes back next time.`; }
    S.i++; S.more = false;
    flyOut(kind, from);
    update();
    enterNext();
    enrichAround();
    toast(message, { undo: () => { undo?.(); S.skipped.delete(m.key); S.i = at; update(); enterNext(); } });
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The decided card leaves from wherever it is (mid-drag included) while the
 * next card settles in underneath, so nothing snaps back first.
 */
function flyOut(kind, from = '') {
    const el = host?.querySelector('.dcard');
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = '';
    el.dataset.hint = '';
    if (reducedMotion()) return;
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: 40, pointerEvents: 'none', transform: from, transition: 'none' });
    ghost.removeAttribute('id');
    document.body.appendChild(ghost);
    ghost.scrollTop = el.scrollTop;
    const to = kind === 'want' ? 'translateX(130%) rotate(14deg)' : kind === 'pass' ? 'translateX(-130%) rotate(-14deg)' : 'translateY(70%) scale(.9)';
    const anim = ghost.animate([{ transform: from || 'none', opacity: 1 }, { transform: to, opacity: 0 }], { duration: from ? 220 : 300, easing: 'cubic-bezier(.3, .6, .4, 1)', fill: 'forwards' });
    anim.onfinish = () => ghost.remove();
    setTimeout(() => ghost.remove(), 600);
}

/** The next card starts at the top and settles in. */
function enterNext() {
    const el = host?.querySelector('.dcard');
    if (!el) return;
    el.scrollTop = 0;
    el.style.transition = '';
    if (reducedMotion()) return;
    el.animate([{ transform: 'scale(.96)', opacity: 0.5 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}

const SLOP = 10;          // px of movement before a horizontal drag starts
const DISTANCE = 110;     // px: far enough to decide on release
const FLICK = 0.55;       // px per millisecond: fast enough to decide from a short flick

function swipe(root) {
    let start = null, dx = 0, dragging = false, card = null, frame = 0, samples = [];
    const paint = () => {
        frame = 0;
        if (!card) return;
        card.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
        card.dataset.hint = dx > 60 ? 'want' : dx < -60 ? 'pass' : '';
    };
    const down = (e) => {
        if (e.button > 0) return;
        card = e.target.closest('.dcard:not(.dcard-empty)');
        if (!card || e.target.closest('a[href^="http"], button')) { card = null; return; }
        start = { x: e.clientX, y: e.clientY }; dx = 0; dragging = false; samples = [];
    };
    const move = (e) => {
        if (!start || !card) return;
        const x = e.clientX - start.x, y = e.clientY - start.y;
        if (!dragging) {
            if (Math.abs(y) > SLOP && Math.abs(y) > Math.abs(x)) { start = null; card = null; return; }   // a scroll, not a swipe
            if (Math.abs(x) < SLOP || Math.abs(x) < Math.abs(y) * 1.2) return;
            dragging = true;
            start.x += Math.sign(x) * SLOP;   // begin from zero: no jump when the drag starts
            card.setPointerCapture?.(e.pointerId);
            card.style.transition = 'none';
        }
        dx = e.clientX - start.x;
        samples.push({ x: e.clientX, t: e.timeStamp });
        if (samples.length > 5) samples.shift();
        if (!frame) frame = requestAnimationFrame(paint);
    };
    const up = (e) => {
        if (!start || !card) { start = null; card = null; return; }
        const el = card;
        const was = dragging;
        start = null; card = null; dragging = false;
        if (frame) { cancelAnimationFrame(frame); frame = 0; }
        if (!was) return;
        e.preventDefault();
        const block = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
        el.addEventListener('click', block, { capture: true, once: true });
        setTimeout(() => el.removeEventListener('click', block, { capture: true }), 50);
        const first = samples[0], last = samples[samples.length - 1];
        const v = first && last && last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
        const goes = e.type !== 'pointercancel' && (Math.abs(dx) > DISTANCE || (Math.abs(dx) > 40 && Math.abs(v) > FLICK && Math.sign(v) === Math.sign(dx)));
        if (goes) {
            decide(dx > 0 ? 'want' : 'pass', { from: `translateX(${dx}px) rotate(${dx / 22}deg)` });
            return;
        }
        // not far enough: spring back
        el.style.transition = 'transform .32s cubic-bezier(.2, .9, .3, 1.15)';
        el.style.transform = '';
        el.dataset.hint = '';
        setTimeout(() => { el.style.transition = ''; }, 340);
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    return () => { root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up); };
}

function openFilters() {
    openSheet({
        label: 'Sort and filter',
        content: html`<h2 class="sheet-title">Sort</h2>
            <div class="radio-list" role="radiogroup" aria-label="Sort">${SORTS.map(([v, l]) => html`<label class="radio-row"><input type="radio" name="sort" value="${v}" ${S.sort === v ? 'checked' : ''}><span>${l}</span></label>`)}</div>
            <h2 class="sheet-title">Series</h2>
            <div class="radio-list" role="radiogroup" aria-label="Which series to show">
                <label class="radio-row"><input type="radio" name="series" value="new" ${seriesMode() === 'new' ? 'checked' : ''}><span><span class="row-title">New series only</span><span class="row-meta">First season not aired yet or started in the last 2 months</span></span></label>
                <label class="radio-row"><input type="radio" name="series" value="both" ${seriesMode() === 'both' ? 'checked' : ''}><span><span class="row-title">New series and new seasons</span><span class="row-meta">Also new seasons of series you have never watched</span></span></label>
            </div>
            <p class="muted small">A series you pass on stays hidden, whatever the season.</p>
            <button type="button" class="btn btn-primary btn-block" data-close>Done</button>`,
        mount(el, close) {
            el.querySelector('[data-close]').addEventListener('click', close);
            el.addEventListener('change', (e) => {
                if (e.target.name === 'sort') S.sort = e.target.value;
                if (e.target.name === 'series') saveSettings({ seriesMode: e.target.value });
                setTimeout(() => { reset(); window.dispatchEvent(new Event('mt:rerender')); loadMore(); }, 0);
            });
        },
    });
}

export default {
    tab: 'discover',
    manual: true,
    title: () => 'Discover',
    render() {
        const sortLabel = SORTS.find(([v]) => v === S.sort)[1];
        return html`<div class="page page-discover">
            <header class="page-head discover-head">
                <div class="head-row"><h1 class="display-lg">Discover</h1><button type="button" class="btn btn-outline btn-sm" data-action="openFilters" aria-label="Sort and filter. Sorted by ${sortLabel.toLowerCase()}">${icon('filter', 18)}${sortLabel}</button></div>
                <div class="tabs-underline" role="tablist" aria-label="What to show">${CHIPS.map(([v, l]) => html`<button type="button" role="tab" aria-selected="${String(S.chip === v)}" data-action="chip" data-v="${v}">${l}</button>`)}</div>
            </header>
            <div id="discover-banner">${statusBanner()}</div>
            <section class="discover-stage" aria-label="Title to decide on"><div id="discover-card">${cardHtml()}</div></section>
            <div class="decide" role="group" aria-label="Decide">
                <button type="button" class="btn btn-outline" data-action="pass" data-decide ${current() ? '' : 'disabled'}>${icon('close', 18)}Pass</button>
                <button type="button" class="btn btn-outline" data-action="later" data-decide ${current() ? '' : 'disabled'}>${icon('later', 18)}Later</button>
                <button type="button" class="btn btn-primary" data-action="want" data-decide ${current() ? '' : 'disabled'}>${icon('lists', 18)}Want to watch</button>
            </div>
        </div>`;
    },
    mount(root) {
        host = root;
        const key = `${S.chip}|${S.sort}|${seriesMode()}|${region()}`;
        if (key !== S.configKey) reset();
        // titles decided elsewhere since last time leave the deck
        S.deck = S.deck.filter((d, n) => n < S.i || !store.get('titles', d.key)?.status);
        if (S.i > S.deck.length) S.i = S.deck.length;
        update();
        if (!S.deck.length || S.deck.length - S.i < 6) loadMore(); else enrichAround();
        const offSwipe = swipe(root);
        const onKey = (e) => {
            if (document.body.classList.contains('sheet-open') || e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.key === 'ArrowRight') { e.preventDefault(); decide('want'); }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); decide('pass'); }
            else if (e.key === 'ArrowDown' && current()) { e.preventDefault(); decide('later'); }
        };
        document.addEventListener('keydown', onKey);
        const onRe = () => setTimeout(update, 0);
        window.addEventListener('mt:rerender', onRe);
        return () => { host = null; offSwipe(); document.removeEventListener('keydown', onKey); window.removeEventListener('mt:rerender', onRe); };
    },
    handlers: {
        chip(el) {
            if (S.chip === el.dataset.v) return;
            S.chip = el.dataset.v;
            reset();
            host.querySelectorAll('[data-action=chip]').forEach((b) => b.setAttribute('aria-selected', String(b === el)));
            update();
            loadMore();
        },
        want: () => decide('want'),
        pass: () => decide('pass'),
        later: () => decide('later'),
        toggleStory() { S.more = !S.more; update(); },
        retry() { S.error = null; S.exhausted = false; loadMore(); },
        openFilters,
    },
};

export { sourceStatus, closeSheet };
