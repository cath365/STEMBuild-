// 3D Workshop tasks a teacher can assign. Each is checked automatically from the learner's saved
// project, so "done" means the work is really there, not that a button was pressed.

import type { WorkshopProject } from "./project";

/** The note the ready-made house carries, so opening it does not count as building one. */
export const READY_MADE_NOTE = "Model house assembled from building parts";
/** The revision note a 2D drawing leaves in the project. */
export const DRAWING_NOTE = "Drawing made of";

export type TaskCheck = { label: string; ok: boolean };
export type WorkshopTask = { id: string; title: string; level: string; brief: string; steps: string[]; check: (p: WorkshopProject) => TaskCheck[] };

/** Which building part a body is, from the template feature that makes it. */
function kindOf(p: WorkshopProject, partId: string): "wall" | "floor" | "roof" | "column" | null {
  const part = p.parts.find((x) => x.id === partId);
  if (!part) return null;
  const ids = new Set(part.features.map((f) => f.id));
  return ids.has("wall") ? "wall" : ids.has("slab") ? "floor" : ids.has("roof") ? "roof" : ids.has("shaft") && ids.has("cap") ? "column" : null;
}

/** Bodies joined (directly or through other parts) to `root`. */
function joinedTo(p: WorkshopProject, root: string): Set<string> {
  const seen = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const j of p.joints) {
      if (seen.has(j.parent) !== seen.has(j.child)) { seen.add(j.parent); seen.add(j.child); grew = true; }
    }
  }
  return seen;
}

export const WORKSHOP_TASKS: WorkshopTask[] = [
  {
    id: "build-house", title: "Build a model house from building parts", level: "Beginner",
    brief: "Design a floor, four walls and a roof from the Building parts templates, place them, and fit each one to the house so it holds together.",
    steps: [
      "Design part → Floor slab → Save → Place it.",
      "Design a Wall with door and window, and a Plain wall. Place four walls in all (use Copy this part for repeats).",
      "Turn the side walls 90° about Z. Use Fit faces together: click a wall's bottom face, then the floor's top face (keep Glue on).",
      "Design a Gable roof, place it, turn it 90° about X, and fit it onto the top of the walls.",
      "Press Check my work.",
    ],
    check: (p) => {
      const kinds = p.bodies.map((b) => ({ b, k: b.kind === "custom" ? kindOf(p, b.partId) : null }));
      const floor = kinds.find((x) => x.k === "floor")?.b;
      const walls = kinds.filter((x) => x.k === "wall").map((x) => x.b), roofs = kinds.filter((x) => x.k === "roof").map((x) => x.b);
      const joined = floor ? joinedTo(p, floor.id) : new Set<string>();
      const fixedWalls = walls.filter((w) => joined.has(w.id)).length;
      return [
        { label: "A floor slab is placed", ok: !!floor },
        { label: `At least four walls are placed (${walls.length})`, ok: walls.length >= 4 },
        { label: "A roof is placed", ok: roofs.length > 0 },
        { label: `Every wall is fitted to the house (${fixedWalls} of ${walls.length})`, ok: walls.length >= 4 && fixedWalls === walls.length },
        { label: "The roof is fitted to the house", ok: roofs.length > 0 && roofs.every((r) => joined.has(r.id)) },
        { label: "You built it yourself (not the ready-made house)", ok: !p.revisions.some((r) => r.note === READY_MADE_NOTE) },
      ];
    },
  },
  {
    id: "design-print", title: "Design a part and print it on the virtual printer", level: "Beginner",
    brief: "Design any part from a template, change at least one size, slice it and run a complete virtual print.",
    steps: ["Design part → choose a template → change a size → Save.", "Open 3D print, slice it and run the print to the end.", "Press Check my work."],
    check: (p) => [
      { label: "A part is designed and saved in the project", ok: p.parts.length > 0 },
      { label: "A virtual print finished", ok: p.prints.length > 0 },
    ],
  },
];

