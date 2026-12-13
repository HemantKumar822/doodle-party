'use client';

import { useState, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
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

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  useAudio();
  const toast = useToast();
  // LAZY INITIALIZATION: Read from localStorage immediately to prevent flash/race conditions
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

  // Save name when it changes (debounced effect)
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

  const createRoom = async () => {
    // Validate name
    const validation = validateDisplayName(name);
    if (!validation.isValid) {
      setNameError(validation.error || 'Invalid name');
      return;
    }
    setNameError(null);
    setLoading(true);

    logger.info(`Creating party for host: ${name}`, { context: 'room' });

    try {
      // Ensure avatar has valid data
      const playerAvatar = (avatar?.style && avatar?.seed)
        ? avatar
        : { style: 'adventurer', seed: 'default' };

      // 1. Create Room with default or saved settings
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

      // 2. Create Host Player with selected avatar
      const { data: player, error: playerError } = await supabase
        .from('players')
        .insert({
          room_id: room.id,
          display_name: name,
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

      // 3. Store Player ID (session) and Redirect
      localStorage.setItem(`player_id_${room.id}`, player.id);

      logger.success(`Redirecting to party ${roomCode}`, { context: 'room' });
      router.push(`/room/${room.id}`);
      // NOTE: Do NOT set loading(false) here. 
      // We want the button to stay "Creating..." until the page unmounts/redirects.
      // If we flip it back, the user sees a "success flash" and might click again.
    } catch (e: unknown) {
      const err = e as { message?: string; code?: string; details?: string };
      logger.room.error('Create party failed', e);
      toast.error(`Error creating party: ${err?.message || 'Unknown error'}. Please try again.`);
      setLoading(false); // Only reset on error
    }
  };



  const [showStats, setShowStats] = useState(false);

  return (
    <main className="flex min-h-dvh flex-col justify-between p-4 pt-safe pb-safe relative overflow-x-hidden">
      {/* Decorative Blobs */}
      <div className="pointer-events-none fixed top-10 left-10 w-40 h-40 bg-yellow-200 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-wobble" />
      <div className="pointer-events-none fixed bottom-10 right-10 w-40 h-40 bg-pink-200 rounded-full mix-blend-multiply filter blur-xl opacity-70 animate-wobble" style={{ animationDelay: '1s' }} />

      {/* Top Chrome (Flow-based so it never overlaps card) */}
      <header className="w-full max-w-2xl mx-auto flex items-center justify-between z-20 shrink-0 pb-2">
        <button
          onClick={() => setShowStats(true)}
          className="w-10 h-10 flex items-center justify-center bg-white/95 backdrop-blur-sm border-2 border-[#2C2C2C] rounded-full shadow-[2px_2px_0px_#2C2C2C] hover:scale-105 active:scale-95 transition-transform"
          title="My Profile"
          aria-label="Open Profile"
        >
          <span className="text-xl">👤</span>
        </button>

        <GlobalControls />
      </header>

      <ProfileStatsModal isOpen={showStats} onClose={() => setShowStats(false)} />

      {/* Main Card */}
      <div className="z-10 my-auto py-2 w-full max-w-2xl mx-auto">
        <div className="sketchy-border bg-white p-5 sm:p-8 md:p-10 w-full shadow-[8px_8px_0px_#2C2C2C]">
          {/* Header */}
          <div className="text-center mb-6 sm:mb-8">
            <h1
              className="font-display leading-none mb-2 animate-wobble"
              style={{ fontSize: 'var(--text-fluid-hero)', color: COLORS.palette.red }}
            >
              Doodle Party
            </h1>
            <p className="text-base sm:text-xl text-[#666666] font-display transform -rotate-1">
              Draw • Guess • Win!
            </p>
          </div>

          {/* Two Column Layout */}
          <div className="flex flex-col md:flex-row items-stretch gap-6 md:gap-0">
            {/* Left: Avatar */}
            <div className="flex-1 flex flex-col items-center justify-center py-2 sm:py-4 md:pr-8 md:border-r-2 md:border-[#E8E0CF]">
              <label className="block text-sm font-bold mb-3 text-center text-[#2C2C2C]">Choose Your Avatar</label>
              <AvatarSelector value={avatar} onChange={handleAvatarChange} size={90} />
            </div>

            {/* Right: Form */}
            <div className="flex-1 flex flex-col justify-center gap-4 md:pl-8">
              {/* Name Input */}
              <div>
                <label className="block text-sm font-bold mb-2 text-[#2C2C2C]">Your Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameError(null);
                  }}
                  placeholder="e.g. Picasso"
                  className={`w-full p-3 border-2 rounded-xl text-base sm:text-lg bg-paper focus:outline-none focus:ring-4 focus:ring-yellow-200 transition-all ${nameError ? 'border-red-500' : 'border-[#2C2C2C]'}`}
                  maxLength={GAME_LIMITS.MAX_NAME_LENGTH}
                />
                {nameError && <p className="text-red-500 text-sm mt-1">{nameError}</p>}
              </div>

              {/* Create Party Button */}
              <button
                onClick={createRoom}
                disabled={loading || !name.trim()}
                className={`w-full py-3 px-5 text-lg font-display font-bold rounded-xl ink-press ${loading || !name.trim()
                  ? 'bg-paper-muted text-[#666666]'
                  : 'bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C]'
                  }`}
              >
                {loading ? 'Creating...' : '🎨 Create Party'}
              </button>

              {/* Divider */}
              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-[#E8E0CF]" />
                <span className="text-[#666666] font-bold text-xs uppercase">or join</span>
                <div className="flex-1 h-px bg-[#E8E0CF]" />
              </div>

              {/* Join Party */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.toUpperCase());
                    setJoinError(null);
                  }}
                  placeholder="PARTY CODE"
                  className={`flex-1 min-w-0 p-3 border-2 rounded-xl font-mono tabular-nums text-base uppercase tracking-wider text-center bg-paper focus:outline-none focus:ring-4 focus:ring-blue-200 transition-all ${joinError ? 'border-red-500' : 'border-[#2C2C2C]'}`}
                  maxLength={GAME_LIMITS.ROOM_CODE_LENGTH}
                />
                <button
                  onClick={async () => {
                    if (!joinCode || joinCode.length < GAME_LIMITS.ROOM_CODE_LENGTH) {
                      setJoinError(`Enter ${GAME_LIMITS.ROOM_CODE_LENGTH}-character code`);
                      return;
                    }
                    if (!name.trim()) {
                      setNameError('Enter your name first!');
                      return;
                    }
                    setJoining(true);
                    setJoinError(null);

                    try {
                      const { data: room, error } = await supabase
                        .from('rooms')
                        .select('id')
                        .eq('room_code', joinCode)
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
                  }}
                  disabled={joining || joinCode.length < GAME_LIMITS.ROOM_CODE_LENGTH || !name.trim()}
                  className={`px-5 py-3 rounded-xl font-display font-bold text-base shrink-0 ink-press ${joining || joinCode.length < GAME_LIMITS.ROOM_CODE_LENGTH || !name.trim()
                    ? 'bg-paper-muted text-[#666666]'
                    : 'bg-blue-300 hover:bg-blue-400 text-[#2C2C2C]'
                    }`}
                >
                  {joining ? '...' : 'Join 🚀'}
                </button>
              </div>
              {joinError && <p className="text-red-500 text-sm text-center">{joinError}</p>}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Chrome (Flow-based so it never overlaps card or keyboard) */}
      <footer className="z-20 flex justify-center pt-3 shrink-0">
        <div className="font-bold text-sm sm:text-base flex items-center gap-2 bg-white/90 backdrop-blur px-4 py-2 rounded-full border-2 border-[#2C2C2C] shadow-[4px_4px_0px_#2C2C2C] hover:scale-105 transition-transform">
          <span>Made with ❤️ by</span>
          <a
            href="https://www.instagram.com/hemant._.ai/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-pink-600 hover:text-pink-500"
          >
            <span>Hemant</span>
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
              <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
              <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
            </svg>
          </a>
        </div>
      </footer>
    </main>
  );
}
