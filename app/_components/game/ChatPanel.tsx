'use client';

import React, { useRef, useEffect } from 'react';
import { GAME_LIMITS } from '@/app/_config/gameConfig';

interface Message {
    id?: string;
    name?: string;
    guess_text: string;
    is_correct: boolean;
}

interface ChatPanelProps {
    messages: Message[];
    isDrawer: boolean;
    isSpectator?: boolean;
    guess: string;
    onGuessChange: (value: string) => void;
    onSubmitGuess: (e: React.FormEvent) => void;
    isOpen: boolean;
    onToggle: () => void;
    unreadCount?: number;
    /** When true, renders the full chat body inline inside a parent container (e.g. tablet tab) */
    embedded?: boolean;
}

/**
 * ChatPanel - Adaptive chat & guess input.
 * - Mobile (<768px): Bottom guess bar + toggleable chat history drawer with unread badge.
 * - Embedded (768px-1023px tablet tab) / Wide (1024px+): Full scrollable message log + input.
 */
function ChatPanel({
    messages,
    isDrawer,
    isSpectator = false,
    guess,
    onGuessChange,
    onSubmitGuess,
    isOpen,
    onToggle,
    unreadCount = 0,
    embedded = false,
}: ChatPanelProps) {
    const mobileChatRef = useRef<HTMLDivElement>(null);
    const desktopChatRef = useRef<HTMLDivElement>(null);

    // Auto-scroll to bottom on new messages
    useEffect(() => {
        if (mobileChatRef.current && isOpen) {
            mobileChatRef.current.scrollTop = mobileChatRef.current.scrollHeight;
        }
        if (desktopChatRef.current) {
            desktopChatRef.current.scrollTop = desktopChatRef.current.scrollHeight;
        }
    }, [messages, isOpen]);

    const renderMessages = () => {
        if (messages.length === 0) {
            return (
                <div className="text-center text-[#666666] py-8">
                    <p className="text-2xl mb-2">💬</p>
                    <p className="text-sm">No guesses yet...</p>
                </div>
            );
        }

        return messages.map((m, i) => (
            <div
                key={m.id || i}
                className={`text-sm px-1.5 py-0.5 rounded ${m.is_correct
                    ? 'text-green-700 font-bold bg-green-50'
                    : 'text-[#2C2C2C]'
                    }`}
            >
                <span className="font-semibold">{m.name}: </span>
                {m.is_correct ? (
                    <span>🎉 Guessed correctly!</span>
                ) : (
                    <span className="break-words">{m.guess_text}</span>
                )}
            </div>
        ));
    };

    const renderInput = (compact: boolean) => {
        if (isSpectator) {
            return (
                <div className="p-2.5 border-t-2 border-dashed border-purple-300 font-bold text-center text-xs sm:text-sm text-purple-700 bg-purple-50">
                    👀 Spectator Mode — Watch only
                </div>
            );
        }

        if (isDrawer) {
            return (
                <div className="p-2.5 border-t-2 border-dashed border-[#D9D0BE] font-bold text-center text-xs sm:text-sm text-[#666666] bg-paper-warm">
                    ✏️ You are drawing!
                </div>
            );
        }

        return (
            <form
                onSubmit={onSubmitGuess}
                className={`flex gap-2 items-center shrink-0 ${compact ? 'p-2 bg-white border-t-2 border-[#2C2C2C]' : 'p-3 border-t-2 border-dashed border-[#D9D0BE] bg-paper-warm'}`}
            >
                <input
                    className="flex-1 min-w-0 border-2 border-[#2C2C2C] rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-4 focus:ring-yellow-200 transition-all"
                    placeholder="Type a guess..."
                    value={guess}
                    onChange={e => onGuessChange(e.target.value)}
                    maxLength={GAME_LIMITS.MAX_GUESS_LENGTH}
                    aria-label="Enter your guess"
                />
                <button
                    type="submit"
                    className="py-2 px-4 text-sm font-display font-bold bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C] rounded-lg shrink-0 ink-press"
                    aria-label="Send guess"
                >
                    Send
                </button>
            </form>
        );
    };

    if (embedded) {
        return (
            <div className="flex flex-col flex-1 min-h-0 bg-white">
                <div
                    className="flex-1 overflow-y-auto p-2.5 space-y-1.5 bg-paper"
                    ref={desktopChatRef}
                    role="log"
                    aria-label="Chat messages"
                >
                    {renderMessages()}
                </div>
                {renderInput(false)}
            </div>
        );
    }

    return (
        <>
            {/* Mobile (<768px): Drawer + Persistent Bottom Bar */}
            <div className="md:hidden shrink-0 z-30 bg-white pb-safe">
                {/* Expandable Chat History Drawer */}
                {isOpen && (
                    <div className="fixed inset-x-0 bottom-[56px] pb-safe z-40 px-2">
                        <div className="bg-white border-2 border-[#2C2C2C] rounded-t-xl shadow-[0_-4px_16px_rgba(44,44,44,0.18)] flex flex-col max-h-[45dvh]">
                            <div className="flex items-center justify-between px-3 py-2 border-b-2 border-[#E8E0CF] bg-paper-warm rounded-t-xl">
                                <span className="font-display font-bold text-sm text-[#2C2C2C]">
                                    💬 Chat History ({messages.length})
                                </span>
                                <button
                                    type="button"
                                    onClick={onToggle}
                                    className="px-2 py-0.5 text-xs font-bold rounded border border-[#2C2C2C] bg-white hover:bg-paper-muted"
                                    aria-label="Close chat history"
                                >
                                    Close ✕
                                </button>
                            </div>
                            <div
                                ref={mobileChatRef}
                                className="flex-1 overflow-y-auto p-2.5 space-y-1.5 bg-paper min-h-[120px]"
                                role="log"
                                aria-label="Chat messages"
                            >
                                {renderMessages()}
                            </div>
                        </div>
                    </div>
                )}

                {/* Bottom Guess / Status Bar + Chat Drawer Toggle */}
                <div className="flex items-stretch border-t-2 border-[#2C2C2C] bg-white">
                    <button
                        type="button"
                        onClick={onToggle}
                        className={`relative px-3 flex items-center justify-center gap-1 border-r-2 border-[#2C2C2C] font-bold text-xs shrink-0 transition-colors ${isOpen ? 'bg-yellow-200 text-[#2C2C2C]' : 'bg-paper-warm text-[#2C2C2C] hover:bg-paper-muted'
                            }`}
                        aria-label={isOpen ? 'Hide chat history' : 'Show chat history'}
                        aria-expanded={isOpen}
                    >
                        <span>💬</span>
                        <span className="hidden xs:inline">Chat</span>
                        {unreadCount > 0 && !isOpen && (
                            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold tabular-nums flex items-center justify-center border border-[#2C2C2C]">
                                {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                        )}
                    </button>

                    <div className="flex-1 min-w-0">
                        {isSpectator ? (
                            <div className="p-2.5 text-center text-xs font-bold text-purple-700 bg-purple-50">
                                👀 Spectator Mode — Watch only
                            </div>
                        ) : !isDrawer ? (
                            <form onSubmit={onSubmitGuess} className="p-1.5 flex gap-1.5 items-center bg-white">
                                <input
                                    className="flex-1 min-w-0 border-2 border-[#2C2C2C] rounded-lg px-2.5 py-1.5 text-sm bg-paper focus:outline-none focus:ring-2 focus:ring-yellow-200"
                                    placeholder="Type a guess..."
                                    value={guess}
                                    onChange={e => onGuessChange(e.target.value)}
                                    maxLength={GAME_LIMITS.MAX_GUESS_LENGTH}
                                    aria-label="Enter your guess"
                                />
                                <button
                                    type="submit"
                                    className="py-1.5 px-3.5 text-sm font-display font-bold bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C] rounded-lg shrink-0 ink-press"
                                    aria-label="Send"
                                >
                                    Send
                                </button>
                            </form>
                        ) : (
                            <div className="p-2.5 text-center text-xs font-bold text-[#666666] bg-paper-warm">
                                ✏️ You are drawing!
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Wide (1024px+): Fixed Right Sidebar */}
            <div className="hidden lg:flex lg:flex-col lg:w-80 lg:shrink-0 lg:sketchy-border lg:shadow-[4px_4px_0px_#2C2C2C] lg:bg-white lg:overflow-hidden">
                <div
                    className="flex-1 overflow-y-auto p-3 space-y-1.5 bg-paper"
                    ref={desktopChatRef}
                    role="log"
                    aria-label="Chat messages"
                >
                    {renderMessages()}
                </div>
                {renderInput(false)}
            </div>
        </>
    );
}

export default React.memo(ChatPanel);
