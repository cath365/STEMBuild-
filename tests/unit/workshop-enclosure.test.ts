import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Feature, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { fromComponentData, makeEnclosure, type PlacedComponent } from "../../src/lib/workshop/enclosure";
import uno from "../../data/components/arduino-uno.json";

// Acceptance (docs/PRODUCT-VISION.md): Arduino Uno enclosure — the USB-B and power-jack openings line up
// with the ports within 0.5 mm, and there is a standoff under all four mounting holes. Checked on the
// real solid by cutting small probe boxes out of it: no material removed = empty there.
let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });
const UNO = fromComponentData(uno);
const vol = (p: PartDef) => evaluatePart(k, { ...p, id: "x" }).volume;
const probe = (p: PartDef, at: [number, number, number], size: [number, number, number]) => {
  const cut: Feature = { id: "probe", type: "box", size, at, op: "cut" };
  return vol(p) - vol({ ...p, features: [...p.features, cut] });       // material removed by the probe
};

for (const rotZ of [0, 90, 180, 270] as const) {
  test(`Uno turned ${rotZ}°: base and lid are watertight; ports open exactly where the connectors are`, () => {
    const placed: PlacedComponent = { c: UNO, x: 100, y: 40, rotZ };
    const e = makeEnclosure([placed]);
    for (const part of [e.base, e.lid]) assert.equal(evaluatePart(k, { ...part, id: "p" }).watertight, true, part.name);
    assert.equal(e.ports.length, 2);
    const wall = 2, gap = 0.5, boardTop = 2 + 5 + 1.6;
    for (const port of UNO.ports) {
      const rep = e.ports.find((r) => r.port === port.name)!;
      assert.ok(rep.wall, `${port.name} faces a wall`);
      // Where the connector's face is, in base coordinates (from the board file), for this turn.
      const at = (x: number, y: number) => {
        const L = UNO.length, W = UNO.width;
        const [wx, wy] = rotZ === 0 ? [x, y] : rotZ === 90 ? [W - y, x] : rotZ === 180 ? [L - x, W - y] : [y, L - x];
        return [100 + wx - e.baseAt[0], 40 + wy - e.baseAt[1]];
      };
      const a = at(-port.overhang, port.from), b = at(-port.overhang, port.to);
      const lo = [Math.min(a[0], b[0]), Math.min(a[1], b[1])], hi = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const alongX = rep.wall === "-y" || rep.wall === "+y";
      const span = alongX ? [lo[0], hi[0]] : [lo[1], hi[1]];
      // The opening's centre is the connector's centre (within 0.5 mm).
      const centre = alongX ? rep.centre![0] : rep.centre![1];
      assert.ok(Math.abs(centre - (span[0] + span[1]) / 2) <= 0.5, `${port.name} centre ${centre} vs ${(span[0] + span[1]) / 2}`);
      // A probe the size of the connector's face, through the wall, removes nothing: the opening clears it.
      const wallAt = (side: string, t: number) => side === "-x" || side === "-y" ? -0.5 : t - wall - 0.5;
      const outer = evaluatePart(k, { ...e.base, id: "b" }).bbox.max;
      const thick = wall + 1;
      const face = (s0: number, s1: number, z0: number, z1: number): [[number, number, number], [number, number, number]] => alongX
        ? [[s0, wallAt(rep.wall!, outer[1]), z0], [s1 - s0, thick, z1 - z0]]
        : [[wallAt(rep.wall!, outer[0]), s0, z0], [thick, s1 - s0, z1 - z0]];
      const [pAt, pSize] = face(span[0], span[1], boardTop, boardTop + port.height);
      assert.ok(probe(e.base, pAt, pSize) < 0.01, `${port.name}: the opening clears the connector`);
      // Full insertion: the mating plug's body, from the socket's face outward for its whole depth, touches
      // nothing — so the plug goes all the way in, even where the socket sits back from the wall.
      const plug = port.matingPlug!;
      const mid = (span[0] + span[1]) / 2, zMid = boardTop + port.height / 2;
      const n = alongX ? a[1] : a[0], outward = rep.wall === "-x" || rep.wall === "-y" ? -1 : 1;
      const n0 = outward < 0 ? n - plug.depth : n, along: [number, number] = [mid - plug.width / 2, mid + plug.width / 2];
      const body: [[number, number, number], [number, number, number]] = alongX
        ? [[along[0], n0, zMid - plug.height / 2], [plug.width, plug.depth, plug.height]]
        : [[n0, along[0], zMid - plug.height / 2], [plug.depth, plug.width, plug.height]];
      assert.ok(probe(e.base, body[0], body[1]) < 0.01, `${port.name}: a ${plug.width} × ${plug.height} mm plug reaches full insertion`);
      // …and the opening is no more than the 0.5 mm clearance bigger than the plug (or socket): 0.6 mm past each side is wall.
      const half = Math.max(span[1] - span[0], plug.width) / 2;
      for (const [s0, s1] of [[mid - half - 0.9, mid - half - 0.6], [mid + half + 0.6, mid + half + 0.9]]) {
        const [qAt, qSize] = face(s0, s1, boardTop + 1, boardTop + 2);
        assert.ok(probe(e.base, qAt, qSize) > 0.1, `${port.name}: wall 0.6 mm beside the opening (${s0.toFixed(2)})`);
      }
      void gap;
    }
    // A standoff under every mounting hole: material in a ring round the pilot hole.
    assert.equal(e.standoffs.length, 4);
    for (const s of e.standoffs) assert.ok(probe(e.base, [s.at[0] + 1.8, s.at[1] - 0.2, 4], [0.4, 0.4, 2]) > 0.05, `standoff at ${s.hole}`);
  });
}

