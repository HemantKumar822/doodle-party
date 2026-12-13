/**
 * Game Utilities for Doodle Party
 * Contains validation, scoring, and matching logic
 */

import { GAME_LIMITS, SCORING_CONFIG } from '@/app/_config/gameConfig';

// ============================================
// INPUT VALIDATION & PARSING
// ============================================

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Normalizes a parsed room identifier: UUIDs stay lowercase for room ID lookups,
 * while short room codes are uppercased.
 */
function normalizeRoomToken(token: string): string {
    return UUID_PATTERN.test(token) ? token.toLowerCase() : token.toUpperCase();
}

/**
 * Returns true if the value is a canonical UUID room ID rather than a short room code.
 */
export function isRoomUuid(value: string): boolean {
    return UUID_PATTERN.test(value.trim());
}

/**
 * Extracts a room code or room UUID from raw user input or a pasted invite URL.
 * Supports plain codes ("abc123"), raw UUIDs, full URLs ("https://.../room/ABC123"),
 * domain/path strings ("doodle-party.vercel.app/room/uuid"), and query params (?code= / ?room=).
 */
export function parseRoomCodeInput(raw: string): string {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return '';

    const roomPathMatch = trimmed.match(/(?:^|\/)room\/([a-zA-Z0-9_-]+)/i);
    if (roomPathMatch) {
        return normalizeRoomToken(roomPathMatch[1]);
    }

    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) || /(?:^|\/)room\/?$/i.test(trimmed)) {
        try {
            const url = new URL(trimmed);
            const paramToken = url.searchParams.get('code') || url.searchParams.get('room');
            if (paramToken) {
                const cleanParam = paramToken.trim();
                if (cleanParam) {
                    return normalizeRoomToken(cleanParam);
                }
            }
        } catch {
            // Malformed URL without a /room/<id> segment yields empty string
        }
        return '';
    }

    const compact = trimmed.replace(/\s+/g, '');
    if (!compact) return '';

    return normalizeRoomToken(compact);
}

/**
 * Validates display name according to game rules
 * @param name - The display name to validate
 * @returns Object with isValid flag and error message if invalid
 */
export function validateDisplayName(name: string): { isValid: boolean; error?: string } {
    const trimmed = name.trim();

    if (trimmed.length < GAME_LIMITS.MIN_NAME_LENGTH) {
        return { isValid: false, error: `Name must be at least ${GAME_LIMITS.MIN_NAME_LENGTH} characters` };
    }

    if (trimmed.length > GAME_LIMITS.MAX_NAME_LENGTH) {
        return { isValid: false, error: `Name must be ${GAME_LIMITS.MAX_NAME_LENGTH} characters or less` };
    }

    // Allow alphanumeric, spaces, and common punctuation
    const validPattern = /^[a-zA-Z0-9\s\-_.]+$/;
    if (!validPattern.test(trimmed)) {
        return { isValid: false, error: 'Name can only contain letters, numbers, spaces, and -_.' };
    }

    return { isValid: true };
}

// ============================================
// FUZZY MATCHING (Levenshtein Distance)
// ============================================

/**
 * Calculates Levenshtein distance between two strings
 * @param a - First string
 * @param b - Second string
 * @returns The edit distance between the strings
 */
export function levenshteinDistance(a: string, b: string): number {
    const aLower = a.toLowerCase().trim();
    const bLower = b.toLowerCase().trim();

    if (aLower === bLower) return 0;
    if (aLower.length === 0) return bLower.length;
    if (bLower.length === 0) return aLower.length;

    // Create distance matrix
    const matrix: number[][] = [];

    for (let i = 0; i <= bLower.length; i++) {
        matrix[i] = [i];
    }

    for (let j = 0; j <= aLower.length; j++) {
        matrix[0][j] = j;
    }

    for (let i = 1; i <= bLower.length; i++) {
        for (let j = 1; j <= aLower.length; j++) {
            if (bLower.charAt(i - 1) === aLower.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(
                    matrix[i - 1][j - 1] + 1, // substitution
                    matrix[i][j - 1] + 1,     // insertion
                    matrix[i - 1][j] + 1      // deletion
                );
            }
        }
    }

    return matrix[bLower.length][aLower.length];
}

/**
 * Checks if a guess matches the target word using strict normalized comparison
 * @param guess - The player's guess
 * @param target - The correct word
 * @returns true if the guess matches the normalized target
 */
export function isFuzzyMatch(guess: string, target: string): boolean {
    const guessNorm = guess.toLowerCase().trim().replace(/\s+/g, '');
    const targetNorm = target.toLowerCase().trim().replace(/\s+/g, '');

    return guessNorm === targetNorm;
}

// ============================================
// SCORING SYSTEM
// ============================================

/**
 * Calculates points for a correct guess based on time elapsed
 * @param secondsElapsed - Time since word was selected
 * @param guessRank - 1st, 2nd, 3rd... correct guesser
 * @returns Points to award
 */
export function calculateGuessPoints(secondsElapsed: number, guessRank: number): number {
    // Base decay
    let points = SCORING_CONFIG.BASE_POINTS - (secondsElapsed * SCORING_CONFIG.DECAY_PER_SECOND);
    points = Math.max(points, SCORING_CONFIG.MIN_POINTS);

    // Apply rank multiplier
    let multiplier: number = SCORING_CONFIG.RANK_MULTIPLIERS.DEFAULT;
    if (guessRank === 1) {
        multiplier = SCORING_CONFIG.RANK_MULTIPLIERS.FIRST;
    } else if (guessRank === 2) {
        multiplier = SCORING_CONFIG.RANK_MULTIPLIERS.SECOND;
    }

    return Math.round(points * multiplier);
}

/**
 * Calculates drawer points based on correct guesses
 * Drawer gets 25% of total points awarded
 */
export function calculateDrawerPoints(
    correctGuesses: { secondsElapsed: number }[]
): number {
    if (correctGuesses.length === 0) return 0;

    let totalAwarded = 0;
    correctGuesses.forEach((g, index) => {
        totalAwarded += calculateGuessPoints(g.secondsElapsed, index + 1);
    });

    return Math.round(totalAwarded * SCORING_CONFIG.DRAWER_SHARE);
}
