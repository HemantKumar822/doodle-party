import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Player, Room } from '@/app/_types/game';
import logger from '@/app/_lib/logger';

export function useGameState(roomId: string, currentPlayerId: string | null = null, initialRoom?: Room, initialPlayers?: Player[]) {
    const [room, setRoom] = useState<Room | null>(initialRoom || null);
    const [rawPlayers, setRawPlayers] = useState<Player[]>(initialPlayers || []);
    const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
    const [error, setError] = useState<string | null>(null);
    const hostTransferInFlightRef = useRef<boolean>(false);

    const refresh = useCallback(async () => {
        if (!roomId) return;

        const { data: playersData, error: playersError } = await supabase
            .from('players')
            .select('*')
            .eq('room_id', roomId)
            .order('turn_order', { ascending: true });

        if (playersError) {
            logger.error('Failed to refresh players', { context: 'network', data: playersError });
            return;
        }

        if (playersData) {
            setRawPlayers(playersData);
            logger.debug('Manually refreshed player list', { context: 'network', data: { count: playersData.length } });
        }
    }, [roomId]);

    useEffect(() => {
        if (!roomId) return;

        let isActive = true;

        const handleRealtimeStatus = (channelName: string) => (status: string, err?: Error) => {
            if (!isActive) return;

            if (status === 'SUBSCRIBED') {
                setError(prev => (prev && prev.startsWith('Realtime ') ? null : prev));
            } else if (status === 'CHANNEL_ERROR') {
                logger.error(`Realtime channel error on ${channelName}`, { context: 'network', data: err });
                setError(err?.message ? `Realtime connection error: ${err.message}` : 'Realtime connection error. Please retry.');
            } else if (status === 'TIMED_OUT') {
                logger.warn(`Realtime channel timed out on ${channelName}`, { context: 'network' });
                setError('Realtime connection timed out. Please retry.');
            }
        };

        // Load initial state if not provided
        const fetchState = async () => {
            if (!initialRoom) {
                const { data: roomData, error: roomError } = await supabase
                    .from('rooms')
                    .select('*')
                    .eq('id', roomId)
                    .single();

                if (!isActive) return;

                if (roomError) {
                    setError(roomError.message);
                    return;
                }
                setRoom(roomData);
            }

            if (!initialPlayers) {
                const { data: playersData, error: playersError } = await supabase
                    .from('players')
                    .select('*')
                    .eq('room_id', roomId)
                    .order('turn_order', { ascending: true });

                if (!isActive) return;

                if (playersError) {
                    logger.error('Failed to fetch initial players', { context: 'network', data: playersError });
                    setError(playersError.message);
                    return;
                }

                const fetchedPlayers = playersData || [];
                setRawPlayers(fetchedPlayers);
            }
        };

        fetchState();

        // Subscribe to Room changes
        const roomChannel = supabase
            .channel(`room_state:${roomId}`)
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` },
                (payload) => {
                    if (isActive) {
                        setRoom(payload.new as Room);
                    }
                }
            )
            .subscribe(handleRealtimeStatus(`room_state:${roomId}`));

        // Subscribe to Player changes
        const playerChannel = supabase
            .channel(`room_players:${roomId}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${roomId}` },
                async () => {
                    const { data: playersData, error: playersError } = await supabase
                        .from('players')
                        .select('*')
                        .eq('room_id', roomId)
                        .order('turn_order', { ascending: true });

                    if (!isActive) return;

                    if (playersError) {
                        logger.error('Failed to reload players on realtime event', { context: 'network', data: playersError });
                        return;
                    }

                    if (playersData) {
                        setRawPlayers(playersData);
                    }
                }
            )
            .subscribe(handleRealtimeStatus(`room_players:${roomId}`));

        return () => {
            isActive = false;
            supabase.removeChannel(roomChannel);
            supabase.removeChannel(playerChannel);
        };
    }, [roomId, initialRoom, initialPlayers]);

    useEffect(() => {
        if (!roomId || !currentPlayerId) return;

        let isActive = true;

        const presenceChannel = supabase.channel(`room_presence:${roomId}`, {
            config: { presence: { key: currentPlayerId } }
        });

        presenceChannel
            .on('presence', { event: 'sync' }, () => {
                if (!isActive) return;
                const state = presenceChannel.presenceState();
                const ids = new Set(Object.keys(state));
                setOnlineIds(ids);
                logger.debug('Presence Sync', { context: 'network', data: { count: ids.size, ids: Array.from(ids) } });

                // Trigger refresh to check if an offline player was actually deleted (left room)
                refresh();
            })
            .subscribe(async (status, err) => {
                if (!isActive) return;

                if (status === 'SUBSCRIBED') {
                    setError(prev => (prev && prev.startsWith('Realtime ') ? null : prev));
                    try {
                        await presenceChannel.track({ online_at: new Date().toISOString() });
                    } catch (trackErr) {
                        logger.error('Failed to track presence', { context: 'network', data: trackErr });
                    }
                } else if (status === 'CHANNEL_ERROR') {
                    logger.error(`Realtime presence error on room_presence:${roomId}`, { context: 'network', data: err });
                    setError(err?.message ? `Realtime connection error: ${err.message}` : 'Realtime connection error. Please retry.');
                } else if (status === 'TIMED_OUT') {
                    logger.warn(`Realtime presence timed out on room_presence:${roomId}`, { context: 'network' });
                    setError('Realtime connection timed out. Please retry.');
                }
            });

        return () => {
            isActive = false;
            presenceChannel.untrack();
            supabase.removeChannel(presenceChannel);
        };
    }, [roomId, currentPlayerId, refresh]);

    // Merge DB data with Presence (preserve DB connectivity until initial presence sync completes)
    const players = useMemo(() => {
        if (onlineIds.size === 0) {
            return rawPlayers;
        }

        return rawPlayers.map(p => ({
            ...p,
            is_connected: onlineIds.has(p.id)
        }));
    }, [rawPlayers, onlineIds]);

    // HOST TRANSFER: If no host exists OR current host is offline, promote the next connected player atomically
    useEffect(() => {
        if (!roomId || !currentPlayerId || rawPlayers.length === 0) return;

        // If onlineIds is empty (initial load before presence sync), skip to avoid accidental transfer race on reload.
        if (onlineIds.size === 0) return;

        const currentHost = rawPlayers.find(p => p.is_host);
        const isHostOnline = Boolean(currentHost && onlineIds.has(currentHost.id));
        const currentPlayerInRoom = rawPlayers.find(p => p.id === currentPlayerId);

        if ((!currentHost || !isHostOnline) && currentPlayerInRoom && onlineIds.has(currentPlayerId)) {
            const onlinePlayers = rawPlayers.filter(p => onlineIds.has(p.id));
            const sortedOnlinePlayers = [...onlinePlayers].sort((a, b) => (a.turn_order ?? 999) - (b.turn_order ?? 999));
            const nextHost = sortedOnlinePlayers[0];

            if (nextHost && nextHost.id === currentPlayerId && !currentPlayerInRoom.is_host && !hostTransferInFlightRef.current) {
                logger.info(`Host transfer needed (Active Host: ${!!currentHost}, Online: ${isHostOnline}). Promoting self via RPC.`, { context: 'player' });
                hostTransferInFlightRef.current = true;

                (async () => {
                    try {
                        const { error: promoteError } = await supabase.rpc('promote_host', {
                            p_room_id: roomId,
                            p_new_host_id: currentPlayerId,
                        });

                        if (promoteError) {
                            logger.error('Failed to promote host via RPC', { context: 'player', data: promoteError });
                            return;
                        }

                        logger.success('Atomic host transfer complete', { context: 'player' });
                    } catch (err) {
                        logger.error('Unexpected error during host transfer', { context: 'player', data: err });
                    } finally {
                        hostTransferInFlightRef.current = false;
                    }
                })();
            }
        }
    }, [roomId, rawPlayers, currentPlayerId, onlineIds]);

    return { room, players, error, refresh };
}
