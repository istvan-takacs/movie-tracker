# Movie Tracker

A personal PWA for films and series: decide what to watch in Discover, keep a
watchlist grouped by when you can watch, log what you watched (with a date,
place and a rating out of 10), follow series episode by episode, and see your
year in Stats. Phone first (iPhone 16 Pro), with a sidebar layout from 900 px.

Vanilla ES modules (no build step), TMDB for data, OMDb for IMDb and Rotten
Tomatoes ratings, Firebase Auth (anonymous, upgradeable to Google) and
Firestore with its offline cache.

## Run

```bash
python3 -m http.server 8000      # then open http://localhost:8000
npm test                         # node --test, no dependencies (Node 20+)
```

Add `?preview` to the URL to use a local-only store (localStorage) instead of
Firebase. Browsers cache ES modules from `http.server`, so hard-reload after edits.

## Firestore rules

Data lives in `users/{uid}/titles/{movie_123 | tv_456}` and
`users/{uid}/meta/settings`. Deploy `firestore.rules` (Firebase console →
Firestore → Rules, or `firebase deploy --only firestore:rules`). Without it,
the new paths are refused.

On first launch, the app copies documents from the first version
(`users/{uid}/movies/*`) into `titles` once. The old documents are left in place.

## Structure

```
index.html          shell, modulepreload links (tests/preload.test.js checks them)
style.css           Marquee tokens (light, dark, [data-theme]) and components
sw.js               network-first shell (bump VERSION), cached TMDB images
js/app.js           hash router, delegated data-action listener, morph() re-renders, boot
js/store.js         in-memory Maps, Firestore or localStorage backend, writes never wait
js/api.js           TMDB and OMDb: timeouts, error kinds, concurrency limit, IndexedDB cache
js/actions.js       every change (watchlist, pass, log a watch, episodes) with Undo
js/lib/             pure logic with tests: dates, format, normalize, titles, discover, stats
js/views/           home, discover, search, lists, title, stats, settings
js/sheets/          logWatch
```

## Conventions

- No abbreviations in the UI ("1 hour 58 minutes"); every number says what it measures.
- Touch targets 44 px or more; inputs 16 px or more.
- The `html` tagged template escapes every interpolation; never pass data to `raw()`.
- A series you pass on is hidden for good, every season. Discover shows only new
  series unless Settings says "New series and new seasons".

Film and series data from TMDB. This product uses the TMDB API but is not
endorsed or certified by TMDB.