test("the lid's lip fits inside the base with the snug 0.25 mm gap", () => {
  const e = makeEnclosure([{ c: UNO, x: 0, y: 0, rotZ: 0 }]);
  const lip = e.lid.features.find((f) => f.id === "lip") as Extract<Feature, { type: "box" }>;
  const inner = [e.cavity.max[0] - e.cavity.min[0], e.cavity.max[1] - e.cavity.min[1]];
  assert.ok(Math.abs((inner[0] - (lip.size[0] as number)) / 2 - 0.25) < 0.01);
  assert.ok(Math.abs((inner[1] - (lip.size[1] as number)) / 2 - 0.25) < 0.01);
});

test("warnings: thin walls, unverified port heights; heat-set inserts get 4.0 mm pilots", () => {
  const e = makeEnclosure([{ c: UNO, x: 0, y: 0, rotZ: 0 }], { wall: 1, mount: "insert" });
  assert.ok(e.warnings.some((w) => w.includes("thinner than 1.2 mm")));
  assert.ok(e.warnings.some((w) => w.includes("USB-B: its height is a typical value")));
  assert.ok(e.base.features.some((f) => f.type === "hole" && f.d === 4));
});

import { encloseBodies } from "../../src/lib/workshop/enclose-project";
import { newProject } from "../../src/lib/workshop/project";

test("enclosing a placed Uno (turned 90°) builds round it: the board's holes sit on the standoffs", () => {
  const board = { id: "u", kind: "stock" as const, stockId: "arduino-uno", name: "Arduino Uno R3", t: { pos: [120, 30, 0] as [number, number, number], rot: [0, 0, 90] as [number, number, number] } };
  const r = encloseBodies({ ...newProject("box"), bodies: [board] }, ["u"]);
  assert.ok(!("error" in r));
  if ("error" in r) return;
  const base = r.project.bodies.find((b) => b.id === r.baseId)!;
  assert.equal(base.t.pos[2], -7, "floor 2 + standoffs 5 below the board");
  // Each mounting hole, turned with the board, lands on a standoff centre (base coordinates + base position).
  for (const h of UNO.holes) {
    const world = [120 - h.y, 30 + h.x];        // 90° about the body's corner: (x, y) → (−y, x)
    assert.ok(r.enclosure.standoffs.some((s) => Math.hypot(s.at[0] + base.t.pos[0] - world[0], s.at[1] + base.t.pos[1] - world[1]) < 0.01), h.name);
  }
  assert.ok(r.project.joints.some((j) => j.parent === r.baseId && j.child === "u"), "the board is fastened to the base");
});

test("enclosing refuses boards without port data, or tilted ones", () => {
  const sensor = { id: "s", kind: "stock" as const, stockId: "hc-sr04", name: "HC-SR04", t: { pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] } };
  assert.ok("error" in encloseBodies({ ...newProject("x"), bodies: [sensor] }, ["s"]));
  const tilted = { id: "u", kind: "stock" as const, stockId: "arduino-uno", name: "Uno", t: { pos: [0, 0, 0] as [number, number, number], rot: [10, 0, 0] as [number, number, number] } };
  assert.ok("error" in encloseBodies({ ...newProject("x"), bodies: [tilted] }, ["u"]));
});

test("the lid leaves room for jumper wires on the headers (8.5 mm headers + 20 mm)", () => {
  const e = makeEnclosure([{ c: UNO, x: 0, y: 0, rotZ: 0 }]);
  const headerTop = 2 + 5 + 1.6 + 8.5;
  assert.ok(e.cavity.max[2] - headerTop >= 20, `room above the headers: ${e.cavity.max[2] - headerTop} mm`);
  const low = makeEnclosure([{ c: UNO, x: 0, y: 0, rotZ: 0 }], { jumpers: false });
  assert.ok(low.cavity.max[2] < e.cavity.max[2], "without jumpers the box is lower");
  assert.ok(e.warnings.some((w) => w.includes("Room for jumper wires")));
});

test("cable exit slot: open where asked, wall beside it", () => {
  const e = makeEnclosure([{ c: UNO, x: 0, y: 0, rotZ: 0 }], { cableSlot: { side: "+x", at: 30, width: 12, height: 6 } });
  const outer = evaluatePart(k, { ...e.base, id: "b" }).bbox.max;
  assert.ok(probe(e.base, [outer[0] - 2.5, 25, 2.5], [3, 10, 5]) < 0.01, "slot is open");
  assert.ok(probe(e.base, [outer[0] - 2.5, 40, 2.5], [3, 2, 5]) > 0.1, "wall beside the slot");
  const bad = makeEnclosure([{ c: UNO, x: 0, y: 0, rotZ: 0 }], { cableSlot: { side: "+x", at: 1, width: 12, height: 6 } });
  assert.ok(bad.warnings.some((w) => w.includes("runs into a corner")));
});

test("the insertion check bites: sized only for the socket, the USB-B plug body would hit the wall", () => {
  const socketOnly = { ...UNO, ports: UNO.ports.map((p) => ({ ...p, matingPlug: undefined })) };
  const e = makeEnclosure([{ c: socketOnly, x: 0, y: 0, rotZ: 0 }]);
  const usb = UNO.ports.find((p) => p.id === "usb-b")!, plug = usb.matingPlug!;
  const mid = (usb.from + usb.to) / 2 - e.baseAt[1], zMid = 2 + 5 + 1.6 + usb.height / 2;
  const n = -usb.overhang - e.baseAt[0];
  assert.ok(probe(e.base, [n - plug.depth, mid - plug.width / 2, zMid - plug.height / 2], [plug.depth, plug.width, plug.height]) > 1);
});
