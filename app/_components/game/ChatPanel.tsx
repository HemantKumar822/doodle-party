'use client';

import React, { useRef, useEffect } from 'react';
import { CheckCircle2, Eye, Flame, MessageCircle, Pencil, Send, X } from 'lucide-react';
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
    hasGuessedCorrectly?: boolean;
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
    hasGuessedCorrectly = false,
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
                <div className="text-center text-[#666666] py-8 flex flex-col items-center gap-2">
                    <MessageCircle className="w-7 h-7 stroke-[2] text-[#A1A1AA]" />
                    <p className="text-sm font-heading">No guesses yet...</p>
                </div>
            );
        }

        return messages.map((m, i) => {
            const isCloseMatch = Boolean(m.id?.startsWith('close-'));

            if (m.is_correct) {
                return (
                    <div
                        key={m.id || i}
                        className="text-sm px-2.5 py-1.5 rounded-xl bg-[#F0FFE5] border-2 border-green-500 text-green-900 font-semibold flex items-center gap-1.5"
                    >
                        <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0 stroke-[2.5]" />
                        <span className="truncate">
                            <span className="font-heading font-bold">{m.name}</span> guessed correctly!
                        </span>
                    </div>
                );
            }

            if (isCloseMatch) {
                return (
                    <div
                        key={m.id || i}
                        className="text-sm px-2.5 py-1.5 rounded-xl bg-[#FFF4E5] border-2 border-amber-400 text-amber-900 font-semibold flex items-center gap-1.5"
                    >
                        <Flame className="w-4 h-4 text-amber-600 shrink-0 stroke-[2.5]" />
                        <span className="break-words">{m.guess_text}</span>
                    </div>
                );
            }

            return (
                <div
                    key={m.id || i}
                    className="text-sm px-2.5 py-1.5 rounded-xl bg-paper-warm border border-[#E8E0CF] text-[#2C2C2C]"
                >
                    <span className="font-heading font-bold">{m.name}: </span>
                    <span className="break-words">{m.guess_text}</span>
                </div>
            );
        });
    };

    const renderInput = (compact: boolean) => {
        if (isSpectator) {
            return (
                <div className="p-2.5 border-t-2 border-dashed border-purple-300 font-heading font-bold text-center text-xs sm:text-sm text-purple-700 bg-purple-50 flex items-center justify-center gap-1.5">
                    <Eye className="w-4 h-4 stroke-[2.5]" />
                    <span>Spectator Mode — Watch only</span>
                </div>
            );
        }

        if (isDrawer) {
            return (
                <div className="p-2.5 border-t-2 border-dashed border-[#D9D0BE] font-heading font-bold text-center text-xs sm:text-sm text-[#666666] bg-paper-warm flex items-center justify-center gap-1.5">
                    <Pencil className="w-4 h-4 stroke-[2.5]" />
                    <span>You are drawing!</span>
                </div>
            );
        }

        if (hasGuessedCorrectly) {
            return (
                <div className="p-2.5 border-t-2 border-[#2C2C2C] font-heading font-bold text-center text-xs sm:text-sm text-green-800 bg-[#F0FFE5]">
                    🎉 You got it!
                </div>
            );
        }

        const isEmpty = !guess.trim();

        return (
            <form
                onSubmit={onSubmitGuess}
                className={`flex gap-2 items-center shrink-0 ${
                    compact
                        ? 'p-1.5 bg-paper'
                        : 'p-3 border-t-2 border-dashed border-[#D9D0BE] bg-paper-warm'
                }`}
            >
                <input
                    className={`flex-1 min-w-0 border-2 border-[#2C2C2C] rounded-xl text-sm bg-paper focus:outline-none focus:ring-4 focus:ring-yellow-300/70 transition-all ${
                        compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
                    }`}
                    placeholder="Type a guess..."
                    value={guess}
                    onChange={e => onGuessChange(e.target.value)}
                    maxLength={GAME_LIMITS.MAX_GUESS_LENGTH}
                    aria-label="Enter your guess"
                />
                <button
                    type="submit"
                    disabled={isEmpty}
                    className={`inline-flex items-center justify-center gap-1.5 font-heading font-bold text-sm rounded-xl shrink-0 ink-press cursor-pointer ${
                        compact ? 'py-1.5 px-3' : 'py-2 px-3.5'
                    } ${
                        isEmpty
                            ? 'bg-paper-muted text-[#666666]'
                            : 'bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C]'
                    }`}
                    aria-label="Send guess"
                >
                    <Send className="w-4 h-4 stroke-[2.5]" />
                    <span className="hidden sm:inline">Send</span>
                </button>
            </form>
        );
    };

    if (embedded) {
        return (
            <div className="flex flex-col flex-1 min-h-0 bg-paper">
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
            <div className="md:hidden shrink-0 z-30 bg-paper pb-safe">
                {/* Expandable Chat History Drawer */}
                {isOpen && (
                    <div className="fixed inset-x-0 bottom-[56px] pb-safe z-40 px-2">
                        <div className="bg-paper border-2 border-[#2C2C2C] rounded-t-2xl shadow-[0_-4px_16px_rgba(44,44,44,0.18)] flex flex-col max-h-[45dvh]">
                            <div className="flex items-center justify-between px-3 py-2 border-b-2 border-[#E8E0CF] bg-paper-warm rounded-t-2xl">
                                <span className="font-heading font-bold text-sm text-[#2C2C2C] flex items-center gap-1.5">
                                    <MessageCircle className="w-4 h-4 stroke-[2.5]" />
                                    <span>Chat History ({messages.length})</span>
                                </span>
                                <button
                                    type="button"
                                    onClick={onToggle}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-heading font-bold rounded-lg border-2 border-[#2C2C2C] bg-paper hover:bg-paper-muted cursor-pointer"
                                    aria-label="Close chat history"
                                >
                                    <span>Close</span>
                                    <X className="w-3.5 h-3.5 stroke-[2.5]" />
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
                <div className="flex items-stretch border-t-2 border-[#2C2C2C] bg-paper">
                    <button
                        type="button"
                        onClick={onToggle}
                        className={`relative px-3 flex items-center justify-center gap-1.5 border-r-2 border-[#2C2C2C] font-heading font-bold text-xs shrink-0 transition-colors cursor-pointer ${
                            isOpen ? 'bg-yellow-200 text-[#2C2C2C]' : 'bg-paper-warm text-[#2C2C2C] hover:bg-paper-muted'
                        }`}
                        aria-label={isOpen ? 'Hide chat history' : 'Show chat history'}
                        aria-expanded={isOpen}
                    >
                        <MessageCircle className="w-4 h-4 stroke-[2.5]" />
                        <span className="hidden xs:inline">Chat</span>
                        {unreadCount > 0 && !isOpen && (
                            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-mono font-bold tabular-nums flex items-center justify-center border border-[#2C2C2C]">
                                {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                        )}
                    </button>

                    <div className="flex-1 min-w-0">
                        {renderInput(true)}
                    </div>
                </div>
            </div>

            {/* Wide (1024px+): Fixed Right Sidebar */}
            <div className="hidden lg:flex lg:flex-col lg:w-80 lg:shrink-0 lg:sketch-card lg:bg-paper lg:overflow-hidden">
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
