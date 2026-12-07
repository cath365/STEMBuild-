// Realistic circuit boards, built from their published dimensions (mm). Coordinates on a board:
// x from its left edge, y from its front edge; the board's top face is at y = 1.6 in model space
// and the front edge lies along z = 0 with the board extending towards -z.

import * as THREE from "three";
import {
  M, box, chipDIP, chipSOIC, crystalHC49, cyl, electrolytic, femaleHeader, finish, maleHeader, mesh, onBoard, pcb, rbox, row,
  screwTerminal, silkPads, silkRect, silkText, smd, tactSwitch, topText, type Anchor, type PartModel, type V3,
} from "./kit";

const T = 1.6;
const up: V3 = [0, 1, 0];
const pinAnchors = (names: string[], at: V3[], kind: Anchor["kind"], dir: V3 = up): Anchor[] => names.map((name, i) => ({ name, at: at[i], dir, kind }));
const holeAnchors = (holes: { x: number; y: number }[]): Anchor[] => holes.map((h, i) => ({ name: `hole${i + 1}`, at: onBoard(h.x, h.y, T), dir: up, kind: "hole" }));

// ---------------------------------------------------------------------------------------------
/** Arduino Uno R3 compatible board: 68.6 × 53.3 mm, four Ø3.2 mounting holes, female headers. */
export function arduinoUno(): PartModel {
  const g = new THREE.Group(); g.name = "Arduino Uno";
  const holes = [{ x: 13.97, y: 2.54, r: 1.6 }, { x: 15.24, y: 50.8, r: 1.6 }, { x: 66.04, y: 7.62, r: 1.6 }, { x: 66.04, y: 35.56, r: 1.6 }];
  const digitalHi = ["SCL", "SDA", "AREF", "GND", "D13", "D12", "D11", "D10", "D9", "D8"];
  const hiX = [18.796, 21.336, 23.876, 26.416, 28.956, 31.496, 34.036, 36.576, 39.116, 41.656];
  const digitalLo = ["D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0"];
  const loX = digitalLo.map((_, i) => 45.72 + i * 2.54);
  const power = ["NC", "IOREF", "RESET", "3V3", "5V", "GND", "GND", "VIN"];
  const powerX = power.map((_, i) => 27.94 + i * 2.54);
  const analog = ["A0", "A1", "A2", "A3", "A4", "A5"];
  const analogX = analog.map((_, i) => 50.8 + i * 2.54);
  pcb({
    w: 68.58, d: 53.34, colour: "#00787f", corner: 1.2, holes,
    silk: (ctx) => {
      silkText(ctx, "UNO", 46, 34.5, 6.5, { weight: "800" });
      silkText(ctx, "R3", 59, 34.5, 3.2, { weight: "700" });
      silkText(ctx, "DIGITAL (PWM ~)", 41, 45.3, 1.7);
      silkRect(ctx, 17.3, 46.6, 49.4, 0.01, "#f4f4ef", 0.25);
      hiX.forEach((x, i) => silkText(ctx, digitalHi[i].replace(/^D/, ""), x, 47.6, 1.25, { rotate: 90 }));
      loX.forEach((x, i) => silkText(ctx, ["7", "~6", "~5", "4", "~3", "2", "TX→1", "RX←0"][i], x, 47.6, 1.25, { rotate: 90 }));
      silkText(ctx, "POWER", 38, 8.2, 1.7); silkText(ctx, "ANALOG IN", 57, 8.2, 1.7);
      powerX.forEach((x, i) => silkText(ctx, power[i] === "NC" ? "" : power[i], x, 5.8, 1.15, { rotate: 90 }));
      analogX.forEach((x, i) => silkText(ctx, analog[i], x, 5.8, 1.2, { rotate: 90 }));
      silkText(ctx, "ON", 62.5, 40.6, 1.2); silkText(ctx, "L", 25.3, 42.2, 1.2); silkText(ctx, "TX", 25.3, 39.2, 1.2); silkText(ctx, "RX", 25.3, 36.8, 1.2);
      silkText(ctx, "ICSP", 63.5, 22.2, 1.2, { rotate: 90 });
      silkText(ctx, "RESET", 7.5, 45, 1.1);
      silkRect(ctx, 27.2, 12.4, 36.6, 10.2, "#f4f4ef", 0.2);
      silkPads(ctx, [...hiX.map((x) => [x, 50.8] as [number, number]), ...loX.map((x) => [x, 50.8] as [number, number])], 0.9);
      silkText(ctx, "MADE FOR LEARNING · 16 MHz · 5 V", 45, 25.2, 1.05, { colour: "#cfe6e3" });
    },
  }, g);
  // Headers (female, as on the real board).
  const hiTop = femaleHeader(hiX.map((x) => [x, 50.8]), T, g);
  const loTop = femaleHeader(loX.map((x) => [x, 50.8]), T, g);
  const pwTop = femaleHeader(powerX.map((x) => [x, 2.54]), T, g);
  const anTop = femaleHeader(analogX.map((x) => [x, 2.54]), T, g);
  // USB-B socket overhanging the left edge, DC barrel jack below it.
  const usb = new THREE.Group(); usb.position.set(3.2, T, -38.1); g.add(usb);
  rbox(16.2, 10.9, 12.0, 0.6, M.aluminium(), [0, 5.45, 0], usb);
  box(0.3, 7.4, 8.2, M.hole(), [-8.11, 5.2, 0], usb);
  box(0.4, 4.2, 5.6, M.white(), [-7.8, 5.2, 0], usb);
  const jack = new THREE.Group(); jack.position.set(4.6, T, -7.7); g.add(jack);
  box(13.6, 11, 8.9, M.blackPlastic(), [0, 5.5, 0], jack);
  const bore = cyl(3.1, 0.3, M.hole(), [-6.85, 6.2, 0], jack); bore.rotation.z = Math.PI / 2;
  cyl(1.05, 0.4, M.tin(), [-6.75, 6.2, 0], jack).rotation.z = Math.PI / 2;
  // Main microcontroller (DIP-28 in a socket), USB interface chip, crystal, regulator, capacitors.
  chipDIP(28, [45.5, T, -17.5], g, "ATMEGA328P-PU\n1932");
  chipSOIC(5, 5, 8, [20.6, T, -38.5], g);
  crystalHC49([32.5, T, -32.8], g);
  box(6.5, 1.8, 3.5, M.ic(), [18.5, T + 0.9, -13.5], g); box(3, 0.3, 1.5, M.tin(), [18.5, T + 0.15, -11.2], g);
  electrolytic(3.15, 5.6, [18.2, T, -21.5], g); electrolytic(3.15, 5.6, [24.6, T, -21.5], g);
  tactSwitch([6.8, T, -48.6], g, 6, 0xd94c3d);
  // ICSP header near the right edge.
  maleHeader([[63.63, 27.94], [66.17, 27.94], [63.63, 30.48], [66.17, 30.48], [63.63, 25.4], [66.17, 25.4]], T, g);
  for (const [x, y] of [[23, 42.2], [23, 39.2], [23, 36.8], [60.2, 40.6]] as [number, number][]) smd("led", x, y, T, g, 0, y > 40 ? 0x5bd96b : 0xf0b44a);
  for (let i = 0; i < 9; i++) smd(i % 2 ? "c" : "r", 33 + i * 2.6, 29.5, T, g, Math.PI / 2);
  const anchors: Anchor[] = [
    ...pinAnchors(digitalHi, hiTop, "female"), ...pinAnchors(digitalLo, loTop, "female"),
    ...pinAnchors(power, pwTop, "female"), ...pinAnchors(analog, anTop, "female"),
    { name: "USB", at: [-5, T + 5.4, -38.1], dir: [-1, 0, 0], kind: "female" },
    { name: "DC jack", at: [-2.3, T + 6.2, -7.7], dir: [-1, 0, 0], kind: "female" },
    ...holeAnchors(holes),
  ];
  return finish(g, anchors);
}

