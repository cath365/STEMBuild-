// Builds a robot from its layout: the parts at their final positions, the chassis plate drilled
// where those parts' holes land, and every fastener (standoff, screw, bolt, nut, foam tape) with the
// direction it goes in, plus the world position of every wiring connector. The Robot Builder animates
// these; a unit test checks the holes line up and nothing collides.

import * as THREE from "three";
import { buildPart, type PartKind } from "./index";
import { M, box, nutM3, screwM3, standoffM3, type Anchor, type PartModel, type V3 } from "./kit";
import { chassisPlate, TT, type PlateHole, type PlateSlot } from "./mech";
import { dirToWorld, modelMatrix, PLATE, PLATE_T, PLATE_Y, TOP, toWorld, type LayoutItem, type RobotLayout } from "./robot-layout";

export type FastenerKind = "standoff" | "screw" | "bolt" | "nut" | "tape" | "wheel" | "horn";
export type Fastener = {
  id: string; kind: FastenerKind;
  /** Where it ends up, and the direction it travels while going in (unit). */
  at: V3; axis: V3;
  /** How far it travels (screwed in from `at − axis × travel`). */
  travel: number;
  object: THREE.Object3D;
  /** Fasteners that go in before the part is placed (standoffs, the caster's screws from the top). */
  before: boolean;
  /** The point on the surface it is fitted at (where a learner clicks), and whether it goes in on its own
   *  with another fastener (a nut with its bolt, the screw that holds a standoff). */
  seat: V3;
  follows?: string;
};
const back = (at: V3, axis: V3, d: number): V3 => [at[0] - axis[0] * d, at[1] - axis[1] * d, at[2] - axis[2] * d];
export type Connector = Anchor & { item: string };
export type BuiltItem = {
  item: LayoutItem;
  models: PartModel[];
  /** Each model's object, already at its final pose. */
  objects: THREE.Object3D[];
  fasteners: Fastener[];
  pins: Record<string, Connector>;
  bounds: THREE.Box3;
};
export type BuiltRobot = { root: THREE.Group; plate: PartModel | null; items: BuiltItem[]; holes: PlateHole[]; slots: PlateSlot[]; dispose: () => void };

const UP: V3 = [0, 1, 0], DOWN: V3 = [0, -1, 0];

/** Orient a fastener built along +Y so that its "down" (−Y) is `axis`, then place it. */
function pose(o: THREE.Object3D, at: V3, axis: V3) {
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...axis).normalize());
  o.position.set(...at);
  return o;
}

