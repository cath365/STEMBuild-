import { test } from "node:test";
import assert from "node:assert/strict";
import { breadboardToPcb } from "../../src/lib/studio/to-pcb";
import { buildNetlist, padNetlist, pendingChanges } from "../../src/lib/pcb/schematic";
import { parseDoc } from "../../src/lib/pcb/model";
import { buildNets, type PlacedPart, type StudioWire } from "../../src/lib/studio/circuit";

const part = (id: string, type: PlacedPart["type"], props: PlacedPart["props"] = {}, x = 0, y = 0): PlacedPart => ({ id, type, x, y, props });
let w = 0;
const wire = (a: string, b: string): StudioWire => ({ id: `w${++w}`, a, b, colour: "red" });
const refOf = (h: ReturnType<typeof breadboardToPcb>, id: string) => h.parts[id].ref;

test("LED on D13: the same nets on the board, with power labels and the Arduino on a header", () => {
  const parts = [part("r1", "resistor", { ohms: 220 }), part("l1", "led", { colour: "red" })];
  const wires = [wire("uno:D13", "r1:a"), wire("r1:b", "l1:anode"), wire("l1:cathode", "uno:GND_B1")];
  const h = breadboardToPcb({ parts, wires, name: "Blink" });
  const pads = padNetlist(h.doc);
  const R = refOf(h, "r1"), D = refOf(h, "l1"), J = h.arduino.refs[0];
  assert.equal(h.doc.name, "Blink (from breadboard)");
  assert.equal(h.doc.parts.find((p) => p.ref === R)!.value, "220");
  assert.equal(pads[`${R}.1`], "D13");
  assert.equal(pads[`${R}.2`], pads[`${D}.2`], "resistor to the LED's anode (pad 2)");
  assert.equal(pads[`${D}.1`], "GND", "cathode (pad 1, flat side) to GND");
  // The Arduino header carries GND then D13; both pins are connected.
  assert.deepEqual(h.arduino.pins, ["GND", "D13"]);
  assert.equal(pads[`${J}.1`], "GND");
  assert.equal(pads[`${J}.2`], "D13");
  // PCB Studio's own checks: no errors, nothing left to sync, every part placed beside the board.
  const erc = buildNetlist(h.doc).issues;
  assert.deepEqual(erc.filter((i) => i.severity === "error"), []);
  assert.deepEqual(erc.filter((i) => i.code === "pin-unconnected"), []);
  assert.deepEqual(pendingChanges(h.doc), []);
  assert.ok(h.doc.parts.every((p) => p.pcb));
  // It survives PCB Studio's file validation unchanged.
  assert.deepEqual(parseDoc(JSON.parse(JSON.stringify(h.doc))), h.doc);
});