// ---------------------------------------------------------------------------------------------
/** L298N dual H-bridge module: 43 × 43 mm red board, finned heatsink, blue screw terminals. */
export function l298n(o: { enableJumpers?: boolean } = {}): PartModel {
  const g = new THREE.Group(); g.name = "L298N motor driver";
  const holes = [{ x: 3, y: 3, r: 1.6 }, { x: 40, y: 3, r: 1.6 }, { x: 3, y: 40, r: 1.6 }, { x: 40, y: 40, r: 1.6 }];
  const header = ["ENA", "IN1", "IN2", "IN3", "IN4", "ENB"];
  const hx = header.map((_, i) => 23.6 + i * 2.54);
  pcb({
    w: 43, d: 43, colour: "#b4232a", corner: 1, holes,
    silk: (ctx) => {
      header.forEach((n, i) => silkText(ctx, n, hx[i], 8.6, 1.15, { rotate: 90 }));
      silkText(ctx, "+12V", 5.2, 12.6, 1.25); silkText(ctx, "GND", 10.2, 12.6, 1.25); silkText(ctx, "+5V", 15.2, 12.6, 1.25);
      silkText(ctx, "OUT1", 9.5, 37.2, 1.2); silkText(ctx, "OUT2", 9.5, 27.2, 1.2);
      silkText(ctx, "OUT3", 33.5, 27.2, 1.2); silkText(ctx, "OUT4", 33.5, 37.2, 1.2);
      silkText(ctx, "5V-EN", 6.5, 19.5, 1.05);
      silkText(ctx, "DUAL H-BRIDGE", 21.5, 15.2, 1.3, { weight: "700" });
    },
  }, g);
  // Heatsink with fins, and the L298 (Multiwatt-15) standing against it.
  const hs = new THREE.Group(); hs.position.set(21.5, T, -29); g.add(hs);
  box(23, 3, 15.5, M.anodised(), [0, 1.5, 0], hs);
  for (let i = 0; i < 9; i++) box(1.1, 22, 15.5, M.anodised(), [-11 + i * 2.75, 14, 0], hs);
  box(23, 22, 1.4, M.anodised(), [0, 14, 7.1], hs);
  const chip = new THREE.Group(); chip.position.set(21.5, T, -20.6); g.add(chip);
  box(19.6, 10.2, 4.5, M.ic(), [0, 13, 0], chip);
  box(19.6, 1, 4.5, M.darkSteel(), [0, 18.6, 0], chip);
  topText("L298N\n Dual Full-Bridge", 15, 6, [0, 13, 2.27], chip)?.rotation.set(0, 0, 0);
  for (let i = 0; i < 15; i++) box(0.5, 8, 0.4, M.tin(), [-8.9 + i * 1.27, 4, (i % 2 ? 1 : -1) * 1.1], chip);
  // Screw terminals: motor outputs on each side, power on the front.
  const out12 = screwTerminal(2, 4.2, 32, T, g, { along: "y", facing: "left" });
  const out34 = screwTerminal(2, 38.8, 32, T, g, { along: "y", facing: "right" });
  const pwr = screwTerminal(3, 10.2, 4.6, T, g, { along: "x", facing: "front" });
  const pins = maleHeader(hx.map((x) => [x, 4.2]), T, g);
  maleHeader(hx.filter((_, i) => i === 0 || i === 5).map((x) => [x, 6.74]), T, g);
  const jumpers = o.enableJumpers ?? true;
  if (jumpers) for (const x of [hx[0], hx[5]]) { const j = rbox(2.5, 6, 5.1, 0.3, M.nylon(), [x, T + 2.5 + 4, -5.47], g); j.name = "jumper"; }
  // 5 V regulator jumper, regulator, capacitors, diodes, power LED.
  maleHeader([[5.2, 21.8], [5.2, 24.34]], T, g);
  rbox(2.5, 6, 5.1, 0.3, M.nylon(), [5.2, T + 6.5, -23.07], g);
  box(6.5, 2.3, 6.1, M.ic(), [12, T + 1.15, -20], g); box(5.2, 0.4, 2.5, M.tin(), [12, T + 0.2, -17.6], g);
  electrolytic(3.15, 7.5, [6.8, T, -14.5], g); electrolytic(3.15, 7.5, [36.2, T, -14.5], g);
  for (let i = 0; i < 8; i++) box(4.3, 2, 2.6, M.ic(), [i < 4 ? 8.5 : 34.5, T + 1, -(18 + (i % 4) * 3.5)], g);
  smd("led", 15.5, 19.5, T, g, 0, 0xff4040);
  const outA = out12.anchors, outB = out34.anchors, p = pwr.anchors;
  const anchors: Anchor[] = [
    ...pinAnchors(header, pins, "male"),
    { name: "OUT1", at: outA[1], dir: out12.dir, kind: "terminal" }, { name: "OUT2", at: outA[0], dir: out12.dir, kind: "terminal" },
    { name: "OUT3", at: outB[0], dir: out34.dir, kind: "terminal" }, { name: "OUT4", at: outB[1], dir: out34.dir, kind: "terminal" },
    { name: "VS", at: p[0], dir: pwr.dir, kind: "terminal" }, { name: "GND", at: p[1], dir: pwr.dir, kind: "terminal" }, { name: "5V", at: p[2], dir: pwr.dir, kind: "terminal" },
    ...holeAnchors(holes),
  ];
  return finish(g, anchors);
}

