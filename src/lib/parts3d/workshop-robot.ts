// A Robot Builder robot as a 3D Workshop (CAD) project: every 3D-printable piece (chassis plate,
// motor brackets, sensor bracket, the arm's turntable, links, cradle and jaws) becomes an editable,
// printable CAD part; every bought part (boards, motors, wheels, servos, battery) a fixed kit body at
// the same place as on the bench. Joints hold it together the way the real robot moves: parts fixed to
// the chassis, wheels turning on the motor shafts, the arm's joints turning on their servo shafts.

import * as THREE from "three";
import type { Feature, PartDef } from "../workshop/cad";
import { KIT_MODELS, KIT_STOCK } from "../workshop/catalog-kit";
import type { Transform } from "../workshop/fit";
import { newProject, wid, type Body, type Joint, type WorkshopProject } from "../workshop/project";
import { buildRobot, decorSlots } from "./assembly";
import { TT } from "./mech";
import { modelMatrix, PLATE, PLATE_Y, type LayoutModel, type RobotLayout } from "./robot-layout";

// Workshop frame (Z up) from the bench frame (Y up): (x, y, z) → (x, −z, y).
const C = new THREE.Matrix4().makeRotationX(Math.PI / 2);
const Cinv = C.clone().invert();
const r2 = (n: number) => Math.round(n * 1000) / 1000;

function toTransform(m: THREE.Matrix4): Transform {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  // Workshop rotations apply about X, then Y, then Z: three.js order "ZYX".
  const e = new THREE.Euler().setFromQuaternion(q, "ZYX");
  const d = (a: number) => r2((a * 180) / Math.PI);
  return { pos: [r2(p.x), r2(p.y), r2(p.z)], rot: [d(e.x), d(e.y), d(e.z)] };
}

// ---------- the printable parts, as CAD features ----------
const hole = (id: string, d: number, x: number, y: number, z: number, axis: "x" | "y" | "z" = "z"): Feature => ({ id, type: "hole", d, at: [x, y, z], axis });
const def = (name: string, features: Feature[], source: string, colour = "#d9edf2"): PartDef => ({ id: wid("p"), name, params: [], features, mounts: [], material: "PLA", revision: 1, colour, source });

/** Each printable kind: its CAD part, and the map from the part's own frame to the bench model's frame. */
const PRINTED: Record<string, { make: () => PartDef; P: THREE.Matrix4 }> = {
  bracket: {
    // Drawn flat as it prints; the body stands it up against the motor.
    make: () => def("Motor bracket", [
      { id: "plate", type: "extrude", profile: [{ x: -4, y: 0 }, { x: 46, y: 0 }, { x: 46, y: TT.height }, { x: 30, y: TT.height }, { x: 30, y: TT.height + 3 }, { x: 14, y: TT.height + 3 }, { x: 14, y: TT.height }, { x: -4, y: TT.height }], h: 3, at: [0, 0, 0], op: "add" },
      ...TT.holes.map((h, i) => hole(`bolt${i + 1}`, 3.3, h.x, h.y + TT.height / 2, 0)),
    ], "Robot kit: holds a TT motor under the chassis. The tab goes up through the chassis slot; two M3 × 25 bolts go through these holes and the gearbox."),
    P: new THREE.Matrix4().makeTranslation(0, 0, -1.5),
  },
  sonarBracket: {
    make: () => def("HC-SR04 bracket", [
      { id: "upright", type: "box", size: [47, 2.5, 24], at: [-1, 1.6, 0], op: "add" },
      { id: "base", type: "box", size: [47, 14.1, 2.5], at: [-1, -10, 0], op: "add" },
      hole("eye-t", 16.8, 9.5, 2.85, 13.5, "y"), hole("eye-r", 16.8, 35.5, 2.85, 13.5, "y"),
      hole("fix1", 3.3, 12.5, -4, 0), hole("fix2", 3.3, 32.5, -4, 0),
    ], "Robot kit: holds the HC-SR04 upright at the front; its two transducers look out through the round holes.", "#2a2a2e"),
    P: Cinv,
  },
  turntable: {
    make: () => def("Arm turntable", [
      { id: "disc", type: "cylinder", d: 50, h: 3, at: [0, 0, 0], axis: "z", op: "add" },
      hole("horn", 2.2, 0, 0, 0), hole("fix1", 3.3, -8, 0, 0), hole("fix2", 3.3, 8, 0, 0),
    ], "Robot arm: screws onto the base servo's horn and carries the shoulder."),
    P: Cinv,
  },
  cradle: {
    make: () => def("Shoulder servo cradle", [
      { id: "floor", type: "box", size: [22.7, 14, 2.5], at: [-11.35, -7, 0], op: "add" },
      { id: "side1", type: "box", size: [22.7, 1.6, 7], at: [-11.35, -8.6, 0], op: "add" },
      { id: "side2", type: "box", size: [22.7, 1.6, 7], at: [-11.35, 7, 0], op: "add" },
    ], "Robot arm: the shoulder servo lies on its side in this cradle on the turntable.", "#2a2a2e"),
    P: Cinv,
  },
  link80: { make: () => linkDef(80, "Upper arm link (80 mm)"), P: new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1) },
  link70: { make: () => linkDef(70, "Forearm link (70 mm)"), P: new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1) },
  jaw: {
    make: () => def("Gripper jaw", [{ id: "finger", type: "extrude", profile: [{ x: -4, y: 0 }, { x: 4, y: 0 }, { x: 2.5, y: 40 }, { x: -2.5, y: 40 }], h: 3, at: [0, 0, 0], op: "add" }], "Robot arm: one of the two gripper fingers."),
    P: new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1),
  },
};
function linkDef(L: number, name: string) {
  return def(name, [
    { id: "bar", type: "extrude", profile: [{ x: -6, y: -6, r: 5.9 }, { x: 6, y: -6, r: 5.9 }, { x: 6, y: L + 6, r: 5.9 }, { x: -6, y: L + 6, r: 5.9 }], h: 3, at: [0, 0, 0], op: "add" },
    hole("end1", 3.3, 0, 0, 0), hole("end2", 3.3, 0, L, 0),
  ], `Robot arm: ${L} mm between the joint holes.`);
}
const STOCK_OF: Record<string, string> = Object.fromEntries(Object.keys(KIT_MODELS).map((id) => [KIT_MODELS[id].kind, id]));

