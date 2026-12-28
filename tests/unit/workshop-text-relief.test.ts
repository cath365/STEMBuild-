import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { applySketch, cleanSketch, sketchFeatures, textHost, type SkShape, type Sketch } from "../../src/lib/workshop/sketch";
import { autoStroke, textReliefPolys } from "../../src/lib/workshop/font";

type K = Kernel & { CrossSection: { new (p: [number, number][][], fill?: string): { area(): number; delete(): void } } };
let k: K;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as K; });
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} should be ${b} ± ${tol}`);
const base: PartDef = { id: "p", name: "Plate", params: [], features: [], mounts: [], material: "PLA", revision: 1 };
const plate: SkShape = { id: "plate", kind: "rect", pts: [[0, 0], [60, 20]], h: 4, op: "auto", v: 2 };
const text = (relief: SkShape["relief"], words = "HI"): SkShape => ({ id: "t", kind: "text", pts: [[5, 5], [5, 13]], text: words, h: 10, op: "add", v: 2, ...(relief ? { relief } : {}) });
const build = (...shapes: SkShape[]) => evaluatePart(k, applySketch(base, { grid: 5, shapes }));
const plateVolume = 60 * 20 * 4;

test("raised text stands 1 mm on the top of the plate, fused into one watertight solid", () => {
  const r = build(plate, text({ mode: "raise", depth: 1 }));
  assert.ok(r.watertight, "watertight");
  near(r.bbox.max[2], 5, 1e-6, "letters' top: plate top 4 + 1");
  assert.ok(r.volume > plateVolume + 10, `letters add volume (${r.volume})`);
  // One solid, not loose letters: the 2D union of the strokes times the height is what was added.
  const cs = new k.CrossSection(textReliefPolys(text(undefined), autoStroke(8)), "Positive"), area = cs.area(); cs.delete();
  near(r.volume - plateVolume, area * 1, area * 0.02, "added volume = letter area × 1 mm");
});

test("engraved text is cut 1 mm into the top of the plate; the plate keeps its height", () => {
  const r = build(plate, text({ mode: "engrave", depth: 1 }));
  assert.ok(r.watertight, "watertight");
  near(r.bbox.max[2], 4, 1e-6, "top of the plate unchanged");
  const cs = new k.CrossSection(textReliefPolys(text(undefined), autoStroke(8)), "Positive"), area = cs.area(); cs.delete();
  near(plateVolume - r.volume, area * 1, area * 0.02, "removed volume = letter area × 1 mm");
});

test("strokes are joined, never cancelled: a crossing X is solid where its strokes overlap", () => {
  const polys = textReliefPolys({ pts: [[0, 0], [0, 6]], text: "X" }, 1);
  const pos = new k.CrossSection(polys, "Positive"), odd = new k.CrossSection(polys, "EvenOdd");
  const sum = polys.reduce((t, p) => { const c = new k.CrossSection([p]); const a = c.area(); c.delete(); return t + a; }, 0);
  assert.ok(pos.area() < sum, "overlaps are counted once");
  assert.ok(pos.area() > odd.area(), "even-odd would have punched holes where the strokes cross");
  // Two diagonals 1 mm wide and √52 mm long, less the rhombus where they cross (w² / sin of the angle between
  // them), plus a half-disc of round end at each of the four tips (the 12-sided ends sit just outside the circle).
  const cross = 2 * Math.atan(4 / 6), expected = 2 * Math.sqrt(52) - 1 / Math.sin(cross) + 4 * (Math.PI * 0.25) / 2;
  near(pos.area(), expected, 0.1, "area of the X");
  pos.delete(); odd.delete();
});

test("the letters go on the smallest solid under them, at its height; free letters stand on the bed", () => {
  const boss: SkShape = { id: "boss", kind: "rect", pts: [[2, 2], [30, 18]], h: 3, z: 4, op: "add", v: 2 };
  const sk: Sketch = { grid: 5, shapes: [plate, boss, text({ mode: "raise", depth: 0.6 })] };
  assert.equal(textHost(sk, sk.shapes[2])?.id, "boss");
  near(evaluatePart(k, applySketch(base, sk)).bbox.max[2], 7.6, 1e-6, "boss top 7 + 0.6");
  // On nothing: raised letters stand alone; an engraving has nothing to cut and makes nothing.
  const alone = build(text({ mode: "raise", depth: 2 }));
  assert.ok(alone.watertight); near(alone.bbox.min[2], 0, 1e-6, "on the bed"); near(alone.bbox.max[2], 2, 1e-6, "2 mm tall");
  assert.equal(sketchFeatures({ grid: 5, shapes: [text({ mode: "engrave", depth: 1 })] }).length, 0);
  // A flat label adds nothing to the solid.
  near(build(plate, text(undefined)).volume, plateVolume, 1e-6, "flat label");
});

test("relief is saved with the text and checked when read back", () => {
  const sk: Sketch = { grid: 5, shapes: [plate, text({ mode: "engrave", depth: 0.8, stroke: 1.2 })] };
  assert.deepEqual(cleanSketch(JSON.parse(JSON.stringify(sk)))!.shapes[1].relief, { mode: "engrave", depth: 0.8, stroke: 1.2 });
  const bad = cleanSketch({ grid: 5, shapes: [{ ...text(undefined), relief: { mode: "melt", depth: 1 } }] })!;
  assert.equal(bad.shapes[0].relief, undefined);
  assert.equal(autoStroke(8), 1.2); assert.equal(autoStroke(2), 0.6);
});
