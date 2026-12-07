// How the robots go together, in millimetres: where every part sits on a 2WD chassis, what holds
// it (standoffs and screws, bolts and nuts, a push fit, foam tape), the order a real build follows,
// and which connector each wiring pin is. The chassis holes are made from the parts' own hole
// positions, so a part only fits where its holes line up.

import * as THREE from "three";
import type { PartKind } from "./index";
import { TT } from "./mech";
import type { V3 } from "./kit";

/** Underside of the chassis plate: the motors hang below it, so it sits at the motors' height. */
export const WHEEL_R = 32.5;
export const PLATE_Y = WHEEL_R - TT.height / 2 + TT.height;   // 43.75
export const PLATE_T = 3;
export const TOP = PLATE_Y + PLATE_T;
export const PLATE = { width: 116, length: 200 };
const AXLE_Z = -35;
const MOTOR_X = PLATE.width / 2 - TT.width / 2 - 0.6;           // gearbox just inside the plate edge
const WHEEL_X = MOTOR_X + TT.width / 2 + TT.shaftLen - 5 + 13;   // shaft 5 mm into the wheel's bore

export type Fix =
  | { kind: "standoffs"; length: number; holes?: string[] }      // brass standoffs on the plate, board on top, screws
  | { kind: "screws"; holes?: string[]; nuts?: boolean }        // screws straight through into the plate (nuts below)
  | { kind: "bolts" }                                           // motor: M3 bolts through bracket and gearbox, nuts
  | { kind: "press" }                                           // wheels pushed onto the motor shafts
  | { kind: "tape" }                                            // double-sided foam tape
  | { kind: "none" };
export type LayoutModel = { kind: PartKind; pos: V3; rot?: V3; label?: string };
export type LayoutItem = {
  /** The kit part id (or the obstacle robot's part name) this item completes. */
  id: string;
  name: string;
  side: "top" | "under";
  models: LayoutModel[];
  fix: Fix;
  /** Kit pin → [model index, connector name on that model]. Default: same name on model 0. */
  pins?: Record<string, [number, string]>;
  /** One sentence: what you do and why, as a kit manual would say it. */
  how: string;
  /** A screw through the servo horn into its output shaft (model 0's "horn"). */
  horn?: boolean;
  /** The part passes through a cut-out in the plate (a servo body hanging below it). */
  through?: boolean;
};
export type RobotLayout = {
  plate: boolean; items: LayoutItem[];
  /** The plate stands on four brass legs (a robot arm's base) instead of on wheels. */
  legs?: boolean;
  /** Cut-outs in the plate for parts that pass through it. */
  cutouts?: { x: number; z: number; w: number; d: number }[];
};

const deg = Math.PI / 180;
// Rotations are Euler angles applied in Y-X-Z order (turn on the bench, then tip over).
const turn = (y: number): V3 => [0, y * deg, 0];

