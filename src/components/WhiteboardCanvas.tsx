import { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine, Trash2 } from 'lucide-react';
import { getCopy } from '../i18n.ts';
import type { Language, WhiteboardStroke } from '../types.ts';

interface WhiteboardCanvasProps {
  strokes: WhiteboardStroke[];
  canDraw: boolean;
  isHost: boolean;
  allowStudentDraw: boolean;
  lang: Language;
  onAddStroke: (stroke: WhiteboardStroke) => void;
  onClear: () => void;
  onToggleStudentDraw: (allow: boolean) => void;
}

const COLORS = ['#0f172a', '#0f766e', '#be123c', '#1d4ed8', '#b45309'];

export function WhiteboardCanvas({
  strokes,
  canDraw,
  isHost,
  allowStudentDraw,
  lang,
  onAddStroke,
  onClear,
  onToggleStudentDraw,
}: WhiteboardCanvasProps) {
  const t = getCopy(lang);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const activeStrokeRef = useRef<WhiteboardStroke | null>(null);

  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(3);

  function redrawAll(ctx: CanvasRenderingContext2D, width: number, height: number, list: WhiteboardStroke[]) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Subtle ruled grid
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1;
    const step = 32;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    for (const s of list) {
      if (s.points.length === 0) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.tool === 'eraser' ? '#ffffff' : s.color;
      ctx.lineWidth = s.tool === 'eraser' ? Math.max(14, s.size * 3) : s.size;
      ctx.beginPath();
      s.points.forEach((pt, idx) => {
        const x = pt.x * width;
        const y = pt.y * height;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (s.points.length === 1) {
        const x = s.points[0].x * width;
        const y = s.points[0].y * height;
        ctx.lineTo(x + 0.5, y + 0.5);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        redrawAll(ctx, rect.width, rect.height, strokes);
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [strokes]);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!canDraw) return;
    const pt = getPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const stroke: WhiteboardStroke = {
      id: `str_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      userId: 'local',
      color,
      size,
      tool,
      points: [pt],
    };
    activeStrokeRef.current = stroke;
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    const pt = getPoint(e);
    const canvas = canvasRef.current;
    if (!pt || !canvas) return;
    activeStrokeRef.current.points.push(pt);
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (ctx) {
      redrawAll(ctx, rect.width, rect.height, [...strokes, activeStrokeRef.current]);
    }
  }

  function finishStroke() {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    drawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    onAddStroke(finished);
  }

  return (
    <div className="flex flex-col h-full bg-white rounded-xl overflow-hidden border border-slate-200">
      <div className="px-3 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
        {canDraw ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setTool('pen')}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                tool === 'pen' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
              aria-label="Pen"
            >
              <PenLine className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('eraser')}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                tool === 'eraser' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
              aria-label="Eraser"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-1 px-1">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setColor(c);
                    setTool('pen');
                  }}
                  style={{ backgroundColor: c }}
                  className={`w-6 h-6 rounded-full border-2 ${
                    color === c && tool === 'pen' ? 'border-slate-900 scale-110' : 'border-white'
                  }`}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
            <input
              type="range"
              min={2}
              max={10}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="w-16 accent-[#0f766e]"
              aria-label="Stroke size"
            />
          </div>
        ) : (
          <span className="text-xs font-medium text-slate-600">{t.live.viewOnlyBoard}</span>
        )}

        {isHost && (
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={allowStudentDraw}
                onChange={(e) => onToggleStudentDraw(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>{t.live.allowStudentDraw}</span>
            </label>
            <button
              type="button"
              onClick={onClear}
              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-slate-700 text-xs font-medium flex items-center gap-1 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.live.clearBoard}</span>
            </button>
          </div>
        )}
      </div>

      <div ref={containerRef} className="relative flex-1 min-h-[240px] touch-none bg-white">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`block w-full h-full ${canDraw ? 'cursor-crosshair' : 'cursor-default'}`}
        />
      </div>
    </div>
  );
}
