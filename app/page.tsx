'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Palette, Pencil, Sparkles, Trophy, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { COLORS } from './design_system';
import { validateDisplayName } from './_lib/gameUtils';
import { DEFAULT_SETTINGS, GAME_LIMITS } from './_config/gameConfig';
import { useAudio } from './_contexts/AudioContext';
import { useToast } from './_components/ui/Toast';
import GlobalControls from './_components/GlobalControls';
import AvatarSelector, { AvatarConfig, defaultAvatarConfig } from './_components/AvatarSelector';
import ProfileStatsModal from './_components/ProfileStatsModal';
import logger from './_lib/logger';

// localStorage keys
const STORAGE_KEY_NAME = 'doodleparty_name';
const STORAGE_KEY_AVATAR = 'doodleparty_avatar';

/**
 * Extracts a normalized room code from either a raw code or a pasted invite URL.
 */
function extractRoomCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  const queryMatch = trimmed.match(/[?&]code=([A-Za-z0-9]+)/i);
  if (queryMatch?.[1]) {
    return queryMatch[1].toUpperCase().slice(0, GAME_LIMITS.ROOM_CODE_LENGTH);
  }

  const pathMatch = trimmed.match(/\/room\/([A-Za-z0-9]{4,12})(?:[/?#]|$)/i);
  if (pathMatch?.[1]) {
    return pathMatch[1].toUpperCase().slice(0, GAME_LIMITS.ROOM_CODE_LENGTH);
  }

  return trimmed
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, GAME_LIMITS.ROOM_CODE_LENGTH);
}

export default function Home() {
  const router = useRouter();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const { playSound } = useAudio();
  const toast = useToast();

  // Lazy initialization: read from localStorage immediately to prevent flash/race conditions
  const [avatar, setAvatar] = useState<AvatarConfig>(() => {
    if (typeof window === 'undefined') return defaultAvatarConfig();
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AVATAR);
      return saved ? JSON.parse(saved) : defaultAvatarConfig();
    } catch {
      return defaultAvatarConfig();
    }
  });

  const handleAvatarChange = useCallback((config: AvatarConfig) => setAvatar(config), []);

  // Load saved name on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedName = localStorage.getItem(STORAGE_KEY_NAME);
    if (savedName) setName(savedName);
  }, []);

  // Save name when it changes
  useEffect(() => {
    if (name.trim()) {
      localStorage.setItem(STORAGE_KEY_NAME, name);
    }
  }, [name]);

  // Save avatar when it changes
  useEffect(() => {
    if (avatar?.style && avatar?.seed) {
      localStorage.setItem(STORAGE_KEY_AVATAR, JSON.stringify(avatar));
    }
  }, [avatar]);

  const focusNameWithError = (message: string) => {
    setNameError(message);
    nameInputRef.current?.focus();
  };

  const createRoom = async () => {
    const validation = validateDisplayName(name);
    if (!validation.isValid) {
      focusNameWithError(validation.error || 'Invalid name');
      return;
    }
    setNameError(null);
    setLoading(true);
    playSound('click');

    logger.info(`Creating party for host: ${name}`, { context: 'room' });

    try {
      const playerAvatar = (avatar?.style && avatar?.seed)
        ? avatar
        : { style: 'adventurer', seed: 'default' };

      let initialSettings = DEFAULT_SETTINGS;
      if (typeof window !== 'undefined') {
        const savedSettings = localStorage.getItem('doodleparty_settings');
        if (savedSettings) {
          try {
            initialSettings = { ...DEFAULT_SETTINGS, ...JSON.parse(savedSettings) };
          } catch { /* ignore */ }
        }
      }

      const roomCode = Math.random().toString(36).substring(2, 8).toUpperCase();
      const { data: room, error: roomError } = await supabase
        .from('rooms')
        .insert({
          room_code: roomCode,
          status: 'waiting',
          current_round: 1,
          max_rounds: initialSettings.rounds,
          settings: initialSettings
        })
        .select()
        .single();

      if (roomError) {
        logger.room.error('Failed to create room', roomError);
        throw roomError;
      }

      logger.room.created(roomCode, room.id);

      const { data: player, error: playerError } = await supabase
        .from('players')
        .insert({
          room_id: room.id,
          display_name: name.trim(),
          is_host: true,
          is_connected: true,
          score: 0,
          turn_order: 0,
          avatar: playerAvatar
        })
        .select()
        .single();

      if (playerError) {
        logger.room.error('Failed to create host player', playerError);
        throw playerError;
      }

      logger.player.connected(name, player.id);

      localStorage.setItem(`player_id_${room.id}`, player.id);

      logger.success(`Redirecting to party ${roomCode}`, { context: 'room' });
      router.push(`/room/${room.id}`);
    } catch (e: unknown) {
      const err = e as { message?: string };
      logger.room.error('Create party failed', e);
      toast.error(`Error creating party: ${err?.message || 'Unknown error'}. Please try again.`);
      setLoading(false);
    }
  };

  const joinRoom = async () => {
    const normalizedCode = extractRoomCode(joinCode);
    if (!normalizedCode || normalizedCode.length < GAME_LIMITS.ROOM_CODE_LENGTH) {
      setJoinError(`Enter a ${GAME_LIMITS.ROOM_CODE_LENGTH}-character code or invite link`);
      return;
    }

    const validation = validateDisplayName(name);
    if (!validation.isValid) {
      focusNameWithError(validation.error || 'Enter your name first!');
      return;
    }

    setNameError(null);
    setJoining(true);
    setJoinError(null);
    playSound('click');

    try {
      const { data: room, error } = await supabase
        .from('rooms')
        .select('id')
        .eq('room_code', normalizedCode)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          setJoinError('No party found for that code.');
        } else {
          logger.room.error('Join room failed', error);
          setJoinError('Connection error. Please try again.');
          toast.error('Could not connect to server. Please try again.');
        }
        setJoining(false);
        return;
      }

      if (!room) {
        setJoinError('No party found for that code.');
        setJoining(false);
        return;
      }

      localStorage.setItem('pending_player_name', name.trim());
      localStorage.setItem('pending_player_avatar', JSON.stringify(avatar));
      router.push(`/room/${room.id}`);
    } catch (e) {
      logger.room.error('Join room network error', e);
      setJoinError('Network error. Please try again.');
      toast.error('Network error. Check your connection and try again.');
      setJoining(false);
    }
  };

  const hasName = name.trim().length >= GAME_LIMITS.MIN_NAME_LENGTH;

  return (
    <main className="flex min-h-dvh lg:h-dvh lg:overflow-hidden flex-col justify-between px-4 py-3 sm:px-6 sm:py-4 xl:px-8 xl:py-5 pt-safe pb-safe relative overflow-x-hidden">
      {/* Full-Width Top Bar */}
      <header className="w-full max-w-5xl xl:max-w-6xl mx-auto flex items-center justify-between gap-3 z-20 shrink-0">
        <div className="inline-flex items-center gap-2 bg-paper px-3.5 py-2 rounded-full border-2 border-[#2C2C2C] sketch-shadow-sm">
          <span className="w-6 h-6 rounded-full bg-yellow-300 border-[1.5px] border-[#2C2C2C] flex items-center justify-center">
            <Pencil className="w-3.5 h-3.5 text-[#2C2C2C] stroke-[2.5]" />
          </span>
          <span className="font-heading font-bold text-sm sm:text-base text-[#2C2C2C] tracking-tight">
            Doodle Party
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playSound('click');
              setShowStats(true);
            }}
            className="h-10 px-3.5 flex items-center gap-2 bg-paper text-[#2C2C2C] rounded-full ink-press font-heading font-semibold text-sm cursor-pointer"
            title="Career Stats"
            aria-label="Open Career Stats"
          >
            <Trophy className="w-4 h-4 text-amber-500 stroke-[2.5]" />
            <span>Stats</span>
          </button>

          <GlobalControls />
        </div>
      </header>

      <ProfileStatsModal isOpen={showStats} onClose={() => setShowStats(false)} />

      {/* Center Stage: Hero + 12-Col Studio Card */}
      <div className="z-10 my-auto py-2 sm:py-3 xl:py-4 w-full max-w-5xl xl:max-w-6xl mx-auto flex flex-col gap-3 sm:gap-4 xl:gap-6">
        {/* Hero Header */}
        <div className="text-center">
          <div className="inline-block relative">
            <h1
              className="font-display leading-none tracking-tight select-none text-4xl sm:text-5xl lg:text-[3.5rem] xl:text-[4.25rem]"
              style={{ color: COLORS.palette.red }}
            >
              Doodle Party
            </h1>
            <svg
              viewBox="0 0 280 18"
              className="w-44 sm:w-56 xl:w-64 h-3.5 mx-auto mt-1 text-[#2C2C2C]"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4 11C58 4 134 3 276 9"
                stroke="#FACC15"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M8 13C72 6 150 5 272 11"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <p className="mt-1 sm:mt-1.5 text-xs sm:text-base xl:text-lg font-heading font-semibold text-[#666666]">
            Draw • Guess • Laugh Together
          </p>
        </div>

        {/* Main 12-Column Studio Card */}
        <section className="sketch-card sketch-shadow-lg bg-paper p-4 sm:p-6 xl:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 xl:gap-9 items-stretch">
            {/* Left (5 cols): Identity Studio */}
            <div className="lg:col-span-5 flex flex-col justify-between gap-4 xl:gap-6 pb-5 lg:pb-0 lg:pr-7 xl:pr-9 border-b-2 lg:border-b-0 lg:border-r-2 border-[#E8E0CF]">
              <div className="flex flex-col items-center">
                <span className="text-xs xl:text-sm font-heading font-bold uppercase tracking-wider text-[#666666] mb-2 xl:mb-3">
                  Your Artist Identity
                </span>
                <AvatarSelector value={avatar} onChange={handleAvatarChange} size={88} />
              </div>

              <div>
                <label
                  htmlFor="player-name-input"
                  className="block text-sm font-heading font-bold mb-1.5 text-[#2C2C2C]"
                >
                  Display Name
                </label>
                <input
                  id="player-name-input"
                  ref={nameInputRef}
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && hasName && !loading) {
                      createRoom();
                    }
                  }}
                  placeholder="e.g. Picasso"
                  className={`w-full px-3.5 py-2.5 border-2 rounded-xl text-base font-heading bg-paper-warm focus:bg-paper focus:outline-none focus:ring-4 focus:ring-yellow-300/70 transition-all ${
                    nameError ? 'border-red-500' : 'border-[#2C2C2C]'
                  }`}
                  maxLength={GAME_LIMITS.MAX_NAME_LENGTH}
                />
                {nameError ? (
                  <p className="text-red-600 font-medium text-xs mt-1.5">{nameError}</p>
                ) : (
                  <p className="text-[#666666] text-xs mt-1.5">
                    {!hasName ? 'Pick a name so friends know who is drawing.' : 'Ready to sketch!'}
                  </p>
                )}
              </div>
            </div>

            {/* Right (7 cols): Host & Join Action Cards */}
            <div className="lg:col-span-7 flex flex-col justify-center gap-3.5 xl:gap-5">
              {/* Host a Party Card (Butter Yellow) */}
              <div className="rounded-2xl bg-[#FEF9C3] border-2 border-[#2C2C2C] sketch-shadow-sm p-4 sm:p-5 xl:p-6">
                <div className="flex items-start justify-between gap-3 mb-2.5 xl:mb-3.5">
                  <div>
                    <h2 className="font-heading font-bold text-lg sm:text-xl xl:text-2xl text-[#2C2C2C] flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-amber-600 stroke-[2.5]" />
                      <span>Host a Party</span>
                    </h2>
                    <p className="text-xs sm:text-sm xl:text-base text-[#4A4A4A] mt-0.5">
                      {DEFAULT_SETTINGS.rounds} rounds • {DEFAULT_SETTINGS.draw_time}s per turn • Up to {DEFAULT_SETTINGS.max_players} players
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={createRoom}
                  disabled={loading}
                  className="w-full py-2.5 xl:py-3.5 px-5 rounded-xl font-heading font-bold text-base sm:text-lg xl:text-xl bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C] ink-press flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Palette className="w-5 h-5 stroke-[2.5]" />
                  <span>{loading ? 'Creating Party...' : 'Create Party'}</span>
                </button>
              </div>

              {/* Join a Friend Card (Sky Blue) */}
              <div className="rounded-2xl bg-[#E5F4FF] border-2 border-[#2C2C2C] sketch-shadow-sm p-4 sm:p-5 xl:p-6">
                <div className="mb-2.5 xl:mb-3.5">
                  <h2 className="font-heading font-bold text-lg sm:text-xl xl:text-2xl text-[#2C2C2C] flex items-center gap-2">
                    <Users className="w-5 h-5 text-[#2563EB] stroke-[2.5]" />
                    <span>Join a Friend</span>
                  </h2>
                  <p className="text-xs sm:text-sm xl:text-base text-[#4A4A4A] mt-0.5">
                    Enter a {GAME_LIMITS.ROOM_CODE_LENGTH}-letter code or paste an invite link.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 xl:gap-3">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(extractRoomCode(e.target.value));
                      setJoinError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !joining) {
                        joinRoom();
                      }
                    }}
                    placeholder="ABC123 or invite URL"
                    aria-label="Party code or invite link"
                    className={`flex-1 min-w-0 px-3.5 py-2.5 xl:py-3 border-2 rounded-xl font-mono font-bold tabular-nums text-base uppercase tracking-wider text-center sm:text-left bg-paper focus:outline-none focus:ring-4 focus:ring-blue-300/70 transition-all ${
                      joinError ? 'border-red-500' : 'border-[#2C2C2C]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={joinRoom}
                    disabled={joining}
                    className="px-5 py-2.5 xl:px-6 xl:py-3 rounded-xl font-heading font-bold text-base xl:text-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white ink-press shrink-0 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{joining ? 'Joining...' : 'Join Party'}</span>
                    <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>

                {joinError && (
                  <p className="text-red-600 font-medium text-xs mt-2">{joinError}</p>
                )}
                {!joinError && joinCode.length >= GAME_LIMITS.ROOM_CODE_LENGTH && !hasName && (
                  <p className="text-[#2563EB] font-medium text-xs mt-2">
                    Add your display name on the left, then press Enter or Join Party.
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Compact 3-Step How to Play Strip */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 xl:gap-4 text-xs sm:text-sm xl:text-base font-heading font-semibold text-[#2C2C2C]">
          <span className="px-3.5 py-1.5 xl:px-4 xl:py-2 rounded-full bg-paper border-2 border-[#2C2C2C] sketch-shadow-sm">
            1. Pick a Word
          </span>
          <span className="text-[#666666] font-bold" aria-hidden="true">→</span>
          <span className="px-3.5 py-1.5 xl:px-4 xl:py-2 rounded-full bg-[#FFF4E5] border-2 border-[#2C2C2C] sketch-shadow-sm">
            2. Sketch Fast
          </span>
          <span className="text-[#666666] font-bold" aria-hidden="true">→</span>
          <span className="px-3.5 py-1.5 xl:px-4 xl:py-2 rounded-full bg-[#F0FFE5] border-2 border-[#2C2C2C] sketch-shadow-sm">
            3. Guess &amp; Win
          </span>
        </div>
      </div>

      {/* Clean Footer Credit */}
      <footer className="z-20 flex justify-center pt-1 shrink-0">
        <div className="font-heading font-semibold text-xs sm:text-sm flex items-center gap-1.5 bg-paper px-4 py-1 rounded-full border-2 border-[#2C2C2C] sketch-shadow-sm text-[#2C2C2C]">
          <span>Made with ❤️ by</span>
          <a
            href="https://www.instagram.com/hemant.curious/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-pink-600 hover:text-pink-500 font-bold"
          >
            <span>Hemant</span>
            <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
              <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
              <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
            </svg>
          </a>
        </div>
      </footer>
    </main>
  );
}
