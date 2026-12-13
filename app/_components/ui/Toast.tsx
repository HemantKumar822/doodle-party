'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { COLORS, Z_INDEX } from '@/app/design_system';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant, durationMs?: number) => void;
  success: (message: string, durationMs?: number) => void;
  error: (message: string, durationMs?: number) => void;
  warning: (message: string, durationMs?: number) => void;
  info: (message: string, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_STYLES: Record<ToastVariant, { bg: string; icon: string; badge: string }> = {
  success: { bg: COLORS.mint, icon: '✅', badge: 'bg-green-400' },
  error: { bg: COLORS.pink, icon: '❌', badge: 'bg-red-400' },
  warning: { bg: COLORS.peach, icon: '⚠️', badge: 'bg-orange-400' },
  info: { bg: COLORS.blue, icon: 'ℹ️', badge: 'bg-blue-400' },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info', durationMs = 3500) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);

      const timer = setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const value: ToastContextValue = {
    showToast,
    success: (msg, ms) => showToast(msg, 'success', ms),
    error: (msg, ms) => showToast(msg, 'error', ms),
    warning: (msg, ms) => showToast(msg, 'warning', ms),
    info: (msg, ms) => showToast(msg, 'info', ms),
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-4 left-1/2 -translate-x-1/2 flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
        style={{ zIndex: Z_INDEX.toast }}
      >
        {toasts.map((toast) => {
          const style = VARIANT_STYLES[toast.variant];
          return (
            <div
              key={toast.id}
              role="alert"
              className="pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-black shadow-[4px_4px_0px_rgba(0,0,0,1)] transition-all animate-in fade-in slide-in-from-top-2"
              style={{ backgroundColor: style.bg, color: COLORS.sketchDark }}
            >
              <span className="text-lg shrink-0" aria-hidden="true">
                {style.icon}
              </span>
              <p className="flex-1 text-sm font-bold leading-snug break-words font-sans">
                {toast.message}
              </p>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="shrink-0 w-6 h-6 flex items-center justify-center rounded-full border border-black/30 hover:bg-black/10 text-xs font-bold transition-colors"
                aria-label="Dismiss notification"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
