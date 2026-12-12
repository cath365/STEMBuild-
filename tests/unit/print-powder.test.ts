import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import type { ResinKernel } from "../../src/lib/print/resin";
import { bedLayer, DEFAULT_POWDER, energyDensity, planPowder, POWDER_BY_ID, powderLayerSeconds, powderSteps, type PowderPlan, type PowderSettings } from "../../src/lib/print/powder";
import { PowderMachine } from "../../src/lib/print/powder-machine";

type Solid = Parameters<typeof planPowder>[1];
type K = ResinKernel & { Manifold: ResinKernel["Manifold"] & { cube(size: number[], center?: boolean): Solid } };
let k: K;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as K; });
const fuse = POWDER_BY_ID["formlabs-fuse-1-30w"], eos = POWDER_BY_ID["eos-m-290"], hp = POWDER_BY_ID["hp-metal-jet-s100"];
const box = (x: number, y: number, z: number) => k.Manifold.cube([x, y, z]);
const union = (...ms: Solid[]) => { const u = k.Manifold.union(ms); for (const m of ms) m.delete(); return u; };
const plan = (part: Solid, p = fuse, s: Partial<PowderSettings> = {}): PowderPlan => { const r = planPowder(k, part, p, { ...DEFAULT_POWDER, layerHeight: p.layerHeights[0], ...s }); part.delete(); return r; };
const near = (a: number, b: number, tol: number, what = "") => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} should be ${b} ± ${tol}`);
const errors = (r: PowderPlan) => r.issues.filter((i) => i.severity === "error");

test("SLS: a 20 × 10 × 11 mm block is 100 layers of 110 µm on 46 layers of powder, laser path by hand, no supports", () => {
  const r = plan(box(20, 10, 11));
  assert.equal(r.sections.length, 100);
  assert.equal(r.places[0].first, 46);            // 5 mm of powder under it ÷ 0.11
  assert.equal(r.layers.length, 146);
  near(r.partCm3, 2.2, 1e-6); near(r.partG, 2.2 * 1.01, 1e-6);
  assert.equal(r.supports.length, 0);
  near(r.layers[60].vectorMm, 1060, 25, "path");  // outline 60 mm + 200 mm² ÷ 0.2 mm lines = 1000 mm of fill
  assert.equal(r.layers[10].vectorMm, 0, "only powder");
  const xs = bedLayer(r, 60).flat().map((p) => p[0]);
  near(Math.min(...xs), 72.5, 1e-6); near(Math.max(...xs), 92.5, 1e-6);   // centred on the 165 mm bed
  assert.deepEqual(r.issues, []);
});

test("SLS speed matches Formlabs' 0.5 litres per hour at 20 % packing, within 5 %", () => {
  const s = powderLayerSeconds(fuse, 0.11, (165 * 165 * 0.2) / fuse.laser!.hatch);
  near((165 * 165 * 0.11) / 1e6 / (s / 3600), 0.5, 0.025, "litres per hour");
});

test("SLS stacks parts through the height; capacity by hand; parts never touch", () => {
  // Room 155 mm: (155 + 5) / 25 = 6 each way. A level is 20 mm + 5 gap = 228 layers of 0.11.
  const r = plan(box(20, 20, 20), fuse, { copies: 40 });
  assert.equal(r.capacity, 6 * 6 * (1 + Math.floor((300 - 46 * 0.11 - 20) / (228 * 0.11))));
  assert.equal(r.places.length, 40);
  assert.equal(new Set(r.places.map((p) => p.first)).size, 2, "36 on the first level, 4 above");
  for (let a = 0; a < 40; a++) for (let b = a + 1; b < 40; b++) {
    const p = r.places[a], q = r.places[b];
    assert.ok(Math.max(Math.abs(p.x - q.x) - 20, Math.abs(p.y - q.y) - 20, Math.abs(p.first - q.first) * 0.11 - 20) > 4.99, `${a} and ${b}`);
  }
  near(r.layers[60].area, 36 * 400, 1e-3);
  // One copy more than fits is an error, and nothing is planned.
  const over = plan(box(20, 20, 20), fuse, { copies: r.capacity + 1 });
  assert.equal(errors(over).length, 1); assert.equal(over.layers.length, 0);
  const full = plan(box(20, 20, 20), fuse, { copies: r.capacity });
  assert.equal(errors(full).length, 0); assert.ok(full.height <= 300);
});

test("copies on one level always fit the bed, whatever the shape", () => {
  for (const [x, y] of [[70, 20], [20, 70], [10, 150], [150, 10], [40, 33]]) for (const copies of [1, 2, 5, 11]) {
    const r = plan(box(x, y, 5), fuse, { copies });
    for (const p of r.places) assert.ok(p.x >= 5 - 1e-9 && p.x + x <= 160 + 1e-9 && p.y >= 5 - 1e-9 && p.y + y <= 160 + 1e-9, `${x}×${y} ×${copies}: ${JSON.stringify(p)}`);
  }
});

test("metal: welded to the plate on supports, turned hatch, no stacking, 100 J/mm³", () => {
  const r = plan(box(20, 10, 4), eos, { layerHeight: 0.04 });
  assert.equal(r.places[0].first, 0);
  assert.equal(r.layers.length, 175);             // 3 mm of supports + 4 mm, ÷ 0.04
  assert.ok(r.supports.length >= 30 && r.supports.length <= 66, String(r.supports.length));   // 2 mm grid under 20 × 10
  assert.ok(r.supports.every((p) => !p.onPart && p.base === 0));
  assert.ok(r.supportCm3 > 0 && r.supportCm3 < 0.3 * r.partCm3, String(r.supportCm3));
  near(r.partG, 0.8 * 7.9, 1e-6);
  near(energyDensity(eos, 0.02), 100, 0.1);       // 195 W ÷ (1083 × 0.09 × 0.02)
  for (const i of [100, 101, 102]) near(r.layers[i].vectorMm, 2222 + 60, 60, `layer ${i}`);   // 200 mm² ÷ 0.09 + outline, at any angle
  assert.equal(errors(r).length, 0);
  const many = plan(box(50, 50, 4), eos, { layerHeight: 0.04, copies: 17 });   // (240 + 5) ÷ 55 = 4 each way
  assert.match(errors(many)[0].message, /Only 16 .*cannot be stacked/);
});

test("metal without supports: a flat block on the plate is fine, an overhanging arm is an error", () => {
  const block = plan(box(20, 10, 4), eos, { layerHeight: 0.04, supports: false });
  assert.equal(errors(block).length, 0); assert.equal(block.layers.length, 100); assert.equal(block.supportCm3, 0);
  const arm = union(box(10, 10, 8), box(20, 10, 2).translate([0, 0, 6]));
  assert.match(errors(plan(arm, eos, { layerHeight: 0.04, supports: false }))[0].message, /curls up/);
});

test("binder jetting: printed larger so it shrinks to size; every layer takes the same time; weighed after sintering", () => {
  const r = plan(box(20, 10, 10), hp, { layerHeight: 0.05 });
  [20 / (1 - 0.187), 10 / (1 - 0.174), 10 / (1 - 0.198)].forEach((v, i) => near(r.printed[i], v, 1e-6));
  [20, 10, 10].forEach((v, i) => near(r.finished[i], v, 1e-6));
  near(r.partG, 2 * 7.9, 1e-6, "2 cm³ of steel");
  for (const l of r.layers) near(l.seconds, 12.018, 0.005);   // 430 × 309 × 0.05 mm = 6.64 cm³ at 1990 cm³ per hour
  assert.equal(r.supports.length, 0); assert.deepEqual(r.issues, []);
  assert.ok(powderSteps(r).some((x) => /24\.6 × 12\.1 × 12\.5 mm to 20\.0 × 10\.0 × 10\.0 mm/.test(x.detail)));
});

test("trapped powder and thin walls are found; sound parts raise neither", () => {
  const o = box(20, 20, 20), i = box(10, 10, 10).translate([5, 5, 5]), closed = o.subtract(i); o.delete(); i.delete();
  const r = plan(closed);
  near(r.trappedG, 0.45 * 1.01, 1e-6);            // 1 cm³ of loose powder
  assert.equal(r.issues.length, 1); assert.match(r.issues[0].message, /0\.5 g of loose powder/);
  assert.match(plan(union(box(20, 20, 3), box(0.4, 20, 10).translate([10, 0, 2]))).issues[0].message, /thinner than 0\.6 mm/);
  assert.deepEqual(plan(union(box(20, 20, 3), box(0.8, 20, 10).translate([10, 0, 2]))).issues, []);
  assert.deepEqual(plan(k.Manifold.cylinder(10, 6, 2, 48)).issues, [], "a cone");
  assert.deepEqual(plan(box(10, 10, 10), fuse, { tilt: 30 }).issues, [], "tilted edges are not thin walls");
});

test("the virtual powder printer: drop, spread, join; a full run takes exactly the plan's time", () => {
  for (const [p, h] of [[fuse, 0.11], [eos, 0.04], [hp, 0.05]] as const) {
    const r = plan(box(10, 10, 2), p, { layerHeight: h }), m = new PowderMachine(r);
    assert.equal(m.start(), true); assert.equal(m.phase, "drop");
    m.tick(m.duration(0, "drop")); assert.equal(m.phase, "spread"); near(m.bedDepth(), h, 1e-9);
    m.pause(); const at = m.elapsed; m.tick(50); assert.equal(m.elapsed, at, "paused"); m.resume();
    m.tick(1e7);
    assert.equal(m.state, "done"); near(m.elapsed, r.seconds, 1e-4, p.id); near(m.bedDepth(), r.height, 1e-6);
  }
  assert.equal(new PowderMachine(plan(box(400, 10, 10))).start(), false);
});
