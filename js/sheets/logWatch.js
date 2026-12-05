// Log a watch: when, where, an optional rating out of 10, rewatch and a note.
// Works for any title, including ones you watched years ago.

import { html, openSheet, morph } from '../ui.js';
import { store } from '../store.js';
import { details } from '../api.js';
import { logWatch, region } from '../actions.js';
import { filmNumberInYear, genreAverage } from '../lib/stats.js';
import { daysOnList } from '../lib/titles.js';
import { isoDay, addDays, fullDate, yearOf } from '../lib/dates.js';
import { RATING_WORDS, ordinal } from '../lib/format.js';

export function openLogWatch(metaIn, { rating = null } = {}) {
    let meta = { ...metaIn };
    const doc = store.get('titles', meta.key);
    const today = isoDay();
    const S = {
        rating,
        when: 'today', date: today,
        where: doc?.mediaType === 'tv' || meta.mediaType === 'tv' ? 'streaming' : null,
        rewatch: !!doc?.watches?.length, note: '', noteOpen: false,
    };
    const day = () => (S.when === 'today' ? today : S.when === 'yesterday' ? addDays(today, -1) : S.date);
    const tv = meta.mediaType === 'tv';

    const numbers = () => {
        const all = [...store.titles.values()];
        const cells = [];
        if (!tv) {
            const n = filmNumberInYear(all, day(), meta.key);
            cells.push([ordinal(n), `film you watched in ${yearOf(day())}`]);
            if (meta.runtime) cells.push([meta.runtime, 'minutes long']);
        } else {
            if (meta.numberOfEpisodes) cells.push([meta.numberOfEpisodes, 'episodes in all']);
            if (meta.runtime) cells.push([meta.runtime, 'minutes an episode']);
        }
        const d = daysOnList(doc);
        if (doc?.status === 'watchlist' && d != null) cells.push([d, d === 1 ? 'day on your watchlist' : 'days on your watchlist']);
        return cells.slice(0, 3);
    };
    const compare = () => {
        const g = meta.genres?.[0];
        const avg = g ? genreAverage([...store.titles.values()].filter((t) => t.key !== meta.key), g) : null;
        if (!avg) return '';
        const lower = g.toLowerCase();
        const kind = tv ? 'series' : 'films';
        if (!S.rating) return `Your average for ${lower} ${kind} is ${avg} out of 10.`;
        return S.rating > avg ? `Higher than your average of ${avg} for ${lower} ${kind}.` : S.rating < avg ? `Lower than your average of ${avg} for ${lower} ${kind}.` : `The same as your average for ${lower} ${kind}.`;
    };
    const pill = (group, v, label) => html`<button type="button" class="pill" aria-pressed="${String(S[group] === v)}" data-group="${group}" data-v="${v}">${label}</button>`;
    const credit = () => (tv ? (meta.creators?.length ? `created by ${meta.creators.join(', ')}` : '') : (meta.directors?.length ? `directed by ${meta.directors.join(', ')}` : ''));

    const body = () => html`
        <div class="log-head">
            <span class="eyebrow accent">Admit one · you watched</span>
            <h2 class="display-lg">${meta.title}</h2>
            <span class="muted">${[meta.year, credit()].filter(Boolean).join(' · ')}</span>
        </div>
        <div class="tear" aria-hidden="true"></div>
        <div class="log-body">
            ${numbers().length ? html`<section class="numbers" aria-label="In numbers">${numbers().map(([n, l]) => html`<div class="num"><span class="num-n">${n}</span><span class="num-l">${l}</span></div>`)}</section>` : ''}
            ${compare() ? html`<p role="status" class="compare">${compare()}</p>` : ''}
            <fieldset class="field">
                <legend class="field-head">Your rating out of 10 <span class="muted">· optional</span></legend>
                <p class="rating-word accent" role="status">${S.rating ? `${S.rating} out of 10 · ${RATING_WORDS[S.rating]}` : 'No rating. Tap a number to rate, or save without one.'}</p>
                <div class="rating-grid">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => html`<button type="button" class="rate" data-rate="${n}" aria-pressed="${String(S.rating === n)}" aria-label="${n} out of 10, ${RATING_WORDS[n]}">${n}</button>`)}</div>
            </fieldset>
            <fieldset class="field">
                <legend class="field-head">When</legend>
                <div class="pills">${pill('when', 'today', 'Today')}${pill('when', 'yesterday', 'Yesterday')}${pill('when', 'date', 'Pick a date')}</div>
                ${S.when === 'date' ? html`<label class="date-field"><span class="visually-hidden">Date watched</span><input type="date" id="log-date" value="${S.date}" max="${today}"><span class="muted">${fullDate(S.date)}</span></label>` : ''}
            </fieldset>
            <fieldset class="field">
                <legend class="field-head">Where</legend>
                <div class="pills">${pill('where', 'cinema', 'Cinema')}${pill('where', 'streaming', 'Streaming')}${pill('where', 'other', 'Other')}</div>
            </fieldset>
            <div class="rows">
                <label class="check-row"><input type="checkbox" id="log-rewatch" ${S.rewatch ? 'checked' : ''}>I had seen it before (rewatch)</label>
                ${S.noteOpen ? html`<label class="note-field"><span class="field-label">Note</span><textarea id="log-note" rows="3" maxlength="1000" placeholder="What stayed with you?">${S.note}</textarea></label>` : html`<button type="button" class="row-btn" data-note>Add a note · optional</button>`}
            </div>
            <div class="log-save">
                <button type="button" class="btn btn-primary btn-block btn-lg" data-save>${S.rating ? 'Save watch' : 'Save without a rating'}</button>
                <p class="muted small center">${doc?.status === 'watchlist' ? 'Saving removes it from your watchlist. ' : ''}You can undo for 10 seconds.</p>
            </div>
        </div>`;

    openSheet({
        label: `Log a watch of ${meta.title}`,
        tall: true,
        content: html`<div class="log" id="log-sheet">${body()}</div>`,
        mount(el, close) {
            const root = el.querySelector('#log-sheet');
            const redraw = () => morph(root, body());
            root.addEventListener('click', (e) => {
                const r = e.target.closest('[data-rate]');
                if (r) { const n = Number(r.dataset.rate); S.rating = S.rating === n ? null : n; return redraw(); }
                const p = e.target.closest('[data-group]');
                if (p) { S[p.dataset.group] = p.dataset.v; redraw(); if (p.dataset.v === 'date') root.querySelector('#log-date')?.focus(); return; }
                if (e.target.closest('[data-note]')) { S.noteOpen = true; redraw(); root.querySelector('#log-note')?.focus(); return; }
                if (e.target.closest('[data-save]')) {
                    logWatch(meta, { watchedAt: day(), rating: S.rating, where: S.where, rewatch: S.rewatch, note: S.note });
                    close();
                }
            });
            root.addEventListener('input', (e) => {
                if (e.target.id === 'log-note') S.note = e.target.value;
                if (e.target.id === 'log-date' && e.target.value) { S.date = e.target.value > today ? today : e.target.value; redraw(); }
            });
            root.addEventListener('change', (e) => { if (e.target.id === 'log-rewatch') S.rewatch = e.target.checked; });
            if (!meta.cast) {
                details(meta.mediaType, meta.tmdbId, region()).then((full) => { if (full) { meta = { ...full, key: meta.key }; if (root.isConnected) redraw(); } }).catch(() => null);
            }
        },
    });
}
