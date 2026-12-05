// A film or series: what it is, ratings, where to watch, story, cast, your
// watches, and for series the episodes. Known details show at once; the rest
// arrives in one request.

import { html, icon, poster, img, titleColour, openSheet, initials, toast, safeUrl } from '../ui.js';
import { store } from '../store.js';
import { details, season as fetchSeason, omdb, youtubeUrl, imdbUrl, tmdbPageUrl } from '../api.js';
import { addToWatchlist, removeFromWatchlist, pass, restore, deleteWatch, setProgress, markNextEpisode, region, services } from '../actions.js';
import { openLogWatch } from '../sheets/logWatch.js';
import { backLink, metaOf } from '../components.js';
import { parseKey } from '../lib/normalize.js';
import { releaseState, nextEpisodeAfter, episodeAired, episodesBehind, daysOnList } from '../lib/titles.js';
import { fullDate, shortDate } from '../lib/dates.js';
import { runtime, plural, score, fmtNumber, regionName, capitalise } from '../lib/format.js';

const fetched = new Map();   // key → full meta
const ratings = new Map();   // key → OMDb ratings | false
const seasons = new Map();   // `${key}:${n}` → episodes
const ui = { season: new Map() };
let loadingKey = null, failed = null;

/** Details another screen already has, so this page can show them at once. */
export function remember(meta) {
    if (!meta?.key) return;
    const have = fetched.get(meta.key);
    if (meta.cast) { if (!have || have.partial) fetched.set(meta.key, { ...meta, at: Date.now() }); }
    else if (!have) fetched.set(meta.key, { ...meta, partial: true });
}

function metaFor(key) {
    const doc = store.get('titles', key);
    const f = fetched.get(key);
    if (f && !f.partial) return { ...f, key };
    if (doc?.meta) return { ...metaOf(doc), ...(f || {}), key };
    return f ? { ...f, key } : null;
}

function kindTag(m) {
    const s = releaseState(m);
    if (m.mediaType === 'tv') {
        const st = m.status === 'Ended' || m.status === 'Canceled' ? 'ended' : s.kind === 'soon' ? (s.what === 'season' ? `season ${s.season} coming` : 'coming soon') : m.inProduction || m.nextEpisode ? 'returning' : null;
        return ['Series', st].filter(Boolean).join(' · ');
    }
    return ['Film', s.kind === 'soon' ? 'coming soon' : s.inCinemas ? 'in cinemas' : s.kind === 'out' ? 'out now' : null].filter(Boolean).join(' · ');
}

