'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Target } from 'lucide-react';
import { WordChoice, DIFFICULTY_CONFIG } from '@/app/_lib/wordSelector';
import { WordDifficulty } from '@/app/_data/words';

interface WordSelectorProps {
    words: WordChoice[];
    timeLeft: number;
    totalTime?: number;
    onSelectWord: (word: string, difficulty: WordDifficulty) => void;
}

function getWordStructureCue(word: string, difficultyLabel: string): string {
    const trimmed = word.trim();
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
        return `${difficultyLabel} • ${parts.length} words`;
    }
    const letterCount = trimmed.replace(/\s+/g, '').length;
    return `${difficultyLabel} • ${letterCount} ${letterCount === 1 ? 'letter' : 'letters'}`;
}

/**
 * WordSelector - Ink-Frame modal for drawer to pick a word at the start of their turn.
 * Supports 1/2/3 keyboard shortcuts, smooth countdown bar, and word-structure cues.
 */
function WordSelector({ words, timeLeft, totalTime, onSelectWord }: WordSelectorProps) {
    const [initialMaxTime] = useState(() => Math.max(totalTime ?? timeLeft, 1));
    const maxTime = Math.max(totalTime ?? initialMaxTime, timeLeft, 1);
    const progressPercent = Math.max(0, Math.min(100, (timeLeft / maxTime) * 100));

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
                return;
            }

            const idx = Number(event.key) - 1;
            if (idx >= 0 && idx < words.length && words[idx]) {
                event.preventDefault();
                onSelectWord(words[idx].word, words[idx].difficulty);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [words, onSelectWord]);

    const isLow = timeLeft <= 3;

    return (
        <div
            className="fixed inset-0 bg-black/75 flex items-center justify-center z-[100] backdrop-blur-xs p-4 animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-label="Pick a word to draw"
        >
            <div className="sketch-card sketch-shadow-lg bg-paper p-5 sm:p-7 w-full max-w-lg text-center">
                {/* Header */}
                <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2 text-left">
                        <span className="w-9 h-9 rounded-xl bg-yellow-300 border-2 border-[#2C2C2C] flex items-center justify-center shrink-0">
                            <Target className="w-5 h-5 text-[#2C2C2C] stroke-[2.5]" />
                        </span>
                        <div>
                            <h2 className="font-heading font-bold text-xl sm:text-2xl text-[#2C2C2C] leading-tight">
                                Pick Your Word
                            </h2>
                            <p className="text-xs sm:text-sm text-[#666666]">
                                Click a card or press <span className="font-mono font-bold text-[#2C2C2C]">1</span>–<span className="font-mono font-bold text-[#2C2C2C]">{Math.min(3, words.length)}</span>
                            </p>
                        </div>
                    </div>

                    {/* Countdown Pill */}
                    <div
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border-2 border-[#2C2C2C] font-mono font-bold text-base tabular-nums ${
                            isLow ? 'bg-red-100 text-red-700 animate-pulse' : 'bg-paper-warm text-[#2C2C2C]'
                        }`}
                        aria-live="polite"
                    >
                        <Clock className="w-4 h-4 stroke-[2.5]" />
                        <span>{timeLeft}s</span>
                    </div>
                </div>

                {/* Smooth Countdown Progress Bar */}
                <div className="h-2 w-full rounded-full bg-paper-muted border border-[#2C2C2C] overflow-hidden mb-5">
                    <div
                        className="h-full transition-[width,background-color] duration-700 ease-linear"
                        style={{
                            width: `${progressPercent}%`,
                            backgroundColor: isLow ? '#EF4444' : '#FACC15',
                        }}
                    />
                </div>

                {/* Word Choices */}
                <div className="flex flex-col gap-3">
                    {words.map((choice, index) => {
                        const config = DIFFICULTY_CONFIG[choice.difficulty];
                        const cue = getWordStructureCue(choice.word, config.label);

                        return (
                            <button
                                key={choice.word}
                                type="button"
                                onClick={() => onSelectWord(choice.word, choice.difficulty)}
                                className="w-full p-3.5 sm:p-4 rounded-xl bg-paper hover:bg-paper-warm ink-press flex items-center justify-between gap-3 text-left cursor-pointer"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="w-7 h-7 rounded-lg bg-paper-warm border-2 border-[#2C2C2C] font-mono font-bold text-xs text-[#2C2C2C] flex items-center justify-center shrink-0">
                                        {index + 1}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="font-heading font-bold text-lg sm:text-xl text-[#2C2C2C] truncate capitalize">
                                            {choice.word}
                                        </div>
                                        <div className="text-xs font-medium text-[#666666]">
                                            {cue}
                                        </div>
                                    </div>
                                </div>

                                <span
                                    className="px-2.5 py-1 rounded-full border-2 border-[#2C2C2C] text-xs font-heading font-bold shrink-0"
                                    style={{
                                        backgroundColor: config.color,
                                        color: choice.difficulty === 'medium' ? '#2C2C2C' : '#FFFFFF',
                                    }}
                                >
                                    {config.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

export default React.memo(WordSelector);
