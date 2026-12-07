// Mechanical kit parts in millimetres: TT gear motor, wheel, ball caster, acrylic chassis plate,
// acrylic motor bracket, 4 × AA battery holder and SG90 micro servo.

import * as THREE from "three";
import { M, box, cyl, finish, mesh, rbox, topText, type Anchor, type PartModel, type V3 } from "./kit";

// ---------------------------------------------------------------------------------------------
/** "TT" yellow gear motor. Output shaft on the origin along Z (both sides); gearbox along +X; base at y = 0. */
export const TT = { shaftY: 0, length: 70, width: 18.8, height: 22.5, holes: [{ x: 21, y: -2 }, { x: 38.5, y: -2 }], shaftLen: 8.6, lugX: -10.5 };
export function ttMotor(o: { leads?: boolean } = {}): PartModel {
  const g = new THREE.Group(); g.name = "TT gear motor";
  const yellow = M.plastic(0xf2be1a, 0.55, "tt");
  const H = TT.height, W = TT.width;
  // Gearbox: rounded body with the shaft boss at the front end.
  rbox(48, H, W, 1.6, yellow, [14, 0, 0], g);
  const boss = cyl(H / 2, W, yellow, [-10, 0, 0], g, 40); boss.rotation.x = Math.PI / 2;
  // Mounting lug at the far front, and two through holes for M3 bolts.
  rbox(6, 6, W * 0.55, 0.8, yellow, [-20, -H / 2 + 6, 0], g);
  for (const h of TT.holes) { const hole = cyl(1.65, W + 0.2, M.hole(), [h.x, h.y, 0], g, 20); hole.rotation.x = Math.PI / 2; }
  // Clips and screw bosses moulded into the box.
  for (const x of [3, 25]) { const s = cyl(1.6, 0.4, M.steel(), [x, 6.5, W / 2 + 0.2], g, 16); s.rotation.x = Math.PI / 2; }
  topText("3-6V DC  1:48", 18, 4, [16, H / 2 + 0.02, 0], g, "#7a5c00");
  // Motor can (flattened cylinder), end cap, brass tabs.
  const can = new THREE.Group(); can.position.set(38, 0, 0); g.add(can);
  const body = cyl(10, 25, M.aluminium(), [12.5, 0, 0], can, 48); body.rotation.z = Math.PI / 2; body.scale.set(1, 1, 0.76);
  const cap = cyl(9, 3.2, M.plastic(0x1d1d1f, 0.6, "cap"), [26.6, 0, 0], can, 48); cap.rotation.z = Math.PI / 2; cap.scale.set(1, 1, 0.76);
  const bearing = cyl(2.6, 1.2, M.brass(), [28.6, 0, 0], can, 24); bearing.rotation.z = Math.PI / 2;
  const tabs: V3[] = [];
  for (const z of [-5, 5]) { box(0.5, 4.5, 2.6, M.brass(), [64.6, 6.5, z], g); tabs.push([64.8, 8.6, z]); }
  // Double-flat output shaft (yellow plastic) on both sides.
  for (const s of [-1, 1]) {
    const shaft = new THREE.Group(); shaft.position.set(0, 0, s * (W / 2 + TT.shaftLen / 2)); g.add(shaft);
    const c = cyl(2.7, TT.shaftLen, M.plastic(0xf8d24a, 0.45, "shaft"), [0, 0, 0], shaft, 24); c.rotation.x = Math.PI / 2;
    for (const dy of [-1, 1]) box(5.6, 0.9, TT.shaftLen + 0.02, yellow, [0, dy * 2.25, 0], shaft);
  }
  g.position.y = 0;
  // Move so the base sits on y = 0 (shaft height = H/2).
  const holder = new THREE.Group(); holder.add(g); g.position.y = H / 2;
  const anchors: Anchor[] = [
    { name: "+", at: [tabs[1][0], tabs[1][1] + H / 2, tabs[1][2]], dir: [1, 0, 0], kind: "tab" },
    { name: "−", at: [tabs[0][0], tabs[0][1] + H / 2, tabs[0][2]], dir: [1, 0, 0], kind: "tab" },
    { name: "shaftL", at: [0, H / 2, -(W / 2 + TT.shaftLen)], dir: [0, 0, -1], kind: "shaft" },
    { name: "shaftR", at: [0, H / 2, W / 2 + TT.shaftLen], dir: [0, 0, 1], kind: "shaft" },
    ...TT.holes.map((h, i) => ({ name: `bolt${i + 1}`, at: [h.x, h.y + H / 2, 0] as V3, dir: [0, 0, 1] as V3, kind: "hole" as const })),
  ];
  if (o.leads) { /* leads are drawn by the wiring layer so they follow the real route */ }
  holder.name = g.name;
  return finish(holder, anchors);
}

