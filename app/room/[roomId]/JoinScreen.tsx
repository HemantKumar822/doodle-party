import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { validateDisplayName } from '@/app/_lib/gameUtils';
import { DEFAULT_SETTINGS, GAME_LIMITS } from '@/app/_config/gameConfig';
import AvatarSelector, { AvatarConfig, defaultAvatarConfig } from '@/app/_components/AvatarSelector';
import Button from '@/app/_components/ui/Button';
import logger from '@/app/_lib/logger';

interface JoinScreenProps {
    roomId: string;
    onJoin: (playerId: string) => void;
}

export default function JoinScreen({ roomId, onJoin }: JoinScreenProps) {
    const [name, setName] = useState('');
    const [nameError, setNameError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [roomError, setRoomError] = useState<string | null>(null);
    const [showNameInput, setShowNameInput] = useState(false);
    const [avatar, setAvatar] = useState<AvatarConfig>(defaultAvatarConfig());
    const avatarRef = useRef<AvatarConfig>(avatar);
    const hasTriedAutoJoin = useRef(false);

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

            // Check if party has ended (all players left)
            if (playerCount === 0) {
                logger.warn('Cannot join - party has ended (all players left)', { context: 'room' });
                setRoomError('This party has ended! All players have left.');
                setShowNameInput(true);
                setLoading(false);
                return;
            }

            const maxPlayers = room.settings?.max_players || DEFAULT_SETTINGS.max_players;
            if (playerCount >= maxPlayers) {
                logger.warn(`Room full: ${playerCount}/${maxPlayers}`, { context: 'room' });
                setRoomError('Party is full!');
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
        <div className="flex flex-col items-center justify-center min-h-dvh p-4 pt-safe pb-safe relative overflow-x-hidden">
            <h1
                className="font-bold mb-6 font-display text-center transform -rotate-2 leading-tight"
                style={{ fontSize: 'var(--text-fluid-hero)' }}
            >
                Join the Party! 🎉
            </h1>

            <div className="bg-white p-6 sm:p-8 sketchy-border max-w-md w-full relative z-10 shadow-[8px_8px_0px_#2C2C2C]">
                {roomError && (
                    <div className="bg-red-100 border-2 border-red-500 text-red-700 p-3 rounded-lg mb-4 text-center font-bold">
                        {roomError}
                    </div>
                )}

                {showNameInput ? (
                    <div className="flex flex-col gap-4">
                        <div>
                            <label className="block text-lg font-bold mb-2 text-[#2C2C2C]">Your Name</label>
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value.slice(0, GAME_LIMITS.MAX_NAME_LENGTH))}
                                className="w-full text-xl p-3 border-2 border-[#2C2C2C] rounded-xl bg-paper shadow-[3px_3px_0px_#2C2C2C] focus:outline-none focus:ring-4 focus:ring-yellow-200 transition-all"
                                placeholder="Enter name..."
                                maxLength={GAME_LIMITS.MAX_NAME_LENGTH}
                            />
                            {nameError && <p className="text-red-500 text-sm mt-1">{nameError}</p>}
                        </div>

                        <div className="mt-1 text-center">
                            <label className="block text-lg font-bold mb-2 text-[#2C2C2C]">Your Look</label>
                            <AvatarSelector
                                value={avatar}
                                onChange={handleAvatarChange}
                                size={80}
                            />
                        </div>

                        <Button
                            onClick={() => joinRoom(name)}
                            disabled={!name.trim()}
                            variant="success"
                            size="lg"
                            fullWidth
                            className="mt-2"
                        >
                            Let&apos;s Go! 🎨
                        </Button>
                    </div>
                ) : (
                    <div className="text-center py-8">
                        <div className="animate-spin text-4xl mb-4">🌀</div>
                        <p className="text-[#666666] font-medium">Checking party...</p>
                    </div>
                )}
            </div>

            <button
                onClick={() => window.location.href = '/'}
                className="mt-6 text-[#666666] hover:text-[#2C2C2C] font-semibold underline relative z-10"
            >
                ← Back to Home
            </button>
        </div>
    );
}
