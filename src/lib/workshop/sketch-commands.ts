// The drawing board's commands, AutoCAD style, as pure functions (the board only draws and passes
// clicks and typed text in): type a command (L, PL, REC, C, A, WALL) and Enter, then click points or type
// them. Typed points: "20,10" absolute, "@20,10" relative to the last point, "@50<30" length<angle
// from the last point, "50<30" length<angle from the origin, or a bare length "50" along the pointer's
// direction (direct distance entry). Every step returns the new board and, when something is wrong, a
// plain message; on an error the board is returned unchanged.

import { angleOf, arcFromCentre, arcGeom, dist, isFlat, resolveSketch, shapeProblem, type SkKind, type SkPt, type SkShape, type Sketch } from "./sketch";
import { addLayer, editable, findLayer, lockedWhy } from "./layers";
import { DIM_OFF, dimGeom, dimKindsFor, driveDim, offsetThrough, type DimKind, type SkDim } from "./dims";
import { alignShapes, copyShapes, eraseShapes, moveShapes, mirrorShapes, regularPolygon, rotateShapes, scaleShapes, withGroups } from "./transform";
import { breakAt, nearestOn, pathOf, trimAt, trimPick } from "./trim";
import { explodeShapes, stretchShapes } from "./stretch";
import { canHatch, ellipsePoints, HATCH_NAME, hatchLines } from "./hatch";
import { missingChars, textPoints } from "./font";
import type { HatchPattern, SkHatch } from "./sketch";
import { canExtend, extendAt } from "./extend";
import { fenceExtend, fenceTrim } from "./fence";
import { canJoin, joinShapes } from "./join";
import { findPart, footprintShapes, PART_LIST, placeNote, type Mount } from "./footprints";
import { canOffset, offsetShape } from "./offset";
import { canRound, filletAll, filletCorner, filletLines } from "./fillet";
import { chamferAll, chamferCorner, chamferDims, chamferLines, chamText, isAngled, sizeText, type ChamferSpec } from "./chamfer";
import { arrayGrid, arrayPath, arrayRound, type ArrayResult } from "./array";
import { groupOfShape, placedGroups, plateAround } from "./plate";
import { areaText, distText, measureDist, measureShape, mmText, pointsArea, shapeText } from "./measure";

/**
 * Commands that are not a plain shape: "insert" places a real component's footprint (I), "offset" copies a
 * shape at a distance (O), "fillet" rounds corners (F), "plate" draws a plate round placed parts (PLATE),
 * "polygon" draws a regular polygon (POL); and the edits (see EDITS): move (M), copy (CO), rotate (RO),
 * scale (SC), mirror (MI), join (J) and erase (E). "trim" removes a piece of a shape up to what crosses it
 * (TR); "extend" grows an end to what is ahead of it (EX); "chamfer" cuts corners off (CHA). The edit
 * "array" makes copies in rows or round a centre (AR).
 */
export type Edit = "move" | "copy" | "array" | "rotate" | "scale" | "mirror" | "join" | "erase" | "explode" | "align";
/** Measuring, as AutoCAD's MEASUREGEOM: "dist" (DI) between two points, "area" (AA) inside points or of a shape; and "zoom" (Z). None of them changes the drawing. */
export type Inquiry = "dist" | "area" | "zoom";
export type Special = "insert" | "offset" | "fillet" | "plate" | "polygon" | "dim" | "layer" | "trim" | "extend" | "chamfer" | "stretch" | "break" | "ellipse" | "hatch" | Inquiry | Edit;
/** DIM: what a click picked to measure (see dims.pickDimTarget). */
export type DimTarget = { shape: string; edge?: number; kind: DimKind; ang?: number };
export const EDITS: readonly Edit[] = ["move", "copy", "array", "rotate", "scale", "mirror", "join", "erase", "explode", "align"];
const isEdit = (k: string | undefined): k is Edit => EDITS.includes(k as Edit);
export type Tool = "select" | SkKind | Special;
/**
 * The shape being drawn. `centre`: an arc started from its centre (centre, start, end).
 * Insert: `part` is the component being placed and `rot` its turn (0/90/180/270°); it has no points.
 * Offset: `dist` once typed (or `through` after T: the distance is to the point clicked), then `target` (the
 * shape picked); `eraseSrc` after E: the shape offset is erased. It has no points.
 * Fillet: `radius` once typed; `all` with the P option; between two lines, `target` is the first
 * line and `pts` holds where it was clicked.
 * Plate: `dist` is the margin once typed; `parts` the components picked (none picked: all of them).
 * Polygon: `sides` once typed, then the centre in `pts`; `flats` measures the radius to the middle of a side.
 * Edits: `ids` the shapes picked, `chosen` once picking is over, then the base point in `pts`. Scale:
 * `refAsk` after R, then `ref` (the reference length) before the new length. Mirror: both points of
 * the mirror line in `pts`, then Y or N (erase the originals?).
 * Chamfer: `cham` the distances once typed; `all`, `target` and `pts` as for fillet. Array: `round` after P (the
 * centre is then in `pts`, and `upright` keeps the copies unturned), or `grid` the columns and rows once typed,
 * or `pathA` after PA (then `target` the path picked, and `align` turns the copies with it).
 * Dimension: `dimT` what was picked, until the dimension line is placed; then `drive` the new dimension,
 * whose value a typed number changes.
 * Text: the start point in `pts`, then `th` the height and `ang` the angle, then the words are typed.
 * Ellipse: the centre and the end of one axis in `pts`, then the other half-axis.
 * Hatch: `hatch` the pattern, spacing and angle to use.
 * Rotate: `rcopy` after C (a turned copy, the originals stay); `refRot` after R, then `rrefP` the first point
 * of the reference line clicked and `rref` the reference angle. Move and copy: `disp` after D (the base is 0,0,
 * so what is typed next is the displacement). Align: source 1, destination 1, source 2, destination 2 in `pts`.
 * Trim and extend: `fence` after F (the fence's points in `pts`); `rm` after R in TRIM (the next click erases).
 * Stretch: the two corners of the window, then the base point, in `pts`. Break: `target` the shape and `pts` the first point.
 * Measuring (dist, area): the points so far in `pts`; `obj` after O (area: click a shape); `shown` the last thing
 * measured, drawn on the plan until the next one.
 */
export type Draft = { kind: SkKind | Special; pts: SkPt[]; centre?: true; part?: string; rot?: number; dist?: number; target?: string; radius?: number; all?: true; parts?: string[]; sides?: number; flats?: true; ids?: string[]; chosen?: true; refAsk?: true; ref?: number; cham?: ChamferSpec; round?: true; upright?: true; grid?: [number, number]; dimT?: DimTarget; drive?: string; obj?: true; shown?: SkPt[]; th?: number; ang?: number; hatch?: HatchSet; through?: true; eraseSrc?: true; pathA?: true; align?: true; fence?: true; rm?: true; rcopy?: true; refRot?: true; rref?: number; rrefP?: SkPt; disp?: true } | null;
/** HATCH: what the next hatch will be. */
export type HatchSet = Pick<SkHatch, "pattern" | "gap" | "ang">;
export const HATCH_DEFAULT: HatchSet = { pattern: "lines", gap: 2, ang: 45 };
/** The text height offered before one was typed (mm). */
export const TEXT_H = 5;
export type Board = { sk: Sketch; tool: Tool; draft: Draft; /** The last drawing command, repeated by Enter. */ last?: SkKind | Special; /** The last offset distance (offered again). */ offsetD?: number; /** The last fillet radius (offered again). */ filletR?: number; /** The last chamfer distances (offered again). */ chamferD?: ChamferSpec; /** FILLET and CHAMFER between two lines leave the lines as they are (T: AutoCAD's No trim). */ noTrim?: true; /** The last plate margin (offered again). */ plateM?: number; /** The last number of polygon sides (offered again). */ polyN?: number; /** The shape chosen on the board before a command: an edit starts with it picked. */ sel?: string | null; /** The layer new shapes go on (none: Default). */ layer?: string; /** The last text height (offered again). */ textH?: number; /** The last hatch used (offered again). */ hatchSet?: HatchSet };
/** `mount`: how placed components are fixed, which sizes their holes (default: screw + nut). */
export type Defaults = { h: number; wallH: number; thick: number; op: SkShape["op"]; mount?: Mount };
/** A message on the command line: a mistake (nothing changed), a warning (done, but check this), or information. */
export type Msg = { kind: "error" | "warn" | "info"; text: string };
export type Step = { board: Board; msg?: Msg; /** The shape this step finished, if any. */ made?: string; /** Undo was asked for (U). */ undo?: true; /** Redo was asked for (REDO). */ redo?: true; /** Zoom to show the whole plan (Z, then E). */ zoom?: true; /** The new shapes keep their own layer (copies, offsets) instead of going on the current one. */ keepLayers?: true };

/** Command names and their short forms (as in AutoCAD). */
export const ALIASES: Record<string, Tool | "undo" | "redo"> = {
  REC: "rect", RECT: "rect", RECTANG: "rect", RECTANGLE: "rect",
  C: "circle", CIRCLE: "circle",
  PL: "poly", PLINE: "poly", POLYLINE: "poly", OUTLINE: "poly",
  WA: "wall", WALL: "wall",
  L: "line", LINE: "line",
  A: "arc", ARC: "arc",
  I: "insert", INSERT: "insert", PART: "insert",
  O: "offset", OFFSET: "offset",
  F: "fillet", FILLET: "fillet",
  CHA: "chamfer", CHAMFER: "chamfer",
  AR: "array", ARRAY: "array",
  PLATE: "plate",
  POL: "polygon", POLYGON: "polygon",
  DIM: "dim", DIMENSION: "dim",
  LA: "layer", LAYER: "layer",
  M: "move", MOVE: "move",
  CO: "copy", CP: "copy", COPY: "copy",
  RO: "rotate", ROTATE: "rotate",
  AL: "align", ALIGN: "align",
  SC: "scale", SCALE: "scale",
  MI: "mirror", MIRROR: "mirror",
  TR: "trim", TRIM: "trim",
  EX: "extend", EXTEND: "extend",
  J: "join", JOIN: "join",
  E: "erase", ERASE: "erase",
  T: "text", TEXT: "text", DT: "text", DTEXT: "text", MT: "text", MTEXT: "text",
  EL: "ellipse", ELLIPSE: "ellipse",
  H: "hatch", HATCH: "hatch", BH: "hatch",
  S: "stretch", STRETCH: "stretch",
  BR: "break", BREAK: "break",
  X: "explode", EXPLODE: "explode",
  DI: "dist", DIST: "dist", MEA: "dist", MEASURE: "dist", MEASUREGEOM: "dist",
  AA: "area", AREA: "area",
  Z: "zoom", ZOOM: "zoom",
  U: "undo", UNDO: "undo", REDO: "redo",
};
export const COMMAND_OF: Record<SkKind | Special, string> = { line: "L", poly: "PL", rect: "REC", circle: "C", arc: "A", wall: "WALL", insert: "I", offset: "O", fillet: "F", plate: "PLATE", polygon: "POL", dim: "DIM", layer: "LA", move: "M", copy: "CO", rotate: "RO", scale: "SC", mirror: "MI", trim: "TR", extend: "EX", chamfer: "CHA", array: "AR", join: "J", erase: "E", dist: "DI", area: "AA", zoom: "Z", stretch: "S", break: "BR", explode: "X", text: "T", ellipse: "EL", hatch: "H", align: "AL" };
const NAME_OF: Record<SkKind | Special, string> = { line: "line", poly: "polyline", rect: "rectangle", circle: "circle", arc: "arc", wall: "wall", insert: "part", offset: "offset", fillet: "fillet", plate: "plate", polygon: "polygon", dim: "dimension", layer: "layer", move: "move", copy: "copy", rotate: "rotate", scale: "scale", mirror: "mirror", trim: "trim", extend: "extend", chamfer: "chamfer", array: "array", join: "join", erase: "erase", dist: "measure", area: "area", zoom: "zoom", stretch: "stretch", break: "break", explode: "explode", text: "text", ellipse: "ellipse", hatch: "hatch", align: "align" };
const COMMANDS_HELP = "L (line), PL (polyline), REC (rectangle), C (circle), A (arc), POL (polygon), EL (ellipse), T (text), H (hatch), DIM (dimension), LA (layer), WALL, I (insert a part), O (offset), F (fillet), CHA (chamfer), PLATE (a plate round placed parts), M (move), CO (copy), AR (array), RO (rotate), AL (align), SC (scale), MI (mirror), TR (trim), EX (extend), J (join), S (stretch), BR (break), X (explode), E (erase), DI (measure a distance), AA (area), Z (zoom), U (undo), REDO";
const PARTS_HELP = PART_LIST.map((p) => p.typed).join(", ");
const NEXT_POINT = "Next point: click, type a length along the pointer, x,y, @dx,dy or @length<angle.";
const LIMIT = 100000;
/** Trim and extend: how near an edge a typed point must be (mm). */
const TYPED_REACH = 0.5;
/** The plate margin offered before one was typed (mm). */
export const PLATE_MARGIN = 5;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const NUM = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;
const num = (s: string): number | null => (NUM.test(s.trim()) ? Number(s.trim()) : null);
const err = (board: Board, text: string): Step => ({ board, msg: { kind: "error", text } });
const POINT_HELP = "Type a point as x,y (e.g. 20,10), @dx,dy from the last point (@20,10) or @length<angle (@50<30).";

