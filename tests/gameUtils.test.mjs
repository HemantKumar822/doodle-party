import assert from 'node:assert/strict';
import test from 'node:test';
import {
    calculateDrawerPoints,
    calculateGuessPoints,
    isFuzzyMatch,
    levenshteinDistance,
} from '../app/_lib/gameUtils.ts';

test('fuzzy matching ignores case, surrounding whitespace, and spaces', () => {
    assert.equal(isFuzzyMatch(' Fire Truck ', 'firetruck'), true);
});

test('fuzzy matching rejects misspellings instead of applying edit-distance tolerance', () => {
    assert.equal(isFuzzyMatch('catt', 'cat'), false);
});

test('Levenshtein distance is zero for equal strings after case and whitespace normalization', () => {
    assert.equal(levenshteinDistance('  Hello ', 'hello'), 0);
});

test('Levenshtein distance counts insertions, deletions, and substitutions', () => {
    assert.equal(levenshteinDistance('kitten', 'sitting'), 3);
});

test('Levenshtein distance handles an empty string', () => {
    assert.equal(levenshteinDistance('', 'party'), 5);
});

test('first-place guess points decay from the base score', () => {
    assert.equal(calculateGuessPoints(20, 1), 750);
});

test('later guess ranks apply their score multipliers after decay', () => {
    assert.equal(calculateGuessPoints(20, 2), 563);
    assert.equal(calculateGuessPoints(20, 3), 375);
});

test('guess points respect the minimum score before applying the rank multiplier', () => {
    assert.equal(calculateGuessPoints(100, 1), 100);
    assert.equal(calculateGuessPoints(100, 3), 50);
});

test('drawer points are 25 percent of the ranked guess awards', () => {
    assert.equal(
        calculateDrawerPoints([{ secondsElapsed: 0 }, { secondsElapsed: 20 }]),
        391
    );
});

test('drawer receives no points when nobody guesses correctly', () => {
    assert.equal(calculateDrawerPoints([]), 0);
});
