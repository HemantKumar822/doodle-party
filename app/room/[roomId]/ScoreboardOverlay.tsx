import { Player } from "@/app/_types/game";
import Button from "@/app/_components/ui/Button";
import { useState, useEffect, useRef, useCallback } from "react";

interface ScoreboardOverlayProps {
    players: Player[];
    word: string;
    nextDrawerName: string;
    timeLeft: number;
    isHost: boolean;
    isGameOver: boolean;
    onContinue?: () => void;
    onNextTurn?: () => void;
}

// Animated score counter component
function AnimatedScore({ value, duration = 1000 }: { value: number; duration?: number }) {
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

            // Ease-out animation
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
    timeLeft,
    isHost,
    isGameOver,
    onContinue,
    onNextTurn
}: ScoreboardOverlayProps) {
    const initialDuration = timeLeft > 0 ? timeLeft : 15;
    const [countdown, setCountdown] = useState<number>(initialDuration);
    const [hasAdvanced, setHasAdvanced] = useState(false);

    const advanceCallback = onContinue ?? onNextTurn;
    const advanceCallbackRef = useRef(advanceCallback);
    const hasTriggeredRef = useRef(false);

    useEffect(() => {
        advanceCallbackRef.current = advanceCallback;
    }, [advanceCallback]);

    const triggerAdvance = useCallback(() => {
        if (!isHost || isGameOver || hasTriggeredRef.current) return;
        hasTriggeredRef.current = true;
        setHasAdvanced(true);
        advanceCallbackRef.current?.();
    }, [isHost, isGameOver]);

    // Real 15-second auto-advance countdown timer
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
        }, 250);

        return () => clearInterval(interval);
    }, [initialDuration, isHost, isGameOver]);

    // Sort by score
    const sorted = [...players].sort((a, b) => b.score - a.score);

    return (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[100] backdrop-blur-sm animate-fade-in">
            <div className="sketchy-border bg-white p-6 md:p-8 mx-4 max-w-lg w-full text-center relative max-h-[85vh] overflow-y-auto rounded-xl shadow-2xl">
                <h2 className="text-xl text-gray-500 mb-2">The word was...</h2>
                <h1 className="text-4xl font-bold mb-8 animate-wobble text-blue-600 uppercase">{word}</h1>

                <div className="space-y-2 mb-8">
                    {sorted.map((p, i) => (
                        <div key={p.id} className="flex items-center justify-between border-b border-gray-200 py-2">
                            <div className="flex items-center gap-2">
                                <span className="font-bold text-gray-400">
                                    {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}
                                </span>
                                <span>{p.display_name}</span>
                            </div>
                            <div className="font-bold text-lg">
                                <AnimatedScore value={p.score} duration={800 + i * 200} /> pts
                            </div>
                        </div>
                    ))}
                </div>

                {isGameOver ? (
                    <div className="text-2xl font-bold text-green-600 animate-pulse">
                        🎉 Game Over! 🎉
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="text-lg text-gray-600">
                            Next drawer: <span className="font-bold">{nextDrawerName}</span>
                        </div>

                        {isHost ? (
                            <Button
                                onClick={triggerAdvance}
                                disabled={hasAdvanced}
                                size="lg"
                                animate={!hasAdvanced}
                            >
                                {hasAdvanced ? 'Starting next turn...' : `Continue → (${countdown}s)`}
                            </Button>
                        ) : (
                            <div className="text-gray-500 animate-pulse">
                                Next turn in {countdown}s...
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