function chassisItem(): LayoutItem {
  return { id: "chassis", name: "Chassis plate", side: "top", models: [], fix: { kind: "none" }, how: "Lay the clear chassis plate on the mat, protective film peeled off. Everything else bolts to it." };
}
function motorItem(id: string, name: string, side: -1 | 1, both = false): LayoutItem {
  const m = (s: -1 | 1): LayoutModel[] => [
    { kind: "motor", pos: [s * MOTOR_X, WHEEL_R - TT.height / 2, AXLE_Z], rot: turn(-90), label: s < 0 ? "Left motor" : "Right motor" },
    { kind: "bracket", pos: [s * MOTOR_X - s * (TT.width / 2 + 1.5), WHEEL_R - TT.height / 2, AXLE_Z], rot: turn(-90) },
  ];
  return {
    id, name, side: "under", fix: { kind: "bolts" },
    models: both ? [...m(-1), ...m(1)] : m(side),
    pins: both ? { "L+": [0, "+"], "L−": [0, "−"], "R+": [2, "+"], "R−": [2, "−"] } : undefined,
    how: `Turn the chassis over. Push the bracket tab up through its slot, hold the motor against it with the shaft${both ? "s" : ""} pointing out, then fit two M3 × 25 bolts through bracket and gearbox and tighten the nuts.`,
  };
}
function wheelsItem(id: string): LayoutItem {
  return {
    id, name: "Wheels and caster", side: "under", fix: { kind: "standoffs", length: PLATE_Y - 25 },
    models: [
      { kind: "caster", pos: [0, 0, 82] },
      { kind: "wheel", pos: [-WHEEL_X, WHEEL_R, AXLE_Z], rot: turn(-90), label: "Left wheel" },
      { kind: "wheel", pos: [WHEEL_X, WHEEL_R, AXLE_Z], rot: turn(90), label: "Right wheel" },
    ],
    how: "Screw two standoffs under the back of the plate and fix the ball caster to them. Then line up the flats in each wheel's hub with the motor shaft and push the wheel on.",
  };
}
function batteryItem(id: string): LayoutItem {
  return {
    id, name: "4 × AA battery holder", side: "top", fix: { kind: "screws", nuts: true },
    models: [{ kind: "battery", pos: [0, TOP, 69] }],
    how: "Put the battery holder on the back of the plate (switch OFF) and fix it with two countersunk M3 screws and nuts. Its leads reach the motor driver. Use fresh cells: the L298N drops about 2 V, so 4 × AA (6 V) leaves the motors only about 4 V; two 18650 cells (7.4 V) drive them at full speed.",
  };
}
function driverItem(id: string): LayoutItem {
  return {
    id, name: "L298N motor driver", side: "top", fix: { kind: "standoffs", length: 6 },
    models: [{ kind: "l298n", pos: [-21.5, TOP + 6, -30] }],
    how: "Screw four 6 mm brass standoffs to the front of the plate, sit the driver on them with its motor terminals facing the wheels, and fix it with four M3 screws.",
  };
}
function unoItem(id: string): LayoutItem {
  return {
    id, name: "Arduino Uno", side: "top", fix: { kind: "standoffs", length: 10 },
    models: [{ kind: "uno", pos: [-34.29, TOP + 10, 28.67] }],
    how: "Screw four 10 mm standoffs to the plate, rest the Uno on them (USB socket to the left so a cable can reach it) and fix it with four M3 screws. Its pins must not touch the plate.",
  };
}
function sonarItem(id: string): LayoutItem {
  return {
    id, name: "HC-SR04 distance sensor", side: "top", fix: { kind: "screws", nuts: true },
    models: [
      { kind: "sonarBracket", pos: [-22.5, TOP, -84] },
      { kind: "hcsr04", pos: [-22.5, TOP + 23.5, -84], rot: [-90 * deg, 0, 0] },
    ],
    how: "Bolt the sensor bracket to the front of the plate, then push the sensor's two transducers through its holes so they look straight ahead, pins on top.",
  };
}
function irItem(id: string, name: string, x: number, z = -66): LayoutItem {
  return {
    id, name, side: "under", fix: { kind: "standoffs", length: 25 },
    models: [{ kind: "ir", pos: [x - 7, PLATE_Y - 25, z], rot: [180 * deg, 90 * deg, 0] }],
    how: `Under the front of the plate, screw a 25 mm standoff in and fix the ${name.toLowerCase()} to it facing the floor, about 1 cm above it. Turn its trimmer later to set when it sees the line.`,
  };
}
function ldrItem(id: string, name: string, x: number): LayoutItem {
  return {
    id, name, side: "top", fix: { kind: "standoffs", length: 6 },
    models: [{ kind: "ldr", pos: [x + 7, TOP + 6, -62], rot: turn(90) }],
    how: `Fix the ${name.toLowerCase()} on a 6 mm standoff at the front corner, its photoresistor pointing forwards so it can compare light from that side.`,
  };
}
function btItem(id: string): LayoutItem {
  return {
    id, name: "HC-05 Bluetooth module", side: "top", fix: { kind: "tape" },
    models: [{ kind: "hc05", pos: [38.5, TOP + 1.2, 25] }],
    how: "Stick the HC-05 down beside the Uno with a square of double-sided foam tape; it has no mounting holes. Keep its aerial clear of the motors.",
  };
}