WORKSHOP_TASKS.push(
  {
    id: "column-ring", title: "Make a ring of columns (a pavilion)", level: "Intermediate",
    brief: "Use Copy this part → ring to stand at least six columns evenly round a centre on a floor slab, and glue them all to it.",
    steps: [
      "Design a Floor slab and a Column; place both. Stand the column on the slab with Fit faces together.",
      "Select the column. In Copy this part, set Parts in the ring to 6 or more and the centre to the middle of the slab. Press Make the ring.",
      "Glue every column to the slab: tick them all in Groups (slab first) and press Group, or fit each one.",
      "Measure across the ring with Measure. Press Check my work.",
    ],
    check: (p) => {
      const kinds = p.bodies.map((b) => ({ b, k: b.kind === "custom" ? kindOf(p, b.partId) : null }));
      const floor = kinds.find((x) => x.k === "floor")?.b;
      const cols = kinds.filter((x) => x.k === "column").map((x) => x.b);
      const joined = floor ? joinedTo(p, floor.id) : new Set<string>();
      // Evenly round a centre: every column the same distance from their middle (within 1 mm).
      const cx = cols.reduce((a, c) => a + c.t.pos[0], 0) / (cols.length || 1), cy = cols.reduce((a, c) => a + c.t.pos[1], 0) / (cols.length || 1);
      const radii = cols.map((c) => Math.hypot(c.t.pos[0] - cx, c.t.pos[1] - cy));
      const ring = cols.length >= 6 && Math.min(...radii) > 5 && Math.max(...radii) - Math.min(...radii) <= 1;
      return [
        { label: "A floor slab is placed", ok: !!floor },
        { label: `At least six columns are placed (${cols.length})`, ok: cols.length >= 6 },
        { label: "The columns stand evenly round a centre", ok: ring },
        { label: `Every column is glued to the slab (${cols.filter((c) => joined.has(c.id)).length} of ${cols.length})`, ok: cols.length >= 6 && cols.every((c) => joined.has(c.id)) },
      ];
    },
  },
  {
    id: "hinge", title: "Join two parts with a hinge and limit how far it turns", level: "Intermediate",
    brief: "Make a moving joint, as engineers do for doors, lids and robot arms: pin one part to another so it turns, then set how far it may turn.",
    steps: [
      "Design two Hinge leaf parts (set the second one's leaf number to 1). Place both.",
      "Select the second leaf. Snap its Hinge axis onto the first leaf's Hinge axis, then press Pin: hinge.",
      "In the joint panel, change the range from −90…90° to how far it really can turn (for example 0…120°).",
      "Press Check my work.",
    ],
    check: (p) => {
      const hinges = p.joints.filter((j) => j.type === "revolute");
      return [
        { label: "Two parts are placed", ok: p.bodies.length >= 2 },
        { label: "A hinge joins two parts", ok: hinges.length > 0 },
        { label: "Its turning range is set (not left at −90…90°)", ok: hinges.some((j) => j.max > j.min && !(j.min === -90 && j.max === 90)) },
      ];
    },
  },
  {
    id: "drawing", title: "Make a 2D engineering drawing of a part you designed", level: "Beginner",
    brief: "Design a part, place it, and make its 2D drawing: front, top and side views with its overall sizes, as a workshop would need to make it.",
    steps: ["Design a part from a template and change at least one size. Save and Place it.", "Click the part, then press Make 2D drawing. Print it or download the SVG.", "Press Check my work."],
    check: (p) => [
      { label: "A part is designed and placed", ok: p.parts.length > 0 && p.bodies.some((b) => b.kind === "custom") },
      { label: "A 2D drawing was made", ok: p.revisions.some((r) => r.note.startsWith(DRAWING_NOTE)) },
    ],
  },
);

export const findWorkshopTask = (id: string) => WORKSHOP_TASKS.find((t) => t.id === id) ?? null;
