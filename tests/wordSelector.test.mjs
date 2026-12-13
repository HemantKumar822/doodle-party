import assert from 'node:assert/strict';
import test from 'node:test';
import { getWordChoices } from '../app/_lib/wordSelector.ts';

const expectedDifficultyCounts = {
    2: { easy: 1, medium: 1 },
    3: { easy: 1, medium: 1, hard: 1 },
    4: { easy: 2, medium: 1, hard: 1 },
    5: { easy: 2, medium: 2, hard: 1 },
};

for (const wordCount of [2, 3, 4, 5]) {
    test(`word selector returns ${wordCount} choices with the expected difficulty mix`, () => {
        const choices = getWordChoices(new Set(), wordCount);

        assert.equal(choices.length, wordCount);
        for (const [difficulty, count] of Object.entries(expectedDifficultyCounts[wordCount])) {
            assert.equal(
                choices.filter(choice => choice.difficulty === difficulty).length,
                count
            );
        }
        assert.equal(new Set(choices.map(choice => choice.word)).size, wordCount);
    });
}

test('word selector excludes used words without regard to their input casing', () => {
    const choices = getWordChoices(new Set(['cAt', 'APPLE']), 5);

    assert.equal(choices.some(choice => ['CAT', 'APPLE'].includes(choice.word)), false);
});
