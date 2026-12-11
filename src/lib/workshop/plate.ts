// "Plate for these parts" (PLATE): one solid plate drawn round placed components, a set margin beyond
// their boards, so their mounting holes go right through it. Pure: the board passes the shapes in.
// The plate covers the board outlines (port zones that stick out past a board's edge stay outside:
// the plugs go in from the side). A mounting hole closer to the plate edge than the minimum wall
// (docs/PRODUCT-VISION.md, Engineering standards: 1.2 mm) is reported with the margin that fixes it.

import { dist, type SkPt, type SkShape } from "./sketch";

/** Thinnest wall that prints reliably (mm). */
export const MIN_WALL = 1.2;
const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;

/** The placed components on the sketch: their group ids, in the order they were placed. */
export function placedGroups(shapes: SkShape[]): string[] {
  return [...new Set(shapes.filter((s) => s.comp?.role === "outline").map((s) => s.comp!.group))];
}

/** The group of the component a shape belongs to, if it is part of one. */
export const groupOfShape = (shapes: SkShape[], id: string | undefined): string | undefined => shapes.find((s) => s.id === id)?.comp?.group;

export type PlateResult = { shape: SkShape; /** Set when a hole is too near the edge. */ warn?: string; /** The smallest margin that keeps every hole at least MIN_WALL from the edge. */ needed?: number } | { error: string };

/**
 * The plate round the components `groups` (all placed components when empty), `margin` mm beyond
 * their board outlines, `h` thick. A rectangle: round its corners afterwards with F, P.
 */
export function plateAround(shapes: SkShape[], groups: string[], margin: number, h: number, newId: () => string): PlateResult {
  if (!(margin >= 0) || !Number.isFinite(margin)) return { error: "The margin must be 0 or more (mm)." };
  if (!(h > 0)) return { error: "The plate needs a height above 0." };
  const all = placedGroups(shapes);
  if (!all.length) return { error: "There are no parts to put a plate under: place one first (I, or the Part list)." };
  const chosen = groups.length ? groups.filter((g) => all.includes(g)) : all;
  if (!chosen.length) return { error: "None of the picked parts is on the drawing any more: pick again, or Enter for all parts." };
  const outlines = shapes.filter((s) => s.comp?.role === "outline" && chosen.includes(s.comp.group));
  const xs = outlines.flatMap((s) => s.pts.map((p) => p[0])), ys = outlines.flatMap((s) => s.pts.map((p) => p[1]));
  const lo: SkPt = [r3(Math.min(...xs) - margin), r3(Math.min(...ys) - margin)], hi: SkPt = [r3(Math.max(...xs) + margin), r3(Math.max(...ys) + margin)];
  const shape: SkShape = { id: newId(), kind: "rect", pts: [lo, hi], h, op: "add", v: 2, name: "Plate" };

  // The thinnest bit of plate left between a mounting hole and the plate's edge.
  let worst: { gap: number; hole: SkShape } | null = null;
  for (const s of shapes) {
    if (s.comp?.role !== "hole" || !chosen.includes(s.comp.group)) continue;
    const [c, e] = s.pts, r = dist(c, e);
    const gap = Math.min(c[0] - r - lo[0], hi[0] - c[0] - r, c[1] - r - lo[1], hi[1] - c[1] - r);
    if (!worst || gap < worst.gap) worst = { gap, hole: s };
  }
  if (worst && worst.gap < MIN_WALL - 1e-9) {
    const needed = Math.ceil((margin + MIN_WALL - worst.gap) * 10 - 1e-6) / 10;
    const part = outlines.find((o) => o.comp!.group === worst.hole.comp!.group)?.name ?? "a part";
    const where = worst.hole.name ? `${worst.hole.name} of the ${part}` : `A hole of the ${part}`;
    return { shape, needed, warn: `${where[0].toUpperCase()}${where.slice(1)} is only ${Math.max(0, r3(worst.gap)).toFixed(2)} mm from the plate edge: under the ${MIN_WALL} mm minimum wall, it may crack. A margin of ${needed} mm fixes it (U, then PLATE again).` };
  }
  return { shape };
}