/** The build for a kit's parts (kit part ids). Order follows a real build. */
export function robotLayout(partIds: string[]): RobotLayout {
  const has = (id: string) => partIds.includes(id);
  if (has("servoBase")) return armLayout(partIds);
  const items: LayoutItem[] = [];
  if (has("chassis")) items.push(chassisItem());
  if (has("motorL")) items.push(motorItem("motorL", "Left motor", -1));
  if (has("motorR")) items.push(motorItem("motorR", "Right motor", 1));
  if (has("wheels")) items.push(wheelsItem("wheels"));
  if (has("irL")) items.push(irItem("irL", "Left line sensor", has("irC") ? -16 : -12));
  if (has("irC")) items.push(irItem("irC", "Centre line sensor", 0));
  if (has("irR")) items.push(irItem("irR", "Right line sensor", has("irC") ? 16 : 12));
  if (has("edgeL")) items.push(irItem("edgeL", "Left edge sensor", -36, -68));
  if (has("edgeR")) items.push(irItem("edgeR", "Right edge sensor", 36, -68));
  if (has("battery")) items.push(batteryItem("battery"));
  if (has("driver")) items.push(driverItem("driver"));
  if (has("uno")) items.push(unoItem("uno"));
  if (has("sonar")) items.push(sonarItem("sonar"));
  if (has("ldrL")) items.push(ldrItem("ldrL", "Left light sensor", -38));
  if (has("ldrR")) items.push(ldrItem("ldrR", "Right light sensor", 38));
  if (has("bt")) items.push(btItem("bt"));
  const known = new Set(items.map((i) => i.id));
  // Anything without a place on the chassis yet keeps the kit's order at the end.
  for (const id of partIds) if (!known.has(id)) items.push({ id, name: id, side: "top", models: [], fix: { kind: "none" }, how: "" });
  return { plate: has("chassis"), items };
}

/** The obstacle-avoiding robot uses descriptive part names; same build. */
export const OBSTACLE_IDS: Record<string, string> = {
  "Robot chassis": "chassis", "Two geared motors": "motors", "Two wheels and caster": "wheels", "Motor battery pack": "battery",
  "L298N motor driver": "driver", "Arduino Uno": "uno", "HC-SR04 ultrasonic sensor": "sonar",
};
export function obstacleLayout(): RobotLayout {
  const items = [chassisItem(), motorItem("motors", "Two geared motors", -1, true), wheelsItem("wheels"), batteryItem("battery"), driverItem("driver"), unoItem("uno"), sonarItem("sonar")];
  return { plate: true, items };
}

/** Matrix for a layout model (position + Y-X-Z rotation). */
export function modelMatrix(m: LayoutModel): THREE.Matrix4 {
  const e = new THREE.Euler(...(m.rot ?? [0, 0, 0]), "YXZ");
  return new THREE.Matrix4().compose(new THREE.Vector3(...m.pos), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(1, 1, 1));
}
export function toWorld(m: LayoutModel, p: V3): V3 {
  const v = new THREE.Vector3(...p).applyMatrix4(modelMatrix(m));
  return [v.x, v.y, v.z];
}
export function dirToWorld(m: LayoutModel, d: V3): V3 {
  const v = new THREE.Vector3(...d).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(m.rot ?? [0, 0, 0]), "YXZ")));
  return [v.x, v.y, v.z];
}

