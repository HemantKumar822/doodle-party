/**
 * Word Selector Utility
 * 
 * Smart word selection algorithm for Doodle Party
 * Provides one word from each difficulty level per turn
 */

import { WORDS_EASY, WORDS_MEDIUM, WORDS_HARD, type WordDifficulty } from '@/app/_data/words';

export interface WordChoice {
    word: string;
    difficulty: WordDifficulty;
    bonusPoints: number;
}

/**
 * Difficulty configuration
 */
export const DIFFICULTY_CONFIG: Record<WordDifficulty, {
    emoji: string;
    label: string;
    drawerBonus: number;
    guesserMultiplier: number;
    color: string;
}> = {
    easy: {
        emoji: '🟢',
        label: 'Easy',
        drawerBonus: 25,
        guesserMultiplier: 1.0,
        color: '#22c55e' // green-500
    },
    medium: {
        emoji: '🟡',
        label: 'Medium',
        drawerBonus: 50,
        guesserMultiplier: 1.2,
        color: '#eab308' // yellow-500
    },
    hard: {
        emoji: '🔴',
        label: 'Hard',
        drawerBonus: 100,
        guesserMultiplier: 1.4,
        color: '#ef4444' // red-500
    }
};

/**
 * Get a random word from a specific difficulty pool
 */
function getRandomWord(pool: string[], usedWords: Set<string>): string {
    // Filter out already used words
    const availableWords = pool.filter(w => !usedWords.has(w.toUpperCase()));

    // If pool exhausted, reset (rare case)
    if (availableWords.length === 0) {
        const randomIndex = Math.floor(Math.random() * pool.length);
        return pool[randomIndex].toUpperCase();
    }

    const randomIndex = Math.floor(Math.random() * availableWords.length);
    return availableWords[randomIndex].toUpperCase();
}

/**
 * Get word choices for a turn
 * Returns one word from each difficulty, shuffled
 * 
 * @param usedWords - Set of words already used in this room (to prevent repeats)
 * @param wordCount - Number of word choices (from settings, default 3)
 * @returns Array of WordChoice objects
 */
export function getWordChoices(
    usedWords: Set<string> = new Set(),
    wordCount: number = 3
): WordChoice[] {
    const targetCount = Math.max(1, Math.floor(wordCount));
    const normalizedUsed = new Set(Array.from(usedWords, w => w.toUpperCase()));
    const choices: WordChoice[] = [];

    const pickForDifficulty = (difficulty: WordDifficulty) => {
        const pool =
            difficulty === 'easy'
                ? WORDS_EASY
                : difficulty === 'medium'
                    ? WORDS_MEDIUM
                    : WORDS_HARD;
        const word = getRandomWord(pool, normalizedUsed);
        normalizedUsed.add(word.toUpperCase());
        choices.push({
            word,
            difficulty,
            bonusPoints: DIFFICULTY_CONFIG[difficulty].drawerBonus,
        });
    };

    if (targetCount >= 3) {
        // Always include one of each difficulty first, then fill extra slots (e.g. 4 or 5)
        const cycleOrder: WordDifficulty[] = ['easy', 'medium', 'hard'];
        for (let i = 0; i < targetCount; i++) {
            pickForDifficulty(cycleOrder[i % cycleOrder.length]);
        }
    } else if (targetCount === 2) {
        pickForDifficulty('easy');
        pickForDifficulty('medium');
    } else {
        const difficulties: WordDifficulty[] = ['easy', 'medium', 'hard'];
        const randomDifficulty = difficulties[Math.floor(Math.random() * 3)];
        pickForDifficulty(randomDifficulty);
    }

    // Shuffle the choices so difficulty position varies
    return shuffleArray(choices);
}

/**
 * Shuffle array using Fisher-Yates algorithm
 */
function shuffleArray<T>(array: T[]): T[] {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

/**
 * Calculate drawer bonus points based on difficulty
 */
export function getDrawerBonus(difficulty: WordDifficulty): number {
    return DIFFICULTY_CONFIG[difficulty].drawerBonus;
}

/**
 * Calculate guesser points with difficulty multiplier
 */
export function getGuesserPoints(basePoints: number, difficulty: WordDifficulty): number {
    return Math.round(basePoints * DIFFICULTY_CONFIG[difficulty].guesserMultiplier);
}

/**
 * Get difficulty emoji
 */
export function getDifficultyEmoji(difficulty: WordDifficulty): string {
    return DIFFICULTY_CONFIG[difficulty].emoji;
}

/**
 * Get difficulty color
 */
export function getDifficultyColor(difficulty: WordDifficulty): string {
    return DIFFICULTY_CONFIG[difficulty].color;
}
