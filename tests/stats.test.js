import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearSummary, filmNumberInYear, genreAverage, watchedTotals } from '../js/lib/stats.js';

const titles = [
    { key: 'movie_1', mediaType: 'movie', rating: 8, meta: { runtime: 120, genres: ['Mystery'] }, watches: [{ watchedAt: '2026-01-10', rating: 8, where: 'cinema' }, { watchedAt: '2025-05-01', rating: 7 }] },
    { key: 'movie_2', mediaType: 'movie', rating: 6, meta: { runtime: 90, genres: ['Mystery', 'Drama'] }, watches: [{ watchedAt: '2026-03-02', rating: 6, where: 'streaming' }] },
    { key: 'movie_3', mediaType: 'movie', meta: { genres: ['Mystery'] }, watches: [{ watchedAt: '2026-03-05', rating: 10 }, { watchedAt: '2026-01-01', dateUnknown: true }] },
    { key: 'tv_1', mediaType: 'tv', rating: 9, meta: {}, watches: [{ watchedAt: '2026-11-14', rating: 9 }] },
];

test('year summary', () => {
    const s = yearSummary(titles, 2026);
    assert.equal(s.films, 3);
    assert.equal(s.series, 1);
    assert.equal(s.minutes, 210);
    assert.equal(s.months[0], 1);
    assert.equal(s.months[2], 2);
    assert.equal(s.ratings[10], 1);
    assert.equal(s.averageRating, 8.3);
    assert.equal(s.cinema, 1);
    assert.equal(s.streaming, 1);
    assert.deepEqual(s.topGenres[0], ['Mystery', 3]);
});

test('film number in the year', () => {
    assert.equal(filmNumberInYear(titles, '2026-03-03'), 3);
    assert.equal(filmNumberInYear(titles, '2026-03-03', 'movie_2'), 2);
});

test('genre average needs at least 3 ratings', () => {
    assert.equal(genreAverage(titles, 'Mystery'), 7.8);
    assert.equal(genreAverage(titles, 'Drama'), null);
});

test('watched totals', () => {
    assert.deepEqual(watchedTotals(titles), { films: 3, series: 1, averageRating: 7.7 });
});
