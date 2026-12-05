// Home: continue watching, out now on your list, coming soon, date changes,
// recently watched.

import { html, icon, poster, img, titleColour, initials } from '../ui.js';
import { store } from '../store.js';
import { services as svc } from '../services.js';
import { sectionHead, statusBanner, metaOf, whereLine, daysToGo, releaseLine, posterTile } from '../components.js';
import { markNextEpisode, dismissDateChange } from '../actions.js';
import { releaseState, nextEpisodeAfter, episodeAired, episodesBehind, lastWatch } from '../lib/titles.js';
import { fullDate, isoDay, daysBetween, duration } from '../lib/dates.js';
import { runtime } from '../lib/format.js';

const titles = () => [...store.titles.values()];

function continueWatching() {
    return titles()
        .filter((t) => t.mediaType === 'tv' && t.status === 'watchlist' && t.progress)
        .map((t) => ({ t, meta: metaOf(t), next: nextEpisodeAfter(t.meta, t.progress) }))
        .filter((x) => x.next && episodeAired(x.meta, x.next))
        .sort((a, b) => (b.t.progressAt || '').localeCompare(a.t.progressAt || ''))[0] || null;
}

function hero(cw) {
    const today = fullDate(isoDay());
    const avatar = html`<a class="avatar" href="#/settings" aria-label="Profile and settings">${svc.user && !svc.user.isAnonymous ? initials(svc.user.displayName, 'Me') : icon('settings', 22)}</a>`;
    if (!cw) {
        return html`<section class="hero hero-plain"><div class="hero-top"><span class="eyebrow">${today}</span>${avatar}</div><h1 class="display-xl">Movie<br><span class="accent">Tracker</span></h1></section>`;
    }
    const { meta, next, t } = cw;
    const ep = next.season === meta.nextEpisode?.season && next.episode === meta.nextEpisode?.episode ? meta.nextEpisode : next.season === meta.lastEpisode?.season && next.episode === meta.lastEpisode?.episode ? meta.lastEpisode : null;
    const season = (meta.seasons || []).find((s) => s.season === next.season);
    const done = t.progress.season === next.season ? t.progress.episode : 0;
    const behind = episodesBehind(meta, t.progress);
    const bg = img(meta.backdropPath, 'w780');
    return html`<section class="hero" style="--tint:${titleColour(meta)}${bg ? `;--hero-img:url('${bg}')` : ''}">
        <div class="hero-top"><span class="eyebrow">${today}</span>${avatar}</div>
        <div class="hero-body">
            <span class="tag">Continue watching</span>
            <h1 class="display-xl">${meta.title}</h1>
            <span class="hero-meta">Season ${next.season}, episode ${next.episode}${ep?.name ? ` · “${ep.name}”` : ''}${meta.runtime ? ` · ${runtime(meta.runtime)}` : ''}</span>
            ${season ? html`<div class="progress"><div class="bar"><span style="width:${Math.round((done / season.episodes) * 100)}%"></span></div><span>${done} of ${season.episodes} episodes in season ${next.season}${behind > 1 ? ` · ${behind} to catch up on` : ''}</span></div>` : ''}
            <div class="hero-actions"><button type="button" class="btn btn-primary" data-action="nextEpisode" data-key="${t.key}">Mark episode ${next.episode} as watched</button><a class="btn btn-ghost-light" href="#/title/${t.key}">Details</a></div>
        </div>
    </section>`;
}

export default {
    tab: 'home',
    render() {
        const all = titles();
        const cw = continueWatching();
        const list = all.filter((t) => t.status === 'watchlist').map((t) => ({ t, meta: metaOf(t), state: releaseState(t.meta) }));
        const outNow = list.filter((x) => x.state.kind === 'out' && x.t.key !== cw?.t.key && !(x.t.mediaType === 'tv' && x.t.progress))
            .sort((a, b) => (b.state.date || '').localeCompare(a.state.date || ''));
        const soon = list.filter((x) => x.state.kind === 'soon').sort((a, b) => a.state.date.localeCompare(b.state.date));
        const moved = all.filter((t) => t.dateChange && t.status === 'watchlist');
        const recent = all.flatMap((t) => (t.watches || []).filter((w) => !w.dateUnknown).map((w) => ({ t, w })))
            .sort((a, b) => (b.w.watchedAt || '').localeCompare(a.w.watchedAt || ''))
            .filter((x, i, arr) => arr.findIndex((y) => y.t.key === x.t.key) === i).slice(0, 8);
        const empty = !all.some((t) => t.status === 'watchlist' || t.status === 'watched');

        return html`<div class="page page-home">
            ${hero(cw)}
            <div class="stack">
                ${statusBanner()}
                ${empty ? html`<section class="empty-block"><h2 class="display-md">Find something to watch</h2><p>Swipe through what is new in cinemas and on streaming, or search for a film you have already seen to log it.</p><div class="row-actions"><a class="btn btn-primary" href="#/discover">Open Discover</a><a class="btn btn-outline" href="#/search">Search</a></div></section>` : ''}
                ${moved.map((t) => {
                    const days = daysBetween(t.dateChange.from, t.dateChange.to);
                    return html`<div class="notice ticket-block" role="note" data-k="moved-${t.key}"><span class="eyebrow accent">Release date moved</span><span>${t.meta.title} now comes out on ${fullDate(t.dateChange.to)}, ${duration(days)} ${days > 0 ? 'later' : 'earlier'}.</span><button type="button" class="link-btn" data-action="dismissMoved" data-key="${t.key}">Got it</button></div>`;
                })}
                ${outNow.length ? html`<section class="block">
                    ${sectionHead('Out now on your list', { action: html`<a class="see-all" href="#/lists">See all ${outNow.length}</a>` })}
                    <div class="h-scroll">${outNow.slice(0, 10).map(({ meta }) => html`<a class="rail-item" href="#/title/${meta.key}" data-k="${meta.key}">${poster(meta)}<span class="rail-title">${meta.title}</span>${whereLine(meta)}</a>`)}</div>
                </section>` : ''}
                ${soon.length ? html`<section class="block pad">
                    ${sectionHead('Coming soon')}
                    ${soon.slice(0, 5).map(({ meta, state }) => html`<a class="soon-row" href="#/title/${meta.key}" data-k="${meta.key}">${daysToGo(state.date)}<span class="soon-text"><span class="row-title">${meta.title}</span><span class="row-meta">${releaseLine(meta)}</span></span><span class="soon-poster">${poster(meta, { size: 'w154' })}</span></a>`)}
                    ${soon.length > 5 ? html`<a class="see-all" href="#/lists">${soon.length - 5} more coming soon</a>` : ''}
                </section>` : ''}
                ${recent.length ? html`<section class="block pad">
                    ${sectionHead('Recently watched', { note: 'Your rating out of 10 is on each poster.' })}
                    <div class="grid-4">${recent.slice(0, 8).map(({ t, w }) => posterTile(metaOf(t), { rating: w.rating }))}</div>
                </section>` : ''}
            </div>
        </div>`;
    },
    handlers: {
        nextEpisode(el) { const t = store.get('titles', el.dataset.key); if (t) markNextEpisode(metaOf(t)); },
        dismissMoved(el) { dismissDateChange(el.dataset.key); },
    },
};

export { lastWatch };