function arrayPrompt(d: NonNullable<Draft>): string {
  if (d.round) return !d.pts.length ? "Centre to go round: click, or type x,y." : `How many in all, the original included: 6 goes all the way round, 5<180 puts 5 over 180°. ${d.upright ? "The copies stay upright; T turns them." : "The copies turn as they go round; K keeps them upright."}`;
  if (d.pathA) return !d.target ? "Path to copy along: click a line, polyline, arc, rectangle or circle." : `How many in all along the path, the original included (e.g. 5): spread evenly from its start to its end. ${d.align ? "The copies turn with the path; A keeps them upright." : "The copies stay upright; A turns them with the path."}`;
  if (!d.grid) return "Array: how many across and up, the original included (e.g. 4x3); P for copies round a centre; or PA for copies along a path.";
  const both = d.grid[0] > 1 && d.grid[1] > 1;
  return `Spacing from one to the next (centre to centre): ${both ? "20 for both ways, or 20,15 (across, up)" : "e.g. 20"}. A negative number goes ${both ? "left or down" : d.grid[0] > 1 ? "left" : "down"}.`;
}
/** What the board asks for next. */
export function prompt(b: Board): string {
  const d = b.draft;
  switch (b.tool) {
    case "select": return `Type a command (L, PL, REC, C, A, POL, EL, T, H, WALL, I, O, F, CHA, PLATE, DIM, LA; M, CO, AR, RO, SC, MI, S, TR, EX, BR, J, X, E to edit; DI, AA to measure) and press Enter, or pick a tool${b.last ? `. Enter repeats ${COMMAND_OF[b.last]}` : ""}.`;
    case "polygon":
      if (!d?.sides) return `Polygon: number of sides (3 to 64) and Enter; Enter on its own uses ${b.polyN ?? 6}.`;
      if (!d.pts.length) return `${d.sides}-sided polygon, centre: click, or type x,y.`;
      return d.flats ? `Radius to the middle of a side (half the size across flats, e.g. 2.75 for a 5.5 mm nut), or click the middle of a side. I: radius to the corners.` : `Radius to the corners, or click a corner. F: measure to the middle of a side instead (across flats).`;
    case "layer": return `Layer: type a name and Enter to draw on it (a new name makes a new layer). Now on ${b.layer ?? "Default"}.`;
    case "dim": {
      if (d?.dimT) {
        const opts = d.dimT.kind === "radius" || d.dimT.kind === "diameter"
          ? (b.sk.shapes.find((x) => x.id === d.dimT!.shape)?.kind === "circle" ? " D: diameter, R: radius." : "")
          : ` Now ${d.dimT.kind === "h" ? "horizontal" : d.dimT.kind === "v" ? "vertical" : "along the edge"}; H: horizontal, V: vertical, A: along the edge.`;
        return `Click where the dimension goes, or Enter to put it ${DIM_OFF} mm off.${opts}`;
      }
      const g = d?.drive ? dimGeom(b.sk, (b.sk.dims ?? []).find((x) => x.id === d.drive) ?? { id: "", shape: "", kind: "aligned" }) : null;
      return g ? `${g.text} mm. Type a new value and Enter to change the shape to it; or click the next edge, circle or arc. Enter ends.` : "Dimension: click an edge, a circle or an arc to measure. Esc ends.";
    }
    case "text":
      if (!d?.pts.length) return "Text, start point (lower-left of the first letter): click, or type x,y.";
      if (d.th === undefined) return `Letter height in mm: type it, or click to show it; Enter on its own uses ${b.textH ?? TEXT_H}.`;
      if (d.ang === undefined) return "Angle of the line of text in degrees (0 reads left to right, 90 upwards): type it, or click to show it; Enter on its own: 0.";
      return `Type the text (${d.th} mm capitals) and Enter. Esc cancels.`;
    case "ellipse":
      if (!d?.pts.length) return "Ellipse, centre: click, or type x,y.";
      if (d.pts.length === 1) return "End of the first axis: click, or type @half-length<angle (@30<0 is 60 mm across) or x,y.";
      return "The other half-axis: type its length (e.g. 15), or click how far out it goes.";
    case "hatch": {
      const h = d?.hatch ?? b.hatchSet ?? HATCH_DEFAULT;
      return `Hatch (${HATCH_NAME[h.pattern]}${h.pattern === "solid" ? "" : `, ${h.gap} mm apart at ${h.ang}°`}): click inside a closed shape; again on a hatched one takes it off. L lines, X cross, S solid; a number sets the spacing, <30 the angle. Esc ends.`;
    }
    case "stretch": {
      const n = d?.pts.length ?? 0;
      return n === 0 ? "Stretch: first corner of a window round the points to move (crossing window): click, or type x,y."
        : n === 1 ? "Opposite corner of the window: click, or type x,y or @dx,dy. Points inside move; the rest stay put."
        : n === 2 ? "Base point: click, or type x,y."
        : "Second point: click, or type @dx,dy or @length<angle from the base point.";
    }
    case "break": return !d?.target ? "Break: click the shape where the break starts (that is the first break point). Esc ends."
      : "Second break point: click, or type x,y. @ breaks it in two right at the first point, with no gap.";
    case "move": case "copy": case "array": case "rotate": case "scale": case "mirror": case "join": case "erase": case "explode": case "align": {
      const verb = NAME_OF[b.tool];
      if (b.tool === "join") { const n = d?.ids?.length ?? 0; return n ? `Join: ${n} picked. Click more (a click again leaves one out), then Enter${n === 1 ? "; Enter now joins everything that touches this one end to end" : ""}.` : "Join: click the lines, arcs and open polylines whose ends meet, then Enter. Or click one and Enter: all that touches it end to end. ALL picks every one."; }
      if (!d?.chosen) { const n = d?.ids?.length ?? 0; return `${verb[0].toUpperCase()}${verb.slice(1)}: click the shapes (a click again leaves one out)${n ? `; ${n} picked, Enter ${b.tool === "erase" ? "erases them" : b.tool === "explode" ? "explodes them" : "when done"}` : ", then Enter"}.`; }
      if (b.tool === "array") return arrayPrompt(d);
      if (b.tool === "mirror") return !d.pts.length ? "Mirror line, first point: click, or type x,y." : d.pts.length === 1 ? "Second point of the mirror line: click, or type x,y, @dx,dy or @length<angle (@10<90 is straight up)." : "Erase the originals? Y erases them; N or Enter keeps them.";
      if (b.tool === "align") return [
        "Align, first source point (on the shapes): click it (snaps help), or type x,y.",
        "First destination point: where the first source point goes.",
        "Second source point: click it, or Enter to only move the shapes.",
        "Second destination point: the shapes turn so the second source point lies toward it.",
        "Scale the shapes so the second points meet too? Y scales; N or Enter keeps their size.",
      ][Math.min(d.pts.length, 4)];
      if (d.disp) return "Displacement: type how far to go as dx,dy (e.g. 20,10, or @50<30) and Enter.";
      if (!d.pts.length) return b.tool === "rotate" ? "Point to turn round: click, or type x,y." : b.tool === "scale" ? "Point that stays put: click, or type x,y." : `Base point: click, or type x,y${b.tool === "move" || b.tool === "copy" ? ". D: type a displacement instead" : ""}.`;
      if (b.tool === "rotate") {
        const copy = d.rcopy ? " A turned copy is made; the originals stay (C again: turn the originals)." : "";
        if (d.refRot) return (d.rref === undefined ? (d.rrefP ? "Second point of the reference line: click it." : "Reference angle: type it (e.g. 30), or click two points along an edge to measure it.") : `New angle (the reference is ${d.rref}°): type it, or click to show it.`) + copy;
        return `Angle in degrees (anticlockwise; negative turns clockwise), or click to show it. C: ${d.rcopy ? "turn the originals" : "turn a copy"}. R: from a reference angle to a new one.${copy}`;
      }
      if (b.tool === "scale") return d.refAsk ? (d.ref === undefined ? "Reference length now (mm), e.g. the edge you measured:" : `New length for ${d.ref} mm:`) : "Scale factor (2 doubles, 0.5 halves), or R to give a length and the length it should become.";
      return `Second point: click, type @dx,dy or @length<angle from the base, or x,y${b.tool === "copy" ? ". Keeps copying until Enter or Esc" : ""}.`;
    }
    case "dist": return !d?.pts.length ? "Measure, first point: click (snaps to ends, middles, centres) or type x,y. Esc ends." : "Second point: click, or type x,y, @dx,dy or @length<angle.";
    case "area":
      if (d?.obj) return "Area of a shape: click it. Esc ends.";
      return !d?.pts.length ? "Area, first corner: click or type x,y; or O, then click a shape for its exact area. Esc ends."
        : `Next corner: click or type it${d.pts.length >= 3 ? `; Enter (or a click on the first corner) measures the ${d.pts.length} corners` : ""}.`;
    case "zoom": return "Zoom: E (or Enter) shows the whole plan. Scroll to zoom in and out, right-drag to pan.";
    case "trim":
      if (d?.rm) return "Erase: click the shape to erase (then you are back in TRIM).";
      if (d?.fence) return d.pts.length < 2 ? `Fence: click (or type) ${d.pts.length ? "the next point" : "where it starts"}; every piece it crosses is trimmed.` : `Fence: click more points, or Enter to trim every piece it crosses (${d.pts.length} points).`;
      return "Trim: click the piece to remove. It goes up to the nearest lines that cross it (every shape shown cuts). Shift+click extends instead. F: a fence across many pieces. R: erase a shape. Enter ends.";
    case "extend":
      if (d?.fence) return d.pts.length < 2 ? `Fence: click (or type) ${d.pts.length ? "the next point" : "where it starts"}; every line, arc and open polyline it crosses is extended at that end.` : `Fence: click more points, or Enter to extend everything it crosses (${d.pts.length} points).`;
      return "Extend: click a line, arc or open polyline near the end to extend. It grows to the nearest shape ahead. Shift+click trims instead. F: a fence across many ends. Enter ends.";
    case "fillet":
      if (d?.radius === undefined) return `Fillet radius: type it (e.g. 3) and Enter${b.filletR !== undefined ? `; Enter on its own keeps ${b.filletR}` : ""}.`;
      if (d.target) return `Second line: click it on the part to keep (radius ${d.radius} mm; a parallel line gets a half circle). Shift+click: a sharp corner.${b.noTrim ? " No trim: the lines stay as they are." : ""}`;
      return d.all ? `Radius ${d.radius} mm on every corner: click a rectangle or polyline. Esc ends.` : `Radius ${d.radius} mm: click a corner of a rectangle or polyline, or the first of two lines. P: every corner of a shape. T: ${b.noTrim ? "trim the lines again (now: No trim)" : "No trim (keep the lines as they are)"}. A number changes the radius.`;
    case "chamfer":
      if (!d?.cham) return `Chamfer distance from the corner along each edge: type it (2, or 2,3 for 2 across and 3 up), or a length and angle (2<30) and Enter${b.chamferD ? `; Enter on its own keeps ${sizeText(b.chamferD)}` : ""}.`;
      if (d.target) return `Second line: click it on the part to keep (${isAngled(d.cham) ? `${d.cham.d} mm along the first line, the cut at ${d.cham.ang}° to it` : d.cham[0] === d.cham[1] ? `${d.cham[0]} mm` : `${d.cham[0]} mm along the first line, ${d.cham[1]} along this one`}). Shift+click: a sharp corner.${b.noTrim ? " No trim: the lines stay as they are." : ""}`;
      return d.all ? `Chamfer ${chamText(d.cham)} on every corner: click a rectangle or polyline. Esc ends.` : `Chamfer ${chamText(d.cham)}: click a corner of a rectangle or polyline, or the first of two lines. P: every corner of a shape. T: ${b.noTrim ? "trim the lines again (now: No trim)" : "No trim (keep the lines as they are)"}. A number (or 2<30) changes it.`;
    case "plate": {
      const n = placedGroups(b.sk.shapes).length, picked = d?.parts?.length ?? 0;
      if (d?.dist === undefined) return `Plate round the parts: type the margin beyond their boards in mm (e.g. 5) and Enter; Enter on its own uses ${b.plateM ?? PLATE_MARGIN}.`;
      return picked ? `Margin ${d.dist} mm, ${picked} of ${n} part${n === 1 ? "" : "s"} picked. Click more (a click again leaves one out), then Enter to make the plate.` : `Margin ${d.dist} mm. Enter: a plate under all ${n} part${n === 1 ? "" : "s"}; or click the parts it is for first. A number changes the margin.`;
    }
    case "offset":
    {
      const er = d?.eraseSrc ? " The shape offset is erased (E keeps it)." : "";
      if (!d?.dist && !d?.through) return `Offset distance: type it (e.g. 5) and Enter${b.offsetD ? `; Enter on its own keeps ${b.offsetD}` : ""}. T: through a point you click. E: erase the shape offset.${er}`;
      if (d.through) return !d.target ? `Offset through a point: click the shape to offset (or type a distance). E: ${d.eraseSrc ? "keep" : "erase"} the shape offset. Esc ends.` : `Through point: click where the copy should pass, or type x,y.${er}`;
      return !d.target ? `Offset ${d.dist} mm. Click the shape to offset (or type a new distance; T: through a point; E: ${d.eraseSrc ? "keep" : "erase"} the shape offset). Esc ends.` : `Side to offset to: click a point on that side, or type x,y.${er}`;
    }
    case "insert": return !d?.part ? `Insert a part: type its name (${PARTS_HELP}) and Enter, or pick it in the Part list.` : `Place the ${findPart(d.part)?.name ?? d.part}: click, or type x,y for its lower-left corner (as placed, turned or not). R turns it 90° (now ${d.rot ?? 0}°).`;
    case "line": return !d ? "Line, first point: click, or type x,y (e.g. 0,0)." : `${NEXT_POINT} Enter ends${d.pts.length >= 3 ? "; C closes back to the first point" : ""}.`;
    case "arc":
      if (d?.centre) return !d.pts.length ? "Arc centre: click, or type x,y." : d.pts.length === 1 ? "Start point (sets the radius): click, or type x,y, @dx,dy or @length<angle." : "End point: click or type it; the arc runs anticlockwise from the start to this direction.";
      return !d ? "Arc, start point: click, or type x,y. Or type C to start from the centre." : d.pts.length === 1 ? "Second point on the arc: click, or type x,y or @dx,dy." : "End point of the arc: click, or type x,y or @dx,dy.";
    case "rect": return d ? "Opposite corner: click, or type @width,height (e.g. @60,40) or x,y." : "Rectangle, first corner: click, or type x,y (e.g. 0,0).";
    case "circle": return d ? "Radius: type it (1.5), or d and the diameter (d3), or click a point on the edge." : "Circle, centre: click, or type x,y (e.g. 5,5).";
    case "poly": return !d ? "Polyline, first point: click, or type x,y." : `${NEXT_POINT} Enter ends it open${d.pts.length >= 3 ? "; C (or a click on the first point) closes it into an area" : ""}.`;
    case "wall": return !d ? "Wall, start point (middle of the wall): click, or type x,y." : `Next point: click, type a length, x,y, @dx,dy or @length<angle. Enter ends the wall${d.pts.length >= 3 ? "; C closes the room" : ""}.`;
  }
}

