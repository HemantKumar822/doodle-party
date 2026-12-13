'use client';

import React, { useMemo } from 'react';
import { Player } from '@/app/_types/game';
import PlayerAvatar from '@/app/_components/ui/PlayerAvatar';

interface PlayerListProps {
    players: Player[];
    currentDrawerId?: string;
    correctGuessers?: Set<string>;
    layout?: 'responsive' | 'vertical' | 'strip';
}

interface PlayerItemProps {
    player: Player;
    isDrawer: boolean;
    isLeader: boolean;
    hasGuessed: boolean;
    compact: boolean;
}

/**
 * Individual player item - memoized for performance.
 * Uses PlayerAvatar so 1s timer ticks never regenerate SVGs.
 */
const PlayerItem = React.memo(function PlayerItem({
    player,
    isDrawer,
    isLeader,
    hasGuessed,
    compact,
}: PlayerItemProps) {
    return (
        <div
            className={`flex items-center gap-2 transition-all relative shrink-0 ${compact
                ? 'px-2 py-1 border-2 rounded-lg'
                : 'p-2 sketchy-border w-full'
                } ${isDrawer
                    ? 'border-blue-500 bg-blue-50 shadow-md'
                    : 'border-[#2C2C2C] bg-white shadow-sm'
                } ${!player.is_connected ? 'opacity-50 grayscale' : ''}`}
        >
            <div className={`relative shrink-0 ${compact ? 'w-8 h-8' : 'w-10 h-10'}`}>
                <div
                    className={`w-full h-full rounded-full overflow-hidden border ${isLeader ? 'border-yellow-400 ring-1 ring-yellow-200' : 'border-[#2C2C2C]'
                        } bg-paper-warm`}
                >
                    <PlayerAvatar
                        avatar={player.avatar}
                        fallbackSeed={player.id}
                        alt={player.display_name}
                        size={compact ? 32 : 40}
                    />
                </div>
                {/* Online/Offline Indicator */}
                <div
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white shadow-sm ${player.is_connected ? 'bg-green-500' : 'bg-[#A1A1AA]'
                        }`}
                    title={player.is_connected ? 'Online' : 'Offline'}
                />
                {player.is_host && (
                    <div
                        className="absolute -bottom-2 left-1/2 -translate-x-1/2 text-[9px] font-display bg-[#2C2C2C] text-white border border-white px-1.5 py-0.5 rounded-full shadow-sm font-bold tracking-wider leading-none z-10"
                        title="Host"
                    >
                        HOST
                    </div>
                )}
                {isLeader && (
                    <div
                        className="absolute -top-3 left-1/2 -translate-x-1/2 text-sm filter drop-shadow-sm animate-bounce-slow z-10"
                        title="Leader"
                    >
                        👑
                    </div>
                )}
                {player.is_spectator && (
                    <div
                        className="absolute inset-0 bg-black/35 rounded-full flex items-center justify-center backdrop-blur-[1px]"
                        title="Spectator Mode"
                    >
                        <span className="text-white drop-shadow-md text-xs">👀</span>
                    </div>
                )}
            </div>

            <div className={`min-w-0 ${compact ? 'max-w-[84px]' : 'flex-1'}`}>
                <div className={`font-bold truncate leading-tight ${compact ? 'text-xs' : 'text-sm'} ${isDrawer ? 'text-blue-600' : 'text-[#2C2C2C]'}`}>
                    {player.display_name}
                </div>
                <div className="text-[11px] text-[#666666] font-mono font-bold tabular-nums leading-tight">
                    {player.score} pts
                </div>
            </div>

            {isDrawer && (
                <span className={compact ? 'text-sm' : 'text-base'} title="Drawing">
                    ✏️
                </span>
            )}
            {hasGuessed && !isDrawer && (
                <span className="text-green-600 font-bold text-sm" title="Guessed correctly">
                    ✓
                </span>
            )}
        </div>
    );
});

/**
 * PlayerList - Adaptive player roster.
 * - strip: compact horizontal strip (mobile <768px)
 * - vertical: full vertical list (tablet tabbed panel & desktop left column)
 * - responsive: strip on <768px, vertical on >=768px
 */
function PlayerList({
    players,
    currentDrawerId,
    correctGuessers,
    layout = 'responsive',
}: PlayerListProps) {
    const maxScore = useMemo(
        () => Math.max(...players.map(p => p.score), 0),
        [players]
    );

    const containerClass =
        layout === 'strip'
            ? 'w-full shrink-0 flex flex-row gap-2 overflow-x-auto items-center px-2 py-1.5 bg-white border-b-2 border-[#2C2C2C]'
            : layout === 'vertical'
                ? 'w-full flex flex-col gap-2 overflow-y-auto p-2'
                : 'w-full shrink-0 flex flex-row md:flex-col gap-2 overflow-x-auto md:overflow-y-auto px-2 py-1.5 md:p-2 bg-white md:bg-transparent border-b-2 border-[#2C2C2C] md:border-b-0';

    const isCompact = layout === 'strip';

    return (
        <div className={containerClass}>
            {players.map(player => (
                <PlayerItem
                    key={player.id}
                    player={player}
                    isDrawer={player.id === currentDrawerId}
                    isLeader={player.score > 0 && player.score === maxScore}
                    hasGuessed={Boolean(correctGuessers?.has(player.id))}
                    compact={isCompact}
                />
            ))}
        </div>
    );
}

export default React.memo(PlayerList);
