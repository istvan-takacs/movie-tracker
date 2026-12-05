import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isoDay, parseDay, addDays, daysBetween, daysUntil, fullDate, shortDate, monthYear, duration } from '../js/lib/dates.js';

const now = new Date(2026, 11, 5, 9);

test('isoDay uses the local calendar day', () => {
    assert.equal(isoDay(new Date(2026, 0, 1, 0, 30)), '2026-01-01');
});

test('parseDay accepts days and timestamps', () => {
    assert.equal(parseDay('2026-12-11').getDate(), 11);
    assert.equal(parseDay('nonsense'), null);
    assert.equal(parseDay(null), null);
    assert.equal(isoDay(parseDay('2026-03-04T10:00:00.000Z')), '2026-03-04');
});

test('day arithmetic crosses months and clock changes', () => {
    assert.equal(addDays('2026-03-28', 2), '2026-03-30');
    assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
    assert.equal(daysUntil('2026-12-11', now), 6);
    assert.equal(daysUntil('2026-12-01', now), -4);
});

test('labels spell out days and months, and add the year only when needed', () => {
    assert.equal(fullDate('2026-12-11', now), 'Friday 11 December');
    assert.equal(fullDate('2027-03-19', now), 'Friday 19 March 2027');
    assert.equal(shortDate('2026-11-02', now), '2 November');
    assert.equal(monthYear('2026-12-03'), 'December 2026');
});

test('duration words', () => {
    assert.equal(duration(1), '1 day');
    assert.equal(duration(13), '13 days');
    assert.equal(duration(14), '2 weeks');
    assert.equal(duration(104), '3 months');
});
