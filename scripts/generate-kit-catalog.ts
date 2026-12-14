// Generates src/lib/workshop/catalog-kit.ts: the robot-kit parts of the Robot Builder bench as
// 3D Workshop stock bodies, measured from the very same models so sizes, mounting holes and shafts
// match the bench exactly. Run: node --import tsx scripts/generate-kit-catalog.ts
import fs from "node:fs";
import * as THREE from "three";
import { buildPart, type PartKind } from "../src/lib/parts3d/index";

// Workshop frame from the bench frame: Z up (bench Y), Y = −(bench Z).
const toWs = (v: THREE.Vector3) => new THREE.Vector3(v.x, -v.z, v.y);
const r2 = (n: number) => Math.round(n * 100) / 100;
const axisOf = (d: THREE.Vector3): "x" | "y" | "z" => (Math.abs(d.x) > 0.7 ? "x" : Math.abs(d.y) > 0.7 ? "y" : "z");

const KIT: { kind: PartKind; id: string; name: string; category: string; colour: string; studio?: string; hole: number }[] = [
  { kind: "uno", id: "kit-uno", name: "Robot kit: Uno board", category: "Microcontrollers", colour: "#00787f", studio: "uno", hole: 3.2 },
  { kind: "l298n", id: "kit-l298n", name: "Robot kit: L298N board", category: "Drivers", colour: "#b4232a", studio: "l298n", hole: 3.2 },
  { kind: "hcsr04", id: "kit-hcsr04", name: "Robot kit: distance sensor (HC-SR04 type)", category: "Sensors", colour: "#145aa0", studio: "ultrasonic", hole: 1.6 },
  { kind: "ir", id: "kit-ir", name: "Robot kit: TCRT5000 line sensor module", category: "Sensors", colour: "#1f2a33", studio: "line-sensor", hole: 3 },
  { kind: "ldr", id: "kit-ldr", name: "Robot kit: Light sensor module", category: "Sensors", colour: "#1e5f9e", hole: 3 },
  { kind: "hc05", id: "kit-hc05", name: "Robot kit: HC-05 Bluetooth module", category: "Sensors", colour: "#1d5aa8", hole: 3 },
  { kind: "joystick", id: "kit-joystick", name: "Robot kit: Joystick module", category: "Sensors", colour: "#1f1f24", hole: 3.2 },
  { kind: "buck", id: "kit-buck", name: "Robot kit: LM2596 5 V supply", category: "Power", colour: "#1c4f9c", hole: 3 },
  { kind: "battery", id: "kit-battery", name: "Robot kit: AA battery box", category: "Power", colour: "#18191b", studio: "battery", hole: 3.2 },
  { kind: "motor", id: "kit-motor", name: "Robot kit: yellow gear motor", category: "Motors", colour: "#f2be1a", studio: "dc-motor", hole: 3.3 },
  { kind: "servo", id: "kit-servo", name: "Robot kit: micro servo (SG90 type)", category: "Motors", colour: "#1d4bb0", studio: "servo", hole: 2 },
  { kind: "wheel", id: "kit-wheel", name: "Robot kit: 65 mm wheel", category: "Mechanical", colour: "#141516", hole: 5.4 },
  { kind: "caster", id: "kit-caster", name: "Robot kit: Ball caster", category: "Mechanical", colour: "#5b6068", hole: 3.3 },
];

/** Electrical pins: the model's terminal names as Maker Studio pin ids. Terminals with no electrical model are left out. */
const GROUNDS = ["GND_T", "GND_B1", "GND_B2"];
const PIN_OF: Record<string, (name: string, nth: number) => string | null> = {
  uno: (n, i) => (n === "GND" ? GROUNDS[i] ?? null : /^(D\d+|A\d|5V|3V3)$/.test(n) ? n : null),
  l298n: (n) => (/^(VS|GND|EN[AB]|IN\d|OUT\d)$/.test(n) ? n.toLowerCase() : null),
  hcsr04: (n) => (/^(VCC|TRIG|ECHO|GND)$/.test(n) ? n.toLowerCase() : null),
  ir: (n) => (n === "OUT" ? "do" : /^(VCC|GND)$/.test(n) ? n.toLowerCase() : null),
  motor: (n) => (n === "+" ? "plus" : n === "−" ? "minus" : null),
  battery: (n) => (n === "+" ? "plus" : n === "−" ? "minus" : null),
};