// ---------------------------------------------------------------------------------------------
/** HC-SR04 ultrasonic sensor: 45 × 20 mm board, two Ø16 transducers, 4-pin right-angle header. */
export function hcsr04(): PartModel {
  const g = new THREE.Group(); g.name = "HC-SR04";
  const holes = [{ x: 1.8, y: 1.8, r: 0.8 }, { x: 43.2, y: 1.8, r: 0.8 }, { x: 1.8, y: 18.2, r: 0.8 }, { x: 43.2, y: 18.2, r: 0.8 }];
  const names = ["VCC", "TRIG", "ECHO", "GND"];
  const px = names.map((_, i) => 18.69 + i * 2.54);
  pcb({
    w: 45, d: 20, colour: "#145aa0", corner: 0.6, holes,
    silk: (ctx) => {
      names.forEach((n, i) => silkText(ctx, n.replace("TRIG", "Trig").replace("ECHO", "Echo").replace("VCC", "Vcc").replace("GND", "Gnd"), px[i], 4.6, 1.05, { rotate: 90 }));
      silkText(ctx, "T", 4.2, 16.8, 1.6, { weight: "700" }); silkText(ctx, "R", 40.8, 16.8, 1.6, { weight: "700" });
      silkText(ctx, "HC-SR04", 22.5, 17.2, 1.6, { weight: "700" });
    },
  }, g);
  for (const x of [9.5, 35.5]) {
    const t = new THREE.Group(); t.position.set(x, T, -10); g.add(t);
    cyl(8, 12, M.aluminium(), [0, 6, 0], t, 48);
    cyl(8.02, 1.2, M.darkSteel(), [0, 0.6, 0], t, 48);
    // Mesh top: a dark disc with a fine grid texture.
    const top = cyl(7.2, 0.3, meshMaterial(), [0, 12.05, 0], t, 48);
    top.name = "transducer-mesh";
    const lip = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.5, 8, 48), M.aluminium()); lip.rotation.x = Math.PI / 2; lip.position.y = 12; t.add(lip);
  }
  crystalHC49([22.5, T, -11], g);
  chipSOIC(4, 5, 7, [16, T, -11], g); chipSOIC(4, 5, 7, [29, T, -11], g, Math.PI);
  const pins = maleHeader(px.map((x) => [x, 1.6]), T, g, { bend: "front", length: 6 });
  return finish(g, [...pinAnchors(names, pins, "male", [0, 0, 1]), ...holeAnchors(holes)]);
}
let meshMat: THREE.Material | null = null;
function meshMaterial() {
  if (meshMat) return meshMat;
  if (typeof document === "undefined") return (meshMat = M.nylon());
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#121212"; ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = "#3a3a3a"; ctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 4) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 128); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return (meshMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.2 }));
}

