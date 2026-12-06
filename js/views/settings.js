// Settings: account, country and services, series in Discover, data, theme.

import { html, icon, openSheet, toast, img, initials } from '../ui.js';
import { store } from '../store.js';
import { session } from '../session.js';
import { providerList } from '../api.js';
import { saveSettings, region, services, exportAll, downloadFirstVersion } from '../actions.js';
import { backLink } from '../components.js';
import { REGIONS, regionName, capitalise, plural } from '../lib/format.js';

function row({ label, hint = '', value = '', action, href }) {
    const inner = html`<span class="set-text"><span class="row-title">${label}</span>${hint ? html`<span class="row-meta">${hint}</span>` : ''}</span><span class="set-value">${value}${icon('next', 16)}</span>`;
    return href ? html`<a class="set-row" href="${href}">${inner}</a>` : html`<button type="button" class="set-row" data-action="${action}">${inner}</button>`;
}

function openRegion() {
    const cur = region();
    openSheet({
        label: 'Country',
        tall: true,
        content: html`<h2 class="sheet-title">Country</h2><p class="muted">Release dates, certificates and streaming services for this country.</p>
            <div class="radio-list">${Object.entries(REGIONS).sort((a, b) => a[1].replace(/^the /, '').localeCompare(b[1].replace(/^the /, ''))).map(([code, name]) => html`<label class="radio-row"><input type="radio" name="region" value="${code}" ${code === cur ? 'checked' : ''}><span>${capitalise(name)}</span></label>`)}</div>`,
        mount(el, close) {
            el.addEventListener('change', (e) => { saveSettings({ region: e.target.value, services: [] }); toast(`Country set to ${regionName(e.target.value)}. Choose your services again for this country.`); close(); });
        },
    });
}

async function openServices() {
    let list = [];
    const close = openSheet({ label: 'My streaming services', tall: true, content: html`<h2 class="sheet-title">My streaming services</h2><p class="muted" aria-busy="true">Loading services in ${regionName(region())}…</p>` });
    try { list = await providerList(region()); } catch {
        close(); toast('Could not load the list of services. Check your connection.'); return;
    }
    const chosen = new Set(services());
    openSheet({
        label: 'My streaming services',
        tall: true,
        content: html`<h2 class="sheet-title">My streaming services</h2><p class="muted">Titles on these are highlighted in green, and the watchlist can show only them.</p>
            <div class="check-list">${list.slice(0, 60).map((p) => html`<label class="check-row service"><input type="checkbox" value="${p.id}" ${chosen.has(p.id) ? 'checked' : ''}><span class="logo">${p.logoPath ? html`<img src="${img(p.logoPath, 'w92')}" alt="" loading="lazy">` : initials(p.name)}</span><span>${p.name}</span></label>`)}</div>
            <button type="button" class="btn btn-primary btn-block sticky-bottom" data-done>Done</button>`,
        mount(el, done) {
            el.addEventListener('change', (e) => {
                const id = Number(e.target.value);
                if (e.target.checked) chosen.add(id); else chosen.delete(id);
                saveSettings({ services: [...chosen] });
            });
            el.querySelector('[data-done]').addEventListener('click', done);
        },
    });
}

function openGoal() {
    const goal = store.settings.goal || '';
    openSheet({
        label: 'Yearly goal',
        content: html`<h2 class="sheet-title">Yearly goal</h2><p class="muted">How many films you want to watch this year. Leave empty for no goal.</p>
            <label class="field-label" for="goal-input">Films this year</label>
            <input id="goal-input" class="text-input" type="number" inputmode="numeric" min="1" max="999" value="${goal}">
            <button type="button" class="btn btn-primary btn-block" data-save>Save goal</button>`,
        mount(el, close) {
            const input = el.querySelector('#goal-input');
            input.focus();
            const save = () => { const n = Math.round(Number(input.value)); saveSettings({ goal: n > 0 ? Math.min(n, 999) : null }); close(); };
            el.querySelector('[data-save]').addEventListener('click', save);
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
        },
    });
}