export function buildRobot(layout: RobotLayout): BuiltRobot {
  const root = new THREE.Group(); root.name = "Robot";
  const items: BuiltItem[] = [];
  const holes: PlateHole[] = [];
  const slots: PlateSlot[] = [];
  const hole = (x: number, z: number) => { if (!holes.some((h) => Math.hypot(h.x - x, h.z - z) < 0.01)) holes.push({ x, z, r: 1.7 }); };

  for (const item of layout.items) {
    const models = item.models.map((m) => buildPart(m.kind as PartKind));
    const objects = models.map((pm, i) => {
      const holder = new THREE.Group();
      holder.name = item.models[i].label ?? pm.group.name;
      holder.add(pm.group);
      holder.applyMatrix4(modelMatrix(item.models[i]));
      return holder;
    });
    const fasteners: Fastener[] = [];
    const worldAnchors = (i: number, kind?: Anchor["kind"]) => models[i].anchors.filter((a) => !kind || a.kind === kind).map((a) => ({ ...a, at: toWorld(item.models[i], a.at), dir: dirToWorld(item.models[i], a.dir) }));
    const fid = (k: string) => `${item.id}:${k}:${fasteners.length}`;
    const fix = item.fix;

    if (fix.kind === "standoffs") {
      // Every model with holes (boards, the caster) sits on standoffs fixed to the plate. A screw
      // fixes each standoff from the far side of the plate, and another fixes the part to it.
      // Screw positions are their tips; heads sit against the surface they clamp.
      const top = item.side === "top";
      models.forEach((_, i) => {
        if (item.models[i].kind === "wheel") return;
        for (const h of worldAnchors(i, "hole")) {
          if (fix.holes && !fix.holes.includes(h.name)) continue;
          const [x, , z] = h.at;
          hole(x, z);
          const so = standoffM3(fix.length);
          if (top) so.position.set(x, TOP, z); else { so.rotation.x = Math.PI; so.position.set(x, PLATE_Y, z); }
          const soId = fid("standoff");
          fasteners.push({ id: soId, kind: "standoff", at: [x, top ? TOP : PLATE_Y, z], axis: top ? DOWN : UP, travel: 10, object: so, before: true, seat: [x, top ? TOP : PLATE_Y, z] });
          const s1 = screwM3(6);
          const s1at: V3 = top ? [x, PLATE_Y + 6, z] : [x, TOP - 6, z];
          pose(s1, s1at, top ? UP : DOWN);
          fasteners.push({ id: fid("screw"), kind: "screw", at: s1at, axis: top ? UP : DOWN, travel: 10, object: s1, before: true, seat: back(s1at, top ? UP : DOWN, 6), follows: soId });
          const s2 = screwM3(6);
          const s2at: V3 = top ? [x, h.at[1] - 6, z] : [x, h.at[1] + 6, z];
          pose(s2, s2at, top ? DOWN : UP);
          fasteners.push({ id: fid("screw"), kind: "screw", at: s2at, axis: top ? DOWN : UP, travel: 10, object: s2, before: false, seat: back(s2at, top ? DOWN : UP, 6) });
        }
      });
    }
    if (fix.kind === "screws") {
      models.forEach((_, i) => {
        for (const h of worldAnchors(i, "hole")) {
          const [x, y, z] = h.at;
          hole(x, z);
          const len = Math.max(6, Math.round(y - PLATE_Y + 3));
          const s = screwM3(len);
          const at: V3 = [x, y - len, z];
          pose(s, at, DOWN);
          const sId = fid("screw");
          fasteners.push({ id: sId, kind: "screw", at, axis: DOWN, travel: 10, object: s, before: false, seat: [x, y, z] });
          if (fix.nuts) {
            const n = nutM3(); n.rotation.x = Math.PI; n.position.set(x, PLATE_Y, z);
            fasteners.push({ id: fid("nut"), kind: "nut", at: [x, PLATE_Y, z], axis: UP, travel: 6, object: n, before: false, seat: [x, PLATE_Y, z], follows: sId });
          }
        }
      });
    }
    if (fix.kind === "bolts") {
      // Each motor: two M3 × 25 bolts from the bracket side through the gearbox, nuts on the outside.
      item.models.forEach((m, i) => {
        if (m.kind !== "motor") return;
        const s = Math.sign(m.pos[0]);
        const out: V3 = [s, 0, 0];
        for (const b of worldAnchors(i, "hole")) {
          const head = m.pos[0] - s * (TT.width / 2 + 3);
          const tip: V3 = [head + s * 25, b.at[1], b.at[2]];
          const bolt = screwM3(25);
          pose(bolt, tip, out);
          const bId = fid("bolt");
          fasteners.push({ id: bId, kind: "bolt", at: tip, axis: out, travel: 16, object: bolt, before: false, seat: [head, b.at[1], b.at[2]] });
          const outer: V3 = [m.pos[0] + s * (TT.width / 2), b.at[1], b.at[2]];
          const n = nutM3(); pose(n, outer, [-s, 0, 0]);
          fasteners.push({ id: fid("nut"), kind: "nut", at: outer, axis: [-s, 0, 0], travel: 6, object: n, before: false, seat: outer, follows: bId });
        }
        // Slot in the plate for the bracket's tab.
        const br = item.models.findIndex((x, j) => j > i && x.kind === "bracket");
        if (br >= 0) slots.push({ x: item.models[br].pos[0], z: item.models[br].pos[2] + 22, w: 3.6, d: 16.6 });
      });
    }
    // Wheels: pushed along their axle onto the shaft.
    item.models.forEach((m, i) => {
      if (m.kind !== "wheel") return;
      const axis = dirToWorld(m, [0, 0, -1]);   // the bore faces the motor
      const bore = toWorld(m, [0, 0, -13]);
      fasteners.push({ id: fid("wheel"), kind: "wheel", at: m.pos, axis, travel: 22, object: objects[i], before: false, seat: bore });
    });
    if (item.horn && models[0]) {
      // The horn's centre screw goes along the output shaft, into the servo.
      const h = worldAnchors(0, "shaft").find((x) => x.name === "horn");
      if (h) {
        const axis: V3 = [-h.dir[0], -h.dir[1], -h.dir[2]];
        const tip: V3 = [h.at[0] + axis[0] * 4, h.at[1] + axis[1] * 4, h.at[2] + axis[2] * 4];
        const sc = screwM3(4); sc.scale.setScalar(0.7);
        pose(sc, tip, axis);
        fasteners.push({ id: fid("horn"), kind: "horn", at: tip, axis, travel: 8, object: sc, before: false, seat: h.at });
      }
    }
    if (fix.kind === "tape") {
      const pad = new THREE.Group();
      box(14, 1.2, 30, M.plastic(0xf2f2f2, 0.9, "foam"), [0, 0.6, 0], pad);
      const c = new THREE.Box3().setFromObject(objects[0]).getCenter(new THREE.Vector3());
      pad.position.set(c.x, TOP, c.z);
      fasteners.push({ id: fid("tape"), kind: "tape", at: [c.x, TOP, c.z], axis: DOWN, travel: 6, object: pad, before: true, seat: [c.x, TOP + 1.2, c.z] });
    }

    // Wiring connectors in world space.
    const pins: Record<string, Connector> = {};
    const pinNames = new Set<string>();
    models.forEach((pm) => pm.anchors.forEach((a) => { if (a.kind !== "hole" && a.kind !== "shaft") pinNames.add(a.name); }));
    const put = (key: string, i: number, name: string) => {
      const a = models[i]?.anchors.find((x) => x.name === name);
      if (a) pins[key] = { ...a, at: toWorld(item.models[i], a.at), dir: dirToWorld(item.models[i], a.dir), item: item.id };
    };
    if (item.pins) for (const [k, [i, n]] of Object.entries(item.pins)) put(k, i, n);
    else for (const n of pinNames) put(n, models.findIndex((pm) => pm.anchors.some((a) => a.name === n)), n);

    const bounds = new THREE.Box3();
    objects.forEach((o) => bounds.expandByObject(o));
    items.push({ item, models, objects, fasteners, pins, bounds });
  }

  let plate: PartModel | null = null;
  if (layout.plate) {
    const legs = layout.legs ? [[-48, -90], [48, -90], [-48, 90], [48, 90]] : [];
    for (const [x, z] of legs) hole(x, z);
    plate = chassisPlate({ width: PLATE.width, length: PLATE.length, holes, slots: [...slots, ...(layout.legs ? [] : decorSlots())], cutouts: layout.cutouts });
    plate.group.position.y = PLATE_Y;
    for (const [x, z] of legs) { const leg = standoffM3(PLATE_Y); leg.position.set(x, -PLATE_Y, z); plate.group.add(leg); }
  }
  return {
    root, plate, items, holes, slots,
    dispose: () => { plate?.dispose(); items.forEach((b) => b.models.forEach((m) => m.dispose())); },
  };
}

/** The extra slots every laser-cut kit plate has (cable pass-throughs, lightening). */
export function decorSlots(): PlateSlot[] {
  return [
    { x: 0, z: -2, w: 26, d: 6 }, { x: -28, z: 36, w: 6, d: 16 }, { x: 28, z: 36, w: 6, d: 16 },
    { x: 0, z: 32, w: 18, d: 5 },
  ];
}

export { PLATE_T };
