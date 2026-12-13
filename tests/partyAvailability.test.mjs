import assert from 'node:assert/strict';
import test from 'node:test';
import { getPartyAvailability } from '../app/room/[roomId]/partyAvailability.ts';

test('finished parties remain unavailable even when players are present', () => {
    assert.equal(getPartyAvailability('finished', 2, 8), 'ended');
});

test('a waiting party with no remaining players is ended', () => {
    assert.equal(getPartyAvailability('waiting', 0, 8), 'ended');
});

test('a party at capacity is full', () => {
    assert.equal(getPartyAvailability('waiting', 8, 8), 'full');
});

test('a party below capacity remains available', () => {
    assert.equal(getPartyAvailability('playing', 2, 8), null);
});