const out: string[] = [];
const pins: string[] = [];
const models: string[] = [];
for (const k of KIT) {
  const m = buildPart(k.kind);
  m.group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m.group);
  const corners = [box.min, box.max].flatMap((a) => [box.min, box.max].flatMap((b) => [box.min, box.max].map((c) => toWs(new THREE.Vector3(a.x, b.y, c.z)))));
  const min = corners.reduce((p, c) => p.min(c), corners[0].clone()), max = corners.reduce((p, c) => p.max(c), corners[0].clone());
  const size = max.clone().sub(min);
  const holes = m.anchors.filter((a) => a.kind === "hole").map((a) => { const p = toWs(new THREE.Vector3(...a.at)).sub(min); return { name: a.name, at: [r2(p.x), r2(p.y), r2(p.z)], d: k.hole, axis: axisOf(toWs(new THREE.Vector3(...a.dir))) }; });
  const seen: Record<string, number> = {};
  const wired = PIN_OF[k.kind] ? m.anchors.flatMap((a) => { const pin = PIN_OF[k.kind](a.name, (seen[a.name] = (seen[a.name] ?? -1) + 1)); const p = toWs(new THREE.Vector3(...a.at)).sub(min); return pin ? [{ pin, label: a.name === "VS" ? "12V (battery +)" : a.name, at: [r2(p.x), r2(p.y), r2(p.z)] }] : []; }) : [];
  if (wired.length) pins.push(`  ${JSON.stringify(k.id)}: ${JSON.stringify(wired).replace(/"(\w+)":/g, "$1: ")},`);
  const shaftA = m.anchors.find((a) => a.kind === "shaft");
  const shaft = shaftA ? (() => { const p = toWs(new THREE.Vector3(...shaftA.at)).sub(min); return { at: [r2(p.x), r2(p.y), r2(p.z)], axis: axisOf(toWs(new THREE.Vector3(...shaftA.dir))), d: k.kind === "servo" ? 4.8 : 5.4 }; })() : null;
  out.push(`  { id: ${JSON.stringify(k.id)}, name: ${JSON.stringify(k.name)}, category: ${JSON.stringify(k.category)}, size: [${r2(size.x)}, ${r2(size.y)}, ${r2(size.z)}], colour: ${JSON.stringify(k.colour)},${k.studio ? ` studio: ${JSON.stringify(k.studio)},` : ""}${k.kind === "uno" ? ` program: { text: "Arduino C++, compiled by avr-gcc and run on the emulated ATmega328P: the Robot Builder runs this robot’s sketch in its arena." },` : ""}
    holes: ${JSON.stringify(holes).replace(/"(\w+)":/g, "$1: ")},${shaft ? `\n    shaft: ${JSON.stringify(shaft).replace(/"(\w+)":/g, "$1: ")},` : ""}
    accuracy: "nominal", source: "STEMBuild robot-kit part: the same true-size model as the Robot Builder bench. Measure your own part before printing a bracket for it." },`);
  models.push(`  ${JSON.stringify(k.id)}: { kind: ${JSON.stringify(k.kind)}, offset: [${r2(-min.x)}, ${r2(-min.y)}, ${r2(-min.z)}] },`);
}
const file = `// GENERATED by scripts/generate-kit-catalog.ts from the Robot Builder's 3D models. Do not edit by hand.
// The robot-kit parts as 3D Workshop stock bodies (Z up, origin at the body's lowest corner).
import type { StockBody } from "./catalog";

export const KIT_STOCK: StockBody[] = [
${out.join("\n")}
];

/** For drawing: which realistic model each kit body is, and where that model's origin sits in the body (mm). */
export const KIT_MODELS: Record<string, { kind: string; offset: [number, number, number] }> = {
${models.join("\n")}
};

/** Where each electrical pin is on the body (mm), for wiring in 3D. */
export const KIT_PINS: Record<string, { pin: string; label: string; at: [number, number, number] }[]> = {
${pins.join("\n")}
};
`;
fs.writeFileSync("src/lib/workshop/catalog-kit.ts", file);
console.log(`wrote ${KIT.length} kit bodies`);