/** A typed point. `last` is the previous point of the shape (for @ and bare lengths); `cursor` gives the direction of a bare length. */
export function parsePoint(text: string, last: SkPt | null, cursor: SkPt | null): { pt: SkPt } | { error: string } {
  const t = text.trim().replace(/\s+/g, "");
  if (!t) return { error: POINT_HELP };
  const rel = t.startsWith("@"), body = rel ? t.slice(1) : t;
  if (rel && !last) return { error: "There is no last point yet: type x,y for the first point." };
  const base: SkPt = rel ? last! : [0, 0];
  let p: SkPt;
  if (body.includes("<")) {
    const [ls, as, extra] = body.split("<");
    const L = num(ls ?? ""), A = num(as ?? "");
    if (L === null || A === null || extra !== undefined) return { error: POINT_HELP };
    if (L < 0) return { error: "A length cannot be negative: turn the angle round instead (add 180)." };
    const a = (A * Math.PI) / 180;
    p = [base[0] + L * Math.cos(a), base[1] + L * Math.sin(a)];
  } else if (body.includes(",")) {
    const parts = body.split(",");
    const x = num(parts[0] ?? ""), y = num(parts[1] ?? "");
    if (parts.length !== 2 || x === null || y === null) return { error: POINT_HELP };
    p = [base[0] + x, base[1] + y];
  } else {
    const L = num(body);
    if (L === null || rel) return { error: POINT_HELP };
    if (!last) return { error: "Type x,y for the first point (a single number is a length from the last point)." };
    if (L <= 0) return { error: "Type a length above 0." };
    if (!cursor || dist(cursor, last) < 1e-9) return { error: "Move the pointer to show the direction, or type @length<angle." };
    const d = dist(cursor, last);
    p = [last[0] + ((cursor[0] - last[0]) / d) * L, last[1] + ((cursor[1] - last[1]) / d) * L];
  }
  p = [r3(p[0]), r3(p[1])];
  if (Math.abs(p[0]) > LIMIT || Math.abs(p[1]) > LIMIT) return { error: `Points must be within ±${LIMIT} mm.` };
  return { pt: p };
}

/** A typed radius: "1.5", "r1.5" or "d3" (a diameter). */
export function parseRadius(text: string): { r: number } | { error: string } {
  const t = text.trim().toLowerCase().replace(/\s+/g, "");
  const dia = t.startsWith("d"), v = num(dia || t.startsWith("r") ? t.slice(1) : t);
  if (v === null) return { error: "Type the radius (1.5), or d and the diameter (d3)." };
  const r = dia ? v / 2 : v;
  if (!(r > 0)) return { error: "The circle needs a size above 0." };
  if (r > LIMIT) return { error: `The circle must be smaller than ${LIMIT} mm.` };
  return { r: r3(r) };
}

/** Is a shape half drawn? (Placing parts and offsetting are not: each copy is made whole, so undo, redo and Delete work between them.) */
export const drawing = (d: Draft) => !!d && d.kind !== "insert" && d.kind !== "offset" && d.kind !== "fillet" && d.kind !== "chamfer" && d.kind !== "plate" && !isEdit(d.kind) && d.kind !== "dim" && d.kind !== "layer" && d.kind !== "trim" && d.kind !== "extend" && d.kind !== "dist" && d.kind !== "area" && d.kind !== "zoom" && d.kind !== "stretch" && d.kind !== "break" && d.kind !== "hatch" && !(d.kind === "polygon" && !d.pts.length);

export function startTool(b: Board, tool: Tool): Step {
  if (isEdit(tool)) {
    // A shape chosen on the board first is picked already (as in AutoCAD: select, then the command).
    // A chosen shape on a locked or hidden layer is not picked.
    const chosen = b.sel ? b.sk.shapes.find((s) => s.id === b.sel) : undefined;
    const pre = chosen && !lockedWhy(b.sk, chosen) && (tool !== "join" || canJoin(chosen)) ? [chosen.id] : [];
    // Join goes on picking: a shape is joined to others.
    const draft = { kind: tool, pts: [], ids: pre, ...(pre.length && tool !== "join" ? { chosen: true as const } : {}) };
    if ((tool === "erase" || tool === "explode") && pre.length) return applyEdit({ ...b, tool }, draft);
    return { board: { ...b, tool, draft } };
  }
  return { board: { ...b, tool, draft: tool === "offset" || tool === "fillet" || tool === "chamfer" || tool === "plate" || tool === "polygon" || tool === "dim" || tool === "layer" || tool === "trim" || tool === "extend" || tool === "dist" || tool === "area" || tool === "zoom" || tool === "stretch" || tool === "break" || tool === "ellipse" ? { kind: tool, pts: [] } : tool === "hatch" ? { kind: "hatch", pts: [], hatch: b.hatchSet ?? HATCH_DEFAULT } : null } };
}

/** DIM: a click picked something to measure (or nothing: undefined). */
export function dimPick(b: Board, t: DimTarget | null | undefined): Step {
  const d = b.draft;
  if (b.tool !== "dim" || d?.kind !== "dim") return { board: b };
  if (!t) return err(b, "Nothing to measure there: click right on an edge, a circle or an arc.");
  const s = b.sk.shapes.find((x) => x.id === t.shape);
  if (!s || !dimKindsFor(s, t.edge).includes(t.kind)) return err(b, "That cannot be measured: click an edge, a circle or an arc.");
  return { board: { ...b, draft: { kind: "dim", pts: [], dimT: t } } };
}
/** DIM: places the dimension picked, through point `at` (or the default stand-off); then offers to drive it. */
function placeDim(b: Board, d: NonNullable<Draft>, at: SkPt | null, newId: () => string): Step {
  const t = d.dimT!;
  const dim: SkDim = { id: newId(), shape: t.shape, kind: t.kind, ...(t.edge !== undefined ? { edge: t.edge } : {}), ...(t.ang !== undefined ? { ang: t.ang } : {}) };
  const sk0 = { ...b.sk, dims: [...(b.sk.dims ?? []), dim] };
  const g0 = dimGeom(sk0, dim);
  if (!g0) return err(b, "That shape cannot be measured yet.");
  if (at) {
    if (g0.kind === "radial") { if (dist(at, g0.c) > 1e-9) dim.ang = r3(Math.atan2(at[1] - g0.c[1], at[0] - g0.c[0]) * 180 / Math.PI); }
    else dim.off = offsetThrough(sk0, dim, at);
  }
  const g = dimGeom(sk0, dim)!;
  return { board: { ...b, sk: sk0, draft: { kind: "dim", pts: [], drive: dim.id }, last: "dim" }, msg: { kind: "info", text: `${g.text} mm. Type a new value and Enter to change the shape, or click the next thing to measure.` } };
}
/** DIM: typed text: an option (H, V, A, R, D), a point for the dimension line, or a new value to drive. */
function dimText(b: Board, d: NonNullable<Draft>, t: string, cursor: SkPt | null, newId: () => string): Step {
  const word = t.toUpperCase();
  if (d.dimT) {
    const pick: Record<string, DimKind> = { H: "h", V: "v", A: "aligned", R: "radius", D: "diameter" };
    if (pick[word]) {
      const s = b.sk.shapes.find((x) => x.id === d.dimT!.shape);
      const kinds = s ? dimKindsFor(s, d.dimT.edge) : [];
      if (!kinds.includes(pick[word])) return err(b, kinds.includes("aligned") ? "For an edge: H (horizontal), V (vertical) or A (along the edge)." : kinds.length === 2 ? "For a circle: D (diameter) or R (radius)." : "An arc is measured by its radius.");
      return { board: { ...b, draft: { ...d, dimT: { ...d.dimT, kind: pick[word] } } } };
    }
    const res = parsePoint(t, null, cursor);
    if ("error" in res) return err(b, "Click where the dimension goes, type x,y, or Enter.");
    return placeDim(b, d, res.pt, newId);
  }
  const v = num(t);
  const dim = d.drive ? (b.sk.dims ?? []).find((x) => x.id === d.drive) : undefined;
  if (!dim) return err(b, "Click an edge, a circle or an arc first.");
  if (v === null) return err(b, "Type the new value in mm (e.g. 45), or click the next thing to measure.");
  const r = driveDim(b.sk, dim, r3(v));
  if ("error" in r) return err(b, r.error);
  return { board: { ...b, sk: r.sketch, draft: { kind: "dim", pts: [], drive: dim.id } }, made: dim.shape, msg: { kind: "info", text: `Changed to ${dimGeom(r.sketch, dim)!.text} mm.` } };
}

/** Edits: a click on a shape (`id`, from the board's picking) picks it, or leaves it out again. */
export function editPick(b: Board, id: string | undefined): Step {
  const d = b.draft;
  if (!d || !isEdit(d.kind) || d.chosen) return { board: b };
  if (!id) return err(b, "Nothing there: click on a shape, or Enter when done.");
  const why = lockedWhy(b.sk, b.sk.shapes.find((x) => x.id === id));
  if (why) return err(b, why);
  if (d.kind === "join" && !canJoin(b.sk.shapes.find((x) => x.id === id)!)) return err(b, "That has no ends to join. Click lines, arcs and open polylines.");
  const ids = d.ids ?? [], same = withGroups(b.sk.shapes, [id]);
  const next = ids.some((x) => same.has(x)) ? ids.filter((x) => !same.has(x)) : [...ids, id];
  return { board: { ...b, draft: { ...d, ids: next } } };
}

/** Path array: the path clicked (`id`, from the board's picking). */
export function arrayPathPick(b: Board, id: string | undefined): Step {
  const d = b.draft;
  if (d?.kind !== "array" || !d.pathA || d.target) return { board: b };
  const s = id ? b.sk.shapes.find((x) => x.id === id) : undefined;
  if (!s) return err(b, "Nothing there: click the line, polyline, arc, rectangle or circle to copy along.");
  if (!pathOf(s)) return err(b, "That cannot be a path: click a line, polyline, arc, rectangle or circle.");
  if (withGroups(b.sk.shapes, d.ids ?? []).has(s.id)) return err(b, "The path cannot be one of the shapes being copied. Click another shape.");
  return { board: { ...b, draft: { ...d, target: s.id } } };
}

