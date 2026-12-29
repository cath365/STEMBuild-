// TRIM and EXTEND with a fence (the F option, as in AutoCAD): a line of one or more segments drawn across
// the plan; every piece it crosses is trimmed (TRIM), or every line, arc and open polyline it crosses is
// extended at the end nearer the crossing (EXTEND). All of it is one step, so one undo takes it back.

import { dist, type SkPt, type Sketch } from "./sketch";
import { editable } from "./layers";
import { canExtend, extendAt } from "./extend";
import { crossings, pathOf, trimAt, type Cutters } from "./trim";

export type FenceResult = { sketch: Sketch; /** How many pieces were trimmed / shapes extended. */ done: number; /** Crossed, but could not be (nothing to trim or extend to, locked, …). */ skipped: number; /** A closed shape was opened (no longer solid or a hole). */ opened: boolean } | { error: string };

const MAX_STEPS = 1000;
const fenceCutters = (fence: SkPt[]): Cutters => ({ segs: fence.slice(1).map((b, i) => ({ a: fence[i], b, owner: "" })), curves: [] });

/** Where the fence crosses each shape that can be changed, in the order the shapes are drawn. */
function crossed(sk: Sketch, fence: SkPt[], fits: (id: string) => boolean): { id: string; q: SkPt }[] {
  const by = fenceCutters(fence), out: { id: string; q: SkPt }[] = [];
  for (const s of sk.shapes) {
    if (!fits(s.id) || s.comp || s.kind === "wall" || !editable(sk, s)) continue;
    const path = pathOf(s);
    if (path) for (const pc of path.pieces) for (const q of crossings(pc, by)) out.push({ id: s.id, q });
  }
  return out;
}

const key = (id: string, q: SkPt) => `${id}@${q[0].toFixed(6)},${q[1].toFixed(6)}`;

/** TRIM, F: every piece the fence crosses is trimmed, up to the nearest crossings, as if clicked there. */
export function fenceTrim(sk: Sketch, fence: SkPt[], newId: () => string): FenceResult {
  if (fence.length < 2 || dist(fence[0], fence[fence.length - 1]) + fence.slice(1).reduce((s, p, i) => s + dist(fence[i], p), 0) < 1e-6) return { error: "Draw the fence across the pieces to trim: at least two different points." };
  let cur = sk, done = 0, opened = false;
  const failed = new Set<string>();
  for (let step = 0; step < MAX_STEPS; step++) {
    // A piece trimmed away is no longer crossed, so look again each time: the next crossing not yet tried.
    const hit = crossed(cur, fence, () => true).find((h) => !failed.has(key(h.id, h.q)));
    if (!hit) break;
    const r = trimAt(cur, hit.id, hit.q, newId);
    if ("error" in r) { failed.add(key(hit.id, hit.q)); continue; }
    cur = r.sketch; done++; opened ||= r.opened;
  }
  if (!done) return { error: crossed(sk, fence, () => true).length ? "Nothing the fence crosses could be trimmed: nothing else crosses those pieces. Use E (erase) to remove a whole shape." : "The fence crosses nothing that can be trimmed. Draw it across the pieces to remove." };
  return { sketch: cur, done, skipped: new Set([...failed].map((k) => k.split("@")[0])).size, opened };
}

/** EXTEND, F: every line, arc and open polyline the fence crosses grows at the end nearer the crossing. */
export function fenceExtend(sk: Sketch, fence: SkPt[]): FenceResult {
  if (fence.length < 2) return { error: "Draw the fence across the ends to extend: at least two points." };
  const ok = new Set(sk.shapes.filter(canExtend).map((s) => s.id));
  const first = new Map<string, SkPt>();
  for (const h of crossed(sk, fence, (id) => ok.has(id))) if (!first.has(h.id)) first.set(h.id, h.q);
  if (!first.size) return { error: "The fence crosses no line, arc or open polyline. Draw it across the ends to extend." };
  let cur = sk, done = 0, skipped = 0;
  for (const [id, q] of first) {
    const r = extendAt(cur, id, q);
    if ("error" in r) { skipped++; continue; }
    cur = r.sketch; done++;
  }
  if (!done) return { error: "Nothing the fence crosses could be extended: no shape lies ahead of those ends." };
  return { sketch: cur, done, skipped, opened: false };
}
