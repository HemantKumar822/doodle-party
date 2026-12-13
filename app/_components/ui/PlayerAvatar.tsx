'use client';

import React, { useMemo } from 'react';
import Image from 'next/image';
import { generateAvatarSvg, defaultAvatarConfig } from '@/app/_components/AvatarSelector';

interface PlayerAvatarProps {
    avatar?: { style?: string; seed?: string } | null;
    fallbackSeed?: string;
    alt: string;
    size?: number;
    className?: string;
}

/**
 * Memoized PlayerAvatar using next/image (unoptimized for inline data URIs).
 * Prevents 1s SVG re-generation when parent timer state ticks.
 */
function PlayerAvatar({
    avatar,
    fallbackSeed = 'player123',
    alt,
    size = 48,
    className = 'w-full h-full object-cover',
}: PlayerAvatarProps) {
    const fallback = defaultAvatarConfig();
    const style = avatar?.style || fallback.style;
    const seed = avatar?.seed || fallbackSeed || fallback.seed;

    const src = useMemo(
        () => generateAvatarSvg({ style, seed }, size),
        [style, seed, size]
    );

    return (
        <Image
            src={src}
            alt={alt}
            width={size}
            height={size}
            unoptimized
            className={className}
        />
    );
}

export default React.memo(PlayerAvatar);
