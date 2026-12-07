import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Feature, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { makeEnclosure, type EnclosureComponent } from "../../src/lib/workshop/enclosure";
import { COMPONENT_DATA, ENCLOSABLE, unverified } from "../../src/lib/workshop/component-data";
import { STOCK } from "../../src/lib/workshop/catalog";
import { encloseBodies } from "../../src/lib/workshop/enclose-project";
import { newProject } from "../../src/lib/workshop/project";

// The enclosure acceptance checks, for every component that has a data file and mounting holes, at every
// quarter turn: each port opening is centred on its port (within 0.5 mm) and the mating plug's body
// reaches full insertion; every mounting hole has a standoff. Plus: library entries match the data files.
let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });
const vol = (p: PartDef) => evaluatePart(k, { ...p, id: "x" }).volume;
const removed = (p: PartDef, at: [number, number, number], size: [number, number, number]) => {
  const cut: Feature = { id: "probe", type: "box", size, at, op: "cut" };
  return vol(p) - vol({ ...p, features: [...p.features, cut] });
};
const turnPoint = (c: EnclosureComponent, rotZ: number, x: number, y: number) =>
  rotZ === 0 ? [x, y] : rotZ === 90 ? [c.width - y, x] : rotZ === 180 ? [c.length - x, c.width - y] : [y, c.length - x];
const SIDES = ["+x", "+y", "-x", "-y"];

for (const c of Object.values(ENCLOSABLE)) {
  for (const rotZ of [0, 90, 180, 270] as const) {
    test(`${c.name} turned ${rotZ}°: openings on the ports, plugs reach full insertion, a mount for the board`, () => {
      const e = makeEnclosure([{ c, x: 0, y: 0, rotZ }], { vents: true, headerSlot: true });
      assert.equal(evaluatePart(k, { ...e.base, id: "b" }).watertight, true);
      assert.equal(evaluatePart(k, { ...e.lid, id: "l" }).watertight, true);
      const boardBottom = e.boardBottoms[0], boardTop = boardBottom + c.boardThickness;
      for (const port of c.ports) {
        const rep = e.ports.find((r) => r.port === port.name)!;
        const side = SIDES[(SIDES.indexOf(port.side) + rotZ / 90) % 4];
        assert.equal(rep.wall, side, `${port.name} faces the ${side} wall`);
        const face = (along: number) => port.side === "-x" ? [-port.overhang, along] : port.side === "+x" ? [c.length + port.overhang, along] : port.side === "-y" ? [along, -port.overhang] : [along, c.width + port.overhang];
        const [ax, ay] = turnPoint(c, rotZ, face(port.from)[0], face(port.from)[1]), [bx, by] = turnPoint(c, rotZ, face(port.to)[0], face(port.to)[1]);
        const alongX = side === "-y" || side === "+y";
        const mid = alongX ? (ax + bx) / 2 - e.baseAt[0] : (ay + by) / 2 - e.baseAt[1];
        const n = alongX ? ay - e.baseAt[1] : ax - e.baseAt[0];
        const centre = alongX ? rep.centre![0] : rep.centre![1];
        assert.ok(Math.abs(centre - mid) <= 0.5, `${port.name}: opening centre ${centre} vs port ${mid.toFixed(2)}`);
        const plug = port.matingPlug!;
        const out = side === "-x" || side === "-y" ? -1 : 1, n0 = out < 0 ? n - plug.depth : n;
        const zMid = port.face === "bottom" ? boardBottom - port.height / 2 : boardTop + port.height / 2;
        const box: [[number, number, number], [number, number, number]] = alongX
          ? [[mid - plug.width / 2, n0, zMid - plug.height / 2], [plug.width, plug.depth, plug.height]]
          : [[n0, mid - plug.width / 2, zMid - plug.height / 2], [plug.depth, plug.width, plug.height]];
        assert.ok(removed(e.base, box[0], box[1]) < 0.01, `${port.name}: the ${plug.width} × ${plug.height} mm plug reaches full insertion`);
      }
      assert.equal(e.standoffs.length, c.holes.length);
      for (const h of c.holes) {
        const [x, y] = turnPoint(c, rotZ, h.x, h.y);
        assert.ok(e.standoffs.some((s) => Math.hypot(s.at[0] - (x - e.baseAt[0]), s.at[1] - (y - e.baseAt[1])) < 0.01), `standoff under ${h.name}`);
      }
    });
  }
}

test("every component data file matches its library entry (outline and holes)", () => {
  for (const d of Object.values(COMPONENT_DATA)) {
    const s = STOCK.find((x) => x.id === d.id);
    assert.ok(s, `${d.id} is in the library`);
    assert.deepEqual([s!.size[0], s!.size[1]], [d.outline.length, d.outline.width], d.id);
    assert.deepEqual(s!.holes.map((h) => [h.at[0], h.at[1], h.d]), d.holes.map((h) => [h.x, h.y, h.d]), d.id);
    assert.ok(d.sources.length && d.sources.every((x) => x.url.startsWith("https://")), `${d.id} cites its source`);
  }
});

test("unverified values are listed for the warning badge", () => {
  assert.ok(unverified(COMPONENT_DATA["raspberry-pi-4"]).includes("USB-C power size/position"));
  assert.ok(!unverified(COMPONENT_DATA["raspberry-pi-4"]).includes("USB-C power height"), "Z heights are on the drawing");
  assert.ok(unverified(COMPONENT_DATA["esp32-devkitc-v4"]).includes("RF antenna position"));
});

test("a board with no mounting holes is enclosed and raised onto its cradle", () => {
  const b = { id: "e", kind: "stock" as const, stockId: "esp32-devkitc-v4", name: "ESP32-DevKitC", t: { pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] } };
  const r = encloseBodies({ ...newProject("x"), bodies: [b] }, ["e"]);
  assert.ok(!("error" in r));
  if ("error" in r) return;
  const base = r.project.bodies.find((x) => x.id === r.baseId)!;
  assert.equal(base.t.pos[2], -r.enclosure.boardBottoms[0], "the board sits on the cradle (base below it by the cradle height)");
});

test("pins: numbered uniquely, each with a known type; sensors and motors are not offered for enclosures", () => {
  const TYPES = new Set(["power", "ground", "digital", "analog", "pwm", "i2c-sda", "i2c-scl", "spi", "uart", "coil", "switch", "none"]);
  for (const d of Object.values(COMPONENT_DATA)) {
    if (!d.pins) continue;
    assert.equal(new Set(d.pins.map((p) => p.n)).size, d.pins.length, `${d.id} pin numbers`);
    for (const p of d.pins) assert.ok(TYPES.has(p.type), `${d.id} pin ${p.n} type ${p.type}`);
  }
  assert.deepEqual(COMPONENT_DATA["dht22"].pins!.map((p) => p.name), ["VDD", "DATA", "NC", "GND"]);
  for (const id of ["dht22", "tactile-switch-6x6", "stepper-28byj48"]) assert.ok(!ENCLOSABLE[id], id);
  assert.ok(STOCK.find((s) => s.id === "dht22")!.accuracy === "nominal", "the DHT22's hole position is not dimensioned, so it is flagged");
  assert.ok(STOCK.find((s) => s.id === "stepper-28byj48")!.accuracy === "datasheet");
});
