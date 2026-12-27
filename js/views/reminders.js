// Release reminders: what to be reminded about, the subscribed calendar and
// notifications on this device. Mockup: Reminders.dc.html (approved 5 December 2026).

import { html, toast } from '../ui.js';
import { store } from '../store.js';
import { session } from '../session.js';
import { saveSettings, region } from '../actions.js';
import { backLink } from '../components.js';
import { upcomingReleases, reminderSettings, reminderText } from '../lib/reminders.js';
import { fullDate, isoDay } from '../lib/dates.js';
import { plural } from '../lib/format.js';
import { remindersAvailable, calendarUrl, webcalUrl, ensureCalendar, replaceCalendar, pushState, deviceSubscription, enableNotifications, disableNotifications, sendTestNotification } from '../reminders.js';

const ui = { subscribed: null, copied: false, busy: false };
const rerender = () => window.dispatchEvent(new Event('mt:rerender'));

const KINDS = [
    { id: 'watchlist', label: 'Films and series on my watchlist', hint: 'The day each one comes out', unit: 'title' },
    { id: 'seasons', label: 'New seasons of series I watch', hint: 'Only series you watch or have on your watchlist', unit: 'series' },
    { id: 'streaming', label: 'Streaming after the cinema', hint: 'When a film you missed in cinemas reaches streaming', unit: 'film' },
];

function unavailable() {
    if (session.mode === 'preview') return 'Reminders need your lists saved online. They are not available in preview mode.';
    return 'Release reminders are not set up on the server yet.';
}

function notificationsHtml(prefs) {
    const state = pushState();
    const on = ui.subscribed === true;
    const note = {
        install: html`<div class="warn-block flush-x"><span class="row-title">Add Movie Tracker to your Home Screen first</span><p>On iPhone, only apps on the Home Screen can send notifications. In Safari, tap Share, then Add to Home Screen, and open Movie Tracker from there.</p></div>`,
        unsupported: html`<p class="muted pad-y">This browser cannot show notifications. The calendar works everywhere.</p>`,
        denied: html`<p class="muted pad-y">Notifications are turned off for Movie Tracker in this device's settings. Turn them on there, then come back.</p>`,
        unconfigured: html`<p class="muted pad-y">Notifications are not set up on the server yet. The calendar works already.</p>`,
    }[state] || '';
    const enabled = state === 'ok' && !ui.busy;
    const sw = (key, label, hint) => {
        const checked = on && prefs[key];
        return html`<div class="switch-row${enabled ? '' : ' off'}"><span class="set-text"><span class="row-title">${label}</span><span class="row-meta">${hint}</span></span>
            <button type="button" class="switch" role="switch" aria-checked="${String(checked)}" aria-label="${label}" data-action="notify" data-k="${key}" ${enabled ? '' : 'disabled'}><span></span></button></div>`;
    };
    return html`<section class="block-sm" aria-label="Notifications"><h2 class="h-rule">Notifications</h2>
        ${note}
        ${sw('day', 'On release day', 'For everything you chose above')}
        ${sw('week', 'A week before', 'So you can plan a cinema trip')}
        <p class="muted small pad-top">Sent at 9 in the morning, your time. A series you passed on never sends a reminder, whatever the season.</p>
        ${on ? html`<button type="button" class="btn btn-ghost accent btn-inline" data-action="test">Send a test notification</button>` : ''}
    </section>`;
}

