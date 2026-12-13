'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Settings, Volume2, VolumeX } from 'lucide-react';
import { useAudio } from '@/app/_contexts/AudioContext';
import SettingsModal from './SettingsModal';

interface GlobalControlsProps {
    /** Optional: Pass a leave room handler for in-game usage */
    onLeaveRoom?: () => void;
    /** Optional: Custom class for positioning adjustments */
    className?: string;
}

/**
 * GlobalControls - Unified control cluster for top-right corner
 * Contains: 1-tap Sound Mute Toggle + Settings Gear
 * Use this component on ALL screens for consistency
 */
const emptySubscribe = () => () => {};

export default function GlobalControls({ onLeaveRoom, className = '' }: GlobalControlsProps) {
    const [showSettings, setShowSettings] = useState(false);
    const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
    const { isMuted, toggleMute, playSound } = useAudio();

    // Render static placeholder during SSR to prevent layout shift
    if (!mounted) {
        return (
            <div className={`flex items-center gap-2 ${className}`}>
                <div className="w-10 h-10 rounded-full bg-paper border-2 border-[#2C2C2C] sketch-shadow-sm" />
                <div className="w-10 h-10 rounded-full bg-paper border-2 border-[#2C2C2C] sketch-shadow-sm" />
            </div>
        );
    }

    return (
        <>
            <div className={`flex items-center gap-2 ${className}`}>
                {/* 1-Tap Sound Mute Toggle */}
                <button
                    type="button"
                    onClick={toggleMute}
                    className={`w-10 h-10 flex items-center justify-center rounded-full ink-press cursor-pointer ${
                        isMuted
                            ? 'bg-paper-muted text-[#666666]'
                            : 'bg-paper text-[#2C2C2C]'
                    }`}
                    title={isMuted ? 'Unmute Sound' : 'Mute Sound'}
                    aria-label={isMuted ? 'Unmute Sound' : 'Mute Sound'}
                    aria-pressed={isMuted}
                >
                    {isMuted ? (
                        <VolumeX className="w-4 h-4 stroke-[2.5]" />
                    ) : (
                        <Volume2 className="w-4 h-4 stroke-[2.5]" />
                    )}
                </button>

                {/* Settings Gear */}
                <button
                    type="button"
                    onClick={() => {
                        playSound('click');
                        setShowSettings(true);
                    }}
                    className="w-10 h-10 flex items-center justify-center rounded-full bg-paper text-[#2C2C2C] ink-press cursor-pointer"
                    title="Settings"
                    aria-label="Open Settings"
                >
                    <Settings className="w-4 h-4 stroke-[2.5]" />
                </button>
            </div>

            <SettingsModal
                isOpen={showSettings}
                onClose={() => setShowSettings(false)}
                onLeaveRoom={onLeaveRoom}
            />
        </>
    );
}
