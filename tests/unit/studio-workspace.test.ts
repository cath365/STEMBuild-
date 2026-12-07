import test from "node:test";
import assert from "node:assert/strict";
import { BREADBOARD_PINS, breadboardGroups, columnX, holeGroup, rowY } from "../../src/lib/studio/breadboard";
import { buildNets, insertedLegs, simulate, IDLE_BOARD, type PlacedPart, type StudioDoc } from "../../src/lib/studio/circuit";
import { PART_BY_TYPE, allPins, partBox, pinDirection, pinPosition } from "../../src/lib/studio/parts";
import { checkConnections, endpointLabel, traceNet } from "../../src/lib/studio/validate";
import { parseDoc } from "../../src/lib/studio/doc";
import { insertWaypoint, nearestPin, orthogonalPoints, simplify, wirePath } from "../../src/lib/studio/routing";
import { createHistory, fitView, record, redo, undo, zoomAt, snapTo } from "../../src/lib/studio/editor";

const doc = (parts: PlacedPart[], wires: StudioDoc["wires"] = []): StudioDoc => ({ version: 1, parts, wires, code: "" });
const bb = (x = 600, y = 100, props: PlacedPart["props"] = {}): PlacedPart => ({ id: "bb", type: "breadboard", x, y, props });
const w = (id: string, a: string, b: string) => ({ id, a, b, colour: "blue" });

// ─────────── Breadboard ───────────

test("breadboard has 400 tie points with correct internal strips and an isolated centre gap", () => {
  assert.equal(BREADBOARD_PINS.length, 400);
  const groups = breadboardGroups();
  assert.equal(groups.length, 30 * 2 + 4);
  assert.deepEqual(holeGroup("c12"), ["a12", "b12", "c12", "d12", "e12"]);
  assert.ok(!holeGroup("e12").includes("f12"), "the centre gap separates e from f");
  assert.ok(!holeGroup("a12").includes("a13"), "neighbouring columns are separate");
  assert.equal(holeGroup("tp1").length, 25);
  assert.ok(holeGroup("tp1").includes("tp25"));
  assert.ok(!holeGroup("tp1").includes("tn1"), "+ and − rails are separate");
  assert.ok(!holeGroup("tp1", true).includes("tp25"), "split rails break in the middle");
  assert.equal(new Set(groups.flat()).size, 400, "every hole is in exactly one group");
  assert.equal(columnX(2) - columnX(1), 16);
  assert.equal(rowY("f") - rowY("e") > 16, true);
});

test("legs plugged into holes join nets; wires into the same strip connect; moving the part out disconnects", () => {
  // LED legs are 16 apart (one hole pitch): put the anode in column 5 and cathode in column 6, row a.
  const ledAt = (x: number, y: number): PlacedPart => ({ id: "led", type: "led", x, y, props: {} });
  const board = bb();
  const anodeHole = pinPosition("bb:a5", [board])!;
  const led = ledAt(anodeHole.x - 14, anodeHole.y - 78);
  const d = doc([board, led], [w("w1", "uno:D9", "bb:c5"), w("w2", "uno:GND_T", "bb:e6")]);
  assert.deepEqual(insertedLegs(d.parts).sort(), [["led:anode", "bb:a5"], ["led:cathode", "bb:a6"]].sort());
  const nets = buildNets(d);
  assert.equal(nets.of("led:anode"), nets.of("uno:D9"), "anode reaches D9 through strip 5");
  assert.equal(nets.of("led:cathode"), nets.of("uno:GND"), "cathode reaches GND through strip 6");
  assert.deepEqual(traceNet(d, "uno:D9").sort(), ["led:anode", "uno:D9"]);
  const moved = doc([board, ledAt(50, 50)], d.wires);
  assert.notEqual(buildNets(moved).of("led:anode"), buildNets(moved).of("uno:D9"));
});

test("a breadboard circuit runs in the existing simulator", () => {
  const board = bb();
  const hole = pinPosition("bb:a10", [board])!;
  const led: PlacedPart = { id: "led", type: "led", x: hole.x - 14, y: hole.y - 78, props: {} };
  const res: PlacedPart = { id: "r", type: "resistor", x: 0, y: 0, props: { ohms: 220 } };
  // Resistor spans columns 4 → 10 (96 units = 6 holes) in row b.
  const rHole = pinPosition("bb:b4", [board])!;
  res.x = rHole.x; res.y = rHole.y - 12;
  const d = doc([board, led, res], [w("w1", "uno:D9", "bb:c4"), w("w2", "uno:GND_T", "bb:e11")]);
  const board5 = { ...IDLE_BOARD, mode: IDLE_BOARD.mode.map((m, i) => (i === 9 ? "output" as const : m)), duty: IDLE_BOARD.duty.map((v, i) => (i === 9 ? 1 : v)) };
  const result = simulate(d, buildNets(d), board5);
  assert.ok((result.views.led?.brightness ?? 0) > 0.5, `LED lights through the breadboard (${result.views.led?.brightness})`);
});

