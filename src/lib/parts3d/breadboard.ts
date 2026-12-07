// A real solderless breadboard (white ABS, 2.54 mm tie points, red/blue power rails, printed row
// letters and column numbers, centre channel) with an Arduino Uno beside it, and the parts a learner
// placed hole by hole: a 5 mm LED, a 330 Ω resistor and Dupont jumper wires. Millimetres, Y up.

import * as THREE from "three";
import { holes, type BreadboardDocument } from "../breadboard-workshop";
import { arduinoUno } from "./boards";
import { M, box, cyl, finish, mesh, type PartModel, type V3 } from "./kit";
import { cable } from "./wires";

const K = 2.54 / 25;                  // the editor's pixels → millimetres (25 px per hole pitch)
const TOP = 8.5;                      // breadboard top surface
const X0 = 200, Y0 = 238;             // editor point at the board's centre
const BOARD = { minX: -6, maxX: 19 * 2.54 + 6, minZ: (62 - Y0) * K - 6, maxZ: (413 - Y0) * K + 6 };

/** Where an editor hole id ends up on the 3D board (top of the hole). */
export function holePoint(id: string, uno?: PartModel, unoAt?: V3): V3 {
  if (id.startsWith("UNO:") && uno && unoAt) {
    const pin = id.slice(4);
    const a = uno.anchors.find((x) => x.name === pin)!;
    return [a.at[0] + unoAt[0], a.at[1] + unoAt[1], a.at[2] + unoAt[2]];
  }
  const h = holes.find((x) => x.id === id)!;
  return [(h.x - X0) * K, TOP, (h.y - Y0) * K];
}

