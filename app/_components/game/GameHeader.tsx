'use client';

import React from 'react';
import { GameMode } from '@/app/_types/game';
import { GAME_TIMERS } from '@/app/_config/gameConfig';
import { GAME_MODE_CONFIG, isRelayMode, getRelayProgressText } from '@/app/_lib/gameModes';

interface GameHeaderProps {
    currentRound: number;
    maxRounds: number;
    currentWord: string | null;
    timeLeft: number;
    isDrawer: boolean;
    hasGuessedCorrectly: boolean;
    showScoreboard: boolean;
    revealedLetters: Set<number>;
    gameMode?: GameMode;
    relaySegment?: number;
    children?: React.ReactNode;
    drawerName?: string;
    isChoosingWord?: boolean;
}

/**
 * GameHeader - Adaptive 2-row compact header on narrow screens (<768px),
 * single-row studio header on md+ screens.
 */
function GameHeader({
    currentRound,
    maxRounds,
    currentWord,
    timeLeft,
    isDrawer,
    hasGuessedCorrectly,
    showScoreboard,
    revealedLetters,
    gameMode = 'classic',
    relaySegment = 0,
    children,
    drawerName,
    isChoosingWord = false,
}: GameHeaderProps) {
    const modeConfig = GAME_MODE_CONFIG[gameMode];
    const isTimeLow = timeLeft > 0 && timeLeft < GAME_TIMERS.TIMER_WARN_THRESHOLD_SECONDS;

    const getWordDisplay = () => {
        if (!currentWord) {
            if (isChoosingWord || isDrawer) return 'PICK A WORD...';
            return drawerName ? `${drawerName} is picking a word...` : 'Picking a word...';
        }

        if (isDrawer || hasGuessedCorrectly || showScoreboard) {
            return currentWord;
        }

        return currentWord
            .split('')
            .map((c, i) => {
                if (c === ' ') return '  ';
                if (revealedLetters.has(i)) return `${c} `;
                return '_ ';
            })
            .join('');
    };

    const wordDisplay = getWordDisplay();
    const isWaitingForWord = !currentWord;

    return (
        <header className="shrink-0 bg-white border-b-2 border-[#2C2C2C] z-10 shadow-sm lg:mb-3 lg:sketchy-border lg:border-0 lg:shadow-[4px_4px_0px_#2C2C2C]">
            {/* Row 1 (All screens): Round + Mode Badge | (Desktop Word) | Timer + Controls */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-2.5">
                {/* Left: Round + Mode Badge */}
                <div className="flex items-center gap-2 lg:w-56 lg:shrink-0">
                    <div className="text-sm sm:text-base md:text-lg font-display font-bold tabular-nums whitespace-nowrap">
                        Round {currentRound}/{maxRounds}
                    </div>
                    {gameMode !== 'classic' && (
                        <div
                            className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-display font-bold bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-sm whitespace-nowrap"
                            title={modeConfig.description}
                        >
                            <span>{modeConfig.emoji}</span>
                            <span>{modeConfig.name}</span>
                        </div>
                    )}
                </div>

                {/* Center (md+ only): Word Display + Relay Progress */}
                <div className="hidden md:flex flex-col items-center flex-1 min-w-0 px-2">
                    <div
                        className={`text-lg lg:text-2xl font-bold text-center break-words ${isWaitingForWord
                            ? 'text-[#666666] font-sans text-base lg:text-lg italic'
                            : 'font-mono tracking-wider text-[#2C2C2C]'
                            }`}
                    >
                        {wordDisplay}
                    </div>
                    {isRelayMode(gameMode) && currentWord && (
                        <div className="text-xs font-bold text-purple-600 animate-pulse mt-0.5">
                            {getRelayProgressText(relaySegment, GAME_MODE_CONFIG.relay.relayPasses)}
                        </div>
                    )}
                </div>

                {/* Right: Timer + Controls */}
                <div className="flex items-center justify-end gap-2 md:gap-3 lg:w-80 lg:shrink-0">
                    <div
                        className={`text-lg sm:text-xl md:text-2xl font-display font-bold tabular-nums px-2 py-0.5 rounded-lg border-2 ${isTimeLow
                            ? 'text-red-600 border-red-400 bg-red-50 animate-pulse'
                            : 'text-[#2C2C2C] border-transparent'
                            }`}
                        aria-label={`${timeLeft} seconds remaining`}
                    >
                        {timeLeft}s
                    </div>
                    {children}
                </div>
            </div>

            {/* Row 2 (Narrow <768px only): Word Display + Relay Progress */}
            <div className="md:hidden border-t border-[#E8E0CF] bg-paper-warm px-3 py-1.5 flex flex-col items-center justify-center">
                <div
                    className={`text-center break-words leading-tight ${isWaitingForWord
                        ? 'text-xs font-semibold text-[#666666] italic'
                        : 'text-base font-bold font-mono tracking-wider text-[#2C2C2C]'
                        }`}
                >
                    {wordDisplay}
                </div>
                {isRelayMode(gameMode) && currentWord && (
                    <div className="text-[11px] font-bold text-purple-600 animate-pulse mt-0.5">
                        {getRelayProgressText(relaySegment, GAME_MODE_CONFIG.relay.relayPasses)}
                    </div>
                )}
            </div>
        </header>
    );
}

export default React.memo(GameHeader);