/** New shape ids for a step that is not handed an id maker (EXPLODE on a shape chosen first): never one already in the sketch. */
function newIdFor(b: Board): () => string {
  const used = new Set(b.sk.shapes.map((x) => x.id)), stem = `sx${Date.now().toString(36)}`;
  let i = 0;
  return () => { let id: string; do id = `${stem}-${++i}`; while (used.has(id)); used.add(id); return id; };
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** Erase, or (once picked) Enter ends picking for the other edits. */
function applyEdit(b: Board, d: NonNullable<Draft>): Step {
  const ids = d.ids ?? [];
  if (!ids.length) return { board: { ...b, tool: "select", draft: null }, msg: { kind: "info", text: "Nothing picked: nothing changed." } };
  if (d.kind === "erase") {
    const n = withGroups(b.sk.shapes, ids).size;
    return { board: { ...b, sk: { ...b.sk, shapes: eraseShapes(b.sk.shapes, ids) }, tool: "select", draft: null, last: "erase", sel: null }, msg: { kind: "info", text: `Erased ${plural(n, "shape")}.` } };
  }
  if (d.kind === "join") return makeJoin(b, ids);
  if (d.kind === "explode") {
    const r = explodeShapes(b.sk, ids, newIdFor(b));
    if ("error" in r) return err(b, r.error);
    const flat = r.wasSolid ? ` ${r.wasSolid === 1 ? "It was" : `${r.wasSolid} were`} solid or a hole: now flat drawing lines. J joins them back into one outline.` : "";
    return { board: { ...b, sk: r.sketch, tool: "select", draft: null, last: "explode", sel: null }, keepLayers: true, msg: { kind: r.wasSolid ? "warn" : "info", text: `Exploded ${plural(r.exploded, "shape")} into ${plural(r.made.length, "piece")}.${flat}` } };
  }
  return { board: { ...b, draft: { ...d, chosen: true } } };
}
/** Join: makes it (one undo step). What cannot be joined changes nothing, and the picks stay. */
function makeJoin(b: Board, ids: string[]): Step {
  const r = joinShapes(b.sk, ids);
  if ("error" in r) return err(b, r.error);
  const board: Board = { ...b, sk: r.sketch, tool: "select", draft: null, last: "join", sel: r.made[0] };
  const what = r.made.length === 1 ? `Joined ${plural(r.used, "shape")} into one` : `Joined ${plural(r.used, "shape")} into ${r.made.length}`;
  let is = ": still open, so a flat drawing line.";
  if (r.closed.length === 1 && r.made.length === 1) {
    const op = resolveSketch(r.sketch).get(r.made[0])?.op, h = r.sketch.shapes.find((s) => s.id === r.made[0])!.h;
    is = op === "cut" ? " closed outline: it is inside another shape, so it is a hole." : ` closed outline: solid, ${r3(h)} mm high.`;
  } else if (r.made.length > 1) is = `; ${r.closed.length} closed.`;
  const left = r.left ? ` ${plural(r.left, "shape")} left as ${r.left === 1 ? "it was: its ends touch" : "they were: their ends touch"} nothing else picked.` : "";
  return { board, made: r.made[0], keepLayers: true, msg: { kind: r.left ? "warn" : "info", text: what + is + left } };
}
/** Edits: the second point (move, copy, or the angle of a rotation shown by a point). */
function editPoint(b: Board, d: NonNullable<Draft>, p: SkPt, newId: () => string): Step {
  const ids = d.ids ?? [];
  if (!d.chosen) return err(b, "Click the shapes to pick them, then Enter.");
  if (d.kind === "array" && (!d.round || d.pts.length)) return err(b, d.round ? "Type how many in all (e.g. 6)." : d.pathA ? (d.target ? "Type how many in all (e.g. 5)." : "Click the path to copy along.") : d.grid ? "Type the spacing (e.g. 20, or 20,15)." : "Type how many across and up (e.g. 4x3), P to go round a centre, or PA to go along a path.");
  if (d.disp) return err(b, "Type the displacement as dx,dy (e.g. 20,10) and Enter.");
  if (!d.pts.length) return { board: { ...b, draft: { ...d, pts: [p] } } };
  if (d.kind === "align") {
    if (d.pts.length >= 4) return err(b, "Type Y to scale the shapes, or N (or Enter) to keep their size.");
    if (d.pts.length === 3 && dist(p, d.pts[1]) < 1e-9) return err(b, "That is the first destination point: pick a second, different one.");
    if (d.pts.length === 2 && dist(p, d.pts[0]) < 1e-9) return err(b, "That is the first source point: pick a second, different one.");
    return { board: { ...b, draft: { ...d, pts: [...d.pts, p] } } };
  }
  if (d.kind === "mirror") {
    if (d.pts.length > 1) return err(b, "Type Y to erase the originals, or N (or Enter) to keep them.");
    if (dist(p, d.pts[0]) < 1e-9) return err(b, "The mirror line needs two different points.");
    return { board: { ...b, draft: { ...d, pts: [d.pts[0], p] } } };
  }
  const base = d.pts[0], delta: SkPt = [p[0] - base[0], p[1] - base[1]];
  const n = withGroups(b.sk.shapes, ids).size;
  if (d.kind === "move") {
    if (dist(p, base) < 1e-9) return err(b, "That is the base point: the shapes would not move.");
    const shapes = moveShapes(b.sk.shapes, ids, delta);
    return { board: { ...b, sk: { ...b.sk, shapes }, tool: "select", draft: null, last: "move" }, made: ids[0], msg: { kind: "info", text: `Moved ${plural(n, "shape")} by ${r3(delta[0])}, ${r3(delta[1])} mm.` } };
  }
  if (d.kind === "copy") {
    if (dist(p, base) < 1e-9) return err(b, "That is the base point: the copy would sit on the original.");
    const r = copyShapes(b.sk.shapes, ids, delta, newId);
    // Keeps going: more copies from the same base point, until Enter or Esc.
    return { board: { ...b, sk: { ...b.sk, shapes: r.shapes }, last: "copy" }, made: r.made[0], keepLayers: true, msg: { kind: "info", text: `Copied ${plural(n, "shape")} by ${r3(delta[0])}, ${r3(delta[1])} mm. Click again for another copy, Enter to end.` } };
  }
  if (d.kind === "rotate" && d.refRot && d.rref === undefined) {
    if (!d.rrefP) return { board: { ...b, draft: { ...d, rrefP: p } } };
    if (dist(p, d.rrefP) < 1e-9) return err(b, "The reference line needs two different points.");
    return { board: { ...b, draft: { ...d, rref: r3(angleOf(d.rrefP, p)) } } };
  }
  if (d.kind === "rotate") {
    if (dist(p, base) < 1e-9) return err(b, "Click away from the centre to show the angle, or type it.");
    return turnBy(b, d, r3(angleOf(base, p) - (d.rref ?? 0)), newId);
  }
  return err(b, d.kind === "scale" ? "Type the scale factor (e.g. 2), or R for reference lengths." : "Click the shapes to pick them, then Enter.");
}
function turnBy(b: Board, d: NonNullable<Draft>, deg: number, newId: () => string): Step {
  const n = withGroups(b.sk.shapes, d.ids ?? []).size;
  // By reference, the turn is the new angle less the reference one: shown the short way round.
  if (d.refRot) deg = Math.round((((deg % 360) + 540) % 360 - 180) * 1000) / 1000 + 0;
  if (d.rcopy) {
    // C: a turned copy; the originals stay where they are.
    const c = copyShapes(b.sk.shapes, d.ids ?? [], [0, 0], newId), r = rotateShapes(c.shapes, c.made, d.pts[0], deg);
    if ("error" in r) return err(b, r.error);
    return { board: { ...b, sk: { ...b.sk, shapes: r.shapes }, tool: "select", draft: null, last: "rotate" }, made: c.made[0], keepLayers: true, msg: { kind: "info", text: `Turned a copy of ${plural(n, "shape")} ${deg}° round ${d.pts[0].join(", ")}; the originals stay.` } };
  }
  const r = rotateShapes(b.sk.shapes, d.ids ?? [], d.pts[0], deg);
  if ("error" in r) return err(b, r.error);
  return { board: { ...b, sk: { ...b.sk, shapes: r.shapes }, tool: "select", draft: null, last: "rotate" }, made: d.ids?.[0], msg: { kind: "info", text: `Turned ${plural(n, "shape")} ${deg}° round ${d.pts[0].join(", ")}.` } };
}
/** ALIGN: moved (and with a second pair, turned; with `scale`, scaled) so the source points land on the destinations. */
function makeAlign(b: Board, d: NonNullable<Draft>, scale: boolean): Step {
  const [s1, d1, s2, d2] = d.pts, ids = d.ids ?? [];
  const r = alignShapes(b.sk.shapes, ids, s1, d1, s2 && d2 ? [s2, d2] : null, scale);
  if ("error" in r) return err(b, r.error);
  const n = withGroups(b.sk.shapes, ids).size, what = [`moved by ${r3(d1[0] - s1[0])}, ${r3(d1[1] - s1[1])} mm`];
  if (r.deg) what.push(`turned ${r3(r.deg)}°`);
  if (r.k !== 1) what.push(`scaled ×${r3(r.k)}`);
  return { board: { ...b, sk: { ...b.sk, shapes: r.shapes }, tool: "select", draft: null, last: "align" }, made: ids[0], msg: { kind: "info", text: `Aligned ${plural(n, "shape")}: ${what.join(", ")}.` } };
}
function scaleBy(b: Board, d: NonNullable<Draft>, k: number): Step {
  const r = scaleShapes(b.sk.shapes, d.ids ?? [], d.pts[0], k);
  if ("error" in r) return err(b, r.error);
  const n = withGroups(b.sk.shapes, d.ids ?? []).size;
  return { board: { ...b, sk: { ...b.sk, shapes: r.shapes }, tool: "select", draft: null, last: "scale" }, made: d.ids?.[0], msg: { kind: "info", text: `Scaled ${plural(n, "shape")} by ${r3(k)} round ${d.pts[0].join(", ")} (heights unchanged).` } };
}
/** Mirror: makes it (one undo step), keeping the originals or not. */
function makeMirror(b: Board, d: NonNullable<Draft>, keep: boolean, newId: () => string): Step {
  const r = mirrorShapes(b.sk, d.ids ?? [], d.pts[0], d.pts[1], keep, newId);
  if ("error" in r) return err(b, r.error);
  return { board: { ...b, sk: r.sketch, tool: "select", draft: null, last: "mirror" }, made: r.made[0], keepLayers: true, msg: { kind: "info", text: `Mirrored ${plural(r.made.length, "shape")}; the originals ${keep ? "stay" : "are gone"}.` } };
}

/** Trim: removes the piece at p (within `reach` mm of a shape's edge), one undo step; the tool stays on. */
export function trimClick(b: Board, p: SkPt, reach: number, newId: () => string, shift = false): Step {
  if (b.tool !== "trim") return { board: b };
  if (b.draft?.rm) return eraseHere(b, p, reach);
  // Shift: extend instead (AutoCAD's Shift-select).
  return shift ? extendHere(b, p, reach, "trim") : trimHere(b, p, reach, newId);
}
/** TRIM, R: the shape under p is erased; then back to trimming. */
function eraseHere(b: Board, p: SkPt, reach: number): Step {
  const id = trimPick(b.sk, p, reach);
  if (!id) return err(b, "Nothing there: click right on the shape to erase.");
  const s = b.sk.shapes.find((x) => x.id === id)!, why = lockedWhy(b.sk, s);
  if (why) return err(b, why);
  const n = withGroups(b.sk.shapes, [id]).size;
  return { board: { ...b, sk: { ...b.sk, shapes: eraseShapes(b.sk.shapes, [id]) }, draft: { kind: "trim", pts: [] }, sel: b.sel === id ? null : b.sel }, msg: { kind: "info", text: `Erased ${plural(n, "shape")}. Back to trimming.` } };
}
function trimHere(b: Board, p: SkPt, reach: number, newId: () => string): Step {
  const id = trimPick(b.sk, p, reach);
  if (!id) return err(b, "Nothing there: click right on the piece to remove.");
  const why = lockedWhy(b.sk, b.sk.shapes.find((s) => s.id === id));
  if (why) return err(b, why);
  const r = trimAt(b.sk, id, p, newId);
  if ("error" in r) return err(b, r.error);
  return { board: { ...b, sk: r.sketch, last: "trim" }, keepLayers: true, msg: r.opened
    ? { kind: "warn", text: "Trimmed. The shape is open now, so it is a flat drawing line: no longer solid, and no longer a hole. U undoes it." }
    : { kind: "info", text: "Trimmed." } };
}

/** Extend: grows the end nearest to p (within `reach` mm of a shape), one undo step; the tool stays on. */
export function extendClick(b: Board, p: SkPt, reach: number, newId?: () => string, shift = false): Step {
  if (b.tool !== "extend") return { board: b };
  // Shift: trim instead (AutoCAD's Shift-select).
  return shift && newId ? trimHere(b, p, reach, newId) : extendHere(b, p, reach, "extend");
}
function extendHere(b: Board, p: SkPt, reach: number, last: "trim" | "extend"): Step {
  const id = trimPick(b.sk, p, reach, canExtend);
  if (!id) return err(b, "Nothing there: click right on a line, an arc or an open polyline, near the end to extend.");
  const why = lockedWhy(b.sk, b.sk.shapes.find((s) => s.id === id));
  if (why) return err(b, why);
  const r = extendAt(b.sk, id, p);
  if ("error" in r) return err(b, r.error);
  return { board: { ...b, sk: r.sketch, last }, keepLayers: true, msg: { kind: "info", text: `Extended by ${r3(r.by)} mm.` } };
}

/** TRIM / EXTEND, F: a point of the fence (clicked or typed). */
export function fencePoint(b: Board, p: SkPt): Step {
  const d = b.draft;
  if ((d?.kind !== "trim" && d?.kind !== "extend") || !d.fence) return { board: b };
  if (d.pts.length && dist(d.pts[d.pts.length - 1], p) < 1e-6) return err(b, "That is the point before: click somewhere else, or Enter.");
  return { board: { ...b, draft: { ...d, pts: [...d.pts, p] } } };
}
/** TRIM / EXTEND, Enter on a fence: everything it crosses is trimmed or extended, as one undo step. */
function fenceApply(b: Board, d: NonNullable<Draft>, newId: () => string): Step {
  const trim = d.kind === "trim", r = trim ? fenceTrim(b.sk, d.pts, newId) : fenceExtend(b.sk, d.pts);
  const back: Board = { ...b, draft: { kind: d.kind, pts: [] } };
  if ("error" in r) return err(back, r.error);
  const skipped = r.skipped ? ` ${plural(r.skipped, "shape")} it crosses could not be ${trim ? "trimmed" : "extended"} (nothing to ${trim ? "trim" : "extend"} to).` : "";
  const text = `${trim ? "Trimmed" : "Extended"} ${plural(r.done, trim ? "piece" : "shape")} along the fence.${skipped}${r.opened ? " A closed shape is open now: a flat drawing line, no longer solid or a hole." : ""} U undoes it.`;
  return { board: { ...back, sk: r.sketch, last: d.kind as Special }, keepLayers: true, msg: { kind: r.opened || r.skipped ? "warn" : "info", text } };
}

/** Array: typed text: how many, then the spacing; or, round a centre, the centre and then how many. */
function arrayText(b: Board, d: NonNullable<Draft>, t: string, cursor: SkPt | null, newId: () => string): Step {
  const ids = d.ids ?? [], text = t.replace(/\s+/g, "");
  const done = (r: ArrayResult, what: string): Step => ("error" in r ? err(b, r.error)
    : { board: { ...b, sk: { ...b.sk, shapes: r.shapes }, tool: "select", draft: null, last: "array" }, made: ids[0], keepLayers: true, msg: { kind: "info", text: `Array made: ${what}, ${plural(r.made.length, "new shape")}.` } });
  if (d.round) {
    if (!d.pts.length) { const res = parsePoint(t, null, cursor); return "error" in res ? err(b, res.error) : editPoint(b, d, res.pt, newId); }
    const [n, a, extra] = text.split("<"), count = num(n ?? ""), angle = a === undefined ? 360 : num(a);
    if (count === null || angle === null || extra !== undefined || !Number.isInteger(count)) return err(b, "Type how many in all as a whole number (6), or with the angle to spread them over (5<180).");
    return done(arrayRound(b.sk.shapes, ids, d.pts[0], count, angle, !!d.upright, newId), `${count} round ${d.pts[0].join(", ")}${Math.abs(angle) === 360 ? "" : ` over ${angle}°`}`);
  }
  if (d.pathA) {
    if (!d.target) return err(b, "Click the path to copy along first.");
    const count = num(text);
    if (count === null || !Number.isInteger(count)) return err(b, "Type how many in all along the path as a whole number (e.g. 5).");
    return done(arrayPath(b.sk.shapes, ids, d.target, count, !!d.align, newId), `${count} along the path${d.align ? ", turned with it" : ""}`);
  }
  if (!d.grid) {
    const m = /^(\d+)(?:[x*,×](\d+))?$/i.exec(text), cols = Number(m?.[1]), rows = Number(m?.[2] ?? 1);
    if (!m || cols < 1 || rows < 1) return err(b, "Type how many across and up as whole numbers (e.g. 4x3), P to go round a centre, or PA to go along a path.");
    if (cols * rows < 2) return err(b, "An array needs at least 2 in all, the original included.");
    return { board: { ...b, draft: { ...d, grid: [cols, rows] } } };
  }
  const gap = text.split(",").map(num), [cols, rows] = d.grid, dx = gap[0], dy = gap.length > 1 ? gap[1] : dx;
  if (gap.length > 2 || dx === null || dy === null) return err(b, "Type the spacing in mm: 20, or 20,15 (across, up).");
  if (Math.abs(dx) * cols > LIMIT || Math.abs(dy) * rows > LIMIT) return err(b, `That goes too far: points must be within ±${LIMIT} mm.`);
  return done(arrayGrid(b.sk.shapes, ids, cols, rows, dx, dy, newId), `${cols} across and ${rows} up`);
}

/** Edits: typed text once the shapes are picked. */
function editText(b: Board, d: NonNullable<Draft>, t: string, cursor: SkPt | null, newId: () => string): Step {
  if (!d.chosen) return err(b, "Click the shapes to pick them, then Enter.");
  if (d.kind === "array") return arrayText(b, d, t, cursor, newId);
  const v = num(t);
  if (d.pts.length && d.kind === "rotate" && v !== null) {
    if (Math.abs(v) > 3600) return err(b, "Type an angle in degrees, e.g. 90 or -45.");
    if (d.refRot && d.rref === undefined) return { board: { ...b, draft: { ...d, rref: r3(v), rrefP: undefined } } };
    return turnBy(b, d, r3(v - (d.rref ?? 0)), newId);
  }
  if (d.disp) {
    // D: what is typed is the displacement itself (from 0,0); clicks are refused in editPoint.
    const res = parsePoint(t, [0, 0], cursor);
    return "error" in res ? err(b, res.error) : editPoint(b, { ...d, disp: undefined }, res.pt, newId);
  }
  if (d.kind === "align") {
    if (d.pts.length >= 4) return err(b, "Type Y to scale the shapes, or N (or Enter) to keep their size.");
    const res = parsePoint(t, d.pts.at(-1) ?? null, cursor);
    return "error" in res ? err(b, res.error) : editPoint(b, d, res.pt, newId);
  }
  if (d.pts.length && d.kind === "scale") {
    if (v === null) return err(b, d.refAsk ? "Type a length in mm." : "Type the scale factor as a number (e.g. 2), or R.");
    if (!(v > 0)) return err(b, d.refAsk ? "A length must be above 0." : "The scale factor must be above 0 (0.5 halves, 2 doubles).");
    if (v > LIMIT) return err(b, `That is too big: under ${LIMIT}.`);
    if (d.refAsk && d.ref === undefined) return { board: { ...b, draft: { ...d, ref: r3(v) } } };
    return scaleBy(b, d, d.refAsk ? v / d.ref! : v);
  }
  if (d.kind === "mirror" && d.pts.length > 1) return err(b, "Type Y to erase the originals, or N (or Enter) to keep them.");
  // A point: the base point, or the second point (@ is from the base point).
  const res = parsePoint(t, d.pts[0] ?? null, cursor);
  if ("error" in res) return err(b, res.error);
  return editPoint(b, d, res.pt, newId);
}

/** Polygon: makes it from the typed or clicked size. */
function makePolygon(b: Board, d: NonNullable<Draft>, def: Defaults, newId: () => string, r: number, toward?: SkPt): Step {
  if (!(r > 0)) return err(b, "The polygon needs a size above 0.");
  if (r > LIMIT) return err(b, `The polygon must be smaller than ${LIMIT} mm.`);
  const pts = regularPolygon(d.pts[0], d.sides!, r, !!d.flats, toward);
  const s: SkShape = { ...newShape("poly", pts, def, newId), name: `${d.sides}-sided polygon` };
  const step = addShapes(b, "poly", [s]);
  if (step.msg) return step;
  const across = d.flats ? 2 * r : 2 * r * Math.cos(Math.PI / d.sides!);
  // The tool stays on with the same sides, for the next polygon (Esc ends it).
  return { ...step, board: { ...step.board, draft: { kind: "polygon", pts: [], sides: d.sides, ...(d.flats ? { flats: true as const } : {}) }, last: "polygon", polyN: d.sides }, msg: { kind: "info", text: `${d.sides}-sided polygon, ${r3(d.flats ? r / Math.cos(Math.PI / d.sides!) * 2 : 2 * r)} mm across corners${d.sides! % 2 === 0 ? `, ${r3(across)} mm across flats` : ""}.` } };
}
function polygonText(b: Board, d: NonNullable<Draft>, t: string, cursor: SkPt | null, def: Defaults, newId: () => string): Step {
  const v = num(t);
  if (!d.sides) {
    if (v === null || !Number.isInteger(v)) return err(b, "Type the number of sides as a whole number (e.g. 6).");
    if (v < 3 || v > 64) return err(b, "A polygon has 3 to 64 sides.");
    return { board: { ...b, draft: { ...d, sides: v } } };
  }
  if (d.pts.length && v !== null) return makePolygon(b, d, def, newId, r3(v));
  const res = parsePoint(t, d.pts[0] ?? null, cursor);
  if ("error" in res) return err(b, res.error);
  return pointInput(b, res.pt, def, newId);
}

/**
 * Fillet: what was clicked (from the board's picking): a corner (`vertex`, an index into
 * fillet.cornerPoints of the shape) or a shape (`id`) at point `at`; nothing when the click hit nothing.
 */
export function filletPick(b: Board, pick: { id?: string; vertex?: number; at: SkPt; /** Shift held: the second line meets the first in a sharp corner (radius 0). */ sharp?: boolean }, newId: () => string): Step {
  const d = b.draft;
  if (b.tool !== "fillet" || d?.kind !== "fillet") return { board: b };
  if (d.radius === undefined) return err(b, "Type the fillet radius first (e.g. 3) and Enter.");
  const r = d.radius, s = pick.id ? b.sk.shapes.find((x) => x.id === pick.id) : undefined;
  if (!s) return err(b, d.target ? "Nothing there: click the second line." : "Nothing there: click a corner, or a line.");
  const why = lockedWhy(b.sk, s);
  if (why) return err(b, why);
  const done = (shapes: SkShape[], made?: string): Step => ({ board: { ...b, sk: { ...b.sk, shapes }, draft: { kind: "fillet", pts: [], radius: r, ...(d.all ? { all: true as const } : {}) }, last: "fillet", filletR: r }, ...(made ? { made } : {}) });
  // The second of two lines.
  if (d.target) {
    const first = b.sk.shapes.find((x) => x.id === d.target);
    if (!first || !d.pts[0]) return err(b, "Click the first line again.");
    return linesJoined(b, done, first, d.pts[0], s, pick.at, pick.sharp ? 0 : r, newId);
  }
  // A corner, or (P) every corner of a shape.
  if (d.all || pick.vertex !== undefined) {
    if (s.kind === "line") return err(b, d.all ? "P rounds every corner of a rectangle or polyline: click one of those." : "Click the first line away from its ends, or a corner of a rectangle or polyline.");
    const res = d.all ? filletAll(s, r) : filletCorner(s, pick.vertex!, r);
    if ("error" in res) return err(b, res.error);
    return done(b.sk.shapes.map((x) => (x.id === s.id ? res.shape : x)), s.id);
  }
  // The first of two lines.
  if (s.kind === "line") return { board: { ...b, draft: { ...d, target: s.id, pts: [pick.at] } } };
  return err(b, canRound(s) ? "Click right on a corner to round it (or type P, then click the shape, for every corner)." : "Fillet works on corners of rectangles and polylines, and between two lines.");
}

/**
 * Two lines joined by a fillet arc of radius r (0: a sharp corner, which always trims them). With No trim the
 * lines stay as they are and only the arc is added.
 */
function linesJoined(b: Board, done: (shapes: SkShape[], made?: string) => Step, first: SkShape, at1: SkPt, s: SkShape, at2: SkPt, r: number, newId: () => string): Step {
  const res = filletLines(first, at1, s, at2, r, newId);
  if ("error" in res) return err(b, res.error);
  const trim = !b.noTrim || !res.arc;
  const changed = new Map(trim ? res.lines.map((l) => [l.id, l]) : []);
  const shapes = b.sk.shapes.filter((x) => !trim || !res.removed.includes(x.id)).map((x) => changed.get(x.id) ?? x);
  const step = done(res.arc ? [...shapes, res.arc] : shapes, res.arc?.id ?? first.id);
  const notes = [res.semi ? `A half circle Ø${res.semi} mm joins the parallel lines (its size is the gap between them).` : "", !r ? "Sharp corner: the lines now meet." : ""].filter(Boolean);
  if (!trim) notes.push("No trim: the lines were left as they are.");
  return notes.length ? { ...step, msg: { kind: "info", text: notes.join(" ") } } : step;
}

/** Chamfer: what was clicked, as for filletPick (Shift held on the second line: a sharp corner). */
export function chamferPick(b: Board, pick: { id?: string; vertex?: number; at: SkPt; sharp?: boolean }, newId: () => string): Step {
  const d = b.draft;
  if (b.tool !== "chamfer" || d?.kind !== "chamfer") return { board: b };
  if (!d.cham) return err(b, "Type the chamfer distance first (e.g. 2) and Enter.");
  const size = d.cham, s = pick.id ? b.sk.shapes.find((x) => x.id === pick.id) : undefined;
  if (!s) return err(b, d.target ? "Nothing there: click the second line." : "Nothing there: click a corner, or a line.");
  const why = lockedWhy(b.sk, s);
  if (why) return err(b, why);
  const done = (sk: Sketch, made: string): Step => ({ board: { ...b, sk, draft: { kind: "chamfer", pts: [], cham: size, ...(d.all ? { all: true as const } : {}) }, last: "chamfer", chamferD: size }, made, keepLayers: true });
  if (d.target) {
    const first = b.sk.shapes.find((x) => x.id === d.target);
    if (!first || !d.pts[0]) return err(b, "Click the first line again.");
    if (pick.sharp) return linesJoined(b, (shapes, made) => done({ ...b.sk, shapes }, made ?? first.id), first, d.pts[0], s, pick.at, 0, newId);
    const res = chamferLines(first, d.pts[0], s, pick.at, size, newId);
    if ("error" in res) return err(b, res.error);
    if (b.noTrim) return { ...done({ ...b.sk, shapes: [...b.sk.shapes, res.cut] }, res.cut.id), msg: { kind: "info", text: "No trim: the lines were left as they are." } };
    const changed = new Map(res.lines.map((l) => [l.id, l]));
    return done({ ...b.sk, shapes: [...b.sk.shapes.filter((x) => !res.removed.includes(x.id)).map((x) => changed.get(x.id) ?? x), res.cut] }, res.cut.id);
  }
  if (d.all || pick.vertex !== undefined) {
    if (s.kind === "line") return err(b, d.all ? "P cuts every corner of a rectangle or polyline: click one of those." : "Click the first line away from its ends, or a corner of a rectangle or polyline.");
    const res = d.all ? chamferAll(s, size) : chamferCorner(s, pick.vertex!, size);
    if ("error" in res) return err(b, res.error);
    const dims = chamferDims(b.sk.dims, s.id, res.edges);
    return done({ ...b.sk, shapes: b.sk.shapes.map((x) => (x.id === s.id ? res.shape : x)), ...(dims ? { dims } : {}) }, s.id);
  }
  if (s.kind === "line") return { board: { ...b, draft: { ...d, target: s.id, pts: [pick.at] } } };
  return err(b, canRound(s) ? "Click right on a corner to cut it (or type P, then click the shape, for every corner)." : "Chamfer works on corners of rectangles and polylines, and between two lines.");
}

/** Plate: a click on a placed part (`id`, from the board's picking) adds it to the plate, or leaves it out again. */
export function platePick(b: Board, id: string | undefined): Step {
  const d = b.draft;
  if (b.tool !== "plate" || d?.kind !== "plate") return { board: b };
  if (d.dist === undefined) return err(b, `Type the margin first (e.g. 5) and Enter, or Enter for ${b.plateM ?? PLATE_MARGIN} mm.`);
  const g = groupOfShape(b.sk.shapes, id);
  if (!g) return err(b, "That is not a part: click on a placed component's board, or Enter for a plate under all of them.");
  const parts = d.parts ?? [];
  return { board: { ...b, draft: { ...d, parts: parts.includes(g) ? parts.filter((x) => x !== g) : [...parts, g] } } };
}
/** Plate: makes it (one undo step) and ends the command. */
function makePlate(b: Board, d: NonNullable<Draft>, def: Defaults, newId: () => string): Step {
  const m = d.dist ?? b.plateM ?? PLATE_MARGIN;
  const res = plateAround(b.sk.shapes, d.parts ?? [], m, def.h, newId);
  if ("error" in res) return err(b, res.error);
  const problem = shapeProblem(res.shape);
  if (problem) return err(b, problem);
  const [[x0, y0], [x1, y1]] = res.shape.pts, n = d.parts?.length || placedGroups(b.sk.shapes).length;
  const text = res.warn ?? `Plate ${r3(x1 - x0)} × ${r3(y1 - y0)} mm under ${n} part${n === 1 ? "" : "s"}, ${m} mm margin: their mounting holes go through it. Round its corners with F, then P.`;
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, res.shape] }, tool: "select", draft: null, last: "plate", plateM: m }, made: res.shape.id, msg: { kind: res.warn ? "warn" : "info", text } };
}

