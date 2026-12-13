'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { isAllAudioMuted, toggleAllAudioMute } from './audioMuteState';

/**
 * Global Audio Context for Doodle Party
 * Manages music (Web Audio lookahead scheduler) and multi-note arpeggio SFX persistently
 */

export type SoundEffectType =
    | 'correct'
    | 'wrong'
    | 'turnEnd'
    | 'batonPass'
    | 'roundEnd'
    | 'yourTurn'
    | 'tick'
    | 'tickFast'
    | 'click'
    | 'pop'
    | 'playerJoin'
    | 'playerLeave';

interface AudioContextType {
    isMusicPlaying: boolean;
    isMuted: boolean;
    isMusicMuted: boolean;
    isSfxMuted: boolean; // Controls SFX Mute
    volume: number;
    toggleMusic: () => void;
    toggleMute: () => void;
    setMuted: (muted: boolean) => void;
    setSfxMuted: (muted: boolean) => void;
    setVolume: (vol: number) => void;
    toggleSfx: () => void;
    playSound: (type: SoundEffectType) => void;
}

const AudioContext = createContext<AudioContextType | null>(null);

function getAudioContextConstructor(): typeof window.AudioContext | null {
    if (typeof window === 'undefined') return null;
    const win = window as Window & { webkitAudioContext?: typeof window.AudioContext };
    return window.AudioContext || win.webkitAudioContext || null;
}

// Singleton music player class using Web Audio API currentTime lookahead scheduling
class MusicPlayer {
    private audioContext: AudioContext | null = null;
    private isPlaying: boolean = false;
    private volume: number = 0.3;
    private schedulerTimerId: ReturnType<typeof setInterval> | null = null;

    private nextNoteTime: number = 0;
    private melodyIndex: number = 0;
    private bassIndex: number = 0;
    private beatCount: number = 0;

    private readonly scheduleAheadTime = 0.12; // seconds ahead to schedule
    private readonly lookaheadMs = 25; // scheduler wake-up interval in ms
    private readonly stepDuration = 0.28; // steady ~214 eighth-note steps/min (~107 BPM)

    private melody = [
        { note: 523.25, duration: 0.16 }, { note: 587.33, duration: 0.16 },
        { note: 659.25, duration: 0.26 }, { note: 783.99, duration: 0.16 },
        { note: 659.25, duration: 0.16 }, { note: 523.25, duration: 0.26 },
        { note: 392.00, duration: 0.16 }, { note: 440.00, duration: 0.16 },
        { note: 523.25, duration: 0.26 }, { note: 659.25, duration: 0.16 },
        { note: 783.99, duration: 0.26 }, { note: 880.00, duration: 0.16 },
        { note: 783.99, duration: 0.26 }, { note: 659.25, duration: 0.16 },
        { note: 523.25, duration: 0.16 }, { note: 392.00, duration: 0.42 },
    ];

    private bassLine = [
        { note: 130.81, duration: 0.32 }, { note: 130.81, duration: 0.32 },
        { note: 196.00, duration: 0.32 }, { note: 196.00, duration: 0.32 },
        { note: 164.81, duration: 0.32 }, { note: 164.81, duration: 0.32 },
        { note: 196.00, duration: 0.32 }, { note: 130.81, duration: 0.32 },
    ];

    private initContext() {
        const Ctor = getAudioContextConstructor();
        if (!Ctor) return;
        try {
            this.audioContext = new Ctor();
        } catch {
            console.warn('Web Audio API not supported');
        }
    }

    private ensureContext() {
        if (!this.audioContext) this.initContext();
        if (this.audioContext?.state === 'suspended') {
            this.audioContext.resume();
        }
    }

