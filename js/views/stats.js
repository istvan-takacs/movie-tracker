// Stats: your year in films and series. Every number says what it measures.

import { html } from '../ui.js';
import { store } from '../store.js';
import { sectionHead, metaOf, posterTile } from '../components.js';
import { yearSummary } from '../lib/stats.js';
import { MONTHS, yearOf, fullDate } from '../lib/dates.js';
import { plural, fmtNumber } from '../lib/format.js';

let year = new Date().getFullYear();

export default {
    tab: 'stats',
    title: () => 'Stats',
    render() {
        const titles = [...store.titles.values()];
        const years = [...new Set(titles.flatMap((t) => (t.watches || []).filter((w) => !w.dateUnknown).map((w) => yearOf(w.watchedAt))))].filter(Boolean).sort((a, b) => b - a);
        const thisYear = new Date().getFullYear();
        if (!years.includes(thisYear)) years.unshift(thisYear);
        if (!years.includes(year)) year = thisYear;
        const s = yearSummary(titles, year);
        const goal = store.settings.goal || null;
        const maxMonth = Math.max(1, ...s.months);
        const maxRating = Math.max(1, ...s.ratings.slice(1));
        const monthsShown = year === thisYear ? s.months.slice(0, new Date().getMonth() + 1) : s.months;
        const latest = s.watches.slice(0, 8);
        return html`<div class="page page-stats">
            <header class="page-head">
                <h1 class="display-lg">Stats</h1>
                ${years.length > 1 ? html`<div class="tabs-underline scroll-x" role="tablist" aria-label="Year">${years.map((y) => html`<button type="button" role="tab" aria-selected="${String(y === year)}" data-action="year" data-y="${y}">${y}</button>`)}</div>` : ''}
            </header>
            ${goal ? html`<section class="goal" aria-label="Yearly goal">
                <span class="eyebrow muted">Your ${year} goal</span>
                <span class="goal-n"><span class="display-xxl">${s.films}</span><span class="goal-of">of ${plural(goal, 'film')}</span></span>
                <div class="bar bar-lg" role="progressbar" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${s.films}" aria-label="${s.films} of ${goal} films watched"><span style="width:${Math.min(100, Math.round((s.films / goal) * 100))}%"></span></div>
                <span class="muted">${s.films >= goal ? 'Goal reached.' : `${plural(goal - s.films, 'film')} to go.`}</span>
            </section>` : html`<p class="muted pad-x">Set a yearly goal in <a class="accent" href="#/settings">Settings</a> to track it here.</p>`}
            <section class="totals totals-2" aria-label="Totals">
                <div class="num"><span class="num-n">${fmtNumber(s.hours)}</span><span class="num-l">hours of films watched</span></div>
                <div class="num"><span class="num-n">${s.films}</span><span class="num-l">${s.films === 1 ? 'film watched' : 'films watched'}</span></div>
                <div class="num"><span class="num-n">${s.series}</span><span class="num-l">series watched</span></div>
                <div class="num"><span class="num-n accent">${s.averageRating ?? '–'}</span><span class="num-l">average rating out of 10</span></div>
            </section>
            ${s.watches.length ? html`
            <section class="block-sm">${sectionHead('Films per month')}
                <div class="hbars">${monthsShown.map((n, i) => html`<div class="hbar"><span class="hbar-l">${MONTHS[i]}</span><span class="hbar-track"><span style="width:${Math.round((n / maxMonth) * 100)}%"></span></span><span class="hbar-n">${n}</span></div>`)}</div>
            </section>
            ${s.rated ? html`<section class="block-sm">${sectionHead('Your ratings', { note: `How many titles you gave each rating out of 10. ${plural(s.rated, 'rated watch', 'rated watches')} in ${year}.` })}
                <div class="cols" role="img" aria-label="${s.ratings.slice(1).map((n, i) => `${i + 1}: ${n}`).join(', ')}">${s.ratings.slice(1).map((n, i) => html`<div class="col"><span class="col-n">${n || ''}</span><span class="col-bar${i + 1 >= 7 && i + 1 <= 8 ? ' hot' : ''}" style="height:${Math.round((n / maxRating) * 100)}%"></span><span class="col-l">${i + 1}</span></div>`)}</div>
            </section>` : ''}
            ${s.cinema + s.streaming ? html`<section class="block-sm">${sectionHead('Cinema and streaming', { note: 'Watches where you recorded the place.' })}
                <div class="totals"><div class="num"><span class="num-n">${s.cinema}</span><span class="num-l">at the cinema</span></div><div class="num"><span class="num-n">${s.streaming}</span><span class="num-l">streaming</span></div></div>
            </section>` : ''}
            ${s.topGenres.length ? html`<section class="block-sm">${sectionHead('Top genres', { note: 'Films watched in each genre.' })}
                <ol class="rank">${s.topGenres.map(([g, n]) => html`<li><span class="row-title">${g}</span><span class="muted">${plural(n, 'film')}</span></li>`)}</ol>
            </section>` : ''}
            <section class="block-sm">${sectionHead(`Your ${year} so far`)}
                <div class="grid-4">${latest.map(({ title, watch }) => posterTile(metaOf(title), { rating: watch.rating, caption: fullDate(watch.watchedAt) }))}</div>
            </section>` : html`<div class="empty-block"><h2 class="display-md">Nothing logged in ${year}</h2><p>Log a watch from any film or series and your year fills in here.</p></div>`}
        </div>`;
    },
    handlers: {
        year(el) { year = Number(el.dataset.y); window.dispatchEvent(new Event('mt:rerender')); },
    },
};