// ---------- What each step needs (a kit manual's "you'll need" list) ----------
export type Need = { qty: number; name: string };
const PART_NAMES: Record<string, string> = {
  uno: "Arduino Uno R3", l298n: "L298N dual motor driver", hcsr04: "HC-SR04 ultrasonic sensor", sonarBracket: "HC-SR04 mounting bracket",
  ir: "TCRT5000 infrared line sensor module", ldr: "Light sensor module (photoresistor)", hc05: "HC-05 Bluetooth module",
  joystick: "Analogue joystick module", buck: "LM2596 5 V step-down module", motor: "TT gear motor (3–6 V, 1:48)",
  bracket: "Clear acrylic motor bracket", wheel: "65 mm wheel", caster: "Steel ball caster", battery: "4 × AA battery holder with switch and leads",
  servo: "SG90 micro servo",
};
/** Mounting holes per part kind (they set how many standoffs and screws a step uses). */
const HOLES: Record<string, number> = { uno: 4, l298n: 4, caster: 2, ir: 1, ldr: 1, battery: 2, sonarBracket: 2, joystick: 4, buck: 2 };

export function itemNeeds(item: LayoutItem): Need[] {
  const out = new Map<string, number>();
  const add = (name: string, n: number) => { if (n > 0) out.set(name, (out.get(name) ?? 0) + n); };
  if (item.id === "chassis") add("Clear acrylic chassis plate (3 mm)", 1);
  for (const m of item.models) add(PART_NAMES[m.kind] ?? m.kind, 1);
  if (item.models.some((m) => m.kind === "battery")) add("AA cells (1.5 V)", 4);
  const holes = item.models.reduce((n, m) => n + (m.kind === "wheel" ? 0 : HOLES[m.kind] ?? 0), 0);
  const f = item.fix;
  if (f.kind === "standoffs") { add(`M3 × ${Math.round(f.length)} mm brass standoff`, holes); add("M3 × 6 mm screw", holes * 2); }
  if (f.kind === "screws") { add("M3 × 8 mm screw", holes); if (f.nuts) add("M3 nut", holes); }
  if (f.kind === "bolts") { const motors = item.models.filter((m) => m.kind === "motor").length; add("M3 × 25 mm bolt", motors * 2); add("M3 nut", motors * 2); }
  if (f.kind === "tape") add("Double-sided foam tape pad", 1);
  return [...out].map(([name, qty]) => ({ name, qty }));
}

/** The whole kit: parts, fasteners, plus jumper wires and a USB cable. */
export function billOfMaterials(layout: RobotLayout, jumpers: number): Need[] {
  const out = new Map<string, number>();
  for (const it of layout.items) for (const n of itemNeeds(it)) out.set(n.name, (out.get(n.name) ?? 0) + n.qty);
  if (jumpers) out.set("Dupont jumper wires (15 cm)", jumpers);
  if (layout.items.some((i) => i.models.some((m) => m.kind === "uno"))) out.set("USB A–B cable (for uploading)", 1);
  return [...out].map(([name, qty]) => ({ name, qty }));
}

