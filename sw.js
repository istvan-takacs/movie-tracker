// Service worker: the app shell is fetched network first (so an update lands
// on the next open, which the first version's cache-first shell never did),
// with the cached copy offline. TMDB posters are cached first, up to a limit.
// Bump VERSION when shipping changes to the shell.

const VERSION = 'v8';
const SHELL = `mt-shell-${VERSION}`;
const IMAGES = 'mt-images-v1';
const MAX_IMAGES = 500;

const SHELL_FILES = [
    './', 'index.html', 'style.css', 'firebase-config.js', 'manifest.json', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
    'js/app.js', 'js/config.js', 'js/store.js', 'js/services.js', 'js/api.js', 'js/cache.js', 'js/actions.js', 'js/ui.js', 'js/components.js', 'js/firebase.js',
    'js/lib/dates.js', 'js/lib/format.js', 'js/lib/normalize.js', 'js/lib/titles.js', 'js/lib/discover.js', 'js/lib/stats.js',
    'js/views/home.js', 'js/views/discover.js', 'js/views/search.js', 'js/views/lists.js', 'js/views/stats.js', 'js/views/settings.js', 'js/views/title.js', 'js/panel.js',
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
