'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { Dices } from 'lucide-react';
import { createAvatar } from '@dicebear/core';
import * as adventurer from '@dicebear/adventurer';
import * as lorelei from '@dicebear/lorelei';
import * as bottts from '@dicebear/bottts';
import * as funEmoji from '@dicebear/fun-emoji';
import * as thumbs from '@dicebear/thumbs';

// Available avatar styles with short labels for one-row mobile fit
const AVATAR_STYLES = [
    { id: 'adventurer', name: 'Adventurer', shortLabel: 'Hero', style: adventurer },
    { id: 'lorelei', name: 'Lorelei', shortLabel: 'Sketch', style: lorelei },
    { id: 'bottts', name: 'Robots', shortLabel: 'Bot', style: bottts },
    { id: 'funEmoji', name: 'Emoji', shortLabel: 'Emoji', style: funEmoji },
    { id: 'thumbs', name: 'Thumbs', shortLabel: 'Thumb', style: thumbs },
];

// Stable default seed for SSR (same on server and client initial render)
const STABLE_DEFAULT_SEED = 'player123';

export interface AvatarConfig {
    style: string;
    seed: string;
}

interface AvatarSelectorProps {
    value: AvatarConfig;
    onChange: (config: AvatarConfig) => void;
    size?: number;
}

// Generate avatar SVG
export function generateAvatarSvg(config: AvatarConfig, size: number = 64): string {
    const styleEntry = AVATAR_STYLES.find(s => s.id === config.style) || AVATAR_STYLES[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const avatar = createAvatar(styleEntry.style as any, {
        seed: config.seed,
        size: size,
    });
    return avatar.toDataUri();
}

// Create random seed (only call on client!)
export function randomSeed(): string {
    return Math.random().toString(36).substring(2, 10);
}

// Default avatar config - uses stable seed for SSR safety
export function defaultAvatarConfig(): AvatarConfig {
    return {
        style: 'adventurer',
        seed: STABLE_DEFAULT_SEED,
    };
}

const emptySubscribe = () => () => {};

export default function AvatarSelector({ value, onChange, size = 88 }: AvatarSelectorProps) {
    const isMounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
    const hasRandomized = useRef(false);
    // Retain per-style seeds as user clicks between styles
    const [seedsByStyle, setSeedsByStyle] = useState<Record<string, string>>(() => ({
        [value.style]: value.seed,
    }));

    // On client mount, randomize once if parent still has stable default and nothing saved
    useEffect(() => {
        const savedAvatar = localStorage.getItem('doodleparty_avatar');
        const hasSaved = !!savedAvatar;

        if (!hasRandomized.current && value.seed === STABLE_DEFAULT_SEED && !hasSaved) {
            hasRandomized.current = true;
            const nextSeed = randomSeed();
            onChange({
                style: value.style,
                seed: nextSeed,
            });
        }
    }, [value.seed, value.style, onChange]);

    // Generate preview avatars using each style's retained seed (or 'preview' for unvisited styles)
    const stylePreviews = useMemo(() => {
        return AVATAR_STYLES.map(s => {
            const previewSeed = s.id === value.style
                ? value.seed
                : (seedsByStyle[s.id] || 'preview');
            return {
                ...s,
                svg: generateAvatarSvg({
                    style: s.id,
                    seed: previewSeed,
                }, 48),
            };
        });
    }, [value.seed, value.style, seedsByStyle]);

    // Current avatar preview
    const currentAvatar = useMemo(() => {
        return generateAvatarSvg({ style: value.style, seed: value.seed }, size);
    }, [value.style, value.seed, size]);

    const randomize = () => {
        const nextSeed = randomSeed();
        setSeedsByStyle(prev => ({ ...prev, [value.style]: nextSeed }));
        onChange({
            style: value.style,
            seed: nextSeed,
        });
    };

    const handleStyleChange = (newStyle: string) => {
        const retainedSeed = seedsByStyle[newStyle] || 'preview';
        setSeedsByStyle(prev => ({ ...prev, [value.style]: value.seed, [newStyle]: retainedSeed }));
        onChange({
            style: newStyle,
            seed: retainedSeed,
        });
    };

    // Show static placeholder during SSR/hydration to avoid mismatch
    if (!isMounted) {
        return (
            <div className="flex flex-col items-center gap-4 w-full">
                <div className="relative">
                    <div className="w-24 h-24 rounded-full border-[3px] border-[#2C2C2C] bg-paper-warm sketch-shadow-sm" />
                </div>
                <div className="grid grid-cols-5 gap-2 w-full max-w-[300px]">
                    {[1, 2, 3, 4, 5].map(i => (
                        <div key={i} className="min-w-0 flex flex-col items-center gap-1">
                            <div className="w-11 h-11 rounded-full border-2 border-[#E5DEC9] bg-paper-warm" />
                            <div className="w-8 h-2.5 rounded bg-paper-muted" />
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center gap-4 w-full">
            {/* Main Avatar Preview */}
            <div className="relative">
                <div className="w-24 h-24 rounded-full border-[3px] border-[#2C2C2C] bg-paper overflow-hidden sketch-shadow-md">
                    <Image
                        src={currentAvatar}
                        alt="Your avatar"
                        width={size}
                        height={size}
                        unoptimized
                        className="w-full h-full object-cover"
                    />
                </div>
                <button
                    type="button"
                    onClick={randomize}
                    className="absolute -bottom-1 -right-1 w-9 h-9 bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C] rounded-full flex items-center justify-center ink-press cursor-pointer"
                    title="Shuffle avatar"
                    aria-label="Shuffle avatar"
                >
                    <Dices className="w-4 h-4 stroke-[2.5]" />
                </button>
            </div>

            {/* 5-Column Single-Row Style Selector */}
            <div className="grid grid-cols-5 gap-2 w-full max-w-[300px]">
                {stylePreviews.map(s => {
                    const isSelected = value.style === s.id;
                    return (
                        <button
                            key={s.id}
                            type="button"
                            onClick={() => handleStyleChange(s.id)}
                            aria-pressed={isSelected}
                            title={s.name}
                            className="min-w-0 flex flex-col items-center gap-1 group cursor-pointer focus-visible:outline-none"
                        >
                            <span
                                className={`w-11 h-11 rounded-full border-2 overflow-hidden transition-all flex items-center justify-center bg-paper ${
                                    isSelected
                                        ? 'border-[#2C2C2C] ring-2 ring-yellow-300 ring-offset-1 scale-105 sketch-shadow-sm'
                                        : 'border-[#2C2C2C]/35 group-hover:border-[#2C2C2C] group-hover:scale-105'
                                }`}
                            >
                                <Image
                                    src={s.svg}
                                    alt={s.name}
                                    width={44}
                                    height={44}
                                    unoptimized
                                    className="w-full h-full object-cover"
                                />
                            </span>
                            <span
                                className={`text-[11px] font-heading leading-none truncate max-w-full ${
                                    isSelected ? 'font-bold text-[#2C2C2C]' : 'font-medium text-[#666666]'
                                }`}
                            >
                                {s.shortLabel}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
