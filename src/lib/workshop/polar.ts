// Polar tracking on the drawing board, like AutoCAD's F10. With polar tracking on, the pointer moves
// freely; when the direction from the last point comes close to a multiple of the increment angle
// (90°, 45°, 30°, …), the point is pulled onto that direction and the board shows a dashed ray and
// "Polar: 25.00 < 45°". Unlike the fixed angle steps, it never forces a direction far from the pointer.

import type { SkPt } from "./sketch";

/** The increment angles offered, as in AutoCAD's polar settings (degrees). */
export const POLAR_INCS = [90, 45, 30, 22.5, 15, 10, 5] as const;
export const POLAR_DEFAULT = 45;
/** How close (degrees) the pointer's direction must come to a tracking angle to be pulled onto it. */
export const POLAR_REACH = 4;

export type PolarHit = {
  /** The point on the tracking ray. */ p: SkPt;
  /** The ray's direction, 0° = +X, anticlockwise, 0 to 360. */ ang: number;
  /** Distance from the last point (mm). */ len: number;
};

const r3 = (n: number) => { const v = Math.round(n * 1000) / 1000; return Object.is(v, -0) ? 0 : v; };
const rAng = (n: number) => { const v = Math.round(n * 1e6) / 1e6; return v >= 360 ? v - 360 : v; };

/**
 * The tracked point for pointer `p` from the last point `from`: null when the direction is not within
 * `reach` degrees of a multiple of `inc` (the point is then not tracked). The length snaps to the grid
 * (grid 0: exact).
 */
export function polarTrack(p: SkPt, from: SkPt, inc: number, grid: number, reach = POLAR_REACH): PolarHit | null {
  if (!(inc > 0) || !(inc <= 360)) return null;
  const dx = p[0] - from[0], dy = p[1] - from[1];
  if (Math.hypot(dx, dy) < 1e-9) return null;
  const a = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  const k = Math.round(a / inc), ang = rAng(((k * inc) % 360 + 360) % 360);
  let off = Math.abs(a - k * inc);
  off = Math.min(off, 360 - off);
  if (off > Math.min(reach, inc / 2)) return null;
  const rad = (ang * Math.PI) / 180, ux = Math.cos(rad), uy = Math.sin(rad);
  // The pointer projected onto the ray (never behind the last point).
  let len = Math.max(0, dx * ux + dy * uy);
  if (grid > 0) len = Math.round(len / grid) * grid;
  len = r3(len);
  return { p: [r3(from[0] + len * ux), r3(from[1] + len * uy)], ang, len };
}

/** What the board shows next to the pointer while it tracks. */
export function polarText(h: PolarHit): string {
  const a = Math.round(h.ang * 100) / 100;
  return `Polar: ${h.len.toFixed(2)} < ${a}°`;
}

/** A far point on the ray (for drawing the dashed tracking line across the view). */
export function polarRayEnd(from: SkPt, ang: number, far: number): SkPt {
  const rad = (ang * Math.PI) / 180;
  return [from[0] + far * Math.cos(rad), from[1] + far * Math.sin(rad)];
}