// ─────────── Rotation ───────────

test("rotation moves pins with the part and keeps the box at the part's corner", () => {
  const part: PlacedPart = { id: "r", type: "resistor", x: 100, y: 200, props: {} };
  assert.deepEqual(pinPosition("r:a", [part]), { x: 100, y: 212 });
  assert.deepEqual(pinPosition("r:b", [{ ...part, rot: 90 }]), { x: 112, y: 296 });
  assert.deepEqual(pinPosition("r:b", [{ ...part, rot: 180 }]), { x: 100, y: 212 });
  assert.deepEqual(partBox({ ...part, rot: 90 }), { x: 100, y: 200, width: 24, height: 96 });
  assert.deepEqual(pinDirection("r:b", [{ ...part, rot: 90 }]), { x: 0, y: 1 });
  for (const rot of [0, 90, 180, 270] as const) {
    for (const pin of PART_BY_TYPE.led.pins) {
      const p = pinPosition(`l:${pin.id}`, [{ id: "l", type: "led", x: 0, y: 0, rot }])!;
      const box = partBox({ id: "l", type: "led", x: 0, y: 0, rot });
      assert.ok(p.x >= 0 && p.x <= box.width && p.y >= 0 && p.y <= box.height, `rot ${rot}: pin inside rotated box`);
    }
  }
});

// ─────────── Connection check ───────────

test("connection check finds shorts, wrong rails, low supply, unconnected power and shorted legs", () => {
  assert.ok(checkConnections(doc([], [w("w", "uno:5V", "uno:GND_B1")])).some((i) => i.level === "error" && /Short circuit/.test(i.message)));
  const us: PlacedPart = { id: "us", type: "ultrasonic", x: 600, y: 50, props: {} };
  const low = checkConnections(doc([us], [w("a", "uno:3V3", "us:vcc"), w("b", "uno:GND_T", "us:gnd")]));
  assert.ok(low.some((i) => /needs 4.5–5.5 V/.test(i.message)), "HC-SR04 on 3V3 is flagged from its datasheet range");
  const floating = checkConnections(doc([us], [w("a", "uno:D7", "us:trig")]));
  assert.ok(floating.some((i) => i.level === "warning" && /VCC \(power\) is not connected/.test(i.message)));
  assert.ok(floating.some((i) => /Nothing is connected to the Arduino's GND/.test(i.message)));
  const reversed = checkConnections(doc([us], [w("a", "uno:GND_T", "us:vcc")]));
  assert.ok(reversed.some((i) => i.level === "error" && /wired to GND/.test(i.message)));
  // LED with both legs in one strip (rotated 90°, legs land in the same column).
  const board = bb();
  const hole = pinPosition("bb:a3", [board])!;
  const led: PlacedPart = { id: "led", type: "led", x: 0, y: 0, rot: 90, props: {} };
  const anode = pinPosition("led:anode", [led])!;
  led.x = hole.x - anode.x; led.y = hole.y - anode.y;
  const both = doc([board, led], [w("g", "uno:GND_T", "bb:e3")]);
  assert.ok(checkConnections(both).some((i) => i.level === "error" && /same breadboard strip/.test(i.message)));
  const dangling = checkConnections(doc([board], [w("d", "uno:D2", "bb:a20")]));
  assert.ok(dangling.some((i) => /nothing else connected in that strip/.test(i.message)));
  assert.equal(endpointLabel(both, "bb:c12"), "Breadboard column 12, row c");
  assert.equal(endpointLabel(both, "uno:GND_B2"), "Arduino GND");
});

// ─────────── Documents ───────────

test("documents from untrusted sources are cleaned: no dangling, duplicate or malformed wires", () => {
  const raw = {
    version: 1, code: "void setup(){}", name: "  My build  ",
    parts: [{ id: "p1", type: "led", x: 10, y: 20, rot: 90, props: { colour: "red", "bad key!": 1 } }, { id: "p1", type: "led", x: 0, y: 0 }, { id: "x", type: "nuclear-reactor", x: 0, y: 0 }],
    wires: [
      { id: "w1", a: "uno:D9", b: "p1:anode", colour: "#ff0000", route: "orthogonal", points: [{ x: 1, y: 2 }, { x: "no", y: 3 }] },
      { id: "w2", a: "p1:anode", b: "uno:D9", colour: "red" },
      { id: "w3", a: "ghost:a", b: "uno:D2", colour: "red" },
      { id: "w4", a: "uno:D2", b: "uno:D2", colour: "red" },
      { id: "w5", a: "uno:D3", b: "p1:anode", colour: "url(javascript:1)" },
    ],
  };
  const d = parseDoc(raw)!;
  assert.equal(d.name, "My build");
  assert.deepEqual(d.parts.map((p) => [p.id, p.rot]), [["p1", 90]]);
  assert.deepEqual(d.parts[0].props, { colour: "red" });
  assert.deepEqual(d.wires.map((x) => x.id), ["w1", "w5"]);
  assert.deepEqual(d.wires[0].points, [{ x: 1, y: 2 }]);
  assert.equal(d.wires[0].route, "orthogonal");
  assert.equal(d.wires[1].colour, "blue", "unsafe colour replaced");
  assert.equal(parseDoc("{not json"), null);
  assert.equal(parseDoc({ version: 2, parts: [], wires: [], code: "" }), null);
});

// ─────────── Routing ───────────

test("orthogonal routes use only horizontal and vertical segments and end on the pins", () => {
  const a = { x: 0, y: 0 }, b = { x: 200, y: -150 };
  const pts = orthogonalPoints(a, b, { x: 0, y: -1 }, { x: 0, y: 1 });
  assert.deepEqual(pts[0], a);
  assert.deepEqual(pts[pts.length - 1], b);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y, `segment ${i} is axis-aligned`);
  const via = orthogonalPoints(a, b, { x: 0, y: -1 }, { x: 0, y: 1 }, [{ x: 100, y: -60 }]);
  assert.ok(via.some((p) => p.x === 100 && p.y === -60), "passes through the bend point");
  assert.deepEqual(simplify([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 9, y: 0 }]), [{ x: 0, y: 0 }, { x: 9, y: 0 }]);
  assert.match(wirePath(a, b, { x: 0, y: -1 }, { x: 0, y: 1 }, "straight"), /^M0,0 L200,-150$/);
  assert.match(wirePath(a, b, { x: 0, y: -1 }, { x: 0, y: 1 }, "curve", [{ x: 50, y: 50 }]), /^M0,0 C.* C.*200,-150$/);
  assert.deepEqual(insertWaypoint(a, { x: 100, y: 0 }, [{ x: 50, y: 0 }], { x: 80, y: 2 }), [{ x: 50, y: 0 }, { x: 80, y: 2 }]);
});

