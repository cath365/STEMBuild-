import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { PART_TEMPLATES, STOCK, STOCK_BY_ID } from "../../src/lib/workshop/catalog";
import { holeFit } from "../../src/lib/workshop/fit";
import { newProject, type Body, type WorkshopProject } from "../../src/lib/workshop/project";
import { connect, electricalIssues, linkElectronics, PINS_3D, pinsOf, UNO_PIN_IDS } from "../../src/lib/workshop/wiring";

function add(p: WorkshopProject, stockId: string, pos: [number, number, number] = [0, 0, 0]) {
  const body: Body = { id: `b-${p.bodies.length}`, kind: "stock", stockId, name: STOCK_BY_ID[stockId].name, t: { pos, rot: [0, 0, 0] } };
  const r = linkElectronics({ ...p, bodies: [...p.bodies, body] }, body);
  return { p: r.project, body: r.project.bodies.find((b) => b.id === body.id)!, note: r.note };
}

test("development boards: every board has a size, a programming note and holes inside its outline", () => {
  const boards = STOCK.filter((s) => s.category === "Microcontrollers" || s.category === "Computers");
  assert.deepEqual(boards.map((b) => b.id), ["arduino-uno", "arduino-nano", "arduino-mega", "esp32-devkitc-v4", "esp32-devkit", "pi-pico", "microbit-v2", "raspberry-pi-4", "raspberry-pi-5", "kit-uno"]);
  for (const b of boards) {
    assert.ok(b.program?.text, b.id);
    for (const h of b.holes) assert.ok(h.at[0] > 0 && h.at[0] < b.size[0] && h.at[1] > 0 && h.at[1] < b.size[1], `${b.id} ${h.name}`);
  }
  // Published hole patterns.
  const span = (id: string) => { const xs = STOCK_BY_ID[id].holes.map((h) => h.at[0]), ys = STOCK_BY_ID[id].holes.map((h) => h.at[1]); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].map((v) => Math.round(v * 100) / 100); };
  assert.deepEqual(span("raspberry-pi-4"), [58, 49]);
  assert.deepEqual(span("raspberry-pi-5"), [58, 49]);
  assert.deepEqual(span("lcd-1602"), [75, 31]);
  assert.deepEqual(span("pi-pico"), [47, 11.4]);
  // The Mega's first four holes are the Uno's.
  assert.deepEqual(STOCK_BY_ID["arduino-mega"].holes.slice(0, 4).map((h) => h.at).sort(), STOCK_BY_ID["arduino-uno"].holes.map((h) => h.at).sort());
});

test("the Nano is the same ATmega328P as the Uno: it becomes the controller and wires like one", () => {
  for (const p of PINS_3D["arduino-nano"]) assert.ok(UNO_PIN_IDS.includes(p.pin), p.pin);
  const at = Object.fromEntries(PINS_3D["arduino-nano"].map((p) => [p.pin, p.at]));
  // D12/D13 are at the USB end (x = 0), D0/D1 at the far end, on opposite rows from D13.
  assert.ok(at.D12[0] < 5 && at.D13[0] < 5 && at.D1[0] > 38);
  assert.notEqual(at.D12[1], at.D13[1]);
  let r = add(newProject("Nano dustbin"), "arduino-nano");
  assert.equal(r.body.kind === "stock" && r.body.studioPartId, "uno");
  let p = r.p;
  const sonar = add(p, "hc-sr04", [60, 0, 0]); p = sonar.p;
  const id = sonar.body.kind === "stock" ? sonar.body.studioPartId! : "";
  for (const [a, b] of [["uno:5V", `${id}:vcc`], ["uno:GND_T", `${id}:gnd`], ["uno:D7", `${id}:trig`], ["uno:D6", `${id}:echo`]]) { const c = connect(p, a, b, "#e5484d"); assert.equal(c.error, undefined, c.error); p = c.project; }
  assert.deepEqual(electricalIssues(p).filter((i) => i.level === "error"), []);
  assert.ok(pinsOf(r.body).some((x) => x.endpoint === "uno:A0"));
  // A Uno added afterwards is mechanical only.
  r = add(p, "arduino-uno", [0, 80, 0]);
  assert.match(r.note!, /already has a controller board/);
});

test("ESP32, Pico, micro:bit, Mega and Pi 4 are mechanical parts and say so", () => {
  for (const id of ["esp32-devkit", "pi-pico", "microbit-v2", "arduino-mega", "raspberry-pi-4"]) {
    const r = add(newProject("x"), id);
    assert.equal(r.body.kind === "stock" && r.body.studioPartId, undefined, id);
    assert.match(r.note!, /mechanical part/, id);
    assert.equal(pinsOf(r.body).length, 0);
  }
});

test("Pi 4 and Pico mounting plates build and line up with the boards' holes", async () => {
  const wasm = await Module(); wasm.setup(); const k = wasm as unknown as Kernel;
  for (const [tid, sid] of [["pi4-mount", "raspberry-pi-4"], ["pico-mount", "pi-pico"]] as const) {
    const def = PART_TEMPLATES.find((t) => t.id === tid)!.make();
    const r = evaluatePart(k, { ...def, id: tid });
    assert.equal(r.watertight, true, tid);
    const holes = r.mounts.map((m) => ({ name: m.name, at: m.at, d: m.d ?? 0 }));
    const board = STOCK_BY_ID[sid];
    const minX = Math.min(...board.holes.map((h) => h.at[0])), minY = Math.min(...board.holes.map((h) => h.at[1]));
    const top = r.params.t + r.params.standoff_h;
    const fit = holeFit({ name: "Plate", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, holes }, { name: board.name, t: { pos: [r.params.x0 - minX, r.params.y0 - minY, top], rot: [0, 0, 0] }, holes: board.holes });
    assert.equal(fit.ok, true, `${tid}: ${fit.messages.join("; ")}`);
    assert.equal(fit.matches.length, 4);
  }
});
