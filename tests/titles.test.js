import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseState, whereToWatch, nextEpisodeAfter, episodeAired, episodesBehind, migrateOldDoc, daysOnList } from '../js/lib/titles.js';

const now = new Date(2026, 11, 5, 9);

test('film release state', () => {
    assert.equal(releaseState({ mediaType: 'movie', cinemaDate: '2026-12-11' }, now).kind, 'soon');
    const inCinemas = releaseState({ mediaType: 'movie', cinemaDate: '2026-11-27', digitalDate: '2027-01-20' }, now);
    assert.equal(inCinemas.kind, 'out');
    assert.equal(inCinemas.inCinemas, true);
    assert.equal(releaseState({ mediaType: 'movie' }, now).kind, 'unknown');
});

test('series release state', () => {
    assert.equal(releaseState({ mediaType: 'tv', firstAirDate: '2026-12-10' }, now).kind, 'soon');
    const s = releaseState({ mediaType: 'tv', firstAirDate: '2020-01-01', nextEpisode: { season: 3, episode: 1, airDate: '2026-12-22' } }, now);
    assert.equal(s.kind, 'soon');
    assert.equal(s.season, 3);
    assert.equal(releaseState({ mediaType: 'tv', firstAirDate: '2020-01-01' }, now).kind, 'out');
});

test('where to watch prefers your services', () => {
    const meta = { mediaType: 'movie', releaseDate: '2026-01-01', providers: { stream: [{ id: 1, name: 'Other' }, { id: 8, name: 'Lumen+' }], rent: [], buy: [] } };
    assert.deepEqual(whereToWatch(meta, [8], now).label, 'On Lumen+');
    assert.equal(whereToWatch(meta, [], now).label, 'On Other');
    assert.equal(whereToWatch({ mediaType: 'movie', cinemaDate: '2026-11-27' }, [], now).label, 'In cinemas');
    assert.equal(whereToWatch({ mediaType: 'movie', releaseDate: '2026-01-01', providers: { stream: [], rent: [{ id: 2 }], buy: [] } }, [], now).label, 'Rent or buy');
});

const series = { seasons: [{ season: 1, episodes: 3 }, { season: 2, episodes: 2 }], lastEpisode: { season: 2, episode: 1 }, nextEpisode: { season: 2, episode: 2, airDate: '2026-12-11' } };

test('next episode moves across seasons', () => {
    assert.deepEqual(nextEpisodeAfter(series, null), { season: 1, episode: 1 });
    assert.deepEqual(nextEpisodeAfter(series, { season: 1, episode: 3 }), { season: 2, episode: 1 });
    assert.equal(nextEpisodeAfter(series, { season: 2, episode: 2 }), null);
});

test('aired episodes and how far behind you are', () => {
    assert.equal(episodeAired(series, { season: 2, episode: 1 }, now), true);
    assert.equal(episodeAired(series, { season: 2, episode: 2 }, now), false);
    assert.equal(episodeAired(series, { season: 2, episode: 2 }, new Date(2026, 11, 12)), true);
    assert.equal(episodesBehind(series, null), 4);
    assert.equal(episodesBehind(series, { season: 1, episode: 2 }), 2);
});

test('migrating first-version documents', () => {
    const seen = migrateOldDoc({ tmdbId: 3, mediaType: 'movie', status: 'seen', title: 'Kingfisher', rating: 9, seenAt: '2026-12-03T20:00:00.000Z', decidedAt: '2026-10-01T10:00:00Z', releaseDate: '2026-06-01', genres: ['Drama'] });
    assert.equal(seen.key, 'movie_3');
    assert.equal(seen.status, 'watched');
    assert.deepEqual(seen.watches[0], { id: 'w1', watchedAt: '2026-12-03', rating: 9, where: null, rewatch: false, dateUnknown: false });
    assert.equal(seen.meta.year, 2026);
    assert.equal(migrateOldDoc({ tmdbId: 4, mediaType: 'tv', status: 'interested' }).key, 'tv_4');
    assert.equal(migrateOldDoc({ tmdbId: 4, status: 'interested' }).status, 'watchlist');
    assert.equal(migrateOldDoc({ tmdbId: 5, status: 'dismissed' }).status, 'passed');
    assert.equal(migrateOldDoc({ tmdbId: 6, status: 'seen' }).watches[0].dateUnknown, true);
    assert.equal(migrateOldDoc(null), null);
});

