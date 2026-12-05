import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runtime, ordinal, plural, score } from '../js/lib/format.js';

test('runtime has no abbreviations', () => {
    assert.equal(runtime(118), '1 hour 58 minutes');
    assert.equal(runtime(120), '2 hours');
    assert.equal(runtime(61), '1 hour 1 minute');
    assert.equal(runtime(45), '45 minutes');
    assert.equal(runtime(0), '');
});

test('ordinal and plural', () => {
    assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 42, 113].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '42nd', '113th']);
    assert.equal(plural(1, 'film'), '1 film');
    assert.equal(plural(1240, 'user'), '1,240 users');
    assert.equal(plural(2, 'series', 'series'), '2 series');
});

test('score hides zero ratings', () => {
    assert.equal(score(7.56), '7.6');
    assert.equal(score(0), null);
    assert.equal(score(undefined), null);
});
