import * as React from "react";

import type { Strings } from "./strings";

const HEIGHT = 160;

/** Draw-to-sign canvas. Calls `onChange` with a PNG data URL after each stroke, `undefined` when cleared. */
export function SignaturePad({
  id,
  value,
  onChange,
  invalid,
  describedBy,
  t,
}: {
  id: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  invalid?: boolean;
  describedBy?: string;
  /** Fixed text in the Form's language. */
  t: Strings;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const last = React.useRef<{ x: number; y: number } | null>(null);
  const isImage = value?.startsWith("data:image/") ?? false;

  const setup = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.lineWidth = 2.5 * (canvas.width / Math.max(canvas.clientWidth, 1));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = getComputedStyle(canvas).color;
    return { canvas, ctx };
  }, []);

  // Size the bitmap to the displayed size and restore an existing drawing.
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(canvas.clientWidth, 1) * dpr;
    canvas.height = HEIGHT * dpr;
    if (isImage && value) {
      const img = new Image();
      img.onload = () => canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = value;
    }
    // Only on mount: later value changes come from our own strokes or from clear().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * e.currentTarget.width) / rect.width,
      y: ((e.clientY - rect.top) * e.currentTarget.height) / rect.height,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = setup();
    if (!s) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    // A tap leaves a dot.
    s.ctx.beginPath();
    s.ctx.moveTo(p.x, p.y);
    s.ctx.lineTo(p.x + 0.01, p.y);
    s.ctx.stroke();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const s = setup();
    if (!s) return;
    const p = point(e);
    s.ctx.beginPath();
    s.ctx.moveTo(last.current.x, last.current.y);
    s.ctx.lineTo(p.x, p.y);
    s.ctx.stroke();
    last.current = p;
  };

  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    const canvas = canvasRef.current;
    if (canvas) onChange(canvas.toDataURL("image/png"));
  };

  const clear = () => {
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    onChange(undefined);
  };

  const hasFileRef = value !== undefined && !isImage;

  return (
    <div>
      <canvas
        id={id}
        ref={canvasRef}
        // Focusable so a blocked press can move here.
        tabIndex={-1}
        role="img"
        aria-label={t.signatureArea}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        style={{ height: HEIGHT, touchAction: "none" }}
        className="block w-full cursor-crosshair rounded-[var(--co-radius)] border border-dashed border-[color:var(--co-border)] bg-white text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--co-brand)] aria-invalid:border-[color:var(--co-error)]"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <div className="mt-2 flex items-center justify-between text-sm text-[color:var(--co-muted)]">
        <span>{hasFileRef ? t.signatureSaved : value ? t.signed : t.signAbove}</span>
        <button
          type="button"
          onClick={clear}
          disabled={value === undefined}
          className="inline-flex min-h-11 items-center rounded-[var(--co-radius)] px-3 underline underline-offset-4 disabled:opacity-40"
        >
          {t.clearSignature}
        </button>
      </div>
    </div>
  );
}