/** The robot as a Workshop project. `names` gives the robot's part names (for body names). */
export function robotWorkshopProject(layout: RobotLayout, title: string): WorkshopProject {
  const robot = buildRobot(layout);
  const project = newProject(`${title} (CAD)`);
  const parts: PartDef[] = [], bodies: Body[] = [], joints: Joint[] = [];
  const partFor = new Map<string, PartDef>();
  const add = (b: Body) => { bodies.push(b); return b; };
  const fixed = (parent: Body, child: Body) => joints.push({ id: wid("j"), type: "fixed", name: `${child.name} on ${parent.name}`, parent: parent.id, child: child.id, origin: [0, 0, 0], axis: "z", min: 0, max: 0, value: 0 });
  const turning = (parent: Body, child: Body, stockId: string, name: string, min = -90, max = 90) => {
    const s = KIT_STOCK.find((k) => k.id === stockId)!.shaft!;
    joints.push({ id: wid("j"), type: "revolute", name, parent: parent.id, child: child.id, origin: s.at as [number, number, number], axis: s.axis ?? "z", min, max, value: 0 });
  };

  // Chassis plate: holes and slots exactly where the bench drills them.
  let plateBody: Body | null = null;
  if (layout.plate) {
    const W = PLATE.width, L = PLATE.length;
    const features: Feature[] = [{ id: "plate", type: "box", size: [W, L, 3], at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: 18 } }];
    robot.holes.forEach((h, i) => features.push(hole(`h${i + 1}`, 3.4, r2(h.x + W / 2), r2(L / 2 - h.z), 0)));
    [...robot.slots, ...(layout.legs ? [] : decorSlots()), ...(layout.cutouts ?? [])].forEach((sl, i) => features.push({ id: `slot${i + 1}`, type: "box", size: [sl.w, sl.d, 5], at: [r2(sl.x - sl.w / 2 + W / 2), r2(L / 2 - sl.z - sl.d / 2), -1], op: "cut", edges: { kind: "fillet", size: r2(Math.min(sl.w, sl.d) / 2 * 0.98) } }));
    const plate = def("Chassis plate", features, "Robot kit: the base every part bolts to. Its holes and slots are placed from the parts' own mounting holes.");
    parts.push(plate);
    plateBody = add({ id: wid("b"), kind: "custom", partId: plate.id, name: "Chassis plate", t: { pos: [-W / 2, -L / 2, PLATE_Y], rot: [0, 0, 0] }, colour: "#d9edf2" });
  }

  const bodyOf = new Map<string, Body[]>();
  for (const b of robot.items) {
    const list: Body[] = [];
    b.item.models.forEach((m: LayoutModel, i) => {
      const M = modelMatrix(m);
      const label = m.label ?? b.item.name;
      if (PRINTED[m.kind]) {
        let p = partFor.get(m.kind);
        if (!p) { p = PRINTED[m.kind].make(); partFor.set(m.kind, p); parts.push(p); }
        const T = C.clone().multiply(M).multiply(PRINTED[m.kind].P);
        list.push(add({ id: wid("b"), kind: "custom", partId: p.id, name: m.kind === "bracket" ? `${label} bracket` : p.name, t: toTransform(T), colour: p.colour ?? "#d9edf2" }));
      } else if (STOCK_OF[m.kind]) {
        const id = STOCK_OF[m.kind], off = KIT_MODELS[id].offset;
        const T = C.clone().multiply(M).multiply(Cinv).multiply(new THREE.Matrix4().makeTranslation(-off[0], -off[1], -off[2]));
        const stock = KIT_STOCK.find((k) => k.id === id)!;
        list.push(add({ id: wid("b"), kind: "stock", stockId: id, name: m.label ?? (b.item.models.length > 1 ? stock.name.replace("Robot kit: ", "") : b.item.name), t: toTransform(T) }));
      }
      void i;
    });
    bodyOf.set(b.item.id, list);
  }

  // Joints: how the real robot holds together and moves.
  const kindOf = (body: Body) => (body.kind === "stock" ? KIT_MODELS[body.stockId]?.kind : [...partFor].find(([, p]) => p.id === (body as { partId: string }).partId)?.[0]);
  const all = (id: string) => bodyOf.get(id) ?? [];
  if (plateBody) {
    for (const [id, list] of bodyOf) {
      if (id.startsWith("servo") && id !== "servoBase") continue;
      const motors = list.filter((x) => kindOf(x) === "motor");
      for (const body of list) {
        const k = kindOf(body);
        if (k === "wheel") {
          // Each wheel turns on the motor shaft nearest it.
          const owner = [...bodyOf.values()].flat().filter((x) => kindOf(x) === "motor").sort((a, c) => Math.abs(a.t.pos[0] - body.t.pos[0]) - Math.abs(c.t.pos[0] - body.t.pos[0]))[0];
          if (owner) turning(owner, body, "kit-motor", `${body.name} turns on the motor shaft`, -360, 360); else fixed(plateBody, body);
        } else if (k === "motor") fixed(plateBody, body);
        else if (k === "bracket") fixed(plateBody, body);
        else fixed(plateBody, body);
      }
      void motors;
    }
  }
  // The arm: base turntable, shoulder, elbow and gripper turn on their servo shafts.
  const servoOf = (id: string) => all(id).find((x) => kindOf(x) === "servo");
  const base = servoOf("servoBase"), shoulder = servoOf("servoShoulder"), elbow = servoOf("servoElbow"), grip = servoOf("servoGrip");
  const table = all("servoBase").find((x) => kindOf(x) === "turntable");
  const cradle = all("servoShoulder").find((x) => kindOf(x) === "cradle");
  const upper = all("servoElbow").find((x) => kindOf(x) === "link80");
  const fore = all("servoGrip").find((x) => kindOf(x) === "link70");
  const jaws = all("servoGrip").filter((x) => kindOf(x) === "jaw");
  if (base && table) {
    turning(base, table, "kit-servo", "Base turns (base servo)");
    if (cradle) fixed(table, cradle);
    if (shoulder) fixed(table, shoulder);
    if (shoulder && upper) turning(shoulder, upper, "kit-servo", "Shoulder lifts (shoulder servo)");
    if (upper && elbow) fixed(upper, elbow);
    if (elbow && fore) turning(elbow, fore, "kit-servo", "Elbow bends (elbow servo)");
    if (fore && grip) fixed(fore, grip);
    if (grip && jaws[0]) turning(grip, jaws[0], "kit-servo", "Gripper opens (gripper servo)", -40, 40);
    if (grip && jaws[1]) fixed(grip, jaws[1]);
  }
  robot.dispose();
  return { ...project, parts, bodies, joints, revisions: [{ at: Date.now(), note: `Created from the Robot Builder: ${title}` }] };
}
