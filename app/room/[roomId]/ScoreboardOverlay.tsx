'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Download } from 'lucide-react';
import type { GameMode, Player } from '@/app/_types/game';
import { GAME_TIMERS } from '@/app/_config/gameConfig';
import { getScoreboardDuration, resolveNextDrawer } from '@/app/_lib/gameModes';
import { useAudio } from '@/app/_contexts/AudioContext';
import Button from '@/app/_components/ui/Button';
import PlayerAvatar from '@/app/_components/ui/PlayerAvatar';

interface ScoreboardOverlayProps {
    players: Player[];
    word: string;
    nextDrawerName: string;
    currentDrawerIndex?: number;
    timeLeft?: number;
    gameMode?: GameMode;
    isHost: boolean;
    isGameOver: boolean;
    isFinalTurn?: boolean;
    roundDoodleDataUrl?: string | null;
    roundDeltas?: Record<string, number>;
    onContinue?: () => void;
    onNextTurn?: () => void;
}

// Animated score counter component
function AnimatedScore({ value, duration = 900 }: { value: number; duration?: number }) {
    const [displayValue, setDisplayValue] = useState(0);

    useEffect(() => {
        let rafId: number | null = null;
        const startTime = Date.now();
        const startValue = 0;

        const animate = () => {
            if (value === 0) {
                setDisplayValue(0);
                return;
            }

            const now = Date.now();
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);

            const eased = 1 - Math.pow(1 - progress, 3);
            const current = Math.round(startValue + (value - startValue) * eased);

            setDisplayValue(current);

            if (progress < 1) {
                rafId = requestAnimationFrame(animate);
            }
        };

        rafId = requestAnimationFrame(animate);
        return () => {
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
            }
        };
    }, [value, duration]);

    return <>{value === 0 ? 0 : displayValue}</>;
}

