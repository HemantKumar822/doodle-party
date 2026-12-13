'use client';

import { DEFAULT_SETTINGS, type GameMode, type Player, type RoomSettings } from '@/app/_types/game';

/**
 * Game Modes Configuration
 * 
 * Classic: Standard drawing & guessing
 * Speed: Faster turns (50% time), 1.5x points, no word hints
 * Relay: Pass drawing between 3 players, each gets 1/3 time, first drawer picks word
 */

export interface GameModeConfig {
    name: string;
    emoji: string;
    description: string;
    /** Short badge label for mode cards */
    badgeLabel: string;
    /** Multiplier for draw time (e.g., 0.5 = half time) */
    timeMultiplier: number;
    /** Default effective draw time in seconds (based on DEFAULT_SETTINGS.draw_time) */
    effectiveDrawTime: number;
    /** Multiplier for points earned */
    pointsMultiplier: number;
    /** Whether drawer can choose from multiple words */
    allowWordChoice: boolean;
    /** Number of times the canvas passes in relay mode (1 = normal, 3 = relay) */
    relayPasses: number;
    /** Whether to show letter hints over time */
    showHints: boolean;
    /** Word selection time in seconds */
    wordSelectionTime: number;
    /** Scoreboard countdown time in seconds */
    scoreboardDuration: number;
    /** Whether turn auto-ends when all guess correctly */
    autoEndOnAllGuessed: boolean;
}

export interface GameModeDisplayMeta {
    mode: GameMode;
    name: string;
    emoji: string;
    description: string;
    badgeLabel: string;
    effectiveDrawTime: number;
    relaySegmentTime: number;
    scoreboardDuration: number;
    relayPasses: number;
    pointsMultiplier: number;
    showHints: boolean;
    wordSelectionTime: number;
    ruleSummary: string;
    rulePills: string[];
}

export const GAME_MODE_CONFIG: Record<GameMode, GameModeConfig> = {
    classic: {
        name: 'Classic',
        emoji: '🎨',
        description: 'Standard drawing & guessing fun!',
        badgeLabel: 'Standard',
        timeMultiplier: 1.0,
        effectiveDrawTime: Math.floor(DEFAULT_SETTINGS.draw_time * 1.0),
        pointsMultiplier: 1.0,
        allowWordChoice: true,
        relayPasses: 1,
        showHints: true,
        wordSelectionTime: 10,
        scoreboardDuration: 10,
        autoEndOnAllGuessed: true,
    },
    speed: {
        name: 'Speed Draw',
        emoji: '⚡',
        description: 'Half the time, 1.5x the points!',
        badgeLabel: '1.5× Points',
        timeMultiplier: 0.5,
        effectiveDrawTime: Math.floor(DEFAULT_SETTINGS.draw_time * 0.5),
        pointsMultiplier: 1.5,
        allowWordChoice: true,
        relayPasses: 1,
        showHints: false, // No hints in speed mode
        wordSelectionTime: 5, // Faster word selection
        scoreboardDuration: 5,
        autoEndOnAllGuessed: true,
    },
    relay: {
        name: 'Relay Draw',
        emoji: '🔄',
        description: 'Pass the drawing to teammates!',
        badgeLabel: '3-Player Pass',
        timeMultiplier: 1.0, // Same total time, but split between drawers
        effectiveDrawTime: Math.floor(DEFAULT_SETTINGS.draw_time * 1.0),
        pointsMultiplier: 1.0,
        allowWordChoice: true,
        relayPasses: 3, // Drawing passes between 3 players
        showHints: true,
        wordSelectionTime: 10,
        scoreboardDuration: 10,
        autoEndOnAllGuessed: true,
    },
};

const GAME_MODE_ORDER: GameMode[] = ['classic', 'speed', 'relay'];

/**
 * Get effective draw time for a mode
 */
export function getEffectiveDrawTime(settings: Partial<RoomSettings>): number {
    const baseTime = settings.draw_time ?? DEFAULT_SETTINGS.draw_time;
    const modeConfig = GAME_MODE_CONFIG[settings.game_mode ?? 'classic'];
    return Math.floor(baseTime * modeConfig.timeMultiplier);
}

/**
 * Get effective draw time per relay segment
 * In relay mode, total time is split between drawers
 */
export function getRelaySegmentTime(settings: Partial<RoomSettings>): number {
    const totalTime = getEffectiveDrawTime(settings);
    const modeConfig = GAME_MODE_CONFIG[settings.game_mode ?? 'classic'];
    return Math.floor(totalTime / modeConfig.relayPasses);
}

/**
 * Get crisp rule & display metadata for a game mode card given an optional base draw time.
 */
