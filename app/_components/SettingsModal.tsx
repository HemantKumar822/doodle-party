'use client';

import React, { useState } from 'react';
import { LogOut, Music, Settings, Volume2 } from 'lucide-react';
import { useAudio } from '@/app/_contexts/AudioContext';
import Modal from './ui/Modal';
import Button from './ui/Button';

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    onLeaveRoom?: () => void;
}

export default function SettingsModal({ isOpen, onClose, onLeaveRoom }: SettingsModalProps) {
    const { isSfxMuted, setSfxMuted, volume, setVolume, isMusicPlaying, toggleMusic, playSound } = useAudio();
    const [confirmingLeave, setConfirmingLeave] = useState(false);

    const handleClose = () => {
        setConfirmingLeave(false);
        onClose();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={handleClose}
            maxWidthClass="max-w-sm"
            closeLabel="Close settings"
            title={
                <span className="flex items-center gap-2">
                    <Settings className="w-5 h-5 stroke-[2.5]" />
                    <span>Settings</span>
                </span>
            }
            subtitle="Sound & room preferences"
        >
            {/* Sound Settings */}
            <div className="space-y-4 mb-6">
                {/* Music Toggle */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-paper-warm border-2 border-[#2C2C2C]">
                    <span className="font-heading font-semibold text-[#2C2C2C] flex items-center gap-2">
                        <Music className="w-4 h-4 stroke-[2.5]" />
                        <span>Music</span>
                    </span>
                    <button
                        type="button"
                        onClick={toggleMusic}
                        role="switch"
                        aria-checked={isMusicPlaying}
                        aria-label="Toggle music"
                        className={`w-14 h-8 rounded-full border-2 border-[#2C2C2C] transition-colors relative cursor-pointer ${
                            isMusicPlaying ? 'bg-green-400' : 'bg-paper-muted'
                        }`}
                    >
                        <div
                            className={`absolute top-1 w-5 h-5 bg-paper rounded-full border-2 border-[#2C2C2C] transition-transform ${
                                isMusicPlaying ? 'left-7' : 'left-1'
                            }`}
                        />
                    </button>
                </div>

                {/* Sound Effects Toggle */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-paper-warm border-2 border-[#2C2C2C]">
                    <span className="font-heading font-semibold text-[#2C2C2C] flex items-center gap-2">
                        <Volume2 className="w-4 h-4 stroke-[2.5]" />
                        <span>Sound Effects</span>
                    </span>
                    <button
                        type="button"
                        onClick={() => setSfxMuted(!isSfxMuted)}
                        role="switch"
                        aria-checked={!isSfxMuted}
                        aria-label="Toggle sound effects"
                        className={`w-14 h-8 rounded-full border-2 border-[#2C2C2C] transition-colors relative cursor-pointer ${
                            !isSfxMuted ? 'bg-green-400' : 'bg-paper-muted'
                        }`}
                    >
                        <div
                            className={`absolute top-1 w-5 h-5 bg-paper rounded-full border-2 border-[#2C2C2C] transition-transform ${
                                !isSfxMuted ? 'left-7' : 'left-1'
                            }`}
                        />
                    </button>
                </div>

                {/* Master Volume */}
                <div className="p-3 rounded-xl bg-paper-warm border-2 border-[#2C2C2C]">
                    <div className="flex items-center justify-between mb-2">
                        <span className="font-heading font-semibold text-[#2C2C2C]">Volume</span>
                        <span className="font-mono text-xs font-bold text-[#666666]">
                            {Math.round(volume * 100)}%
                        </span>
                    </div>
                    <input
                        type="range"
                        min="0"
                        max="100"
                        value={Math.round(volume * 100)}
                        onChange={(e) => setVolume(parseInt(e.target.value, 10) / 100)}
                        aria-label="Master volume"
                        className="w-full h-2 bg-paper-muted rounded-lg appearance-none cursor-pointer accent-[#2C2C2C]"
                    />
                </div>
            </div>

            {/* Leave Room Button with 1-step confirm */}
            {onLeaveRoom && (
                <div className="mb-4">
                    {!confirmingLeave ? (
                        <Button
                            type="button"
                            variant="danger"
                            fullWidth
                            onClick={() => {
                                playSound('click');
                                setConfirmingLeave(true);
                            }}
                            className="flex items-center justify-center gap-2"
                        >
                            <LogOut className="w-4 h-4 stroke-[2.5]" />
                            <span>Leave Room</span>
                        </Button>
                    ) : (
                        <div className="p-3 rounded-xl bg-[#FFE5E5] border-2 border-[#2C2C2C] space-y-2.5">
                            <p className="font-heading font-semibold text-sm text-[#2C2C2C] text-center">
                                Leave this room? You&apos;ll lose your spot in the round.
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setConfirmingLeave(false)}
                                >
                                    Stay
                                </Button>
                                <Button
                                    type="button"
                                    variant="danger"
                                    size="sm"
                                    onClick={() => {
                                        setConfirmingLeave(false);
                                        onLeaveRoom();
                                    }}
                                >
                                    Leave
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Footer */}
            <div className="pt-4 border-t-2 border-[#E8E0CF] text-center text-xs font-heading text-[#666666]">
                Doodle Party
            </div>
        </Modal>
    );
}
