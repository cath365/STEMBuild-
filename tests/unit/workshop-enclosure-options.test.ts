import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Feature, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { FANS, makeEnclosure, SCREWS } from "../../src/lib/workshop/enclosure";
import { COMPONENT_DATA, ENCLOSABLE } from "../../src/lib/workshop/component-data";

// Pi 4: AV jack and microSD openings (plug full insertion, card removal), M2.5 screws by default, vents,
// fan mount and GPIO cable slot in the lid. ESP32-DevKitC (no holes): cradle with edge clips, or
// female-header sockets. All checked on the real solids with probe boxes.
let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });
const vol = (p: PartDef) => evaluatePart(k, { ...p, id: "x" }).volume;
const removed = (p: PartDef, at: [number, number, number], size: [number, number, number]) => {
  const cut: Feature = { id: "probe", type: "box", size, at, op: "cut" };
  return vol(p) - vol({ ...p, features: [...p.features, cut] });
};
const PI = ENCLOSABLE["raspberry-pi-4"], ESP = ENCLOSABLE["esp32-devkitc-v4"];
const outerOf = (p: PartDef) => (p.features[0] as { size: [number, number, number] }).size;

test("Pi 4: the AV jack and microSD slot have openings; a 3.5 mm plug reaches full insertion", () => {
  const e = makeEnclosure([{ c: PI, x: 0, y: 0, rotZ: 0 }]);
  const av = e.ports.find((p) => p.port === "3.5 mm AV jack")!, sd = e.ports.find((p) => p.port === "microSD slot (underside)")!;
  assert.equal(av.wall, "-y");
  assert.equal(sd.wall, "-x");
  assert.equal(sd.face, "bottom");
  const port = PI.ports.find((p) => p.id === "av")!, plug = port.matingPlug!;
  const mid = (port.from + port.to) / 2 - e.baseAt[0], zMid = e.boardBottoms[0] + PI.boardThickness + port.height / 2;
  const face = -port.overhang - e.baseAt[1];
  assert.ok(removed(e.base, [mid - plug.width / 2, face - plug.depth, zMid - plug.height / 2], [plug.width, plug.depth, plug.height]) < 0.01);
});

test("Pi 4: a microSD card slides out through the opening, with room for a fingertip", () => {
  const e = makeEnclosure([{ c: PI, x: 0, y: 0, rotZ: 0 }]);
  const port = COMPONENT_DATA["raspberry-pi-4"].ports.find((p) => p.id === "microsd")!, card = port.removable!;
  const bb = e.boardBottoms[0], mid = (port.from + port.to) / 2 - e.baseAt[1];
  // The card sits in the slot just under the board; its whole length leaves through the -X wall.
  const cardZ = bb - port.height / 2 - card.thickness / 2, faceX = -port.overhang - e.baseAt[0];
  assert.ok(removed(e.base, [faceX - card.length, mid - card.width / 2, cardZ], [card.length, card.width, card.thickness]) < 0.01, "card path is clear");
  // Fingertip room in front of the card (the opening is the finger envelope, wider and taller than the card).
  assert.ok(removed(e.base, [faceX - 4, mid - 7, bb - 3.25], [4, 14, 4.5]) < 0.01, "room for a fingertip");
  // The opening stays above the floor.
  assert.ok(removed(e.base, [-0.5, mid - 2, 0.5], [3, 4, 1]) > 0.1, "floor under the opening is solid");
});

test("Pi 4: M2.5 screws by default (Ø2.2 self-tap pilots), marked to verify; snap pins still available", () => {
  const e = makeEnclosure([{ c: PI, x: 0, y: 0, rotZ: 0 }]);
  assert.ok(e.standoffs.every((s) => s.screw === "M2.5"));
  assert.equal(e.base.features.filter((f) => f.type === "hole" && f.d === SCREWS["M2.5"].selfTap).length, 4);
  assert.ok(e.warnings.some((w) => w.includes("M2.5 hole sizes") && w.includes("verify them with a test print")));
  const ins = makeEnclosure([{ c: PI, x: 0, y: 0, rotZ: 0 }], { mount: "insert" });
  assert.equal(ins.base.features.filter((f) => f.type === "hole" && f.d === 3.5).length, 4);
  const pins = makeEnclosure([{ c: PI, x: 0, y: 0, rotZ: 0 }], { mount: "pin" });
  assert.ok(pins.standoffs.every((s) => s.screw === "pin"));
  assert.ok(pins.base.features.some((f) => f.id.startsWith("pin-")));
  // The Uno keeps M3.
  assert.ok(makeEnclosure([{ c: ENCLOSABLE["arduino-uno"], x: 0, y: 0, rotZ: 0 }]).standoffs.every((s) => s.screw === "M3"));
});