/** Offset: the shape clicked (`id`, from the board's picking; undefined when the click hit nothing). */
export function pickShape(b: Board, id: string | undefined): Step {
  const d = b.draft;
  if (b.tool !== "offset" || d?.kind !== "offset") return { board: b };
  if (!d.dist && !d.through) return err(b, "Type the offset distance first (e.g. 5) and Enter, or T to offset through a point.");
  const s = id ? b.sk.shapes.find((x) => x.id === id) : undefined;
  if (!s) return err(b, "Nothing there: click on the shape to offset.");
  if (!canOffset(s)) return err(b, s.kind === "text" ? "Text cannot be offset." : "Walls cannot be offset: draw a line or polyline along the wall and offset that.");
  if (d.eraseSrc) {
    const why = s.comp ? "A placed part's outline cannot be erased: type E to keep the shape offset, or offset another shape." : lockedWhy(b.sk, s);
    if (why) return err(b, why);
  }
  return { board: { ...b, draft: { ...d, target: s.id } } };
}
/** Offset: the copy of the picked shape on the side of p (one undo step); then the next shape can be picked. */
function offsetTo(b: Board, d: NonNullable<Draft>, p: SkPt, newId: () => string): Step {
  const s = b.sk.shapes.find((x) => x.id === d.target);
  if (!s || !(d.dist || d.through)) return err(b, "Click the shape to offset first.");
  // Through: the distance is from the shape to the point clicked.
  const path = d.through ? pathOf(s) : null, far = path ? r3(nearestOn(path, p).d) : d.dist!;
  if (d.through && !path) return err(b, "That shape cannot be offset through a point.");
  if (!(far >= 0.01)) return err(b, "That point is on the shape: click where the copy should pass, off the shape.");
  if (far > LIMIT) return err(b, `The offset must be smaller than ${LIMIT} mm.`);
  const r = offsetShape(s, far, p, newId);
  if ("error" in r) return err(b, r.error);
  const problem = shapeProblem(r.shape);
  if (problem) return err(b, problem);
  const shapes = [...(d.eraseSrc ? b.sk.shapes.filter((x) => x.id !== s.id) : b.sk.shapes), r.shape];
  const msg: Msg | undefined = d.through || d.eraseSrc ? { kind: "info", text: `Offset ${mmText(far)}${d.eraseSrc ? "; the shape offset was erased" : ""}.` } : undefined;
  return { board: { ...b, sk: { ...b.sk, shapes }, draft: { ...d, target: undefined }, last: "offset", offsetD: far, ...(d.eraseSrc && b.sel === s.id ? { sel: null } : {}) }, made: r.shape.id, keepLayers: true, ...(msg ? { msg } : {}) };
}
/** Offset: a typed distance, or (once a shape is picked) a typed side point. */
function offsetText(b: Board, d: NonNullable<Draft>, t: string, cursor: SkPt | null, newId: () => string): Step {
  if (!d.target) {
    const v = num(t);
    if (v === null) return err(b, d.dist ? "Click the shape to offset, or type a new distance." : "Type the offset distance as a number (e.g. 5).");
    if (!(v > 0)) return err(b, "The offset distance must be above 0.");
    if (v > LIMIT) return err(b, `The offset must be smaller than ${LIMIT} mm.`);
    return { board: { ...b, draft: { ...d, dist: r3(v), through: undefined } } };
  }
  const res = parsePoint(t, null, cursor);
  if ("error" in res) return err(b, res.error.startsWith("Type x,y") ? "Type the side point as x,y, or click on that side." : res.error);
  return offsetTo(b, d, res.pt, newId);
}
/** Starts placing a component (from the Part list, or typed after I). */
export function startInsert(b: Board, part: string): Step {
  const d = findPart(part);
  if (!d) return err(b, `No part called "${part}". Parts: ${PARTS_HELP}.`);
  return { board: { ...b, tool: "insert", draft: { kind: "insert", pts: [], part: d.id, rot: 0 } } };
}
/** Places the component being inserted with its lower-left corner at p: one undo step. */
function placePart(b: Board, p: SkPt, def: Defaults, newId: () => string): Step {
  const d = findPart(b.draft?.part ?? "");
  if (!d) return err(b, `Type which part first (${PARTS_HELP}).`);
  const mount = def.mount ?? "clear";
  const shapes = footprintShapes(d, p, b.draft?.rot ?? 0, mount, def.h, newId, newId());
  const note = placeNote(d, mount);
  // The tool stays on with the same part, so several can be placed; Esc ends it.
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, ...shapes] }, draft: { ...b.draft!, pts: [] }, last: "insert" }, made: shapes[0].id, msg: { kind: note.warn ? "warn" : "info", text: note.text } };
}

