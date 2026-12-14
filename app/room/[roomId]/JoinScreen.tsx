import { useState, useEffect, useRef, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { validateDisplayName } from '@/app/_lib/gameUtils';
import { DEFAULT_SETTINGS, GAME_LIMITS } from '@/app/_config/gameConfig';
import { GAME_MODE_CONFIG } from '@/app/_lib/gameModes';
import AvatarSelector, { AvatarConfig, defaultAvatarConfig } from '@/app/_components/AvatarSelector';
import Button from '@/app/_components/ui/Button';
import logger from '@/app/_lib/logger';
import { Ticket, Users } from 'lucide-react';
import { getPartyAvailability } from './partyAvailability';
import type { GameStatus, RoomSettings } from '@/app/_types/game';

interface JoinScreenProps {
    roomId: string;
    onJoin: (playerId: string) => void;
}

interface JoinPartyDetails {
    room_code: string;
    status: GameStatus;
    settings: RoomSettings | null;
    playerCount: number;
}

export default function JoinScreen({ roomId, onJoin }: JoinScreenProps) {
    const [name, setName] = useState('');
    const [nameError, setNameError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [partyLoading, setPartyLoading] = useState(true);
    const [party, setParty] = useState<JoinPartyDetails | null>(null);
    const [roomError, setRoomError] = useState<string | null>(null);
    const [showNameInput, setShowNameInput] = useState(false);
    const [avatar, setAvatar] = useState<AvatarConfig>(defaultAvatarConfig());
    const avatarRef = useRef<AvatarConfig>(avatar);
    const hasTriedAutoJoin = useRef(false);
    const partyAvailability = party
        ? getPartyAvailability(
            party.status,
            party.playerCount,
            party.settings?.max_players || DEFAULT_SETTINGS.max_players
        )
        : null;

    useEffect(() => {
        let cancelled = false;
        setPartyLoading(true);
        setParty(null);
        setRoomError(null);

        const loadPartyDetails = async () => {
            try {
                const { data: room, error: roomFetchError } = await supabase
                    .from('rooms')
                    .select('settings, status, room_code')
                    .eq('id', roomId)
                    .single();

                if (roomFetchError || !room) {
                    if (!cancelled) {
                        setRoomError('No party found for that code.');
                        setShowNameInput(true);
                    }
                    return;
                }

                const { data: existingPlayers, error: playersFetchError } = await supabase
                    .from('players')
                    .select('turn_order')
                    .eq('room_id', roomId);

                if (playersFetchError) throw playersFetchError;

                const details: JoinPartyDetails = {
                    room_code: room.room_code,
                    status: room.status,
                    settings: room.settings,
                    playerCount: existingPlayers?.length ?? 0,
                };
                if (cancelled) return;

                setParty(details);
                const availability = getPartyAvailability(
                    details.status,
                    details.playerCount,
                    details.settings?.max_players || DEFAULT_SETTINGS.max_players
                );
                if (availability) setShowNameInput(true);
            } catch (error) {
                logger.room.error('Failed to load party details', error);
                if (!cancelled) setRoomError('Could not load party details. Please try again.');
            } finally {
                if (!cancelled) setPartyLoading(false);
            }
        };

        void loadPartyDetails();
        return () => {
            cancelled = true;
        };
    }, [roomId]);

    const handleAvatarChange = useCallback((config: AvatarConfig) => {
        setAvatar(config);
        avatarRef.current = config;
        localStorage.setItem('doodleparty_avatar', JSON.stringify(config));
    }, []);

    const joinRoom = useCallback(async (playerName: string, avatarConfig?: AvatarConfig) => {
        const validation = validateDisplayName(playerName);
        if (!validation.isValid) {
            setNameError(validation.error || 'Invalid name');
            setShowNameInput(true);
            return;
        }
        setNameError(null);
        setRoomError(null);
        setLoading(true);

        const playerAvatar = avatarConfig || avatarRef.current;

        try {
            logger.info(`Joining room: ${roomId}`, { context: 'room', data: { playerName } });

            // Get room to check settings and status
            const { data: room, error: roomFetchError } = await supabase
                .from('rooms')
                .select('settings, status, room_code')
                .eq('id', roomId)
                .single();

            if (roomFetchError || !room) {
                logger.room.error('Room not found', { roomId });
                setRoomError('No party found for that code.');
                setShowNameInput(true);
                setLoading(false);
                return;
            }

            // Get existing players to check player limit and compute MAX(turn_order) + 1
            const { data: existingPlayers, error: playersFetchError } = await supabase
                .from('players')
                .select('turn_order')
                .eq('room_id', roomId);

            if (playersFetchError) {
                logger.room.error('Failed to check existing players', playersFetchError);
                throw playersFetchError;
            }

            const playerCount = existingPlayers?.length ?? 0;
            const maxPlayers = room.settings?.max_players || DEFAULT_SETTINGS.max_players;
            const availability = getPartyAvailability(room.status, playerCount, maxPlayers);
            setParty({
                room_code: room.room_code,
                status: room.status,
                settings: room.settings,
                playerCount,
            });

            if (availability) {
                logger.warn(`Cannot join party: ${availability}`, { context: 'room' });
                setRoomError(availability === 'full' ? 'Party is full!' : 'This party has ended!');
                setShowNameInput(true);
                setLoading(false);
                return;
            }

            const maxTurnOrder = (existingPlayers ?? []).reduce(
                (max, p) => (typeof p.turn_order === 'number' && p.turn_order > max ? p.turn_order : max),
                -1
            );
            const turnOrder = maxTurnOrder + 1;

            // Determine if joining as spectator (game already in progress)
            const isSpectator = room.status === 'playing';

            const { data: player, error } = await supabase
                .from('players')
                .insert({
                    room_id: roomId,
                    display_name: playerName,
                    is_host: false,
                    is_connected: true,
                    is_spectator: isSpectator, // Spectator if joining mid-game
                    score: 0,
                    turn_order: turnOrder,
                    avatar: playerAvatar
                })
                .select()
                .single();

            if (error) {
                logger.room.error('Failed to create player', error);
                throw error;
            }

            logger.room.joined(playerName, room.room_code || roomId);
            logger.player.connected(playerName, player.id);

            localStorage.setItem(`player_id_${roomId}`, player.id);
            onJoin(player.id);
        } catch (e) {
            logger.room.error('Join party failed', e);
            setRoomError('Error joining party. Please try again.');
            setShowNameInput(true);
        } finally {
            setLoading(false);
        }
    }, [roomId, onJoin]);

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void joinRoom(name);
    };

    // Check for pending data from home page and auto-join
    useEffect(() => {
        if (hasTriedAutoJoin.current) return;
        hasTriedAutoJoin.current = true;

        const pendingName = localStorage.getItem('pending_player_name');
        const pendingAvatar = localStorage.getItem('pending_player_avatar');

        if (pendingName && pendingAvatar) {
            localStorage.removeItem('pending_player_name');
            localStorage.removeItem('pending_player_avatar');
            try {
                const avatarConfig = JSON.parse(pendingAvatar) as AvatarConfig;
                joinRoom(pendingName, avatarConfig);
            } catch {
                joinRoom(pendingName);
            }
        } else if (pendingName) {
            localStorage.removeItem('pending_player_name');
            // Has name but no avatar, show selector
            const t = setTimeout(() => {
                setName(pendingName);
                setShowNameInput(true);
            }, 0);
            return () => clearTimeout(t);
        } else {
            // No pending data = direct link visitor
            const savedAvatar = localStorage.getItem('doodleparty_avatar');
            const savedName = localStorage.getItem('doodleparty_name');

            const t = setTimeout(() => {
                if (savedAvatar) {
                    try {
                        const parsed = JSON.parse(savedAvatar);
                        if (parsed.style && parsed.seed) {
                            setAvatar(parsed);
                            avatarRef.current = parsed;
                        }
                    } catch { /* ignore */ }
                }

                if (savedName) {
                    setName(savedName);
                }

                setShowNameInput(true);
            }, 0);
            return () => clearTimeout(t);
        }
    }, [joinRoom]);

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-dvh p-4 pt-safe pb-safe">
                <div className="animate-bounce text-4xl mb-4">🚀</div>
                <div className="text-2xl font-bold font-display">Joining Party...</div>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center justify-center min-h-dvh lg:h-dvh lg:overflow-hidden p-3 sm:p-4 xl:p-6 pt-safe pb-safe relative overflow-x-hidden">
            <h1
                className="font-bold mb-3 xl:mb-5 font-display text-center transform -rotate-2 leading-tight text-3xl sm:text-4xl lg:text-[2.75rem] xl:text-5xl"
            >
                Join the Party! 🎉
            </h1>

            <section className="max-w-md xl:max-w-lg w-full mb-3 xl:mb-4 bg-white border-[2.5px] border-[#2C2C2C] rounded-2xl p-3.5 sm:p-4 xl:p-5 shadow-[5px_5px_0px_#2C2C2C]">
                <div className="flex items-center gap-3 text-[#2C2C2C]">
                    <Ticket aria-hidden="true" className="h-6 w-6 shrink-0" />
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold uppercase tracking-wide text-[#666666]">Live Party Ticket</p>
                        {partyLoading ? (
                            <p className="font-semibold">Checking party...</p>
                        ) : party ? (
                            <p className="font-bold">
                                Party <span className="font-mono">#{party.room_code}</span>
                                <span className="font-normal"> • {GAME_MODE_CONFIG[party.settings?.game_mode || 'classic'].name}</span>
                                <span className="font-normal"> • {party.playerCount}/{party.settings?.max_players || DEFAULT_SETTINGS.max_players} players</span>
                            </p>
                        ) : (
                            <p className="font-semibold">Party details unavailable</p>
                        )}
                    </div>
                </div>

                {party?.status === 'playing' && (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border-2 border-sky-300 bg-sky-50 px-3 py-2 text-sm font-bold text-sky-900">
                        <Users aria-hidden="true" className="h-4 w-4 shrink-0" />
                        Round in progress — you&apos;ll watch this round, then jump in!
                    </div>
                )}

                {partyAvailability && (
                    <p className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-800" role="status">
                        {partyAvailability === 'full' ? 'Party Full' : 'Party Ended'}
                    </p>
                )}

                {party?.status === 'playing' && (
                    <p className="sr-only" aria-live="polite">
                        {partyAvailability ? 'This party is unavailable.' : 'The party is accepting spectators for the current round.'}
                    </p>
                )}
            </section>

            <div className="bg-white p-4 sm:p-6 xl:p-7 border-[2.5px] border-[#2C2C2C] rounded-2xl max-w-md xl:max-w-lg w-full relative z-10 shadow-[5px_5px_0px_#2C2C2C]">
                {roomError && (
                    <div className="bg-red-100 border-2 border-red-400 text-red-800 p-2.5 rounded-xl mb-3 text-center font-bold text-sm" role="alert">
                        {roomError}
                    </div>
                )}

                {showNameInput ? (
                    <form onSubmit={handleSubmit} className="flex flex-col gap-3.5 xl:gap-4">
                        <div>
                            <label htmlFor="join-player-name" className="block text-base xl:text-lg font-bold mb-1.5 text-[#2C2C2C]">Your Name</label>
                            <input
                                id="join-player-name"
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value.slice(0, GAME_LIMITS.MAX_NAME_LENGTH))}
                                autoComplete="nickname"
                                aria-invalid={Boolean(nameError)}
                                className="w-full text-lg p-2.5 xl:p-3 border-2 border-[#2C2C2C] rounded-xl bg-paper shadow-[3px_3px_0px_#2C2C2C] focus:outline-none focus:ring-4 focus:ring-yellow-200 transition-all"
                                placeholder="Enter name..."
                                maxLength={GAME_LIMITS.MAX_NAME_LENGTH}
                            />
                            {nameError && <p className="text-red-500 text-sm mt-1">{nameError}</p>}
                        </div>

                        <div className="text-center">
                            <label className="block text-base xl:text-lg font-bold mb-1.5 xl:mb-2 text-[#2C2C2C]">Your Look</label>
                            <AvatarSelector
                                value={avatar}
                                onChange={handleAvatarChange}
                                size={84}
                            />
                        </div>

                        <Button
                            type="submit"
                            disabled={!name.trim()}
                            variant="success"
                            size="lg"
                            fullWidth
                            className="mt-1"
                        >
                            Let&apos;s Go! 🎨
                        </Button>
                    </form>
                ) : (
                    <div className="text-center py-8">
                        <div className="animate-spin text-4xl mb-4">🌀</div>
                        <p className="text-[#666666] font-medium">Checking party...</p>
                    </div>
                )}
            </div>

            <button
                onClick={() => window.location.href = '/'}
                className="mt-3 xl:mt-4 text-sm xl:text-base text-[#666666] hover:text-[#2C2C2C] font-semibold underline relative z-10 cursor-pointer"
            >
                ← Back to Home
            </button>
        </div>
    );
}
