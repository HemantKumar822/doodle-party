'use client';

import React, { useMemo } from 'react';
import { Clock, Eye, Palette, RefreshCw, Zap } from 'lucide-react';
import { GameMode } from '@/app/_types/game';
import { GAME_TIMERS } from '@/app/_config/gameConfig';
import { GAME_MODE_CONFIG, isRelayMode } from '@/app/_lib/gameModes';

interface GameHeaderProps {
    currentRound: number;
    maxRounds: number;
    currentWord: string | null;
    timeLeft: number;
    totalDrawTime?: number;
    isDrawer: boolean;
    isSpectator?: boolean;
    hasGuessedCorrectly: boolean;
    showScoreboard: boolean;
    revealedLetters: Set<number>;
    gameMode?: GameMode;
    relaySegment?: number;
    children?: React.ReactNode;
    drawerName?: string;
    isChoosingWord?: boolean;
}

function ModeIcon({ mode }: { mode: GameMode }) {
    if (mode === 'speed') return <Zap className="w-3.5 h-3.5 stroke-[2.5]" />;
    if (mode === 'relay') return <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />;
    return <Palette className="w-3.5 h-3.5 stroke-[2.5]" />;
}

/**
 * GameHeader - Adaptive Ink-Frame studio header with segmented letter tiles,
 * color-shifting timer bar, mode badge, relay pips, and spectator pill.
 */
