'use client';

import { useEffect, useState, useRef } from 'react';
import { useGameState } from '@/app/_hooks/useGameState';
import JoinScreen from './JoinScreen';
import LobbyView from './LobbyView';
import { useParams } from 'next/navigation';
import GameView from './GameView';
import ErrorBoundary from '@/app/_components/ErrorBoundary';
import logger from '@/app/_lib/logger';
import { GAME_TIMERS } from '@/app/_config/gameConfig';
import { Home, LoaderCircle, Palette, RefreshCw } from 'lucide-react';
import Link from 'next/link';

export default function RoomPage() {
    const params = useParams();
    const roomId = params.roomId as string;
    const [playerId, setPlayerId] = useState<string | null>(null);
    const [nowTs, setNowTs] = useState<number | null>(null);
    const [justJoined, setJustJoined] = useState(false); // Track if we just joined to avoid false "not in room"
    const justJoinedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Try to recover player ID on mount
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const stored = localStorage.getItem(`player_id_${roomId}`);
            if (stored) {
                logger.debug(`Recovered player ID from localStorage`, { context: 'player', data: { playerId: stored } });
                const t = setTimeout(() => setPlayerId(stored), 0);
                return () => clearTimeout(t);
            }
        }
    }, [roomId]);

    // Pure clock state for join grace-period checks without impure Date.now() in render
    useEffect(() => {
        const updateNow = () => setNowTs(Date.now());
        const immediateId = setTimeout(updateNow, 0);
        const intervalId = setInterval(updateNow, 1000);
        return () => {
            clearTimeout(immediateId);
            clearInterval(intervalId);
        };
    }, []);

    useEffect(() => {
        return () => {
            if (justJoinedTimerRef.current) {
                clearTimeout(justJoinedTimerRef.current);
            }
        };
    }, []);

    const { room, players, error, refresh } = useGameState(roomId, playerId);

    const currentPlayer = playerId ? players.find(p => p.id === playerId) : undefined;
    const isKicked = Boolean(playerId && players.length > 0 && !currentPlayer && !justJoined);

    useEffect(() => {
        if (isKicked && typeof window !== 'undefined') {
            logger.warn(`Player ${playerId} not found in players list, may be kicked`, { context: 'player' });
            localStorage.removeItem(`player_id_${roomId}`);
        }
    }, [isKicked, playerId, roomId]);

    // Handle the onJoin callback - set a flag to avoid race condition
    const handleJoin = (newPlayerId: string) => {
        logger.success(`Player joined, setting ID: ${newPlayerId}`, { context: 'player' });
        setJustJoined(true);
        setPlayerId(newPlayerId);

        // Force immediate refresh to fetch the new player
        refresh();

        if (justJoinedTimerRef.current) {
            clearTimeout(justJoinedTimerRef.current);
        }
        // Reset the flag after a short delay to allow realtime sync
        justJoinedTimerRef.current = setTimeout(() => {
            setJustJoined(false);
        }, GAME_TIMERS.JUST_JOINED_GRACE_MS);
    };

    if (error) {
        return (
            <div className="flex min-h-dvh items-center justify-center bg-paper p-4 text-center">
                <div className="w-full max-w-md rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white p-8 shadow-[6px_6px_0px_#2C2C2C]">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#2C2C2C] bg-red-100 text-red-700">
                        <RefreshCw aria-hidden="true" className="h-7 w-7" />
                    </div>
                    <h2 className="mb-2 font-display text-2xl font-bold text-red-700">Connection Error</h2>
                    <p className="mb-6 text-[#666666]">{error}</p>
                    <button
                        onClick={() => window.location.reload()}
                        className="rounded-xl border-2 border-[#2C2C2C] bg-yellow-300 px-6 py-2 font-bold text-[#2C2C2C] shadow-[3px_3px_0px_#2C2C2C] transition active:translate-y-0.5 active:shadow-none"
                    >
                        Retry
                    </button>
                </div>
            </div>
        );
    }

    if (!room) {
        return (
            <div className="flex min-h-dvh items-center justify-center bg-paper p-4">
                <div className="w-full max-w-sm rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white p-8 text-center shadow-[6px_6px_0px_#2C2C2C]">
                    <Palette aria-hidden="true" className="mx-auto mb-4 h-10 w-10 animate-bounce text-[#2C2C2C]" />
                    <div className="font-display text-xl font-bold text-[#2C2C2C]">Loading party...</div>
                </div>
            </div>
        );
    }

    // If no player ID, show join screen
    if (!playerId) {
        return <JoinScreen roomId={roomId} onJoin={handleJoin} />;
    }

    // Don't show "not in room" if we just joined - give realtime time to sync
    if (isKicked) {
        return (
            <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 animate-fade-in p-4">
                <div className="bg-white sketchy-border p-8 max-w-md w-full text-center shadow-2xl transform scale-100">
                    <div className="text-6xl mb-4">👢</div>
                    <h2 className="text-3xl font-bold mb-2 font-display">You&apos;ve been kicked!</h2>
                    <p className="text-gray-600 mb-8 text-xl">The host has removed you from the party.</p>

                    <button
                        onClick={() => {
                            setPlayerId(null);
                            window.location.href = '/';
                        }}
                        className="doodle-button w-full text-xl py-3 bg-red-500 text-black hover:bg-red-600 border-2 border-black font-bold uppercase tracking-wider shadow-[4px_4px_0px_rgba(0,0,0,1)] active:translate-y-1 active:shadow-none transition-all"
                    >
                        Go Home 🏠
                    </button>
                </div>
            </div>
        );
    }

    // Show loading if we just joined but player not in list yet
    if (playerId && !currentPlayer && justJoined) {
        return (
            <div className="flex min-h-dvh items-center justify-center bg-paper p-4">
                <div className="w-full max-w-sm rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white p-8 text-center shadow-[6px_6px_0px_#2C2C2C]">
                    <LoaderCircle aria-hidden="true" className="mx-auto mb-4 h-10 w-10 animate-spin text-[#2C2C2C]" />
                    <div className="font-display text-2xl font-bold text-[#2C2C2C]">Joining Party...</div>
                </div>
            </div>
        );
    }

    // Show reconnecting state if player exists but is marked offline
    // Only show this if player joined more than 10 seconds ago (not a fresh join)
    const playerJoinedAt = currentPlayer ? new Date(currentPlayer.joined_at).getTime() : 0;
    const isRecentJoin = nowTs === null || nowTs - playerJoinedAt < GAME_TIMERS.RECENT_JOIN_GRACE_MS; // 10 second grace period

    if (currentPlayer && !currentPlayer.is_connected && !isRecentJoin && !justJoined) {
        return (
            <div className="flex min-h-dvh items-center justify-center bg-paper p-4">
                <div className="w-full max-w-sm rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white p-8 text-center shadow-[6px_6px_0px_#2C2C2C]">
                    <LoaderCircle aria-hidden="true" className="mx-auto mb-4 h-10 w-10 animate-spin text-[#2C2C2C]" />
                    <div className="font-display text-2xl font-bold text-[#2C2C2C]">Reconnecting...</div>
                    <p className="mt-2 text-[#666666]">Please wait while we restore your session</p>
                    <Link
                        href="/"
                        className="mt-6 inline-flex items-center gap-2 rounded-xl border-2 border-[#2C2C2C] bg-yellow-300 px-5 py-3 font-bold text-[#2C2C2C] shadow-[3px_3px_0px_#2C2C2C] transition active:translate-y-0.5 active:shadow-none"
                    >
                        <Home aria-hidden="true" className="h-5 w-5" />
                        Back to Home
                    </Link>
                </div>
            </div>
        );
    }

    if (room.status === 'waiting') {
        return (
            <ErrorBoundary>
                <LobbyView room={room} players={players} currentPlayerId={playerId} />
            </ErrorBoundary>
        );
    }

    return (
        <ErrorBoundary>
            <GameView room={room} players={players} currentPlayerId={playerId} />
        </ErrorBoundary>
    );
}