    private scheduleNoteAt(
        time: number,
        frequency: number,
        duration: number,
        type: OscillatorType = 'triangle',
        vol: number = 1
    ) {
        if (!this.audioContext) return;
        const osc = this.audioContext.createOscillator();
        const gain = this.audioContext.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(frequency, time);

        const peak = Math.max(0.001, this.volume * vol);
        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.linearRampToValueAtTime(peak, time + 0.015);
        gain.gain.setValueAtTime(peak, time + duration * 0.65);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

        osc.connect(gain);
        gain.connect(this.audioContext.destination);
        osc.start(time);
        osc.stop(time + duration + 0.01);
    }

    private scheduleBeat = () => {
        if (!this.isPlaying || !this.audioContext) return;

        while (this.nextNoteTime < this.audioContext.currentTime + this.scheduleAheadTime) {
            const melNote = this.melody[this.melodyIndex % this.melody.length];
            this.scheduleNoteAt(this.nextNoteTime, melNote.note, melNote.duration, 'triangle', 0.45);

            if (this.beatCount % 2 === 0) {
                const bassNote = this.bassLine[this.bassIndex % this.bassLine.length];
                this.scheduleNoteAt(this.nextNoteTime, bassNote.note, bassNote.duration, 'sine', 0.28);
                this.bassIndex++;
            }

            if (this.beatCount % 8 === 0) {
                this.scheduleNoteAt(this.nextNoteTime, 1046.5, 0.09, 'sine', 0.08);
            }

            this.melodyIndex++;
            this.beatCount++;
            this.nextNoteTime += this.stepDuration;
        }
    };

    start() {
        if (this.isPlaying) return;
        this.ensureContext();
        if (!this.audioContext) return;

        this.isPlaying = true;
        this.nextNoteTime = this.audioContext.currentTime + 0.05;
        this.scheduleBeat();
        this.schedulerTimerId = setInterval(this.scheduleBeat, this.lookaheadMs);
    }

    stop() {
        this.isPlaying = false;
        if (this.schedulerTimerId) {
            clearInterval(this.schedulerTimerId);
            this.schedulerTimerId = null;
        }
    }

    toggle() {
        if (this.isPlaying) this.stop();
        else this.start();
        return this.isPlaying;
    }

    setVolume(vol: number) {
        this.volume = Math.max(0, Math.min(1, vol));
    }

    getIsPlaying() {
        return this.isPlaying;
    }
}

const musicPlayerInstance = new MusicPlayer();

interface SfxNote {
    freq: number;
    delay: number;
    duration: number;
    type: OscillatorType;
    gain?: number;
}

