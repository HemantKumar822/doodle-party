import assert from 'node:assert/strict';
import test from 'node:test';
import { drawStroke, getCanvasPoint } from '../app/_lib/gameLogic.ts';

const makeCanvas = rect => ({ getBoundingClientRect: () => rect });

function makeContext() {
    const calls = [];
    return {
        calls,
        set fillStyle(value) {
            calls.push(['fillStyle', value]);
        },
        set strokeStyle(value) {
            calls.push(['strokeStyle', value]);
        },
        set lineWidth(value) {
            calls.push(['lineWidth', value]);
        },
        set lineCap(value) {
            calls.push(['lineCap', value]);
        },
        set lineJoin(value) {
            calls.push(['lineJoin', value]);
        },
        beginPath: () => calls.push(['beginPath']),
        arc: (...args) => calls.push(['arc', ...args]),
        fill: () => calls.push(['fill']),
        moveTo: (...args) => calls.push(['moveTo', ...args]),
        lineTo: (...args) => calls.push(['lineTo', ...args]),
        quadraticCurveTo: (...args) => calls.push(['quadraticCurveTo', ...args]),
        stroke: () => calls.push(['stroke']),
    };
}

test('canvas coordinates are normalized relative to the canvas rectangle', () => {
    const point = getCanvasPoint(
        { clientX: 70, clientY: 35 },
        makeCanvas({ left: 20, top: 10, width: 100, height: 50 })
    );

    assert.deepEqual(point, { x: 0.5, y: 0.5 });
});

test('canvas coordinates are clamped to the normalized drawing area', () => {
    const point = getCanvasPoint(
        { clientX: -10, clientY: 80 },
        makeCanvas({ left: 20, top: 10, width: 100, height: 50 })
    );

    assert.deepEqual(point, { x: 0, y: 1 });
});

test('zero-sized canvas rectangles produce finite zero coordinates', () => {
    const point = getCanvasPoint(
        { clientX: 20, clientY: 10 },
        makeCanvas({ left: 20, top: 10, width: 0, height: 0 })
    );

    assert.deepEqual(point, { x: 0, y: 0 });
});

test('drawing an empty stroke does not issue canvas commands', () => {
    const context = makeContext();

    drawStroke(context, [], '#000000', 4, 100, 50);

    assert.deepEqual(context.calls, []);
});

test('a single-point stroke is rendered as a dot', () => {
    const context = makeContext();

    drawStroke(context, [{ x: 0.25, y: 0.5 }], '#123456', 4, 100, 50);

    assert.ok(context.calls.some(call => call[0] === 'arc' && call[1] === 25 && call[2] === 25));
    assert.ok(context.calls.some(call => call[0] === 'fill'));
    assert.equal(context.calls.some(call => call[0] === 'stroke'), false);
});

test('a two-point stroke draws a straight line between normalized points', () => {
    const context = makeContext();

    drawStroke(context, [{ x: 0, y: 0 }, { x: 1, y: 1 }], '#000000', 2, 100, 50);

    assert.deepEqual(context.calls.find(call => call[0] === 'moveTo'), ['moveTo', 0, 0]);
    assert.deepEqual(context.calls.find(call => call[0] === 'lineTo'), ['lineTo', 100, 50]);
    assert.equal(context.calls.filter(call => call[0] === 'stroke').length, 1);
});

test('strokes with three points use a smoothed curve', () => {
    const context = makeContext();

    drawStroke(
        context,
        [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }],
        '#000000',
        2,
        100,
        50
    );

    assert.equal(context.calls.filter(call => call[0] === 'quadraticCurveTo').length, 1);
    assert.equal(context.calls.filter(call => call[0] === 'stroke').length, 1);
});