// ---------------------------------------------------------------------------------------------
/** 65 mm robot wheel: rubber tyre with tread blocks on a yellow hub with a double-flat bore. Axis along Z. */
export function wheel(): PartModel {
  const g = new THREE.Group(); g.name = "Wheel";
  const R = 32.5, W = 26;
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(R - 6.6, 5.5, 20, 72), M.rubber());
  tyre.scale.set(1, 1, W / 11); g.add(tyre);
  // Tread blocks around the tyre.
  const tread = new THREE.BoxGeometry(3.2, 2.2, W * 0.86);
  const n = 36;
  const blocks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const t = tread.clone();
    t.rotateZ(a + Math.PI / 2); t.translate(Math.cos(a) * (R - 1.1), Math.sin(a) * (R - 1.1), 0);
    blocks.push(t);
  }
  for (const b of blocks) mesh(b, M.rubber(), [0, 0, 0], g);
  // Hub: rim, six spokes, centre boss with the D bore.
  const hubM = M.plastic(0xf2be1a, 0.5, "hub");
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R - 10.5, R - 10.5, W - 4, 48, 1, true), hubM); rim.rotation.x = Math.PI / 2; g.add(rim);
  const disc = cyl(R - 10.5, 2.2, hubM, [0, 0, 0], g, 48); disc.rotation.x = Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const hole = cyl(4.2, 2.4, M.hole(), [Math.cos(a) * 13, Math.sin(a) * 13, 0], g, 24); hole.rotation.x = Math.PI / 2;
  }
  // The hub boss sits towards the inner face so the motor shaft goes fully in.
  const bossM = cyl(5.2, 10, hubM, [0, 0, -8], g, 32); bossM.rotation.x = Math.PI / 2;
  box(5.6, 3.8, 10.2, M.hole(), [0, 0, -8], g);
  const screw = cyl(1.6, 1, M.steel(), [0, 0, 4.7], g, 16); screw.rotation.x = Math.PI / 2;
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  return finish(g, [{ name: "bore", at: [0, 0, -13], dir: [0, 0, -1], kind: "shaft" }]);
}

// ---------------------------------------------------------------------------------------------
/** Steel ball caster (Ø15 mm ball) with a two-hole flange; the flange top is at y = height. */
export function ballCaster(height = 25): PartModel {
  const g = new THREE.Group(); g.name = "Ball caster";
  const flange = new THREE.Shape();
  flange.absarc(-12, 0, 5, Math.PI / 2, -Math.PI / 2, false); flange.absarc(12, 0, 5, -Math.PI / 2, Math.PI / 2, false);
  for (const x of [-12, 12]) { const p = new THREE.Path(); p.absarc(x, 0, 1.65, 0, Math.PI * 2, true); flange.holes.push(p); }
  const fg = new THREE.ExtrudeGeometry(flange, { depth: 2, bevelEnabled: false, curveSegments: 24 }); fg.rotateX(-Math.PI / 2);
  mesh(fg, M.darkSteel(), [0, height - 2, 0], g);
  cyl(8.5, height - 9, M.darkSteel(), [0, (height - 9) / 2 + 7.5, 0], g, 40, 8);
  mesh(new THREE.SphereGeometry(7.5, 40, 24), M.steel(), [0, 7.5, 0], g);
  return finish(g, [
    { name: "hole1", at: [-12, height - 2, 0], dir: [0, -1, 0], kind: "hole" }, { name: "hole2", at: [12, height - 2, 0], dir: [0, -1, 0], kind: "hole" },
  ]);
}

