/**
 * Game Logger - Provides formatted console logging with levels and context
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'success';

interface LogOptions {
    context?: string;
    data?: unknown;
}

// Color codes for terminal (works in browser console too)
const COLORS = {
    reset: '\x1b[0m',
    dim: '\x1b[2m',
};

// Emoji prefixes for different log types
const PREFIXES: Record<LogLevel, string> = {
    debug: '🔍',
    info: '📋',
    warn: '⚠️',
    error: '❌',
    success: '✅',
};

// Context emojis for different game areas
const CONTEXT_EMOJIS: Record<string, string> = {
    room: '🏠',
    player: '👤',
    game: '🎮',
    network: '🌐',
    error: '💥',
};

function getTimestamp(): string {
    const now = new Date();
    return now.toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        fractionalSecondDigits: 3,
    });
}

function formatContext(context?: string): string {
    if (!context) return '';
    const emoji = CONTEXT_EMOJIS[context.toLowerCase()] || '📌';
    return `${emoji} [${context.toUpperCase()}]`;
}

function log(level: LogLevel, message: string, options: LogOptions = {}): void {
    const timestamp = getTimestamp();
    const prefix = PREFIXES[level];
    const contextStr = formatContext(options.context);

    const parts = [
        `${COLORS.dim}${timestamp}${COLORS.reset}`,
        prefix,
        contextStr,
        message,
    ].filter(Boolean);

    const logMessage = parts.join(' ');

    switch (level) {
        case 'error':
            console.error(logMessage);
            if (options.data) {
                console.error('  └─ Details:', options.data);
            }
            break;
        case 'warn':
            console.warn(logMessage);
            if (options.data) {
                console.warn('  └─ Details:', options.data);
            }
            break;
        case 'debug':
            if (process.env.NODE_ENV === 'development') {
                console.debug(logMessage);
                if (options.data) {
                    console.debug('  └─ Data:', options.data);
                }
            }
            break;
        default:
            console.log(logMessage);
            if (options.data) {
                console.log('  └─ Data:', options.data);
            }
    }
}

const logger = {
    debug: (message: string, options?: LogOptions) => log('debug', message, options),
    info: (message: string, options?: LogOptions) => log('info', message, options),
    warn: (message: string, options?: LogOptions) => log('warn', message, options),
    error: (message: string, options?: LogOptions) => log('error', message, options),
    success: (message: string, options?: LogOptions) => log('success', message, options),

    room: {
        created: (roomCode: string, roomId: string) =>
            log('success', `Room created: ${roomCode}`, { context: 'room', data: { roomId } }),
        joined: (playerName: string, roomCode: string) =>
            log('info', `${playerName} joined room ${roomCode}`, { context: 'room' }),
        error: (message: string, error?: unknown) =>
            log('error', message, { context: 'room', data: error }),
    },

    player: {
        connected: (name: string, id: string) =>
            log('success', `Player connected: ${name}`, { context: 'player', data: { id } }),
    },
};

export default logger;
