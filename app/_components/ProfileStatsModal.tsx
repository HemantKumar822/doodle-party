'use client';

import React from 'react';
import { Trophy } from 'lucide-react';
import { usePlayerStats } from '@/app/_hooks/usePlayerStats';
import { useAudio } from '@/app/_contexts/AudioContext';
import Modal from './ui/Modal';
import Button from './ui/Button';

interface ProfileStatsModalProps {
    isOpen: boolean;
    onClose: () => void;
}

export default function ProfileStatsModal({ isOpen, onClose }: ProfileStatsModalProps) {
    const { getStats, getWinRate, getAverageScore } = usePlayerStats();
    const { playSound } = useAudio();
    const stats = getStats();

    const handleClose = () => {
        playSound('click');
        onClose();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={handleClose}
            maxWidthClass="max-w-md"
            closeLabel="Close career stats"
            title={
                <span className="flex items-center gap-2">
                    <Trophy className="w-6 h-6 text-amber-500 stroke-[2.5]" />
                    <span>Career Stats</span>
                </span>
            }
            subtitle="Your doodle legacy"
        >
            {/* Main Stats Grid */}
            <div className="grid grid-cols-2 gap-3.5 mb-4">
                <div className="bg-[#E5F4FF] p-4 rounded-xl border-2 border-[#2C2C2C] sketch-shadow-sm text-center">
                    <div className="text-3xl font-heading font-bold text-[#2563EB] font-mono tabular-nums mb-1">
                        {stats.gamesPlayed}
                    </div>
                    <div className="text-xs font-heading font-bold text-[#2C2C2C] uppercase tracking-wider">
                        Games
                    </div>
                </div>

                <div className="bg-[#FFF4E5] p-4 rounded-xl border-2 border-[#2C2C2C] sketch-shadow-sm text-center">
                    <div className="text-3xl font-heading font-bold text-[#D97706] font-mono tabular-nums mb-1">
                        {stats.wins}
                    </div>
                    <div className="text-xs font-heading font-bold text-[#2C2C2C] uppercase tracking-wider">
                        Wins
                    </div>
                </div>

                <div className="bg-[#F0FFE5] p-4 rounded-xl border-2 border-[#2C2C2C] sketch-shadow-sm text-center">
                    <div className="text-3xl font-heading font-bold text-[#16A34A] font-mono tabular-nums mb-1">
                        {getWinRate()}%
                    </div>
                    <div className="text-xs font-heading font-bold text-[#2C2C2C] uppercase tracking-wider">
                        Win Rate
                    </div>
                </div>

                <div className="bg-[#FFE5E5] p-4 rounded-xl border-2 border-[#2C2C2C] sketch-shadow-sm text-center">
                    <div className="text-3xl font-heading font-bold text-[#DC2626] font-mono tabular-nums mb-1">
                        {stats.bestScore}
                    </div>
                    <div className="text-xs font-heading font-bold text-[#2C2C2C] uppercase tracking-wider">
                        Best Score
                    </div>
                </div>
            </div>

            {/* Avg Score */}
            <div className="bg-paper-warm p-3.5 rounded-xl border-2 border-[#2C2C2C] text-center mb-6">
                <div className="flex items-center justify-center gap-2">
                    <span className="text-2xl font-mono font-bold text-[#2C2C2C] tabular-nums">
                        {getAverageScore()}
                    </span>
                    <span className="text-xs font-heading font-bold text-[#666666] uppercase tracking-wider">
                        Avg Points
                    </span>
                </div>
            </div>

            {/* Footer */}
            <div className="text-center space-y-3">
                <Button type="button" variant="primary" fullWidth onClick={handleClose}>
                    Done
                </Button>
                <div className="text-xs text-[#666666] font-mono">
                    Last played: {stats.lastPlayed ? new Date(stats.lastPlayed).toLocaleDateString() : 'Never'}
                </div>
            </div>
        </Modal>
    );
}
