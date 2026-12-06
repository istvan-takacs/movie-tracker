// App shell: routing, rendering, sign-in and boot (the same shape as Book Tracker).

import { firebaseConfig } from './config.js';
import { store, firestoreBackend, previewBackend } from './store.js';
import { session } from './session.js';
import { onSourceStatus, pruneCache, clearCaches } from './api.js';
import { migrateLegacy, refreshStale, importTitles, addToWatchlist, removeFromWatchlist } from './actions.js';
import { closeSheet, toast, morph } from './ui.js';
import home from './views/home.js';
import discover from './views/discover.js';
import search from './views/search.js';
import lists from './views/lists.js';
import stats from './views/stats.js';
import settings from './views/settings.js';
import reminders from './views/reminders.js';
import title, { metaFor } from './views/title.js';
import { initPanel, paintPanel } from './panel.js';
import { initLongPress } from './longpress.js';

const ROUTES = [
    [/^\/?$/, home],
    [/^\/discover$/, discover],
    [/^\/search$/, search],
    [/^\/lists$/, lists, () => ({ list: 'watchlist' })],
    [/^\/lists\/(watched|passed)$/, lists, (m) => ({ list: m[1] })],
    [/^\/stats$/, stats],
    [/^\/settings$/, settings],
    [/^\/settings\/reminders$/, reminders],
    [/^\/title\/((?:movie|tv)_\d+)$/, title, (m) => ({ key: m[1] })],
];

function resolve() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, qs = ''] = raw.split('?');
    for (const [re, view, params] of ROUTES) {
        const m = re.exec(path);
        if (m) return { view, params: params ? params(m) : {}, query: new URLSearchParams(qs), path };
    }
    return { view: home, params: {}, query: new URLSearchParams(), path: '/' };
}

const root = document.getElementById('view');
const tabs = document.querySelector('.tabs');
initPanel();
let current = null;

// Long-press any poster to put the title on your watchlist, or take it off (with Undo).
initLongPress(root, (key) => {
    const m = metaFor(key);
    if (!m) return;
    if (store.get('titles', key)?.status === 'watchlist') removeFromWatchlist(m); else addToWatchlist(m);
});

function paint(route, { keepScroll = false } = {}) {
    const y = window.scrollY;
    if (keepScroll) morph(root, route.view.render(route));
    else root.innerHTML = route.view.render(route).toString();
    document.body.classList.toggle('no-tabs', !!route.view.hideTabs);
    document.body.dataset.view = route.view.tab || 'detail';
    tabs.querySelectorAll('a[data-tab]').forEach((a) => {
        if (a.dataset.tab === route.view.tab) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    });
    if (keepScroll) window.scrollTo(0, y);
    paintPanel(route.view.tab);
}

let pendingRerender = false;
const rerender = () => {
    if (!current || current.view.manual) return;
    const active = document.activeElement;
    if (active && root.contains(active) && active.matches('input:not([type=checkbox]):not([type=radio]), textarea, select')) { pendingRerender = true; return; }
    pendingRerender = false;
    paint(current, { keepScroll: true });
    updateTitle();
};
root.addEventListener('focusout', () => { if (pendingRerender) setTimeout(rerender, 0); });

function updateTitle() {
    if (!current) return;
    const named = current.view.title?.(current);
    document.title = named ? `${named} · Movie Tracker` : 'Movie Tracker';
}

async function navigate() {
    if (!store.loaded) return;
    const route = resolve();
    if (current?.cleanup) { try { (await current.cleanup)?.(); } catch (e) { console.warn(e); } }
    closeSheet();
    current = route;
    paint(route);
    window.scrollTo(0, 0);
    root.focus({ preventScroll: true });
    const result = route.view.mount?.(root, route, rerender);
    current.cleanup = result instanceof Promise ? result : Promise.resolve(result);
    updateTitle();
}

// One delegated listener: data-action="name" calls the current view's handler.
for (const type of ['click', 'change', 'input']) {
    root.addEventListener(type, (e) => {
        const el = e.target.closest('[data-action]');
        if (!el || !current) return;
        if (el.dataset.action === 'back' && type === 'click') {
            if (depth > 0) { e.preventDefault(); history.back(); }
            return;
        }
        const on = (el.dataset.on || 'click').split(' ');
        if (!on.includes(type)) return;
        const handler = current.view.handlers?.[el.dataset.action];
        if (!handler) return;
        if (type === 'click' && el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
        handler(el, e, current);
    });
}

// "/" jumps to Search with the field ready (desktop keyboards).
document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.body.classList.contains('sheet-open')) return;
    e.preventDefault();
    const focus = () => { const input = document.getElementById('search-input'); input?.focus(); input?.select(); };
    if (current?.view === search) focus();
    else { location.hash = '#/search'; setTimeout(focus, 120); }
});

// "Back" goes back when you came from inside the app; otherwise it follows its link.
// Each history entry records how deep into the app it is.
let depth = 0;
history.replaceState({ ...(history.state || {}), d: 0 }, '');
window.addEventListener('hashchange', () => {
    if (typeof history.state?.d === 'number') depth = history.state.d;
    else { depth++; history.replaceState({ ...(history.state || {}), d: depth }, ''); }
    navigate();
});

