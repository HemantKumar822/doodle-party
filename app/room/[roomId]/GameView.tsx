'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Clock, Crown, Home, MessageCircle, Play, RotateCcw, Trophy, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Room, Player, Guess, GameStatus } from '@/app/_types/game';
import {
    BACKUP_WORDS,
    CANVAS_CONFIG,
    DEFAULT_SETTINGS,
    GAME_LIMITS,
    GAME_TIMERS,
} from '@/app/_config/gameConfig';
import { useSoundManager } from '@/app/_contexts/AudioContext';
import { getWordChoices, WordChoice } from '@/app/_lib/wordSelector';
import { WordDifficulty } from '@/app/_data/words';
import Canvas from '@/app/_components/game/Canvas';
import GameHeader from '@/app/_components/game/GameHeader';
import PlayerList from '@/app/_components/game/PlayerList';
import WordSelector from '@/app/_components/game/WordSelector';
import ChatPanel from '@/app/_components/game/ChatPanel';
import FloatingGuessStream from '@/app/_components/game/FloatingGuessStream';
import ScoreboardOverlay from './ScoreboardOverlay';
import GlobalControls from '@/app/_components/GlobalControls';
import PlayerAvatar from '@/app/_components/ui/PlayerAvatar';
import Button from '@/app/_components/ui/Button';
import logger from '@/app/_lib/logger';
import {
    GAME_MODE_CONFIG,
    getEffectiveDrawTime,
    getScoreboardDuration,
    getWordSelectionTime,
    shouldShowHints,
    isRelayMode,
    getRelayDrawerIndex,
    getRelayDrawerId,
    resolveNextDrawer,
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

export default function GameView({ room, players, currentPlayerId }: GameViewProps) {
    const router = useRouter();
    const { recordGame, getStats } = usePlayerStats();
    const [hasRecordedStats, setHasRecordedStats] = useState(false);
    const [timeLeft, setTimeLeft] = useState(0);
    const [endedTurnAt, setEndedTurnAt] = useState<string | null>(null);
    const [roundDoodleDataUrl, setRoundDoodleDataUrl] = useState<string | null>(null);
    const [turnStartScores, setTurnStartScores] = useState<Record<string, number>>({});
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [guess, setGuess] = useState('');
    const [closeMatchNotice, setCloseMatchNotice] = useState<string | null>(null);
    const [showWordModal, setShowWordModal] = useState(false);
    const [hasGuessedCorrectly, setHasGuessedCorrectly] = useState(false);
    const [wordChoices, setWordChoices] = useState<WordChoice[]>([]);
    const [wordSelectionTime, setWordSelectionTime] = useState(() =>
        getWordSelectionTime(room.settings?.game_mode || 'classic')
    );
    const [wordSelectionDeadline, setWordSelectionDeadline] = useState<number | null>(null);
    const [correctGuessers, setCorrectGuessers] = useState<Set<string>>(new Set());
    const [localUsedWords, setLocalUsedWords] = useState<Set<string>>(new Set());

    // Word Hints - revealed letter positions
    const [revealedLetters, setRevealedLetters] = useState<Set<number>>(new Set());

    // Relay mode tracking
    const [relaySegment, setRelaySegment] = useState(0);
    const [showBatonPassed, setShowBatonPassed] = useState(false);

    // Idle timeout detection (3 minutes)
    const lastActivityRef = useRef<number>(0);
    const [showIdleWarning, setShowIdleWarning] = useState(false);

    // Sound effects
    const { play: playSound } = useSoundManager();

    // Refs for stable callbacks and draw snapshot sync
    const canvasContainerRef = useRef<HTMLDivElement>(null);
    const attachedDrawChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
    const turnEndPlayedForRef = useRef<string | null>(null);
    const capturedTurnEndRef = useRef<string | null>(null);
    const closeMatchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const currentPlayer = players.find(p => p.id === currentPlayerId);
    const eligiblePlayers = players.filter(p => p.is_connected && !p.is_spectator);
    const baseDrawer =
        eligiblePlayers.find(p => p.turn_order === room.current_drawer_index) ??
        players.find(p => p.turn_order === room.current_drawer_index);
    const safestBaseDrawer =
        baseDrawer || (eligiblePlayers.length > 0 && room.current_drawer_index === 0 ? eligiblePlayers[0] : null);

    // Relay mode: Rotate drawer based on current relay segment
    const gameMode = room.settings?.game_mode || 'classic';
    const currentRelaySegment = isRelayMode(gameMode)
        ? getRelayDrawerIndex(room.settings, room.word_selected_at, room.turn_ends_at)
        : 0;

    // Get the actual drawer (considering relay rotation over eligible connected non-spectator players)
    const relayDrawerId = isRelayMode(gameMode) && safestBaseDrawer
        ? getRelayDrawerId(players, room.current_drawer_index, currentRelaySegment)
        : safestBaseDrawer?.id;
    const safestDrawer = players.find(p => p.id === relayDrawerId) || safestBaseDrawer;

    const isDrawer = currentPlayer?.id === safestDrawer?.id;
    const isBaseDrawer = currentPlayer?.id === safestBaseDrawer?.id;
    const isHost = currentPlayer?.is_host;
    const activeGuesserCount = eligiblePlayers.filter(
        p => p.id !== safestBaseDrawer?.id && p.id !== safestDrawer?.id
    ).length;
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
    const isHostRef = useRef<boolean>(Boolean(isHost));
    const endedTurnAtRef = useRef<string | null>(endedTurnAt);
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
        isHostRef.current = Boolean(isHost);
    }, [isHost]);

    useEffect(() => {
        endedTurnAtRef.current = endedTurnAt;
    }, [endedTurnAt]);

    useEffect(() => {
        roomRef.current = room;
    }, [room]);

    // Reset activity timer on user actions
    const resetActivity = useCallback(() => {
        lastActivityRef.current = Date.now();
        setShowIdleWarning(prev => (prev ? false : prev));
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

            if (idleTime >= GAME_TIMERS.IDLE_KICK_MS) {
                logger.warn('Player kicked for inactivity', { context: 'player' });
                supabase.from('players').delete().eq('id', currentPlayerId).then(() => {
                    localStorage.removeItem(`player_id_${room.id}`);
                    window.location.href = '/?reason=idle';
                });
            } else if (idleTime >= GAME_TIMERS.IDLE_WARNING_MS) {
                setShowIdleWarning(true);
            }
        }, GAME_TIMERS.IDLE_CHECK_INTERVAL_MS);

        return () => {
            window.removeEventListener('mousemove', handleActivity);
            window.removeEventListener('keydown', handleActivity);
            window.removeEventListener('touchstart', handleActivity);
            window.removeEventListener('click', handleActivity);
            clearInterval(idleCheck);
        };
    }, [currentPlayerId, room.id, resetActivity]);

    // Track relay segment changes & show Baton Passed banner
    useEffect(() => {
        if (isRelayMode(gameMode) && currentRelaySegment !== relaySegment) {
            const t = setTimeout(() => {
                setRelaySegment(currentRelaySegment);
                playSound(currentRelaySegment > 0 ? 'batonPass' : 'yourTurn');
                if (currentRelaySegment > 0) {
                    setShowBatonPassed(true);
                }
            }, 0);
            return () => clearTimeout(t);
        }
    }, [currentRelaySegment, relaySegment, gameMode, playSound]);

    useEffect(() => {
        if (!showBatonPassed) return;
        const t = setTimeout(() => setShowBatonPassed(false), 2500);
        return () => clearTimeout(t);
    }, [showBatonPassed]);

    // Capture #doodle-canvas before turn reset
    const captureRoundDoodle = useCallback((turnEndsAt: string) => {
        if (capturedTurnEndRef.current === turnEndsAt) return;
        capturedTurnEndRef.current = turnEndsAt;
        const canvasEl = document.querySelector<HTMLCanvasElement>('#doodle-canvas')
            || canvasContainerRef.current?.querySelector('canvas');
        if (canvasEl) {
            try {
                setRoundDoodleDataUrl(canvasEl.toDataURL('image/png'));
            } catch {
                setRoundDoodleDataUrl(null);
            }
        }
    }, []);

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
        const HINT_INTERVAL = GAME_TIMERS.HINT_INTERVAL_SECONDS;

        const tick = () => {
            const now = Date.now();
            const left = Math.max(0, Math.ceil((end - now) / 1000));
            setTimeLeft(left);

            if (now >= end || (room.current_word && left === 0)) {
                captureRoundDoodle(turnEndsAt);
                setEndedTurnAt(turnEndsAt);
                if (turnEndPlayedForRef.current !== turnEndsAt) {
                    turnEndPlayedForRef.current = turnEndsAt;
                    playSound('turnEnd');
                }
                return;
            }

            // Sound effects for timer
            if (left > 0 && left <= GAME_TIMERS.TIMER_FAST_TICK_THRESHOLD_SECONDS) {
                playSound('tickFast');
            } else if (
                left > GAME_TIMERS.TIMER_FAST_TICK_THRESHOLD_SECONDS &&
                left <= GAME_TIMERS.TIMER_WARN_THRESHOLD_SECONDS &&
                left % 2 === 0
            ) {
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
    }, [room.turn_ends_at, room.settings, room.current_word, gameMode, playSound, captureRoundDoodle]);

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
            }, GAME_TIMERS.DRAWER_DISCONNECT_GRACE_MS);

            return () => clearTimeout(timeoutId);
        }
    }, [isHost, room.turn_ends_at, room.id, players, room.current_drawer_index]);

    // Extracted "All Guessed" Check - event-driven on guesses INSERT and player disconnect/leave
    const checkAllGuessedInFlightRef = useRef(false);
    const pendingAllGuessedRecheckRef = useRef(false);
    const endedEarlyForWordRef = useRef<string | null>(null);

    const checkAndEndTurnIfAllGuessed = useCallback(async () => {
        if (!isHostRef.current) return;
        const activeRoom = roomRef.current;
        if (!activeRoom.turn_ends_at || !activeRoom.current_word || !activeRoom.word_selected_at) {
            return;
        }

        if (endedEarlyForWordRef.current === activeRoom.word_selected_at) {
            return;
        }

        const end = new Date(activeRoom.turn_ends_at).getTime();
        if (Date.now() >= end) {
            return;
        }

        const activeMode = activeRoom.settings?.game_mode || 'classic';
        const connectedPlayers = playersRef.current.filter(p => p.is_connected && !p.is_spectator);
        const baseDrawerObj =
            connectedPlayers.find(p => p.turn_order === activeRoom.current_drawer_index) ??
            playersRef.current.find(p => p.turn_order === activeRoom.current_drawer_index) ??
            (connectedPlayers.length > 0 && activeRoom.current_drawer_index === 0 ? connectedPlayers[0] : undefined);
        const activeRelaySegment = isRelayMode(activeMode)
            ? getRelayDrawerIndex(activeRoom.settings, activeRoom.word_selected_at, activeRoom.turn_ends_at)
            : 0;
        const activeDrawerId = isRelayMode(activeMode) && baseDrawerObj
            ? getRelayDrawerId(connectedPlayers, activeRoom.current_drawer_index, activeRelaySegment)
            : baseDrawerObj?.id;

        // Match submit_guess: exclude offline players, spectators, base drawer, and active relay drawer
        const guesserIds = connectedPlayers
            .filter(p => p.id !== baseDrawerObj?.id && p.id !== activeDrawerId)
            .map(p => p.id);

        if (guesserIds.length === 0) {
            return;
        }

        if (checkAllGuessedInFlightRef.current) {
            pendingAllGuessedRecheckRef.current = true;
            return;
        }

        checkAllGuessedInFlightRef.current = true;
        try {
            const { data: guesses, error: guessesError } = await supabase
                .from('guesses')
                .select('player_id')
                .eq('room_id', activeRoom.id)
                .eq('is_correct', true)
                .gte('guessed_at', activeRoom.word_selected_at);

            if (guessesError) {
                logger.error('Failed to check guesses for early turn end', { context: 'game', data: guessesError });
                return;
            }

            const successfulGuesserIds = new Set(guesses?.map(g => g.player_id) || []);
            const allGuessed = guesserIds.every(id => successfulGuesserIds.has(id));

            if (allGuessed && roomRef.current.word_selected_at === activeRoom.word_selected_at) {
                endedEarlyForWordRef.current = activeRoom.word_selected_at;
                logger.info('Everyone guessed! Ending turn early.', { context: 'game' });
                const { error: updateError } = await supabase.from('rooms').update({
                    turn_ends_at: new Date().toISOString()
                }).eq('id', activeRoom.id);

                if (updateError) {
                    endedEarlyForWordRef.current = null;
                    logger.error('Failed to end turn early', { context: 'game', data: updateError });
                }
            }
        } finally {
            checkAllGuessedInFlightRef.current = false;
            if (pendingAllGuessedRecheckRef.current) {
                pendingAllGuessedRecheckRef.current = false;
                void checkAndEndTurnIfAllGuessedRef.current();
            }
        }
    }, []);

    const checkAndEndTurnIfAllGuessedRef = useRef(checkAndEndTurnIfAllGuessed);
    useEffect(() => {
        checkAndEndTurnIfAllGuessedRef.current = checkAndEndTurnIfAllGuessed;
    }, [checkAndEndTurnIfAllGuessed]);

    // Event-driven "All Guessed" re-check when an active player disconnects or leaves mid-turn
    const prevActivePlayerIdsRef = useRef<Set<string>>(new Set());
    const activePlayerIdsKey = useMemo(
        () =>
            players
                .filter(p => p.is_connected && !p.is_spectator)
                .map(p => p.id)
                .sort()
                .join(','),
        [players]
    );

    useEffect(() => {
        const currentIds = new Set(activePlayerIdsKey ? activePlayerIdsKey.split(',') : []);
        const prevIds = prevActivePlayerIdsRef.current;
        let someoneLeftOrDisconnected = false;

        for (const id of prevIds) {
            if (!currentIds.has(id)) {
                someoneLeftOrDisconnected = true;
                break;
            }
        }
        prevActivePlayerIdsRef.current = currentIds;

        if (
            someoneLeftOrDisconnected &&
            isHost &&
            room.status === 'playing' &&
            room.current_word &&
            room.word_selected_at &&
            room.turn_ends_at
        ) {
            void checkAndEndTurnIfAllGuessedRef.current();
        }
    }, [activePlayerIdsKey, isHost, room.status, room.current_word, room.word_selected_at, room.turn_ends_at]);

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

    const turnAdvanceInFlightRef = useRef(false);
    const advancedTurnForRef = useRef<string | null>(null);

    const advanceTurnSafely = useCallback(async (turnEndsAt: string) => {
        if (!isHostRef.current) return;
        if (turnAdvanceInFlightRef.current || advancedTurnForRef.current === turnEndsAt) {
            return;
        }

        turnAdvanceInFlightRef.current = true;
        advancedTurnForRef.current = turnEndsAt;
        try {
            await nextTurn();
        } catch (err) {
            if (advancedTurnForRef.current === turnEndsAt) {
                advancedTurnForRef.current = null;
            }
            logger.error('Failed to advance turn', { context: 'game', data: err });
        } finally {
            turnAdvanceInFlightRef.current = false;
        }
    }, [nextTurn]);

    // Host Turn-End Timer Watchdog (off main thread so backgrounded tabs don't stall turn end)
    useEffect(() => {
        if (!isHost || room.status !== 'playing') return;

        const worker = new Worker('/worker.js');

        worker.onmessage = (e) => {
            if (e.data !== 'tick') return;
            const activeRoom = roomRef.current;
            if (activeRoom.status !== 'playing' || !activeRoom.turn_ends_at) return;

            const turnEndsAt = activeRoom.turn_ends_at;
            const end = new Date(turnEndsAt).getTime();
            const now = Date.now();

            if (now >= end) {
                if (endedTurnAtRef.current !== turnEndsAt) {
                    captureRoundDoodle(turnEndsAt);
                    setEndedTurnAt(turnEndsAt);
                    if (turnEndPlayedForRef.current !== turnEndsAt) {
                        turnEndPlayedForRef.current = turnEndsAt;
                        playSound('turnEnd');
                    }
                }

                const scoreboardDeadline = end + (getScoreboardDuration(gameMode) + 1) * 1000;
                if (now >= scoreboardDeadline) {
                    void advanceTurnSafely(turnEndsAt);
                }
            }
        };

        worker.postMessage('start');

        return () => {
            worker.postMessage('stop');
            worker.terminate();
        };
    }, [isHost, room.status, playSound, advanceTurnSafely, gameMode, captureRoundDoodle]);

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
        }, GAME_TIMERS.WORD_SELECTION_WATCHDOG_MS);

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

    // Clear state & snapshot turn-start scores when a new turn starts
    const lastTurnWordSelectedAt = useRef<string | null>(null);
    useEffect(() => {
        if (room.word_selected_at && room.word_selected_at !== lastTurnWordSelectedAt.current) {
            const t = setTimeout(() => {
                const snapshot: Record<string, number> = {};
                for (const p of playersRef.current) {
                    snapshot[p.id] = p.score;
                }
                setTurnStartScores(snapshot);
                setRoundDoodleDataUrl(null);
                setMessages([]);
                setUnreadChatCount(0);
                setHasGuessedCorrectly(false);
                setCorrectGuessers(new Set());
                setRevealedLetters(new Set());
                setCloseMatchNotice(null);
                setShowBatonPassed(false);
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
            drawChannel.on('broadcast', { event: 'snapshot_request' }, ({ payload }) => {
                if (!isDrawerRef.current) return;
                const targetId = payload?.requesterId;
                if (typeof targetId !== 'string' || targetId.length === 0) return;
                const activeRoom = roomRef.current;
                if (activeRoom.status !== 'playing' || !activeRoom.current_word) return;

                const canvasEl = canvasContainerRef.current?.querySelector('canvas');
                if (!canvasEl) return;

                const dataUrl = canvasEl.toDataURL('image/png', CANVAS_CONFIG.SNAPSHOT_QUALITY);
                drawChannel.send({
                    type: 'broadcast',
                    event: 'stroke',
                    payload: { tool: 'snapshot', dataUrl, targetId }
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
            }, GAME_TIMERS.SNAPSHOT_REQUEST_DELAY_MS);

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
        if (currentPlayer?.is_spectator || isDrawer || isBaseDrawer) return;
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
        } else if (result?.close_match) {
            playSound('pop');
            setCloseMatchNotice(`"${trimmedGuess}" is close!`);
            if (closeMatchTimeoutRef.current) {
                clearTimeout(closeMatchTimeoutRef.current);
            }
            closeMatchTimeoutRef.current = setTimeout(() => {
                setCloseMatchNotice(null);
            }, GAME_TIMERS.CLOSE_MATCH_TOAST_MS);

            setMessages(prev => [
                ...prev.slice(-(GAME_LIMITS.MAX_CHAT_MESSAGES - 1)),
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
                        if (isHostRef.current) {
                            void checkAndEndTurnIfAllGuessedRef.current();
                        }
                    }
                    setMessages(prev => {
                        if (newGuess.id && prev.some(m => m.id === newGuess.id)) return prev;
                        return [...prev.slice(-(GAME_LIMITS.MAX_CHAT_MESSAGES - 1)), { ...newGuess, name: player?.display_name }];
                    });
                    if (!isChatOpenRef.current) {
                        setUnreadChatCount(prev => prev + 1);
                    }
                })
            .subscribe();

        return () => { supabase.removeChannel(channel); };
    }, [room.id]);

    const [isChatOpen, setIsChatOpen] = useState(false);
    const [unreadChatCount, setUnreadChatCount] = useState(0);
    const [tabletTab, setTabletTab] = useState<'chat' | 'players'>('chat');
    const isChatOpenRef = useRef(isChatOpen);
    useEffect(() => {
        isChatOpenRef.current = isChatOpen;
    }, [isChatOpen]);

    const handleToggleChat = useCallback(() => {
        setIsChatOpen(prev => {
            const next = !prev;
            if (next) setUnreadChatCount(0);
            return next;
        });
    }, []);

    const leaveRoom = useCallback(async () => {
        await supabase.from('players').delete().eq('id', currentPlayerId);
        localStorage.removeItem(`player_id_${room.id}`);
        router.push('/');
    }, [currentPlayerId, room.id, router]);

    const roundDeltas = useMemo(() => {
        const deltas: Record<string, number> = {};
        for (const p of players) {
            deltas[p.id] = Math.max(0, p.score - (turnStartScores[p.id] ?? 0));
        }
        return deltas;
    }, [players, turnStartScores]);

    // Record stats when game finishes
    useEffect(() => {
        if (room.status === 'finished' && !hasRecordedStats && currentPlayer) {
            const sortedForWinner = [...players].sort((a, b) => {
                if (b.score !== a.score) return b.score - a.score;
                const orderA = a.turn_order ?? Number.MAX_SAFE_INTEGER;
                const orderB = b.turn_order ?? Number.MAX_SAFE_INTEGER;
                if (orderA !== orderB) return orderA - orderB;
                return a.joined_at.localeCompare(b.joined_at);
            });
            const winner = sortedForWinner[0];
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
        const sortedStandings = [...players].sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            const orderA = a.turn_order ?? Number.MAX_SAFE_INTEGER;
            const orderB = b.turn_order ?? Number.MAX_SAFE_INTEGER;
            if (orderA !== orderB) return orderA - orderB;
            return a.joined_at.localeCompare(b.joined_at);
        });

        const firstPlace = sortedStandings[0];
        const secondPlace = sortedStandings[1];
        const thirdPlace = sortedStandings[2];
        const restPlayers = sortedStandings.slice(3);
        const careerStats = getStats();
        const myScore = currentPlayer?.score ?? 0;
        const margin = firstPlace && secondPlace ? firstPlace.score - secondPlace.score : 0;

        const startRematch = async () => {
            if (!isHost) return;
            setLocalUsedWords(new Set());
            const firstDrawer = [...eligiblePlayers].sort((a, b) => (a.turn_order ?? 0) - (b.turn_order ?? 0))[0];

            await supabase.from('players').update({
                score: 0,
                is_spectator: false,
            }).eq('room_id', room.id);

            await supabase.from('rooms').update({
                status: 'playing',
                current_round: 1,
                current_drawer_index: firstDrawer?.turn_order ?? 0,
                current_word: null,
                turn_ends_at: null,
                word_selected_at: null,
                used_words: [],
                updated_at: new Date().toISOString(),
            }).eq('id', room.id);
        };

        const backToLobby = async () => {
            if (!isHost) return;
            setLocalUsedWords(new Set());

            await supabase.from('players').update({
                score: 0,
            }).eq('room_id', room.id);

            await supabase.from('rooms').update({
                status: 'waiting',
                current_round: 1,
                current_drawer_index: 0,
                current_word: null,
                turn_ends_at: null,
                word_selected_at: null,
                used_words: [],
                updated_at: new Date().toISOString(),
            }).eq('id', room.id);
        };

        const podiumSlots = sortedStandings.length === 2
            ? [
                { player: secondPlace, place: 2, heightClass: 'min-h-[96px] xl:min-h-[124px]', bgClass: 'bg-[#E5E7EB]', label: '2nd' },
                { player: firstPlace, place: 1, heightClass: 'min-h-[120px] xl:min-h-[156px]', bgClass: 'bg-[#FEF9C3]', label: '1st' },
            ]
            : [
                { player: secondPlace, place: 2, heightClass: 'min-h-[96px] xl:min-h-[124px]', bgClass: 'bg-[#E5E7EB]', label: '2nd' },
                { player: firstPlace, place: 1, heightClass: 'min-h-[120px] xl:min-h-[156px]', bgClass: 'bg-[#FEF9C3]', label: '1st' },
                { player: thirdPlace, place: 3, heightClass: 'min-h-[80px] xl:min-h-[104px]', bgClass: 'bg-[#FED7AA]', label: '3rd' },
            ];

        return (
            <div className="flex flex-col items-center justify-center min-h-dvh lg:h-dvh lg:overflow-hidden p-3 sm:p-4 xl:p-6 pt-safe pb-safe">
                <div className="w-full max-w-2xl xl:max-w-3xl sketch-card sketch-shadow-lg bg-paper p-4 sm:p-6 xl:p-8 text-center animate-fade-in">
                    {/* Header */}
                    <div className="mb-4 xl:mb-6">
                        <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-yellow-300 border-2 border-[#2C2C2C] text-[11px] font-heading font-bold uppercase tracking-wider mb-1.5">
                            <Trophy className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>Final Results</span>
                        </div>
                        <h1 className="text-2xl sm:text-3xl xl:text-4xl font-display text-[#2C2C2C]">
                            Winner Podium
                        </h1>
                        {room.current_word && (
                            <p className="text-xs xl:text-sm text-[#666666] mt-0.5">
                                Last word: <span className="font-mono font-bold uppercase text-[#2C2C2C]">{room.current_word}</span>
                            </p>
                        )}
                    </div>

                    {/* 3-Step (or 2-Step) Winner Podium */}
                    <div className={`grid ${sortedStandings.length === 2 ? 'grid-cols-2 max-w-md mx-auto' : 'grid-cols-3'} gap-2.5 sm:gap-4 xl:gap-5 items-end mb-4 xl:mb-6`}>
                        {podiumSlots.map(({ player, place, heightClass, bgClass, label }) => {
                            if (!player) return <div key={place} />;
                            const isFirst = place === 1;
                            return (
                                <div key={player.id} className="flex flex-col items-center">
                                    <div className="relative mb-2">
                                        {isFirst && (
                                            <div className="w-7 h-7 rounded-full bg-yellow-300 border-2 border-[#2C2C2C] flex items-center justify-center mx-auto mb-1">
                                                <Crown className="w-4 h-4 text-[#2C2C2C] stroke-[2.5]" />
                                            </div>
                                        )}
                                        <div
                                            className={`rounded-full border-[3px] border-[#2C2C2C] overflow-hidden bg-paper-warm sketch-shadow-sm ${
                                                isFirst ? 'w-16 h-16 sm:w-20 sm:h-20 xl:w-24 xl:h-24' : 'w-12 h-12 sm:w-16 sm:h-16 xl:w-20 xl:h-20'
                                            }`}
                                        >
                                            <PlayerAvatar
                                                avatar={player.avatar}
                                                fallbackSeed={player.id}
                                                alt={player.display_name}
                                                size={isFirst ? 96 : 80}
                                            />
                                        </div>
                                    </div>

                                    <div className={`w-full rounded-t-2xl border-2 border-[#2C2C2C] sketch-shadow-sm p-2.5 sm:p-3 flex flex-col items-center justify-between ${heightClass} ${bgClass}`}>
                                        <span className="px-2 py-0.5 rounded-full bg-paper border border-[#2C2C2C] font-mono text-[11px] font-bold text-[#2C2C2C]">
                                            {label}
                                        </span>
                                        <div className="w-full my-1">
                                            <div className="font-heading font-bold text-xs sm:text-base text-[#2C2C2C] truncate">
                                                {player.display_name}
                                            </div>
                                            <div className="font-mono font-bold text-xs sm:text-sm text-[#2C2C2C] tabular-nums">
                                                {player.score} pts
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Remaining Players (4th+) */}
                    {restPlayers.length > 0 && (
                        <div className="space-y-1.5 mb-5 text-left">
                            {restPlayers.map((p, idx) => (
                                <div
                                    key={p.id}
                                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-paper-warm border-2 border-[#2C2C2C] text-sm"
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="font-mono font-bold text-xs text-[#666666]">#{idx + 4}</span>
                                        <span className="font-heading font-semibold text-[#2C2C2C] truncate">{p.display_name}</span>
                                    </div>
                                    <span className="font-mono font-bold text-[#2C2C2C] tabular-nums">{p.score} pts</span>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Stat-Backed Awards & Personal Career Delta */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 xl:gap-4 mb-4 xl:mb-6 text-left">
                        <div className="p-3 xl:p-4 rounded-xl bg-[#E5F4FF] border-2 border-[#2C2C2C]">
                            <div className="flex items-center gap-1.5 font-heading font-bold text-xs uppercase tracking-wider text-[#2563EB] mb-1">
                                <Award className="w-4 h-4 stroke-[2.5]" />
                                <span>Match Highlights</span>
                            </div>
                            <div className="text-sm font-heading font-bold text-[#2C2C2C]">
                                {firstPlace ? `${firstPlace.display_name} led with ${firstPlace.score} pts` : 'Match Complete'}
                            </div>
                            <div className="text-xs text-[#4A4A4A] mt-0.5">
                                {secondPlace
                                    ? margin === 0
                                        ? `Tied at the top (${room.max_rounds} rounds)`
                                        : `Won by ${margin} pts • ${room.max_rounds} rounds (${GAME_MODE_CONFIG[gameMode].name})`
                                    : `${room.max_rounds} rounds (${GAME_MODE_CONFIG[gameMode].name})`}
                            </div>
                        </div>

                        <div className="p-3 xl:p-4 rounded-xl bg-[#F0FFE5] border-2 border-[#2C2C2C]">
                            <div className="flex items-center gap-1.5 font-heading font-bold text-xs uppercase tracking-wider text-green-800 mb-1">
                                <Trophy className="w-4 h-4 stroke-[2.5]" />
                                <span>Your Career</span>
                            </div>
                            <div className="flex items-baseline gap-2">
                                <span className="font-mono font-bold text-lg text-[#2C2C2C] tabular-nums">
                                    +{myScore} pts
                                </span>
                                {myScore > 0 && myScore >= careerStats.bestScore && (
                                    <span className="px-2 py-0.5 rounded-full bg-yellow-300 border border-[#2C2C2C] text-[10px] font-heading font-bold">
                                        Personal Best!
                                    </span>
                                )}
                            </div>
                            <div className="text-xs font-mono text-[#4A4A4A] mt-0.5 tabular-nums">
                                {careerStats.gamesPlayed} games • {careerStats.wins} wins • Best {careerStats.bestScore}
                            </div>
                        </div>
                    </div>

                    {/* Host / Player Actions */}
                    <div className="flex flex-col gap-2.5">
                        {isHost ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <Button
                                    type="button"
                                    variant="success"
                                    size="lg"
                                    onClick={startRematch}
                                    className="flex items-center justify-center gap-2"
                                >
                                    <Play className="w-4 h-4 stroke-[2.5]" />
                                    <span>Instant Rematch</span>
                                </Button>
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="lg"
                                    onClick={backToLobby}
                                    className="flex items-center justify-center gap-2"
                                >
                                    <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                                    <span>Back to Lobby</span>
                                </Button>
                            </div>
                        ) : (
                            <div className="py-2 text-sm font-heading font-semibold text-[#666666] animate-pulse">
                                Waiting for host to start a rematch or return to lobby...
                            </div>
                        )}

                        <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            fullWidth
                            onClick={leaveRoom}
                            className="flex items-center justify-center gap-2"
                        >
                            <Home className="w-4 h-4 stroke-[2.5]" />
                            <span>Leave to Home</span>
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    // Next up calculator (connected non-spectators only)
    const sortedEligible = [...eligiblePlayers].sort((a, b) => (a.turn_order ?? 0) - (b.turn_order ?? 0));
    const hasNextDrawerInRound = sortedEligible.some(p => (p.turn_order ?? 0) > room.current_drawer_index);
    const isFinalTurn = !hasNextDrawerInRound && room.current_round >= room.max_rounds;
    const nextDrawer = resolveNextDrawer(players, room.current_drawer_index);

    // Isolate 1s timer re-renders from Canvas
    const totalDrawTime = getEffectiveDrawTime(room.settings || DEFAULT_SETTINGS);
    const isTimeLow = timeLeft > 0 && timeLeft <= GAME_TIMERS.TIMER_WARN_THRESHOLD_SECONDS;

    return (
        <div className="h-[100dvh] flex flex-col overflow-hidden bg-transparent lg:max-w-[1440px] xl:max-w-[1600px] lg:mx-auto lg:p-3 xl:p-4">

            {/* Top Bar */}
            <GameHeader
                currentRound={room.current_round}
                maxRounds={room.max_rounds}
                currentWord={room.current_word}
                timeLeft={timeLeft}
                totalDrawTime={totalDrawTime}
                isDrawer={isDrawer}
                isSpectator={currentPlayer?.is_spectator}
                hasGuessedCorrectly={hasGuessedCorrectly}
                showScoreboard={showScoreboard}
                revealedLetters={revealedLetters}
                gameMode={gameMode}
                relaySegment={currentRelaySegment}
                drawerName={safestDrawer?.display_name}
                isChoosingWord={showWordModal}
            >
                <GlobalControls
                    onLeaveRoom={leaveRoom}
                    className="!gap-1.5"
                />
            </GameHeader>

            {/* Narrow (<768px): Slim Horizontal Player Strip */}
            <div className="md:hidden shrink-0">
                <PlayerList
                    players={players}
                    currentDrawerId={safestDrawer?.id}
                    correctGuessers={correctGuessers}
                    layout="strip"
                />
            </div>

            {/* Adaptive Studio Body:
                - Narrow (<768px): Vertical stack (Canvas + FloatingGuessStream + ChatPanel drawer/bar)
                - Medium (768px-1023px): 2-column grid (Canvas left | Tabbed Players+Chat right)
                - Wide (1024px+): 3-column studio (Players | Canvas | Chat) */}
            <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_18rem] lg:flex lg:flex-row gap-0 md:gap-3 lg:gap-4 relative">

                {/* Wide (1024px+): Left Players Column */}
                <aside className="hidden lg:flex lg:w-56 xl:w-64 lg:shrink-0 lg:sketchy-border lg:bg-white lg:shadow-[4px_4px_0px_#2C2C2C] lg:overflow-hidden">
                    <PlayerList
                        players={players}
                        currentDrawerId={safestDrawer?.id}
                        correctGuessers={correctGuessers}
                        layout="vertical"
                    />
                </aside>

                {/* Center: Canvas + Overlays */}
                <main className="flex-1 min-w-0 min-h-0 relative bg-paper overflow-hidden flex flex-col items-center justify-start md:justify-center md:sketchy-border md:bg-paper-warm md:shadow-[4px_4px_0px_#2C2C2C]">
                    <div
                        ref={canvasContainerRef}
                        className="w-full flex-1 min-h-0 flex items-center justify-center p-2 md:p-3"
                    >
                        <Canvas
                            roomId={room.id}
                            isDrawer={isDrawer}
                            currentPlayerId={currentPlayerId}
                            width={800}
                            height={600}
                            wordSelectedAt={room.word_selected_at}
                            artistName={safestDrawer?.display_name}
                            correctGuessCount={correctGuessers.size}
                            totalGuessersCount={activeGuesserCount}
                            isTimeLow={isTimeLow}
                        />
                    </div>

                    {/* Baton Passed banner (Relay mode) */}
                    {showBatonPassed && (
                        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-purple-600 text-white border-2 border-[#2C2C2C] px-4 py-1.5 rounded-full font-display font-bold text-sm shadow-[3px_3px_0px_#2C2C2C] animate-bounce pointer-events-none">
                            🔄 Baton Passed!
                        </div>
                    )}

                    {/* Close-match toast banner (bottom-3 so it never collides with Baton Passed at top-3) */}
                    {closeMatchNotice && (
                        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 bg-amber-300 text-[#2C2C2C] border-2 border-[#2C2C2C] px-4 py-1.5 rounded-full font-heading font-bold text-sm sketch-shadow-sm pointer-events-none">
                            🔥 Close! {closeMatchNotice}
                        </div>
                    )}

                    {/* Narrow (<768px): Floating Guess Stream below canvas */}
                    {!isChatOpen && (
                        <div className="w-full h-24 shrink-0 relative md:hidden pointer-events-none z-10">
                            <FloatingGuessStream
                                messages={messages}
                                className="absolute inset-0"
                            />
                        </div>
                    )}

                    {/* Word Selection Modal */}
                    {showWordModal && (
                        <WordSelector
                            words={wordChoices}
                            timeLeft={wordSelectionTime}
                            totalTime={getWordSelectionTime(gameMode)}
                            onSelectWord={selectWord}
                        />
                    )}

                    {/* Scoreboard Overlay */}
                    {showScoreboard && (
                        <ScoreboardOverlay
                            players={players}
                            word={room.current_word || "???"}
                            nextDrawerName={nextDrawer?.display_name || "Next Player"}
                            currentDrawerIndex={room.current_drawer_index}
                            gameMode={gameMode}
                            isHost={isHost || false}
                            isGameOver={false}
                            isFinalTurn={isFinalTurn}
                            roundDoodleDataUrl={roundDoodleDataUrl}
                            roundDeltas={roundDeltas}
                            onContinue={async () => {
                                if (isHost && room.turn_ends_at) {
                                    await advanceTurnSafely(room.turn_ends_at);
                                }
                            }}
                        />
                    )}

                    {/* Idle Warning Overlay */}
                    {showIdleWarning && (
                        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 animate-fade-in p-4">
                            <div className="bg-paper sketch-card sketch-shadow-lg p-6 max-w-sm w-full text-center">
                                <div className="w-12 h-12 rounded-full bg-orange-100 border-2 border-[#2C2C2C] flex items-center justify-center mx-auto mb-3">
                                    <Clock className="w-6 h-6 text-orange-600 stroke-[2.5]" />
                                </div>
                                <h2 className="text-2xl font-heading font-bold mb-2 text-[#2C2C2C]">Are you still there?</h2>
                                <p className="text-sm text-[#666666] mb-5">You&apos;ll be removed for inactivity in 1 minute.</p>
                                <Button
                                    type="button"
                                    variant="success"
                                    size="lg"
                                    fullWidth
                                    onClick={resetActivity}
                                >
                                    I&apos;m still here!
                                </Button>
                            </div>
                        </div>
                    )}
                </main>

                {/* Medium (768px-1023px): 2-column Right Tabbed Sidebar (Chat | Players) */}
                <aside className="hidden md:flex lg:hidden flex-col min-h-0 sketchy-border bg-white shadow-[4px_4px_0px_#2C2C2C] overflow-hidden">
                    <div className="grid grid-cols-2 border-b-2 border-[#2C2C2C] bg-paper-warm shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                setTabletTab('chat');
                                setUnreadChatCount(0);
                            }}
                            className={`relative py-2 px-3 text-sm font-heading font-bold border-r-2 border-[#2C2C2C] transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${tabletTab === 'chat' ? 'bg-yellow-200 text-[#2C2C2C]' : 'text-[#666666] hover:bg-paper-muted'
                                }`}
                        >
                            <MessageCircle className="w-4 h-4 stroke-[2.5]" />
                            <span>Chat</span>
                            {unreadChatCount > 0 && tabletTab !== 'chat' && (
                                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-mono font-bold tabular-nums">
                                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => setTabletTab('players')}
                            className={`py-2 px-3 text-sm font-heading font-bold tabular-nums transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${tabletTab === 'players' ? 'bg-yellow-200 text-[#2C2C2C]' : 'text-[#666666] hover:bg-paper-muted'
                                }`}
                        >
                            <Users className="w-4 h-4 stroke-[2.5]" />
                            <span>Players ({players.length})</span>
                        </button>
                    </div>

                    {tabletTab === 'chat' ? (
                        <ChatPanel
                            messages={messages}
                            isDrawer={isDrawer}
                            isSpectator={currentPlayer?.is_spectator}
                            hasGuessedCorrectly={hasGuessedCorrectly}
                            guess={guess}
                            onGuessChange={setGuess}
                            onSubmitGuess={sendGuess}
                            isOpen={true}
                            onToggle={handleToggleChat}
                            embedded
                        />
                    ) : (
                        <div className="flex-1 min-h-0 overflow-y-auto">
                            <PlayerList
                                players={players}
                                currentDrawerId={safestDrawer?.id}
                                correctGuessers={correctGuessers}
                                layout="vertical"
                            />
                        </div>
                    )}
                </aside>

                {/* Narrow (<768px) & Wide (1024px+): ChatPanel */}
                <div className="md:hidden lg:flex lg:shrink-0">
                    <ChatPanel
                        messages={messages}
                        isDrawer={isDrawer}
                        isSpectator={currentPlayer?.is_spectator}
                        hasGuessedCorrectly={hasGuessedCorrectly}
                        guess={guess}
                        onGuessChange={setGuess}
                        onSubmitGuess={sendGuess}
                        isOpen={isChatOpen}
                        onToggle={handleToggleChat}
                        unreadCount={unreadChatCount}
                    />
                </div>
            </div>
        </div>
    );
}