function newShape(kind: SkKind, pts: SkPt[], def: Defaults, newId: () => string, closed = false, open = false): SkShape {
  const s: SkShape = { id: newId(), kind, pts, h: kind === "wall" ? def.wallH : def.h,
    // A wall is never found inside a shape, so "automatic" means solid for it.
    op: kind === "wall" && def.op === "auto" ? "add" : def.op, v: 2,
    ...(kind === "wall" ? { thick: def.thick, ...(closed ? { closed: true } : {}) } : {}),
    ...(kind === "poly" && open ? { open: true as const } : {}) };
  // Lines, arcs and open polylines stay flat: never holes, never solids.
  if (isFlat(s)) s.op = "add";
  return s;
}
/** Adds the shapes one command made (one undo step), or explains why it cannot. */
function addShapes(b: Board, kind: SkKind, shapes: SkShape[]): Step {
  for (const s of shapes) { const problem = shapeProblem(s); if (problem) return err(b, problem); }
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, ...shapes] }, draft: null, last: kind }, made: shapes.at(-1)!.id };
}
function makeShape(b: Board, kind: SkKind, pts: SkPt[], def: Defaults, newId: () => string, closed = false, open = false): Step {
  return addShapes(b, kind, [newShape(kind, pts, def, newId, closed, open)]);
}

/** DIST: a point. The second one measures and the command waits for the next first point. */
function distPoint(b: Board, d: NonNullable<Draft>, p: SkPt): Step {
  if (!d.pts.length) return { board: { ...b, draft: { kind: "dist", pts: [p] } } };
  const a = d.pts[0];
  if (dist(a, p) < 1e-9) return err(b, "That is the first point: click or type a different one.");
  return { board: { ...b, draft: { kind: "dist", pts: [], shown: [a, p] }, last: "dist" }, msg: { kind: "info", text: `${distText(measureDist(a, p))}.` } };
}
/** AREA: the outline through the points clicked so far, measured (Enter, or a click on the first corner). */
export function areaClose(b: Board): Step {
  const d = b.draft;
  if (b.tool !== "area" || d?.kind !== "area") return { board: b };
  if (d.pts.length < 3) return err(b, "An area needs at least 3 corners.");
  const m = pointsArea(d.pts);
  if (m.area < 1e-9) return err(b, "Those corners are in a line: they hold no area.");
  return { board: { ...b, draft: { kind: "area", pts: [], shown: d.pts }, last: "area" }, msg: { kind: "info", text: `Area ${areaText(m.area)} · perimeter ${mmText(m.perimeter)} (${d.pts.length} corners).` } };
}
const KIND_WORD: Record<SkKind, string> = { poly: "Outline", rect: "Rectangle", circle: "Circle", wall: "Wall", line: "Line", arc: "Arc", text: "Text" };
/** AREA, after O: the shape clicked (`id`, from the board's picking). Shapes on locked layers can be measured. */
export function areaPick(b: Board, id: string | undefined): Step {
  const d = b.draft;
  if (b.tool !== "area" || d?.kind !== "area" || !d.obj) return { board: b };
  const s = id ? b.sk.shapes.find((x) => x.id === id) : undefined;
  if (!s) return err(b, "Nothing there: click on a shape.");
  const m = measureShape(s);
  if (!m) return err(b, "That shape cannot be measured: its rounded corners do not fit.");
  const name = s.name ?? (s.kind === "poly" && s.open ? "Polyline" : KIND_WORD[s.kind]);
  const holes = m.area !== undefined && resolveSketch(b.sk).get(s.id)?.op === "cut" ? " It is a hole." : "";
  return { board: { ...b, draft: { ...d, shown: undefined }, last: "area" }, made: s.id, msg: { kind: "info", text: shapeText(name, m) + holes } };
}

/** HATCH: a click inside shape `id` (from the board's picking: the smallest closed shape round the point). One undo step; the tool stays on. */
export function hatchPick(b: Board, id: string | undefined, newId: () => string): Step {
  const d = b.draft;
  if (b.tool !== "hatch" || d?.kind !== "hatch") return { board: b };
  const s = id ? b.sk.shapes.find((x) => x.id === id) : undefined;
  if (!s || !canHatch(s)) return err(b, "Click inside a closed shape: a rectangle, circle, polygon, closed outline or wall. Lines and text have no inside.");
  const why = lockedWhy(b.sk, s);
  if (why) return err(b, why);
  const set = d.hatch ?? HATCH_DEFAULT, had = (b.sk.hatches ?? []).find((h) => h.shape === s.id);
  const others = (b.sk.hatches ?? []).filter((h) => h.shape !== s.id);
  const keep = { ...b, draft: d, hatchSet: set, last: "hatch" as const };
  // The same hatch again: taken off.
  if (had && had.pattern === set.pattern && (set.pattern === "solid" || (had.gap === set.gap && had.ang === set.ang))) {
    const { hatches: _h, ...rest } = b.sk; void _h;
    return { board: { ...keep, sk: others.length ? { ...b.sk, hatches: others } : rest }, msg: { kind: "info", text: "Hatch taken off." } };
  }
  const h: SkHatch = { id: had?.id ?? newId(), shape: s.id, ...set };
  const sk = { ...b.sk, hatches: [...others, h] };
  if (hatchLines(sk, h) === null) return err(b, `${set.gap} mm is too close together for an area this big: type a bigger spacing (e.g. ${Math.max(1, set.gap * 4)}).`);
  return { board: { ...keep, sk }, msg: { kind: "info", text: `${had ? "Hatch changed" : "Hatched"}: ${HATCH_NAME[set.pattern]}${set.pattern === "solid" ? "" : `, ${set.gap} mm apart at ${set.ang}°`}. Drawing only: the 3D part does not change.` } };
}
/** HATCH: typed options. */
function hatchText(b: Board, d: NonNullable<Draft>, t: string): Step {
  const h = d.hatch ?? HATCH_DEFAULT, w = t.toUpperCase().replace(/\s+/g, "");
  const pat: Record<string, HatchPattern> = { L: "lines", LINES: "lines", X: "cross", CROSS: "cross", S: "solid", SOLID: "solid" };
  const set = (x: HatchSet): Step => ({ board: { ...b, draft: { ...d, hatch: x }, hatchSet: x } });
  if (pat[w]) return set({ ...h, pattern: pat[w] });
  if (w.startsWith("<")) {
    const a = num(w.slice(1));
    return a === null ? err(b, "Type the angle after <, e.g. <45.") : set({ ...h, ang: r3(((a % 180) + 180) % 180) });
  }
  const g = num(w);
  if (g === null) return err(b, "Click inside a shape; or L, X or S for the pattern, a number for the spacing (mm), <45 for the angle.");
  if (g < 0.2 || g > 100) return err(b, "The spacing must be from 0.2 to 100 mm.");
  return set({ ...h, gap: r3(g), pattern: h.pattern === "solid" ? "lines" : h.pattern });
}

/** TEXT: the steps after the start point: height, angle, then the words (typed, or Enter for the offered value). */
function textStep(b: Board, d: NonNullable<Draft>, t: string, def: Defaults, newId: () => string): Step {
  if (d.th === undefined) {
    const v = t ? num(t) : b.textH ?? TEXT_H;
    if (v === null) return err(b, "Type the letter height in mm (e.g. 5), or Enter.");
    if (v < 0.5 || v > 1000) return err(b, "Letters must be 0.5 to 1000 mm high (2 mm is the smallest a 0.4 mm nozzle prints clearly).");
    return { board: { ...b, draft: { ...d, th: r3(v) } } };
  }
  if (d.ang === undefined) {
    const v = t ? num(t) : 0;
    if (v === null) return err(b, "Type the angle in degrees (0 reads left to right), or Enter for 0.");
    return { board: { ...b, draft: { ...d, ang: r3(((v % 360) + 360) % 360) } } };
  }
  if (!t) return err(b, "Type the text first, then Enter (Esc cancels).");
  const words = t.slice(0, 200), s: SkShape = { ...newShape("text", textPoints(d.pts[0], d.th, d.ang), def, newId), text: words };
  const step = addShapes(b, "text", [s]);
  if (step.msg) return step;
  const miss = missingChars(words);
  return { ...step, board: { ...step.board, textH: d.th }, msg: miss.length ? { kind: "warn", text: `Text placed. The font has no ${miss.join(" ")}: drawn as ?.` } : { kind: "info", text: `Text placed: ${d.th} mm capitals. Click for the next text, or Esc.` } };
}
/** ELLIPSE: the other half-axis, typed or shown by a point (its distance from the first axis). */
function makeEllipse(b: Board, d: NonNullable<Draft>, def: Defaults, newId: () => string, minor: number): Step {
  const [c, e] = d.pts, a = dist(c, e);
  if (!(minor > 0.05)) return err(b, "The other half-axis must be above 0: type its length, e.g. 15.");
  if (minor > LIMIT) return err(b, `The ellipse must be smaller than ${LIMIT} mm.`);
  const s: SkShape = { ...newShape("poly", ellipsePoints(c, e, minor), def, newId), name: "Ellipse" };
  const step = addShapes(b, "poly", [s]);
  if (step.msg) return step;
  return { ...step, board: { ...step.board, last: "ellipse" }, msg: { kind: "info", text: `Ellipse ${r3(2 * Math.max(a, minor))} × ${r3(2 * Math.min(a, minor))} mm, made of ${s.pts.length} corners on the true curve (never more than 0.01 mm inside it).` } };
}

