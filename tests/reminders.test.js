import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upcomingReleases, reminderText } from '../js/lib/reminders.js';

const from = '2026-12-05';
const titles = [
    { key: 'movie_1', status: 'watchlist', mediaType: 'movie', meta: { title: 'Kingfisher', cinemaDate: '2026-12-11', digitalDate: '2027-02-01' } },
    { key: 'movie_2', status: 'watchlist', mediaType: 'movie', meta: { title: 'Low Tide', cinemaDate: '2026-11-01', digitalDate: '2026-12-20' } },
    { key: 'tv_3', status: 'watched', mediaType: 'tv', meta: { title: 'Brightwater', firstAirDate: '2024-01-01', nextEpisode: { season: 3, episode: 1, airDate: '2027-01-10' } } },
    { key: 'tv_4', status: 'passed', mediaType: 'tv', meta: { title: 'Skipped', nextEpisode: { season: 15, episode: 1, airDate: '2026-12-30' } } },
    { key: 'tv_5', status: 'watchlist', mediaType: 'tv', meta: { title: 'Harbour', firstAirDate: '2027-03-01' } },
];

test('release reminders follow the chosen kinds and never include passed series', () => {
    const r = upcomingReleases(titles, { from });
    assert.deepEqual(r.map((x) => [x.key, x.kind]), [['movie_1', 'cinema'], ['tv_3', 'season'], ['tv_5', 'premiere']]);
    const all = upcomingReleases(titles, { from, kinds: { watchlist: true, seasons: true, streaming: true } });
    assert.ok(all.some((x) => x.key === 'movie_2' && x.kind === 'streaming'));
    assert.ok(!all.some((x) => x.key === 'tv_4'));
    assert.equal(reminderText(r[1]), 'Brightwater: season 3 starts');
});

import { notificationFor, reminderSettings } from '../js/lib/reminders.js';
import { buildIcs, releaseEvent } from '../js/lib/calendar.js';

test('notification text and settings defaults', () => {
    const r = upcomingReleases(titles, { from });
    assert.equal(notificationFor([r[0]]).title, 'Kingfisher is in cinemas');
    assert.equal(notificationFor([r[0]], { weekAhead: true }).title, 'In a week: Kingfisher is in cinemas');
    assert.equal(notificationFor(r).body, 'Kingfisher, Brightwater and Harbour');
    assert.equal(notificationFor([]), null);
    assert.deepEqual(reminderSettings({}), { kinds: { watchlist: true, seasons: true, streaming: false }, day: true, week: false });
});

test('calendar file', () => {
    const r = upcomingReleases(titles, { from });
    const ics = buildIcs(r.map((x) => releaseEvent(x, { appUrl: 'https://example.test/app/' })), { now: new Date('2026-12-05T10:00:00Z') });
    assert.match(ics, /BEGIN:VCALENDAR\r\n/);
    assert.match(ics, /DTSTART;VALUE=DATE:20261211\r\nDTEND;VALUE=DATE:20261212/);
    assert.match(ics, /SUMMARY:Brightwater: season 3 starts/);
    assert.match(ics, /UID:tv_3-season-3@movie-tracker/);
    assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 3);
});

// ─── Boundaries ──────────────────────────────────────────────────────
import { upcomingReleases as releases } from '../js/lib/reminders.js';

const F = (key, status, meta) => ({ key, status, mediaType: 'movie', meta: { title: key, ...meta } });
const S = (key, status, meta, extra = {}) => ({ key, status, mediaType: 'tv', meta: { title: key, ...meta }, ...extra });

test('the window includes its first and last day, and nothing outside it', () => {
    const list = [F('a', 'watchlist', { cinemaDate: '2026-12-06' }), F('b', 'watchlist', { cinemaDate: '2026-12-13' }), F('c', 'watchlist', { cinemaDate: '2026-12-05' }), F('d', 'watchlist', { cinemaDate: '2026-12-14' })];
    assert.deepEqual(releases(list, { from: '2026-12-06', days: 7 }).map((r) => r.key), ['a', 'b']);
});

test('films only when on the watchlist; a film already watched or with no status never reminds', () => {
    const list = [F('w', 'watched', { cinemaDate: '2026-12-10' }), F('n', null, { cinemaDate: '2026-12-10' }), F('p', 'passed', { cinemaDate: '2026-12-10' })];
    assert.deepEqual(releases(list, { from: '2026-12-06', days: 30 }), []);
});

test('"streaming after the cinema" needs the cinema date to have passed and a later digital date', () => {
    const kinds = { watchlist: false, seasons: false, streaming: true };
    const list = [
        F('missed', 'watchlist', { cinemaDate: '2026-10-01', digitalDate: '2026-12-20' }),
        F('notYet', 'watchlist', { cinemaDate: '2026-12-10', digitalDate: '2026-12-20' }), // still to come to cinemas
        F('sameDay', 'watchlist', { cinemaDate: '2026-10-01', digitalDate: '2026-10-01' }),
        F('noCinema', 'watchlist', { digitalDate: '2026-12-20' }),
    ];
    assert.deepEqual(releases(list, { kinds, from: '2026-12-06', days: 30 }).map((r) => [r.key, r.kind]), [['missed', 'streaming']]);
});

test('a new season reminds only for episode 1 of season 2 or later, for a series you follow', () => {
    const next = (season, episode) => ({ nextEpisode: { season, episode, airDate: '2026-12-10' } });
    const list = [
        S('s3', 'watched', next(3, 1)),
        S('mid', 'watched', next(3, 4)),          // a mid-season episode
        S('first', 'watched', next(1, 1)),        // a premiere is not a "new season"
        S('progressOnly', null, next(2, 1), { progress: { season: 1, episode: 8 } }),
        S('stranger', null, next(2, 1)),          // never watched, not on the list
        S('passed', 'passed', next(2, 1), { progress: { season: 1, episode: 8 } }),
    ];
    assert.deepEqual(releases(list, { from: '2026-12-06', days: 30 }).map((r) => r.key), ['progressOnly', 's3']);
});

test('a series premiere on your watchlist reminds once, as a premiere, not also as a season', () => {
    const list = [S('new', 'watchlist', { firstAirDate: '2026-12-10', nextEpisode: { season: 2, episode: 1, airDate: '2026-12-10' } })];
    assert.deepEqual(releases(list, { from: '2026-12-06', days: 30 }).map((r) => r.kind), ['premiere']);
});

test('same-day releases are ordered by title; titles with no name are called Untitled', () => {
    const list = [F('k2', 'watchlist', { title: 'Zulu', cinemaDate: '2026-12-10' }), F('k1', 'watchlist', { title: 'Alpha', cinemaDate: '2026-12-10' }), { key: 'k3', status: 'watchlist', mediaType: 'movie', meta: { cinemaDate: '2026-12-09' } }];
    assert.deepEqual(releases(list, { from: '2026-12-06', days: 30 }).map((r) => r.title), ['Untitled', 'Alpha', 'Zulu']);
});

test('notification lists: two names joined with "and", more than three summed up', () => {
    const r = (title) => ({ key: title, title, kind: 'out', date: '2026-12-10' });
    assert.equal(notificationFor([r('A'), r('B')]).body, 'A and B');
    assert.equal(notificationFor([r('A'), r('B'), r('C'), r('D'), r('E')]).body, 'A, B, C and 2 more');
    assert.equal(notificationFor([r('A'), r('B')], { weekAhead: true }).title, 'In a week: 2 releases');
    assert.equal(notificationFor([]), null);
});
