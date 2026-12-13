'use client';

import React, { useMemo } from 'react';
import { Check, Crown, Eye, Pencil } from 'lucide-react';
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
    rank: number;
    isDrawer: boolean;
    isLeader: boolean;
    hasGuessed: boolean;
    compact: boolean;
}

function getRankBadgeClass(rank: number): string {
    if (rank === 1) return 'bg-yellow-300 text-[#2C2C2C]';
    if (rank === 2) return 'bg-[#E5E7EB] text-[#2C2C2C]';
    if (rank === 3) return 'bg-[#FED7AA] text-[#2C2C2C]';
    return 'bg-paper-warm text-[#666666]';
}

/**
 * Individual player item - memoized for performance.
 * Uses PlayerAvatar so 1s timer ticks never regenerate SVGs.
 */
const PlayerItem = React.memo(function PlayerItem({
    player,
    rank,
    isDrawer,
    isLeader,
    hasGuessed,
    compact,
}: PlayerItemProps) {
    const showTopRankBadge = rank <= 3 || !compact;

    return (
        <div
            className={`flex items-center gap-2 transition-all relative shrink-0 border-2 border-[#2C2C2C] ${
                compact
                    ? 'px-2.5 py-1.5 rounded-xl sketch-shadow-sm'
                    : 'p-2.5 rounded-xl sketch-shadow-sm w-full'
            } ${
                isDrawer
                    ? 'bg-[#E5F4FF]'
                    : hasGuessed
                        ? 'bg-[#F0FFE5]'
                        : 'bg-paper'
            } ${!player.is_connected ? 'opacity-50 grayscale' : ''}`}
        >
            {/* Rank Badge */}
            {showTopRankBadge && (
                <span
                    className={`shrink-0 px-1.5 py-0.5 rounded-md border border-[#2C2C2C] font-mono text-[10px] font-bold leading-none tabular-nums ${getRankBadgeClass(rank)}`}
                    title={`Rank #${rank}`}
                >
                    #{rank}
                </span>
            )}

            {/* Avatar */}
            <div className={`relative shrink-0 ${compact ? 'w-8 h-8' : 'w-10 h-10'}`}>
                <div
                    className={`w-full h-full rounded-full overflow-hidden border-2 ${
                        isLeader ? 'border-amber-500' : 'border-[#2C2C2C]'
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
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-paper ${
                        player.is_connected ? 'bg-green-500' : 'bg-[#A1A1AA]'
                    }`}
                    title={player.is_connected ? 'Online' : 'Offline'}
                />

                {isLeader && (
                    <div
                        className="absolute -top-2 -right-1 w-4 h-4 rounded-full bg-yellow-300 border border-[#2C2C2C] flex items-center justify-center z-10"
                        title="Leader"
                    >
                        <Crown className="w-2.5 h-2.5 text-[#2C2C2C] stroke-[2.5]" />
                    </div>
                )}

                {player.is_spectator && (
                    <div
                        className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center backdrop-blur-[1px]"
                        title="Spectator Mode"
                    >
                        <Eye className="w-3.5 h-3.5 text-white stroke-[2.5]" />
                    </div>
                )}
            </div>

            {/* Name + Non-overlapping HOST pill + Score */}
            <div className={`min-w-0 ${compact ? 'max-w-[96px]' : 'flex-1'}`}>
                <div className="flex items-center gap-1 min-w-0">
                    <span
                        className={`font-heading font-bold truncate leading-tight ${
                            compact ? 'text-xs' : 'text-sm'
                        } ${isDrawer ? 'text-[#2563EB]' : 'text-[#2C2C2C]'}`}
                    >
                        {player.display_name}
                    </span>
                    {player.is_host && (
                        <span
                            className="shrink-0 text-[9px] font-mono font-bold bg-[#2C2C2C] text-white px-1.5 py-0.5 rounded-full leading-none tracking-wider"
                            title="Host"
                        >
                            HOST
                        </span>
                    )}
                </div>
                <div className="text-[11px] text-[#666666] font-mono font-bold tabular-nums leading-tight mt-0.5">
                    {player.score} pts
                </div>
            </div>

            {/* Turn Status Icon */}
            {isDrawer && (
                <span
                    className="shrink-0 w-6 h-6 rounded-full bg-blue-200 border border-[#2C2C2C] flex items-center justify-center text-[#2C2C2C]"
                    title="Drawing"
                >
                    <Pencil className="w-3.5 h-3.5 stroke-[2.5]" />
                </span>
            )}
            {hasGuessed && !isDrawer && (
                <span
                    className="shrink-0 w-6 h-6 rounded-full bg-green-300 border border-[#2C2C2C] flex items-center justify-center text-[#2C2C2C]"
                    title="Guessed correctly"
                >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                </span>
            )}
        </div>
    );
});

/**
 * PlayerList - Live-sorted adaptive player roster.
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
    const sortedPlayers = useMemo(() => {
        return [...players].sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            const orderA = a.turn_order ?? Number.MAX_SAFE_INTEGER;
            const orderB = b.turn_order ?? Number.MAX_SAFE_INTEGER;
            if (orderA !== orderB) return orderA - orderB;
            return a.joined_at.localeCompare(b.joined_at);
        });
    }, [players]);

    const maxScore = useMemo(
        () => Math.max(...players.map(p => p.score), 0),
        [players]
    );

    const containerClass =
        layout === 'strip'
            ? 'w-full shrink-0 flex flex-row gap-2 overflow-x-auto items-center px-2.5 py-2 bg-paper border-b-2 border-[#2C2C2C]'
            : layout === 'vertical'
                ? 'w-full flex flex-col gap-2 overflow-y-auto p-2.5'
                : 'w-full shrink-0 flex flex-row md:flex-col gap-2 overflow-x-auto md:overflow-y-auto px-2.5 py-2 md:p-2.5 bg-paper md:bg-transparent border-b-2 border-[#2C2C2C] md:border-b-0';

    const isCompact = layout === 'strip';

    return (
        <div className={containerClass}>
            {sortedPlayers.map((player, index) => (
                <PlayerItem
                    key={player.id}
                    player={player}
                    rank={index + 1}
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
