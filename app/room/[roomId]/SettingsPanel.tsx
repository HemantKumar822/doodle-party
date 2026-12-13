'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Room, RoomSettings } from '@/app/_types/game';
import { DEFAULT_SETTINGS, GAME_TIMERS, SETTINGS_OPTIONS } from '@/app/_config/gameConfig';
import { GAME_MODE_CONFIG, shouldShowHints } from '@/app/_lib/gameModes';

interface SettingsPanelProps {
    room: Room;
    isHost: boolean;
}

const DRAW_TIME_OPTIONS = SETTINGS_OPTIONS.DRAW_TIME;
const ROUNDS_OPTIONS = SETTINGS_OPTIONS.ROUNDS;
const MAX_PLAYERS_OPTIONS = SETTINGS_OPTIONS.MAX_PLAYERS;
const WORD_COUNT_OPTIONS = SETTINGS_OPTIONS.WORD_COUNT;
const GAME_MODE_OPTIONS = SETTINGS_OPTIONS.GAME_MODES;

export default function SettingsPanel({ room, isHost }: SettingsPanelProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [pendingSettings, setPendingSettings] = useState<{
        from: RoomSettings | undefined;
        values: RoomSettings;
    } | null>(null);
    const [saving, setSaving] = useState(false);

    const baseSettings = room.settings || DEFAULT_SETTINGS;
    const settings =
        pendingSettings && pendingSettings.from === room.settings
            ? pendingSettings.values
            : baseSettings;

    const updateSetting = async <K extends keyof RoomSettings>(key: K, value: RoomSettings[K]) => {
        if (!isHost) return;

        const newSettings = { ...settings, [key]: value };
        setPendingSettings({ from: room.settings, values: newSettings });

        // Persist to local storage for next time
        localStorage.setItem('doodleparty_settings', JSON.stringify(newSettings));

        setSaving(true);
        const { error } = await supabase.from('rooms').update({
            settings: newSettings,
            // Also update max_rounds to keep it in sync
            max_rounds: key === 'rounds' ? value as number : settings.rounds
        }).eq('id', room.id);

        if (error) {
            setPendingSettings(null);
        }
        setSaving(false);
    };

    const activeMode = settings.game_mode || 'classic';
    const modeConfig = GAME_MODE_CONFIG[activeMode];
    const hintsAllowed = shouldShowHints(activeMode);

    if (!isHost) {
        // Non-host sees read-only settings summary including mode & hints
        return (
            <div className="sketchy-border bg-paper-warm p-3 sm:p-4 mb-5">
                <div className="text-sm text-[#2C2C2C] text-center flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                    <span className="font-bold">
                        {modeConfig.emoji} {modeConfig.name}
                    </span>
                    <span className="text-[#666666]">•</span>
                    <span className="tabular-nums">{settings.rounds} rounds</span>
                    <span className="text-[#666666]">•</span>
                    <span className="tabular-nums">{settings.draw_time}s draw time</span>
                    <span className="text-[#666666]">•</span>
                    <span className="tabular-nums">{settings.word_count} words</span>
                    <span className="text-[#666666]">•</span>
                    <span>
                        Hints: {hintsAllowed ? (settings.hints_enabled ? 'On' : 'Off') : 'Off (Speed)'}
                    </span>
                </div>
            </div>
        );
    }

    return (
        <div className="mb-5">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="w-full sketchy-border bg-white p-3 flex items-center justify-between hover:bg-paper-warm transition-colors"
            >
                <span className="font-display font-bold text-lg">⚙️ Game Settings</span>
                <span className={`transform transition-transform ${isOpen ? 'rotate-180' : ''}`}>▼</span>
            </button>

            {isOpen && (
                <div className="sketchy-border bg-white p-4 mt-2 space-y-4 shadow-[4px_4px_0px_#2C2C2C]">
                    {saving && <div className="text-xs text-[#666666] text-right">Saving...</div>}

                    {/* Draw Time */}
                    <div>
                        <label className="block text-sm font-bold mb-2">⏱️ Draw Time</label>
                        <div className="flex flex-wrap gap-2">
                            {DRAW_TIME_OPTIONS.map(t => (
                                <button
                                    key={t}
                                    onClick={() => updateSetting('draw_time', t)}
                                    className={`px-3 py-1 border-2 rounded-lg font-bold transition-all ${settings.draw_time === t
                                        ? 'border-black bg-yellow-200 scale-105'
                                        : 'border-gray-300 hover:border-black'
                                        }`}
                                >
                                    {t}s
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Rounds */}
                    <div>
                        <label className="block text-sm font-bold mb-2">🔄 Rounds</label>
                        <div className="flex flex-wrap gap-2">
                            {ROUNDS_OPTIONS.map(r => (
                                <button
                                    key={r}
                                    onClick={() => updateSetting('rounds', r)}
                                    className={`px-3 py-1 border-2 rounded-lg font-bold transition-all ${settings.rounds === r
                                        ? 'border-black bg-yellow-200 scale-105'
                                        : 'border-gray-300 hover:border-black'
                                        }`}
                                >
                                    {r}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Max Players */}
                    <div>
                        <label className="block text-sm font-bold mb-2">👥 Max Players</label>
                        <div className="flex flex-wrap gap-2">
                            {MAX_PLAYERS_OPTIONS.map(p => (
                                <button
                                    key={p}
                                    onClick={() => updateSetting('max_players', p)}
                                    className={`px-3 py-1 border-2 rounded-lg font-bold transition-all ${settings.max_players === p
                                        ? 'border-black bg-yellow-200 scale-105'
                                        : 'border-gray-300 hover:border-black'
                                        }`}
                                >
                                    {p}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Word Count */}
                    <div>
                        <label className="block text-sm font-bold mb-2">📝 Word Choices</label>
                        <div className="flex flex-wrap gap-2">
                            {WORD_COUNT_OPTIONS.map(w => (
                                <button
                                    key={w}
                                    onClick={() => updateSetting('word_count', w)}
                                    className={`px-3 py-1 border-2 rounded-lg font-bold transition-all ${settings.word_count === w
                                        ? 'border-black bg-yellow-200 scale-105'
                                        : 'border-gray-300 hover:border-black'
                                        }`}
                                >
                                    {w}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Hints Toggle */}
                    <div>
                        <label className="block text-sm font-bold mb-2">💡 Word Hints</label>
                        <button
                            onClick={() => hintsAllowed && updateSetting('hints_enabled', !settings.hints_enabled)}
                            disabled={!hintsAllowed}
                            className={`w-full p-3 border-2 rounded-lg flex items-center justify-between transition-all ${!hintsAllowed
                                ? 'border-[#D9D0BE] bg-paper-warm opacity-75 cursor-not-allowed'
                                : settings.hints_enabled
                                    ? 'border-green-600 bg-green-100'
                                    : 'border-[#D9D0BE] hover:border-[#2C2C2C]'
                                }`}
                        >
                            <div>
                                <div className="font-bold text-left">
                                    {!hintsAllowed
                                        ? '⚡ Disabled in Speed Draw'
                                        : settings.hints_enabled
                                            ? '✅ Enabled'
                                            : '❌ Disabled'}
                                </div>
                                <div className="text-xs text-[#666666] text-left">
                                    {!hintsAllowed
                                        ? 'Hints are turned off automatically in Speed Draw mode.'
                                        : `Reveal 1 letter every ${GAME_TIMERS.HINT_INTERVAL_SECONDS} seconds`}
                                </div>
                            </div>
                            <div className={`w-12 h-6 rounded-full transition-all shrink-0 ${hintsAllowed && settings.hints_enabled ? 'bg-green-500' : 'bg-[#D9D0BE]'}`}>
                                <div className={`w-5 h-5 bg-white rounded-full shadow-md transform transition-transform ${hintsAllowed && settings.hints_enabled ? 'translate-x-6' : 'translate-x-0.5'} mt-0.5`} />
                            </div>
                        </button>
                    </div>

                    {/* Game Mode */}
                    <div>
                        <label className="block text-sm font-bold mb-2">🎮 Game Mode</label>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            {GAME_MODE_OPTIONS.map(mode => (
                                <button
                                    key={mode.value}
                                    onClick={() => updateSetting('game_mode', mode.value)}
                                    className={`p-3 border-2 rounded-lg text-left transition-all ${settings.game_mode === mode.value
                                        ? 'border-black bg-yellow-200'
                                        : 'border-gray-300 hover:border-black'
                                        }`}
                                >
                                    <div className="font-bold">{mode.label}</div>
                                    <div className="text-xs text-gray-600">{mode.desc}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