test("Pi 4 lid: vents, a 30 mm fan on its 24 mm screw square, and a GPIO slot over the header (lid turned over)", () => {
  const e = makeEnclosure([{ c: PI, x: 0, y: 0, rotZ: 0 }], { vents: true, headerSlot: true, fan: 30 });
  assert.equal(evaluatePart(k, { ...e.lid, id: "l" }).watertight, true);
  const vents = e.lidOpenings.filter((o) => o.kind === "vent"), fan = e.lidOpenings.find((o) => o.kind === "fan")!, screws = e.lidOpenings.filter((o) => o.kind === "fan-screw"), slot = e.lidOpenings.find((o) => o.kind === "header")!;
  assert.ok(vents.length >= 3, `${vents.length} vent slots`);
  assert.equal(fan.size[0], FANS[30].opening);
  assert.deepEqual(screws.map((s) => [Math.abs(s.at[0] - fan.at[0]), Math.abs(s.at[1] - fan.at[1])]), Array(4).fill([12, 12]));
  for (const o of [...vents, fan, slot]) assert.ok(removed(e.lid, [o.at[0] - 0.3, o.at[1] - 0.3, -0.5], [0.6, 0.6, 3]) < 0.01, `${o.kind} is open`);
  // No vent overlaps the fan or the header slot.
  for (const v of vents) for (const o of [fan, slot]) assert.ok(Math.abs(v.at[0] - o.at[0]) >= (v.size[0] + o.size[0]) / 2 || Math.abs(v.at[1] - o.at[1]) >= (v.size[1] + o.size[1]) / 2, "vent clear of fan and slot");
  // The GPIO slot, once the lid is turned over, is right above the header.
  const h = COMPONENT_DATA["raspberry-pi-4"].cableHeader!, outerY = outerOf(e.base)[1];
  const hx = (h.x0 + h.x1) / 2 - e.baseAt[0], hy = (h.y0 + h.y1) / 2 - e.baseAt[1];
  assert.ok(Math.abs(slot.at[0] - hx) < 0.01 && Math.abs(outerY - slot.at[1] - hy) < 0.01, "slot over the GPIO header");
  assert.ok(slot.size[0] >= 50.8 && slot.size[1] >= 5.08, "a 40-pin ribbon plug fits");
  const f40 = makeEnclosure([{ c: PI, x: 0, y: 0, rotZ: 0 }], { fan: 40 });
  const s40 = f40.lidOpenings.filter((o) => o.kind === "fan-screw"), c40 = f40.lidOpenings.find((o) => o.kind === "fan")!;
  assert.ok(s40.every((s) => Math.abs(Math.abs(s.at[0] - c40.at[0]) - 16) < 0.01), "40 mm fan on a 32 mm square");
});

test("ESP32-DevKitC cradle: rails under the board clear of the pin rows, clips hook over both long edges", () => {
  const e = makeEnclosure([{ c: ESP, x: 0, y: 0, rotZ: 0 }], { holderless: "cradle" });
  const bb = e.boardBottoms[0], ox = -e.baseAt[0], oy = -e.baseAt[1], rows = ESP.pinRows!;
  assert.ok(bb - 2 >= ESP.pinsBelow!.length + 1 - 0.01, "pins clear the floor by 1 mm");
  // Pin rows (and their plastic spacers) have nothing under them down to the floor.
  for (const x of [rows.edgeToRow, ESP.length - rows.edgeToRow]) assert.ok(removed(e.base, [ox + x - 1.2, oy + 3, 2.2], [2.4, ESP.width - 6, bb - 2.4]) < 0.01, `pin row at x = ${x} is clear`);
  // The rails reach the board's underside.
  assert.ok(removed(e.base, [ox + rows.edgeToRow + 2.6, oy + 10, bb - 0.5], [1.8, 5, 0.4]) > 0.1, "rail top under the board");
  assert.ok(removed(e.base, [ox + 5, oy + 10, bb + 0.1], [ESP.length - 10, 20, ESP.boardThickness]) < 0.01, "the board's own space is empty");
  // Hooks on both long edges overlap the board's top by up to 1 mm.
  const top = bb + ESP.boardThickness + 0.25;
  for (const x of [0.2, ESP.length - 0.8]) assert.ok(removed(e.base, [ox + x, oy + ESP.width * 0.3 - 2, top + 0.2], [0.6, 4, 0.8]) > 0.1, `hook over the edge at x = ${x}`);
  assert.ok(e.ports.find((p) => p.port === "Micro-USB")!.wall === "-y", "micro-USB still has its opening");
});

test("ESP32-DevKitC header socket: two holders under the pin rows; the slots fit the header strips", () => {
  const e = makeEnclosure([{ c: ESP, x: 0, y: 0, rotZ: 0 }], { holderless: "socket" });
  const ox = -e.baseAt[0], rows = ESP.pinRows!;
  const slots = e.base.features.filter((f) => f.id.startsWith("socket-slot-")) as Extract<Feature, { type: "box" }>[];
  assert.equal(slots.length, 2);
  const centres = slots.map((s) => (s.at[0] as number) + (s.size[0] as number) / 2 - ox).sort((a, b) => a - b);
  // Centred on the board, exactly the drawing's 25.40 mm apart (1.27 mm from each edge; the drawing rounds that to 1.30).
  assert.ok(Math.abs(centres[0] - (ESP.length - rows.rowSpacing) / 2) < 0.01 && Math.abs(centres[1] - (ESP.length + rows.rowSpacing) / 2) < 0.01, "slots on the pin rows");
  assert.ok(Math.abs(centres[1] - centres[0] - rows.rowSpacing) < 0.01, "row spacing 25.40");
  for (const s of slots) {
    assert.ok((s.size[1] as number) >= rows.pins * rows.pitch, `slot holds ${rows.pins} pins`);
    assert.ok(removed(e.base, [(s.at[0] as number) + 0.3, (s.at[1] as number) + 1, 3], [(s.size[0] as number) - 0.6, (s.size[1] as number) - 2, 4]) < 0.01, "slot is open");
  }
  assert.ok(e.boardBottoms[0] > makeEnclosure([{ c: ESP, x: 0, y: 0, rotZ: 0 }], { holderless: "cradle" }).boardBottoms[0], "the socket lifts the board higher than the cradle");
  assert.equal(evaluatePart(k, { ...e.base, id: "b" }).watertight, true);
});