// ---------------------------------------------------------------------------------------------
export type PlateHole = { x: number; z: number; r: number; label?: string };
export type PlateSlot = { x: number; z: number; w: number; d: number };
/** 3 mm clear acrylic chassis plate, centred on the origin, top face at y = 3. Length along Z (front = −Z). */
export function chassisPlate(o: { width: number; length: number; holes: PlateHole[]; slots?: PlateSlot[]; cutouts?: PlateSlot[] }): PartModel {
  const g = new THREE.Group(); g.name = "Chassis plate";
  const { width: w, length: l } = o, r = 18;
  const s = new THREE.Shape();
  // Rounded rectangle with a bevelled nose.
  s.moveTo(-w / 2 + r, -l / 2); s.lineTo(w / 2 - r, -l / 2); s.quadraticCurveTo(w / 2, -l / 2, w / 2, -l / 2 + r);
  s.lineTo(w / 2, l / 2 - r); s.quadraticCurveTo(w / 2, l / 2, w / 2 - r, l / 2); s.lineTo(-w / 2 + r, l / 2);
  s.quadraticCurveTo(-w / 2, l / 2, -w / 2, l / 2 - r); s.lineTo(-w / 2, -l / 2 + r); s.quadraticCurveTo(-w / 2, -l / 2, -w / 2 + r, -l / 2);
  for (const h of o.holes) { const p = new THREE.Path(); p.absarc(h.x, -h.z, h.r, 0, Math.PI * 2, true); s.holes.push(p); }
  for (const sl of [...(o.slots ?? []), ...(o.cutouts ?? [])]) {
    const p = new THREE.Path(), x0 = sl.x - sl.w / 2, y0 = -sl.z - sl.d / 2, rr = Math.min(sl.w, sl.d) / 2 * 0.98;
    p.moveTo(x0 + rr, y0); p.lineTo(x0 + sl.w - rr, y0); p.absarc(x0 + sl.w - rr, y0 + rr, rr, -Math.PI / 2, 0, false);
    p.lineTo(x0 + sl.w, y0 + sl.d - rr); p.absarc(x0 + sl.w - rr, y0 + sl.d - rr, rr, 0, Math.PI / 2, false);
    p.lineTo(x0 + rr, y0 + sl.d); p.absarc(x0 + rr, y0 + sl.d - rr, rr, Math.PI / 2, Math.PI, false);
    p.lineTo(x0, y0 + rr); p.absarc(x0 + rr, y0 + rr, rr, Math.PI, Math.PI * 1.5, false);
    s.holes.push(p);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false, curveSegments: 20 });
  geo.rotateX(-Math.PI / 2);
  const plate = mesh(geo, [M.acrylic(), M.acrylicEdge()], [0, 0, 0], g);
  plate.castShadow = false;   // clear acrylic: its shadow is drawn faintly below
  plate.renderOrder = 2;
  const anchors: Anchor[] = o.holes.map((h, i) => ({ name: h.label ?? `hole${i + 1}`, at: [h.x, 3, h.z], dir: [0, 1, 0], kind: "hole" }));
  return finish(g, anchors);
}