// ---------- Robotic arm: four SG90 servos on an acrylic base on legs ----------
// The base servo hangs through a cut-out with its tabs screwed to the plate; a turntable on its horn
// carries the shoulder servo in a cradle; links carry the elbow and gripper servos. Each horn is
// fixed with its centre screw. The joints are shown at a typical reaching pose.
const ARM = { x: 0, z: 62 };
/** Servo lying on its side with the shaft pointing +X, horn face at x = hornX, shaft at height y. */
const sideServo = (hornX: number, y: number, z: number): LayoutModel => ({ kind: "servo", pos: [hornX - 31.2, y - 5.4, z], rot: [0, 0, -90 * deg] });
/** Where the arm's joints turn (mm): the base about a vertical axis, shoulder, elbow and gripper about X. */
export function armPivots() {
  const discTop = TOP - 14.65 + 31.2 + 3;   // base servo hangs from its tabs; horn top; disc 3 mm
  const shoulderY = discTop + 23.7, elbow = { y: shoulderY + 80 * Math.cos(25 * deg), z: ARM.z - 80 * Math.sin(25 * deg) };
  const grip = { y: elbow.y - 70 * Math.cos(70 * deg), z: elbow.z - 70 * Math.sin(70 * deg) };
  return { base: { x: ARM.x, z: ARM.z }, discTop, shoulder: { y: shoulderY, z: ARM.z }, elbow, grip };
}
export function armLayout(partIds: string[]): RobotLayout {
  const has = (id: string) => partIds.includes(id);
  const { discTop, shoulder: { y: shoulderY }, elbow, grip } = armPivots();
  const items: LayoutItem[] = [];
  if (has("chassis")) items.push({ id: "chassis", name: "Acrylic base plate", side: "top", models: [], fix: { kind: "none" }, how: "Screw the four brass legs under the corners of the clear base plate and stand it on the mat." });
  if (has("servoBase")) items.push({
    id: "servoBase", name: "Base servo", side: "top", through: true, horn: true, fix: { kind: "screws", nuts: true },
    models: [{ kind: "servo", pos: [ARM.x + 5.4, TOP - 14.65, ARM.z] }, { kind: "turntable", pos: [ARM.x, discTop - 3, ARM.z] }],
    how: "Centre the base servo first (90 degrees), drop it through the cut-out so its tabs rest on the plate, fix them with two screws and nuts, then screw the turntable onto its horn.",
  });
  if (has("servoShoulder")) items.push({
    id: "servoShoulder", name: "Shoulder servo", side: "top", horn: true, fix: { kind: "none" },
    models: [sideServo(20, shoulderY, ARM.z), { kind: "cradle", pos: [-0.2, discTop, ARM.z] }],
    how: "Lay the shoulder servo on its side in the cradle on the turntable, shaft pointing right, and screw its horn on. The arm swings up and down on this joint.",
  });
  if (has("servoElbow")) items.push({
    id: "servoElbow", name: "Elbow servo", side: "top", horn: true, fix: { kind: "none" },
    models: [sideServo(20, elbow.y, elbow.z), { kind: "link80", pos: [21, shoulderY, ARM.z], rot: [-25 * deg, 0, 0] }],
    how: "Screw the 80 mm upper-arm link to the shoulder horn, fix the elbow servo at its far end, and screw the elbow horn on.",
  });
  if (has("servoGrip")) items.push({
    id: "servoGrip", name: "Gripper servo", side: "top", horn: true, fix: { kind: "none" },
    models: [sideServo(20, grip.y, grip.z), { kind: "link70", pos: [24.5, elbow.y, elbow.z], rot: [-110 * deg, 0, 0] },
      { kind: "jaw", pos: [21, grip.y + 5, grip.z], rot: [-90 * deg, 0, 0] }, { kind: "jaw", pos: [21, grip.y - 5, grip.z], rot: [-90 * deg, 0, 0] }],
    how: "Screw the 70 mm forearm link to the elbow horn, the gripper servo at its end, and the two jaws to the gripper horn so they close when the servo turns.",
  });
  if (has("supply")) items.push({ id: "supply", name: "5 V servo power supply", side: "top", fix: { kind: "standoffs", length: 6 }, models: [{ kind: "buck", pos: [-21.5, TOP + 6, 21] }], how: "Fix the 5 V supply on 6 mm standoffs. Four servos can draw over 1 A together: far more than the Uno's 5 V pin can give." });
  if (has("uno")) items.push({ id: "uno", name: "Arduino Uno", side: "top", fix: { kind: "standoffs", length: 10 }, models: [{ kind: "uno", pos: [-34.29, TOP + 10, -8] }], how: "Screw four 10 mm standoffs to the plate and fix the Uno on them, USB socket to the left." });
  if (has("stickL")) items.push({ id: "stickL", name: "Left joystick", side: "top", fix: { kind: "standoffs", length: 6 }, models: [{ kind: "joystick", pos: [-42, TOP + 6, -68] }], how: "Fix the left joystick on four 6 mm standoffs at the front corner, pins facing the middle." });
  if (has("stickR")) items.push({ id: "stickR", name: "Right joystick", side: "top", fix: { kind: "standoffs", length: 6 }, models: [{ kind: "joystick", pos: [8, TOP + 6, -68] }], how: "Fix the right joystick the same way at the other front corner." });
  return { plate: has("chassis"), items, legs: true, cutouts: [{ x: ARM.x + 5.4, z: ARM.z, w: 23.6, d: 13 }] };
}
