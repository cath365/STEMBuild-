// A black line on the arena's floor, and the line sensors that read it.
//
// The line is a closed loop of black tape, 19 mm wide (a common electrical-tape width), laid through the
// robot's starting point and running the way the ready-made robot faces (+Y).
//
// TCRT5000 sensor: an infrared light and a phototransistor side by side, looking at one small spot. A
// light floor sends the light back (DO LOW); a black line does not (DO HIGH). Vishay's data sheet gives a
// working distance of 0.2 to 15 mm: further away nothing comes back, and the module says "black" wherever
// it is. The spot's size and the switching point (half the spot dark) are assumed; on a real module you
// set the switching point with its trimmer.

import type { Vec } from "@/lib/workshop/fit";
import { apply, rotateVec, type Pose } from "@/lib/workshop/kinematics";
import type { WorkshopProject } from "@/lib/workshop/project";

export const LINE_MM = 19;
export const IR = { maxMm: 15, spotMm: 5, face: [33.65, 7, 10.5] as Vec, axis: [0, 0, 1] as Vec };
/** Stock parts that see the line. */
const LINE_SENSORS = new Set(["kit-ir"]);

type Pt = [number, number];
/** The loop for an arena 2 m wide (mm): bends both ways, the tightest with a radius of about 200 mm. */
const LOOP: Pt[] = [[0, -350], [0, -175], [0, 0], [0, 175], [0, 350], [-130, 640], [-420, 730], [-690, 590], [-740, 300], [-560, 80], [-520, -130], [-700, -360], [-690, -640], [-430, -790], [-130, -670]];
const PER_SPAN = 24;

const paths = new Map<number, Pt[]>();
/** The middle of the line as a closed chain of points, for a square arena `size` mm wide. */
export function linePath(size: number): Pt[] {
  const known = paths.get(size);
  if (known) return known;
  const k = size / 2000, n = LOOP.length, out: Pt[] = [];
  // Catmull-Rom: a smooth curve through every point.
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [LOOP[(i + n - 1) % n], LOOP[i], LOOP[(i + 1) % n], LOOP[(i + 2) % n]];
    for (let s = 0; s < PER_SPAN; s++) {
      const t = s / PER_SPAN, f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([f(0) * k, f(1) * k]);
    }
  }
  paths.set(size, out);
  return out;
}
/** Distance from a point on the floor to the middle of the line, and how far round the loop that is (0 to 1). */
export function fromLine(x: number, y: number, size: number): { mm: number; round: number } {
  const p = linePath(size);
  let best = Infinity, at = 0;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (d < best) { best = d; at = (i + t) / p.length; }
  }
  return { mm: best, round: at };
}

export type LineReading = {
  /** What its DO pin says: HIGH (true) for black, or for no reflection at all. */
  black: boolean;
  /** Share of the spot it looks at that is black, 0 to 1. */
  dark: number;
  /** Its height above the floor, mm; null when it does not look down at the floor. */
  mm: number | null;
};
/** What each line sensor reads now, with the robot standing where `poses` says. `lined`: is there a line on the floor? */
export function lineReadings(p: WorkshopProject, poses: Map<string, Pose>, size: number, lined: boolean): Record<string, LineReading> {
  const out: Record<string, LineReading> = {};
  for (const b of p.bodies) {
    if (b.kind !== "stock" || !LINE_SENSORS.has(b.stockId) || !b.studioPartId) continue;
    const pose = poses.get(b.id);
    if (!pose) continue;
    const eye = apply(pose, IR.face), dir = rotateVec(pose, IR.axis);
    if (dir[2] > -0.5) { out[b.studioPartId] = { black: true, dark: 0, mm: null }; continue; }   // looking sideways or up
    const mm = Math.max(0, eye[2]) / -dir[2], x = eye[0] + dir[0] * mm, y = eye[1] + dir[1] * mm;
    // The line's edge is nearly straight across a 5 mm spot: the dark share grows evenly as the spot slides over it.
    const dark = lined ? Math.max(0, Math.min(1, 0.5 + (LINE_MM / 2 - fromLine(x, y, size).mm) / IR.spotMm)) : 0;
    out[b.studioPartId] = { black: mm > IR.maxMm || dark >= 0.5, dark, mm };
  }
  return out;
}