function boardTop(): THREE.Texture {
  const w = BOARD.maxX - BOARD.minX, d = BOARD.maxZ - BOARD.minZ, PX = 16;
  if (typeof document === "undefined") return new THREE.Texture();
  const c = document.createElement("canvas"); c.width = Math.ceil(w * PX); c.height = Math.ceil(d * PX);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f3f2ee"; ctx.fillRect(0, 0, c.width, c.height);
  const at = (x: number, z: number) => [(x - BOARD.minX) * PX, (z - BOARD.minZ) * PX];
  // Rail stripes: red (+) above, blue (−) below each pair of rail rows.
  const zP = (62 - Y0) * K, zN = (93 - Y0) * K;
  for (const [z, col] of [[zP - 2.2, "#d42a2a"], [zN + 2.2, "#1d5fc4"]] as [number, string][]) {
    const [x0, y] = at(BOARD.minX + 2, z), [x1] = at(BOARD.maxX - 2, z);
    ctx.fillStyle = col; ctx.fillRect(x0, y - 0.25 * PX, x1 - x0, 0.5 * PX);
  }
  // Holes: dark square openings.
  ctx.fillStyle = "#2b2b2b";
  for (const h of holes) {
    if (h.id.startsWith("UNO:")) continue;
    const [x, y] = at((h.x - X0) * K, (h.y - Y0) * K);
    ctx.fillRect(x - 0.5 * PX, y - 0.5 * PX, PX, PX);
  }
  // Labels: column numbers every 5, row letters at both ends; + and − beside the rails.
  ctx.fillStyle = "#8a8a8a"; ctx.font = `600 ${1.4 * PX}px Arial, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let col = 1; col <= 20; col++) if (col === 1 || col % 5 === 0) { const [x, y] = at((col - 1) * 2.54, (149 - Y0) * K - 2.6); ctx.fillText(String(col), x, y); }
  for (const r of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]) {
    const h = holes.find((x) => x.id === `${r}1`)!;
    for (const x of [-3, 19 * 2.54 + 3]) { const [px, py] = at(x, (h.y - Y0) * K); ctx.fillText(r, px, py); }
  }
  ctx.fillStyle = "#d42a2a"; { const [x, y] = at(-3, zP); ctx.fillText("+", x, y); }
  ctx.fillStyle = "#1d5fc4"; { const [x, y] = at(-3, zN); ctx.fillText("−", x, y); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

/** Bent wire leads from a hole up to a body point. */
function lead(from: V3, to: V3, g: THREE.Group, r = 0.25) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const knee = new THREE.Vector3(a.x, Math.max(a.y + 2.5, b.y - 1.5), a.z);
  const curve = new THREE.CatmullRomCurve3([a.clone().add(new THREE.Vector3(0, -2, 0)), a, knee, b]);
  mesh(new THREE.TubeGeometry(curve, 16, r, 8, false), M.tin(), [0, 0, 0], g);
}

/** The whole bench: breadboard, Uno and the learner's parts. `ledOn` lights the LED. */
export function breadboardBench(doc: BreadboardDocument, ledOn: boolean): PartModel {
  const g = new THREE.Group(); g.name = "Breadboard bench";
  // Board body with the printed top.
  const w = BOARD.maxX - BOARD.minX, d = BOARD.maxZ - BOARD.minZ;
  const body = box(w, TOP, d, M.white(), [(BOARD.minX + BOARD.maxX) / 2, TOP / 2, (BOARD.minZ + BOARD.maxZ) / 2], g);
  body.castShadow = true;
  const top = mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: boardTop(), roughness: 0.55 }), [(BOARD.minX + BOARD.maxX) / 2, TOP + 0.02, (BOARD.minZ + BOARD.maxZ) / 2], g);
  top.rotation.x = -Math.PI / 2;
  // Centre channel between rows E and F.
  const gap = ((253 + 309) / 2 - Y0) * K;
  box(w - 2, 1.2, 2.6, M.plastic(0xdedcd6, 0.6, "gap"), [(BOARD.minX + BOARD.maxX) / 2, TOP - 0.55, gap], g);
  // Uno to the left, its headers facing the board.
  const uno = arduinoUno();
  const unoAt: V3 = [BOARD.minX - 76, 0, BOARD.maxZ - 12];
  uno.group.position.set(...unoAt);
  g.add(uno.group);
  const P = (id: string) => holePoint(id, uno, unoAt);

  if (doc.resistor) {
    // 330 Ω: orange, orange, brown, gold.
    const a = P(doc.resistor.a), b = P(doc.resistor.b);
    const mid = new THREE.Vector3((a[0] + b[0]) / 2, TOP + 5, (a[2] + b[2]) / 2);
    const dir = new THREE.Vector3(b[0] - a[0], 0, b[2] - a[2]).normalize();
    const r = new THREE.Group(); r.position.copy(mid); r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.add(r);
    cyl(1.15, 6.3, M.plastic(0xd8c08a, 0.5, "res"), [0, 0, 0], r, 24);
    for (const [y, c] of [[-2.1, 0xe8731a], [-1.2, 0xe8731a], [-0.3, 0x6b3a1e], [1.9, 0xc9a24a]] as [number, number][]) cyl(1.2, 0.5, M.plastic(c, 0.5, `band${c}`), [0, y, 0], r, 24);
    const ends = [mid.clone().addScaledVector(dir, -3.2), mid.clone().addScaledVector(dir, 3.2)];
    lead(a, [ends[0].x, ends[0].y, ends[0].z], g); lead(b, [ends[1].x, ends[1].y, ends[1].z], g);
  }
  if (doc.led) {
    // 5 mm red LED: the longer leg (anode) in hole a.
    const a = P(doc.led.a), b = P(doc.led.b);
    const mid = new THREE.Vector3((a[0] + b[0]) / 2, TOP + 9, (a[2] + b[2]) / 2);
    const epoxy = new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.15, transmission: 0, transparent: true, opacity: 0.85, clearcoat: 1, emissive: ledOn ? 0xff2a2a : 0x000000, emissiveIntensity: ledOn ? 2.4 : 0 });
    const led = new THREE.Group(); led.position.copy(mid); g.add(led);
    mesh(new THREE.CylinderGeometry(2.5, 2.5, 5.2, 32), epoxy, [0, 0, 0], led);
    mesh(new THREE.SphereGeometry(2.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), epoxy, [0, 2.6, 0], led);
    mesh(new THREE.CylinderGeometry(2.9, 2.9, 1, 32), epoxy, [0, -2.6, 0], led);
    if (ledOn) { const glow = new THREE.PointLight(0xff3030, 60, 60, 2); glow.position.set(0, 3, 0); led.add(glow); }
    lead(a, [mid.x - 0.6, mid.y - 3.1, mid.z], g); lead(b, [mid.x + 0.6, mid.y - 3.1, mid.z], g);
  }
  // Jumper wires: male Dupont pins pushed into the holes and the Uno's headers.
  doc.wires.forEach((wire, i) => {
    const colour = wire.from === "UNO:GND" || wire.to === "UNO:GND" ? "black" : wire.from === "UNO:D8" || wire.to === "UNO:D8" ? "orange" : ["green", "blue", "yellow", "white"][i % 4];
    const end = (id: string) => ({ at: P(id), dir: [0, 1, 0] as V3, kind: "female" as const });
    g.add(cable(end(wire.from), end(wire.to), colour, { lift: 14 }));
  });
  return finish(g, []);
}
