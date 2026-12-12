import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { DEFAULT_RESIN, RESIN_BY_ID, layerMask, layerSeconds, planResin, type ResinKernel, type ResinPlan } from "../../src/lib/print/resin";
import type { Pt } from "../../src/lib/workshop/slicer";

type Solid = Parameters<typeof planResin>[1];
type K = ResinKernel & { Manifold: ResinKernel["Manifold"] & { cube(size: number[], center?: boolean): Solid } };
let k: K;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as K; });

const form4 = RESIN_BY_ID["formlabs-form-4"];
const form3 = RESIN_BY_ID["formlabs-form-3plus"];
const flat = { ...DEFAULT_RESIN, tilt: 0, supports: false };
const box = (x: number, y: number, z: number) => k.Manifold.cube([x, y, z]);
const plan = (part: Solid, p = form4, s = flat): ResinPlan => { const r = planResin(k, part, p, s); part.delete(); return r; };

const inside = (polys: Pt[][], x: number, y: number) => {
  let c = false;
  for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const area = (p: Pt[]) => p.reduce((a, [x1, y1], i) => { const [x2, y2] = p[(i + 1) % p.length]; return a + (x1 * y2 - x2 * y1) / 2; }, 0);
/** Every outer outline in every layer above the first rests on the layer below (no islands in the build). */
function islands(r: ResinPlan) {
  const bad: number[] = [];
  for (let i = 1; i < r.layers.length; i++) {
    const below = r.layers[i - 1].polys;
    for (const o of r.layers[i].polys.filter((p) => area(p) > 0)) {
      const rests = o.some(([x, y]) => inside(below, x, y)) || below.some((p) => p.some(([x, y]) => inside([o], x, y)));
      if (!rests) bad.push(i);
    }
  }
  return bad;
}

test("a flat 20 × 10 × 5 mm box on a Form 4: 100 layers of 50 µm, each 200 mm², 1 ml", () => {
  const r = plan(box(20, 10, 5));
  assert.equal(r.layers.length, 100);
  assert.ok(Math.abs(r.height - 5) < 1e-9);
  for (const l of r.layers) assert.ok(Math.abs(l.area - 200) < 1e-6, `layer ${l.index}: ${l.area}`);
  assert.ok(Math.abs(r.partMl - 1) < 1e-9);
  assert.equal(r.supportMl, 0);
  assert.equal(r.issues.filter((i) => i.severity === "error").length, 0);
  // Centred on the 200 × 125 plate.
  const xs = r.layers[0].polys.flat().map((p) => p[0]), ys = r.layers[0].polys.flat().map((p) => p[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [90, 110, 57.5, 67.5]);
});

test("MSLA time by hand: 3 bottom layers × 10 s + 97 × 1 s + 100 × (0.6 lift + 0.6 retract + 1.8 rest) = 427 s", () => {
  const r = plan(box(20, 10, 5));
  assert.ok(Math.abs(r.seconds - 427) < 1e-6, String(r.seconds));
  assert.equal(r.layers[0].exposure, 10);
  assert.equal(r.layers[3].exposure, 1);
  // A whole-layer mask: a part four times the area takes exactly as long.
  const big = plan(box(40, 20, 5));
  assert.ok(Math.abs(big.seconds - r.seconds) < 1e-6);
  assert.equal(layerSeconds(form4, 50), 4);
});

test("the pixel mask of a 20 × 10 mm layer on a 50 µm screen lights 400 × 200 = 80 000 pixels", () => {
  const r = plan(box(20, 10, 5));
  const m = layerMask(r.layers[10].polys, form4);
  assert.equal(m.lit, 80000);
  assert.equal(m.rows.size, 200);
  assert.deepEqual(m.rows.get(1150), [[1800, 2199]]);
  // A 14 × 19 µm screen: about area / pixel area.
  const sat = RESIN_BY_ID["elegoo-saturn-4-ultra-16k"];
  const m2 = layerMask(r.layers[10].polys, sat);
  assert.ok(Math.abs(m2.lit - 200 / (0.014 * 0.019)) / m2.lit < 0.01, String(m2.lit));
});

test("laser SLA: time grows with area (outline + hatch at the 85 µm spot)", () => {
  const small = plan(box(10, 10, 2), form3), large = plan(box(40, 40, 2), form3);
  const l = small.layers[5];
  // 10 mm square: outline 40 mm + about 10 / 0.085 hatch lines of 10 mm.
  assert.ok(l.vectorMm! > 40 + 1100 && l.vectorMm! < 40 + 1250, String(l.vectorMm));
  assert.ok(large.layers[5].vectorMm! > 15 * l.vectorMm!);
  assert.ok(large.seconds > small.seconds);
  // Hatch turns 90° each layer.
  const v0 = small.layers[4].vectors!.at(-1)!, v1 = small.layers[5].vectors!.at(-1)!;
  assert.notEqual(Math.abs(v0[0][0] - v0[1][0]) < 1e-6, Math.abs(v1[0][0] - v1[1][0]) < 1e-6);
});

test("tilted 30° on supports: a raft in the first layers, supports under the part, no islands anywhere", () => {
  const r = plan(box(20, 10, 5), form4, DEFAULT_RESIN);
  // The underside (20 × 10 mm, seen from below as 20 × 8.66 mm) on a 3 mm grid: about 7 × 3 contacts,
  // plus the lowest edge. Not one per layer.
  assert.ok(r.supports.length >= 15 && r.supports.length <= 35, String(r.supports.length));
  assert.ok(r.supportMl > 0);
  assert.equal(r.issues.filter((i) => i.severity === "error").length, 0, JSON.stringify(r.issues));
  // The raft is wider than the supports' feet.
  assert.ok(r.layers[0].area > 20, String(r.layers[0].area));
  assert.deepEqual(islands(r), []);
  // Height: raft 1 + lift 5 + the tilted box (10·sin30 + 5·cos30).
  assert.ok(Math.abs(r.height - (6 + 10 * 0.5 + 5 * Math.cos(Math.PI / 6))) < 0.05, String(r.height));
});

test("an overhanging arm gets supports from the raft; its hanging face is held", () => {
  const pillar = box(10, 10, 12), arm = box(20, 10, 2).translate([0, 0, 10]);
  const part = k.Manifold.union([pillar, arm]); pillar.delete(); arm.delete();
  const r = plan(part, form4, { ...DEFAULT_RESIN, tilt: 0 });
  // Arm underside sits at raft 1 + lift 5 + 10 = 16 mm, beyond the pillar (plate x from 90 + 10 = 100).
  const underArm = r.supports.filter((p) => Math.abs(p.z - 16) < 0.06 && p.x > 100.5);
  assert.ok(underArm.length >= 2, JSON.stringify(r.supports.map((p) => [p.x, p.z])));
  assert.ok(underArm.every((p) => !p.onPart && p.base === 1));
  assert.deepEqual(islands(r), []);
});

test("errors and warnings: too big for the printer, tilt without supports, a layer height the printer does not use", () => {
  const big = plan(box(300, 10, 5));
  assert.equal(big.layers.length, 0);
  assert.match(big.issues[0].message, /builds up to 200 × 125 × 210 mm/);
  const tiltNoSup = plan(box(20, 10, 5), form4, { ...flat, tilt: 30 });
  assert.ok(tiltNoSup.issues.some((i) => /without supports/.test(i.message)));
  assert.ok(tiltNoSup.issues.some((i) => i.severity === "error" && /falls? off|fall off/.test(i.message)));
  // A piece floating 2 mm above the rest, supports off: lost on the film, so an error.
  const a = box(10, 10, 3), b = box(10, 10, 3).translate([15, 0, 5]);
  const floating = k.Manifold.union([a, b]); a.delete(); b.delete();
  const loose = plan(floating);
  assert.ok(loose.issues.some((i) => i.severity === "error" && /layer 101 \(5\.05 mm\).*nothing under it/.test(i.message)), JSON.stringify(loose.issues));
  assert.ok(islands(loose).length > 0, "the test's own island check sees it too");
  const odd = plan(box(5, 5, 1), form4, { ...flat, layerHeight: 0.07 });
  assert.ok(odd.issues.some((i) => /70 µm is not one of them/.test(i.message)));
});

test("the virtual resin printer: cure, lift, lower, rest per layer; a full run takes exactly the plan's time", async () => {
  const { ResinMachine } = await import("../../src/lib/print/resin-machine");
  const r = plan(box(20, 10, 1));   // 20 layers on a Form 4
  const m = new ResinMachine(r);
  assert.equal(m.start(), true);
  assert.equal(m.snapshot().phase, "expose");
  assert.ok(Math.abs(m.plateZ() - 0.05) < 1e-9, "curing layer 1: the plate sits one layer above the film");
  m.tick(10);      // bottom exposure is 10 s
  assert.equal(m.phase, "lift");
  m.tick(0.3);     // half of the 0.6 s lift (3 mm at 300 mm/min)
  assert.ok(Math.abs(m.plateZ() - (0.05 + 1.5)) < 1e-9, String(m.plateZ()));
  m.tick(0.3 + 0.3);  // lift done, half of the lowering: from 3.05 towards 0.10
  assert.equal(m.phase, "retract");
  assert.ok(Math.abs(m.plateZ() - (3.05 + (0.1 - 3.05) / 2)) < 1e-9);
  m.tick(0.3 + 1.8);  // lowered, rested: layer 2 starts at 0.10 mm
  assert.equal(m.layer, 1); assert.equal(m.phase, "expose");
  assert.ok(Math.abs(m.plateZ() - 0.1) < 1e-9);
  m.pause(); m.tick(100); assert.equal(m.layer, 1, "paused: nothing moves");
  m.resume();
  m.tick(1e6);
  assert.equal(m.state, "done");
  assert.equal(m.layer, 19);
  assert.ok(Math.abs(m.elapsed - r.seconds) < 1e-6, `${m.elapsed} vs ${r.seconds}`);
  // A plan with an error cannot start.
  const bad = plan(box(300, 10, 5));
  assert.equal(new ResinMachine(bad).start(), false);
});