// ---------------------------------------------------------------------------------------------
/** Small sensor module with a comparator (IR line / obstacle, light): board, trimmer, two LEDs, header. */
function comparatorModule(name: string, colour: string, pinNames: string[], sensor: (g: THREE.Group) => void, w = 32, d = 14): PartModel {
  const g = new THREE.Group(); g.name = name;
  const holes = [{ x: 16, y: 7, r: 1.5 }];
  pcb({
    w, d, colour, corner: 0.6, holes,
    silk: (ctx) => {
      pinNames.forEach((n, i) => silkText(ctx, n, 5, 4.46 + i * 2.54, 1.0));
      silkText(ctx, "PWR", 12.5, 12, 0.9); silkText(ctx, "OUT", 12.5, 2.2, 0.9);
    },
  }, g);
  // Header on the left edge, bent outwards.
  const pts = pinNames.map((_, i) => [1.6, 4.46 + i * 2.54] as [number, number]);
  const pins = maleHeader(pts, T, g, { bend: "left", length: 6 });
  chipSOIC(4, 5, 4, [20.5, T, -7], g, Math.PI / 2);
  const trim = new THREE.Group(); trim.position.set(9.5, T, -7); g.add(trim);
  rbox(6.5, 4.5, 6.5, 0.4, M.plastic(0x2a5fd0, 0.45, "trim"), [0, 2.25, 0], trim);
  const knob = cyl(1.8, 1.2, M.white(), [0, 5, 0], trim, 24);
  box(2.6, 0.4, 0.6, M.darkSteel(), [0, 0.65, 0], knob);
  smd("led", 13, 12, T, g, 0, 0xff3b30); smd("led", 13, 2.2, T, g, 0, 0x34c759);
  sensor(g);
  const anchors: Anchor[] = pinNames.map((n, i) => ({ name: n, at: pins[i], dir: [-1, 0, 0], kind: "male" }));
  return finish(g, [...anchors, ...holeAnchors(holes)]);
}
/** TCRT5000 infrared reflective line sensor module (looks down at the floor). */
export function irLineSensor(): PartModel {
  return comparatorModule("IR line sensor", "#1f2a33", ["VCC", "GND", "OUT"], (g) => {
    const s = new THREE.Group(); s.position.set(28, T, -7); g.add(s);
    box(10.2, 7, 5.8, M.nylon(), [0, 3.5, 0], s);
    cyl(2.4, 1, M.plastic(0x0d2f6e, 0.15, "ir-led"), [-2.5, 7.3, 0], s, 24);
    cyl(2.4, 1, M.plastic(0x101010, 0.12, "ir-pt"), [2.5, 7.3, 0], s, 24);
  });
}
/** Light sensor module with a photoresistor (LDR) and analogue output. */
export function ldrModule(): PartModel {
  return comparatorModule("Light sensor", "#1e5f9e", ["VCC", "GND", "AO"], (g) => {
    const s = new THREE.Group(); s.position.set(28, T, -7); g.add(s);
    cyl(2.6, 2.2, M.plastic(0xc9893a, 0.3, "ldr"), [0, 3.6, 0], s, 32);
    // The zig-zag track of a photoresistor.
    if (typeof document !== "undefined") {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const ctx = c.getContext("2d")!; ctx.fillStyle = "#e1b778"; ctx.fillRect(0, 0, 64, 64);
      ctx.strokeStyle = "#b5481f"; ctx.lineWidth = 4; ctx.beginPath(); for (let i = 0; i < 6; i++) { ctx.moveTo(12, 8 + i * 9); ctx.lineTo(52, 8 + i * 9); } ctx.stroke();
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const top = mesh(new THREE.CircleGeometry(2.5, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3 }), [0, 4.72, 0], s);
      top.rotation.x = -Math.PI / 2;
    }
    for (const dx of [-1.5, 1.5]) box(0.5, 2.2, 0.5, M.tin(), [dx, 1.4, 0], s);
  });
}

