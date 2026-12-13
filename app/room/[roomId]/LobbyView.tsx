'use client';

import { useRouter } from 'next/navigation';
import { Player, Room } from '@/app/_types/game';
import { DEFAULT_SETTINGS, GAME_LIMITS } from '@/app/_config/gameConfig';
import { supabase } from '@/lib/supabase';
import { useState } from 'react';
import SettingsPanel from './SettingsPanel';
import GlobalControls from '@/app/_components/GlobalControls';
import Button from '@/app/_components/ui/Button';
import { useToast } from '@/app/_components/ui/Toast';
import PlayerAvatar from '@/app/_components/ui/PlayerAvatar';
import logger from '@/app/_lib/logger';

interface LobbyViewProps {
    room: Room;
    players: Player[];
    currentPlayerId: string;
}

export default function LobbyView({ room, players: rawPlayers, currentPlayerId }: LobbyViewProps) {
    const [kickConfirm, setKickConfirm] = useState<string | null>(null);
    const [kickedPlayerIds, setKickedPlayerIds] = useState<Set<string>>(new Set());

    // Optimistically filter out players we just kicked
    const players = rawPlayers.filter(p => !kickedPlayerIds.has(p.id));

    const currentPlayer = players.find(p => p.id === currentPlayerId);
    const isHost = currentPlayer?.is_host;
    const [starting, setStarting] = useState(false);
    const toast = useToast();



    const maxPlayers = room.settings?.max_players || DEFAULT_SETTINGS.max_players;
    const isFull = players.length >= maxPlayers;

    const startGame = async () => {
        if (!isHost) return;
        setStarting(true);

        try {
            const { error } = await supabase.from('rooms').update({
                status: 'playing',
                current_round: 1,
                current_drawer_index: 0,
                turn_ends_at: null,
                current_word: null,
                word_selected_at: null,
                max_rounds: room.settings?.rounds || DEFAULT_SETTINGS.rounds
            }).eq('id', room.id);

            if (error) {
                logger.room.error('Failed to start game', error);
                toast.error(`Failed to start game: ${error.message}`);
                setStarting(false);
            }
        } catch (e) {
            logger.room.error('Start game error', e);
            toast.error('Connection error starting game. Please try again.');
            setStarting(false);
        }
    };

    const kickPlayer = async (playerId: string) => {
        const playerToKick = players.find(p => p.id === playerId);
        logger.info(`Kicking player: ${playerToKick?.display_name || playerId}`, { context: 'player' });

        // Optimistic update: Remove from UI immediately
        setKickedPlayerIds(prev => new Set(prev).add(playerId));
        setKickConfirm(null);

        try {
            const { error } = await supabase
                .rpc('kick_player', {
                    requester_player_id: currentPlayerId, // Authenticate via "Knowledge of ID"
                    target_player_id: playerId
                });

            if (error) {
                // Revert optimistic update if failed
                setKickedPlayerIds(prev => {
                    const next = new Set(prev);
                    next.delete(playerId);
                    return next;
                });

                logger.error(`Failed to kick player: ${error.message}`, { context: 'player', data: error });
                toast.error(`Failed to kick player: ${error.message}`);
            } else {
                logger.success(`Player kicked: ${playerToKick?.display_name}`, { context: 'player' });
            }
        } catch (e) {
            // Revert optimistic update if failed
            setKickedPlayerIds(prev => {
                const next = new Set(prev);
                next.delete(playerId);
                return next;
            });

            logger.error('Kick player error', { context: 'player', data: e });
        }
    };

    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(window.location.href);
            toast.success('Invite link copied!');
        } catch {
            toast.error('Could not copy link. Copy the URL from your address bar.');
        }
    };

    const router = useRouter(); // Ensure useRouter is imported

    const handleLeaveRoom = async () => {
        try {
            // Delete player from DB
            await supabase.from('players').delete().eq('id', currentPlayerId);
            // Clear local storage
            localStorage.removeItem(`player_id_${room.id}`);
            // Navigate home
            router.push('/');
        } catch (error) {
            logger.error('Error leaving room', { context: 'player', data: error });
            router.push('/'); // Navigate anyway
        }
    };

    const openSlots = Math.max(0, maxPlayers - players.length);

    return (
        <div className="flex flex-col items-center min-h-dvh p-4 pt-safe pb-safe">
            {/* Flow-based Top Bar */}
            <header className="w-full max-w-2xl flex items-center justify-end mb-3 shrink-0 z-20">
                <GlobalControls
                    onLeaveRoom={handleLeaveRoom}
                />
            </header>

            <div className="max-w-2xl w-full flex-1 flex flex-col">
                {/* Header */}
                <div className="sketchy-border bg-white p-5 sm:p-6 mb-5 text-center relative shadow-[4px_4px_0px_#2C2C2C]">
                    <h1 className="font-display mb-2" style={{ fontSize: 'var(--text-fluid-heading)' }}>
                        Party Code:{' '}
                        <span className="text-blue-600 font-mono font-bold tracking-wider tabular-nums">
                            {room.room_code}
                        </span>
                    </h1>
                    <button onClick={copyLink} className="text-sm font-bold underline text-[#666666] hover:text-[#2C2C2C]">
                        Copy Invite Link 📋
                    </button>
                </div>

                {/* Settings Panel */}
                <SettingsPanel room={room} isHost={isHost || false} />

                {/* Player Count & Open Slots Indicator */}
                <div className="flex flex-wrap items-center justify-center gap-2 mb-4 text-sm font-semibold text-[#666666] tabular-nums">
                    <span>
                        {players.length} / {maxPlayers} players
                    </span>
                    {isFull ? (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-600 border border-red-300 text-xs font-bold">
                            Party Full!
                        </span>
                    ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-paper-warm border border-[#2C2C2C]/20 text-xs font-bold text-[#2C2C2C]">
                            Open slots: {openSlots}
                        </span>
                    )}
                </div>

                {/* Players Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
                    {players.map(p => (
                        <div key={p.id} className="sketchy-border p-3 sm:p-4 bg-white flex flex-col items-center relative group shadow-[3px_3px_0px_#2C2C2C]">
                            <div className="relative mb-2">
                                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-[#2C2C2C] bg-paper-warm">
                                    <PlayerAvatar
                                        avatar={p.avatar}
                                        fallbackSeed={p.id}
                                        alt={p.display_name}
                                        size={96}
                                    />
                                </div>
                                {/* Online/Offline Indicator */}
                                <div
                                    className={`absolute bottom-0 right-0 w-5 h-5 rounded-full border-2 border-white shadow-md ${p.is_connected ? 'bg-green-500' : 'bg-[#A1A1AA]'
                                        }`}
                                    title={p.is_connected ? 'Online' : 'Offline'}
                                />
                                {p.is_host && (
                                    <div className="absolute -bottom-2 left-1/2 transform -translate-x-1/2 text-[10px] font-display bg-[#2C2C2C] text-white border border-white px-2 py-0.5 rounded-full shadow-md font-bold tracking-wider z-10" title="Host">
                                        HOST
                                    </div>
                                )}
                            </div>
                            <div className="font-bold text-base sm:text-lg truncate max-w-full">{p.display_name}</div>

                            {isHost && p.id !== currentPlayerId && (
                                <button
                                    onClick={() => setKickConfirm(p.id)}
                                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center border-2 border-[#2C2C2C] text-xs hover:scale-110 z-10"
                                    title="Kick Player"
                                    aria-label={`Kick ${p.display_name}`}
                                >
                                    ✕
                                </button>
                            )}
                        </div>
                    ))}
                </div>

                {players.length < GAME_LIMITS.MIN_PLAYERS_TO_START && (
                    <p className="text-center text-sm font-semibold text-[#666666] mb-4">
                        Waiting for players...
                    </p>
                )}

                {/* Actions */}
                <div className="text-center pb-4">
                    {isHost ? (
                        <Button
                            onClick={startGame}
                            disabled={starting || players.length < GAME_LIMITS.MIN_PLAYERS_TO_START}
                            size="xl"
                            animate={players.length >= GAME_LIMITS.MIN_PLAYERS_TO_START}
                        >
                            {players.length < GAME_LIMITS.MIN_PLAYERS_TO_START ? `Need ${GAME_LIMITS.MIN_PLAYERS_TO_START}+ Players` : 'Start Game! 🚀'}
                        </Button>
                    ) : (
                        <div className="text-lg sm:text-xl font-display text-[#666666] animate-pulse">
                            Host is getting the party started...
                        </div>
                    )}
                </div>
            </div>

            {/* Kick Modal */}
            {kickConfirm && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white sketchy-border p-6 max-w-sm w-full text-center shadow-[6px_6px_0px_#2C2C2C]">
                        <h3 className="text-xl font-display mb-4">Kick this player?</h3>
                        <div className="flex gap-4 justify-center">
                            <button onClick={() => setKickConfirm(null)} className="px-4 py-2 bg-white rounded-lg font-bold ink-press">Cancel</button>
                            <button onClick={() => kickPlayer(kickConfirm)} className="px-4 py-2 bg-red-500 text-white rounded-lg font-bold ink-press">Kick!</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