/** Clear acrylic T-bracket that holds a TT motor under the chassis; tab goes up through a plate slot. */
export function motorBracket(): PartModel {
  const g = new THREE.Group(); g.name = "Motor bracket";
  const s = new THREE.Shape();
  s.moveTo(-4, 0); s.lineTo(46, 0); s.lineTo(46, TT.height); s.lineTo(30, TT.height); s.lineTo(30, TT.height + 3); s.lineTo(14, TT.height + 3); s.lineTo(14, TT.height); s.lineTo(-4, TT.height); s.lineTo(-4, 0);
  for (const h of TT.holes) { const p = new THREE.Path(); p.absarc(h.x, h.y + TT.height / 2, 1.65, 0, Math.PI * 2, true); s.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false, curveSegments: 16 });
  geo.translate(0, 0, -1.5);
  const m = mesh(geo, [M.acrylic(), M.acrylicEdge()], [0, 0, 0], g); m.renderOrder = 2;
  return finish(g, TT.holes.map((h, i) => ({ name: `bolt${i + 1}`, at: [h.x, h.y + TT.height / 2, 1.5] as V3, dir: [0, 0, 1] as V3, kind: "hole" as const })));
}

// ---------------------------------------------------------------------------------------------
/** 4 × AA battery holder with cells, springs, an on/off slide switch and red/black leads (open top). */
export function batteryHolder(): PartModel {
  const g = new THREE.Group(); g.name = "4 × AA battery holder";
  const L = 62, W = 58, H = 15.5;
  const shell = M.blackPlastic();
  box(L, 1.5, W, shell, [0, 0.75, 0], g);
  for (const s of [-1, 1]) { box(L, H, 1.5, shell, [0, H / 2, s * (W / 2 - 0.75)], g); box(1.5, H, W, shell, [s * (L / 2 - 0.75), H / 2, 0], g); }
  for (let i = 1; i < 4; i++) box(L - 6, 5, 0.8, shell, [0, 2.5 + 1.5, -W / 2 + i * (W / 4)], g);
  // Cells: blue wrap with a printed band, nickel ends.
  const wrap = M.plastic(0x1e4fa8, 0.35, "aa");
  for (let i = 0; i < 4; i++) {
    const z = -W / 2 + (i + 0.5) * (W / 4), flip = i % 2 ? 1 : -1;
    const cell = new THREE.Group(); cell.position.set(0, 7.6, z); cell.rotation.z = Math.PI / 2; g.add(cell);
    cyl(7, 48, wrap, [0, 0, 0], cell, 40);
    cyl(7.02, 9, M.plastic(0xd9dde2, 0.3, "band"), [0, flip * 12, 0], cell, 40);
    cyl(6.6, 0.6, M.steel(), [0, flip * -24.3, 0], cell, 40);
    cyl(2.6, 1.4, M.steel(), [0, flip * 24.6, 0], cell, 24);
    topText("1.5V  AA", 16, 4.2, [7.05, 0, 0], cell, "#ffffff")?.rotation.set(0, Math.PI / 2, Math.PI / 2);
    // Spring at the negative end.
    const spring = new THREE.Mesh(new THREE.TorusGeometry(3, 0.35, 6, 20), M.steel());
    spring.position.set(flip * -27.4, 7.6, z); spring.rotation.y = Math.PI / 2; g.add(spring);
  }
  // Slide switch on the end wall, and the lead exit.
  const sw = new THREE.Group(); sw.position.set(-L / 2 - 0.2, 9, 12); g.add(sw);
  box(1.4, 6, 12, shell, [-0.7, 0, 0], sw);
  const knob = box(2.4, 3.2, 4, M.plastic(0x2a2a2c, 0.6, "sw"), [-1.6, 0, 2.6], sw); knob.name = "power-switch";
  topText("ON", 4, 2.5, [-1.45, 2.5, -3], sw, "#ffffff")?.rotation.set(0, -Math.PI / 2, 0);
  const anchors: Anchor[] = [
    { name: "+", at: [-L / 2 - 1, 4, -6], dir: [-1, 0, 0], kind: "lead" },
    { name: "−", at: [-L / 2 - 1, 4, -10], dir: [-1, 0, 0], kind: "lead" },
    { name: "hole1", at: [-15, 1.5, 0], dir: [0, -1, 0], kind: "hole" }, { name: "hole2", at: [15, 1.5, 0], dir: [0, -1, 0], kind: "hole" },
  ];
  return finish(g, anchors);
}

