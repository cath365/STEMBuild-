// A ready-made, fully assembled model house built from the building-part templates: floor slab, four
// walls (front with a door and a window, back with two windows), a gable roof, a door and window
// frames, each glued to the floor. Sizes are mm for a 1:50 printable model (200 mm = 10 m).

import { PART_TEMPLATES } from "./catalog";
import { READY_MADE_NOTE } from "./tasks";
import type { PartDef } from "./cad";
import { newProject, wid, type Body, type Joint, type WorkshopProject } from "./project";

type V = [number, number, number];
const L = 200, D = 150, T = 4, H = 60, FLOOR = 3;

export function houseProject(): WorkshopProject {
  const p = newProject("Model house (1:50)");
  const parts: PartDef[] = [], bodies: Body[] = [], joints: Joint[] = [];
  const part = (tpl: string, name: string, params: Record<string, number>, colour: string) => {
    const base = PART_TEMPLATES.find((t) => t.id === tpl)!.make();
    const def: PartDef = { ...base, id: wid("p"), name, colour, params: base.params.map((q) => (q.name in params ? { ...q, value: params[q.name] } : q)) };
    parts.push(def);
    return def;
  };
  const place = (def: PartDef, name: string, pos: V, rot: V = [0, 0, 0]) => {
    const b: Body = { id: wid("b"), kind: "custom", partId: def.id, name, t: { pos, rot }, colour: def.colour ?? "#4f8fd6" };
    bodies.push(b);
    return b;
  };

  const floor = place(part("bld-floor", "Floor slab", { L, W: D, T: FLOOR }, "#9a9a9a"), "Floor slab", [0, 0, 0]);
  const front = part("bld-wall-openings", "Front wall", { L, T, H, door_x: 30, door_w: 18, door_h: 42, win_x: 120, win_w: 30, win_h: 18, sill: 24 }, "#e8d9b5");
  const back = part("bld-wall-openings", "Back wall", { L, T, H, door_x: 85, door_w: 18, door_h: 42, win_x: 140, win_w: 30, win_h: 18, sill: 24 }, "#e8d9b5");
  const side = part("bld-wall-openings", "Side wall", { L: D - 2 * T, T, H, door_x: -20, door_w: 1, door_h: 1, win_x: 56, win_w: 30, win_h: 18, sill: 24 }, "#e8d9b5");
  const roof = part("bld-roof", "Gable roof", { W: D + 8, rise: 40, L: L + 8 }, "#a0412d");
  const door = part("bld-door", "Door", { w: 17.4, h: 41.6, t: 2 }, "#6b4226");
  const win = part("bld-window", "Window frame", { w: 29.4, h: 17.4, t: 2, bar: 1.6 }, "#f4f4f4");

  const walls = [
    place(front, "Front wall", [0, 0, FLOOR]),
    // The back wall faces the other way: turned 180° about Z, its outside faces +Y.
    place(back, "Back wall", [L, D, FLOOR], [0, 0, 180]),
    // Side walls stand between the front and back walls, turned 90° about Z.
    place(side, "Left wall", [T, T, FLOOR], [0, 0, 90]),
    place(side, "Right wall", [L, T, FLOOR], [0, 0, 90]),
  ];
  // The roof is designed on its triangular end; turned 90° about X then Z it lies along the house.
  const roofBody = place(roof, "Gable roof", [-4, -4, FLOOR + H], [90, 0, 90]);
  const extras = [
    place(door, "Front door", [30.3, 1, FLOOR]),
    place(win, "Front window", [120.3, 1, FLOOR + 24.3]),
    place(win, "Back window", [L - 140.3, D - 1, FLOOR + 24.3], [0, 0, 180]),
    place(door, "Back door", [L - 85.3, D - 1, FLOOR], [0, 0, 180]),
  ];
  for (const c of [...walls, roofBody, ...extras]) joints.push({ id: wid("j"), type: "fixed", name: `${c.name} glued to the floor`, parent: floor.id, child: c.id, origin: [0, 0, 0], axis: "z", min: 0, max: 0, value: 0 });
  return { ...p, parts, bodies, joints, revisions: [{ at: p.createdAt, note: READY_MADE_NOTE }] };
}