const SFX_PATTERNS: Record<SoundEffectType, SfxNote[]> = {
    correct: [
        { freq: 523.25, delay: 0, duration: 0.1, type: 'triangle', gain: 0.45 },
        { freq: 659.25, delay: 0.06, duration: 0.1, type: 'triangle', gain: 0.45 },
        { freq: 783.99, delay: 0.12, duration: 0.12, type: 'triangle', gain: 0.5 },
        { freq: 1046.5, delay: 0.18, duration: 0.22, type: 'sine', gain: 0.55 },
    ],
    wrong: [
        { freq: 220.0, delay: 0, duration: 0.12, type: 'sawtooth', gain: 0.25 },
        { freq: 164.81, delay: 0.1, duration: 0.2, type: 'sawtooth', gain: 0.22 },
    ],
    turnEnd: [
        { freq: 440.0, delay: 0, duration: 0.14, type: 'triangle', gain: 0.4 },
        { freq: 349.23, delay: 0.12, duration: 0.14, type: 'triangle', gain: 0.38 },
        { freq: 261.63, delay: 0.24, duration: 0.28, type: 'sine', gain: 0.4 },
    ],
    batonPass: [
        { freq: 392.0, delay: 0, duration: 0.09, type: 'triangle', gain: 0.34 },
        { freq: 523.25, delay: 0.07, duration: 0.1, type: 'triangle', gain: 0.38 },
        { freq: 659.25, delay: 0.15, duration: 0.11, type: 'triangle', gain: 0.42 },
        { freq: 783.99, delay: 0.24, duration: 0.2, type: 'sine', gain: 0.46 },
    ],
    roundEnd: [
        { freq: 659.25, delay: 0, duration: 0.14, type: 'triangle', gain: 0.4 },
        { freq: 830.61, delay: 0.1, duration: 0.16, type: 'triangle', gain: 0.44 },
        { freq: 987.77, delay: 0.2, duration: 0.18, type: 'triangle', gain: 0.46 },
        { freq: 783.99, delay: 0.32, duration: 0.36, type: 'sine', gain: 0.46 },
        { freq: 987.77, delay: 0.32, duration: 0.36, type: 'sine', gain: 0.42 },
        { freq: 1174.66, delay: 0.32, duration: 0.36, type: 'sine', gain: 0.38 },
    ],
    yourTurn: [
        { freq: 523.25, delay: 0, duration: 0.1, type: 'sine', gain: 0.45 },
        { freq: 783.99, delay: 0.08, duration: 0.1, type: 'sine', gain: 0.48 },
        { freq: 1046.5, delay: 0.16, duration: 0.22, type: 'triangle', gain: 0.5 },
    ],
    playerJoin: [
        { freq: 587.33, delay: 0, duration: 0.09, type: 'sine', gain: 0.35 },
        { freq: 880.0, delay: 0.07, duration: 0.15, type: 'sine', gain: 0.4 },
    ],
    playerLeave: [
        { freq: 440.0, delay: 0, duration: 0.1, type: 'triangle', gain: 0.32 },
        { freq: 329.63, delay: 0.08, duration: 0.16, type: 'triangle', gain: 0.28 },
    ],
    tick: [
        { freq: 980, delay: 0, duration: 0.045, type: 'square', gain: 0.15 },
    ],
    tickFast: [
        { freq: 1240, delay: 0, duration: 0.035, type: 'square', gain: 0.18 },
    ],
    click: [
        { freq: 620, delay: 0, duration: 0.045, type: 'sine', gain: 0.28 },
    ],
    pop: [
        { freq: 520, delay: 0, duration: 0.05, type: 'sine', gain: 0.3 },
        { freq: 780, delay: 0.03, duration: 0.06, type: 'sine', gain: 0.25 },
    ],
};