export default function ScoreboardOverlay({
    players,
    word,
    nextDrawerName,
    currentDrawerIndex,
    timeLeft,
    gameMode,
    isHost,
    isGameOver,
    isFinalTurn = false,
    roundDoodleDataUrl,
    roundDeltas,
    onContinue,
    onNextTurn,
}: ScoreboardOverlayProps) {
    const defaultDuration = getScoreboardDuration(gameMode ?? 'classic');
    const initialDuration = timeLeft !== undefined && timeLeft > 0
        ? timeLeft
        : defaultDuration;
    const [countdown, setCountdown] = useState<number>(initialDuration);
    const [hasAdvanced, setHasAdvanced] = useState(false);
    const { playSound } = useAudio();
    const roundEndPlayedRef = useRef(false);

    const advanceCallback = onContinue ?? onNextTurn;
    const advanceCallbackRef = useRef(advanceCallback);
    const hasTriggeredRef = useRef(false);

    useEffect(() => {
        advanceCallbackRef.current = advanceCallback;
    }, [advanceCallback]);

    useEffect(() => {
        if (roundEndPlayedRef.current) return;
        roundEndPlayedRef.current = true;
        playSound('roundEnd');
    }, [playSound]);

    const triggerAdvance = useCallback(() => {
        if (!isHost || isGameOver || hasTriggeredRef.current) return;
        hasTriggeredRef.current = true;
        setHasAdvanced(true);
        advanceCallbackRef.current?.();
    }, [isHost, isGameOver]);

    // Auto-advance countdown timer
    useEffect(() => {
        if (isGameOver) return;

        const deadline = Date.now() + initialDuration * 1000;
        const interval = setInterval(() => {
            const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
            setCountdown(remaining);

            if (remaining <= 0) {
                clearInterval(interval);
                if (isHost && !hasTriggeredRef.current) {
                    hasTriggeredRef.current = true;
                    setHasAdvanced(true);
                    advanceCallbackRef.current?.();
                }
            }
        }, GAME_TIMERS.SCOREBOARD_TICK_MS);

        return () => clearInterval(interval);
    }, [initialDuration, isHost, isGameOver]);

    const saveDoodle = useCallback(() => {
        let dataUrl = roundDoodleDataUrl || null;
        if (!dataUrl) {
            const canvas = document.querySelector<HTMLCanvasElement>('#doodle-canvas');
            if (!canvas) return;
            dataUrl = canvas.toDataURL('image/png');
        }

        const filename = word.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'doodle';
        const download = document.createElement('a');
        download.href = dataUrl;
        download.download = `${filename}.png`;
        document.body.appendChild(download);
        download.click();
        download.remove();
    }, [roundDoodleDataUrl, word]);

    const resolvedNextDrawerName = currentDrawerIndex !== undefined
        ? (resolveNextDrawer(players, currentDrawerIndex)?.display_name ?? nextDrawerName)
        : nextDrawerName;

    // Sort by score descending, deterministic tie-break
    const sorted = [...players].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.turn_order ?? 0) - (b.turn_order ?? 0);
    });

    return (
        <div
            className="fixed inset-0 bg-black/75 flex items-center justify-center z-[100] backdrop-blur-xs animate-fade-in p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Turn scoreboard"
        >
            <div className="sketch-card sketch-shadow-lg bg-paper p-5 sm:p-7 max-w-xl w-full relative max-h-[88dvh] overflow-y-auto">
                {/* Word Reveal + Polaroid Doodle Thumbnail */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-5 mb-5 border-b-2 border-[#E8E0CF]">
                    <div className="text-center sm:text-left min-w-0 flex-1">
                        <p className="text-xs font-heading font-bold uppercase tracking-wider text-[#666666] mb-1">
                            The word was
                        </p>
                        <h2 className="text-3xl sm:text-4xl font-display text-[#2563EB] uppercase tracking-wide break-words">
                            {word}
                        </h2>
                        <button
                            type="button"
                            onClick={saveDoodle}
                            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-paper-warm hover:bg-paper-muted text-[#2C2C2C] text-xs font-heading font-bold ink-press cursor-pointer"
                        >
                            <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>Save Doodle</span>
                        </button>
                    </div>

                    {roundDoodleDataUrl && (
                        <div className="shrink-0 bg-paper border-2 border-[#2C2C2C] p-2 pb-3 rounded-xl sketch-shadow-sm -rotate-1">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={roundDoodleDataUrl}
                                alt={`Doodle of ${word}`}
                                className="w-32 h-24 sm:w-36 sm:h-28 object-contain rounded-lg bg-white border border-[#E8E0CF]"
                            />
                        </div>
                    )}
                </div>

                {/* Leaderboard Rows */}
                <div className="space-y-2 mb-6">
                    {sorted.map((p, i) => {
                        const delta = roundDeltas?.[p.id] ?? 0;
                        return (
                            <div
                                key={p.id}
                                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border-2 border-[#2C2C2C] ${
                                    i === 0 ? 'bg-[#FEF9C3]' : 'bg-paper-warm'
                                }`}
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                        className={`w-7 h-7 rounded-lg border border-[#2C2C2C] font-mono text-xs font-bold flex items-center justify-center shrink-0 ${
                                            i === 0
                                                ? 'bg-yellow-300 text-[#2C2C2C]'
                                                : i === 1
                                                    ? 'bg-[#E5E7EB] text-[#2C2C2C]'
                                                    : i === 2
                                                        ? 'bg-[#FED7AA] text-[#2C2C2C]'
                                                        : 'bg-paper text-[#666666]'
                                        }`}
                                    >
                                        #{i + 1}
                                    </span>
                                    <div className="w-8 h-8 rounded-full border-2 border-[#2C2C2C] overflow-hidden bg-paper shrink-0">
                                        <PlayerAvatar
                                            avatar={p.avatar}
                                            fallbackSeed={p.id}
                                            alt={p.display_name}
                                            size={32}
                                        />
                                    </div>
                                    <span className="font-heading font-bold text-sm sm:text-base text-[#2C2C2C] truncate">
                                        {p.display_name}
                                    </span>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                    {delta > 0 && (
                                        <span className="px-2 py-0.5 rounded-full bg-[#F0FFE5] border border-green-600 text-green-800 font-mono text-xs font-bold tabular-nums">
                                            +{delta}
                                        </span>
                                    )}
                                    <span className="font-mono font-bold text-sm sm:text-base text-[#2C2C2C] tabular-nums">
                                        <AnimatedScore value={p.score} duration={700 + i * 150} /> pts
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Footer Action */}
                {isGameOver ? (
                    <div className="text-center font-heading font-bold text-xl text-green-700">
                        Game Over!
                    </div>
                ) : (
                    <div className="flex flex-col items-center gap-3">
                        {!isFinalTurn && (
                            <p className="text-sm font-heading text-[#666666]">
                                Next drawer: <span className="font-bold text-[#2C2C2C]">{resolvedNextDrawerName}</span>
                            </p>
                        )}

                        {isHost ? (
                            <Button
                                onClick={triggerAdvance}
                                disabled={hasAdvanced}
                                size="lg"
                                fullWidth
                            >
                                {hasAdvanced
                                    ? (isFinalTurn ? 'Opening Podium...' : 'Starting next turn...')
                                    : isFinalTurn
                                        ? `Show Podium → (${countdown}s)`
                                        : `Continue → (${countdown}s)`}
                            </Button>
                        ) : (
                            <div className="text-sm font-heading font-semibold text-[#666666]">
                                {isFinalTurn
                                    ? `Opening podium in ${countdown}s...`
                                    : `Next turn in ${countdown}s...`}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
