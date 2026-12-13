'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Room, Player, Guess, GameStatus, DEFAULT_SETTINGS } from '@/app/_types/game';
import { useSoundManager } from '@/app/_contexts/AudioContext';
import { getWordChoices, WordChoice } from '@/app/_lib/wordSelector';
import { WordDifficulty } from '@/app/_data/words';
import Canvas from '@/app/_components/game/Canvas';
import GameHeader from '@/app/_components/game/GameHeader';
import WordSelector from '@/app/_components/game/WordSelector';
import ChatPanel from '@/app/_components/game/ChatPanel';
import FloatingGuessStream from '@/app/_components/game/FloatingGuessStream';
import ScoreboardOverlay from './ScoreboardOverlay';
import GlobalControls from '@/app/_components/GlobalControls';
import { generateAvatarSvg, defaultAvatarConfig } from '@/app/_components/AvatarSelector';
import logger from '@/app/_lib/logger';
import {
    GAME_MODE_CONFIG,
    getEffectiveDrawTime,
    getWordSelectionTime,
    shouldShowHints,
    isRelayMode,
    getRelayDrawerIndex,
    getRelayDrawerId,
} from '@/app/_lib/gameModes';
import { usePlayerStats } from '@/app/_hooks/usePlayerStats';

interface GameViewProps {
    room: Room;
    players: Player[];
    currentPlayerId: string;
}

// Message type extends Guess with display name
interface ChatMessage extends Guess {
    name?: string;
}

const IDLE_WARNING_TIME = 2 * 60 * 1000; // 2 minutes - show warning
const IDLE_KICK_TIME = 3 * 60 * 1000; // 3 minutes - auto-kick
const BACKUP_WORDS = ['APPLE', 'HOUSE', 'TREE', 'CAR', 'STAR', 'DOG', 'CAT', 'SUN', 'MOON', 'FISH'];