/** STRETCH: a point: the window's two corners, the base point, then the second point, which stretches (one undo step). */
function stretchPoint(b: Board, p: SkPt): Step {
  const pts = b.draft?.pts ?? [];
  if (pts.length === 1 && (Math.abs(p[0] - pts[0][0]) < 1e-9 || Math.abs(p[1] - pts[0][1]) < 1e-9)) return err(b, "The window needs width and height: the opposite corner must differ in both x and y.");
  if (pts.length < 3) return { board: { ...b, draft: { kind: "stretch", pts: [...pts, p] } } };
  const base = pts[2], delta: SkPt = [r3(p[0] - base[0]), r3(p[1] - base[1])];
  if (!delta[0] && !delta[1]) return err(b, "That is the base point: nothing would move.");
  const r = stretchShapes(b.sk, pts[0], pts[1], delta);
  if ("error" in r) return err(b, r.error);
  const what = [r.stretched ? `stretched ${plural(r.stretched, "shape")}` : "", r.moved ? `moved ${plural(r.moved, "shape")} whole` : ""].filter(Boolean).join(", ");
  return { board: { ...b, sk: r.sketch, tool: "select", draft: null, last: "stretch" }, keepLayers: true, msg: { kind: "info", text: `${what[0].toUpperCase()}${what.slice(1)} by ${delta[0]}, ${delta[1]} mm.` } };
}
/** BREAK: the shape picked by the first click (`id`, from the board's picking: the nearest edge) at point `at`. */
export function breakPick(b: Board, id: string | undefined, at: SkPt): Step {
  if (b.tool !== "break") return { board: b };
  if (!id) return err(b, "Nothing there: click right on the line, arc or outline to break.");
  const s = b.sk.shapes.find((x) => x.id === id);
  const why = lockedWhy(b.sk, s);
  if (why) return err(b, why);
  if (s?.comp) return err(b, "A placed part is a real component: it cannot be broken.");
  if (s?.kind === "wall") return err(b, "Walls cannot be broken: draw two walls instead.");
  return { board: { ...b, draft: { kind: "break", pts: [at], target: id } } };
}
/** BREAK: the second point: takes out the piece between (one undo step); the tool stays on for the next break. */
function breakTo(b: Board, p: SkPt, newId: () => string): Step {
  const d = b.draft;
  if (!d?.target || !d.pts.length) return err(b, "Click the shape to break first.");
  const r = breakAt(b.sk, d.target, d.pts[0], p, newId);
  if ("error" in r) return err(b, r.error);
  const split = r.removed.length < 2 || r.removed.every((q) => dist(q, r.removed[0]) < 1e-6);
  return { board: { ...b, sk: r.sketch, draft: { kind: "break", pts: [] }, last: "break" }, keepLayers: true, msg: r.opened
    ? { kind: "warn", text: "Broken. The shape is open now, so it is a flat drawing line: no longer solid, and no longer a hole. U undoes it." }
    : { kind: "info", text: split ? "Broken in two at that point." : "Broken: the piece between the two points is gone." } };
}

/** A point given by a click (already snapped) or by typing. */
export function pointInput(b: Board, p: SkPt, def: Defaults, newId: () => string): Step {
  if (b.tool === "select") return { board: b };
  if (b.tool === "insert") return placePart(b, p, def, newId);
  if (b.tool === "fillet") return err(b, "Click a corner of a rectangle or polyline, or a line.");
  if (b.tool === "chamfer") return err(b, "Click a corner of a rectangle or polyline, or a line.");
  if (b.tool === "plate") return err(b, "Click a placed part, or Enter.");
  if (b.tool === "trim") return trimClick(b, p, TYPED_REACH, newId);
  if (b.tool === "extend") return extendClick(b, p, TYPED_REACH);
  if (isEdit(b.tool) && b.draft) return editPoint(b, b.draft, p, newId);
  if (b.tool === "dist" && b.draft) return distPoint(b, b.draft, p);
  if (b.tool === "area" && b.draft) {
    if (b.draft.obj) return err(b, "Click on a shape to measure it, or Esc.");
    if (b.draft.pts.length && dist(p, b.draft.pts.at(-1)!) < 1e-9) return err(b, "That point is the same as the last one.");
    return { board: { ...b, draft: { kind: "area", pts: [...b.draft.pts, p] } } };
  }
  if (b.tool === "zoom") return err(b, "Type E (or Enter) to show the whole plan.");
  if (b.tool === "stretch") return stretchPoint(b, p);
  if (b.tool === "hatch") return err(b, "Click inside a closed shape to hatch it.");
  if (b.tool === "ellipse") {
    const g = b.draft?.kind === "ellipse" ? b.draft : { kind: "ellipse" as const, pts: [] };
    if (g.pts.length < 2) {
      if (g.pts.length === 1 && dist(g.pts[0], p) < 0.05) return err(b, "The axis needs a length: click or type a point away from the centre.");
      return { board: { ...b, draft: { ...g, pts: [...g.pts, p] } } };
    }
    // The other half-axis: how far the point is from the line of the first axis.
    const [c, e] = g.pts, a = dist(c, e);
    return makeEllipse(b, g, def, newId, r3(Math.abs((e[0] - c[0]) * (p[1] - c[1]) - (e[1] - c[1]) * (p[0] - c[0])) / a));
  }
  if (b.tool === "text" && b.draft?.kind === "text" && b.draft.pts.length) {
    // A click shows the height (its distance from the start), then the angle (its direction).
    const g = b.draft, base = g.pts[0];
    if (g.th === undefined) return textStep(b, g, String(r3(dist(base, p))), def, newId);
    if (g.ang === undefined) return textStep(b, g, String(dist(base, p) < 1e-9 ? 0 : r3(angleOf(base, p))), def, newId);
    return err(b, "Type the text, then Enter.");
  }
  if (b.tool === "break") return b.draft?.target ? breakTo(b, p, newId) : breakPick(b, trimPick(b.sk, p, TYPED_REACH), p);
  if (b.tool === "dim") return b.draft?.dimT ? placeDim(b, b.draft, p, newId) : err(b, "Click right on an edge, a circle or an arc to measure it.");
  if (b.tool === "polygon") {
    const g = b.draft;
    if (g?.kind !== "polygon" || !g.sides) return err(b, `Type the number of sides first (e.g. 6) and Enter, or Enter for ${b.polyN ?? 6}.`);
    if (!g.pts.length) return { board: { ...b, draft: { ...g, pts: [p] } } };
    return makePolygon(b, g, def, newId, r3(dist(g.pts[0], p)), p);
  }
  if (b.tool === "offset") {
    const o = b.draft;
    if (o?.kind !== "offset" || !(o.dist || o.through)) return err(b, "Type the offset distance first (e.g. 5) and Enter, or T to offset through a point.");
    if (!o.target) return err(b, "Click the shape to offset first.");
    return offsetTo(b, o, p, newId);
  }
  const d = b.draft;
  if (!d) return { board: { ...b, draft: { kind: b.tool, pts: [p] } } };
  if (!d.pts.length) return { board: { ...b, draft: { ...d, pts: [p] } } };
  const first = d.pts[0], last = d.pts.at(-1)!;
  if (d.kind === "rect") {
    if (Math.abs(p[0] - first[0]) < 1e-9 || Math.abs(p[1] - first[1]) < 1e-9) return err(b, "The rectangle has no area: the opposite corner must differ in both x and y.");
    return makeShape(b, "rect", [first, p], def, newId);
  }
  if (d.kind === "circle") {
    if (dist(p, first) < 1e-9) return err(b, "The circle needs a size above 0.");
    return makeShape(b, "circle", [first, p], def, newId);
  }
  if (d.kind === "arc") {
    if (dist(p, last) < 1e-9) return err(b, "That point is the same as the last one.");
    if (d.pts.length === 1) return { board: { ...b, draft: { ...d, pts: [...d.pts, p] } } };
    if (d.centre) {
      const pts = arcFromCentre(first, last, p);
      if (!pts) return err(b, "The end must be in a different direction from the start.");
      return makeShape(b, "arc", pts, def, newId);
    }
    if (dist(p, first) < 1e-9) return err(b, "The end of an arc cannot be its start: use C (circle) for a full circle.");
    if (!arcGeom(first, last, p)) return err(b, "The three points are in a line: no arc passes through them.");
    return makeShape(b, "arc", [first, last, p], def, newId);
  }
  if (dist(p, last) < 1e-9) return err(b, "That point is the same as the last one.");
  return { board: { ...b, draft: { ...d, pts: [...d.pts, p] } } };
}

/** Ends a line, polyline or wall: `close` joins the last point back to the first. */
export function finish(b: Board, close: boolean, def: Defaults, newId: () => string): Step {
  const d = b.draft;
  if (!d) return { board: b };
  if (d.kind === "line") {
    if (d.pts.length < 2) return err(b, "A line needs a second point.");
    if (close && d.pts.length < 3) return err(b, "Closing needs at least 3 points.");
    const ends = close ? [...d.pts, d.pts[0]] : d.pts;
    // Every segment is its own line (as in AutoCAD), all made by this one command.
    return addShapes(b, "line", ends.slice(1).map((q, i) => newShape("line", [ends[i], q], def, newId)));
  }
  if (d.kind === "poly") {
    if (close) {
      if (d.pts.length < 3) return err(b, "Closing a polyline needs at least 3 points.");
      return makeShape(b, "poly", d.pts, def, newId);
    }
    if (d.pts.length < 2) return err(b, "A polyline needs at least 2 points.");
    return makeShape(b, "poly", d.pts, def, newId, false, true);
  }
  if (d.kind === "wall") {
    if (d.pts.length < 2) return err(b, "A wall needs at least 2 points.");
    if (close && d.pts.length < 3) return err(b, "Closing a room needs at least 3 points.");
    return makeShape(b, "wall", d.pts, def, newId, close);
  }
  return { board: b };
}

/** Esc: drops the shape being drawn and ends the command. Nothing else changes. */
export function cancel(b: Board): Step {
  return { board: { ...b, tool: "select", draft: null } };
}

