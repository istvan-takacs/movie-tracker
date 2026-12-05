import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeck, isNewSeries, isRerelease } from '../js/lib/discover.js';

const now = new Date(2026, 11, 5, 9);
const film = (id, releaseDate) => ({ key: `movie_${id}`, mediaType: 'movie', releaseDate });
const show = (id, firstAirDate) => ({ key: `tv_${id}`, mediaType: 'tv', firstAirDate, releaseDate: firstAirDate });

test('re-releases of old films are dropped', () => {
    assert.equal(isRerelease(film(1, '1999-10-15'), now), true);
    assert.equal(isRerelease(film(1, '2026-11-01'), now), false);
});

test('only new series count as new', () => {
    assert.equal(isNewSeries(show(1, '2026-12-10'), now), true);
    assert.equal(isNewSeries(show(1, '2026-10-20'), now), true);
    assert.equal(isNewSeries(show(1, '2012-01-01'), now), false);
    assert.equal(isNewSeries(show(1, null), now), true);
});

test('the deck skips decided titles, long-running series and duplicates', () => {
    const docs = { movie_2: { status: 'watchlist' }, tv_9: { status: 'passed' }, movie_3: { status: null } };
    const deck = buildDeck([film(1, '2026-12-11'), film(2, '2026-12-11'), film(3, '2026-12-11'), film(1, '2026-12-11'), show(8, '2010-01-01'), show(9, '2026-12-10'), show(10, '2026-12-10')], { decided: (k) => docs[k] || null, now });
    assert.deepEqual(deck.map((d) => d.key), ['movie_1', 'movie_3', 'tv_10']);
});

test('new seasons appear only when asked for, and never for a passed series', () => {
    const docs = { tv_9: { status: 'passed' } };
    const deck = buildDeck([show(8, '2010-01-01'), show(9, '2010-01-01')], { decided: (k) => docs[k] || null, seriesMode: 'both', now });
    assert.deepEqual(deck.map((d) => d.key), ['tv_8']);
});
