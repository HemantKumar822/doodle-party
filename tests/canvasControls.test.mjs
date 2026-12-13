import assert from 'node:assert/strict';
import test from 'node:test';
import { getCanvasClearAction, getCanvasShortcutAction } from '../app/_components/game/canvasControls.ts';

const keypress = (overrides = {}) => ({
    key: 'p',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    targetTag: 'DIV',
    isContentEditable: false,
    isComposing: false,
    ...overrides,
});

test('P, E, and F select pen, eraser, and fill tools', () => {
    assert.equal(getCanvasShortcutAction(keypress({ key: 'p' })), 'pen');
    assert.equal(getCanvasShortcutAction(keypress({ key: 'E' })), 'eraser');
    assert.equal(getCanvasShortcutAction(keypress({ key: 'f' })), 'fill');
});

test('tool shortcuts are ignored in input fields, editable content, and IME composition', () => {
    assert.equal(getCanvasShortcutAction(keypress({ targetTag: 'INPUT' })), null);
    assert.equal(getCanvasShortcutAction(keypress({ targetTag: 'TEXTAREA' })), null);
    assert.equal(getCanvasShortcutAction(keypress({ isContentEditable: true })), null);
    assert.equal(getCanvasShortcutAction(keypress({ isComposing: true })), null);
});

test('modifier shortcuts preserve undo and redo behavior without claiming other shortcuts', () => {
    assert.equal(getCanvasShortcutAction(keypress({ key: 'z', ctrlKey: true })), 'undo');
    assert.equal(getCanvasShortcutAction(keypress({ key: 'Z', metaKey: true, shiftKey: true })), 'redo');
    assert.equal(getCanvasShortcutAction(keypress({ key: 'y', ctrlKey: true })), 'redo');
    assert.equal(getCanvasShortcutAction(keypress({ key: 'p', ctrlKey: true })), null);
});

test('clear confirmation arms once and clears only within its three-second window', () => {
    assert.equal(getCanvasClearAction(null, 1000), 'arm');
    assert.equal(getCanvasClearAction(4000, 3999), 'clear');
    assert.equal(getCanvasClearAction(4000, 4000), 'arm');
});