/** Text typed on the prompt line and confirmed with Enter (or Space). */
export function textInput(b: Board, text: string, cursor: SkPt | null, def: Defaults, newId: () => string): Step {
  const t = text.trim();
  const d = b.draft;
  if (!t) {
    // TEXT: Enter takes the offered height, then angle 0.
    if (d?.kind === "text" && d.pts.length) return textStep(b, d, "", def, newId);
    if (d?.kind === "hatch" || d?.kind === "ellipse") return cancel(b);
    // Enter on its own: end the line / polyline (open) / wall, or repeat the last command.
    if (d && (d.kind === "line" || d.kind === "poly" || d.kind === "wall")) return finish(b, false, def, newId);
    // Offset: Enter keeps the last distance; once there is one, Enter ends the command.
    if (d?.kind === "offset") return !d.dist && !d.through && b.offsetD ? { board: { ...b, draft: { ...d, dist: b.offsetD } } } : cancel(b);
    // Fillet: the same; Enter after the first of two lines drops it.
    // Plate: Enter takes the last margin, then makes the plate.
    if (d?.kind === "polygon" && !d.sides) return { board: { ...b, draft: { ...d, sides: b.polyN ?? 6 } } };
    if (d?.kind === "mirror" && d.pts.length > 1) return makeMirror(b, d, true, newId);
    // Align: Enter after one pair only moves; after two pairs it keeps the size.
    if (d?.kind === "align" && d.chosen && (d.pts.length === 2 || d.pts.length >= 4)) return makeAlign(b, d, false);
    if (d && isEdit(d.kind)) return !d.chosen ? applyEdit(b, d) : cancel(b);
    // Trim / extend: Enter on a fence applies it (a fence of one point is dropped); otherwise Enter ends.
    if ((d?.kind === "trim" || d?.kind === "extend") && (d.fence || d.rm)) return d.fence && d.pts.length >= 2 ? fenceApply(b, d, newId) : { board: { ...b, draft: { kind: d.kind, pts: [] } } };
    if (d?.kind === "trim" || d?.kind === "extend") return cancel(b);
    if (d?.kind === "layer") return cancel(b);
    if (d?.kind === "dist" || d?.kind === "stretch") return cancel(b);
    if (d?.kind === "break") return d.target ? { board: { ...b, draft: { kind: "break", pts: [] } } } : cancel(b);
    if (d?.kind === "area") return d.pts.length ? (d.pts.length >= 3 ? areaClose(b) : err(b, "An area needs at least 3 corners: click more, or Esc.")) : cancel(b);
    if (d?.kind === "zoom") return { board: { ...b, tool: "select", draft: null }, zoom: true };
    // Dimension: Enter places it at the usual stand-off; after that, Enter keeps its value, and Enter again ends.
    if (d?.kind === "dim") return d.dimT ? placeDim(b, d, null, newId) : d.drive ? { board: { ...b, draft: { kind: "dim", pts: [] } } } : cancel(b);
    if (d?.kind === "plate") return d.dist === undefined ? { board: { ...b, draft: { ...d, dist: b.plateM ?? PLATE_MARGIN } } } : makePlate(b, d, def, newId);
    if (d?.kind === "fillet") return d.target ? { board: { ...b, draft: { ...d, target: undefined, pts: [] } } } : d.radius === undefined && b.filletR !== undefined ? { board: { ...b, draft: { ...d, radius: b.filletR } } } : cancel(b);
    if (d?.kind === "chamfer") return d.target ? { board: { ...b, draft: { ...d, target: undefined, pts: [] } } } : !d.cham && b.chamferD ? { board: { ...b, draft: { ...d, cham: b.chamferD } } } : cancel(b);
    if (!d && b.tool === "select" && b.last) return startTool(b, b.last);
    return { board: b };
  }
  // LA: the typed name is the layer to draw on (made if new).
  if (d?.kind === "layer") {
    const r = addLayer(b.sk, t);
    if ("error" in r) return err(b, r.error);
    const isNew = !findLayer(b.sk, t);
    return { board: { ...b, sk: r.sketch, tool: "select", draft: null, layer: r.name === "Default" ? undefined : r.name, last: "layer" }, msg: { kind: "info", text: `${isNew ? "New layer " : "Now drawing on "}${r.name}${isNew ? ": new shapes go on it" : ""}.` } };
  }
  // Placing a part: its name (some have digits: PI4, 28BYJ48) picks or changes the part.
  if (b.tool === "insert" && findPart(t)) return startInsert(b, t);
  // TEXT after the start point: everything typed is the height, the angle or the words (never a command).
  if (d?.kind === "text" && d.pts.length) return textStep(b, d, t, def, newId);
  // HATCH: letters choose the pattern (L, X, S), never a command.
  if (d?.kind === "hatch" && t) return hatchText(b, d, t);
  if (d?.kind === "ellipse" && d.pts.length === 2 && t) {
    const v = num(t);
    if (v !== null) return makeEllipse(b, d, def, newId, r3(Math.abs(v)));
  }
  const word = t.toUpperCase();
  if (/^[A-Z]+$/.test(word)) {
    if (d && (word === "C" || word === "CLOSE") && (d.kind === "line" || d.kind === "poly" || d.kind === "wall")) return finish(b, true, def, newId);
    // ARC, then C: start from the centre (centre, start, end).
    if (b.tool === "arc" && (!d || !d.pts.length) && ["C", "CE", "CENTER", "CENTRE"].includes(word)) return { board: { ...b, draft: { kind: "arc", pts: [], centre: true } } };
    if (d && d.kind === "circle" && /^[RD]$/.test(word)) return err(b, "Type the number right after it: d3 for a 3 mm diameter, or r1.5.");
    // Fillet: P (or ALL) rounds every corner of the next shape clicked.
    if (d?.kind === "fillet" && (word === "P" || word === "ALL")) {
      if (d.radius === undefined) return err(b, "Type the radius first (e.g. 3), then P.");
      return { board: { ...b, draft: { ...d, all: true, target: undefined, pts: [] } } };
    }
    // Fillet and chamfer: T switches between trimming the two lines and leaving them as they are (No trim).
    if ((d?.kind === "fillet" || d?.kind === "chamfer") && !d.target && (word === "T" || word === "TRIM")) {
      const noTrim = b.noTrim ? undefined : true as const;
      return { board: { ...b, noTrim }, msg: { kind: "info", text: noTrim ? "No trim: between two lines, the arc or cut is added and the lines stay as they are." : "Trim: between two lines, the lines are trimmed (or extended) to the arc or cut." } };
    }
    // Trim and extend: F draws a fence across many pieces; R (TRIM) erases a shape without leaving TRIM.
    if ((d?.kind === "trim" || d?.kind === "extend") && !d.fence && (word === "F" || word === "FENCE")) return { board: { ...b, draft: { kind: d.kind, pts: [], fence: true } } };
    if (d?.kind === "trim" && !d.fence && (word === "R" || word === "ERASE")) return { board: { ...b, draft: { kind: "trim", pts: [], rm: true } } };
    // Chamfer: A (angle) is typed as a length and an angle.
    if (d?.kind === "chamfer" && !d.target && (word === "A" || word === "ANGLE")) return { board: b, msg: { kind: "info", text: "Chamfer by length and angle: type the length along the first line and the angle of the cut to it, e.g. 2<30, and Enter." } };
    // Chamfer: P (or ALL) cuts every corner of the next shape clicked.
    if (d?.kind === "chamfer" && (word === "P" || word === "ALL")) {
      if (!d.cham) return err(b, "Type the distance first (e.g. 2), then P.");
      return { board: { ...b, draft: { ...d, all: true, target: undefined, pts: [] } } };
    }
    // Array: P goes round a centre; then K keeps the copies upright and T turns them.
    if (d?.kind === "array" && d.chosen && !d.round && !d.grid && (word === "P" || word === "POLAR")) return { board: { ...b, draft: { ...d, round: true, pts: [] } } };
    if (d?.kind === "array" && d.round && (word === "K" || word === "T")) return { board: { ...b, draft: { ...d, upright: word === "K" ? true : undefined } } };
    // Array: PA goes along a path; then A turns the copies with it (A again keeps them upright).
    if (d?.kind === "array" && d.chosen && !d.round && !d.grid && !d.pathA && (word === "PA" || word === "PATH")) return { board: { ...b, draft: { ...d, pathA: true, target: undefined, pts: [] } } };
    if (d?.kind === "array" && d.pathA && (word === "A" || word === "ALIGN")) return { board: { ...b, draft: { ...d, align: d.align ? undefined : true } } };
    // Offset: T offsets through a clicked point; E erases (or keeps again) the shape offset.
    if (d?.kind === "offset" && !d.target && (word === "T" || word === "THROUGH")) return { board: { ...b, draft: { ...d, through: true, dist: undefined } } };
    if (d?.kind === "offset" && (word === "E" || word === "ERASE")) return { board: { ...b, draft: { ...d, eraseSrc: d.eraseSrc ? undefined : true } } };
    // Dimension: H, V, A, R and D choose what it measures.
    if (d?.kind === "dim" && d.dimT && /^[HVARD]$/.test(word)) return dimText(b, d, word, cursor, newId);
    // Polygon: F measures the radius to the middle of a side (across flats), I to the corners.
    if (d?.kind === "polygon" && d.pts.length && ["F", "FLATS", "C", "I"].includes(word)) return { board: { ...b, draft: word === "I" ? { ...d, flats: undefined } : { ...d, flats: true } } };
    // Scale: R gives a reference length and the length it should become.
    if (d?.kind === "scale" && d.pts.length && (word === "R" || word === "REF" || word === "REFERENCE")) return { board: { ...b, draft: { ...d, refAsk: true, ref: undefined } } };
    // Rotate: C turns a copy (C again: the originals); R turns from a reference angle to a new one.
    if (d?.kind === "rotate" && d.chosen && d.pts.length && (word === "C" || word === "COPY")) return { board: { ...b, draft: { ...d, rcopy: d.rcopy ? undefined : true } } };
    if (d?.kind === "rotate" && d.chosen && d.pts.length && (word === "R" || word === "REF" || word === "REFERENCE")) return { board: { ...b, draft: { ...d, refRot: true, rref: undefined, rrefP: undefined } } };
    // Move and copy: D types the displacement itself (from 0,0), with no base point to click.
    if ((d?.kind === "move" || d?.kind === "copy") && d.chosen && !d.pts.length && (word === "D" || word === "DISPLACEMENT")) return { board: { ...b, draft: { ...d, disp: true, pts: [[0, 0]] } } };
    // Align: the answer to "scale them?".
    if (d?.kind === "align" && d.chosen && d.pts.length >= 4 && ["Y", "YES", "N", "NO"].includes(word)) return makeAlign(b, d, word[0] === "Y");
    // Mirror: the answer to "erase the originals?".
    if (d?.kind === "mirror" && d.pts.length > 1 && ["Y", "YES", "N", "NO"].includes(word)) return makeMirror(b, d, word[0] === "N", newId);
    // Zoom: E (extents) or A (all) shows the whole plan.
    if (d?.kind === "zoom") return ["E", "EXTENTS", "A", "ALL"].includes(word) ? { board: { ...b, tool: "select", draft: null }, zoom: true } : err(b, "Type E (or Enter) to show the whole plan.");
    // Area: O measures a shape; C closes the corners clicked so far.
    if (d?.kind === "area" && !d.pts.length && (word === "O" || word === "OBJECT")) return { board: { ...b, draft: { kind: "area", pts: [], obj: true } } };
    if (d?.kind === "area" && d.pts.length && (word === "C" || word === "CLOSE")) return areaClose(b);
    // Join: ALL picks every shape that has ends (and can be changed).
    if (d?.kind === "join" && word === "ALL") {
      const ids = b.sk.shapes.filter((s) => canJoin(s) && editable(b.sk, s)).map((s) => s.id);
      return ids.length ? { board: { ...b, draft: { ...d, ids } } } : err(b, "There are no lines, arcs or open polylines to join.");
    }
    // Placing a part: R turns it; a part name picks (or changes) the part.
    if (b.tool === "insert" && (word === "R" || word === "ROTATE") && d?.part) return { board: { ...b, draft: { ...d, rot: ((d.rot ?? 0) + 90) % 360 } } };
    const cmd = ALIASES[word];
    if (!cmd) return err(b, b.tool === "insert" ? `No part called "${t}". Parts: ${PARTS_HELP}. Or type a command (${COMMANDS_HELP}).` : `Unknown command "${t}". Commands: ${COMMANDS_HELP}.`);
    if (cmd === "undo") return { board: b, undo: true };
    if (cmd === "redo") return drawing(d) ? err(b, "Finish or cancel (Esc) the shape you are drawing before REDO.") : { board: b, redo: true };
    if (drawing(d)) return err(b, `Finish this ${NAME_OF[d!.kind]} first (Enter), or press Esc to cancel it.`);
    return startTool(b, cmd);
  }
  if (b.tool === "select") return err(b, `"${t}" is not a command. Type L, PL, REC, C, A, POL, DIM, WALL, I, O, F, CHA, PLATE, M, CO, AR, RO, SC, MI, S, TR, EX, BR, J, X, E, DI or AA first.`);
  if (d && isEdit(d.kind)) return editText(b, d, t, cursor, newId);
  if ((d?.kind === "trim" || d?.kind === "extend") && d.fence) {
    const at = parsePoint(t, d.pts.at(-1) ?? null, cursor);
    return "error" in at ? err(b, at.error) : fencePoint(b, at.pt);
  }
  if (d?.kind === "trim") {
    const at = parsePoint(t, null, null);
    return "error" in at ? err(b, "Click the piece to remove, or type a point on it as x,y.") : trimClick(b, at.pt, TYPED_REACH, newId);
  }
  if (d?.kind === "extend") {
    const at = parsePoint(t, null, null);
    return "error" in at ? err(b, "Click near the end to extend, or type a point on that part of the shape as x,y.") : extendClick(b, at.pt, TYPED_REACH);
  }
  if (d?.kind === "dim") return dimText(b, d, t, cursor, newId);
  if (d?.kind === "dist" || d?.kind === "area") {
    if (d.obj) return err(b, "Click on a shape to measure it, or Esc.");
    const res = parsePoint(t, d.pts.at(-1) ?? null, cursor);
    return "error" in res ? err(b, res.error) : pointInput(b, res.pt, def, newId);
  }
  if (d?.kind === "zoom") return err(b, "Type E (or Enter) to show the whole plan.");
  if (d?.kind === "break" && d.target && t === "@") return breakTo(b, d.pts[0], newId);
  if (d?.kind === "stretch" || d?.kind === "break") {
    const res = parsePoint(t, d.pts.at(-1) ?? null, cursor);
    return "error" in res ? err(b, res.error) : pointInput(b, res.pt, def, newId);
  }
  if (d?.kind === "polygon") return polygonText(b, d, t, cursor, def, newId);
  if (b.tool === "insert" && !d?.part) return err(b, `No part called "${t}". Parts: ${PARTS_HELP}.`);
  if (d?.kind === "offset") return offsetText(b, d, t, cursor, newId);
  if (d?.kind === "plate") {
    const v = num(t);
    if (v === null) return err(b, "Type the margin as a number of mm (e.g. 5), click parts, or Enter.");
    if (v < 0) return err(b, "The margin cannot be negative (0 puts the plate edge on the board edge).");
    if (v > 1000) return err(b, "The margin must be under 1000 mm.");
    return { board: { ...b, draft: { ...d, dist: r3(v) } } };
  }
  if (d?.kind === "fillet") {
    // A number: the radius (0 makes corners sharp). Corners and lines are picked by clicking.
    const v = num(t);
    if (v === null) return err(b, d.radius === undefined ? "Type the fillet radius as a number (e.g. 3)." : "Click a corner or a line, or type a new radius.");
    if (v < 0) return err(b, "The radius cannot be negative (0 makes a sharp corner).");
    if (v > LIMIT) return err(b, `The radius must be smaller than ${LIMIT} mm.`);
    return { board: { ...b, draft: { ...d, radius: r3(v) } } };
  }
  if (d?.kind === "chamfer" && t.includes("<")) {
    const [a, g, extra] = t.replace(/\s+/g, "").split("<"), len = num(a ?? ""), ang = num(g ?? "");
    if (len === null || ang === null || extra !== undefined) return err(b, "Type the length and the angle as 2<30: 2 mm along the first line, the cut at 30° to it.");
    if (!(len > 0)) return err(b, "The chamfer length must be above 0.");
    if (len > LIMIT) return err(b, `The chamfer must be smaller than ${LIMIT} mm.`);
    if (!(ang > 0 && ang < 180)) return err(b, "The chamfer angle must be between 0 and 180 degrees (45 cuts a square corner evenly).");
    return { board: { ...b, draft: { ...d, cham: { d: r3(len), ang: r3(ang) } } } };
  }
  if (d?.kind === "chamfer") {
    const v = t.replace(/\s+/g, "").split(",").map(num), one = v[0], two = v.length > 1 ? v[1] : one;
    if (v.length > 2 || one === null || two === null) return err(b, "Type the chamfer distance as a number (2), or two (2,3: across, up).");
    if (!(one > 0 && two > 0)) return err(b, "The chamfer distance must be above 0.");
    if (Math.max(one, two) > LIMIT) return err(b, `The chamfer must be smaller than ${LIMIT} mm.`);
    return { board: { ...b, draft: { ...d, cham: [r3(one), r3(two)] } } };
  }
  // A circle's radius.
  if (d && d.kind === "circle" && !/[,<@]/.test(t)) {
    const r = parseRadius(t);
    if ("error" in r) return err(b, r.error);
    return makeShape(b, "circle", [d.pts[0], [r3(d.pts[0][0] + r.r), d.pts[0][1]]], def, newId);
  }
  if (d && d.kind === "rect" && num(t) !== null) return err(b, "Type the opposite corner as @width,height (e.g. @60,40) or as x,y.");
  const res = parsePoint(t, d?.pts.at(-1) ?? null, cursor);
  if ("error" in res) return err(b, res.error);
  return pointInput(b, res.pt, def, newId);
}
