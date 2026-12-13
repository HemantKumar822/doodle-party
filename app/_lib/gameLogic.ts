import type React from "react";
import type { StrokePoint } from "@/app/_types/game";
import { CANVAS_CONFIG } from "@/app/_config/gameConfig";

type CanvasPointerOrMouseEvent =
    | React.PointerEvent<HTMLCanvasElement>
    | React.MouseEvent<HTMLCanvasElement>
    | React.TouchEvent<HTMLCanvasElement>;

export function getCanvasPoint(
    e: CanvasPointerOrMouseEvent,
    canvas: HTMLCanvasElement,
    cachedRect?: DOMRect
): StrokePoint {
    const rect = cachedRect || canvas.getBoundingClientRect();
    let clientX = 0;
    let clientY = 0;

    if ('touches' in e && e.touches.length > 0) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
    } else {
        const ptr = e as React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>;
        clientX = ptr.clientX;
        clientY = ptr.clientY;
    }

    const x = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    const y = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;

    return {
        x: Math.max(0, Math.min(1, x)),
        y: Math.max(0, Math.min(1, y))
    };
}

export function drawStroke(
    ctx: CanvasRenderingContext2D,
    points: StrokePoint[],
    color: string,
    thickness: number,
    width: number,
    height: number
) {
    if (points.length === 0) return;

    // Single-tap dot
    if (points.length === 1) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(
            points[0].x * width,
            points[0].y * height,
            Math.max(0.5, thickness / 2),
            0,
            Math.PI * 2
        );
        ctx.fill();
        return;
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();

    const startX = points[0].x * width;
    const startY = points[0].y * height;
    ctx.moveTo(startX, startY);

    if (points.length === 2) {
        ctx.lineTo(points[1].x * width, points[1].y * height);
        ctx.stroke();
        return;
    }

    // Quadratic Bezier smoothing through segment midpoints
    for (let i = 1; i < points.length - 1; i++) {
        const currX = points[i].x * width;
        const currY = points[i].y * height;
        const nextX = points[i + 1].x * width;
        const nextY = points[i + 1].y * height;
        const midX = (currX + nextX) / 2;
        const midY = (currY + nextY) / 2;
        ctx.quadraticCurveTo(currX, currY, midX, midY);
    }

    const last = points[points.length - 1];
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();
}

// Module-level fallback context for non-hex CSS colors (never allocated per fill)
let fallbackColorCtx: CanvasRenderingContext2D | null = null;

function parseColorRgba(color: string): [number, number, number, number] {
    const trimmed = color.trim();
    if (trimmed.startsWith('#')) {
        const hex = trimmed.slice(1);
        if (hex.length === 3) {
            const r = parseInt(hex[0] + hex[0], 16);
            const g = parseInt(hex[1] + hex[1], 16);
            const b = parseInt(hex[2] + hex[2], 16);
            if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
                return [r, g, b, 255];
            }
        } else if (hex.length === 6) {
            const r = parseInt(hex.slice(0, 2), 16);
            const g = parseInt(hex.slice(2, 4), 16);
            const b = parseInt(hex.slice(4, 6), 16);
            if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
                return [r, g, b, 255];
            }
        }
    }

    if (!fallbackColorCtx && typeof document !== 'undefined') {
        fallbackColorCtx = document.createElement('canvas').getContext('2d');
    }
    if (fallbackColorCtx) {
        fallbackColorCtx.clearRect(0, 0, 1, 1);
        fallbackColorCtx.fillStyle = color;
        fallbackColorCtx.fillRect(0, 0, 1, 1);
        const d = fallbackColorCtx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
    }

    return [0, 0, 0, 255];
}

// Stack-based scanline flood fill with anti-alias tolerance and visited mask
export function floodFill(
    ctx: CanvasRenderingContext2D,
    startX: number, // Normalized 0-1
    startY: number, // Normalized 0-1
    fillColor: string,
    tolerance: number = CANVAS_CONFIG.FLOOD_FILL_TOLERANCE
) {
    const canvas = ctx.canvas;
    const width = canvas.width;
    const height = canvas.height;

    const px = Math.min(width - 1, Math.max(0, Math.floor(startX * width)));
    const py = Math.min(height - 1, Math.max(0, Math.floor(startY * height)));

    if (width <= 0 || height <= 0) return;

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    const targetPos = (py * width + px) * 4;
    const targetR = data[targetPos];
    const targetG = data[targetPos + 1];
    const targetB = data[targetPos + 2];
    const targetA = data[targetPos + 3];

    const [fillR, fillG, fillB, fillA] = parseColorRgba(fillColor);

    // Already filled with same color
    if (
        Math.abs(targetR - fillR) <= 2 &&
        Math.abs(targetG - fillG) <= 2 &&
        Math.abs(targetB - fillB) <= 2 &&
        Math.abs(targetA - fillA) <= 2
    ) {
        return;
    }

    const visited = new Uint8Array(width * height);
    const stack: [number, number][] = [[px, py]];

    const matchColor = (pixelIndex: number) => {
        if (visited[pixelIndex]) return false;
        const pos = pixelIndex * 4;
        return (
            Math.abs(data[pos] - targetR) <= tolerance &&
            Math.abs(data[pos + 1] - targetG) <= tolerance &&
            Math.abs(data[pos + 2] - targetB) <= tolerance &&
            Math.abs(data[pos + 3] - targetA) <= tolerance
        );
    };

    const colorPixel = (pixelIndex: number) => {
        visited[pixelIndex] = 1;
        const pos = pixelIndex * 4;
        data[pos] = fillR;
        data[pos + 1] = fillG;
        data[pos + 2] = fillB;
        data[pos + 3] = fillA;
    };

    let iterations = 0;
    const MAX_ITERATIONS = width * height;

    while (stack.length) {
        const pop = stack.pop();
        if (!pop) break;
        const x = pop[0];
        let y = pop[1];

        let pixelIndex = y * width + x;

        while (y >= 0 && matchColor(pixelIndex)) {
            y--;
            pixelIndex -= width;
        }

        pixelIndex += width;
        y++;

        let reachLeft = false;
        let reachRight = false;

        while (y < height && matchColor(pixelIndex)) {
            colorPixel(pixelIndex);

            if (x > 0) {
                if (matchColor(pixelIndex - 1)) {
                    if (!reachLeft) {
                        stack.push([x - 1, y]);
                        reachLeft = true;
                    }
                } else if (reachLeft) {
                    reachLeft = false;
                }
            }

            if (x < width - 1) {
                if (matchColor(pixelIndex + 1)) {
                    if (!reachRight) {
                        stack.push([x + 1, y]);
                        reachRight = true;
                    }
                } else if (reachRight) {
                    reachRight = false;
                }
            }

            y++;
            pixelIndex += width;
        }

        iterations++;
        if (iterations > MAX_ITERATIONS) break;
    }

    ctx.putImageData(imageData, 0, 0);
}