export default {
    tab: 'settings',
    hideTabs: true,
    title: () => 'Release reminders',
    render() {
        const prefs = reminderSettings(store.settings);
        const titles = [...store.titles.values()];
        const today = isoDay();
        const head = html`<header class="page-head">${backLink('#/settings')}<h1 class="display-xl">Release reminders</h1></header>`;
        if (!remindersAvailable()) return html`<div class="page page-settings">${head}<section class="warn-block"><p>${unavailable()}</p></section></div>`;
        const counts = Object.fromEntries(KINDS.map((k) => [k.id, upcomingReleases(titles, { kinds: { watchlist: false, seasons: false, streaming: false, [k.id]: true }, from: today }).length]));
        const upcoming = upcomingReleases(titles, { kinds: prefs.kinds, from: today });
        const next = upcoming[0];
        const url = calendarUrl();
        return html`<div class="page page-settings">${head}
            <section class="block-sm" aria-label="What gets a reminder"><h2 class="h-rule">Remind me about</h2>
                <div class="check-list">${KINDS.map((k) => html`<label class="check-row"><input type="checkbox" data-action="kind" data-on="change" data-k="${k.id}" ${prefs.kinds[k.id] ? 'checked' : ''}>
                    <span class="set-text"><span class="row-title">${k.label}</span><span class="row-meta">${k.hint}</span></span><span class="set-value">${plural(counts[k.id], k.unit, k.unit === 'series' ? 'series' : undefined)}</span></label>`)}</div>
            </section>

            <section class="block-sm roomy" aria-label="Calendar"><h2 class="h-rule">In your calendar</h2>
                <p>A calendar of release days that keeps itself up to date. When a date moves, or you add a title, your calendar app picks it up on its next check, usually within a day.</p>
                <div class="next-box">${next
                    ? html`<span class="row-meta">Next in your calendar</span><span class="row-title">${reminderText(next)} · ${fullDate(next.date)}</span>${upcoming.length > 1 ? html`<span class="row-meta">Then ${plural(upcoming.length - 1, 'more release')} in the next 6 months</span>` : ''}`
                    : html`<span class="row-meta">Nothing in the next 6 months yet. Titles you add to your watchlist will appear here.</span>`}</div>
                ${url // a real link: iPhones ignore a hand-off to Calendar that comes after waiting for the network
                    ? html`<a class="btn btn-primary btn-block" href="${webcalUrl(url)}">Subscribe in Calendar</a>`
                    : html`<button type="button" class="btn btn-primary btn-block" data-action="subscribe">Subscribe in Calendar</button>`}
                <button type="button" class="btn btn-outline btn-block" data-action="copy">${ui.copied ? 'Link copied' : 'Copy the calendar link'}</button>
                <p class="muted small">The link is private to you. If it is ever shared by mistake, make a new one and the old link stops working.</p>
                ${url ? html`<button type="button" class="btn btn-ghost accent btn-inline" data-action="replace">Make a new link</button>` : ''}
            </section>

            ${notificationsHtml(prefs)}
        </div>`;
    },
    mount() {
        if (!remindersAvailable()) return;
        // the Worker reads release dates for your country from settings
        if (!store.settings.region) saveSettings({ region: region() });
        // have the calendar link ready before it is tapped; if this fails, the button tries again and says so
        ensureCalendar().catch((e) => console.warn('[calendar]', e));
        deviceSubscription().then((s) => { ui.subscribed = !!s; rerender(); }).catch(() => { ui.subscribed = false; });
    },
    handlers: {
        kind(el) {
            const cur = store.settings.reminders || {};
            saveSettings({ reminders: { ...cur, [el.dataset.k]: el.checked } });
        },
        // only until the link exists
        async subscribe() {
            try { location.href = webcalUrl(await ensureCalendar()); } catch { toast('Could not make the calendar link. Check your connection and try again.'); }
        },
        async copy() {
            try {
                await navigator.clipboard.writeText(await ensureCalendar());
                ui.copied = true; rerender();
                setTimeout(() => { ui.copied = false; rerender(); }, 2500);
            } catch { toast('Could not copy the link. Check your connection and try again.'); }
        },
        async replace() {
            if (!confirm('Make a new calendar link? The old link stops working, so calendars subscribed to it stop updating.')) return;
            try { await replaceCalendar(); toast('New calendar link made. Subscribe again with the new link.'); } catch { toast('Could not make a new link. Check your connection and try again.'); }
        },
        async notify(el) {
            const key = el.dataset.k;
            const turningOn = el.getAttribute('aria-checked') !== 'true';
            const cur = store.settings.reminders || {};
            const prefs = reminderSettings(store.settings);
            ui.busy = true; rerender();
            try {
                if (turningOn) {
                    if (!ui.subscribed) {
                        const result = await enableNotifications();
                        if (result !== 'granted') { toast(result === 'denied' ? 'Notifications are blocked. You can allow them in this device’s settings.' : 'Notifications were not turned on.'); return; }
                        ui.subscribed = true;
                        // a fresh device starts with only the switch you tapped
                        saveSettings({ reminders: { ...cur, day: key === 'day', week: key === 'week' } });
                    } else saveSettings({ reminders: { ...cur, [key]: true } });
                } else {
                    const other = key === 'day' ? prefs.week : prefs.day;
                    saveSettings({ reminders: { ...cur, [key]: false } });
                    if (!other) { await disableNotifications(); ui.subscribed = false; }
                }
            } catch (e) {
                console.warn('[notify]', e);
                toast('Could not change notifications. Check your connection and try again.');
            } finally { ui.busy = false; rerender(); }
        },
        async test() {
            try {
                const r = await sendTestNotification();
                toast(r.sent ? `Test notification sent to ${plural(r.sent, 'device')}.` : 'No device is set up for notifications yet.');
            } catch { toast('The server did not answer. Try again in a moment.'); }
        },
    },
};
