import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planLegacyMove } from '../js/actions.js';

test('planning the move keeps every old document', () => {
    const legacy = [
        { id: '550', tmdbId: 550, status: 'seen', title: 'Fight Club', rating: 8 },
        { id: 'tv_1399', status: 'interested', title: 'Harbour' },
        { id: 'odd one', status: 'dismissed' },
        { id: '550b', tmdbId: 550, status: 'interested', title: 'Fight Club again' },
        { id: '13', tmdbId: 13, status: 'seen' },
    ];
    const existing = new Map([['movie_13', { status: 'watched', watches: [{ id: 'x' }] }]]);
    const { ops, keyFor } = planLegacyMove(legacy, (k) => existing.get(k));
    assert.equal(keyFor.size, legacy.length);
    assert.equal(keyFor.get('550'), 'movie_550');
    assert.equal(keyFor.get('tv_1399'), 'tv_1399');
    assert.equal(keyFor.get('odd one'), 'legacy_odd_one');
    assert.equal(keyFor.get('550b'), 'legacy_550b');
    const forExisting = ops.find((o) => o.key === 'movie_13');
    assert.ok(forExisting.patch && !forExisting.doc, 'an existing title only gains the legacy copy');
    assert.equal(forExisting.patch.legacy.id, '13');
    assert.equal(ops.filter((o) => o.doc).length, 4);
});