export function AudioProvider({ children }: { children: React.ReactNode }) {
    const [isMusicMuted, setIsMusicMuted] = useState(() => {
        if (typeof window === 'undefined') return false;
        return localStorage.getItem('doodleparty_muted') === 'true';
    });

    const [isSfxMuted, setIsSfxMuted] = useState(() => {
        if (typeof window === 'undefined') return false;
        return localStorage.getItem('doodleparty_sfx_muted') === 'true';
    });
    const isMuted = isAllAudioMuted(isMusicMuted, isSfxMuted);

    const [isMusicPlaying, setIsMusicPlaying] = useState(false);
    const audioContextRef = useRef<AudioContext | null>(null);
    const [volume, setVolumeState] = useState(() => {
        if (typeof window === 'undefined') return 0.5;
        const saved = localStorage.getItem('doodleparty_volume');
        return saved ? parseFloat(saved) : 0.5;
    });

    useEffect(() => {
        const Ctor = getAudioContextConstructor();
        if (!Ctor) return;
        try {
            audioContextRef.current = new Ctor();
        } catch {
            console.warn('Web Audio API not supported');
        }
    }, []);

    useEffect(() => {
        localStorage.setItem('doodleparty_volume', String(volume));
        musicPlayerInstance.setVolume(volume);
    }, [volume]);

    useEffect(() => {
        localStorage.setItem('doodleparty_muted', String(isMusicMuted));
        if (isMusicMuted) {
            musicPlayerInstance.stop();
        }
    }, [isMusicMuted]);

    useEffect(() => {
        localStorage.setItem('doodleparty_sfx_muted', String(isSfxMuted));
    }, [isSfxMuted]);

    // Auto-start music on first user interaction if not muted
    useEffect(() => {
        const startMusicOnInteraction = () => {
            const savedMuted = localStorage.getItem('doodleparty_muted') === 'true';
            if (!savedMuted) {
                musicPlayerInstance.start();
                setIsMusicPlaying(true);
            }

            if (audioContextRef.current?.state === 'suspended') {
                audioContextRef.current.resume();
            }

            document.removeEventListener('click', startMusicOnInteraction);
            document.removeEventListener('touchstart', startMusicOnInteraction);
        };

        const hasInteracted = audioContextRef.current?.state === 'running';
        if (!hasInteracted) {
            document.addEventListener('click', startMusicOnInteraction, { once: true });
            document.addEventListener('touchstart', startMusicOnInteraction, { once: true });
        }

        return () => {
            document.removeEventListener('click', startMusicOnInteraction);
            document.removeEventListener('touchstart', startMusicOnInteraction);
        };
    }, []);

    const toggleMusic = useCallback(() => {
        if (isMusicPlaying) {
            musicPlayerInstance.stop();
            setIsMusicPlaying(false);
            setIsMusicMuted(true);
        } else {
            setIsMusicMuted(false);
            musicPlayerInstance.start();
            setIsMusicPlaying(true);
        }
    }, [isMusicPlaying]);

    const setMuted = useCallback((muted: boolean) => {
        setIsMusicMuted(muted);
        if (muted) {
            musicPlayerInstance.stop();
            setIsMusicPlaying(false);
        }
    }, []);

    const toggleMute = useCallback(() => {
        const next = toggleAllAudioMute(isMusicMuted, isSfxMuted);
        setIsMusicMuted(next.musicMuted);
        setIsSfxMuted(next.sfxMuted);
        if (next.musicMuted) {
            musicPlayerInstance.stop();
            setIsMusicPlaying(false);
        } else {
            musicPlayerInstance.start();
            setIsMusicPlaying(true);
        }
    }, [isMusicMuted, isSfxMuted]);

    const setSfxMuted = useCallback((muted: boolean) => {
        setIsSfxMuted(muted);
    }, []);

    const toggleSfx = useCallback(() => {
        setIsSfxMuted((prev) => !prev);
    }, []);

    const setVolume = useCallback((vol: number) => {
        setVolumeState(vol);
    }, []);

    const playSound = useCallback(
        (type: SoundEffectType) => {
            if (isSfxMuted || !audioContextRef.current) return;

            const ctx = audioContextRef.current;
            if (ctx.state === 'suspended') ctx.resume();

            const now = ctx.currentTime;
            const pattern = SFX_PATTERNS[type] || SFX_PATTERNS.click;

            for (const step of pattern) {
                const startTime = now + step.delay;
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                const peak = Math.max(0.001, volume * (step.gain ?? 0.45));

                osc.type = step.type;
                osc.frequency.setValueAtTime(step.freq, startTime);

                gain.gain.setValueAtTime(0.0001, startTime);
                gain.gain.linearRampToValueAtTime(peak, startTime + 0.01);
                gain.gain.exponentialRampToValueAtTime(0.0001, startTime + step.duration);

                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(startTime);
                osc.stop(startTime + step.duration + 0.01);
            }
        },
        [isSfxMuted, volume]
    );

    return (
        <AudioContext.Provider
            value={{
                isMusicPlaying,
                isMuted,
                isMusicMuted,
                isSfxMuted,
                volume,
                toggleMusic,
                toggleMute,
                setMuted,
                setSfxMuted,
                toggleSfx,
                setVolume,
                playSound,
            }}
        >
            {children}
        </AudioContext.Provider>
    );
}

export function useAudio() {
    const context = useContext(AudioContext);
    if (!context) {
        throw new Error('useAudio must be used within AudioProvider');
    }
    return context;
}

export function useMusicPlayer() {
    const { isMusicPlaying, toggleMusic } = useAudio();
    return { isPlaying: isMusicPlaying, toggle: toggleMusic };
}

export function useSoundManager() {
    const { isSfxMuted, toggleSfx, playSound } = useAudio();
    return {
        isMuted: isSfxMuted,
        toggleMute: toggleSfx,
        play: playSound,
    };
}