test('migration never drops a first-version document', () => {
    const old = { id: 'tv_77', status: 'interested', title: 'Harbour', source: 'trending', popularity: 41.2, custom: { a: 1 } };
    const fromId = migrateOldDoc(old);
    assert.equal(fromId.key, 'tv_77');
    assert.equal(fromId.status, 'watchlist');
    assert.deepEqual(fromId.legacy, old);
    assert.equal(migrateOldDoc({ id: '550', status: 'seen' }).key, 'movie_550');
    const odd = migrateOldDoc({ id: 'weird id', status: 'seen', title: 'Mystery' });
    assert.equal(odd.key, 'legacy_weird_id');
    assert.equal(odd.status, null);
    assert.equal(odd.legacy.status, 'seen');
    assert.equal(migrateOldDoc({ id: '9', tmdbId: 9, status: 'seen', rating: 0 }).rating, null);
});

test('days on list', () => {
    assert.equal(daysOnList({ addedAt: '2026-11-02T10:00:00Z' }, now), 33);
});

test('a cinema run ends after 120 days when there is no digital date', () => {
    const now = new Date('2026-12-05T12:00:00Z');
    assert.equal(releaseState({ mediaType: 'movie', cinemaDate: '1999-11-12', releaseDate: '1999-11-12' }, now).inCinemas, false);
    assert.equal(releaseState({ mediaType: 'movie', cinemaDate: '2026-11-01', releaseDate: '2026-11-01' }, now).inCinemas, true);
    assert.equal(releaseState({ mediaType: 'movie', cinemaDate: '2026-11-01', digitalDate: '2026-12-01' }, now).inCinemas, false);
});

// ─── Edges ───────────────────────────────────────────────────────────
test('next episode: skips seasons with no episodes yet, and ends after the last episode', () => {
    const meta = { seasons: [{ season: 1, episodes: 2 }, { season: 2, episodes: 0 }, { season: 3, episodes: 6 }] };
    assert.deepEqual(nextEpisodeAfter(meta, { season: 1, episode: 2 }), { season: 3, episode: 1 });
    assert.equal(nextEpisodeAfter(meta, { season: 3, episode: 6 }), null);
    assert.equal(nextEpisodeAfter({ seasons: [] }, null), null);
    assert.deepEqual(nextEpisodeAfter(meta, { season: 1, episode: 9 }), { season: 3, episode: 1 }, 'progress past a season\'s count moves on');
});

test('episodes behind: none when you are ahead of what has aired, or nothing has aired', () => {
    const meta = { seasons: [{ season: 1, episodes: 4 }, { season: 2, episodes: 8 }], lastEpisode: { season: 2, episode: 3 } };
    assert.equal(episodesBehind(meta, { season: 2, episode: 3 }), 0);
    assert.equal(episodesBehind(meta, { season: 2, episode: 5 }), 0);
    assert.equal(episodesBehind(meta, null), 7);
    assert.equal(episodesBehind({ seasons: meta.seasons }, null), 0);
});

test('a film is out on its digital release day and leaves cinemas that day', () => {
    const meta = { mediaType: 'movie', cinemaDate: '2026-10-01', digitalDate: '2026-12-06' };
    const s = releaseState(meta, new Date('2026-12-06T12:00:00'));
    assert.equal(s.kind, 'out');
    assert.equal(s.inCinemas, false);
    assert.equal(releaseState(meta, new Date('2026-12-05T12:00:00')).inCinemas, true);
});

test('where to watch: rent only, buy only, and nothing known', () => {
    const base = { mediaType: 'movie', releaseDate: '2020-01-01' };
    assert.equal(whereToWatch({ ...base, providers: { stream: [], rent: [{ id: 2, name: 'Shop' }], buy: [] } }).label, 'Rent or buy');
    assert.equal(whereToWatch({ ...base, providers: { stream: [], rent: [], buy: [{ id: 2, name: 'Shop' }] } }).label, 'Buy');
    assert.equal(whereToWatch(base).label, '');
    assert.equal(whereToWatch(null).label, '');
});