export default function GameView({ room, players, currentPlayerId }: GameViewProps) {
    const router = useRouter();
    const { recordGame } = usePlayerStats();
    const [hasRecordedStats, setHasRecordedStats] = useState(false);
    const [timeLeft, setTimeLeft] = useState(0);
    const [endedTurnAt, setEndedTurnAt] = useState<string | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [guess, setGuess] = useState('');
    const [closeMatchNotice, setCloseMatchNotice] = useState<string | null>(null);
    const [showWordModal, setShowWordModal] = useState(false);
    const [hasGuessedCorrectly, setHasGuessedCorrectly] = useState(false);
    const [wordChoices, setWordChoices] = useState<WordChoice[]>([]);
    const [wordSelectionTime, setWordSelectionTime] = useState(10);
    const [wordSelectionDeadline, setWordSelectionDeadline] = useState<number | null>(null);
    const [correctGuessers, setCorrectGuessers] = useState<Set<string>>(new Set());
    const [localUsedWords, setLocalUsedWords] = useState<Set<string>>(new Set());

    // Word Hints - revealed letter positions
    const [revealedLetters, setRevealedLetters] = useState<Set<number>>(new Set());

    // Relay mode tracking
    const [relaySegment, setRelaySegment] = useState(0);

    // Idle timeout detection (3 minutes)
    const lastActivityRef = useRef<number>(0);
    const [showIdleWarning, setShowIdleWarning] = useState(false);

    // Sound effects
    const { play: playSound } = useSoundManager();

    // Refs for stable callbacks and draw snapshot sync
    const canvasContainerRef = useRef<HTMLDivElement>(null);
    const attachedDrawChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
    const turnEndPlayedForRef = useRef<string | null>(null);
    const closeMatchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const currentPlayer = players.find(p => p.id === currentPlayerId);
    const baseDrawer = players.find(p => p.turn_order === room.current_drawer_index);
    const safestBaseDrawer = baseDrawer || (players.length > 0 && room.current_drawer_index === 0 ? players[0] : null);

    // Relay mode: Rotate drawer based on current relay segment
    const gameMode = room.settings?.game_mode || 'classic';
    const currentRelaySegment = isRelayMode(gameMode)
        ? getRelayDrawerIndex(room.settings, room.word_selected_at, room.turn_ends_at)
        : 0;

    // Get the actual drawer (considering relay rotation)
    const relayDrawerId = isRelayMode(gameMode) && safestBaseDrawer
        ? getRelayDrawerId(players, room.current_drawer_index, currentRelaySegment)
        : safestBaseDrawer?.id;
    const safestDrawer = players.find(p => p.id === relayDrawerId) || safestBaseDrawer;

    const isDrawer = currentPlayer?.id === safestDrawer?.id;
    const isHost = currentPlayer?.is_host;
    const showScoreboard = Boolean(
        room.status === 'playing' &&
        room.turn_ends_at &&
        endedTurnAt === room.turn_ends_at
    );

    const effectiveUsedWords = useMemo(() => {
        const merged = new Set<string>();
        for (const w of room.used_words ?? []) {
            merged.add(w.toUpperCase());
        }
        for (const w of localUsedWords) {
            merged.add(w.toUpperCase());
        }
        return merged;
    }, [room.used_words, localUsedWords]);

    const effectiveUsedWordsRef = useRef<Set<string>>(effectiveUsedWords);
    const playersRef = useRef<Player[]>(players);
    const isDrawerRef = useRef<boolean>(isDrawer);
    const roomRef = useRef<Room>(room);

    useEffect(() => {
        effectiveUsedWordsRef.current = effectiveUsedWords;
    }, [effectiveUsedWords]);

    useEffect(() => {
        playersRef.current = players;
    }, [players]);

    useEffect(() => {
        isDrawerRef.current = isDrawer;
    }, [isDrawer]);

    useEffect(() => {
        roomRef.current = room;
    }, [room]);

    // Reset activity timer on user actions
    const resetActivity = useCallback(() => {
        lastActivityRef.current = Date.now();
        setShowIdleWarning(false);
    }, []);

    // Track user activity
    useEffect(() => {
        lastActivityRef.current = Date.now();
        const handleActivity = () => resetActivity();

        window.addEventListener('mousemove', handleActivity);
        window.addEventListener('keydown', handleActivity);
        window.addEventListener('touchstart', handleActivity);
        window.addEventListener('click', handleActivity);

        const idleCheck = setInterval(() => {
            const idleTime = Date.now() - lastActivityRef.current;

            if (idleTime >= IDLE_KICK_TIME) {
                logger.warn('Player kicked for inactivity', { context: 'player' });
                supabase.from('players').delete().eq('id', currentPlayerId).then(() => {
                    localStorage.removeItem(`player_id_${room.id}`);
                    window.location.href = '/?reason=idle';
                });
            } else if (idleTime >= IDLE_WARNING_TIME) {
                setShowIdleWarning(true);
            }
        }, 30000);

        return () => {
            window.removeEventListener('mousemove', handleActivity);
            window.removeEventListener('keydown', handleActivity);
            window.removeEventListener('touchstart', handleActivity);
            window.removeEventListener('click', handleActivity);
            clearInterval(idleCheck);
        };
    }, [currentPlayerId, room.id, resetActivity]);

    // Track relay segment changes
    useEffect(() => {
        if (isRelayMode(gameMode) && currentRelaySegment !== relaySegment) {
            const t = setTimeout(() => {
                setRelaySegment(currentRelaySegment);
                playSound('yourTurn');
            }, 0);
            return () => clearTimeout(t);
        }
    }, [currentRelaySegment, relaySegment, gameMode, playSound]);

    // Timer Logic with sound effects + hints + turn-end detection
    useEffect(() => {
        if (!room.turn_ends_at) {
            const t = setTimeout(() => setTimeLeft(0), 0);
            return () => clearTimeout(t);
        }

        const turnEndsAt = room.turn_ends_at;
        const end = new Date(turnEndsAt).getTime();
        const drawTime = getEffectiveDrawTime(room.settings || DEFAULT_SETTINGS);
        const hintsEnabled = (room.settings?.hints_enabled ?? false) && shouldShowHints(gameMode);
        const HINT_INTERVAL = 20; // Reveal 1 letter every 20 seconds

        const tick = () => {
            const now = Date.now();
            const left = Math.max(0, Math.ceil((end - now) / 1000));
            setTimeLeft(left);

            if (now >= end || (room.current_word && left === 0)) {
                setEndedTurnAt(turnEndsAt);
                if (turnEndPlayedForRef.current !== turnEndsAt) {
                    turnEndPlayedForRef.current = turnEndsAt;
                    playSound('turnEnd');
                }
                return;
            }

            // Sound effects for timer
            if (left > 0 && left <= 5) {
                playSound('tickFast');
            } else if (left > 5 && left <= 10 && left % 2 === 0) {
                playSound('tick');
            }

            // Conditional hints - reveal letters if enabled in settings AND allowed by game mode
            if (hintsEnabled && room.current_word && left > 0) {
                const elapsed = Math.max(0, drawTime - left);
                const hintsToReveal = Math.floor(elapsed / HINT_INTERVAL);

                const word = room.current_word;
                const maxHints = Math.max(0, word.replace(/ /g, '').length - 1);
                const actualHints = Math.min(hintsToReveal, maxHints);

                if (actualHints > 0) {
                    setRevealedLetters(prev => {
                        if (prev.size >= actualHints) return prev;
                        const unrevealed = word.split('')
                            .map((c, i) => ({ c, i }))
                            .filter(({ c, i }) => c !== ' ' && !prev.has(i));
                        if (unrevealed.length === 0) return prev;
                        const toReveal = unrevealed[Math.floor(Math.random() * unrevealed.length)];
                        return new Set([...prev, toReveal.i]);
                    });
                }
            }
        };

        const immediateId = setTimeout(tick, 0);
        const interval = setInterval(tick, 1000);
        return () => {
            clearTimeout(immediateId);
            clearInterval(interval);
        };
    }, [room.turn_ends_at, room.settings, room.current_word, gameMode, playSound]);

    // DRAWER CHECK: If current drawer goes offline OR leaves during active turn
    useEffect(() => {
        if (!isHost || !room.turn_ends_at) return;

        const currentDrawer = players.find(p => p.turn_order === room.current_drawer_index);

        if (!currentDrawer) {
            logger.warn('Drawer missing, ending turn immediately', { context: 'game' });
            supabase.from('rooms').update({
                turn_ends_at: new Date().toISOString()
            }).eq('id', room.id);
            return;
        }

        if (!currentDrawer.is_connected) {
            const timeoutId = setTimeout(async () => {
                logger.warn(`Drawer ${currentDrawer.display_name} timed out (15s), ending turn`, { context: 'game' });
                await supabase.from('rooms').update({
                    turn_ends_at: new Date().toISOString()
                }).eq('id', room.id);
            }, 15000);

            return () => clearTimeout(timeoutId);
        }
    }, [isHost, room.turn_ends_at, room.id, players, room.current_drawer_index]);

    // Extracted "All Guessed" Check - called from polling worker OR after a correct guess
    const checkAndEndTurnIfAllGuessed = useCallback(async () => {
        if (!isHost) return;
        const activeRoom = roomRef.current;
        if (!activeRoom.turn_ends_at || !activeRoom.current_word || !activeRoom.word_selected_at) {
            return;
        }

        const end = new Date(activeRoom.turn_ends_at).getTime();
        if (Date.now() >= end) {
            return;
        }

        const connectedPlayers = playersRef.current.filter(p => p.is_connected && !p.is_spectator);
        const currentDrawerObj = connectedPlayers.find(p => p.turn_order === activeRoom.current_drawer_index);
        const guesserIds = connectedPlayers
            .filter(p => p.id !== currentDrawerObj?.id)
            .map(p => p.id);

        if (guesserIds.length === 0) {
            return;
        }

        const { data: guesses } = await supabase
            .from('guesses')
            .select('player_id')
            .eq('room_id', activeRoom.id)
            .eq('is_correct', true)
            .gte('guessed_at', activeRoom.word_selected_at);

        const successfulGuesserIds = new Set(guesses?.map(g => g.player_id) || []);
        const allGuessed = guesserIds.every(id => successfulGuesserIds.has(id));

        if (allGuessed) {
            logger.info('Everyone guessed! Ending turn early.', { context: 'game' });
            await supabase.from('rooms').update({
                turn_ends_at: new Date().toISOString()
            }).eq('id', activeRoom.id);
        }
    }, [isHost]);

    const checkAndEndTurnIfAllGuessedRef = useRef(checkAndEndTurnIfAllGuessed);
    useEffect(() => {
        checkAndEndTurnIfAllGuessedRef.current = checkAndEndTurnIfAllGuessed;
    }, [checkAndEndTurnIfAllGuessed]);

    // Host Game Loop (Polling) - stabilized so worker is not recreated on player/presence updates
    useEffect(() => {
        if (!isHost || room.status !== 'playing') return;

        const worker = new Worker('/worker.js');

        worker.onmessage = (e) => {
            if (e.data === 'tick') {
                checkAndEndTurnIfAllGuessedRef.current();
            }
        };

        worker.postMessage('start');

        return () => {
            worker.postMessage('stop');
            worker.terminate();
        };
    }, [isHost, room.status]);

    const nextTurn = useCallback(async () => {
        const activeRoom = roomRef.current;
        const currentPlayers = playersRef.current;

        // 1. Filter for ACTIVE connected players (exclude spectators for current round logic)
        const activePlayers = currentPlayers.filter(p => !p.is_spectator && p.is_connected);
        const sortedActive = [...activePlayers].sort((a, b) => (a.turn_order ?? 0) - (b.turn_order ?? 0));

        if (sortedActive.length === 0 && currentPlayers.filter(p => p.is_connected).length === 0) {
            logger.warn('No active players for next turn', { context: 'game' });
            return;
        }

        // 2. Find next active player in current round
        let nextPlayer = sortedActive.find(p => (p.turn_order ?? 0) > activeRoom.current_drawer_index);
        let nextRound = activeRoom.current_round;
        let nextStatus: GameStatus = 'playing';
        let promoteSpectators = false;

        // 3. New Round Logic (Wrap Around)
        if (!nextPlayer) {
            nextRound++;
            promoteSpectators = true;

            if (nextRound > activeRoom.max_rounds) {
                nextStatus = 'finished';
                nextPlayer = sortedActive[0];
            } else {
                const allNextRoundPlayers = currentPlayers.filter(p => p.is_connected);
                const sortedAll = [...allNextRoundPlayers].sort((a, b) => (a.turn_order ?? 0) - (b.turn_order ?? 0));
                nextPlayer = sortedAll[0];

                logger.info('Starting new round, promoting spectators', { context: 'game' });
            }
        }

        const nextDrawerIdx = nextPlayer ? (nextPlayer.turn_order ?? 0) : 0;

        // 4. Perform Updates
        await supabase.from('rooms').update({
            current_drawer_index: nextDrawerIdx,
            current_round: nextRound,
            status: nextStatus,
            current_word: null,
            turn_ends_at: null,
            updated_at: new Date().toISOString()
        }).eq('id', activeRoom.id);

        if (promoteSpectators && nextStatus === 'playing') {
            await supabase.from('players').update({
                is_spectator: false
            }).eq('room_id', activeRoom.id).eq('is_spectator', true);
        }

        await supabase.channel(`room_draw:${activeRoom.id}`).send({
            type: 'broadcast',
            event: 'stroke',
            payload: { tool: 'clear' }
        });
    }, []);

    const selectWord = useCallback(async (word: string, difficulty: WordDifficulty) => {
        const activeRoom = roomRef.current;
        const normalizedWord = word.toUpperCase();

        playSound('pop');

        setLocalUsedWords(prev => new Set(prev).add(normalizedWord));
        const persistedUsedWords = Array.from(new Set([
            ...(activeRoom.used_words ?? []).map(w => w.toUpperCase()),
            normalizedWord,
        ]));

        const effectiveDrawTime = getEffectiveDrawTime(activeRoom.settings || DEFAULT_SETTINGS);
        const turnEndsAt = new Date(Date.now() + effectiveDrawTime * 1000).toISOString();

        await supabase.from('rooms').update({
            current_word: word,
            turn_ends_at: turnEndsAt,
            word_selected_at: new Date().toISOString(),
            used_words: persistedUsedWords,
        }).eq('id', activeRoom.id);

        setShowWordModal(false);

        logger.info(`[${GAME_MODE_CONFIG[gameMode].emoji} ${GAME_MODE_CONFIG[gameMode].name}] Word: "${word}" (${difficulty}) - Draw time: ${effectiveDrawTime}s`, { context: 'game' });
    }, [gameMode, playSound]);

    // Word Selection Modal Lifecycle
    useEffect(() => {
        if (isDrawer && !room.current_word && room.status === 'playing') {
            const wordCount = room.settings?.word_count || DEFAULT_SETTINGS.word_count;
            const t = setTimeout(() => {
                setShowWordModal(true);
                if (wordChoices.length === 0) {
                    const choices = getWordChoices(effectiveUsedWordsRef.current, wordCount);
                    setWordChoices(choices);
                    const selectionTime = getWordSelectionTime(gameMode);
                    setWordSelectionTime(selectionTime);
                    setWordSelectionDeadline(Date.now() + selectionTime * 1000);
                }
            }, 0);
            return () => clearTimeout(t);
        } else {
            const t = setTimeout(() => {
                setShowWordModal(false);
                if (wordChoices.length > 0) {
                    setWordChoices([]);
                }
            }, 0);
            return () => clearTimeout(t);
        }
    }, [isDrawer, room.current_word, room.status, room.settings?.word_count, gameMode, wordChoices.length]);

    // Play "your turn" sound when it's drawer's turn
    useEffect(() => {
        if (showWordModal) {
            playSound('yourTurn');
        }
    }, [showWordModal, playSound]);

    // Word selection countdown timer
    useEffect(() => {
        if (!showWordModal) return;

        const timer = setInterval(() => {
            if (wordSelectionDeadline) {
                const left = Math.ceil((wordSelectionDeadline - Date.now()) / 1000);
                setWordSelectionTime(Math.max(0, left));

                if (left <= 0 && wordChoices.length > 0) {
                    selectWord(wordChoices[0].word, wordChoices[0].difficulty);
                }
            }
        }, 1000);

        return () => clearInterval(timer);
    }, [showWordModal, wordChoices, wordSelectionDeadline, selectWord]);

    // HOST WATCHDOG: Handle Drawer Disconnect during Word Selection
    useEffect(() => {
        if (!isHost || room.current_word || room.status !== 'playing') {
            return;
        }

        const timeout = setTimeout(async () => {
            const { data: currentRoom } = await supabase
                .from('rooms')
                .select('current_word, used_words')
                .eq('id', room.id)
                .single();

            if (currentRoom?.current_word) return;

            const currentDrawer = playersRef.current.find(p => p.turn_order === room.current_drawer_index);

            if (currentDrawer && !currentDrawer.is_connected) {
                logger.warn(`Drawer ${currentDrawer.display_name} is offline during selection. Host skipping turn.`, { context: 'game' });
                await nextTurn();
                return;
            }

            logger.warn('Word selection timed out (Drawer online but timed out). Host forcing selection.', { context: 'game' });

            const existingUsed = new Set((currentRoom?.used_words ?? room.used_words ?? []).map((w: string) => w.toUpperCase()));
            const unusedBackups = BACKUP_WORDS.filter(w => !existingUsed.has(w));
            const pool = unusedBackups.length > 0 ? unusedBackups : BACKUP_WORDS;
            const randomWord = pool[Math.floor(Math.random() * pool.length)];
            const persistedUsedWords = Array.from(new Set([...existingUsed, randomWord]));

            const effectiveDrawTime = getEffectiveDrawTime(room.settings || DEFAULT_SETTINGS);
            const turnEndsAt = new Date(Date.now() + effectiveDrawTime * 1000).toISOString();

            await supabase.from('rooms').update({
                current_word: randomWord,
                turn_ends_at: turnEndsAt,
                word_selected_at: new Date().toISOString(),
                used_words: persistedUsedWords,
            }).eq('id', room.id);
        }, 15000);

        return () => clearTimeout(timeout);
    }, [isHost, room.current_word, room.status, room.id, room.settings, room.current_drawer_index, room.used_words, nextTurn]);

    // Check if already guessed this round logic (Persistence)
    useEffect(() => {
        const checkExistingGuess = async () => {
            if (room.current_word && room.word_selected_at && currentPlayerId && !isDrawer && !hasGuessedCorrectly) {
                const { data } = await supabase
                    .from('guesses')
                    .select('id')
                    .eq('room_id', room.id)
                    .eq('player_id', currentPlayerId)
                    .eq('is_correct', true)
                    .gte('guessed_at', room.word_selected_at)
                    .maybeSingle();

                if (data) {
                    setHasGuessedCorrectly(true);
                    setCorrectGuessers(prev => new Set(prev).add(currentPlayerId));
                }
            }
        };
        checkExistingGuess();
    }, [room.id, room.current_word, room.word_selected_at, currentPlayerId, isDrawer, hasGuessedCorrectly]);

    // Clear state when a new turn starts
    const lastTurnWordSelectedAt = useRef<string | null>(null);
    useEffect(() => {
        if (room.word_selected_at && room.word_selected_at !== lastTurnWordSelectedAt.current) {
            const t = setTimeout(() => {
                setMessages([]);
                setHasGuessedCorrectly(false);
                setCorrectGuessers(new Set());
                setRevealedLetters(new Set());
                setCloseMatchNotice(null);
            }, 0);
            lastTurnWordSelectedAt.current = room.word_selected_at || null;
            return () => clearTimeout(t);
        }
        lastTurnWordSelectedAt.current = room.word_selected_at || null;
    }, [room.word_selected_at]);

    // Canvas Snapshot Request / Snapshot Sync for late joiners and reconnectors on room_draw:${roomId}
    useEffect(() => {
        if (!room.id) return;

        const drawChannel = supabase.channel(`room_draw:${room.id}`);
        if (attachedDrawChannelRef.current !== drawChannel) {
            attachedDrawChannelRef.current = drawChannel;
            drawChannel.on('broadcast', { event: 'snapshot_request' }, () => {
                if (!isDrawerRef.current) return;
                const activeRoom = roomRef.current;
                if (activeRoom.status !== 'playing' || !activeRoom.current_word) return;

                const canvasEl = canvasContainerRef.current?.querySelector('canvas');
                if (!canvasEl) return;

                const dataUrl = canvasEl.toDataURL('image/png', 0.8);
                drawChannel.send({
                    type: 'broadcast',
                    event: 'stroke',
                    payload: { tool: 'snapshot', dataUrl }
                });
            });
        }
    }, [room.id]);

    const prevConnectedRef = useRef<boolean>(currentPlayer?.is_connected ?? true);
    const hasRequestedInitialSnapshotRef = useRef<boolean>(false);
    useEffect(() => {
        const isConnected = currentPlayer?.is_connected ?? true;
        const justReconnected = !prevConnectedRef.current && isConnected;
        prevConnectedRef.current = isConnected;

        if (isDrawer || room.status !== 'playing' || !room.current_word) {
            return;
        }

        if (!hasRequestedInitialSnapshotRef.current || justReconnected) {
            hasRequestedInitialSnapshotRef.current = true;
            const requestTimer = setTimeout(() => {
                supabase.channel(`room_draw:${room.id}`).send({
                    type: 'broadcast',
                    event: 'snapshot_request',
                    payload: { requesterId: currentPlayerId }
                });
            }, 500);

            return () => clearTimeout(requestTimer);
        }
    }, [room.id, room.status, room.current_word, isDrawer, currentPlayer?.is_connected, currentPlayerId]);

    useEffect(() => {
        return () => {
            if (closeMatchTimeoutRef.current) {
                clearTimeout(closeMatchTimeoutRef.current);
            }
        };
    }, []);

    const sendGuess = async (e: React.FormEvent) => {
        e.preventDefault();
        if (currentPlayer?.is_spectator || isDrawer) return;
        const trimmedGuess = guess.trim();
        if (!trimmedGuess || hasGuessedCorrectly) return;

        setGuess('');

        const { data, error } = await supabase.rpc('submit_guess', {
            p_room_id: room.id,
            p_player_id: currentPlayerId,
            p_guess_text: trimmedGuess,
        });

        if (error) {
            logger.error('Submit guess error', { context: 'game', data: error });
            return;
        }

        const result = data as { is_correct?: boolean; points_awarded?: number; close_match?: boolean } | null;

        if (result?.is_correct) {
            setHasGuessedCorrectly(true);
            setCloseMatchNotice(null);
            setCorrectGuessers(prev => new Set(prev).add(currentPlayerId));
            playSound('correct');

            setTimeout(() => checkAndEndTurnIfAllGuessedRef.current(), 100);
        } else if (result?.close_match) {
            playSound('pop');
            setCloseMatchNotice(`"${trimmedGuess}" is close!`);
            if (closeMatchTimeoutRef.current) {
                clearTimeout(closeMatchTimeoutRef.current);
            }
            closeMatchTimeoutRef.current = setTimeout(() => {
                setCloseMatchNotice(null);
            }, 2500);

            setMessages(prev => [
                ...prev.slice(-19),
                {
                    id: `close-${Date.now()}`,
                    player_id: currentPlayerId,
                    name: '🔥 Close!',
                    guess_text: `"${trimmedGuess}" is very close!`,
                    is_correct: false,
                    points_awarded: 0,
                    guessed_at: new Date().toISOString(),
                }
            ]);
        } else {
            playSound('wrong');
        }
    };

    // Chat subscription
    useEffect(() => {
        const channel = supabase.channel(`room_chat:${room.id}`)
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'guesses', filter: `room_id=eq.${room.id}` },
                (payload) => {
                    const newGuess = payload.new as Guess;
                    const player = playersRef.current.find(p => p.id === newGuess.player_id);
                    if (newGuess.is_correct) {
                        setCorrectGuessers(prev => new Set(prev).add(newGuess.player_id));
                    }
                    setMessages(prev => {
                        if (newGuess.id && prev.some(m => m.id === newGuess.id)) return prev;
                        return [...prev.slice(-19), { ...newGuess, name: player?.display_name }];
                    });
                })
            .subscribe();

        return () => { supabase.removeChannel(channel); };
    }, [room.id]);

    // Helper for scroll
    const chatRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (chatRef.current) {
            chatRef.current.scrollTop = chatRef.current.scrollHeight;
        }
    }, [messages]);

    const [isChatOpen, setIsChatOpen] = useState(false);

    // Record stats when game finishes
    useEffect(() => {
        if (room.status === 'finished' && !hasRecordedStats && currentPlayer) {
            const winner = [...players].sort((a, b) => b.score - a.score)[0];
            const isWinner = Boolean(winner && winner.id === currentPlayer.id);

            const t = setTimeout(() => {
                recordGame(currentPlayer.score, isWinner);
                setHasRecordedStats(true);
                logger.info('Game stats recorded', { context: 'player' });
            }, 0);
            return () => clearTimeout(t);
        } else if (room.status === 'playing' && hasRecordedStats) {
            const t = setTimeout(() => setHasRecordedStats(false), 0);
            return () => clearTimeout(t);
        }
    }, [room.status, hasRecordedStats, currentPlayer, players, recordGame]);

    if (room.status === 'finished') {
        const winner = [...players].sort((a, b) => b.score - a.score)[0];

        const resetGame = async () => {
            if (!isHost) return;

            setLocalUsedWords(new Set());

            await supabase.from('rooms').update({
                status: 'waiting',
                current_round: 1,
                current_drawer_index: 0,
                current_word: null,
                turn_ends_at: null,
                word_selected_at: null,
                used_words: [],
            }).eq('id', room.id);

            await supabase.from('players').update({
                score: 0
            }).eq('room_id', room.id);
        };

        return (
            <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-paper pattern-grid-lg">
                <div className="w-full max-w-md bg-white border-4 border-black shadow-[8px_8px_0px_rgba(0,0,0,1)] p-6 md:p-10 text-center animate-in fade-in zoom-in duration-300 rounded-xl relative">
                    <div className="absolute -top-6 -left-6 text-4xl animate-bounce-slow" style={{ animationDelay: '0s' }}>🎈</div>
                    <div className="absolute -top-6 -right-6 text-4xl animate-bounce-slow" style={{ animationDelay: '0.5s' }}>🎈</div>

                    <h1 className="text-3xl md:text-5xl font-black mb-6 uppercase tracking-wider transform -rotate-1">
                        Game Over!
                    </h1>

                    <div className="flex flex-col items-center mb-8">
                        <div className="relative mb-4">
                            <div className="w-24 h-24 md:w-32 md:h-32 rounded-full border-4 border-black overflow-hidden bg-white shadow-md">
                                {winner && (
                                    <img
                                        src={generateAvatarSvg(winner.avatar?.style && winner.avatar?.seed ? { style: winner.avatar.style, seed: winner.avatar.seed } : defaultAvatarConfig())}
                                        alt={winner.display_name}
                                        className="w-full h-full object-cover"
                                    />
                                )}
                            </div>
                            <div className="absolute -top-8 left-1/2 -translate-x-1/2 text-5xl md:text-6xl filter drop-shadow-md animate-bounce">
                                👑
                            </div>
                        </div>

                        <div className="text-xl md:text-2xl font-bold mb-1">Winner</div>
                        <div className="text-2xl md:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-yellow-400 to-orange-500 mb-2">
                            {winner?.display_name || 'Nobody?'}
                        </div>
                        <div className="text-lg md:text-xl font-bold bg-black text-white px-4 py-1 rounded-full transform rotate-1">
                            {winner?.score} points
                        </div>
                    </div>

                    <div className="flex flex-col gap-3">
                        {isHost ? (
                            <button
                                onClick={resetGame}
                                className="w-full bg-green-400 hover:bg-green-500 text-black border-2 border-black font-bold text-lg py-3 px-6 rounded-lg shadow-[4px_4px_0px_rgba(0,0,0,1)] active:translate-y-1 active:shadow-none transition-all uppercase tracking-wide"
                            >
                                Play Again 🔄
                            </button>
                        ) : (
                            <div className="text-gray-500 font-bold mb-2 animate-pulse">
                                Waiting for host to restart...
                            </div>
                        )}

                        <Link
                            href="/"
                            className="block w-full bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black font-bold text-lg py-3 px-6 rounded-lg shadow-[4px_4px_0px_rgba(0,0,0,1)] active:translate-y-1 active:shadow-none transition-all uppercase tracking-wide"
                        >
                            New Game 🏠
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    // Next up calculator
    const nextDrawer = players.find(p => p.turn_order === (room.current_drawer_index + 1) % Math.max(1, players.length));

    return (
        <div className="fixed inset-0 overflow-hidden flex flex-col bg-gray-50 md:static md:h-screen md:max-w-[1400px] md:mx-auto md:p-4">

            {/* Top Bar */}
            <GameHeader
                currentRound={room.current_round}
                maxRounds={room.max_rounds}
                currentWord={room.current_word}
                timeLeft={timeLeft}
                isDrawer={isDrawer}
                hasGuessedCorrectly={hasGuessedCorrectly}
                showScoreboard={showScoreboard}
                revealedLetters={revealedLetters}
                gameMode={gameMode}
                relaySegment={currentRelaySegment}
                drawerName={safestDrawer?.display_name}
                isChoosingWord={showWordModal}
            >
                <GlobalControls
                    onLeaveRoom={async () => {
                        await supabase.from('players').delete().eq('id', currentPlayerId);
                        localStorage.removeItem(`player_id_${room.id}`);
                        router.push('/');
                    }}
                    isHost={isHost}
                    className="!gap-0"
                />
            </GameHeader>

            <div className="flex flex-col md:flex-row gap-0 md:gap-4 flex-1 min-h-0 relative">

                {/* Players List */}
                <div className="w-full shrink-0 h-16 border-b-2 border-black flex flex-row gap-2 overflow-x-auto items-center px-2 bg-white md:sketchy-border md:border-0 md:w-52 md:flex-col md:h-auto md:overflow-y-auto md:p-2">
                    {players.map(p => {
                        const avatarConfig = (p.avatar?.style && p.avatar?.seed)
                            ? { style: p.avatar.style, seed: p.avatar.seed }
                            : defaultAvatarConfig();

                        const maxScore = Math.max(...players.map(pl => pl.score));
                        const isLeader = p.score > 0 && p.score === maxScore;

                        return (
                            <div key={p.id} className={`
                                flex-shrink-0 flex items-center gap-2 p-1 border-2 transition-all relative
                                ${safestDrawer && p.id === safestDrawer.id ? 'border-blue-500 bg-blue-50 shadow-md' : 'border-black bg-white shadow-sm'}
                                ${!p.is_connected ? 'opacity-50 grayscale' : ''}
                                rounded-md md:sketchy-border md:rounded-none md:p-2 md:w-full
                            `}>
                                <div className="relative w-8 h-8 md:w-10 md:h-10 shrink-0">
                                    <div className="w-full h-full rounded-full overflow-hidden border border-black bg-gray-100">
                                        <img src={generateAvatarSvg(avatarConfig, 40)} alt={p.display_name} className="w-full h-full" />
                                    </div>
                                    {!p.is_connected && (
                                        <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-gray-500 rounded-full border border-white" title="Offline" />
                                    )}
                                    {p.is_connected && (
                                        <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-green-500 rounded-full border border-white" title="Online" />
                                    )}
                                    {isLeader && (
                                        <div className="absolute -top-2 -left-1 text-xs md:text-sm animate-bounce z-10">👑</div>
                                    )}
                                    {p.is_spectator && (
                                        <div className="absolute top-0 right-0 w-full h-full bg-black/30 rounded-full flex items-center justify-center backdrop-blur-[1px]" title="Spectator Mode">
                                            <div className="text-white drop-shadow-md text-lg">👀</div>
                                        </div>
                                    )}
                                    {p.is_host && (
                                        <div
                                            className="absolute -bottom-2 left-1/2 transform -translate-x-1/2 text-[10px] md:text-xs bg-black text-white border border-white px-1.5 py-0.5 rounded-full shadow-sm font-bold tracking-wider leading-none z-10"
                                            title="Host"
                                        >
                                            HOST
                                        </div>
                                    )}
                                </div>
                                <div className="min-w-0 max-w-[80px] md:max-w-none md:flex-1">
                                    <div className="truncate text-xs md:text-sm font-bold leading-tight">{p.display_name}</div>
                                    <div className="text-[10px] md:text-xs text-gray-500 font-bold leading-tight">{p.score} pts</div>
                                </div>
                                {safestDrawer && p.id === safestDrawer.id && <span className="text-sm md:text-xl">✏️</span>}
                                {correctGuessers.has(p.id) && <span className="text-green-500 font-bold text-sm md:text-xl">✓</span>}
                            </div>
                        );
                    })}
                </div>

                {/* Main: Canvas */}
                <div className="flex-1 relative bg-paper overflow-hidden flex flex-col items-center justify-start pt-2 px-0 md:justify-center md:pt-0 md:px-0 md:sketchy-border md:bg-gray-100">
                    <div ref={canvasContainerRef} className="w-full flex justify-center pt-2 px-4 md:pt-0 md:px-0">
                        <Canvas
                            roomId={room.id}
                            isDrawer={isDrawer}
                            currentPlayerId={currentPlayerId}
                            width={800}
                            height={800}
                            wordSelectedAt={room.word_selected_at}
                            artistName={safestDrawer?.display_name}
                            correctGuessCount={correctGuessers.size}
                            totalGuessersCount={Math.max(0, players.length - 1)}
                            timeLeft={timeLeft}
                        />
                    </div>

                    {/* Close-match toast banner */}
                    {closeMatchNotice && (
                        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-amber-300 text-black border-2 border-black px-4 py-1.5 rounded-full font-bold text-sm shadow-[3px_3px_0px_rgba(0,0,0,1)] animate-bounce pointer-events-none">
                            🔥 Close! {closeMatchNotice}
                        </div>
                    )}

                    {/* Mobile: Floating Guess Stream */}
                    <div className="flex-1 w-full relative min-h-0 md:hidden pointer-events-none z-10">
                        <FloatingGuessStream
                            messages={messages}
                            currentUserDisplayName={currentPlayer?.display_name}
                            className="absolute inset-0 pb-14"
                        />
                    </div>

                    {/* Word Selection Modal */}
                    {showWordModal && (
                        <WordSelector
                            words={wordChoices}
                            timeLeft={wordSelectionTime}
                            onSelectWord={selectWord}
                        />
                    )}

                    {/* Scoreboard Overlay */}
                    {showScoreboard && (
                        <ScoreboardOverlay
                            players={players}
                            word={room.current_word || "???"}
                            nextDrawerName={nextDrawer?.display_name || "Next Player"}
                            timeLeft={15}
                            isHost={isHost || false}
                            isGameOver={false}
                            onContinue={async () => {
                                if (isHost) {
                                    await nextTurn();
                                }
                            }}
                        />
                    )}

                    {/* Idle Warning Overlay */}
                    {showIdleWarning && (
                        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 animate-fade-in">
                            <div className="bg-white sketchy-border p-6 max-w-sm w-full text-center shadow-2xl mx-4">
                                <div className="text-5xl mb-3 animate-bounce">⏰</div>
                                <h2 className="text-2xl font-bold mb-2 font-display text-orange-600">Are you still there?</h2>
                                <p className="text-gray-600 mb-4">You&apos;ll be removed for inactivity in 1 minute</p>
                                <button
                                    onClick={resetActivity}
                                    className="doodle-button w-full text-lg py-3 bg-green-400 hover:bg-green-500 border-2 border-black font-bold shadow-[4px_4px_0px_rgba(0,0,0,1)] active:translate-y-1 active:shadow-none transition-all"
                                >
                                    I&apos;m still here! 👋
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Chat */}
                <ChatPanel
                    messages={messages}
                    isDrawer={isDrawer}
                    isSpectator={currentPlayer?.is_spectator}
                    guess={guess}
                    onGuessChange={setGuess}
                    onSubmitGuess={sendGuess}
                    isOpen={isChatOpen}
                    onToggle={() => setIsChatOpen(!isChatOpen)}
                />
            </div>
        </div>
    );
}