function applyTheme() {
    const t = store.settings.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
    const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#111010' : '#ffffff');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

// The app icon's number (titles out today, set by a notification) clears once you look.
const clearBadge = () => { if (document.visibilityState === 'visible') navigator.clearAppBadge?.().catch(() => null); };
clearBadge();
document.addEventListener('visibilitychange', clearBadge);

let wasLoaded = false;
let bootTimerOff = () => {};
store.subscribe(() => {
    applyTheme();
    if (store.loaded && !wasLoaded) {
        wasLoaded = true;
        startUp();
        return;
    }
    if (store.loaded) rerender();
});
/** Moves first-version data before the lists appear, so nothing is shown half moved. */
async function startUp() {
    const needsMove = !store.settings.migratedAt && store.backend?.readLegacy && store.mode !== 'preview';
    let result = { ok: true, moved: 0 };
    if (needsMove) {
        const boot = document.getElementById('boot');
        if (boot && !boot.querySelector('.boot-text')) boot.insertAdjacentHTML('beforeend', '<p class="boot-text">Moving your lists to the new version…</p>');
        bootTimerOff();
        result = await migrateLegacy().catch((e) => { console.warn('[migrate]', e); return { ok: false }; });
    }
    document.getElementById('boot')?.remove();
    navigate();
    if (!result.ok) toast('Some saved titles have not moved to the new version yet. They are safe, and the app will try again next time you open it.', { duration: 8000 });
    else if (result.moved) toast(`Moved ${result.moved} saved ${result.moved === 1 ? 'title' : 'titles'} to the new version.`);
    setTimeout(() => refreshStale().catch(() => null), 800);
}

window.addEventListener('mt:rerender', () => { if (current) { paint(current, { keepScroll: true }); updateTitle(); } });
window.addEventListener('online', () => { toast('Back online.'); rerender(); });
window.addEventListener('offline', () => rerender());
onSourceStatus(() => rerender());
setTimeout(() => pruneCache().catch(() => null), 5000);
store.onError((err) => toast(err?.code === 'permission-denied' ? 'That change was not allowed. Try signing in again.' : 'A change could not be saved. It will be retried when you are back online.'));

// ─── Boot ───────────────────────────────────────────────────────────

async function bootFirebase() {
    const { initFirebase } = await import('./firebase.js');
    const fb = await initFirebase(firebaseConfig);
    session.mode = 'firebase';
    session.idToken = () => fb.auth.currentUser?.getIdToken();
    session.signIn = async () => {
        const result = await fb.signIn();
        if (result?.existing) {
            // that Google account already has lists: keep what this phone had too
            const mine = [...store.titles.values()];
            const oldUid = store.uid;
            await result.finish();
            await new Promise((r) => { const off = store.subscribe(() => { if (store.loaded && store.uid !== oldUid) { off(); r(); } }); });
            const n = importTitles(mine);
            toast(n ? `Signed in. Added ${n} ${n === 1 ? 'title' : 'titles'} from this phone.` : 'Signed in.');
        } else if (result?.user) {
            session.user = result.user;
            toast('Signed in. Your lists are backed up to your Google account.');
            window.dispatchEvent(new Event('mt:rerender'));
        }
    };
    session.signOut = async () => {
        await clearCaches().catch(() => null);
        try { for (const k of Object.keys(localStorage)) if (k.startsWith('mt-')) localStorage.removeItem(k); } catch { /* blocked */ }
        await fb.signOut();
        location.hash = '#/';
        location.reload();
    };
    fb.onUser(async (user, error) => {
        if (!user) {
            if (error) showBootError();
            return;
        }
        session.user = user;
        if (store.uid === user.uid) return;
        wasLoaded = false;
        store.loaded = false;
        await store.attach(firestoreBackend({ db: fb.db, fs: fb.fs, uid: user.uid }));
    });
}

async function bootPreview() {
    session.mode = 'preview';
    const backend = previewBackend();
    session.resetPreview = () => { backend.reset(); location.hash = '#/'; location.reload(); };
    await store.attach(backend);
}

function showBootError() {
    const boot = document.getElementById('boot');
    if (boot) boot.innerHTML = '<h1 class="boot-title">Movie Tracker could not start</h1><p class="boot-text">Check your connection and reload. Your lists are safe.</p><button type="button" class="btn btn-primary" onclick="location.reload()">Reload</button>';
}

(async () => {
    const timer = setTimeout(showBootError, 15000);
    bootTimerOff = () => clearTimeout(timer);
    store.subscribe(() => { if (store.loaded) clearTimeout(timer); });
    try {
        if (firebaseConfig?.apiKey && !new URLSearchParams(location.search).has('preview')) await bootFirebase();
        else await bootPreview();
    } catch (e) {
        console.error('[boot]', e);
        clearTimeout(timer);
        showBootError();
    }
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
        navigator.serviceWorker.register('sw.js').then((reg) => {
            // a new version takes over on the next launch; tell the reader once
            reg.addEventListener('updatefound', () => {
                const w = reg.installing;
                w?.addEventListener('statechange', () => { if (w.state === 'activated' && navigator.serviceWorker.controller) toast('Movie Tracker was updated.'); });
            });
        }).catch((e) => console.warn('[sw]', e));
    }
})();
