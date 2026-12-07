import { completeSymmetric, narrowestSection, v, type Vec2 } from "@/lib/design/geometry";
import { extrudeProfiles, revolveProfiles, type Mesh } from "@/lib/design/mesh";
import { buildProfiles, newId, type Profile, type Shape, type SketchProblem } from "@/lib/design/sketch";
import { placePart, type PlacedPart, type Purpose } from "@/lib/design/engineering";

export type SolidMode = "extrude" | "revolve";

export type Design = {
  version: 1;
  id: string;
  name: string;
  purpose: Purpose;
  shapes: Shape[];
  solid: { mode: SolidMode; thicknessMm: number };
  parts: PlacedPart[];
  print: { printerId: string; materialId: string; layerHeight: number; infillPercent: number; wallMm: number; orientationId: string; spin: number; costPerKg?: number; colours?: number; job?: string };
  updatedAt: string;
};

export const DEFAULT_PRINT: Design["print"] = { printerId: "bambu-a1", materialId: "petg", layerHeight: 0.2, infillPercent: 30, wallMm: 1.2, orientationId: "as-is", spin: 0 };

export function blankDesign(name = "My design", purpose: Purpose = "part"): Design {
  return { version: 1, id: newId("d"), name, purpose, shapes: [], solid: { mode: "extrude", thicknessMm: 4 }, parts: [], print: { ...DEFAULT_PRINT }, updatedAt: new Date().toISOString() };
}

/** The X-frame quadcopter: one quarter drawn as a smooth curve, mirrored four ways. */
export function droneTemplate(): Design {
  const quarter: Vec2[] = [v(34, 6), v(62, 30), v(86, 58), v(98, 86), v(86, 98), v(58, 86), v(30, 62), v(6, 34)];
  const design = blankDesign("Quad drone frame", "drone");
  design.shapes = [{ id: newId(), kind: "path", points: completeSymmetric(quarter, "quad"), smooth: true }];
  design.solid.thicknessMm = 5;
  const motorAt = [v(83, 83), v(-83, 83), v(-83, -83), v(83, -83)];
  design.parts = [
    ...motorAt.map((p) => placePart("motor-2204", p)),
    ...motorAt.map((p) => placePart("prop-5", p)),
    placePart("esc-45", v(0, 0)),
    placePart("fc-30", v(0, 0)),
    // The battery straps on top of the electronics stack, as on most real quads.
    placePart("lipo-4s-1500", v(0, 0)),
  ];
  return design;
}

export function roverTemplate(): Design {
  const design = blankDesign("Rover chassis", "rover");
  design.shapes = [{ id: newId(), kind: "rect", a: v(-90, -60), b: v(90, 60), radius: 10 }];
  design.solid.thicknessMm = 4;
  design.parts = [
    placePart("tt-motor", v(-30, -47)),
    placePart("tt-motor", v(-30, 47)),
    { ...placePart("wheel-65", v(-45, -72)), rotation: 90 },
    { ...placePart("wheel-65", v(-45, 72)), rotation: 90 },
    placePart("caster", v(80, 0)),
    placePart("tb6612", v(20, 40)),
    placePart("arduino-uno", v(35, 0)),
    placePart("li-2s", v(-38, 0)),
  ];
  return design;
}

export function vaseTemplate(): Design {
  const design = blankDesign("Revolved cup", "part");
  design.shapes = [{ id: newId(), kind: "path", smooth: false, points: [v(0, 0), v(35, 0), v(40, 80), v(37, 80), v(32, 3), v(0, 3)] }];
  design.solid = { mode: "revolve", thicknessMm: 0 };
  design.print.materialId = "pla";
  return design;
}

export const TEMPLATES = [
  { id: "drone", name: "Quad drone frame", make: droneTemplate },
  { id: "rover", name: "Rover chassis", make: roverTemplate },
  { id: "cup", name: "Revolved cup", make: vaseTemplate },
  { id: "blank", name: "Blank sketch", make: () => blankDesign() },
] as const;

export type BuiltDesign = { profiles: Profile[]; problems: SketchProblem[]; mesh: Mesh | null; narrowestMm: number; heightMm: number };

/** Turn the sketch into a solid. Extrude lifts the outlines; revolve spins them around x = 0. */
export function buildDesign(design: Design): BuiltDesign {
  const { profiles, problems } = buildProfiles(design.shapes);
  if (!profiles.length) return { profiles, problems, mesh: null, narrowestMm: Infinity, heightMm: 0 };
  if (design.solid.mode === "revolve") {
    const mesh = revolveProfiles(profiles);
    const crossing = profiles.some((p) => p.outer.some((q) => q.x < -0.01) && p.outer.some((q) => q.x > 0.01));
    if (crossing) problems.push({ message: "For revolve, draw the profile on one side of the vertical centre line only." });
    const narrowest = Math.min(...profiles.map((p) => narrowestSection(p.outer, p.holes).width));
    return { profiles, problems, mesh, narrowestMm: narrowest, heightMm: 0 };
  }
  const thickness = Math.max(0.4, design.solid.thicknessMm);
  const mesh = extrudeProfiles(profiles, thickness);
  const narrowest = Math.min(...profiles.map((p) => narrowestSection(p.outer, p.holes).width));
  return { profiles, problems, mesh, narrowestMm: narrowest, heightMm: thickness };
}

// ---------- Saving on this device ----------

const STORE_KEY = "stembuild.designStudio.v1";
const MAX_SAVED = 30;

export function isDesign(value: unknown): value is Design {
  const d = value as Design;
  return Boolean(d && d.version === 1 && typeof d.id === "string" && Array.isArray(d.shapes) && Array.isArray(d.parts) && d.solid && d.print);
}

export function loadSavedDesigns(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): Design[] {
  try {
    const parsed = JSON.parse(storage?.getItem(STORE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isDesign) : [];
  } catch {
    return [];
  }
}

export function saveDesign(design: Design, storage: Pick<Storage, "getItem" | "setItem"> | undefined = globalThis.localStorage): Design[] {
  const stamped = { ...design, updatedAt: new Date().toISOString() };
  const others = loadSavedDesigns(storage).filter((d) => d.id !== design.id);
  const list = [stamped, ...others].slice(0, MAX_SAVED);
  storage?.setItem(STORE_KEY, JSON.stringify(list));
  return list;
}

export function deleteSavedDesign(id: string, storage: Pick<Storage, "getItem" | "setItem"> | undefined = globalThis.localStorage): Design[] {
  const list = loadSavedDesigns(storage).filter((d) => d.id !== id);
  storage?.setItem(STORE_KEY, JSON.stringify(list));
  return list;
}
