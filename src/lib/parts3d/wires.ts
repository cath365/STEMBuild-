// Cables as they look on a real build: Dupont jumper wires (2.54 mm housings, crimped pins),
// stripped tinned ends clamped in screw terminals, and pre-soldered motor leads. A cable leaves
// each end along the connector's direction, then hangs in a smooth curve between them.

import * as THREE from "three";
import { M, box, mesh, type Anchor, type V3 } from "./kit";

export type CableEnd = { at: V3; dir: V3; kind: Anchor["kind"] };
export const CABLE_COLOURS: Record<string, number> = {
  red: 0xd7261e, black: 0x1b1b1d, yellow: 0xf2c312, green: 0x1f9d4b, blue: 0x1f5fd1, orange: 0xf07b1a,
  white: 0xeeeeea, purple: 0x7a3fc2, brown: 0x7a4a26, grey: 0x8b8f96,
};
const v = (a: V3) => new THREE.Vector3(...a);

/** How far the connector body reaches from the anchor before the bare wire starts. */
function endBody(e: CableEnd, parent: THREE.Group, colour: number): THREE.Vector3 {
  const d = v(e.dir).normalize(), p = v(e.at);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  const g = new THREE.Group(); g.position.copy(p); g.quaternion.copy(q); parent.add(g);
  if (e.kind === "male") {
    // Female Dupont housing pushed over a header pin (pin enters ~6 mm).
    box(2.5, 14, 2.5, M.nylon(), [0, 7 - 6, 0], g);
    box(1.1, 3, 1.1, M.steel(), [0, 1 + 6.5 - 6, 0], g);
    return p.clone().addScaledVector(d, 14 - 6 + 0.5);
  }
  if (e.kind === "female") {
    // Male Dupont plug: pin into the socket, black housing above it.
    box(0.64, 6, 0.64, M.gold(), [0, -3 + 0.2, 0], g);
    box(2.5, 14, 2.5, M.nylon(), [0, 7.2, 0], g);
    return p.clone().addScaledVector(d, 14.5);
  }
  if (e.kind === "terminal") {
    // Stripped tinned end clamped in the terminal, insulation stops at the face.
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 7, 10), M.tin());
    tip.position.y = -2.5; g.add(tip);
    return p.clone().addScaledVector(d, 1);
  }
  if (e.kind === "tab") {
    // Soldered onto a motor tab: a blob of solder.
    mesh(new THREE.SphereGeometry(1.2, 12, 8), M.tin(), [0, 0, 0], g);
    return p.clone().addScaledVector(d, 0.8);
  }
  void colour;
  return p.clone();
}

/** A cable between two connectors. `slack` > 1 lets it hang further. */
export function cable(a: CableEnd, b: CableEnd, colourName: string, o: { radius?: number; slack?: number; lift?: number } = {}): THREE.Group {
  const g = new THREE.Group(); g.name = `${colourName} cable`;
  const colour = CABLE_COLOURS[colourName] ?? CABLE_COLOURS.blue;
  const pa = endBody(a, g, colour), pb = endBody(b, g, colour);
  const da = v(a.dir).normalize(), db = v(b.dir).normalize();
  const dist = pa.distanceTo(pb);
  const reach = Math.min(40, 8 + dist * 0.3) * (o.slack ?? 1);
  const c1 = pa.clone().addScaledVector(da, reach), c2 = pb.clone().addScaledVector(db, reach);
  // Stiff jumper wire arcs upwards a little in the middle.
  const mid = c1.clone().lerp(c2, 0.5); mid.y += (o.lift ?? Math.min(18, dist * 0.12));
  const curve = new THREE.CatmullRomCurve3([pa, pa.clone().lerp(c1, 0.55), c1, mid, c2, pb.clone().lerp(c2, 0.55), pb], false, "centripetal");
  const tube = new THREE.TubeGeometry(curve, Math.max(24, Math.round(dist / 3)), o.radius ?? 0.75, 10, false);
  const m = mesh(tube, M.pvc(colour), [0, 0, 0], g);
  m.name = "cable-insulation";
  return g;
}

/** Colour a learner would choose for a connection: power red, ground black, others by signal. */
export function cableColourFor(a: string, b: string, index = 0): string {
  const s = `${a} ${b}`;
  if (/\bGND\b|−/.test(s)) return "black";
  if (/\b(5V|VCC|VS|3V3|VIN)\b|\+/.test(s)) return "red";
  return ["yellow", "green", "blue", "orange", "white", "purple"][index % 6];
}
