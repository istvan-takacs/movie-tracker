// Service worker: the app shell is fetched network first (so an update lands
// on the next open, which the first version's cache-first shell never did),
// with the cached copy offline. TMDB posters are cached first, up to a limit.
// Bump VERSION when shipping changes to the shell.

const VERSION = 'v11';
const SHELL = `mt-shell-${VERSION}`;
const IMAGES = 'mt-images-v1';
const MAX_IMAGES = 500;

const SHELL_FILES = [
    './', 'index.html', 'style.css', 'firebase-config.js', 'manifest.json', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
    'js/app.js', 'js/config.js', 'js/store.js', 'js/session.js', 'js/api.js', 'js/cache.js', 'js/actions.js', 'js/ui.js', 'js/components.js', 'js/firebase.js',
    'js/lib/dates.js', 'js/lib/format.js', 'js/lib/normalize.js', 'js/lib/titles.js', 'js/lib/discover.js', 'js/lib/stats.js',
    'js/views/home.js', 'js/views/discover.js', 'js/views/search.js', 'js/views/lists.js', 'js/views/stats.js', 'js/views/settings.js', 'js/views/title.js', 'js/panel.js', 'js/pull.js', 'js/longpress.js', 'js/reminders.js', 'js/views/reminders.js', 'js/lib/reminders.js', 'js/lib/recent.js',
    'js/sheets/logWatch.js',
];

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(caches.keys()
        // also removes the first version's "movietracker-*" caches
        .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== IMAGES).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()));
});

async function trimImages() {
    const cache = await caches.open(IMAGES);
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_IMAGES))) await cache.delete(k);
}

// Release reminders sent by the Worker (worker/src/index.js).
self.addEventListener('push', (event) => {
    let d = {};
    try { d = event.data ? event.data.json() : {}; } catch { d = { title: event.data?.text() }; }
    const shown = self.registration.showNotification(d.title || 'Movie Tracker', {
        body: d.body || '', tag: d.tag || undefined, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' },
    });
    // the number on the app icon: titles out today (cleared when the app opens)
    const badge = Number.isInteger(d.badge) && d.badge > 0 && self.navigator.setAppBadge ? self.navigator.setAppBadge(d.badge).catch(() => null) : null;
    event.waitUntil(Promise.all([shown, badge]));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
        const open = list.find((c) => c.url.startsWith(self.registration.scope));
        if (open) return open.navigate(url).then((c) => (c || open).focus()).catch(() => open.focus());
        return self.clients.openWindow(url);
    }));
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    if (url.origin === location.origin) {
        event.respondWith(fetch(req).then((res) => {
            if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
            return res;
        }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
        return;
    }

    if (url.hostname === 'image.tmdb.org') {
        event.respondWith(caches.open(IMAGES).then(async (cache) => {
            const hit = await cache.match(req);
            if (hit) return hit;
            const res = await fetch(req);
            if (res.ok) { cache.put(req, res.clone()); trimImages(); }
            return res;
        }).catch(() => fetch(req)));
    }
    // TMDB, OMDb, Firebase and fonts go straight to the network (api.js caches data itself).
});
