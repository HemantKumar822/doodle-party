import assert from 'node:assert/strict';
import test from 'node:test';
import {
    getEffectiveDrawTime,
    getRelayDrawerId,
    getRelaySegmentTime,
    getScoreboardDuration,
    shouldShowHints,
} from '../app/_lib/gameModes.ts';
import { DEFAULT_SETTINGS } from '../app/_types/game.ts';

const settings = (overrides = {}) => ({ ...DEFAULT_SETTINGS, ...overrides });

test('hints are enabled for classic and relay but disabled for speed', () => {
    assert.equal(shouldShowHints('classic'), true);
    assert.equal(shouldShowHints('speed'), false);
    assert.equal(shouldShowHints('relay'), true);
});

test('scoreboard duration is five seconds in speed and ten seconds otherwise', () => {
    assert.equal(getScoreboardDuration('speed'), 5);
    assert.equal(getScoreboardDuration('classic'), 10);
    assert.equal(getScoreboardDuration('relay'), 10);
});

test('effective draw time applies the speed-mode multiplier and floors the result', () => {
    assert.equal(getEffectiveDrawTime(settings({ draw_time: 81, game_mode: 'classic' })), 81);
    assert.equal(getEffectiveDrawTime(settings({ draw_time: 81, game_mode: 'speed' })), 40);
});

test('relay draw time is divided into three equal segments', () => {
    assert.equal(getRelaySegmentTime(settings({ draw_time: 120, game_mode: 'relay' })), 40);
});

test('relay segment time follows the effective mode draw time', () => {
    assert.equal(getRelaySegmentTime(settings({ draw_time: 81, game_mode: 'speed' })), 40);
});

test('relay drawer selection sorts by turn order and advances from the base index', () => {
    const players = [
        { id: 'third', turn_order: 2 },
        { id: 'first', turn_order: 0 },
        { id: 'second', turn_order: 1 },
    ];

    assert.equal(getRelayDrawerId(players, 0, 2), 'third');
});

test('relay drawer selection returns null for an empty player list', () => {
    assert.equal(getRelayDrawerId([], 0, 0), null);
});

test('relay drawer selection skips offline players and spectators', () => {
    const players = [
        { id: 'first', turn_order: 0, is_connected: true, is_spectator: false },
        { id: 'offline', turn_order: 1, is_connected: false, is_spectator: false },
        { id: 'spectator', turn_order: 2, is_connected: true, is_spectator: true },
        { id: 'fourth', turn_order: 3, is_connected: true, is_spectator: false },
    ];

    assert.equal(getRelayDrawerId(players, 0, 1), 'fourth');
    assert.equal(getRelayDrawerId(players, 0, 2), 'first');
});

test('relay drawer selection returns null when all players are offline or spectators', () => {
    const players = [
        { id: 'offline', turn_order: 0, is_connected: false, is_spectator: false },
        { id: 'spectator', turn_order: 1, is_connected: true, is_spectator: true },
    ];

    assert.equal(getRelayDrawerId(players, 0, 0), null);
});