export default {
    tab: 'settings',
    hideTabs: true,
    title: () => 'Settings',
    render() {
        const user = session.user;
        const anon = session.mode === 'firebase' && (!user || user.isAnonymous);
        const titles = [...store.titles.values()];
        const watched = titles.filter((t) => (t.watches || []).length).length;
        const passed = titles.filter((t) => t.status === 'passed').length;
        const theme = store.settings.theme || 'system';
        const seriesMode = store.settings.seriesMode || 'new';
        const nServices = services().length;
        return html`<div class="page page-settings">
            <header class="page-head">${backLink('#/')}<h1 class="display-xl">Settings</h1></header>
            ${anon ? html`<section class="warn-block" aria-label="Account">
                <h2 class="display-sm accent">Your lists are only on this phone</h2>
                <p>If you clear Safari's data or lose this phone, your watchlist${watched ? ` and ${plural(watched, 'watched title')}` : ''} are gone. Sign in to back them up and use them on other devices.</p>
                <button type="button" class="btn btn-primary btn-block" data-action="signIn">Sign in with Google</button>
            </section>` : ''}
            ${session.mode === 'firebase' && user && !user.isAnonymous ? html`<section class="account-row" aria-label="Account">
                <span class="avatar-sq">${initials(user.displayName || user.email, 'Me')}</span>
                <span class="set-text"><span class="row-title">Signed in with Google</span><span class="row-meta good">Backed up${user.email ? ` · ${user.email}` : ''}</span></span>
                <button type="button" class="btn btn-sm btn-ghost accent" data-action="signOut">Sign out</button>
            </section>` : ''}
            ${session.mode === 'preview' ? html`<section class="warn-block"><h2 class="display-sm accent">Preview mode</h2><p>Lists are saved in this browser only.</p></section>` : ''}

            <section class="block-sm"><h2 class="h-rule">Where you watch</h2>
                ${row({ label: 'Country', hint: 'Release dates and services for this country', value: capitalise(regionName(region())), action: 'region' })}
                ${row({ label: 'My streaming services', hint: 'Highlighted on titles and in filters', value: nServices ? plural(nServices, 'service') : 'None chosen', action: 'services' })}
            </section>

            <section class="block-sm"><h2 class="h-rule">Series</h2>
                <div class="radio-list" role="radiogroup" aria-label="Which series to show in Discover">
                    <label class="radio-row"><input type="radio" name="seriesMode" value="new" data-action="seriesMode" data-on="change" ${seriesMode === 'new' ? 'checked' : ''}><span><span class="row-title">New series only</span><span class="row-meta">Shows whose first season has not aired yet or started in the last 2 months</span></span></label>
                    <label class="radio-row"><input type="radio" name="seriesMode" value="both" data-action="seriesMode" data-on="change" ${seriesMode === 'both' ? 'checked' : ''}><span><span class="row-title">New series and new seasons</span><span class="row-meta">Also new seasons of any series, even ones you have never watched</span></span></label>
                </div>
                <p class="muted small">A series you pass on is hidden for good, including every later season.</p>
            </section>

            <section class="block-sm"><h2 class="h-rule">Release reminders</h2>
                ${row({ label: 'Calendar and notifications', hint: 'Release days for your watchlist and the series you watch', value: store.settings.calendarToken ? 'Calendar on' : '', href: '#/settings/reminders' })}
            </section>

                        <section class="block-sm"><h2 class="h-rule">Your data</h2>
                ${row({ label: 'Yearly goal', hint: `Films you want to watch in ${new Date().getFullYear()}`, value: store.settings.goal ? plural(store.settings.goal, 'film') : 'No goal', action: 'goal' })}
                ${row({ label: 'Export everything as a file', hint: 'Watchlist, watches, ratings and notes', action: 'export' })}
                ${session.mode === 'firebase' && store.settings.legacyCount ? row({ label: 'Download your data from the first version', hint: `The ${store.settings.legacyCount} titles the old app saved, exactly as it saved them`, action: 'download-first-version' }) : ''}
                ${row({ label: 'Titles you are not interested in', hint: 'Hidden from Discover and Search', value: plural(passed, 'title'), href: '#/lists/passed' })}
            </section>

            <section class="block-sm"><h2 class="h-rule">Appearance</h2>
                <div class="tabs-underline" role="radiogroup" aria-label="Theme">${[['system', 'System'], ['dark', 'Dark'], ['light', 'Light']].map(([v, l]) => html`<button type="button" role="radio" aria-checked="${String(theme === v)}" aria-selected="${String(theme === v)}" data-action="theme" data-v="${v}">${l}</button>`)}</div>
            </section>

            <p class="muted small pad-x">Film and series data from TMDB. This app uses the TMDB service but is not endorsed or certified by TMDB. Streaming availability from JustWatch. Ratings from IMDb and Rotten Tomatoes through OMDb. Version 2.</p>
        </div>`;
    },
    handlers: {
        region: openRegion,
        services: openServices,
        goal: openGoal,
        export: () => exportAll(),
        'download-first-version': () => downloadFirstVersion(),
        seriesMode(el) { saveSettings({ seriesMode: el.value }); },
        theme(el) { saveSettings({ theme: el.dataset.v === 'system' ? null : el.dataset.v }); },
        async signIn() {
            try { await session.signIn(); } catch (e) {
                if (e?.code !== 'auth/popup-closed-by-user' && e?.code !== 'auth/cancelled-popup-request') toast('Sign-in did not finish. Try again.');
            }
        },
        async signOut() {
            if (!confirm('Sign out? This phone will start a new, empty list. Your lists stay in your Google account.')) return;
            await session.signOut();
        },
    },
};