// ---------------------------------------------------------------------------------------------
/** SG90 micro servo (translucent blue) with a white single-arm horn and 3-wire lead. */
export function servoSG90(): PartModel {
  const g = new THREE.Group(); g.name = "SG90 servo";
  const blue = new THREE.MeshPhysicalMaterial({ color: 0x1d4bb0, roughness: 0.22, transparent: true, opacity: 0.88, clearcoat: 0.7 });
  box(22.5, 22.7, 12, blue, [0, 11.35, 0], g);
  // Mounting tabs with holes.
  box(32.5, 2.5, 12, blue, [0, 15.9, 0], g);
  for (const s of [-1, 1]) { const h = cyl(1, 2.6, M.hole(), [s * 13.9, 15.9, 0], g, 16); void h; }
  cyl(5.9, 4, blue, [-5.4, 24.7, 0], g, 32);
  cyl(2.6, 3, blue, [1.8, 23.9, 0], g, 24);
  const out = cyl(2.4, 3.2, M.white(), [-5.4, 28.3, 0], g, 24); out.name = "servo-output";
  const horn = new THREE.Group(); horn.position.set(-5.4, 30.4, 0); horn.name = "servo-horn"; g.add(horn);
  cyl(3.6, 1.6, M.white(), [0, 0, 0], horn, 24);
  const arm = new THREE.Shape(); arm.absarc(0, 0, 3.6, Math.PI / 2, -Math.PI / 2, true); arm.lineTo(17, -1.8); arm.absarc(17, 0, 1.8, -Math.PI / 2, Math.PI / 2, false); arm.lineTo(0, 3.6);
  const ag = new THREE.ExtrudeGeometry(arm, { depth: 1.6, bevelEnabled: false }); ag.rotateX(-Math.PI / 2); ag.translate(0, -0.8, 0);
  mesh(ag, M.white(), [0, 0, 0], horn);
  topText("SG90  9g", 14, 4, [0, 22.71, 0], g, "#e7eefc");
  return finish(g, [
    { name: "SIG", at: [11.5, 4, -1.3], dir: [1, 0, 0], kind: "lead" }, { name: "+", at: [11.5, 4, 0], dir: [1, 0, 0], kind: "lead" }, { name: "−", at: [11.5, 4, 1.3], dir: [1, 0, 0], kind: "lead" },
    { name: "horn", at: [-5.4, 31.2, 0], dir: [0, 1, 0], kind: "shaft" },
    { name: "hole1", at: [-13.9, 17.15, 0], dir: [0, 1, 0], kind: "hole" }, { name: "hole2", at: [13.9, 17.15, 0], dir: [0, 1, 0], kind: "hole" },
  ]);
}

// ---------------------------------------------------------------------------------------------
/** Black plastic bracket that holds an HC-SR04 upright at the front of a chassis. Origin: the
 *  sensor's mounting origin; base on y = 0, upright in front (−z) with holes for the transducers. */