export function getModeDisplayMeta(
    gameMode: GameMode,
    baseDrawTime: number = DEFAULT_SETTINGS.draw_time
): GameModeDisplayMeta {
    const config = GAME_MODE_CONFIG[gameMode];
    const effectiveDrawTime = getEffectiveDrawTime({ game_mode: gameMode, draw_time: baseDrawTime });
    const relaySegmentTime = getRelaySegmentTime({ game_mode: gameMode, draw_time: baseDrawTime });

    const drawLabel = config.relayPasses > 1
        ? `${effectiveDrawTime}s (${relaySegmentTime}s × ${config.relayPasses})`
        : `${effectiveDrawTime}s draw`;
    const pointsLabel = config.pointsMultiplier !== 1
        ? `${config.pointsMultiplier}× pts`
        : '1× pts';
    const hintsLabel = config.showHints ? 'Hints on' : 'No hints';
    const breakLabel = `${config.scoreboardDuration}s break`;

    const rulePills = [drawLabel, pointsLabel, hintsLabel, breakLabel];

    return {
        mode: gameMode,
        name: config.name,
        emoji: config.emoji,
        description: config.description,
        badgeLabel: config.badgeLabel,
        effectiveDrawTime,
        relaySegmentTime,
        scoreboardDuration: config.scoreboardDuration,
        relayPasses: config.relayPasses,
        pointsMultiplier: config.pointsMultiplier,
        showHints: config.showHints,
        wordSelectionTime: config.wordSelectionTime,
        ruleSummary: rulePills.join(' · '),
        rulePills,
    };
}

/**
 * Get ordered display metadata for all game modes for SettingsPanel visual mode cards.
 */
export function getAllGameModeDisplays(
    baseDrawTime: number = DEFAULT_SETTINGS.draw_time
): GameModeDisplayMeta[] {
    return GAME_MODE_ORDER.map(mode => getModeDisplayMeta(mode, baseDrawTime));
}

/**
 * Get word selection timeout for current mode
 */
export function getWordSelectionTime(gameMode: GameMode): number {
    return GAME_MODE_CONFIG[gameMode].wordSelectionTime;
}

/**
 * Get scoreboard countdown duration for current mode
 */
export function getScoreboardDuration(gameMode: GameMode): number {
    return GAME_MODE_CONFIG[gameMode].scoreboardDuration;
}

/**
 * Check if hints should be shown for current mode
 */
export function shouldShowHints(gameMode: GameMode): boolean {
    return GAME_MODE_CONFIG[gameMode].showHints;
}

/**
 * Check if mode is relay mode
 */
export function isRelayMode(gameMode: GameMode): boolean {
    return gameMode === 'relay';
}

/**
 * Get the current relay drawer index within a turn
 * For a turn with 3 relay passes: returns 0, 1, or 2 based on time elapsed
 */
export function getRelayDrawerIndex(
    settings: RoomSettings,
    wordSelectedAt: string | null,
    turnEndsAt: string | null
): number {
    if (!wordSelectedAt || !turnEndsAt || settings.game_mode !== 'relay') {
        return 0;
    }

    const segmentTime = getRelaySegmentTime(settings);
    const relayPasses = GAME_MODE_CONFIG.relay.relayPasses;

    const startTime = new Date(wordSelectedAt).getTime();
    const now = Date.now();

    // Calculate how much time has passed
    const elapsed = Math.max(0, now - startTime);
    const elapsedSeconds = Math.floor(elapsed / 1000);

    // Determine which relay segment we're in
    const segment = Math.min(Math.floor(elapsedSeconds / segmentTime), relayPasses - 1);
    return segment;
}

type EligiblePlayerLike = Pick<Player, 'turn_order'> &
    Partial<Pick<Player, 'is_connected' | 'is_spectator'>>;

function getSortedEligiblePlayers<T extends EligiblePlayerLike>(players: T[]): T[] {
    return players
        .filter(p => p.is_connected !== false && !p.is_spectator)
        .sort((a, b) => (a.turn_order ?? 0) - (b.turn_order ?? 0));
}

/**
 * Resolve the next connected, non-spectator drawer after `currentDrawerIndex`
 * ordered by `turn_order` (wrapping cleanly to the first eligible player).
 */
export function resolveNextDrawer(
    players: Player[],
    currentDrawerIndex: number
): Player | null {
    const sortedPlayers = getSortedEligiblePlayers(players);
    if (sortedPlayers.length === 0) return null;

    return (
        sortedPlayers.find(p => (p.turn_order ?? 0) > currentDrawerIndex) ??
        sortedPlayers[0] ??
        null
    );
}

/**
 * Get the actual drawer for relay mode
 * Cycles through eligible (connected, non-spectator) players based on relay segment
 */
export function getRelayDrawerId(
    players: { id: string; turn_order: number | null; is_connected?: boolean; is_spectator?: boolean }[],
    baseDrawerIndex: number,
    relaySegment: number
): string | null {
    const sortedPlayers = getSortedEligiblePlayers(players);
    if (sortedPlayers.length === 0) return null;

    const basePos = sortedPlayers.findIndex(p => p.turn_order === baseDrawerIndex);
    const effectiveIndex =
        basePos >= 0
            ? (basePos + relaySegment) % sortedPlayers.length
            : (baseDrawerIndex + relaySegment) % sortedPlayers.length;

    return sortedPlayers[effectiveIndex]?.id ?? null;
}

/**
 * Get display text for relay mode progress
 */
export function getRelayProgressText(relaySegment: number, totalPasses: number): string {
    return `Drawer ${relaySegment + 1} of ${totalPasses}`;
}
