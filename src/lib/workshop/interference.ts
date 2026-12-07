// Interference, clearance and motion checks on the real geometry (manifold-3d), in the bodies'
// actual poses. Custom parts use their CAD meshes; stock parts (electronics, fasteners) use their
// outline boxes, which the learner is told. Two parts that only touch (a bracket screwed flat to a
// plate) have no shared volume; parts that occupy the same space do, and the shared volume is
// reported in mm³ with where it is.

import type { MeshData } from "./cad";
import type { Vec } from "./fit";
import { posedBodies, descendants, type Pose } from "./kinematics";
import type { WorkshopProject } from "./project";

type Solid = {
  transform(m: number[]): Solid; intersect(o: Solid): Solid; volume(): number; isEmpty(): boolean; delete(): void;
  boundingBox(): { min: number[]; max: number[] }; minGap(o: Solid, search: number): number;
};
export type InterferenceKernel = {
  Manifold: { new (mesh: unknown): unknown; cube(s: [number, number, number], center?: boolean): unknown };
  Mesh: new (o: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }) => unknown;
};
export type SolidSpec = { id: string; name: string; mesh?: MeshData; size?: Vec };
export type Clash = { a: string; b: string; volume: number; at: Vec; size: Vec };

/** Column-major 4×4 for manifold-3d from a pose. */
const mat = (p: Pose) => [p.r[0], p.r[3], p.r[6], 0, p.r[1], p.r[4], p.r[7], 0, p.r[2], p.r[5], p.r[8], 0, p.t[0], p.t[1], p.t[2], 1];

class Solids {
  private base = new Map<string, Solid>();
  constructor(private k: InterferenceKernel, specs: SolidSpec[]) {
    for (const s of specs) {
      let m: Solid | null = null;
      if (s.mesh) m = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: s.mesh.positions, triVerts: s.mesh.indices })) as Solid;
      else if (s.size) m = k.Manifold.cube(s.size, false) as Solid;
      if (m) this.base.set(s.id, m);
    }
  }
  posed(id: string, p: Pose) { const b = this.base.get(id); return b ? b.transform(mat(p)) : null; }
  has(id: string) { return this.base.has(id); }
  dispose() { for (const s of this.base.values()) s.delete(); this.base.clear(); }
}

function overlap(a: Solid, b: Solid, minVolume: number): Omit<Clash, "a" | "b"> | null {
  const A = a.boundingBox(), B = b.boundingBox();
  for (let i = 0; i < 3; i++) if (Math.min(A.max[i], B.max[i]) - Math.max(A.min[i], B.min[i]) <= 0) return null;
  const x = a.intersect(b);
  try {
    if (x.isEmpty()) return null;
    const v = x.volume();
    if (v < minVolume) return null;
    const bb = x.boundingBox();
    return { volume: v, at: [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2) as Vec, size: [0, 1, 2].map((i) => bb.max[i] - bb.min[i]) as Vec };
  } finally { x.delete(); }
}

/** Every pair of bodies that share volume (more than `minVolume` mm³), in their current poses. */
export function interference(k: InterferenceKernel, project: WorkshopProject, specs: SolidSpec[], opts: { values?: Record<string, number>; minVolume?: number; ignore?: [string, string][] } = {}): Clash[] {
  const solids = new Solids(k, specs);
  const poses = posedBodies(project, opts.values);
  const placed = project.bodies.filter((b) => solids.has(b.id)).map((b) => ({ id: b.id, s: solids.posed(b.id, poses.get(b.id)!)! }));
  const skip = new Set((opts.ignore ?? []).map(([a, b]) => [a, b].sort().join("|")));
  const out: Clash[] = [];
  try {
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
      if (skip.has([placed[i].id, placed[j].id].sort().join("|"))) continue;
      const o = overlap(placed[i].s, placed[j].s, opts.minVolume ?? 1);
      if (o) out.push({ a: placed[i].id, b: placed[j].id, ...o });
    }
  } finally { for (const p of placed) p.s.delete(); solids.dispose(); }
  return out;
}

/** Smallest gap between two bodies in mm (0 if they touch or overlap; `search` if further apart than that). */
export function clearance(k: InterferenceKernel, project: WorkshopProject, specs: SolidSpec[], a: string, b: string, search = 100): number | null {
  const solids = new Solids(k, specs);
  const poses = posedBodies(project);
  const A = solids.posed(a, poses.get(a)!), B = solids.posed(b, poses.get(b)!);
  try { return A && B ? A.minGap(B, search) : null; }
  finally { A?.delete(); B?.delete(); solids.dispose(); }
}

/**
 * Turn (or slide) a joint through its range and find where the moving parts — the joint's child and
 * everything attached to it — hit anything else. The joint's own parent is ignored at the pivot only if
 * `allowParent` (hinge pins sit inside their knuckles).
 */
export function sweepJoint(k: InterferenceKernel, project: WorkshopProject, specs: SolidSpec[], jointId: string, opts: { steps?: number; minVolume?: number; allowParent?: boolean } = {}) {
  const j = project.joints.find((x) => x.id === jointId);
  if (!j) throw new Error("No such joint.");
  const moving = new Set([j.child, ...descendants(project, j.child)]);
  const solids = new Solids(k, specs);
  const steps = Math.max(2, opts.steps ?? 24);
  const blocked: { value: number; with: string; volume: number }[] = [];
  try {
    const statics = project.bodies.filter((b) => !moving.has(b.id) && solids.has(b.id) && !(opts.allowParent && b.id === j.parent));
    const fixedPoses = posedBodies(project);
    const still = statics.map((b) => ({ id: b.id, s: solids.posed(b.id, fixedPoses.get(b.id)!)! }));
    try {
      for (let i = 0; i <= steps; i++) {
        const value = j.min + ((j.max - j.min) * i) / steps;
        const poses = posedBodies(project, { [j.id]: value });
        for (const id of moving) {
          if (!solids.has(id)) continue;
          const m = solids.posed(id, poses.get(id)!)!;
          try {
            for (const s of still) { const o = overlap(m, s.s, opts.minVolume ?? 1); if (o) blocked.push({ value, with: s.id, volume: o.volume }); }
          } finally { m.delete(); }
        }
      }
    } finally { for (const s of still) s.s.delete(); }
  } finally { solids.dispose(); }
  const free = [...new Set(Array.from({ length: steps + 1 }, (_, i) => j.min + ((j.max - j.min) * i) / steps))].filter((v) => !blocked.some((b) => b.value === v));
  return { blocked, free, firstBlocked: blocked.length ? blocked.reduce((m, b) => (Math.abs(b.value - j.value) < Math.abs(m.value - j.value) ? b : m)) : null };
}