test("every breadboard net becomes one PCB net: strips, shared resistors, battery, off-board parts", () => {
  // On a breadboard: the resistor's end and the LED anodes share column 10; a servo hangs off D9, 5V and GND;
  // a battery's − joins GND (common ground); the LDR has one leg in the air.
  const parts = [
    part("bb", "breadboard"), part("r1", "resistor", { ohms: 4700 }), part("a", "led", { colour: "green" }), part("b", "led", { colour: "blue" }),
    part("s1", "servo"), part("bat", "battery", { volts: 9 }), part("ldr", "ldr"),
  ];
  const wires = [
    wire("uno:5V", "r1:a"), wire("r1:b", "bb:a10"), wire("bb:c10", "a:anode"), wire("bb:e10", "b:anode"),
    wire("a:cathode", "uno:GND_T"), wire("b:cathode", "uno:GND_B2"),
    wire("s1:signal", "uno:D9"), wire("s1:vcc", "uno:5V"), wire("s1:gnd", "uno:GND_B1"),
    wire("bat:minus", "uno:GND_T"), wire("bat:plus", "ldr:a"),
  ];
  const h = breadboardToPcb({ parts, wires });
  const pads = padNetlist(h.doc);
  const net = (id: string, num: string) => pads[`${refOf(h, id).split(", ")[0]}.${num}`];
  assert.equal(h.doc.parts.find((p) => p.ref === refOf(h, "r1"))!.value, "4.7k");
  // The strip: R1 pad 2 and both anodes are one net, named N-something (no Arduino pin on it).
  const strip = net("r1", "2");
  assert.match(strip, /^N\d+$/);
  assert.equal(net("a", "2"), strip);
  assert.equal(net("b", "2"), strip);
  // All grounds are GND, including the battery's −; 5V is +5V on both the resistor and the servo.
  for (const [id, num] of [["a", "1"], ["b", "1"], ["bat", "2"]] as const) assert.equal(net(id, num), "GND");
  assert.equal(net("r1", "1"), "+5V");
  // The servo has no footprint: it is an off-board 3-pin header in its own pin order (GND, V+, SIG).
  assert.equal(h.parts.s1.offBoard, true);
  assert.equal(h.doc.parts.find((p) => p.ref === refOf(h, "s1"))!.libId, "header-1x3");
  assert.deepEqual(["1", "2", "3"].map((n) => net("s1", n)), ["GND", "+5V", "D9"]);
  // The battery is a screw terminal on the board; its + net runs to the LDR's header.
  assert.equal(h.parts.bat.offBoard, false);
  assert.equal(net("ldr", "1"), net("bat", "1"));
  // The LDR's other leg goes nowhere: on a net of its own, joined to nothing, and PCB Studio says so.
  const loose = net("ldr", "2");
  assert.equal(Object.values(pads).filter((n) => n === loose).length, 1);
  assert.ok(buildNetlist(h.doc).issues.some((i) => i.code === "pin-unconnected" && i.message.startsWith(`${refOf(h, "ldr")} pin 2`)));
  // The breadboard itself is not a part.
  assert.equal(h.parts.bb, undefined);

  // Same partition of pins into nets as Maker Studio's own net builder.
  const maker = buildNets({ parts, wires });
  const pairs: [string, string, string, string][] = [["r1:b", "a:anode", "r1", "2"], ["s1:signal", "uno:D9", "s1", "3"], ["bat:plus", "ldr:a", "bat", "1"]];
  for (const [e1, e2] of pairs) assert.equal(maker.of(e1), maker.of(e2));
  assert.deepEqual(buildNetlist(h.doc).issues.filter((i) => i.severity === "error"), []);
  assert.match(h.summary, /4 parts on the board, 2 off-board parts as pin headers/);
});

test("a part with more than 8 pins is split over headers; the MOSFET gets its real footprint", () => {
  const parts = [part("k", "four-digit"), part("q", "mosfet")];
  const h = breadboardToPcb({ parts, wires: [wire("q:g", "uno:D3"), wire("q:s", "uno:GND_T")] });
  const pads = padNetlist(h.doc);
  const q = h.doc.parts.find((p) => p.ref === h.parts.q.ref)!;
  assert.equal(q.libId, "q-irlz44n");
  assert.equal(pads[`${q.ref}.1`], "D3", "gate is pad 1");
  assert.equal(pads[`${q.ref}.3`], "GND", "source is pad 3");
  // 12 pins: an 8-pin and a 4-pin header.
  const refs = h.parts.k.ref.split(", ");
  assert.deepEqual(refs.map((r) => h.doc.parts.find((p) => p.ref === r)!.libId), ["header-1x8", "header-1x4"]);
});

test("spare pins of a header are flagged no-connect; unwired part pins are not hidden", () => {
  // A 5-pin part (joystick) uses a 6-pin header: pin 6 is spare. Only its GND is wired.
  const h = breadboardToPcb({ parts: [part("j", "joystick")], wires: [wire("j:gnd", "uno:GND_T")] });
  const ref = h.parts.j.ref;
  assert.equal(h.doc.parts.find((p) => p.ref === ref)!.libId, "header-1x6");
  const unconnected = buildNetlist(h.doc).issues.filter((i) => i.code === "pin-unconnected" && i.message.startsWith(`${ref} `)).map((i) => i.message.split(" ")[2]);
  // GND is pin 1 (wired); +5V, VRx, VRy, SW (2–5) are reported; spare pin 6 is not.
  assert.deepEqual(unconnected.sort(), ["2", "3", "4", "5"]);
});
