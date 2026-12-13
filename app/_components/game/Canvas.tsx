import React, { useEffect, useRef, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { COLORS } from '@/app/design_system';
import { CANVAS_CONFIG, GAME_TIMERS } from '@/app/_config/gameConfig';
import { getCanvasPoint, drawStroke, floodFill } from '@/app/_lib/gameLogic';
import { StrokePoint } from '@/app/_types/game';
import { RealtimeChannel } from '@supabase/supabase-js';

interface CanvasProps {
    roomId: string;
    isDrawer: boolean;
    currentPlayerId?: string;
    artistName?: string;
    width?: number;
    height?: number;
    wordSelectedAt?: string | null;
    correctGuessCount?: number;
    totalGuessersCount?: number;
    timeLeft?: number;
    isTimeLow?: boolean;
}

const BRUSH_SIZES = CANVAS_CONFIG.BRUSH_SIZES;
const MAX_HISTORY = CANVAS_CONFIG.MAX_HISTORY;
const BROADCAST_INTERVAL = CANVAS_CONFIG.BROADCAST_INTERVAL_MS; // 60fps target

function encodeSnapshot(canvas: HTMLCanvasElement): string {
    const webp = canvas.toDataURL('image/webp', CANVAS_CONFIG.SNAPSHOT_QUALITY);
    if (webp.startsWith('data:image/webp')) {
        return webp;
    }
    return canvas.toDataURL('image/jpeg', CANVAS_CONFIG.SNAPSHOT_QUALITY);
}

function Canvas(props: CanvasProps) {
    const {
        roomId,
        isDrawer,
        currentPlayerId,
        artistName,
        width = 800,
        height = 600,
        timeLeft,
        isTimeLow
    } = props;

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [tool, setTool] = useState<'pen' | 'eraser' | 'fill'>('pen');
    const [color, setColor] = useState<string>(COLORS.palette.black);
    const [thickness, setThickness] = useState<number>(CANVAS_CONFIG.DEFAULT_BRUSH_SIZE);
    const [isDrawing, setIsDrawing] = useState(false);
    const dprRef = useRef<number>(1);
    const strokeBuffer = useRef<StrokePoint[]>([]);
    const localStrokePoints = useRef<StrokePoint[]>([]);
    const activePointerIdRef = useRef<number | null>(null);
    const previousDrawerRef = useRef(isDrawer);
    const previousWordSelectedAtRef = useRef(props.wordSelectedAt ?? null);

    // Hover brush ring state (desktop / fine pointer)
    const [hoverPos, setHoverPos] = useState<{ x: number; y: number; scale: number } | null>(null);

    // PER-PLAYER TOOL MEMORY (Session-scoped, Room-scoped)
    type ToolPrefs = { tool: 'pen' | 'eraser' | 'fill'; color: string; thickness: number };
    const playerPrefsRef = useRef<Record<string, ToolPrefs>>({});

    useEffect(() => {
        if (isDrawer && currentPlayerId) {
            const savedPrefs = playerPrefsRef.current[currentPlayerId];
            if (savedPrefs) {
                setTool(savedPrefs.tool);
                setColor(savedPrefs.color);
                setThickness(savedPrefs.thickness);
            }
        }
    }, [isDrawer, currentPlayerId]);

    useEffect(() => {
        if (isDrawer && currentPlayerId) {
            playerPrefsRef.current[currentPlayerId] = { tool, color, thickness };
        }
    }, [isDrawer, currentPlayerId, tool, color, thickness]);

    // Mobile toolbar popover state
    const [showColorPicker, setShowColorPicker] = useState(false);
    const [showSizePicker, setShowSizePicker] = useState(false);

    // Undo/Redo History (stores canvas ImageData snapshots)
    const historyRef = useRef<ImageData[]>([]);
    const historyIndexRef = useRef<number>(-1);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);

    // Throttling ref
    const lastBroadcast = useRef<number>(0);

    const isInitializedRef = useRef(false);
    const channelRef = useRef<RealtimeChannel | null>(null);
    const isDrawerRef = useRef(isDrawer);
    const canvasRect = useRef<DOMRect | null>(null);

    useEffect(() => {
        isDrawerRef.current = isDrawer;
    }, [isDrawer]);

    const applyLogicalTransform = useCallback(
        (ctx: CanvasRenderingContext2D) => {
            ctx.setTransform(dprRef.current, 0, 0, dprRef.current, 0, 0);
        },
        []
    );

    const clearCanvasBuffer = useCallback(
        (ctx: CanvasRenderingContext2D) => {
            applyLogicalTransform(ctx);
            ctx.clearRect(0, 0, width, height);
            ctx.fillStyle = COLORS.paper;
            ctx.fillRect(0, 0, width, height);
        },
        [applyLogicalTransform, width, height]
    );

    const saveToHistory = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

        historyRef.current = historyRef.current.slice(0, historyIndexRef.current + 1);
        historyRef.current.push(imageData);

        if (historyRef.current.length > MAX_HISTORY) {
            historyRef.current.shift();
        } else {
            historyIndexRef.current++;
        }

        setCanUndo(historyIndexRef.current > 0);
        setCanRedo(false);
    }, []);

    // Initialize HiDPI backing buffer once on mount
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (!isInitializedRef.current) {
            const currentDpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, CANVAS_CONFIG.MAX_DPR) : 1;
            dprRef.current = currentDpr;
            canvas.width = Math.round(width * currentDpr);
            canvas.height = Math.round(height * currentDpr);

            clearCanvasBuffer(ctx);
            if (historyRef.current.length === 0) {
                historyRef.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
                historyIndexRef.current = 0;
            }
            isInitializedRef.current = true;
        }
    }, [width, height, clearCanvasBuffer]);

    // Realtime broadcast channel
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        if (!channelRef.current) {
            const channel = supabase
                .channel(`room_draw:${roomId}`)
                .on('broadcast', { event: 'stroke' }, ({ payload }) => {
                    if (!isDrawerRef.current) {
                        if (payload.targetId && payload.targetId !== currentPlayerId) return;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) return;

                        if (payload.tool === 'fill') {
                            floodFill(ctx, payload.x, payload.y, payload.color);
                        } else if (payload.tool === 'clear') {
                            clearCanvasBuffer(ctx);
                        } else if (payload.tool === 'snapshot') {
                            const img = new Image();
                            img.onload = () => {
                                ctx.save();
                                ctx.setTransform(1, 0, 0, 1, 0, 0);
                                ctx.clearRect(0, 0, canvas.width, canvas.height);
                                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                                ctx.restore();
                            };
                            img.src = payload.dataUrl;
                        } else if (payload.points && payload.points.length > 0) {
                            applyLogicalTransform(ctx);
                            drawStroke(
                                ctx,
                                payload.points,
                                payload.tool === 'eraser' ? COLORS.paper : payload.color,
                                payload.thickness,
                                width,
                                height
                            );
                        }
                    }
                })
                .subscribe();

            channelRef.current = channel;
        }

        return () => {
            if (channelRef.current) {
                supabase.removeChannel(channelRef.current);
                channelRef.current = null;
            }
        };
    }, [roomId, width, height, applyLogicalTransform, clearCanvasBuffer, currentPlayerId]);

    // Clear canvas and history when turn changes
    const lastWordSelectedAt = useRef<string | null>(null);
    useEffect(() => {
        if (lastWordSelectedAt.current !== null && lastWordSelectedAt.current !== props.wordSelectedAt) {
            const ctx = canvasRef.current?.getContext('2d');
            if (ctx) {
                clearCanvasBuffer(ctx);
            }
            historyRef.current = [];
            historyIndexRef.current = -1;
            queueMicrotask(() => {
                setCanUndo(false);
                setCanRedo(false);
                saveToHistory();
            });
        }
        lastWordSelectedAt.current = props.wordSelectedAt || null;
    }, [props.wordSelectedAt, clearCanvasBuffer, saveToHistory]);

    useEffect(() => {
        const wasDrawer = previousDrawerRef.current;
        const previousWordSelectedAt = previousWordSelectedAtRef.current;
        const currentWordSelectedAt = props.wordSelectedAt ?? null;
        previousDrawerRef.current = isDrawer;
        previousWordSelectedAtRef.current = currentWordSelectedAt;

        if (wasDrawer === isDrawer) return;
        const isSameTurn = previousWordSelectedAt === currentWordSelectedAt;

        const canvas = canvasRef.current;
        const pointerId = activePointerIdRef.current;
        if (canvas && pointerId !== null && canvas.hasPointerCapture(pointerId)) {
            canvas.releasePointerCapture(pointerId);
        }
        activePointerIdRef.current = null;

        if (isSameTurn && strokeBuffer.current.length > 0 && channelRef.current) {
            channelRef.current.send({
                type: 'broadcast',
                event: 'stroke',
                payload: {
                    tool,
                    color,
                    thickness,
                    points: strokeBuffer.current
                }
            });
        }
        strokeBuffer.current = [];
        localStrokePoints.current = [];
        const resetStateFrame = requestAnimationFrame(() => {
            setIsDrawing(false);
            setHoverPos(null);
            if (isDrawer) {
                setCanUndo(false);
                setCanRedo(false);
            }
        });

        if (isDrawer && isSameTurn && canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
                historyRef.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
                historyIndexRef.current = 0;
            }
        }
        return () => cancelAnimationFrame(resetStateFrame);
    }, [isDrawer, props.wordSelectedAt, tool, color, thickness]);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawer || !canvasRef.current) return;
        e.preventDefault();

        const canvas = canvasRef.current;
        activePointerIdRef.current = e.pointerId;
        canvas.setPointerCapture(e.pointerId);
        canvasRect.current = canvas.getBoundingClientRect();

        const point = getCanvasPoint(e, canvas, canvasRect.current);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        applyLogicalTransform(ctx);

        if (tool === 'fill') {
            floodFill(ctx, point.x, point.y, color);
            if (channelRef.current) {
                channelRef.current.send({
                    type: 'broadcast',
                    event: 'stroke',
                    payload: { tool: 'fill', color, x: point.x, y: point.y }
                });
            }
            setIsDrawing(false);
            saveToHistory();
            return;
        }

        setIsDrawing(true);
        strokeBuffer.current = [point];
        localStrokePoints.current = [point];

        // Render initial dot immediately so single taps draw cleanly
        const strokeColor = tool === 'eraser' ? COLORS.paper : color;
        drawStroke(ctx, [point], strokeColor, thickness, width, height);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawer || !canvasRef.current) return;

        const rect = canvasRect.current || canvasRef.current.getBoundingClientRect();
        canvasRect.current = rect;

        // Update hover cursor ring for non-touch pointers
        if (e.pointerType !== 'touch') {
            setHoverPos({
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
                scale: rect.width > 0 ? rect.width / width : 1
            });
        }

        if (!isDrawing) return;

        const point = getCanvasPoint(e, canvasRef.current, rect);
        strokeBuffer.current.push(point);
        localStrokePoints.current.push(point);

        // Local smooth quadratic feedback
        const ctx = canvasRef.current.getContext('2d');
        if (ctx) {
            applyLogicalTransform(ctx);
            const pts = localStrokePoints.current;
            const strokeColor = tool === 'eraser' ? COLORS.paper : color;
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = thickness;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            if (pts.length >= 3) {
                const p0 = pts[pts.length - 3];
                const p1 = pts[pts.length - 2];
                const p2 = pts[pts.length - 1];
                const mid1X = ((p0.x + p1.x) / 2) * width;
                const mid1Y = ((p0.y + p1.y) / 2) * height;
                const mid2X = ((p1.x + p2.x) / 2) * width;
                const mid2Y = ((p1.y + p2.y) / 2) * height;

                ctx.beginPath();
                ctx.moveTo(mid1X, mid1Y);
                ctx.quadraticCurveTo(p1.x * width, p1.y * height, mid2X, mid2Y);
                ctx.stroke();
            } else if (pts.length === 2) {
                ctx.beginPath();
                ctx.moveTo(pts[0].x * width, pts[0].y * height);
                ctx.lineTo(pts[1].x * width, pts[1].y * height);
                ctx.stroke();
            }
        }

        // Throttled broadcast
        const now = Date.now();
        if (now - lastBroadcast.current > BROADCAST_INTERVAL && channelRef.current) {
            if (strokeBuffer.current.length > 0) {
                channelRef.current.send({
                    type: 'broadcast',
                    event: 'stroke',
                    payload: {
                        tool,
                        color,
                        thickness,
                        points: strokeBuffer.current
                    }
                });
                strokeBuffer.current = [point];
            }
            lastBroadcast.current = now;
        }
    };

    const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
            canvasRef.current.releasePointerCapture(e.pointerId);
        }
        if (activePointerIdRef.current === e.pointerId) {
            activePointerIdRef.current = null;
        }

        if (!isDrawer || !isDrawing) return;
        setIsDrawing(false);

        if (strokeBuffer.current.length > 0 && channelRef.current) {
            channelRef.current.send({
                type: 'broadcast',
                event: 'stroke',
                payload: {
                    tool,
                    color,
                    thickness,
                    points: strokeBuffer.current
                }
            });
        }
        strokeBuffer.current = [];
        localStrokePoints.current = [];

        saveToHistory();
    };

    const undo = useCallback(() => {
        if (!canvasRef.current || historyIndexRef.current <= 0) return;
        const ctx = canvasRef.current.getContext('2d');
        if (!ctx) return;

        historyIndexRef.current--;
        const imageData = historyRef.current[historyIndexRef.current];
        ctx.putImageData(imageData, 0, 0);

        if (channelRef.current && canvasRef.current) {
            const dataUrl = encodeSnapshot(canvasRef.current);
            channelRef.current.send({
                type: 'broadcast',
                event: 'stroke',
                payload: { tool: 'snapshot', dataUrl }
            });
        }

        setCanUndo(historyIndexRef.current > 0);
        setCanRedo(true);
    }, []);

    const redo = useCallback(() => {
        if (!canvasRef.current || historyIndexRef.current >= historyRef.current.length - 1) return;
        const ctx = canvasRef.current.getContext('2d');
        if (!ctx) return;

        historyIndexRef.current++;
        const imageData = historyRef.current[historyIndexRef.current];
        ctx.putImageData(imageData, 0, 0);

        if (channelRef.current && canvasRef.current) {
            const dataUrl = encodeSnapshot(canvasRef.current);
            channelRef.current.send({
                type: 'broadcast',
                event: 'stroke',
                payload: { tool: 'snapshot', dataUrl }
            });
        }

        setCanUndo(true);
        setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    }, []);

    // Keyboard shortcuts: Ctrl+Z / Cmd+Z (undo), Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y (redo)
    useEffect(() => {
        if (!isDrawer) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === 'INPUT' ||
                    target.tagName === 'TEXTAREA' ||
                    target.isContentEditable)
            ) {
                return;
            }

            const mod = e.ctrlKey || e.metaKey;
            if (!mod) return;

            const key = e.key.toLowerCase();
            if (key === 'z' && !e.shiftKey) {
                e.preventDefault();
                undo();
            } else if ((key === 'z' && e.shiftKey) || key === 'y') {
                e.preventDefault();
                redo();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isDrawer, undo, redo]);

    const clearCanvas = () => {
        const ctx = canvasRef.current?.getContext('2d');
        if (ctx) {
            saveToHistory();
            clearCanvasBuffer(ctx);

            if (channelRef.current) {
                channelRef.current.send({
                    type: 'broadcast',
                    event: 'stroke',
                    payload: { tool: 'clear' }
                });
            }
        }
    };

    const paletteColors = Object.values(COLORS.palette);
    const activeBrushColor = tool === 'eraser' ? COLORS.paper : color;
    const ringDiameter = hoverPos ? Math.max(6, thickness * hoverPos.scale) : 0;

    return (
        <div className="relative w-full h-full flex flex-col md:flex-row items-center justify-center gap-3">
            {/* Desktop Toolbar — Docked outside the canvas */}
            {isDrawer && (
                <aside
                    aria-label="Drawing Tools"
                    className="hidden md:flex flex-col items-center justify-between gap-2 bg-white/95 backdrop-blur-md py-3 px-2.5 rounded-2xl border-2 border-black shadow-[4px_4px_0px_rgba(0,0,0,0.9)] shrink-0 z-20 max-h-full overflow-y-auto"
                >
                    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                        Tools
                    </div>

                    {/* Tool Modes */}
                    <div className="flex flex-col gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => setTool('pen')}
                            className={`p-2 rounded-xl transition-all ${tool === 'pen' ? 'bg-black text-white scale-105 shadow-md' : 'text-gray-600 hover:bg-gray-100'}`}
                            title="Pen"
                            aria-label="Pen"
                        >
                            ✏️
                        </button>
                        <button
                            type="button"
                            onClick={() => setTool('eraser')}
                            className={`p-2 rounded-xl transition-all ${tool === 'eraser' ? 'bg-black text-white scale-105 shadow-md' : 'text-gray-600 hover:bg-gray-100'}`}
                            title="Eraser"
                            aria-label="Eraser"
                        >
                            🧹
                        </button>
                        <button
                            type="button"
                            onClick={() => setTool('fill')}
                            className={`p-2 rounded-xl transition-all ${tool === 'fill' ? 'bg-black text-white scale-105 shadow-md' : 'text-gray-600 hover:bg-gray-100'}`}
                            title="Fill"
                            aria-label="Fill"
                        >
                            🪣
                        </button>
                    </div>

                    <div className="w-full h-px bg-gray-200 shrink-0" />

                    {/* 18-Color Palette */}
                    <div className="grid grid-cols-2 gap-1.5 shrink-0">
                        {paletteColors.map((c) => (
                            <button
                                type="button"
                                key={c}
                                onClick={() => {
                                    setColor(c);
                                    if (tool === 'eraser') setTool('pen');
                                }}
                                className={`w-5 h-5 rounded-full border transition-transform ${
                                    color === c && tool !== 'eraser'
                                        ? 'border-black scale-125 shadow-sm ring-2 ring-yellow-300'
                                        : 'border-gray-300 hover:scale-110'
                                }`}
                                style={{ backgroundColor: c }}
                                title={c}
                                aria-label={`Color ${c}`}
                            />
                        ))}
                    </div>

                    <div className="w-full h-px bg-gray-200 shrink-0" />

                    {/* Unified Brush Sizes */}
                    <div className="flex flex-col gap-1 items-center shrink-0">
                        {BRUSH_SIZES.map((size) => (
                            <button
                                type="button"
                                key={size}
                                onClick={() => setThickness(size)}
                                className={`w-7 h-7 flex items-center justify-center rounded-full border-2 transition-all ${
                                    thickness === size
                                        ? 'border-black bg-yellow-100'
                                        : 'border-transparent hover:bg-gray-100'
                                }`}
                                title={`Brush size ${size}`}
                                aria-label={`Brush size ${size}`}
                            >
                                <div
                                    className="bg-black rounded-full"
                                    style={{
                                        width: Math.min(18, Math.max(3, size * 0.8)),
                                        height: Math.min(18, Math.max(3, size * 0.8))
                                    }}
                                />
                            </button>
                        ))}
                    </div>

                    <div className="w-full h-px bg-gray-200 shrink-0" />

                    {/* Undo / Redo / Clear */}
                    <div className="flex flex-col gap-1 items-center shrink-0">
                        <div className="flex gap-1">
                            <button
                                type="button"
                                onClick={undo}
                                disabled={!canUndo}
                                className={`w-8 h-8 flex items-center justify-center rounded-lg border transition-all text-sm ${
                                    canUndo
                                        ? 'border-gray-300 hover:bg-gray-100 hover:border-black'
                                        : 'border-gray-200 opacity-35 cursor-not-allowed'
                                }`}
                                title="Undo (Ctrl+Z)"
                                aria-label="Undo"
                            >
                                ↩️
                            </button>
                            <button
                                type="button"
                                onClick={redo}
                                disabled={!canRedo}
                                className={`w-8 h-8 flex items-center justify-center rounded-lg border transition-all text-sm ${
                                    canRedo
                                        ? 'border-gray-300 hover:bg-gray-100 hover:border-black'
                                        : 'border-gray-200 opacity-35 cursor-not-allowed'
                                }`}
                                title="Redo (Ctrl+Shift+Z)"
                                aria-label="Redo"
                            >
                                ↪️
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={clearCanvas}
                            className="w-full p-1.5 border-2 border-red-200 hover:bg-red-50 hover:border-red-400 rounded-lg text-red-500 shrink-0 transition-all text-sm"
                            title="Clear Canvas"
                            aria-label="Clear Canvas"
                        >
                            🗑️
                        </button>
                    </div>
                </aside>
            )}

            {/* Canvas Area — Unified 4:3 Aspect Ratio */}
            <div className="relative flex-1 w-full h-full flex flex-col items-center justify-center overflow-hidden gap-2">
                <div
                    className={`relative w-full max-h-full aspect-[4/3] sketchy-border bg-white overflow-hidden touch-none transition-all ${
                        (isTimeLow ?? (
                            timeLeft !== undefined &&
                            timeLeft <= GAME_TIMERS.TIMER_WARN_THRESHOLD_SECONDS &&
                            timeLeft > 0
                        ))
                            ? 'border-red-500 animate-pulse'
                            : ''
                    }`}
                >
                    <canvas
                        ref={canvasRef}
                        id="doodle-canvas"
                        width={width}
                        height={height}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerEnd}
                        onPointerCancel={handlePointerEnd}
                        onPointerLeave={() => setHoverPos(null)}
                        className={`touch-none block w-full h-full ${
                            isDrawer
                                ? tool === 'fill'
                                    ? 'cursor-crosshair'
                                    : hoverPos
                                        ? 'cursor-none'
                                        : 'cursor-crosshair'
                                : 'cursor-default'
                        }`}
                        style={{ touchAction: 'none' }}
                    />

                    {/* Live Brush-Size & Color Cursor Ring */}
                    {isDrawer && hoverPos && tool !== 'fill' && (
                        <div
                            aria-hidden="true"
                            className="pointer-events-none absolute rounded-full -translate-x-1/2 -translate-y-1/2 ring-1 ring-white/80 z-10"
                            style={{
                                left: hoverPos.x,
                                top: hoverPos.y,
                                width: ringDiameter,
                                height: ringDiameter,
                                border: tool === 'eraser' ? '2px dashed #2C2C2C' : `2px solid ${activeBrushColor}`,
                                backgroundColor: tool === 'eraser' ? 'rgba(255,254,249,0.5)' : 'transparent'
                            }}
                        />
                    )}

                    {/* Mobile Undo/Redo Quick Buttons */}
                    {isDrawer && (
                        <div className="md:hidden absolute top-2 right-2 flex gap-1 z-10">
                            <button
                                type="button"
                                onClick={undo}
                                disabled={!canUndo}
                                className={`w-8 h-8 flex items-center justify-center rounded-full bg-white/90 border-2 shadow-sm backdrop-blur-sm transition-all ${
                                    canUndo
                                        ? 'border-gray-300 hover:bg-gray-100 hover:border-gray-400'
                                        : 'border-gray-200 opacity-40 cursor-not-allowed'
                                }`}
                                title="Undo"
                                aria-label="Undo"
                            >
                                ↩️
                            </button>
                            <button
                                type="button"
                                onClick={redo}
                                disabled={!canRedo}
                                className={`w-8 h-8 flex items-center justify-center rounded-full bg-white/90 border-2 shadow-sm backdrop-blur-sm transition-all ${
                                    canRedo
                                        ? 'border-gray-300 hover:bg-gray-100 hover:border-gray-400'
                                        : 'border-gray-200 opacity-40 cursor-not-allowed'
                                }`}
                                title="Redo"
                                aria-label="Redo"
                            >
                                ↪️
                            </button>
                        </div>
                    )}

                    {!isDrawer && (
                        <div className="absolute top-2 right-2 bg-black/50 text-white px-3 py-1 rounded-full pointer-events-none text-xs font-bold backdrop-blur-sm animate-pulse">
                            Watching {artistName || 'Artist'} 🎨
                        </div>
                    )}
                </div>

                {/* Mobile Toolbar (Docked below canvas on small screens) */}
                {isDrawer && (
                    <div className="w-full h-12 md:hidden bg-white/95 backdrop-blur-md rounded-xl border-2 border-black shadow-[3px_3px_0px_rgba(0,0,0,0.9)] flex items-center justify-between px-3 z-20 shrink-0">
                        {/* Tools Group */}
                        <div className="flex gap-1.5">
                            <button
                                type="button"
                                onClick={() => setTool('pen')}
                                className={`p-1.5 rounded-lg transition-all ${tool === 'pen' ? 'bg-black text-white scale-105 shadow-sm' : 'text-gray-500 hover:bg-gray-100'}`}
                                title="Pen"
                                aria-label="Pen"
                            >
                                ✏️
                            </button>
                            <button
                                type="button"
                                onClick={() => setTool('eraser')}
                                className={`p-1.5 rounded-lg transition-all ${tool === 'eraser' ? 'bg-black text-white scale-105 shadow-sm' : 'text-gray-500 hover:bg-gray-100'}`}
                                title="Eraser"
                                aria-label="Eraser"
                            >
                                🧹
                            </button>
                            <button
                                type="button"
                                onClick={() => setTool('fill')}
                                className={`p-1.5 rounded-lg transition-all ${tool === 'fill' ? 'bg-black text-white scale-105 shadow-sm' : 'text-gray-500 hover:bg-gray-100'}`}
                                title="Fill"
                                aria-label="Fill"
                            >
                                🪣
                            </button>
                        </div>

                        <div className="w-px h-6 bg-gray-200 mx-1" />

                        {/* Properties Group */}
                        <div className="flex gap-3 items-center">
                            {/* Color Picker Trigger */}
                            <div className="relative">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowColorPicker(!showColorPicker);
                                        setShowSizePicker(false);
                                    }}
                                    className="w-7 h-7 rounded-full border-2 border-black shadow-sm transition-transform active:scale-95"
                                    style={{ backgroundColor: color }}
                                    aria-label="Choose color"
                                />
                                {showColorPicker && (
                                    <div className="absolute bottom-14 left-1/2 -translate-x-1/2 p-3 bg-white/95 backdrop-blur border-2 border-black rounded-2xl shadow-xl grid grid-cols-6 gap-2 w-64 z-30">
                                        {paletteColors.map((c) => (
                                            <button
                                                type="button"
                                                key={c}
                                                onClick={() => {
                                                    setColor(c);
                                                    if (tool === 'eraser') setTool('pen');
                                                    setShowColorPicker(false);
                                                }}
                                                className={`w-8 h-8 rounded-full border-2 transition-transform ${
                                                    color === c
                                                        ? 'border-black scale-110 shadow-sm'
                                                        : 'border-gray-200 hover:scale-105'
                                                }`}
                                                style={{ backgroundColor: c }}
                                                aria-label={`Color ${c}`}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Size Picker Trigger */}
                            <div className="relative">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowSizePicker(!showSizePicker);
                                        setShowColorPicker(false);
                                    }}
                                    className="w-7 h-7 rounded-full bg-gray-50 flex items-center justify-center border border-gray-300 hover:border-black transition-all active:scale-95"
                                    aria-label="Choose brush size"
                                >
                                    <div
                                        className="bg-black rounded-full transition-all"
                                        style={{
                                            width: Math.min(16, Math.max(3, thickness * 0.75)),
                                            height: Math.min(16, Math.max(3, thickness * 0.75))
                                        }}
                                    />
                                </button>
                                {showSizePicker && (
                                    <div className="absolute bottom-14 left-1/2 -translate-x-1/2 p-3 bg-white/95 backdrop-blur border-2 border-black rounded-2xl shadow-xl flex gap-3 z-30">
                                        {BRUSH_SIZES.map((size) => (
                                            <button
                                                type="button"
                                                key={size}
                                                onClick={() => {
                                                    setThickness(size);
                                                    setShowSizePicker(false);
                                                }}
                                                className={`w-10 h-10 flex items-center justify-center rounded-full border-2 transition-all ${
                                                    thickness === size
                                                        ? 'border-black bg-yellow-100'
                                                        : 'border-transparent hover:bg-gray-100'
                                                }`}
                                                aria-label={`Brush size ${size}`}
                                            >
                                                <div
                                                    className="bg-black rounded-full"
                                                    style={{
                                                        width: Math.min(24, Math.max(4, size * 1.1)),
                                                        height: Math.min(24, Math.max(4, size * 1.1))
                                                    }}
                                                />
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Clear Button */}
                        <div className="pl-2 border-l border-gray-200">
                            <button
                                type="button"
                                onClick={clearCanvas}
                                className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors text-sm"
                                title="Clear"
                                aria-label="Clear Canvas"
                            >
                                🗑️
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

function areCanvasPropsEqual(previous: CanvasProps, next: CanvasProps): boolean {
    const hasStableLowTimeSignal =
        previous.isTimeLow !== undefined && next.isTimeLow !== undefined;

    return (
        previous.roomId === next.roomId &&
        previous.isDrawer === next.isDrawer &&
        previous.currentPlayerId === next.currentPlayerId &&
        previous.artistName === next.artistName &&
        previous.width === next.width &&
        previous.height === next.height &&
        previous.wordSelectedAt === next.wordSelectedAt &&
        previous.correctGuessCount === next.correctGuessCount &&
        previous.totalGuessersCount === next.totalGuessersCount &&
        previous.isTimeLow === next.isTimeLow &&
        (hasStableLowTimeSignal || previous.timeLeft === next.timeLeft)
    );
}

export default React.memo(Canvas, areCanvasPropsEqual);
