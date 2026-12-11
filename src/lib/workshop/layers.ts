// Drawing layers on the board (LA): every shape is on one named layer; the Default layer always exists.
// A layer can be hidden (off the plan, not picked, not snapped to, not exported; it still builds in 3D,
// so hiding never changes the part) or locked (shown and snapped to, but nothing on it can be picked,
// moved or changed). New shapes go on the current layer; copies and offsets stay on their source's.
// A placed component's pieces always share one layer.

import { DEFAULT_LAYER, LAYER_NAME, layerOf, isHiddenShape, isLockedShape, type Sketch, type SkLayer, type SkShape } from "./sketch";
import { withGroups } from "./transform";

export const LAYER_LIMIT = 50;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every layer, Default first, with its state. */
export function layerList(sk: Sketch): SkLayer[] {
  const def = sk.layers?.find((l) => l.name === DEFAULT_LAYER) ?? { name: DEFAULT_LAYER };
  return [def, ...(sk.layers ?? []).filter((l) => l.name !== DEFAULT_LAYER)];
}
/** The layer with this name as written in the sketch (names match whatever their case), or undefined. */
export const findLayer = (sk: Sketch, name: string) => layerList(sk).find((l) => same(l.name, name));

/** Adds a layer (or finds the one with that name). */
export function addLayer(sk: Sketch, name: string): { sketch: Sketch; name: string } | { error: string } {
  const n = name.trim();
  const found = findLayer(sk, n);
  if (found) return { sketch: sk, name: found.name };
  if (!LAYER_NAME.test(n)) return { error: "A layer name is 1 to 30 letters, digits, _ or -, starting with a letter or digit (no spaces)." };
  if (layerList(sk).length >= LAYER_LIMIT) return { error: `At most ${LAYER_LIMIT} layers.` };
  return { sketch: { ...sk, layers: [...(sk.layers ?? []), { name: n }] }, name: n };
}

/** Hides / shows or locks / unlocks a layer. */
export function setLayerFlag(sk: Sketch, name: string, flag: "hidden" | "locked", on: boolean): Sketch {
  const l = findLayer(sk, name);
  if (!l) return sk;
  const next: SkLayer = { name: l.name, ...(l.hidden && flag !== "hidden" ? { hidden: true as const } : {}), ...(l.locked && flag !== "locked" ? { locked: true as const } : {}), ...(on ? { [flag]: true as const } : {}) };
  const rest = (sk.layers ?? []).filter((x) => x.name !== l.name);
  // The Default layer is listed only while something is set on it.
  const keep = l.name !== DEFAULT_LAYER || next.hidden || next.locked;
  const layers = keep ? (sk.layers?.some((x) => x.name === l.name) ? (sk.layers ?? []).map((x) => (x.name === l.name ? next : x)) : [...rest, next]) : rest;
  return { ...sk, layers: layers.length ? layers : undefined };
}

/** Removes an empty layer (never Default). */
export function deleteLayer(sk: Sketch, name: string): { sketch: Sketch } | { error: string } {
  const l = findLayer(sk, name);
  if (!l) return { error: `There is no layer called ${name}.` };
  if (l.name === DEFAULT_LAYER) return { error: "The Default layer is always there." };
  const n = sk.shapes.filter((s) => layerOf(s) === l.name).length;
  if (n) return { error: `${l.name} still has ${n} shape${n === 1 ? "" : "s"}: move them to another layer first.` };
  const layers = (sk.layers ?? []).filter((x) => x.name !== l.name);
  return { sketch: { ...sk, layers: layers.length ? layers : undefined } };
}

/** Puts shapes (a placed part as a whole) on a layer. */
export function moveToLayer(sk: Sketch, ids: string[], name: string): Sketch {
  const l = findLayer(sk, name);
  if (!l) return sk;
  const set = withGroups(sk.shapes, ids);
  return { ...sk, shapes: sk.shapes.map((s) => (set.has(s.id) ? onLayer(s, l.name) : s)) };
}
const onLayer = (s: SkShape, name: string): SkShape => {
  if (name === DEFAULT_LAYER) { if (!s.layer) return s; const { layer: _drop, ...rest } = s; void _drop; return rest; }
  return { ...s, layer: name };
};

/** Shapes a command just added (not in `prev`) go on the current layer. */
export function layerNewShapes(prev: Sketch, next: Sketch, layer: string | undefined): Sketch {
  const l = layer && findLayer(next, layer) ? findLayer(next, layer)!.name : DEFAULT_LAYER;
  if (l === DEFAULT_LAYER) return next;
  const old = new Set(prev.shapes.map((s) => s.id));
  if (next.shapes.every((s) => old.has(s.id))) return next;
  return { ...next, shapes: next.shapes.map((s) => (old.has(s.id) ? s : onLayer(s, l))) };
}

/** The sketch as seen on the plan: without its hidden layers' shapes (and their dimensions). */
export function visibleSketch(sk: Sketch): Sketch {
  if (!sk.layers?.some((l) => l.hidden)) return sk;
  return { ...sk, shapes: sk.shapes.filter((s) => !isHiddenShape(sk, s)) };
}
/** Can this shape be picked and changed? (Not on a hidden or locked layer.) */
export const editable = (sk: Sketch, s: SkShape) => !isHiddenShape(sk, s) && !isLockedShape(sk, s);
/** Why a shape cannot be changed, or null. */
export function lockedWhy(sk: Sketch, s: SkShape | undefined): string | null {
  if (!s) return null;
  if (isLockedShape(sk, s)) return `That shape is on the locked layer ${layerOf(s)}: unlock it in Layers first.`;
  if (isHiddenShape(sk, s)) return `That shape is on the hidden layer ${layerOf(s)}.`;
  return null;
}
