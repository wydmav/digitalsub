import React, { useEffect, useRef, useState } from 'react';
import { Check, PenTool, RotateCcw, Trash2, Type } from 'lucide-react';

interface Point {
  x: number;
  y: number;
  t: number;
}

interface Stroke {
  points: Point[];
  color: string;
}

interface SignatureStudioProps {
  label?: string;
  signerName?: string;
  signerRole?: string;
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  compact?: boolean;
  mode?: 'signature' | 'initials';
}

const INK_COLORS = [
  { id: 'obsidian', label: 'Obsidian', hex: '#1D1D1F' },
  { id: 'navy', label: 'Executive Navy', hex: '#1E3A8A' },
] as const;

export const SignatureStudio: React.FC<SignatureStudioProps> = ({
  label = 'Authorised Signature',
  signerName = '',
  signerRole = '',
  value,
  onChange,
  compact = false,
  mode = 'signature',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tab, setTab] = useState<'draw' | 'type'>('draw');
  const [inkColor, setInkColor] = useState<string>('#1D1D1F');
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [typedText, setTypedText] = useState(() => {
    if (mode === 'initials' && signerName) {
      return signerName
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w[0]?.toUpperCase())
        .join('')
        .slice(0, 4);
    }
    return signerName;
  });

  const activeStrokeRef = useRef<Stroke | null>(null);
  const canvasHeight = compact ? 116 : mode === 'initials' ? 120 : 176;

  // Render strokes onto high-DPI canvas with smooth quadratic Bézier interpolation
  const renderCanvas = (strokeList: Stroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) return;

    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(canvasHeight * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, canvasHeight);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of strokeList) {
      if (stroke.points.length === 0) continue;
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;

      if (stroke.points.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke.points[0].x, stroke.points[0].y, 1.6, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      for (let i = 1; i < stroke.points.length; i++) {
        const p0 = stroke.points[i - 1];
        const p1 = stroke.points[i];
        const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const dt = Math.max(1, p1.t - p0.t);
        const velocity = dist / dt;
        const width = Math.max(1.35, Math.min(3.1, 2.9 - velocity * 0.85));

        const midX = (p0.x + p1.x) / 2;
        const midY = (p0.y + p1.y) / 2;

        ctx.beginPath();
        ctx.lineWidth = width;
        if (i === 1) {
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(midX, midY);
        } else {
          const prev = stroke.points[i - 2];
          const prevMidX = (prev.x + p0.x) / 2;
          const prevMidY = (prev.y + p0.y) / 2;
          ctx.moveTo(prevMidX, prevMidY);
          ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
        }
        ctx.stroke();
      }
    }
  };

  useEffect(() => {
    if (tab === 'draw') {
      renderCanvas(strokes);
    }
  }, [strokes, tab, canvasHeight]);

  // Re-render on window resize
  useEffect(() => {
    const onResize = () => {
      if (tab === 'draw' && strokes.length > 0) {
        renderCanvas(strokes);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [strokes, tab]);

  const emitTypedSignature = (text: string, color: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      onChange(null);
      return;
    }
    const offscreen = document.createElement('canvas');
    const width = mode === 'initials' ? 280 : 640;
    const height = mode === 'initials' ? 140 : 180;
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color;
    const fontSize = mode === 'initials' ? 68 : Math.max(44, Math.min(68, 720 / Math.max(8, trimmed.length)));
    ctx.font = `600 ${fontSize}px "Caveat", cursive`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(trimmed, width / 2, height / 2 + 4);
    onChange(offscreen.toDataURL('image/png'));
  };

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      t: Date.now(),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = getPoint(e);
    const newStroke: Stroke = { points: [point], color: inkColor };
    activeStrokeRef.current = newStroke;
    setIsDrawing(true);
    setStrokes((prev) => {
      const next = [...prev, newStroke];
      renderCanvas(next);
      return next;
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !activeStrokeRef.current) return;
    const point = getPoint(e);
    activeStrokeRef.current.points.push(point);
    renderCanvas(strokes);
  };

  const handlePointerUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    activeStrokeRef.current = null;
    const canvas = canvasRef.current;
    if (canvas && strokes.length > 0) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleUndo = () => {
    setStrokes((prev) => {
      const next = prev.slice(0, -1);
      renderCanvas(next);
      if (next.length === 0) {
        onChange(null);
      } else if (canvasRef.current) {
        onChange(canvasRef.current.toDataURL('image/png'));
      }
      return next;
    });
  };

  const handleClear = () => {
    setStrokes([]);
    setTypedText('');
    onChange(null);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  return (
    <div className="rounded-xl border border-[#D2D2D7] bg-white overflow-hidden">
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E5EA] bg-[#F5F5F7] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-[#1D1D1F]">{label}</span>
          <div className="inline-flex items-center rounded-lg border border-[#D2D2D7] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setTab('draw')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'draw' ? 'bg-[#1D1D1F] text-white' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <PenTool className="h-3 w-3" />
              Draw
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('type');
                if (typedText.trim()) emitTypedSignature(typedText, inkColor);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'type' ? 'bg-[#1D1D1F] text-white' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Type className="h-3 w-3" />
              Type
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Ink selector */}
          <div className="flex items-center gap-1.5 pr-2 border-r border-[#D2D2D7]">
            {INK_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={`Ink: ${c.label}`}
                onClick={() => {
                  setInkColor(c.hex);
                  if (tab === 'type' && typedText.trim()) {
                    emitTypedSignature(typedText, c.hex);
                  }
                }}
                className={`h-4 w-4 rounded-full transition-transform ${
                  inkColor === c.hex ? 'ring-2 ring-offset-1 ring-[#EA580C] scale-110' : 'opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          {tab === 'draw' && (
            <button
              type="button"
              onClick={handleUndo}
              disabled={strokes.length === 0}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#6E6E73] hover:bg-white hover:text-[#1D1D1F] disabled:opacity-35 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#6E6E73] hover:bg-white hover:text-[#B91C1C] transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>

      {/* Signing Surface */}
      {tab === 'draw' ? (
        <div className="relative bg-white px-4 pt-3 pb-4">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ height: `${canvasHeight}px` }}
            className="w-full cursor-crosshair touch-none block"
          />

          {/* Saved preview fallback when restored from draft before new strokes */}
          {strokes.length === 0 && value && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
              <img
                src={value}
                alt="Saved signature"
                className="max-h-[82%] max-w-[90%] object-contain"
              />
            </div>
          )}

          {/* Subtle signing baseline */}
          <div className="pointer-events-none absolute inset-x-8 bottom-6 border-b border-dashed border-[#D2D2D7]" />
          <div className="pointer-events-none absolute left-8 bottom-7 text-[11px] font-medium text-[#86868B] select-none">
            {mode === 'initials' ? 'Initials' : 'Sign above line'}
          </div>

          {!value && strokes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="text-xs text-[#86868B]">
                {mode === 'initials'
                  ? 'Draw your initials using trackpad, mouse, or touch'
                  : 'Draw your signature using trackpad, mouse, or touch'}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <input
              type="text"
              value={typedText}
              onChange={(e) => {
                setTypedText(e.target.value);
                emitTypedSignature(e.target.value, inkColor);
              }}
              placeholder={mode === 'initials' ? 'Type initials (e.g. TM)' : 'Type your full legal name'}
              maxLength={mode === 'initials' ? 5 : 64}
              className="tc-input flex-1"
            />
          </div>
          <div className="relative flex items-center justify-center rounded-lg border border-[#E5E5EA] bg-[#FAFAFA] min-h-[112px] px-6">
            {typedText.trim() ? (
              <span
                className="text-5xl select-none"
                style={{ fontFamily: 'var(--font-signature)', color: inkColor }}
              >
                {typedText}
              </span>
            ) : (
              <span className="text-xs text-[#86868B]">Signature preview appears here</span>
            )}
            <div className="pointer-events-none absolute inset-x-8 bottom-4 border-b border-dashed border-[#D2D2D7]" />
          </div>
        </div>
      )}

      {/* Executive Attestation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5EA] bg-[#FAFAFA] px-4 py-2 text-xs text-[#6E6E73]">
        <div className="flex items-center gap-2 min-w-0 truncate">
          <span className="font-medium text-[#1D1D1F] truncate">
            {signerName || 'Unassigned signatory'}
          </span>
          {signerRole && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{signerRole}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {value ? (
            <span className="inline-flex items-center gap-1 font-medium text-[#15803D]">
              <Check className="h-3.5 w-3.5" />
              Captured
            </span>
          ) : (
            <span className="text-[#86868B]">Pending signature</span>
          )}
        </div>
      </div>
    </div>
  );
};
