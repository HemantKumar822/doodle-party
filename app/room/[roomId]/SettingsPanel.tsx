'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { GameMode, Room, RoomSettings } from '@/app/_types/game';
import { DEFAULT_SETTINGS, GAME_TIMERS, SETTINGS_OPTIONS } from '@/app/_config/gameConfig';
import {
    GAME_MODE_CONFIG,
    getEffectiveDrawTime,
    getRelaySegmentTime,
    shouldShowHints,
} from '@/app/_lib/gameModes';
import { useToast } from '@/app/_components/ui/Toast';
import { Clock3, Lightbulb, Settings2, Users } from 'lucide-react';
import logger from '@/app/_lib/logger';

interface SettingsPanelProps {
    room: Room;
    isHost: boolean;
    playerCount: number;
}

const DRAW_TIME_OPTIONS = SETTINGS_OPTIONS.DRAW_TIME;
const ROUNDS_OPTIONS = SETTINGS_OPTIONS.ROUNDS;
const MAX_PLAYERS_OPTIONS = SETTINGS_OPTIONS.MAX_PLAYERS;
const WORD_COUNT_OPTIONS = SETTINGS_OPTIONS.WORD_COUNT;

export default function SettingsPanel({ room, isHost, playerCount }: SettingsPanelProps) {
    const [isOpen, setIsOpen] = useState(!isHost);
    const [pendingSettings, setPendingSettings] = useState<{
        from: RoomSettings | undefined;
        values: RoomSettings;
    } | null>(null);
    const [saving, setSaving] = useState(false);
    const toast = useToast();

    const baseSettings = room.settings || DEFAULT_SETTINGS;
    const settings =
        pendingSettings && pendingSettings.from === room.settings
            ? pendingSettings.values
            : baseSettings;

    const updateSetting = async <K extends keyof RoomSettings>(key: K, value: RoomSettings[K]) => {
        if (!isHost) return;

        const newSettings = { ...settings, [key]: value };
        setPendingSettings({ from: room.settings, values: newSettings });
        localStorage.setItem('doodleparty_settings', JSON.stringify(newSettings));
        setSaving(true);

        try {
            const { error } = await supabase.from('rooms').update({
                settings: newSettings,
                max_rounds: key === 'rounds' ? value as number : settings.rounds,
            }).eq('id', room.id);
            if (error) throw error;
        } catch (error) {
            setPendingSettings(null);
            logger.error('Failed to save room settings', { context: 'room', data: error });
            toast.error('Could not save settings. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const activeMode = settings.game_mode || 'classic';
    const hintsAllowed = shouldShowHints(activeMode);
    const modeCards: { value: GameMode; tone: string }[] = [
        { value: 'classic', tone: 'bg-[#FFF4E5]' },
        { value: 'speed', tone: 'bg-[#FFE5E5]' },
        { value: 'relay', tone: 'bg-[#E5F4FF]' },
    ];
    const visibleModes = isHost ? modeCards : modeCards.filter(mode => mode.value === activeMode);

    const modeClock = (gameMode: GameMode) => {
        const modeSettings = { ...settings, game_mode: gameMode };
        if (gameMode === 'speed') {
            return `${settings.draw_time}s → ${getEffectiveDrawTime(modeSettings)}s/turn`;
        }
        if (gameMode === 'relay') {
            return `${settings.draw_time}s → ${getRelaySegmentTime(modeSettings)}s × ${GAME_MODE_CONFIG.relay.relayPasses} passes`;
        }
        return `${settings.draw_time}s per turn`;
    };

    return (
        <section className="rounded-2xl border-[2.5px] border-[#2C2C2C] bg-white shadow-[4px_4px_0px_#2C2C2C]" aria-labelledby="settings-heading">
            <button
                type="button"
                onClick={() => setIsOpen(open => !open)}
                aria-expanded={isOpen}
                aria-controls="lobby-settings-content"
                className="flex w-full items-center justify-between rounded-t-2xl p-4 text-left lg:hidden"
            >
                <span className="flex items-center gap-2 font-display text-lg font-bold text-[#2C2C2C]">
                    <Settings2 aria-hidden="true" className="h-5 w-5" />
                    Game Settings
                </span>
                <span aria-hidden="true" className={`transition-transform ${isOpen ? 'rotate-180' : ''}`}>⌄</span>
            </button>

            <div id="lobby-settings-content" className={`${isOpen ? 'block' : 'hidden'} space-y-3 xl:space-y-4 p-3.5 xl:p-5 lg:block`}>
                <div className="hidden items-center justify-between lg:flex">
                    <h2 id="settings-heading" className="font-display text-lg xl:text-xl font-bold text-[#2C2C2C]">Game Settings</h2>
                    {saving && <span className="text-xs font-semibold text-[#666666]" role="status">Saving...</span>}
                </div>
                {saving && <div className="text-right text-xs font-semibold text-[#666666] lg:hidden" role="status">Saving...</div>}

                <div>
                    <h3 className="mb-1.5 xl:mb-2 text-xs font-bold uppercase tracking-wide text-[#666666]">Visual Mode</h3>
                    <div className={`grid grid-cols-1 ${isHost ? 'lg:grid-cols-3' : ''} gap-2 xl:gap-2.5`}>
                        {visibleModes.map(mode => {
                            const config = GAME_MODE_CONFIG[mode.value];
                            const selected = activeMode === mode.value;
                            return (
                                <button
                                    key={mode.value}
                                    type="button"
                                    onClick={() => isHost && void updateSetting('game_mode', mode.value)}
                                    disabled={!isHost || saving}
                                    aria-pressed={selected}
                                    className={`flex flex-col justify-between rounded-xl border-2 p-2.5 xl:p-3 text-left transition-all ${mode.tone} ${selected ? 'border-[#2C2C2C] shadow-[3px_3px_0px_#2C2C2C]' : 'border-[#2C2C2C]/30'} ${isHost ? 'hover:-translate-y-0.5 hover:border-[#2C2C2C] cursor-pointer' : 'cursor-default'}`}
                                >
                                    <div>
                                        <span className="flex items-center justify-between gap-1.5">
                                            <span className="font-display text-sm xl:text-base font-bold text-[#2C2C2C]">{config.name}</span>
                                            {selected && <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#2C2C2C]">Active</span>}
                                        </span>
                                        <span className="mt-1 block line-clamp-2 text-[11px] xl:text-xs text-[#555555]">{config.description}</span>
                                    </div>
                                    <span className="mt-2 flex items-center gap-1.5 text-[11px] xl:text-xs font-bold tabular-nums text-[#2C2C2C]">
                                        <Clock3 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                                        {modeClock(mode.value)}
                                    </span>
                                    {mode.value === 'relay' && selected && playerCount < 3 && (
                                        <span className="mt-1 block text-[11px] text-[#555555]">
                                            Best with 3+ players (with {playerCount}, players may draw multiple passes).
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {!isHost && (
                    <div className="flex flex-wrap gap-2" aria-label="Current game rules">
                        <span className="rounded-full border border-[#2C2C2C]/20 bg-paper-warm px-3 py-1 text-xs xl:text-sm font-bold">{settings.rounds} rounds</span>
                        <span className="rounded-full border border-[#2C2C2C]/20 bg-paper-warm px-3 py-1 text-xs xl:text-sm font-bold">{settings.word_count} words</span>
                        <span className="rounded-full border border-[#2C2C2C]/20 bg-paper-warm px-3 py-1 text-xs xl:text-sm font-bold">{settings.max_players} max players</span>
                        <span className="rounded-full border border-[#2C2C2C]/20 bg-paper-warm px-3 py-1 text-xs xl:text-sm font-bold">
                            Hints {hintsAllowed ? (settings.hints_enabled ? 'On' : 'Off') : 'Off in Speed'}
                        </span>
                    </div>
                )}

                {isHost && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 xl:gap-3.5">
                        <div>
                            <label className="mb-1 xl:mb-1.5 flex items-center gap-1.5 text-xs xl:text-sm font-bold text-[#2C2C2C]">
                                <Clock3 aria-hidden="true" className="h-3.5 w-3.5" /> Draw Time
                            </label>
                            <div className="flex flex-wrap gap-1.5">
                                {DRAW_TIME_OPTIONS.map(time => (
                                    <button key={time} type="button" onClick={() => void updateSetting('draw_time', time)} disabled={saving} aria-pressed={settings.draw_time === time} className={`rounded-lg border-2 px-2.5 py-0.5 xl:px-3 xl:py-1 text-xs xl:text-sm font-bold transition-all cursor-pointer ${settings.draw_time === time ? 'border-[#2C2C2C] bg-yellow-200' : 'border-gray-300 hover:border-[#2C2C2C]'}`}>
                                        {time}s
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 xl:mb-1.5 block text-xs xl:text-sm font-bold text-[#2C2C2C]">Rounds</label>
                            <div className="flex flex-wrap gap-1.5">
                                {ROUNDS_OPTIONS.map(rounds => (
                                    <button key={rounds} type="button" onClick={() => void updateSetting('rounds', rounds)} disabled={saving} aria-pressed={settings.rounds === rounds} className={`rounded-lg border-2 px-2.5 py-0.5 xl:px-3 xl:py-1 text-xs xl:text-sm font-bold transition-all cursor-pointer ${settings.rounds === rounds ? 'border-[#2C2C2C] bg-yellow-200' : 'border-gray-300 hover:border-[#2C2C2C]'}`}>
                                        {rounds}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 xl:mb-1.5 flex items-center gap-1.5 text-xs xl:text-sm font-bold text-[#2C2C2C]">
                                <Users aria-hidden="true" className="h-3.5 w-3.5" /> Max Players
                            </label>
                            <div className="flex flex-wrap gap-1.5">
                                {MAX_PLAYERS_OPTIONS.map(maxPlayers => (
                                    <button key={maxPlayers} type="button" onClick={() => void updateSetting('max_players', maxPlayers)} disabled={saving} aria-pressed={settings.max_players === maxPlayers} className={`rounded-lg border-2 px-2.5 py-0.5 xl:px-3 xl:py-1 text-xs xl:text-sm font-bold transition-all cursor-pointer ${settings.max_players === maxPlayers ? 'border-[#2C2C2C] bg-yellow-200' : 'border-gray-300 hover:border-[#2C2C2C]'}`}>
                                        {maxPlayers}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 xl:mb-1.5 block text-xs xl:text-sm font-bold text-[#2C2C2C]">Word Choices</label>
                            <div className="flex flex-wrap gap-1.5">
                                {WORD_COUNT_OPTIONS.map(count => (
                                    <button key={count} type="button" onClick={() => void updateSetting('word_count', count)} disabled={saving} aria-pressed={settings.word_count === count} className={`rounded-lg border-2 px-2.5 py-0.5 xl:px-3 xl:py-1 text-xs xl:text-sm font-bold transition-all cursor-pointer ${settings.word_count === count ? 'border-[#2C2C2C] bg-yellow-200' : 'border-gray-300 hover:border-[#2C2C2C]'}`}>
                                        {count}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="sm:col-span-2">
                            <label className="mb-1 xl:mb-1.5 flex items-center gap-1.5 text-xs xl:text-sm font-bold text-[#2C2C2C]">
                                <Lightbulb aria-hidden="true" className="h-3.5 w-3.5" /> Word Hints
                            </label>
                            <button
                                type="button"
                                onClick={() => hintsAllowed && void updateSetting('hints_enabled', !settings.hints_enabled)}
                                disabled={!hintsAllowed || saving}
                                aria-pressed={hintsAllowed && settings.hints_enabled}
                                className={`flex w-full items-center justify-between rounded-xl border-2 px-3 py-2 xl:p-3 transition-all cursor-pointer ${!hintsAllowed ? 'border-[#D9D0BE] bg-paper-warm opacity-75' : settings.hints_enabled ? 'border-green-600 bg-green-100' : 'border-[#D9D0BE] hover:border-[#2C2C2C]'}`}
                            >
                                <span>
                                    <span className="block text-left text-xs xl:text-sm font-bold">
                                        {!hintsAllowed ? 'Disabled in Speed Draw' : settings.hints_enabled ? 'Enabled' : 'Disabled'}
                                    </span>
                                    <span className="block text-left text-[11px] xl:text-xs text-[#666666]">
                                        {!hintsAllowed ? 'Hints are turned off in Speed Draw.' : `Reveal 1 letter every ${GAME_TIMERS.HINT_INTERVAL_SECONDS} seconds`}
                                    </span>
                                </span>
                                <span className={`h-5 w-10 xl:h-6 xl:w-11 shrink-0 rounded-full transition-all ${hintsAllowed && settings.hints_enabled ? 'bg-green-500' : 'bg-[#D9D0BE]'}`}>
                                    <span className={`mt-0.5 block h-4 w-4 xl:h-5 xl:w-5 rounded-full bg-white shadow-md transition-transform ${hintsAllowed && settings.hints_enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                                </span>
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