function metaLine(m) {
    if (m.mediaType === 'tv') {
        const years = m.year ? (m.status === 'Ended' || m.status === 'Canceled') && m.lastAirDate ? `${m.year} to ${m.lastAirDate.slice(0, 4)}` : `${m.year} to now` : null;
        return [years, m.numberOfSeasons ? plural(m.numberOfSeasons, 'season') : null, m.runtime ? `${runtime(m.runtime)} an episode` : null, m.certification ? `certificate ${m.certification}` : null].filter(Boolean).join(' · ');
    }
    return [m.year, runtime(m.runtime), m.certification ? `certificate ${m.certification}` : null, m.genres?.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
}

function ticketLine(m, doc) {
    const s = releaseState(m);
    if (doc?.status === 'watchlist') {
        const d = daysOnList(doc);
        const since = `On your watchlist since ${shortDate(doc.addedAt)}${d ? ` · ${plural(d, 'day')}` : ''}`;
        if (s.kind === 'soon') return `${since} · out ${fullDate(s.date)}`;
        return since;
    }
    if (doc?.status === 'passed') return 'You passed on this. It is hidden from Discover.';
    if (s.kind === 'soon') return m.mediaType === 'movie' ? `${s.cinema ? 'In cinemas' : 'Out'} ${fullDate(s.date)}` : `${s.what === 'season' ? `Season ${s.season} starts` : 'Starts'} ${fullDate(s.date)}`;
    return '';
}

function scoresHtml(m) {
    const o = ratings.get(m.key);
    const cells = [];
    cells.push(m.voteCount >= 10 && score(m.voteAverage) ? [score(m.voteAverage), `out of 10 from ${plural(m.voteCount, 'TMDB user')}`] : ['–', 'not enough TMDB ratings yet']);
    cells.push(o?.imdbRating ? [o.imdbRating.toFixed(1), `out of 10 from ${o.imdbVotes ? fmtNumber(o.imdbVotes) + ' ' : ''}IMDb users`] : ['–', o === undefined && m.imdbId ? 'checking IMDb' : 'no IMDb rating yet']);
    cells.push(o?.rottenTomatoes != null ? [`${o.rottenTomatoes}%`, 'of Rotten Tomatoes critics positive', true] : ['–', o === undefined && m.imdbId ? 'checking Rotten Tomatoes' : 'no Rotten Tomatoes score yet']);
    const none = cells.every(([v]) => v === '–') && (o !== undefined || !m.imdbId);
    if (none) return html`<p class="muted pad-x no-scores-lg">${releaseState(m).kind === 'soon' ? 'No ratings yet: it is not out.' : 'No ratings yet from TMDB, IMDb or Rotten Tomatoes.'}</p>`;
    return html`<section class="scores scores-lg" aria-label="Ratings">${cells.map(([v, l, hot]) => html`<div class="score"><span class="score-n${v === '–' ? ' none' : ''}${hot ? ' accent' : ''}">${v}</span><span class="score-l">${l}</span></div>`)}</section>
        <details class="explain"><summary>What do these ratings mean?</summary><p>TMDB and IMDb ratings are averages of what their users gave, out of 10. The Rotten Tomatoes number is the share of professional critics whose review was positive, not an average score.</p></details>`;
}

function whereHtml(m) {
    const p = m.providers;
    const mine = services();
    const rows = [];
    const streams = [...(p?.stream || [])].sort((a, b) => mine.includes(b.id) - mine.includes(a.id));
    for (const s of streams.slice(0, 4)) {
        const own = mine.includes(s.id);
        rows.push(html`<div class="where-row"><span class="logo">${s.logoPath ? html`<img src="${img(s.logoPath, 'w92')}" alt="" loading="lazy">` : initials(s.name)}</span><span class="where-text"><span class="row-title">${s.name}</span><span class="row-meta ${own ? 'good' : ''}">${own ? 'Included with your subscription' : 'Streaming'}</span></span>${p.link ? html`<a class="btn btn-sm ${own ? 'btn-primary' : 'btn-outline'}" href="${safeUrl(p.link)}" target="_blank" rel="noopener">Open</a>` : ''}</div>`);
    }
    const stores = new Set([...(p?.rent || []), ...(p?.buy || [])].map((x) => x.id)).size;
    if (stores) rows.push(html`<div class="where-row"><span class="logo">${icon('store', 20)}</span><span class="where-text"><span class="row-title">${p.rent?.length ? 'Rent or buy' : 'Buy'}</span><span class="row-meta">${plural(stores, 'store')}${p.link ? ' · prices on TMDB' : ''}</span></span>${p.link ? html`<a class="btn btn-sm btn-outline" href="${safeUrl(p.link)}" target="_blank" rel="noopener">See</a>` : ''}</div>`);
    const s = releaseState(m);
    if (!rows.length) {
        const text = m.mediaType === 'movie' && s.inCinemas ? 'In cinemas now.' : s.kind === 'soon' ? `Not out yet. ${m.mediaType === 'movie' && s.cinema ? 'In cinemas' : 'Out'} ${fullDate(s.date)}.` : 'Not available to stream, rent or buy here yet.';
        rows.push(html`<p class="muted pad-y">${text}</p>`);
    }
    return html`<section class="block-sm"><h2 class="h-rule">Where to watch in ${regionName(region())}</h2>${rows}<p class="muted small">Availability from JustWatch through TMDB.</p></section>`;
}

function episodesHtml(m, doc) {
    if (m.mediaType !== 'tv' || !m.seasons?.length) return '';
    const progress = doc?.progress;
    const next = nextEpisodeAfter(m, progress);
    const cur = ui.season.get(m.key) || next?.season || progress?.season || m.seasons[m.seasons.length - 1].season;
    const eps = seasons.get(`${m.key}:${cur}`);
    const seasonMeta = m.seasons.find((s) => s.season === cur);
    const done = (s, e) => !!progress && (s < progress.season || (s === progress.season && e <= progress.episode));
    const behind = episodesBehind(m, progress);
    const list = eps || Array.from({ length: seasonMeta?.episodes || 0 }, (_, i) => ({ season: cur, episode: i + 1, name: `Episode ${i + 1}` }));
    return html`<section class="block-sm" id="episodes">
        ${next ? html`<div class="up-next"><span class="up-num"><span class="eyebrow muted">Episode</span><span class="display-xl accent">${next.episode}</span><span class="muted small">of ${(m.seasons.find((s) => s.season === next.season) || {}).episodes || '?'}</span></span><span class="up-text"><span class="eyebrow muted">Up next · season ${next.season}</span><span class="display-sm">${(seasons.get(`${m.key}:${next.season}`) || [])[next.episode - 1]?.name || `Episode ${next.episode}`}</span><span class="row-meta ${episodeAired(m, next) ? 'good' : ''}">${episodeAired(m, next) ? 'Available now' : m.nextEpisode?.season === next.season && m.nextEpisode?.episode === next.episode && m.nextEpisode.airDate ? `Airs ${fullDate(m.nextEpisode.airDate)}` : 'Not aired yet'}</span></span></div>
        <p class="muted small">${behind > 0 ? `${plural(behind, 'aired episode')} to catch up on` : progress ? 'You are up to date' : 'Not started'}</p>` : progress ? html`<p class="good">You have watched every episode so far.</p>` : ''}
        <div class="tabs-underline scroll-x" role="tablist" aria-label="Season">${m.seasons.map((s) => html`<button type="button" role="tab" aria-selected="${String(s.season === cur)}" data-action="season" data-n="${s.season}">Season ${s.season}${progress && done(s.season, s.episodes) ? ' · watched' : ''}</button>`)}</div>
        <ol class="episodes">${list.map((e) => {
            const watched = done(e.season, e.episode);
            const aired = e.airDate ? e.airDate <= new Date().toISOString().slice(0, 10) : episodeAired(m, e);
            return html`<li class="episode${watched ? ' watched' : ''}${aired ? '' : ' future'}" data-k="e${e.season}-${e.episode}">
                <span class="ep-n">${e.episode}</span>
                <span class="ep-text"><span class="row-title">${e.name}</span><span class="row-meta">${[e.airDate ? `${aired ? 'Aired' : 'Airs'} ${fullDate(e.airDate)}` : null, e.runtime ? runtime(e.runtime) : null].filter(Boolean).join(' · ')}</span></span>
                <button type="button" class="check-btn" data-action="episode" data-s="${e.season}" data-e="${e.episode}" aria-pressed="${String(watched)}" aria-label="${watched ? `Episode ${e.episode} watched. Mark as not watched` : `Mark episode ${e.episode} as watched`}" ${aired || watched ? '' : 'disabled'}>${icon('check', 20)}</button>
            </li>`;
        })}</ol>
        <p class="muted small">Marking an episode as watched also marks the earlier ones.</p>
    </section>`;
}

function watchesHtml(m, doc) {
    const ws = [...(doc?.watches || [])].sort((a, b) => (b.watchedAt || '').localeCompare(a.watchedAt || ''));
    if (!ws.length) return '';
    const where = { cinema: 'at the cinema', streaming: 'streaming', other: null };
    return html`<section class="block-sm"><h2 class="h-rule">Your watches</h2>${ws.map((w) => html`<div class="watch-row" data-k="${w.id}">
        <span class="watch-rating">${w.rating ? html`<span class="badge-inline">${w.rating}</span>` : html`<span class="muted small">Not rated</span>`}</span>
        <span class="where-text"><span class="row-title">${w.dateUnknown ? 'Date not recorded' : fullDate(w.watchedAt)}</span><span class="row-meta">${[w.rating ? `${w.rating} out of 10` : null, where[w.where], w.rewatch ? 'rewatch' : null].filter(Boolean).join(' · ')}</span>${w.note ? html`<span class="watch-note">${w.note}</span>` : ''}</span>
        <button type="button" class="btn btn-sm btn-ghost" data-action="deleteWatch" data-id="${w.id}" aria-label="Delete this watch">Delete</button>
    </div>`)}</section>`;
}

function castHtml(m) {
    if (!m.cast?.length) return '';
    return html`<section class="block-sm flush"><h2 class="h-rule pad-x">Cast</h2><div class="h-scroll cast-big">${m.cast.map((c) => html`<span class="cast-card"><span class="cast-photo" style="--poster-bg:${titleColour({ title: c.name })}">${c.profilePath ? html`<img src="${img(c.profilePath, 'w185')}" alt="" loading="lazy">` : html`<span class="cast-initials">${initials(c.name)}</span>`}</span><span class="cast-name">${c.name}</span><span class="cast-role">${c.character}</span></span>`)}</div></section>`;
}

function actionBar(m, doc) {
    const onList = doc?.status === 'watchlist';
    if (m.mediaType === 'tv') {
        const next = nextEpisodeAfter(m, doc?.progress);
        const can = next && episodeAired(m, next);
        return html`<div class="action-bar">
            ${can ? html`<button type="button" class="btn btn-primary" data-action="nextEpisode">Mark episode ${next.episode} as watched</button>` : html`<button type="button" class="btn btn-primary" data-action="log">${doc?.watches?.length ? 'Log another watch' : 'Rate the series'}</button>`}
            ${can ? html`<button type="button" class="btn btn-outline" data-action="log">Rate the series</button>` : html`<button type="button" class="btn btn-outline" data-action="toggleList" aria-pressed="${String(onList)}">${icon(onList ? 'check' : 'lists', 18)}${onList ? 'On watchlist' : 'Watchlist'}</button>`}
            <button type="button" class="btn btn-outline btn-icon" data-action="more" aria-label="More actions">${icon('more', 22)}</button>
        </div>`;
    }
    return html`<div class="action-bar">
        <button type="button" class="btn btn-primary" data-action="log">${doc?.watches?.length ? 'Log another watch' : 'Log a watch'}</button>
        <button type="button" class="btn btn-outline" data-action="toggleList" aria-pressed="${String(onList)}">${icon(onList ? 'check' : 'lists', 18)}${onList ? 'On watchlist' : 'Add to watchlist'}</button>
        <button type="button" class="btn btn-outline btn-icon" data-action="more" aria-label="More actions">${icon('more', 22)}</button>
    </div>`;
}

async function load(key, rerender) {
    const p = parseKey(key);
    if (!p || loadingKey === key) return;
    loadingKey = key; failed = null;
    try {
        const m = await details(p.mediaType, p.tmdbId, region());
        if (m) {
            fetched.set(key, { ...m, at: Date.now() });
            // keep the saved copy fresh, so lists show the latest dates
            if (store.get('titles', key)) { const { key: _k, ...rest } = m; store.save('titles', key, { meta: rest, metaFetchedAt: new Date().toISOString() }); }
            rerender();
            if (m.mediaType === 'tv' && m.seasons?.length) {
                const doc = store.get('titles', key);
                const n = ui.season.get(key) || nextEpisodeAfter(m, doc?.progress)?.season || m.seasons[m.seasons.length - 1].season;
                loadSeason(key, p.tmdbId, n, rerender);
            }
            if (m.imdbId && !ratings.has(key)) { ratings.set(key, (await omdb(m.imdbId)) || false); rerender(); }
            else if (!m.imdbId) ratings.set(key, false);
        }
    } catch (e) {
        failed = e; rerender();
    } finally { loadingKey = null; }
}

async function loadSeason(key, id, n, rerender) {
    const k = `${key}:${n}`;
    if (seasons.has(k)) return;
    try { seasons.set(k, await fetchSeason(id, n)); rerender(); } catch { /* the list falls back to numbered episodes */ }
}

let rerenderFn = () => window.dispatchEvent(new Event('mt:rerender'));

export default {
    tab: null,
    hideTabs: true,
    title: (r) => metaFor(r.params.key)?.title,
    render(route) {
        const key = route.params.key;
        const m = metaFor(key);
        const doc = store.get('titles', key);
        if (!m) {
            return html`<div class="page page-title"><div class="title-top plain">${backLink()}</div><div class="empty-block">${failed ? html`<h1 class="display-md">Could not load this title</h1><p class="muted">${failed.kind === 'network' ? 'You seem to be offline.' : 'TMDB did not answer.'}</p><button type="button" class="btn btn-primary" data-action="retry">Try again</button>` : html`<p class="muted" aria-busy="true">Loading…</p>`}</div></div>`;
        }
        const bg = img(m.backdropPath, 'w1280');
        const credit = m.mediaType === 'tv' ? (m.creators?.length ? `Created by ${m.creators.join(', ')}` : '') : (m.directors?.length ? `Directed by ${m.directors.join(', ')}` : '');
        const tl = ticketLine(m, doc);
        const partial = !fetched.get(key) || fetched.get(key).partial;
        return html`<div class="page page-title">
            <section class="title-hero" style="--tint:${titleColour(m)}${bg ? `;--hero-img:url('${bg}')` : ''}">
                <div class="title-top">${backLink()}${navigator.share ? html`<button type="button" class="round-btn" data-action="share" aria-label="Share">${icon('share', 20)}</button>` : ''}</div>
                <div class="title-head">
                    <span class="title-poster">${poster(m, { size: 'w342', label: true })}</span>
                    <div class="title-words">
                        <span class="tag">${kindTag(m)}</span>
                        <h1 class="display-xl">${m.title}</h1>
                        <span class="hero-meta">${metaLine(m)}</span>
                        ${credit ? html`<span class="hero-meta">${credit}</span>` : ''}
                    </div>
                </div>
            </section>
            <div class="title-body">
                ${tl ? html`<div class="pad-x"><span class="ticket">${tl}</span></div>` : ''}
                ${scoresHtml(m)}
                ${partial ? html`<p class="muted pad-x" aria-busy="true">Loading where to watch, cast and more…</p>` : whereHtml(m)}
                <section class="block-sm"><h2 class="h-rule">Story</h2><p class="story-lg">${m.overview || 'No story summary yet.'}</p>${m.trailer ? html`<a class="btn btn-outline" href="${youtubeUrl(m.trailer.key)}" target="_blank" rel="noopener">${icon('play', 18)}Watch the trailer</a>` : ''}</section>
                ${episodesHtml(m, doc)}
                ${watchesHtml(m, doc)}
                ${castHtml(m)}
                <p class="muted small pad-x">Film and series data from TMDB.</p>
            </div>
            ${actionBar(m, doc)}
        </div>`;
    },
    mount(root, route, rerender) {
        rerenderFn = rerender;
        const key = route.params.key;
        const f = fetched.get(key);
        if (!f || f.partial || Date.now() - (f.at || 0) > 3600000) load(key, () => window.dispatchEvent(new Event('mt:rerender')));
    },
    handlers: {
        retry(el, e, route) { failed = null; load(route.params.key, () => window.dispatchEvent(new Event('mt:rerender'))); window.dispatchEvent(new Event('mt:rerender')); },
        log(el, e, route) { openLogWatch(metaFor(route.params.key)); },
        toggleList(el, e, route) {
            const m = metaFor(route.params.key);
            if (store.get('titles', m.key)?.status === 'watchlist') removeFromWatchlist(m); else addToWatchlist(m);
        },
        nextEpisode(el, e, route) { markNextEpisode(metaFor(route.params.key)); },
        episode(el, e, route) {
            const m = metaFor(route.params.key);
            const s = Number(el.dataset.s), ep = Number(el.dataset.e);
            const watched = el.getAttribute('aria-pressed') === 'true';
            if (!watched) return setProgress(m, { season: s, episode: ep });
            // unmark: progress goes back to the episode before
            if (ep > 1) return setProgress(m, { season: s, episode: ep - 1 });
            const prev = (m.seasons || []).filter((x) => x.season < s && x.episodes > 0).pop();
            setProgress(m, prev ? { season: prev.season, episode: prev.episodes } : null);
        },
        season(el, e, route) {
            const key = route.params.key;
            const n = Number(el.dataset.n);
            ui.season.set(key, n);
            rerenderFn();
            loadSeason(key, parseKey(key).tmdbId, n, () => window.dispatchEvent(new Event('mt:rerender')));
        },
        deleteWatch(el, e, route) { deleteWatch(metaFor(route.params.key), el.dataset.id); },
        share(el, e, route) {
            const m = metaFor(route.params.key);
            navigator.share?.({ title: m.title, url: tmdbPageUrl(m.mediaType, m.tmdbId) }).catch(() => null);
        },
        more(el, e, route) {
            const m = metaFor(route.params.key);
            const doc = store.get('titles', m.key);
            openSheet({
                label: 'More actions',
                content: html`<div class="menu">
                    ${m.imdbId ? html`<a class="menu-row" href="${imdbUrl(m.imdbId)}" target="_blank" rel="noopener">Open on IMDb</a>` : ''}
                    <a class="menu-row" href="${tmdbPageUrl(m.mediaType, m.tmdbId)}" target="_blank" rel="noopener">Open on TMDB</a>
                    ${doc?.status === 'watchlist' ? html`<button type="button" class="menu-row" data-m="remove">Remove from watchlist</button>` : ''}
                    ${m.mediaType === 'tv' && doc?.progress ? html`<button type="button" class="menu-row" data-m="clear">Clear episode progress</button>` : ''}
                    ${doc?.status === 'passed' ? html`<button type="button" class="menu-row" data-m="restore">Show in Discover again</button>` : html`<button type="button" class="menu-row danger" data-m="pass">Not interested · hide from Discover${m.mediaType === 'tv' ? ', every season' : ''}</button>`}
                </div>`,
                mount(body, close) {
                    body.addEventListener('click', (ev) => {
                        const b = ev.target.closest('[data-m]');
                        if (!b) return;
                        close();
                        if (b.dataset.m === 'remove') removeFromWatchlist(m);
                        if (b.dataset.m === 'pass') pass(m);
                        if (b.dataset.m === 'restore') restore(m);
                        if (b.dataset.m === 'clear') setProgress(m, null);
                    });
                },
            });
        },
    },
};

export { toast, capitalise, metaFor, kindTag, metaLine, ticketLine };

/** For the desktop side panel: fetch full details unless a fresh copy is here. */
export function loadFor(key) {
    const f = fetched.get(key);
    if (!f || f.partial || Date.now() - (f.at || 0) > 3600000) load(key, () => window.dispatchEvent(new Event('mt:rerender')));
}
export const omdbFor = (key) => ratings.get(key);