function GameHeader({
    currentRound,
    maxRounds,
    currentWord,
    timeLeft,
    totalDrawTime,
    isDrawer,
    isSpectator = false,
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
    const effectiveTotalTime = totalDrawTime && totalDrawTime > 0
        ? totalDrawTime
        : modeConfig.effectiveDrawTime;
    const isCriticalTime = timeLeft > 0 && timeLeft <= GAME_TIMERS.TIMER_FAST_TICK_THRESHOLD_SECONDS;
    const isWarningTime = timeLeft > GAME_TIMERS.TIMER_FAST_TICK_THRESHOLD_SECONDS && timeLeft <= GAME_TIMERS.TIMER_WARN_THRESHOLD_SECONDS;
    const timePercent = currentWord
        ? Math.max(0, Math.min(100, (timeLeft / effectiveTotalTime) * 100))
        : 100;

    const timerBarColor = isCriticalTime || timePercent <= 20
        ? '#EF4444'
        : isWarningTime || timePercent <= 50
            ? '#F97316'
            : '#4ADE80';

    const showFullWord = isDrawer || hasGuessedCorrectly || showScoreboard;

    const letterCountLabel = useMemo(() => {
        if (!currentWord) return null;
        const lengths = currentWord
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map(part => part.length);
        return lengths.length > 0 ? `(${lengths.join(', ')})` : null;
    }, [currentWord]);

    const wordWords = useMemo(() => {
        if (!currentWord) return [];
        const groups: { chars: { char: string; index: number }[] }[] = [];
        let currentGroup: { char: string; index: number }[] = [];

        currentWord.split('').forEach((char, index) => {
            if (char === ' ') {
                if (currentGroup.length > 0) {
                    groups.push({ chars: currentGroup });
                    currentGroup = [];
                }
            } else {
                currentGroup.push({ char, index });
            }
        });

        if (currentGroup.length > 0) {
            groups.push({ chars: currentGroup });
        }

        return groups;
    }, [currentWord]);

    const renderWordArea = (compact: boolean) => {
        if (!currentWord) {
            const label = isChoosingWord || isDrawer
                ? 'Pick a word to draw...'
                : drawerName
                    ? `${drawerName} is choosing...`
                    : 'Choosing a word...';

            return (
                <div className="flex items-center justify-center min-h-[34px] sm:min-h-[40px]">
                    <span className="font-heading font-semibold text-sm sm:text-base text-[#666666] italic">
                        {label}
                    </span>
                </div>
            );
        }

        return (
            <div className="flex flex-col items-center gap-1 min-w-0">
                <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 max-w-full">
                    {wordWords.map((group, groupIdx) => (
                        <div key={groupIdx} className="flex items-center gap-1">
                            {group.chars.map(({ char, index }) => {
                                const isRevealed = showFullWord || revealedLetters.has(index);
                                const isHinted = !showFullWord && revealedLetters.has(index);

                                return (
                                    <span
                                        key={index}
                                        className={`inline-flex items-center justify-center rounded-md border-2 border-[#2C2C2C] font-mono font-bold uppercase select-none transition-colors ${
                                            compact
                                                ? 'w-6 h-8 text-sm'
                                                : 'w-6 h-8 sm:w-8 sm:h-10 text-sm sm:text-lg'
                                        } ${
                                            hasGuessedCorrectly && !isDrawer
                                                ? 'bg-[#F0FFE5] text-green-800'
                                                : isHinted
                                                    ? 'bg-yellow-200 text-[#2C2C2C]'
                                                    : isRevealed
                                                        ? 'bg-paper text-[#2C2C2C]'
                                                        : 'bg-paper-warm text-transparent'
                                        }`}
                                    >
                                        {isRevealed ? char : '_'}
                                    </span>
                                );
                            })}
                        </div>
                    ))}

                    {letterCountLabel && (
                        <span className="px-2 py-0.5 rounded-full bg-paper-warm border-[1.5px] border-[#2C2C2C] font-mono text-xs font-bold text-[#2C2C2C] tabular-nums shrink-0">
                            {letterCountLabel}
                        </span>
                    )}
                </div>

                {isRelayMode(gameMode) && (
                    <div className="flex items-center gap-2 text-[11px] sm:text-xs font-heading font-bold text-purple-700">
                        <span className="inline-flex items-center gap-1">
                            <Palette className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>
                                {drawerName || 'Drawer'} has the brush! ({relaySegment + 1}/{GAME_MODE_CONFIG.relay.relayPasses})
                            </span>
                        </span>
                        <span className="inline-flex items-center gap-1" aria-hidden="true">
                            {Array.from({ length: GAME_MODE_CONFIG.relay.relayPasses }).map((_, idx) => (
                                <span
                                    key={idx}
                                    className={`w-2 h-2 rounded-full border border-[#2C2C2C] ${
                                        idx <= relaySegment ? 'bg-purple-600' : 'bg-paper'
                                    }`}
                                />
                            ))}
                        </span>
                    </div>
                )}
            </div>
        );
    };

    const modeBadgeClass =
        gameMode === 'speed'
            ? 'bg-amber-200 text-[#2C2C2C]'
            : gameMode === 'relay'
                ? 'bg-purple-200 text-[#2C2C2C]'
                : 'bg-paper-warm text-[#2C2C2C]';

    return (
        <header className="shrink-0 bg-paper border-b-2 border-[#2C2C2C] z-10 lg:mb-3 lg:sketch-card lg:border-0 relative overflow-hidden">
            {/* Row 1 (All screens): Round + Mode + Spectator | (Desktop Word) | Timer + Controls */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-2.5">
                {/* Left: Round + Mode Badge + Spectator Pill */}
                <div className="flex items-center gap-1.5 sm:gap-2 lg:w-64 lg:shrink-0 flex-wrap">
                    <div className="px-2.5 py-1 rounded-full bg-paper-warm border-2 border-[#2C2C2C] text-xs sm:text-sm font-heading font-bold tabular-nums whitespace-nowrap text-[#2C2C2C]">
                        Round {currentRound}/{maxRounds}
                    </div>

                    <div
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border-2 border-[#2C2C2C] text-xs font-heading font-bold whitespace-nowrap ${modeBadgeClass}`}
                        title={modeConfig.description}
                    >
                        <ModeIcon mode={gameMode} />
                        <span className="hidden xs:inline">{modeConfig.name}</span>
                    </div>

                    {isSpectator && (
                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border-2 border-[#2C2C2C] bg-purple-100 text-purple-800 text-xs font-heading font-bold whitespace-nowrap">
                            <Eye className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>Spectator</span>
                        </div>
                    )}
                </div>

                {/* Center (md+ only): Segmented Letter Tiles + Relay Progress */}
                <div className="hidden md:flex flex-col items-center flex-1 min-w-0 px-2">
                    {renderWordArea(false)}
                </div>

                {/* Right: Timer Pill + Controls */}
                <div className="flex items-center justify-end gap-2 md:gap-2.5 lg:w-64 lg:shrink-0">
                    <div
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 border-[#2C2C2C] font-mono font-bold text-sm sm:text-base tabular-nums transition-colors ${
                            isCriticalTime
                                ? 'bg-red-100 text-red-700 animate-wobble'
                                : isWarningTime
                                    ? 'bg-orange-100 text-orange-700'
                                    : 'bg-paper-warm text-[#2C2C2C]'
                        }`}
                        aria-label={`${timeLeft} seconds remaining`}
                    >
                        <Clock className="w-4 h-4 stroke-[2.5]" />
                        <span>{timeLeft}s</span>
                    </div>
                    {children}
                </div>
            </div>

            {/* Row 2 (Narrow <768px only): Segmented Letter Tiles + Relay Progress */}
            <div className="md:hidden border-t border-[#E8E0CF] bg-paper-warm px-3 py-1.5 flex flex-col items-center justify-center">
                {renderWordArea(true)}
            </div>

            {/* Color-shifting Timer Progress Bar */}
            <div className="h-1.5 w-full bg-paper-muted overflow-hidden" aria-hidden="true">
                <div
                    className="h-full transition-[width,background-color] duration-500 ease-linear"
                    style={{
                        width: `${timePercent}%`,
                        backgroundColor: timerBarColor,
                    }}
                />
            </div>
        </header>
    );
}

export default React.memo(GameHeader);
