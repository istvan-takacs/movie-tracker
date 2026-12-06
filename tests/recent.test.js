import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRecent, parseRecent, normQuery, RECENT_MAX } from '../js/lib/recent.js';

test('a new search goes to the front', () => {
    assert.deepEqual(addRecent(['Dune', 'Heat'], 'The Bear'), ['The Bear', 'Dune', 'Heat']);
});

test('searching again moves it to the front instead of repeating it, ignoring case, accents and spaces', () => {
    assert.deepEqual(addRecent(['Heat', 'Amélie', 'Dune'], '  amelie '), ['amelie', 'Heat', 'Dune']);
    assert.deepEqual(addRecent(['dune'], 'DUNE!'), ['DUNE!']);
});

test('the list keeps the 8 newest searches', () => {
    let list = [];
    for (let i = 1; i <= 12; i++) list = addRecent(list, `search ${i}`);
    assert.equal(list.length, RECENT_MAX);
    assert.equal(list[0], 'search 12');
    assert.equal(list.at(-1), 'search 5');
});

test('searches under 2 letters, empty or missing, are not kept', () => {
    assert.deepEqual(addRecent(['Dune'], 'a'), ['Dune']);
    assert.deepEqual(addRecent(['Dune'], '   '), ['Dune']);
    assert.deepEqual(addRecent(['Dune'], undefined), ['Dune']);
});

test('a stored list that is missing, corrupt or the wrong shape reads as empty or cleaned', () => {
    assert.deepEqual(parseRecent(null), []);
    assert.deepEqual(parseRecent('not json'), []);
    assert.deepEqual(parseRecent('{"a":1}'), []);
    assert.deepEqual(parseRecent('["Dune", 3, null, "", "  ", "Heat"]'), ['Dune', 'Heat']);
    assert.equal(parseRecent(JSON.stringify(Array.from({ length: 20 }, (_, i) => `q${i}`))).length, RECENT_MAX);
});

test('normQuery', () => {
    assert.equal(normQuery('  Léon: The Professional '), 'leon the professional');
    assert.equal(normQuery(null), '');
});