export function sonarBracket(): PartModel {
  const g = new THREE.Group(); g.name = "Sensor bracket";
  const black = M.plastic(0x1c1c1e, 0.6, "bracket");
  const up = new THREE.Shape();
  up.moveTo(-1, 0); up.lineTo(46, 0); up.lineTo(46, 24); up.lineTo(-1, 24); up.lineTo(-1, 0);
  for (const x of [9.5, 35.5]) { const p = new THREE.Path(); p.absarc(x, 13.5, 8.4, 0, Math.PI * 2, true); up.holes.push(p); }
  const ug = new THREE.ExtrudeGeometry(up, { depth: 2.5, bevelEnabled: false, curveSegments: 32 });
  mesh(ug, black, [0, 0, -4.1], g);
  const base = new THREE.Shape();
  base.moveTo(-1, -4.1); base.lineTo(46, -4.1); base.lineTo(46, 10); base.lineTo(-1, 10); base.lineTo(-1, -4.1);
  for (const x of [12.5, 32.5]) { const p = new THREE.Path(); p.absarc(x, 4, 1.65, 0, Math.PI * 2, true); base.holes.push(p); }
  const bg = new THREE.ExtrudeGeometry(base, { depth: 2.5, bevelEnabled: false, curveSegments: 16 });
  bg.rotateX(Math.PI / 2); bg.translate(0, 2.5, 0);
  mesh(bg, black, [0, 0, 0], g);
  return finish(g, [{ name: "hole1", at: [12.5, 2.5, 4], dir: [0, 1, 0], kind: "hole" }, { name: "hole2", at: [32.5, 2.5, 4], dir: [0, 1, 0], kind: "hole" }]);
}

// ---------------------------------------------------------------------------------------------
// Robotic arm parts: clear acrylic like the chassis, with M3 holes at the joints.
/** Round turntable that screws onto the base servo's horn. Bottom on y = 0. */
export function turntable(): PartModel {
  const g = new THREE.Group(); g.name = "Turntable";
  const s = new THREE.Shape(); s.absarc(0, 0, 25, 0, Math.PI * 2, false);
  for (const [x, y, r] of [[0, 0, 1.1], [-8, 0, 1.65], [8, 0, 1.65]] as [number, number, number][]) { const p = new THREE.Path(); p.absarc(x, y, r, 0, Math.PI * 2, true); s.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false, curveSegments: 48 }); geo.rotateX(-Math.PI / 2);
  mesh(geo, [M.acrylic(), M.acrylicEdge()], [0, 0, 0], g).renderOrder = 2;
  return finish(g, []);
}
/** A flat acrylic arm link, 12 mm wide and 3 mm thick, running along +Y from the origin; thickness along X. */
export function armLink(length: number): PartModel {
  const g = new THREE.Group(); g.name = `Arm link ${length} mm`;
  const s = new THREE.Shape();
  s.absarc(0, 0, 6, Math.PI, 0, false); s.lineTo(6, length); s.absarc(0, length, 6, 0, Math.PI, false); s.lineTo(-6, 0);
  for (const y of [0, length]) { const p = new THREE.Path(); p.absarc(0, y, 1.65, 0, Math.PI * 2, true); s.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false, curveSegments: 24 });
  geo.rotateY(Math.PI / 2);   // shape in the ZY plane, 3 mm along +X
  mesh(geo, [M.acrylic(), M.acrylicEdge()], [0, 0, 0], g).renderOrder = 2;
  return finish(g, []);
}
/** Black cradle the shoulder servo lies in, on top of the turntable. */
export function servoCradle(): PartModel {
  const g = new THREE.Group(); g.name = "Servo cradle";
  const black = M.plastic(0x1c1c1e, 0.6, "bracket");
  box(22.7, 2.5, 14, black, [0, 1.25, 0], g);
  for (const s of [-1, 1]) box(22.7, 7, 1.6, black, [0, 3.5, s * 7.8], g);
  return finish(g, []);
}
/** One gripper jaw: an acrylic finger running along +Y. */
export function jaw(): PartModel {
  const g = new THREE.Group(); g.name = "Gripper jaw";
  const s = new THREE.Shape(); s.moveTo(-4, 0); s.lineTo(4, 0); s.lineTo(2.5, 40); s.lineTo(-2.5, 40); s.lineTo(-4, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }); geo.rotateY(Math.PI / 2);
  mesh(geo, [M.acrylic(), M.acrylicEdge()], [0, 0, 0], g).renderOrder = 2;
  return finish(g, []);
}
