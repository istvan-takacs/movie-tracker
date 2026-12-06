// RFC 5545 details of the subscribed calendar: escaping, line folding, all-day events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, releaseEvent } from '../js/lib/calendar.js';

const unfold = (ics) => ics.replace(/\r\n /g, '');
const line = (ics, name) => unfold(ics).split('\r\n').find((l) => l.startsWith(name));

test('commas, semicolons, backslashes and new lines in titles are escaped', () => {
    const ics = buildIcs([{ uid: 'u@x', date: '2026-12-11', title: 'Love; Death, and \\Robots\nPart 2' }], { now: new Date('2026-12-06T10:00:00Z') });
    // String.raw: what the file must contain, byte for byte (a stray '\;' in a normal string is just ';')
    assert.equal(line(ics, 'SUMMARY:'), String.raw`SUMMARY:Love\; Death\, and \\Robots\nPart 2`);
});

test('long lines are folded at 75 octets without splitting a character, and unfold to the original', () => {
    const title = 'Amélie und die Ärzte · 千と千尋の神隠し · '.repeat(4);
    const ics = buildIcs([{ uid: 'u@x', date: '2026-12-11', title }], { now: new Date('2026-12-06T10:00:00Z') });
    const enc = new TextEncoder();
    for (const l of ics.split('\r\n')) assert.ok(enc.encode(l).length <= 75, `line too long: ${enc.encode(l).length} octets`);
    assert.ok(!ics.includes('\uFFFD'), 'no character was cut in half');
    assert.equal(line(ics, 'SUMMARY:'), `SUMMARY:${title}`);
});

test('events are all-day, end the next day (across a year end) and use CRLF line endings', () => {
    const ics = buildIcs([releaseEvent({ key: 'movie_1', kind: 'cinema', date: '2026-12-31', title: 'Year End' }, { appUrl: 'https://app.test/' })], { now: new Date('2026-12-06T10:00:00Z') });
    assert.ok(ics.endsWith('\r\n'));
    assert.ok(!/[^\r]\n/.test(ics), 'every line ends with CRLF');
    assert.equal(line(ics, 'DTSTART'), 'DTSTART;VALUE=DATE:20261231');
    assert.equal(line(ics, 'DTEND'), 'DTEND;VALUE=DATE:20270101');
    assert.equal(line(ics, 'DTSTAMP'), 'DTSTAMP:20261206T100000Z');
    assert.equal(line(ics, 'DESCRIPTION'), 'DESCRIPTION:https://app.test/#/title/movie_1');
});

test('each season of a series has its own event id, so calendars do not merge them', () => {
    const a = releaseEvent({ key: 'tv_1', kind: 'season', season: 2, date: '2026-01-01', title: 'S' });
    const b = releaseEvent({ key: 'tv_1', kind: 'season', season: 3, date: '2027-01-01', title: 'S' });
    assert.notEqual(a.uid, b.uid);
    assert.equal(releaseEvent({ key: 'movie_1', kind: 'cinema', date: '2026-01-01', title: 'F' }).description, '');
});

test('an empty calendar is still a valid calendar', () => {
    const ics = buildIcs([], { now: new Date('2026-12-06T10:00:00Z') });
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.ok(!ics.includes('BEGIN:VEVENT'));
});
