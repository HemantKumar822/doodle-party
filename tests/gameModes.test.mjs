import assert from 'node:assert/strict';
import test from 'node:test';
import {
    GAME_MODE_CONFIG,
    getAllGameModeDisplays,
    getEffectiveDrawTime,
    getModeDisplayMeta,
    getRelayDrawerId,
    getRelaySegmentTime,
    getScoreboardDuration,
    resolveNextDrawer,
    shouldShowHints,
} from '../app/_lib/gameModes.ts';
import { DEFAULT_SETTINGS } from '../app/_types/game.ts';

const settings = (overrides = {}) => ({ ...DEFAULT_SETTINGS, ...overrides });

const makePlayer = (overrides = {}) => ({
    id: 'p-1',
    room_id: 'room-1',
    display_name: 'Player',
    score: 0,
    is_host: false,
    is_connected: true,
    is_spectator: false,
    turn_order: 0,
    joined_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
});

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

test('resolveNextDrawer advances to next eligible player by turn_order without mutating input', () => {
    const p2 = makePlayer({ id: 'p2', turn_order: 2 });
    const p0 = makePlayer({ id: 'p0', turn_order: 0 });
    const p1 = makePlayer({ id: 'p1', turn_order: 1 });
    const players = [p2, p0, p1];

    assert.equal(resolveNextDrawer(players, 0)?.id, 'p1');
    assert.equal(resolveNextDrawer(players, 1)?.id, 'p2');
    assert.deepEqual(players.map(p => p.id), ['p2', 'p0', 'p1']);
});

test('resolveNextDrawer wraps cleanly to the first eligible player after the last drawer', () => {
    const players = [
        makePlayer({ id: 'p0', turn_order: 0 }),
        makePlayer({ id: 'p1', turn_order: 1 }),
        makePlayer({ id: 'p2', turn_order: 2 }),
    ];

    assert.equal(resolveNextDrawer(players, 2)?.id, 'p0');
    assert.equal(resolveNextDrawer(players, 99)?.id, 'p0');
    assert.equal(resolveNextDrawer(players, -1)?.id, 'p0');
});

test('resolveNextDrawer skips disconnected players and spectators and accepts undefined flags', () => {
    const players = [
        makePlayer({ id: 'p0', turn_order: 0, is_connected: undefined, is_spectator: undefined }),
        makePlayer({ id: 'offline', turn_order: 1, is_connected: false, is_spectator: false }),
        makePlayer({ id: 'spectator', turn_order: 2, is_connected: true, is_spectator: true }),
        makePlayer({ id: 'p3', turn_order: 3, is_connected: true, is_spectator: false }),
    ];

    assert.equal(resolveNextDrawer(players, 0)?.id, 'p3');
    assert.equal(resolveNextDrawer(players, 3)?.id, 'p0');
});

test('resolveNextDrawer handles single eligible player and empty/ineligible lists', () => {
    const solo = [
        makePlayer({ id: 'solo', turn_order: 0 }),
        makePlayer({ id: 'offline', turn_order: 1, is_connected: false }),
    ];

    assert.equal(resolveNextDrawer(solo, 0)?.id, 'solo');
    assert.equal(resolveNextDrawer([], 0), null);
    assert.equal(
        resolveNextDrawer(
            [
                makePlayer({ id: 'off', turn_order: 0, is_connected: false }),
                makePlayer({ id: 'spec', turn_order: 1, is_spectator: true }),
            ],
            0
        ),
        null
    );
});

test('GAME_MODE_CONFIG exposes rule metadata and badge labels for all modes', () => {
    for (const mode of ['classic', 'speed', 'relay']) {
        const cfg = GAME_MODE_CONFIG[mode];
        assert.equal(typeof cfg.effectiveDrawTime, 'number');
        assert.equal(typeof cfg.scoreboardDuration, 'number');
        assert.equal(typeof cfg.relayPasses, 'number');
        assert.equal(typeof cfg.badgeLabel, 'string');
        assert.ok(cfg.badgeLabel.length > 0);
    }

    assert.equal(GAME_MODE_CONFIG.classic.effectiveDrawTime, DEFAULT_SETTINGS.draw_time);
    assert.equal(GAME_MODE_CONFIG.speed.effectiveDrawTime, Math.floor(DEFAULT_SETTINGS.draw_time * 0.5));
    assert.equal(GAME_MODE_CONFIG.relay.relayPasses, 3);
});

test('mode display helpers compute dynamic rule summaries for SettingsPanel cards', () => {
    const speedMeta = getModeDisplayMeta('speed', 80);
    assert.equal(speedMeta.effectiveDrawTime, 40);
    assert.equal(speedMeta.scoreboardDuration, 5);
    assert.equal(speedMeta.relayPasses, 1);
    assert.equal(speedMeta.showHints, false);
    assert.equal(speedMeta.badgeLabel, '1.5× Points');
    assert.ok(speedMeta.rulePills.includes('40s draw'));
    assert.ok(speedMeta.ruleSummary.includes('No hints'));

    const relayMeta = getModeDisplayMeta('relay', 90);
    assert.equal(relayMeta.effectiveDrawTime, 90);
    assert.equal(relayMeta.relaySegmentTime, 30);
    assert.equal(relayMeta.relayPasses, 3);
    assert.ok(relayMeta.rulePills.includes('90s (30s × 3)'));

    const allModes = getAllGameModeDisplays(60);
    assert.deepEqual(allModes.map(m => m.mode), ['classic', 'speed', 'relay']);
    assert.equal(allModes[1].effectiveDrawTime, 30);
});
