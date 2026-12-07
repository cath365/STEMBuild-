// Real machines for the Workshop's virtual printer: the bodies of the printers in the Design Studio
// (Bambu Lab A1 / A1 mini, Prusa MK4S, Creality Ender-3, Flashforge AD5X, enclosed core-XY machines,
// the large Elegoo OrangeStorm Giga), drawn as simple blocks in their real proportions and colours.
// The build volume is the manufacturer's; the frame around it is drawn to look like the machine, not
// measured from it.
//
// The moving parts follow the real kinematics, so the G-code drives them as it would on the machine:
// - bed-slinger: the head moves in X on an arm, the arm rises in Z, the bed slides in Y;
// - core-XY: the head moves in X and Y at the top, the bed drops one layer at a time;
// - flying gantry: the bed stays still, the head moves in X, the beam in Y, and the frame rises in Z.
//
// Coordinates are the scene's: Z up, millimetres, the bed's front-left corner at (0, 0), the front
// of the machine towards −Y, the head's origin at the nozzle tip.

import * as THREE from "three";
import type { PrinterProfile } from "@/lib/workshop/slicer";
import type { ComponentId } from "./printer-scene";

type Kit = {
  mesh: (geo: THREE.BufferGeometry, mat: THREE.Material, at?: [number, number, number], component?: ComponentId) => THREE.Mesh;
  fan: (size: number, component?: ComponentId) => { g: THREE.Group; rotor: THREE.Group };
  hi: boolean;
};

export type Motion = "bed-slinger" | "corexy" | "gantry";

export type RealBody = {
  motion: Motion;
  head: THREE.Group; bed: THREE.Group; gantry: THREE.Group; yCarriage: THREE.Group | null;
  heater: THREE.MeshStandardMaterial; bedGlow: THREE.MeshStandardMaterial;
  hotendFan: THREE.Object3D; partFan: THREE.Object3D; extruderGear: THREE.Object3D;
  screen: THREE.CanvasTexture; screenCanvas: HTMLCanvasElement; screenAt: THREE.Object3D;
  spoolAt: THREE.Object3D; spoolInlet: THREE.Vector3;
  /** Where the filament enters the head, from the nozzle tip. */
  inlet: THREE.Vector3;
  shroud: THREE.Object3D; base: THREE.Object3D;
  /** Lowest point of the machine (for the floor). */
  floorZ: number;
};

/** The components a learner can click on a real machine (the rest are drawn only on the learning printer). */
export const REAL_COMPONENTS: ComponentId[] = ["frame", "gantry", "hotend", "extruder", "fans", "bed", "screen", "spool"];

const SPOOL_COLOURS = ["#f5c518", "#d62828", "#1b1b1b", "#1e5fd8", "#f2f2f2", "#2a9d8f", "#f28c28", "#7b8a99"];

