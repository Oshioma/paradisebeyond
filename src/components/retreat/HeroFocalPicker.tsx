"use client";

import { useEffect, useRef, useState } from "react";
import { cleanFocal, focalStyle, type Focal } from "@/lib/images";
import { cn } from "@/lib/utils";

/** Recommended hero size, shown to hosts before and after upload. */
export const HERO_RECOMMENDED = "Landscape (3:2), at least 2000 px wide — e.g. 2400 × 1600 px";
/** Below this width the hero starts to look soft on a large screen. */
const MIN_GOOD_WIDTH = 1600;

/**
 * Lets the host choose where the hero photo crops around. The hero appears as a
 * wide banner on computers, a tall banner on phones and a portrait card in
 * listings, so rather than one fixed crop the host taps the part that matters
 * (a face, the pool, the view) and every shape keeps that spot in view. Live
 * previews of each shape update as they tap or drag.
 */
export function HeroFocalPicker({
  url,
  focal,
  onChange,
  onReplace,
}: {
  url: string;
  focal?: Focal;
  onChange: (f: Focal | undefined) => void;
  /** Clears the photo so a new one can be uploaded. */
  onReplace?: () => void;
}) {
  const point = cleanFocal(focal) ?? { x: 50, y: 50 };
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // Read the photo's real size for the "too small / portrait" notes.
  useEffect(() => {
    setSize(null);
    if (!url) return;
    const im = new Image();
    im.onload = () => setSize({ w: im.naturalWidth, h: im.naturalHeight });
    im.src = url;
  }, [url]);

  const setFrom = (clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return;
    onChange(cleanFocal({ x: ((clientX - r.left) / r.width) * 100, y: ((clientY - r.top) / r.height) * 100 }));
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    onChange(cleanFocal({ x: point.x + m[0], y: point.y + m[1] }));
  };

  const style = focalStyle(point);
  const small = size && size.w < MIN_GOOD_WIDTH;
  const portrait = size && size.h > size.w;

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1 text-[0.7rem] uppercase tracking-eyebrow text-ink-muted">Choose the crop</p>
        <p className="mb-2 text-xs text-ink-muted">
          Tap or drag on the photo to mark the part that must always stay in view. Every screen
          size crops around that point — check the previews below.
        </p>
        <div className="flex flex-wrap items-start gap-4">
          <div
            ref={box}
            role="slider"
            tabIndex={0}
            aria-label="Hero focus point — use the arrow keys to move it"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={point.x}
            aria-valuetext={`${point.x}% across, ${point.y}% down`}
            onKeyDown={onKey}
            onPointerDown={(e) => {
              dragging.current = true;
              (e.target as Element).setPointerCapture?.(e.pointerId);
              setFrom(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => { if (dragging.current) setFrom(e.clientX, e.clientY); }}
            onPointerUp={() => { dragging.current = false; }}
            onPointerCancel={() => { dragging.current = false; }}
            className="relative inline-block max-w-md cursor-crosshair touch-none select-none overflow-hidden rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-clay-500"
          >
            {/* The whole photo, uncropped, so the host can see everything they can choose from. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" draggable={false} className="pointer-events-none block max-h-80 w-auto max-w-full" />
            <span
              aria-hidden
              className="pointer-events-none absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_2px_rgba(0,0,0,0.45)]"
              style={{ left: `${point.x}%`, top: `${point.y}%` }}
            >
              <span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
            </span>
          </div>
          <div className="flex flex-wrap gap-2 sm:flex-col">
            {onReplace && (
              <button
                type="button"
                onClick={onReplace}
                className="rounded-full border border-ink/15 px-3 py-1.5 text-[0.65rem] uppercase tracking-eyebrow text-ink-soft hover:border-ink/40"
              >
                Replace photo
              </button>
            )}
            {cleanFocal(focal) && (
              <button
                type="button"
                onClick={() => onChange(undefined)}
                className="rounded-full border border-ink/15 px-3 py-1.5 text-[0.65rem] uppercase tracking-eyebrow text-ink-soft hover:border-ink/40"
              >
                Reset to centre
              </button>
            )}
          </div>
        </div>
        {(small || portrait) && (
          <div className="mt-2 space-y-1 text-xs text-clay-600">
            {small && (
              <p>
                This photo is {size!.w} × {size!.h} px, so it may look soft on large screens.
                For best results use {HERO_RECOMMENDED.toLowerCase()}.
              </p>
            )}
            {portrait && (
              <p>This is a portrait photo. On computers the banner is wide, so much of the top and bottom will be cut off. A landscape photo works best.</p>
            )}
          </div>
        )}
      </div>

      <div>
        <p className="mb-2 text-[0.7rem] uppercase tracking-eyebrow text-ink-muted">How it will look</p>
        <div className="flex flex-wrap items-end gap-4">
          <Preview label="Computer" className="aspect-[16/7] w-64">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" className="h-full w-full object-cover" style={style} />
          </Preview>
          <Preview label="Phone" className="aspect-[9/16] w-20">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" className="h-full w-full object-cover" style={style} />
          </Preview>
          <Preview label="Listing card" className="aspect-[4/5] w-24">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" className="h-full w-full object-cover" style={style} />
          </Preview>
        </div>
      </div>
    </div>
  );
}

function Preview({ label, className, children }: { label: string; className: string; children: React.ReactNode }) {
  return (
    <figure className="space-y-1">
      <div className={cn("overflow-hidden rounded-lg bg-sand-200 ring-1 ring-ink/10", className)}>{children}</div>
      <figcaption className="text-[0.65rem] uppercase tracking-eyebrow text-ink-muted">{label}</figcaption>
    </figure>
  );
}
