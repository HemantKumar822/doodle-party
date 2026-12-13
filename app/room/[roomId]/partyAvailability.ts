import type { GameStatus } from '@/app/_types/game';

export type PartyAvailability = 'ended' | 'full' | null;

export function getPartyAvailability(
    status: GameStatus,
    playerCount: number,
    maxPlayers: number
): PartyAvailability {
    if (status === 'finished' || playerCount <= 0) return 'ended';
    if (playerCount >= maxPlayers) return 'full';
    return null;
}
