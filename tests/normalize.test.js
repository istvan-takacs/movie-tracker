import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromListItem, fromDetails, fromOmdb, fromSeason, keyOf, parseKey } from '../js/lib/normalize.js';

test('keys', () => {
    assert.equal(keyOf('movie', 12), 'movie_12');
    assert.equal(keyOf('tv', 7), 'tv_7');
    assert.deepEqual(parseKey('tv_7'), { mediaType: 'tv', tmdbId: 7 });
    assert.equal(parseKey('12'), null);
});

test('list items map genre ids to full names', () => {
    const m = fromListItem({ id: 1, title: 'Night Harbour', release_date: '2026-11-20', genre_ids: [9648, 878], vote_average: 7.6, vote_count: 10 }, 'movie');
    assert.equal(m.key, 'movie_1');
    assert.equal(m.year, 2026);
    assert.deepEqual(m.genres, ['Mystery', 'Science fiction']);
    const tv = fromListItem({ id: 2, name: 'Brightwater', first_air_date: '', media_type: 'tv' });
    assert.equal(tv.mediaType, 'tv');
    assert.equal(tv.releaseDate, null);
    assert.equal(fromListItem(null), null);
});

test('movie details use the regional cinema date and certificate', () => {
    const m = fromDetails({
        id: 1, title: 'Paper Satellites', release_date: '2026-10-01', runtime: 118,
        genres: [{ id: 878, name: 'Science Fiction' }],
        credits: { cast: [{ id: 9, name: 'Aria Bloom', character: 'Nell', profile_path: '/a.jpg' }], crew: [{ job: 'Director', name: 'Jonas Lind' }, { job: 'Writer', name: 'X' }] },
        videos: { results: [{ site: 'YouTube', type: 'Teaser', key: 't' }, { site: 'YouTube', type: 'Trailer', key: 'k', official: true }] },
        release_dates: { results: [{ iso_3166_1: 'GB', release_dates: [{ type: 3, release_date: '2026-12-11T00:00:00.000Z', certification: '12A' }, { type: 4, release_date: '2027-02-01T00:00:00.000Z', certification: '' }] }] },
        'watch/providers': { results: { GB: { link: 'https://x', flatrate: [{ provider_id: 8, provider_name: 'Lumen+', logo_path: '/l.png' }], rent: [{ provider_id: 2, provider_name: 'Store' }] } } },
        imdb_id: 'tt1',
    }, 'movie', 'GB');
    assert.equal(m.releaseDate, '2026-12-11');
    assert.equal(m.cinemaDate, '2026-12-11');
    assert.equal(m.digitalDate, '2027-02-01');
    assert.equal(m.certification, '12A');
    assert.deepEqual(m.genres, ['Science fiction']);
    assert.deepEqual(m.directors, ['Jonas Lind']);
    assert.equal(m.trailer.key, 'k');
    assert.equal(m.providers.stream[0].name, 'Lumen+');
    assert.equal(m.imdbId, 'tt1');
    assert.equal(m.cast[0].character, 'Nell');
});

test('streaming variants of one service are merged', () => {
    const m = fromDetails({ id: 1, title: 'X', 'watch/providers': { results: { GB: { flatrate: [{ provider_id: 9, provider_name: 'Amazon Prime Video' }], ads: [{ provider_id: 2100, provider_name: 'Amazon Prime Video with Ads' }, { provider_id: 9, provider_name: 'Amazon Prime Video' }] } } } }, 'movie', 'GB');
    assert.deepEqual(m.providers.stream.map((p) => p.name), ['Amazon Prime Video']);
});

test('movie details fall back to the worldwide date', () => {
    const m = fromDetails({ id: 1, title: 'X', release_date: '2026-05-01' }, 'movie', 'HU');
    assert.equal(m.releaseDate, '2026-05-01');
    assert.equal(m.providers, null);
});

test('series details', () => {
    const s = fromDetails({
        id: 5, name: 'Brightwater', first_air_date: '2024-03-01', episode_run_time: [52], created_by: [{ name: 'P N' }],
        seasons: [{ season_number: 0, episode_count: 3 }, { season_number: 1, episode_count: 8, air_date: '2024-03-01' }, { season_number: 2, episode_count: 8, air_date: '2026-10-30' }],
        next_episode_to_air: { season_number: 2, episode_number: 7, air_date: '2026-12-11', name: 'Spring Tide' },
        last_episode_to_air: { season_number: 2, episode_number: 6, air_date: '2026-12-04' },
        aggregate_credits: { cast: [{ id: 1, name: 'A', roles: [{ character: 'Ruth' }] }] },
        external_ids: { imdb_id: 'tt9' },
        content_ratings: { results: [{ iso_3166_1: 'GB', rating: '15' }] },
    }, 'tv', 'GB');
    assert.equal(s.seasons.length, 2);
    assert.equal(s.runtime, 52);
    assert.equal(s.nextEpisode.episode, 7);
    assert.equal(s.cast[0].character, 'Ruth');
    assert.equal(s.imdbId, 'tt9');
    assert.equal(s.certification, '15');
    assert.deepEqual(s.creators, ['P N']);
});

test('season episodes', () => {
    const eps = fromSeason({ episodes: [{ season_number: 2, episode_number: 1, name: '', air_date: '2026-10-30', runtime: 50 }] });
    assert.equal(eps[0].name, 'Episode 1');
});

test('OMDb ratings', () => {
    const r = fromOmdb({ Response: 'True', imdbRating: '7.9', imdbVotes: '12,345', Metascore: 'N/A', Ratings: [{ Source: 'Rotten Tomatoes', Value: '91%' }] });
    assert.deepEqual(r, { imdbRating: 7.9, imdbVotes: 12345, rottenTomatoes: 91, metascore: null });
    assert.equal(fromOmdb({ Response: 'False' }), null);
});
