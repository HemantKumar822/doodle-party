'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title?: React.ReactNode;
    subtitle?: React.ReactNode;
    maxWidthClass?: string;
    children: React.ReactNode;
    closeLabel?: string;
}

/**
 * Shared Ink-Frame Modal primitive
 * Supports Escape-key close, backdrop click close, and accessible dialog semantics.
 */
export default function Modal({
    isOpen,
    onClose,
    title,
    subtitle,
    maxWidthClass = 'max-w-md',
    children,
    closeLabel = 'Close modal',
}: ModalProps) {
    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4 animate-fade-in"
            onClick={(e) => {
                if (e.target === e.currentTarget) {
                    onClose();
                }
            }}
            role="dialog"
            aria-modal="true"
        >
            <div
                className={`bg-paper sketch-card sketch-shadow-lg p-6 w-full ${maxWidthClass} relative max-h-[90dvh] overflow-y-auto`}
            >
                {(title || subtitle) ? (
                    <div className="flex items-start justify-between gap-4 mb-5">
                        <div className="min-w-0">
                            {title && (
                                <h2 className="font-heading font-bold text-2xl text-[#2C2C2C] leading-tight">
                                    {title}
                                </h2>
                            )}
                            {subtitle && (
                                <p className="text-sm text-[#666666] mt-0.5">
                                    {subtitle}
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={closeLabel}
                            className="w-9 h-9 shrink-0 rounded-full bg-paper-warm hover:bg-paper-muted text-[#2C2C2C] ink-press flex items-center justify-center cursor-pointer"
                        >
                            <X className="w-4 h-4 stroke-[2.5]" />
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={closeLabel}
                        className="absolute top-4 right-4 w-9 h-9 rounded-full bg-paper-warm hover:bg-paper-muted text-[#2C2C2C] ink-press flex items-center justify-center cursor-pointer"
                    >
                        <X className="w-4 h-4 stroke-[2.5]" />
                    </button>
                )}

                {children}
            </div>
        </div>
    );
}
