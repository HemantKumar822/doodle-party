'use client';

import { useRouter } from 'next/navigation';
import { Player, Room } from '@/app/_types/game';
import { DEFAULT_SETTINGS, GAME_LIMITS } from '@/app/_config/gameConfig';
import { GAME_MODE_CONFIG } from '@/app/_lib/gameModes';
import { supabase } from '@/lib/supabase';
import { useEffect, useRef, useState } from 'react';
import SettingsPanel from './SettingsPanel';
import GlobalControls from '@/app/_components/GlobalControls';
import Button from '@/app/_components/ui/Button';
import { useToast } from '@/app/_components/ui/Toast';
import PlayerAvatar from '@/app/_components/ui/PlayerAvatar';
import logger from '@/app/_lib/logger';
import { Check, Copy, Crown, Link2, Pencil, Users, X } from 'lucide-react';

interface LobbyViewProps {
    room: Room;
    players: Player[];
    currentPlayerId: string;
}

export default function LobbyView({ room, players: rawPlayers, currentPlayerId }: LobbyViewProps) {
    const [kickConfirm, setKickConfirm] = useState<string | null>(null);
    const [kickedPlayerIds, setKickedPlayerIds] = useState<Set<string>>(new Set());
    const [copied, setCopied] = useState<'code' | 'link' | null>(null);
    const copyFeedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

    useEffect(() => () => {
        if (copyFeedbackTimer.current) clearTimeout(copyFeedbackTimer.current);
    }, []);

    const copyText = async (value: string, copiedItem: 'code' | 'link') => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(copiedItem);
            if (copyFeedbackTimer.current) clearTimeout(copyFeedbackTimer.current);
            copyFeedbackTimer.current = setTimeout(() => setCopied(null), 1600);
        } catch {
            toast.error(copiedItem === 'code'
                ? 'Could not copy code. Please select and copy it.'
                : 'Could not copy link. Copy the URL from your address bar.');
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
    const visibleOpenSlots = Math.min(openSlots, 4);
    const hiddenOpenSlots = openSlots - visibleOpenSlots;
    const activeMode = room.settings?.game_mode || DEFAULT_SETTINGS.game_mode;

    return (
        <div className="flex min-h-dvh lg:h-dvh lg:overflow-hidden flex-col items-center bg-paper p-3 sm:p-4 xl:p-5 pt-safe pb-safe">
            <header className="z-20 mb-2.5 xl:mb-4 flex w-full max-w-6xl xl:max-w-7xl shrink-0 items-center justify-between gap-3">
                <button
                    onClick={handleLeaveRoom}
                    className="inline-flex items-center gap-2 rounded-full border-[2.5px] border-[#2C2C2C] bg-white px-3.5 py-1.5 font-heading text-sm font-bold text-[#2C2C2C] shadow-[3px_3px_0px_#2C2C2C] ink-press"
                    title="Leave party and return home"
                >
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#2C2C2C] bg-[#FACC15]">
                        <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <span>Doodle Party</span>
                </button>
                <GlobalControls
                    onLeaveRoom={handleLeaveRoom}
                />
            </header>

            <main className="w-full max-w-6xl xl:max-w-7xl flex-1 min-h-0 flex flex-col">
                <section className="mb-3 sm:mb-4 xl:mb-5 shrink-0 flex flex-col gap-3 rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white p-3.5 shadow-[5px_5px_0px_#2C2C2C] sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3.5 xl:px-6 xl:py-4">
                    <div className="min-w-0">
                        <p className="text-[11px] xl:text-xs font-bold uppercase tracking-wide text-[#666666]">Your party ticket</p>
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                            <h1 className="font-display text-2xl font-bold text-[#2C2C2C] sm:text-3xl xl:text-4xl">
                                <span className="font-mono tabular-nums">#{room.room_code}</span>
                            </h1>
                            <p className="text-sm xl:text-base font-semibold text-[#666666]">
                                {GAME_MODE_CONFIG[activeMode].name} <span aria-hidden="true">•</span> {players.length}/{maxPlayers} players
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button
                            onClick={() => void copyText(room.room_code, 'code')}
                            className="inline-flex items-center gap-2 rounded-xl border-2 border-[#2C2C2C] bg-yellow-300 px-3.5 py-2 font-bold text-sm text-[#2C2C2C] shadow-[3px_3px_0px_#2C2C2C] transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2C2C2C] active:translate-y-0.5 active:shadow-none cursor-pointer"
                        >
                            {copied === 'code' ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
                            {copied === 'code' ? 'Copied!' : 'Copy Code'}
                        </button>
                        <button
                            onClick={() => void copyText(window.location.href, 'link')}
                            className="inline-flex items-center gap-2 rounded-xl border-2 border-[#2C2C2C] bg-white px-3.5 py-2 font-bold text-sm text-[#2C2C2C] shadow-[3px_3px_0px_#2C2C2C] transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2C2C2C] active:translate-y-0.5 active:shadow-none cursor-pointer"
                        >
                            {copied === 'link' ? <Check aria-hidden="true" className="h-4 w-4" /> : <Link2 aria-hidden="true" className="h-4 w-4" />}
                            {copied === 'link' ? 'Copied!' : 'Copy Invite Link'}
                        </button>
                    </div>
                </section>

                <div className="grid grid-cols-1 items-start lg:items-stretch gap-4 lg:gap-5 xl:gap-6 lg:grid-cols-12 flex-1 min-h-0">
                    <section className="min-w-0 lg:col-span-7 flex flex-col lg:h-full lg:min-h-0" aria-labelledby="roster-heading">
                        <div className="mb-2.5 xl:mb-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
                            <h2 id="roster-heading" className="font-display text-xl xl:text-2xl font-bold text-[#2C2C2C]">Player Roster</h2>
                            <div className="flex items-center gap-2 text-sm font-semibold text-[#666666]">
                                <span className="tabular-nums">{players.length}/{maxPlayers} players</span>
                                {isFull ? (
                                    <span className="rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">Party Full</span>
                                ) : (
                                    <span className="rounded-full border border-[#2C2C2C]/20 bg-paper-warm px-2.5 py-0.5 text-xs font-bold text-[#2C2C2C]">{openSlots} open</span>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 xl:grid-cols-3 gap-3 xl:gap-4 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1 content-start">
                            {players.map(player => (
                                <article key={player.id} className="group relative flex min-w-0 flex-col items-center rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white px-3 pb-3.5 pt-9 xl:px-4 xl:pb-4 xl:pt-10 text-center shadow-[3px_3px_0px_#2C2C2C]">
                                    {player.is_host && (
                                        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border-2 border-[#2C2C2C] bg-[#2C2C2C] px-2 py-1 text-[10px] font-bold tracking-wide text-white">
                                            <Crown aria-hidden="true" className="h-3 w-3" />
                                            HOST
                                        </span>
                                    )}
                                    {isHost && player.id !== currentPlayerId && (
                                        <button
                                            onClick={() => setKickConfirm(player.id)}
                                            className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#2C2C2C] bg-red-500 text-white transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2C2C2C] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                                            title="Kick player"
                                            aria-label={`Kick ${player.display_name}`}
                                        >
                                            <X aria-hidden="true" className="h-4 w-4" />
                                        </button>
                                    )}
                                    <div className="relative mb-2">
                                        <div className="h-14 w-14 overflow-hidden rounded-full border-2 border-[#2C2C2C] bg-paper-warm sm:h-16 sm:w-16 xl:h-[4.5rem] xl:w-[4.5rem]">
                                            <PlayerAvatar
                                                avatar={player.avatar}
                                                fallbackSeed={player.id}
                                                alt={player.display_name}
                                                size={72}
                                            />
                                        </div>
                                        <span
                                            className={`absolute bottom-0 right-0 h-4 w-4 rounded-full border-2 border-white shadow-md ${player.is_connected ? 'bg-green-500' : 'bg-[#A1A1AA]'}`}
                                            title={player.is_connected ? 'Online' : 'Offline'}
                                            aria-label={player.is_connected ? 'Online' : 'Offline'}
                                        />
                                    </div>
                                    <p className="max-w-full truncate font-bold text-sm sm:text-base text-[#2C2C2C]">{player.display_name}</p>
                                    {player.id === currentPlayerId && (
                                        <span className="mt-1 rounded-full bg-[#FACC15] px-2.5 py-0.5 text-[11px] font-bold text-[#2C2C2C]">(You)</span>
                                    )}
                                </article>
                            ))}

                            {Array.from({ length: visibleOpenSlots }, (_, index) => (
                                <div key={`open-${index}`} className="flex min-h-28 xl:min-h-36 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#2C2C2C]/45 bg-white/50 p-3 text-center text-[#666666]">
                                    <Users aria-hidden="true" className="mb-1.5 h-5 w-5" />
                                    <span className="text-sm font-bold">Open seat</span>
                                </div>
                            ))}
                        </div>

                        {hiddenOpenSlots > 0 && (
                            <p className="mt-2 text-center text-xs font-semibold text-[#666666] shrink-0">+{hiddenOpenSlots} more open seats</p>
                        )}
                        {players.length < GAME_LIMITS.MIN_PLAYERS_TO_START && (
                            <p className="mt-2 text-center text-xs font-semibold text-[#666666] shrink-0">Waiting for players...</p>
                        )}

                        <div className="mt-3 xl:mt-4 shrink-0 rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white p-2.5 xl:p-3.5 text-center shadow-[4px_4px_0px_#2C2C2C]">
                            {isHost ? (
                                <Button
                                    onClick={startGame}
                                    disabled={starting || players.length < GAME_LIMITS.MIN_PLAYERS_TO_START}
                                    size="xl"
                                    fullWidth
                                    animate={players.length >= GAME_LIMITS.MIN_PLAYERS_TO_START}
                                >
                                    {players.length < GAME_LIMITS.MIN_PLAYERS_TO_START ? `Need ${GAME_LIMITS.MIN_PLAYERS_TO_START}+ Players` : 'Start Game'}
                                </Button>
                            ) : (
                                <div className="font-display text-lg font-bold text-[#666666]">
                                    Host is picking settings...
                                </div>
                            )}
                        </div>
                    </section>

                    <aside className="min-w-0 lg:col-span-5 lg:h-full lg:min-h-0 lg:overflow-y-auto">
                        <SettingsPanel room={room} isHost={Boolean(isHost)} playerCount={players.length} />
                    </aside>
                </div>
            </main>

            {/* Kick Modal */}
            {kickConfirm && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <div className="w-full max-w-sm rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white p-6 text-center shadow-[6px_6px_0px_#2C2C2C]">
                        <h3 className="mb-4 font-display text-xl font-bold text-[#2C2C2C]">Kick this player?</h3>
                        <div className="flex justify-center gap-4">
                            <button onClick={() => setKickConfirm(null)} className="rounded-xl border-2 border-[#2C2C2C] bg-white px-4 py-2 font-bold text-[#2C2C2C] ink-press">Cancel</button>
                            <button onClick={() => void kickPlayer(kickConfirm)} className="rounded-xl border-2 border-[#2C2C2C] bg-red-500 px-4 py-2 font-bold text-white ink-press">Kick!</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