test("snapping finds the nearest pin within reach", () => {
  const parts: PlacedPart[] = [{ id: "r", type: "resistor", x: 600, y: 100, props: {} }];
  const pins = allPins(parts);
  assert.equal(nearestPin(pins, { x: 603, y: 110 }, 12)?.endpoint, "r:a");
  assert.equal(nearestPin(pins, { x: 603, y: 110 }, 12, new Set(["r:a"])), null);
  assert.equal(nearestPin(pins, { x: 650, y: 160 }, 12), null);
});

// ─────────── History and viewport ───────────

test("undo/redo restores exact states and a new edit clears redo", () => {
  let h = createHistory("a");
  h = record(h, "b"); h = record(h, "c");
  assert.equal(record(h, h.present), h, "no-op edits are ignored");
  h = undo(h); assert.equal(h.present, "b");
  h = undo(h); assert.equal(h.present, "a");
  assert.equal(undo(h).present, "a");
  h = redo(h); assert.equal(h.present, "b");
  h = record(h, "x"); assert.deepEqual(h.future, []);
  let big = createHistory(0);
  for (let i = 1; i <= 150; i++) big = record(big, i);
  assert.equal(big.past.length, 100);
});

test("zoom keeps the point under the cursor fixed; fit shows everything", () => {
  const v = { x: 0, y: 0, w: 1000, h: 600 };
  const z = zoomAt(v, 2, 300, 200);
  assert.equal(z.w, 500);
  assert.ok(Math.abs((300 - z.x) / z.w - (300 - v.x) / v.w) < 1e-9 && Math.abs((200 - z.y) / z.h - (200 - v.y) / v.h) < 1e-9);
  assert.equal(zoomAt(v, 1000, 0, 0).w, 160, "zoom is clamped");
  const f = fitView({ minX: 100, minY: 100, maxX: 300, maxY: 200 }, 2, 0);
  assert.ok(f.x <= 100 && f.x + f.w >= 300 && f.y <= 100 && f.y + f.h >= 200);
  assert.equal(snapTo(13, 8), 16);
});
