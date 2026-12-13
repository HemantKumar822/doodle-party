import type { GameMode, RoomSettings } from '@/app/_types/game';

/**
 * Centralized game configuration: limits, timers, scoring, canvas defaults, and room settings options.
 */

export const GAME_LIMITS = {
    MIN_NAME_LENGTH: 2,
    MAX_NAME_LENGTH: 20,
    MIN_GUESS_LENGTH: 1,
    MAX_GUESS_LENGTH: 100,
    ROOM_CODE_LENGTH: 6,
    MIN_PLAYERS_TO_START: 2,
    MAX_CHAT_MESSAGES: 20,
} as const;

export const GAME_TIMERS = {
    SCOREBOARD_DURATION_SECONDS: 15,
    SCOREBOARD_TICK_MS: 250,
    WORD_SELECTION_WATCHDOG_MS: 15_000,
    DRAWER_DISCONNECT_GRACE_MS: 15_000,
    IDLE_WARNING_MS: 2 * 60 * 1000,
    IDLE_KICK_MS: 3 * 60 * 1000,
    IDLE_CHECK_INTERVAL_MS: 30_000,
    HINT_INTERVAL_SECONDS: 20,
    CLOSE_MATCH_TOAST_MS: 2_500,
    SNAPSHOT_REQUEST_DELAY_MS: 500,
    TIMER_FAST_TICK_THRESHOLD_SECONDS: 5,
    TIMER_WARN_THRESHOLD_SECONDS: 10,
    RECENT_JOIN_GRACE_MS: 10_000,
    JUST_JOINED_GRACE_MS: 3_000,
} as const;

export const SCORING_CONFIG = {
    BASE_POINTS: 1000,
    DECAY_PER_SECOND: 12.5,
    MIN_POINTS: 100,
    RANK_MULTIPLIERS: {
        FIRST: 1.0,
        SECOND: 0.75,
        DEFAULT: 0.50,
    },
    DRAWER_SHARE: 0.25,
} as const;

export const CANVAS_CONFIG = {
    WIDTH: 800,
    HEIGHT: 800,
    BRUSH_SIZES: [2, 6, 12, 22] as const,
    DEFAULT_BRUSH_SIZE: 6,
    MAX_HISTORY: 20,
    BROADCAST_INTERVAL_MS: 16,
    FLOOD_FILL_TOLERANCE: 24,
    SNAPSHOT_QUALITY: 0.75,
    MAX_DPR: 2,
} as const;

export const SETTINGS_OPTIONS = {
    DRAW_TIME: [30, 45, 60, 80, 90, 120] as const,
    ROUNDS: [1, 2, 3, 4, 5, 6, 8, 10] as const,
    MAX_PLAYERS: [2, 4, 6, 8, 10, 12, 16] as const,
    WORD_COUNT: [2, 3, 4, 5] as const,
    GAME_MODES: [
        { value: 'classic', label: '🎨 Classic', desc: 'Standard drawing & guessing fun!', badgeLabel: 'Standard' },
        { value: 'speed', label: '⚡ Speed Draw', desc: 'Half the time, 1.5x the points!', badgeLabel: '1.5× Points' },
        { value: 'relay', label: '🔄 Relay Draw', desc: 'Pass the drawing to teammates!', badgeLabel: '3-Player Pass' },
    ] as { value: GameMode; label: string; desc: string; badgeLabel: string }[],
} as const;

export const DEFAULT_SETTINGS: RoomSettings = {
    max_players: 8,
    draw_time: 120,
    rounds: 3,
    word_count: 3,
    game_mode: 'classic',
    hints_enabled: false,
};

export const BACKUP_WORDS = [
    'APPLE',
    'HOUSE',
    'TREE',
    'CAR',
    'STAR',
    'DOG',
    'CAT',
    'SUN',
    'MOON',
    'FISH',
] as const;