export function buildRealBody(printer: PrinterProfile, root: THREE.Group, kit: Kit, paths: THREE.Group, filamentColour: THREE.Color): RealBody {
  const real = printer.real!;
  const vx = printer.bed[0], vy = printer.bed[1], vz = printer.height;
  const BX = vx, BY = vy;
  const { mesh, hi } = kit;
  const mat = (color: string | number, o: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...o, metalness: Math.min(0.35, Number(o.metalness ?? 0.1)) });
  const box = (w: number, d: number, h: number, m: THREE.Material, at: [number, number, number], c: ComponentId = "frame") => mesh(new THREE.BoxGeometry(w, d, h), m, at, c);
  const cyl = (r: number, len: number, m: THREE.Material, axis: "x" | "y" | "z", at: [number, number, number], c: ComponentId = "frame") => {
    const g = new THREE.CylinderGeometry(r, r, len, hi ? 32 : 12);
    if (axis === "x") g.rotateZ(Math.PI / 2); else if (axis === "z") g.rotateX(Math.PI / 2);
    return mesh(g, m, at, c);
  };
  /** A beam between two points (frame extrusions and braces). */
  const rod = (a: [number, number, number], b: [number, number, number], r: number, m: THREE.Material) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const o = mesh(new THREE.BoxGeometry(r, A.distanceTo(B), r), m, [0, 0, 0], "frame");
    o.position.copy(A.clone().add(B).multiplyScalar(0.5));
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    return o;
  };
  /** A spool of filament turning about `axis`; the first one carries the filament loaded in the printer. */
  let spools = 0;
  const spool = (axis: "x" | "y", at: [number, number, number], scale = 1) => {
    const g = new THREE.Group(); g.userData.component = "spool";
    const active = spools++ === 0;
    const fil = cyl(78, 52, active ? new THREE.MeshStandardMaterial({ color: filamentColour, roughness: 0.45 }) : mat(SPOOL_COLOURS[spools % SPOOL_COLOURS.length], { roughness: 0.45 }), "y", [0, 0, 0], "spool");
    if (active) fil.userData.filament = true;
    g.add(fil, cyl(26, 62, mat("#9aa3ad", { metalness: 0.3 }), "y", [0, 0, 0], "spool"));
    for (const s of [-1, 1]) g.add(cyl(100, 4, mat("#15171a"), "y", [0, s * 30, 0], "spool"));
    if (axis === "x") g.rotation.z = Math.PI / 2;
    g.position.set(...at); g.scale.setScalar(scale);
    return g;
  };
  const tube = (pts: [number, number, number][], color = "#dfe6ee") => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 40, 2.2, 8), mat(color, { roughness: 0.3 }), [0, 0, 0], "spool");

  // The control screen shows the machine's live status (drawn by the scene on this canvas).
  const screenCanvas = document.createElement("canvas"); screenCanvas.width = 480; screenCanvas.height = 320;
  const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace;
  const screen = (w: number, h: number, at: [number, number, number], tilt = 0) => {
    const g = new THREE.Group(); g.userData.component = "screen";
    g.add(box(w, 6, h, mat("#15171a"), [0, 0, 0], "screen"));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.88, h * 0.84), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
    face.rotation.x = Math.PI / 2; face.position.y = -3.1; face.userData.component = "screen"; g.add(face);
    g.position.set(...at); g.rotation.x = tilt;
    return g;
  };

  // Print head: shell (removable cover), heater block, nozzle, hot-end fan on the front, part-cooling
  // blower at the side, extruder gear inside the top. Origin at the nozzle tip.
  const makeHead = (body: string, accent: string) => {
    const g = new THREE.Group(); g.userData.component = "hotend";
    const shroud = box(48, 44, 58, mat(body, { roughness: 0.45 }), [0, 0, 38], "hotend");
    shroud.userData.cover = true; g.add(shroud);
    const heater = mat("#c3c8cf", { metalness: 0.3, roughness: 0.35 }); heater.emissive = new THREE.Color("#000000");
    g.add(box(22, 16, 10, heater, [0, 0, 9], "hotend"));
    g.add(mesh(new THREE.CylinderGeometry(4, 4, 3, 6).rotateX(Math.PI / 2), mat("#c9a227", { metalness: 0.35, roughness: 0.3 }), [0, 0, 4.5], "hotend"));
    g.add(mesh(new THREE.ConeGeometry(3, 5, hi ? 16 : 8).rotateX(-Math.PI / 2).translate(0, 0, 2.5), mat("#c9a227", { metalness: 0.35, roughness: 0.3 }), [0, 0, 0], "hotend"));
    g.add(cyl(6, 30, mat("#c3c8cf", { metalness: 0.3 }), "z", [0, 0, 28], "hotend"));   // heat sink, seen with the cover off
    const fan = kit.fan(30); fan.g.rotation.x = Math.PI / 2; fan.g.position.set(0, -22.5, 40); g.add(fan.g);
    g.add(cyl(16, 2, mat(accent), "y", [0, -23, 40], "fans"));
    g.add(box(10, 34, 30, mat(accent), [-29, 0, 22], "fans"));
    const partFan = new THREE.Group(); partFan.position.set(-34.5, 0, 22);
    partFan.add(cyl(11, 1.2, mat("#3a3f46"), "x", [0, 0, 0], "fans"));
    for (let i = 0; i < 7; i++) { const b = box(1, 1.6, 9, mat("#4a5058"), [0, Math.cos(i * 0.9) * 6, Math.sin(i * 0.9) * 6], "fans"); b.rotation.x = i * 0.9; partFan.add(b); }
    g.add(partFan);
    const gear = new THREE.Group(); gear.position.set(0, 4, 54); gear.userData.component = "extruder";
    gear.add(cyl(5.5, 5, mat("#c9a227", { metalness: 0.35 }), "y", [0, 0, 0], "extruder"));
    for (let i = 0; i < 12; i++) { const t = box(1.2, 5, 1.4, mat("#c9a227", { metalness: 0.35 }), [Math.cos(i * Math.PI / 6) * 5.8, 0, Math.sin(i * Math.PI / 6) * 5.8], "extruder"); t.rotation.y = -i * Math.PI / 6; gear.add(t); }
    g.add(gear);
    return { g, shroud, heater, hotendFan: fan.rotor, partFan, gear };
  };

  const bed = new THREE.Group(); bed.userData.component = "bed"; root.add(bed);
  bed.add(paths);
  const bedGlow = mat("#1d1f22", { roughness: 0.85 }); bedGlow.emissive = new THREE.Color("#000000");
  const S = new THREE.Group(); root.add(S);   // the still frame, centred on the bed's middle
  S.position.set(BX / 2, 0, 0);
  const gantry = new THREE.Group(); gantry.userData.component = "gantry"; root.add(gantry);
  let yCarriage: THREE.Group | null = null;
  let head: ReturnType<typeof makeHead>;
  let base: THREE.Object3D, screenAt: THREE.Object3D, spoolAt: THREE.Object3D;
  let inletS: [number, number, number];
  let motion: Motion = "bed-slinger";
  let floorZ = -120;
  const style = real.body;

  if (style === "bambu-a1") {
    // Bambu Lab A1 / A1 mini: white base, one aluminium Z column on the right, an arm carrying the
    // head across, AMS lite spool rack on top of the column.
    const white = mat("#e8eaed", { roughness: 0.55 }), grey = mat("#b8bfc7"), alu = mat("#e3e8ed", { metalness: 0.35, roughness: 0.3 });
    const colX = vx / 2 + 70, colH = vz + 170;
    base = box(vx * 0.7, vy + 150, 46, white, [-10, 0, -54]); S.add(base);
    S.add(box(vx * 0.12, vy + 110, 6, mat("#2a2d31"), [-10, 0, -30]));
    S.add(box(110, vy * 0.9, 66, white, [colX, -vy * 0.05, -44]));
    S.add(screenAt = screen(70, 48, [colX - 5, -vy * 0.5 - 4, -40], -0.35));
    S.add(box(44, 44, colH, alu, [colX, 26, colH / 2 - 30]));
    S.add(box(56, 56, 36, grey, [colX, 26, colH - 26]));
    bed.add(box(vx + 6, vy + 6, 5, bedGlow, [BX / 2, BY / 2, -2.6], "bed"));
    gantry.add(box(vx + 150, 22, 24, alu, [BX / 2 + (colX - vx / 2 - 80) / 2, 26, 60], "gantry"));
    gantry.add(box(78, 58, 92, white, [BX / 2 + colX, 4, 66], "gantry"));
    gantry.add(box(26, 30, 40, mat("#2a2d31"), [BX / 2 - vx / 2 - 76, 26, 56], "gantry"));
    head = makeHead("#eef0f2", "#23262b"); gantry.add(head.g);
    if (real.colours > 1) {
      const top = colH - 8;
      S.add(box(28, 28, 110, grey, [colX, 26, top + 55]));
      const armLen = 4 * 72;
      S.add(box(armLen + 40, 18, 18, grey, [colX - armLen / 2 - 10, 26, top + 120]));
      for (let i = 0; i < 4; i++) S.add(spool("x", [colX - 50 - i * 72, 26, top + 120]));
      spoolAt = S.children[S.children.length - 4];
      inletS = [colX - 50, 26, top + 20];
    } else {
      S.add(spoolAt = spool("x", [colX, 110, colH - 60]));
      inletS = [colX, 80, colH - 140];
    }
    floorZ = -77;
  } else if (style === "prusa" || style === "ender") {
    // Prusa MK4S (orange parts) / Creality Ender-3 (black): two Z uprights joined at the top, the X
    // gantry rides up them, the bed slides in Y.
    const prusa = style === "prusa";
    const frame = mat("#202327", { metalness: 0.3 }), accent = mat(prusa ? "#f26b1d" : "#2b2f35"), alu = mat("#dde2e7", { metalness: 0.35, roughness: 0.35 });
    const ux = vx / 2 + 48, upH = vz + 130;
    base = box(vx + 110, vy + 120, 50, frame, [0, 0, -56]); S.add(base);
    for (const sx of [-1, 1]) S.add(box(40, 30, upH, frame, [sx * ux, 30, upH / 2 - 30]));
    S.add(box(ux * 2 + 40, 30, 30, frame, [0, 30, upH - 30]));
    S.add(screenAt = screen(80, 50, [vx / 2 - 30, -(vy + 120) / 2 - 4, -52], -0.25));
    bed.add(box(vx + 8, vy + 8, 6, bedGlow, [BX / 2, BY / 2, -3], "bed"));
    bedGlow.color.set(prusa ? "#3b3f2c" : "#1d1f22");
    gantry.add(box(ux * 2, 22, 22, alu, [BX / 2, 22, 58], "gantry"));
    for (const sx of [-1, 1]) gantry.add(box(64, 54, 56, accent, [BX / 2 + sx * ux, 30, 58], "gantry"));
    head = makeHead(prusa ? "#f26b1d" : "#2b2f35", "#15171a"); gantry.add(head.g);
    S.add(box(16, 16, 60, frame, [0, 60, upH + 10]));
    S.add(spoolAt = spool("x", [0, 60, upH + 80]));
    inletS = [0, 50, upH - 20];
    floorZ = -81;
  } else if (style === "ad5x" || style === "enclosed") {
    // Core-XY cube: the head flies in X and Y near the top, the bed drops one layer at a time.
    motion = "corexy";
    const enclosed = style === "enclosed";
    const shell = mat(printer.id.includes("x1c") ? "#16181b" : "#26292e", { metalness: 0.25 }), alu = mat("#dde2e7", { metalness: 0.35, roughness: 0.35 });
    const fx = vx / 2 + 45, fy = vy / 2 + 45, H = vz + 110, baseH = 70, topZ = H - 40, nozzleZ = topZ - 100;
    S.position.z = -nozzleZ;   // the nozzle works at z = 0; the frame stands below and around it
    base = box(fx * 2 + 20, fy * 2 + 20, baseH, shell, [0, 0, -baseH / 2 - 40]); S.add(base);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) S.add(box(28, 28, H + baseH, shell, [sx * fx, sy * fy, (H - baseH) / 2 - 40 + baseH / 2 - 35]));
    for (const sy of [-1, 1]) S.add(box(fx * 2, 26, 26, shell, [0, sy * fy, topZ]));
    for (const sx of [-1, 1]) S.add(box(26, fy * 2, 26, shell, [sx * fx, 0, topZ]));
    if (!enclosed) {
      // AD5X: front crossbar, touch screen on top, four-spool IFS rack on the right side.
      S.add(box(110, 30, 34, shell, [-fx + 70, -fy, topZ + 28]));   // screen mount on the front top bar, left
      S.add(screenAt = screen(110, 68, [-fx + 70, -fy - 12, topZ + 70], -0.3));
      const rx = fx + 70;
      S.add(box(14, fy * 1.5, H * 0.85, shell, [fx + 18, 0, H * 0.4 - 40]));
      let first: THREE.Object3D | null = null;
      for (const zz of [H * 0.2 - 10, H * 0.62 - 10]) for (const yy of [-fy * 0.42, fy * 0.42]) { const sp = spool("x", [rx, yy, zz]); first ??= sp; S.add(sp); }
      spoolAt = first!;
      S.add(box(70, 90, 70, mat("#c5cad0"), [rx, fy * 0.42, H * 0.62 + 100], "spool"));
      S.add(tube([[rx, fy * 0.42 - 30, H * 0.62 + 135], [rx - 40, 0, topZ + 160], [0, 0, topZ + 150]], "#8fd3f4"));
      inletS = [0, 0, topZ + 150];
    } else {
      // P1S / X1 Carbon / K2 Plus: closed box with a glass door and lid, multi-spool box on top.
      const glass = mat("#8fa6bd", { transparent: true, opacity: 0.16, roughness: 0.05, depthWrite: false });
      const tint = mat("#1c1f24", { transparent: true, opacity: 0.55, depthWrite: false });
      S.add(box(fx * 2, 6, H + 35, tint, [0, fy + 14, (H - 75) / 2]));
      for (const sx of [-1, 1]) S.add(box(6, fy * 2, H + 35, sx < 0 ? tint : glass, [sx * (fx + 14), 0, (H - 75) / 2]));
      S.add(box(fx * 2, 6, H + 35, glass, [0, -fy - 14, (H - 75) / 2]));
      S.add(box(fx * 2 + 30, fy * 2 + 30, 6, glass, [0, 0, topZ + 16]));
      S.add(screenAt = screen(90, 56, [-fx + 60, -fy - 18, -60]));
      const amsW = Math.min(fx * 2, 400), amsZ = topZ + 90;
      S.add(box(amsW, 190, 120, mat(real.brand === "Creality" ? "#d8dde2" : "#2b2e33"), [0, 0, amsZ], "spool"));
      S.add(box(amsW - 10, 180, 4, glass, [0, 0, amsZ + 62], "spool"));
      let first: THREE.Object3D | null = null;
      for (let i = 0; i < 4; i++) { const sp = spool("y", [-amsW / 2 + amsW / 8 + (i * amsW) / 4, 0, amsZ + 40], 0.42); first ??= sp; S.add(sp); }
      spoolAt = first!;
      inletS = [0, 0, topZ + 10];
    }
    // Bed with its lift arms; Z rods at the back; X/Y rails at the top.
    bed.add(box(vx + 10, vy + 10, 8, bedGlow, [BX / 2, BY / 2, -4], "bed"));
    bedGlow.color.set("#7a5c3a");
    for (const sx of [-1, 1]) bed.add(box(14, vy * 0.6, 10, alu, [BX / 2 + sx * (vx / 2 + 12), BY / 2, -10], "bed"));
    for (const sx of [-1, 1]) S.add(box(10, 10, H + 30, alu, [sx * (fx - 30), fy - 30, H / 2 - 50], "gantry"));
    for (const sx of [-1, 1]) S.add(box(16, fy * 2 - 30, 16, alu, [sx * (fx - 22), 0, topZ - 40], "gantry"));
    yCarriage = new THREE.Group(); yCarriage.userData.component = "gantry"; root.add(yCarriage);
    yCarriage.add(box(fx * 2 - 40, 20, 20, alu, [BX / 2, 28, topZ - 40 - nozzleZ], "gantry"));
    head = makeHead(enclosed && real.brand === "Bambu Lab" ? "#2b2e33" : "#e3e6ea", "#15171a"); yCarriage.add(head.g);
    floorZ = -nozzleZ - baseH - 40;
  } else {
    // Elegoo OrangeStorm Giga: silver aluminium frame with cross braces on castors, control box at the
    // top front; the bed stays still and the whole gantry climbs.
    motion = "gantry";
    const alu = mat("#e6eaee", { metalness: 0.35, roughness: 0.32 }), dark = mat("#23262b");
    const fx = vx / 2 + 80, fy = vy / 2 + 80, z0 = -160, z1 = vz + 160, e = 40;
    const corners: [number, number][] = [[-fx, -fy], [fx, -fy], [fx, fy], [-fx, fy]];
    for (const [cx, cy] of corners) { S.add(rod([cx, cy, z0], [cx, cy, z1], e, alu)); S.add(cyl(22, 18, dark, "x", [cx, cy, z0 - 30])); }
    for (const zz of [z0, -24, z1, z1 - 120]) for (let i = 0; i < 4; i++) S.add(rod([corners[i][0], corners[i][1], zz], [corners[(i + 1) % 4][0], corners[(i + 1) % 4][1], zz], e * 0.8, alu));
    for (const sx of [-1, 1]) { S.add(rod([sx * fx, -fy, -24], [sx * fx, fy, z1 - 120], 18, alu)); S.add(rod([sx * fx, fy, -24], [sx * fx, -fy, z1 - 120], 18, alu)); }
    S.add(rod([-fx, fy, -24], [fx, fy, z1 - 120], 18, alu)); S.add(rod([fx, fy, -24], [-fx, fy, z1 - 120], 18, alu));
    base = box(240, 40, 150, mat("#f1f3f5"), [fx * 0.35, -fy - 10, z1 - 60]); S.add(base);
    S.add(screenAt = screen(110, 70, [fx * 0.35 - 40, -fy - 34, z1 - 50]));
    bed.add(box(vx + 20, vy + 20, 10, bedGlow, [BX / 2, BY / 2, -5], "bed"));
    bedGlow.color.set("#eef1f4");
    for (const sx of [-1, 1]) gantry.add(box(30, fy * 2, 30, alu, [BX / 2 + sx * (fx - 40), 0, 90], "gantry"));
    yCarriage = new THREE.Group(); yCarriage.userData.component = "gantry"; gantry.add(yCarriage);
    yCarriage.add(box(fx * 2 - 60, 34, 34, alu, [BX / 2, 30, 90], "gantry"));
    head = makeHead("#2b2e33", "#15171a"); yCarriage.add(head.g);
    S.add(spoolAt = spool("x", [fx + 160, -fy * 0.3, 60], 1.4));
    inletS = [fx + 120, -fy * 0.3, 240];
    floorZ = z0 - 52;
  }
  if (motion !== "bed-slinger") bed.position.y = -BY / 2;

  return {
    motion, head: head.g, bed, gantry, yCarriage,
    heater: head.heater, bedGlow, hotendFan: head.hotendFan, partFan: head.partFan, extruderGear: head.gear,
    screen: screenTex, screenCanvas, screenAt, spoolAt,
    spoolInlet: new THREE.Vector3(inletS[0] + S.position.x, inletS[1] + S.position.y, inletS[2] + S.position.z),
    inlet: new THREE.Vector3(0, 0, 67),
    shroud: head.shroud, base, floorZ,
  };
}
