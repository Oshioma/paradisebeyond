/**
 * Imagery.
 *
 * Every image in the magazine flows through this single helper, so swapping the
 * demo placeholders for real photography (Supabase Storage, Cloudinary, etc.)
 * is a one-file change: return your CDN URL from `img()` and re-enable
 * `next/image` optimisation + `remotePatterns` in next.config.mjs.
 *
 * Today it returns a self-contained, deterministic gradient from the local
 * /api/placeholder route — no external photo host required, so the site renders
 * identically online or offline.
 */

/** The slot key for a seed — also what the admin media manager keys uploads by. */
export function slotKey(seed: string): string {
  return `pb-${seed}`;
}

export function img(seed: string, width: number, height: number): string {
  const s = encodeURIComponent(slotKey(seed));
  // Routed through /api/img so admin image overrides apply everywhere.
  return `/api/img?seed=${s}&w=${Math.round(width)}&h=${Math.round(height)}`;
}

/** A wide editorial/hero crop. */
export function hero(seed: string): string {
  return img(seed, 2000, 1200);
}

/** A portrait crop for host photos. */
export function portrait(seed: string): string {
  return img(seed, 600, 720);
}

/**
 * Focus point for a photo, in percent of its width/height (0–100). The hero is
 * shown in very different shapes — a wide desktop banner, a tall phone banner,
 * portrait and landscape cards — so instead of one fixed crop the host picks
 * the spot that must stay in view, and every shape crops around it.
 */
export interface Focal {
  x: number;
  y: number;
}

/** Clamp/round a focus point; returns undefined for missing or centred points. */
export function cleanFocal(f: Partial<Focal> | null | undefined): Focal | undefined {
  if (!f || typeof f.x !== "number" || typeof f.y !== "number" || !isFinite(f.x) || !isFinite(f.y)) return undefined;
  const c = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
  const out = { x: c(f.x), y: c(f.y) };
  return out.x === 50 && out.y === 50 ? undefined : out;
}

/** `style` for an object-cover image so it crops around the focus point. */
export function focalStyle(f: Partial<Focal> | null | undefined): { objectPosition: string } | undefined {
  const c = cleanFocal(f);
  return c ? { objectPosition: `${c.x}% ${c.y}%` } : undefined;
}