// ---------------------------------------------------------------------------------------------
/** HC-05 Bluetooth serial module on its breakout board. */
export function hc05(): PartModel {
  const g = new THREE.Group(); g.name = "HC-05";
  const names = ["STATE", "RXD", "TXD", "GND", "VCC", "EN"];
  pcb({
    w: 16, d: 37, colour: "#1d5aa8", corner: 0.6,
    silk: (ctx) => {
      names.forEach((n, i) => silkText(ctx, n, 2.0 + i * 2.54 + 1.3, 4.6, 0.95, { rotate: 90 }));
      silkText(ctx, "ZS-040", 8, 8.5, 1.2);
    },
  }, g);
  const mod = new THREE.Group(); mod.position.set(8, T, -24); g.add(mod);
  pcb({ w: 13, d: 27, t: 0.8, colour: "#1f6f3f", silk: (ctx) => { silkText(ctx, "HC-05", 6.5, 8, 1.6, { weight: "700" }); } }, mod).position.set(-6.5, 0, 13.5);
  chipSOIC(6, 6, 8, [0, 0.8, 4], mod);
  box(4, 1, 4, M.ic(), [0, 1.3, -4], mod);
  for (let i = 0; i < 6; i++) box(0.6, 0.05, 6, M.gold(), [-4 + i * 1.6, 0.85, -10], mod);
  smd("led", 4, 12, T, g, 0, 0xff3b30);
  tactSwitch([12.5, T, -12], g, 4, 0x222222);
  const pins = maleHeader(names.map((_, i) => [1.65 + i * 2.54, 1.6]), T, g, { bend: "front" });
  return finish(g, names.map((n, i) => ({ name: n === "RXD" ? "RXD" : n, at: pins[i], dir: [0, 0, 1] as V3, kind: "male" as const })));
}

