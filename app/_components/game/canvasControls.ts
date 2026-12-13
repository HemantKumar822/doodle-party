export interface CanvasShortcutInput {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    targetTag: string | null;
    isContentEditable: boolean;
    isComposing: boolean;
}

export type CanvasShortcutAction = 'pen' | 'eraser' | 'fill' | 'undo' | 'redo' | null;

export function getCanvasShortcutAction(input: CanvasShortcutInput): CanvasShortcutAction {
    const tagName = input.targetTag?.toUpperCase();
    if (
        input.isComposing ||
        input.isContentEditable ||
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA'
    ) {
        return null;
    }

    const key = input.key.toLowerCase();
    if (input.ctrlKey || input.metaKey) {
        if (key === 'z' && !input.shiftKey) return 'undo';
        if ((key === 'z' && input.shiftKey) || key === 'y') return 'redo';
        return null;
    }

    if (key === 'p') return 'pen';
    if (key === 'e') return 'eraser';
    if (key === 'f') return 'fill';
    return null;
}

export function getCanvasClearAction(
    confirmExpiresAt: number | null,
    now: number
): 'arm' | 'clear' {
    return confirmExpiresAt !== null && now < confirmExpiresAt ? 'clear' : 'arm';
}
