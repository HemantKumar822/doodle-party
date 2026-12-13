import assert from 'node:assert/strict';
import test from 'node:test';
import { isAllAudioMuted, toggleAllAudioMute } from '../app/_contexts/audioMuteState.ts';

test('global mute switches both channels on from a mixed state', () => {
    assert.deepEqual(toggleAllAudioMute(true, false), { musicMuted: true, sfxMuted: true });
});

test('global mute switches both channels off when both are muted', () => {
    assert.deepEqual(toggleAllAudioMute(true, true), { musicMuted: false, sfxMuted: false });
});

test('global mute is active only when both channels are muted', () => {
    assert.equal(isAllAudioMuted(true, true), true);
    assert.equal(isAllAudioMuted(true, false), false);
});