// ---------------------------------------------------------------------------------------------
/** Analogue thumb joystick module (two potentiometers and a push switch). */
export function joystick(): PartModel {
  const g = new THREE.Group(); g.name = "Joystick";
  const names = ["GND", "VCC", "VRx", "VRy", "SW"];
  const holes = [{ x: 3, y: 3, r: 1.6 }, { x: 31, y: 3, r: 1.6 }, { x: 3, y: 23, r: 1.6 }, { x: 31, y: 23, r: 1.6 }];
  pcb({
    w: 34, d: 26, colour: "#1f1f24", corner: 1, holes,
    silk: (ctx) => { names.forEach((n, i) => silkText(ctx, n.replace("VCC", "+5V"), 33 - 3.2, 7.9 + i * 2.54, 0.95)); },
  }, g);
  const base = new THREE.Group(); base.position.set(14, T, -13); g.add(base);
  box(16, 8, 16, M.blackPlastic(), [0, 4, 0], base);
  box(16.4, 1, 16.4, M.steel(), [0, 7.5, 0], base);
  mesh(new THREE.SphereGeometry(6.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), M.blackPlastic(), [0, 8, 0], base);
  cyl(1.8, 9, M.blackPlastic(), [0, 13, 0], base);
  const cap = cyl(5.5, 5.5, M.plastic(0x232323, 0.8, "joycap"), [0, 19, 0], base, 32, 6.2);
  cap.name = "joystick-cap";
  for (const [dx, dz] of [[-9, 0], [0, 9]] as [number, number][]) { box(dx ? 2 : 10, 10, dz ? 2 : 10, M.plastic(0x2563c7, 0.5, "pot"), [dx * 1.1, 5, dz * 1.1], base); }
  const pins = maleHeader(names.map((_, i) => [32.4, 7.9 + i * 2.54]), T, g, { bend: "right" });
  return finish(g, [...names.map((n, i) => ({ name: n, at: pins[i], dir: [1, 0, 0] as V3, kind: "male" as const })), ...holeAnchors(holes)]);
}

// ---------------------------------------------------------------------------------------------
/** LM2596 step-down module set to 5 V (servo supply): inductor, regulator, trimmer, terminals. */
export function buckModule(): PartModel {
  const g = new THREE.Group(); g.name = "5 V supply";
  const holes = [{ x: 3, y: 3, r: 1.5 }, { x: 40, y: 18, r: 1.5 }];
  pcb({
    w: 43, d: 21, colour: "#1c4f9c", corner: 0.6, holes,
    silk: (ctx) => { silkText(ctx, "IN+", 3, 15, 1.1); silkText(ctx, "IN-", 3, 7, 1.1); silkText(ctx, "OUT+", 40, 9, 1.1); silkText(ctx, "OUT-", 40, 3, 1.1); silkText(ctx, "LM2596 · 5.0 V", 21.5, 18.6, 1.3, { weight: "700" }); },
  }, g);
  const ind = new THREE.Group(); ind.position.set(14, T, -10); g.add(ind);
  rbox(12, 7, 12, 1.5, M.nylon(), [0, 3.5, 0], ind);
  const coil = new THREE.Mesh(new THREE.TorusGeometry(3.5, 1.1, 12, 32), M.copper()); coil.rotation.x = Math.PI / 2; coil.position.y = 7.2; ind.add(coil);
  box(10, 4.4, 9, M.ic(), [27, T + 2.2, -12], g);
  electrolytic(4, 10, [6.5, T, -10], g); electrolytic(4, 10, [36.5, T, -10], g);
  const trim = new THREE.Group(); trim.position.set(27, T, -4.5); g.add(trim);
  box(9.5, 5, 4.8, M.plastic(0x2a5fd0, 0.45, "trim"), [0, 2.5, 0], trim);
  cyl(1.2, 1, M.brass(), [4.8, 2.5, 0], trim).rotation.z = Math.PI / 2;
  const inT = screwTerminal(2, 3.5, 11, T, g, { along: "y", facing: "left" });
  const outT = screwTerminal(2, 39.5, 6, T, g, { along: "y", facing: "right" });
  return finish(g, [
    { name: "IN+", at: inT.anchors[1], dir: inT.dir, kind: "terminal" }, { name: "IN−", at: inT.anchors[0], dir: inT.dir, kind: "terminal" },
    { name: "+", at: outT.anchors[1], dir: outT.dir, kind: "terminal" }, { name: "−", at: outT.anchors[0], dir: outT.dir, kind: "terminal" },
    ...holeAnchors(holes),
  ]);
}
