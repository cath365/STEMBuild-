"use client";

// The drawing board: draw a plan in 2D (outlines, rectangles, circles, walls) and the 3D model rises
// from it. Works like AutoCAD: type a command (REC, C, PL, WALL) and Enter, or press its button; then
// click points or type them ("20,10", "@20,10", "@50<30", a bare length along the pointer). The command
// line at the bottom says what to give next and explains any mistake; Esc cancels. The commands
// themselves are in lib/workshop/sketch-commands (tested there). The 3D view shows the real solid from
// the CAD kernel. "Done" puts the solid in the part; the sketch stays on the part to change later.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_COLOUR, type EvalResult, type PartDef } from "@/lib/workshop/cad";
import { buildPart } from "@/lib/workshop/kernel-client";
import { emptyHistory, record, redo as redoHistory, undo as undoHistory, type History } from "@/lib/workshop/history";
import { wid } from "@/lib/workshop/project";
import { isHiddenShape, isLockedShape, layerOf } from "@/lib/workshop/sketch";
import { textHost } from "@/lib/workshop/sketch";
import { angleOf, applySketch, arcFromCentre, arcGeom, arcPoints, dist, edgeLengths, holeHasPlate, isFlat, outlinePolys, polyArea, resolveSketch, shapeLines, shapePolys, shapeProblem, snap, type Sketch, type SkKind, type SkPt, type SkShape } from "@/lib/workshop/sketch";
import { areaClose, areaPick, arrayPathPick, breakPick, fencePoint, cancel, hatchPick, type HatchSet, chamferPick, COMMAND_OF, dimPick, drawing, editPick, EDITS, filletPick, finish, pickShape, platePick, pointInput, prompt, startInsert, startTool, extendClick, textInput, trimClick, type Board, type Draft, type Msg, type Special, type Step, type Tool } from "@/lib/workshop/sketch-commands";
import { offsetShape } from "@/lib/workshop/offset";
import type { ChamferSpec } from "@/lib/workshop/chamfer";
import { POLAR_DEFAULT, POLAR_INCS, polarRayEnd, polarText, polarTrack, type PolarHit } from "@/lib/workshop/polar";
import { nearestOn, pathOf } from "@/lib/workshop/trim";
import { canRound, cornerPoints } from "@/lib/workshop/fillet";
import { plateAround } from "@/lib/workshop/plate";
import { dimEntities, planDxf, planSvg } from "@/lib/workshop/plan-export";
import { addLayer, deleteLayer, editable, layerList, layerNewShapes, lockedWhy, moveToLayer, setLayerFlag, visibleSketch } from "@/lib/workshop/layers";
import { dimGeom, driveDim, liveDims, offsetThrough, pickDimTarget, pruneDims, type SkDim } from "@/lib/workshop/dims";
import { mirrorShapes, regularPolygon, rotateShapes, withGroups } from "@/lib/workshop/transform";
import { breakAt, trimAt, trimPick } from "@/lib/workshop/trim";
import { stretchShapes } from "@/lib/workshop/stretch";
import { canExtend, extendAt } from "@/lib/workshop/extend";
import { canJoin } from "@/lib/workshop/join";
import { COMPONENT_DATA, unverified } from "@/lib/workshop/component-data";
import { footprintShapes, MOUNTS, PART_LIST, partData, plateHole, setGroupMount, type Mount } from "@/lib/workshop/footprints";
import { findSnap, SNAP_KINDS, SNAP_NAME, snapPoints, type SnapHit, type SnapKind } from "@/lib/workshop/snaps";
import { useStoredValue } from "@/lib/use-stored-value";
import { addDxf, DXF_LIMIT, parseDxf, type DxfDoc, type DxfPlan } from "@/lib/workshop/dxf-import";
import { areaText, measureDist, pointsArea } from "@/lib/workshop/measure";
import { canHatch, ellipsePoints, hatchLines, hatchRegion, shownHatches } from "@/lib/workshop/hatch";
import { autoStroke, MIN_PRINT_STROKE, textPoints, textStrokes } from "@/lib/workshop/font";
import { SketchPreview } from "./sketch-3d";
import { DxfOpen } from "./dxf-open";

/** "polar": polar tracking (F10), the pointer is pulled onto the tracking angles only when it comes near one. */
type SnapMode = "free" | "ortho" | "angle" | "polar";
/** `group`: a placed component, dragged as one piece. */
type Drag = { id: string; vertex: number; start: SkPt; orig: SkShape; before: Sketch; group?: string } | null;

/** `hide`: typed only (Z), not a button. */
const TOOLS: { id: Tool; key: string; label: string; hint: string; hide?: true }[] = [
  { id: "select", key: "Esc", label: "Select", hint: "Click a shape to choose it. Drag a corner to move that corner, drag inside a shape to move all of it. Delete removes it. Its height and add/cut are in the list on the right." },
  { id: "line", key: COMMAND_OF.line, label: "Line", hint: "Click or type points; every segment is its own line. Type a length to set it exactly. Enter ends, C closes. Lines stay flat: they are drawing lines, not solid." },
  { id: "poly", key: COMMAND_OF.poly, label: "Polyline", hint: "Joined segments as one shape. Enter ends it open (a flat drawing line); C or a click on the first point closes it into an area that rises in 3D." },
  { id: "rect", key: COMMAND_OF.rect, label: "Rectangle", hint: "Click one corner, then the opposite one. Typed: 0,0 Enter, then @60,40 Enter for a 60 × 40 rectangle." },
  { id: "circle", key: COMMAND_OF.circle, label: "Circle", hint: "Click the centre, then a point on the edge. Typed: 5,5 Enter, then 1.5 Enter (radius) or d3 Enter (diameter)." },
  { id: "arc", key: COMMAND_OF.arc, label: "Arc", hint: "Three points: start, a point on the arc, end. Or type C first for centre, start, end (anticlockwise). Arcs stay flat." },
  { id: "polygon", key: COMMAND_OF.polygon, label: "Polygon", hint: "A regular polygon: type the number of sides (6 for a hexagon) and Enter, click or type the centre, then type the radius to the corners. Type F first to give the radius to the middle of a side instead: 2.75 makes a 5.5 mm nut pocket. Typed sizes put a flat side at the bottom." },
  { id: "ellipse", key: COMMAND_OF.ellipse, label: "Ellipse", hint: "Click the centre, then the end of one axis (typed: @30<0 for a 60 mm wide ellipse), then type the other half-axis (15) or click how far out it goes. It is a closed outline: solid, or a hole inside another shape, like a rectangle. Its corners lie on the true ellipse, never more than 0.01 mm off it." },
  { id: "text", key: COMMAND_OF.text, label: "Text", hint: "Click where the text starts, type the letter height (Enter keeps the last one) and the angle (Enter: 0), then type the words and Enter. Spaces are part of the text. It is drawn in single-line engineering capitals, so a laser or CNC engraves it from the DXF in one pass. Move, copy, rotate and scale it like any shape; change the words in the shape list. In the shape list, make it raised (letters stand on the top of the solid under them) or engraved (cut down into it), with the depth and stroke width; a flat label stays on the drawing only." },
  { id: "hatch", key: COMMAND_OF.hatch, label: "Hatch", hint: "Fill a closed shape with a pattern: click inside it. L lines, X cross-hatch, S solid; type a number for the spacing (2) and <45 for the angle before clicking. Shapes inside it (holes, pockets) stay clear, and the hatch follows its shape when it moves. Click a hatched shape again with the same pattern to take it off. Drawing only: the 3D part does not change. Tick Hatch to put it in the DXF." },
  { id: "wall", key: COMMAND_OF.wall, label: "Wall", hint: "Draw walls like a floor plan along the middle of the wall. Type lengths for exact walls (@4000<0). C or a click on the first point closes the room; Enter ends an open wall." },
  { id: "insert", key: COMMAND_OF.insert, label: "Part", hint: "Place a real component: pick it in the Part list or type its name (UNO, ESP32, PI4…) and Enter. Then click, or type x,y for its lower-left corner; R turns it 90°. Its mounting holes come from its data file, sized for the fixing you choose, and go right through a plate drawn round it." },
  { id: "offset", key: COMMAND_OF.offset, label: "Offset", hint: "A copy of a shape at an exact distance: type the distance and Enter, click the shape, then click the side. Keeps going until Esc. Offset a part's outline outwards to draw a plate round it; offset a plate inwards for a wall or a lip." },
  { id: "fillet", key: COMMAND_OF.fillet, label: "Fillet", hint: "Round corners with an exact arc: type the radius and Enter, then click a corner of a rectangle or polyline. P then a click rounds every corner of a shape. Or click two lines to join them with an arc (two parallel lines get a half circle). Radius 0, or Shift+click on the second line, makes a sharp corner. T: No trim keeps the lines as they are." },
  { id: "chamfer", key: COMMAND_OF.chamfer, label: "Chamfer", hint: "Cut corners off straight: type the distance from the corner and Enter (2 is a 45° cut on a square corner; 2,3 is 2 across and 3 up), then click a corner of a rectangle or polyline. P then a click cuts every corner of a shape. Or click two lines to join them with a straight cut; 2<30 is 2 mm along the first line, cut at 30° to it. Shift+click on the second line: a sharp corner. T: No trim keeps the lines. Undo brings a corner back." },
  { id: "dim", key: COMMAND_OF.dim, label: "Dimension", hint: "Click an edge, a circle or an arc, then click where the dimension goes (H, V or A: horizontal, vertical or along the edge; D or R for a circle). Then type a new value and Enter to change the shape to it: the left (or bottom) end stays put and the shape stretches from the other end. Dimensions move with their shape, show in the SVG, and go in the DXF when you tick Dims. Change any of them later in the Dimensions list." },
  { id: "layer", key: COMMAND_OF.layer, label: "Layer", hint: "Type a layer name and Enter: new shapes go on it (a new name makes a new layer). In the Layers list: hide a layer (off the plan and out of the DXF / SVG, still in 3D), lock it (shown and snapped to, but nothing on it can be picked or changed), or move shapes to it from the shape list." },
  { id: "move", key: COMMAND_OF.move, label: "Move", hint: "Click the shapes to move (or choose one first), Enter, then a base point and the point it goes to. Typed: @20,0 moves 20 mm right of the base point. D, then 20,10: moves by 20, 10 mm with no base point to click." },
  { id: "copy", key: COMMAND_OF.copy, label: "Copy", hint: "Like Move, but the shapes stay and copies are made: every click (or typed @dx,dy) makes another copy from the same base point. Enter ends." },
  { id: "array", key: COMMAND_OF.array, label: "Array", hint: "Many copies in one step: click the shapes, Enter, then how many across and up (4x3, the original included) and the spacing from one to the next (20, or 20,15). Or P for copies round a centre, such as a bolt circle: click or type the centre, then how many in all (6), or 5<180 for 5 over half a circle." },
  { id: "rotate", key: COMMAND_OF.rotate, label: "Rotate", hint: "Click the shapes, Enter, then the point to turn round and the angle (90, -45…), or click to show it. C turns a copy and keeps the originals. R turns from a reference angle (typed, or two points along an edge) to a new one, e.g. to make a slanted edge level. A placed part turns in 90° steps." },
  { id: "align", key: COMMAND_OF.align, label: "Align", hint: "Move and turn shapes onto other shapes in one go: click the shapes, Enter, then a point on them and where it goes, then a second point and where it goes (Enter after the first pair only moves). Y also scales them so both pairs meet. Good for lining a bracket up with an edge or a mounting hole." },
  { id: "scale", key: COMMAND_OF.scale, label: "Scale", hint: "Click the shapes, Enter, then the point that stays put and the factor (2 doubles). R: type a length you measured and the length it should be. Heights stay; placed parts keep their real size." },
  { id: "mirror", key: COMMAND_OF.mirror, label: "Mirror", hint: "Click the shapes, Enter, then two points of the mirror line (it can be any line, not only one that is drawn). Then Enter keeps the originals, or Y erases them. Draw half of a plate and mirror it. A placed part is a real board, so it cannot be mirrored." },
  { id: "stretch", key: COMMAND_OF.stretch, label: "Stretch", hint: "Make a shape longer or shorter without redrawing it: click two corners of a window round the corners or ends that should move, then a base point and where it goes (typed: @20,0 is 20 mm to the right). Points inside the window move, the rest stay put; a shape wholly inside moves. A circle moves when its centre is inside. A placed part is a real board: it moves whole when its lower-left corner is inside, and is never stretched." },
  { id: "trim", key: COMMAND_OF.trim, label: "Trim", hint: "Click the piece to remove: it goes up to the nearest lines that cross it, shown in red before you click. Every shape shown cuts. Keeps going until Enter or Esc. A rectangle, circle or closed outline that is trimmed becomes a flat drawing line. Shift+click extends instead; F draws a fence that trims every piece it crosses; R erases a shape." },
  { id: "extend", key: COMMAND_OF.extend, label: "Extend", hint: "Click a line, an arc or an open polyline near one end: that end grows to the nearest shape ahead of it, shown in green before you click. A line keeps its direction and an arc its circle. Keeps going until Enter or Esc. Shift+click trims instead; F draws a fence that extends every end it crosses." },
  { id: "break", key: COMMAND_OF.break, label: "Break", hint: "Take a gap out of a shape: click the shape where the gap starts, then click (or type) where it ends; the piece between is shown in red first. On a rectangle, circle or closed outline the gap runs from the first point onward round the outline, and the shape becomes a flat drawing line. Type @ as the second point to split a line in two with no gap. Keeps going until Enter or Esc." },
  { id: "join", key: COMMAND_OF.join, label: "Join", hint: "Make one shape of lines, arcs and open polylines whose ends meet: click them, then Enter. Or click one and Enter, and everything touching it end to end goes with it. When the ends go all the way round it is a closed outline: solid in 3D, or a hole inside another shape. Use it after Trim." },
  { id: "explode", key: COMMAND_OF.explode, label: "Explode", hint: "Turn a rectangle or polyline into its separate lines and arcs (rounded corners become exact arcs), so you can change one edge on its own. Click the shapes, then Enter. A solid or a hole becomes flat drawing lines; J joins them back into one outline." },
  { id: "erase", key: COMMAND_OF.erase, label: "Erase", hint: "Click the shapes to erase, then Enter (or choose one and press Delete)." },
  { id: "dist", key: COMMAND_OF.dist, label: "Measure", hint: "Measure between two points: click them (they snap to ends, middles, centres and crossings) or type them. The distance, the distance across (ΔX) and up (ΔY) and the angle show on the command line. Keeps going until Esc. Nothing is added to the drawing." },
  { id: "area", key: COMMAND_OF.area, label: "Area", hint: "Click the corners round an area, then Enter (or click the first corner again): its area and perimeter show. Or type O and click a shape for its exact area and perimeter, arcs and rounded corners included (a line or arc gives its length). Holes inside a shape are not taken off. Nothing is added to the drawing." },
  { id: "zoom", key: COMMAND_OF.zoom, label: "Zoom", hint: "Type E (or Enter) to show the whole plan. Scroll to zoom in and out; right-drag to pan.", hide: true },
  { id: "plate", key: COMMAND_OF.plate, label: "Plate", hint: "A plate under your placed parts in one step: type the margin beyond their boards (Enter keeps the last one, 5 mm at first), then Enter for all parts, or click the parts first. Their mounting holes go through it. It warns when a hole is closer than 1.2 mm to the edge. Round the corners afterwards with F, then P." },
];
const KIND_NAME: Record<SkKind, string> = { poly: "Outline", rect: "Rectangle", circle: "Circle", wall: "Wall", line: "Line", arc: "Arc", text: "Text" };
const shapeName = (s: SkShape) => s.name ?? (s.kind === "poly" && s.open ? "Polyline" : KIND_NAME[s.kind]);
/** Shapes drawn point after point (each click adds one). */
const multi = (k: SkKind | Special) => k === "line" || k === "poly" || k === "wall";
/** Distance from p to the segment a–b. */
const segDist = (p: SkPt, a: SkPt, b: SkPt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
const f2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

type Props = {
  part: PartDef;
  onDone: (part: PartDef) => void;
  onClose: () => void;
};

export function SketchBoard({ part, onDone, onClose }: Props) {
  const [sk, setSk] = useState<Sketch>(() => structuredClone(part.sketch ?? { shapes: [], grid: 5 }));
  const [hist, setHistState] = useState<History<Sketch>>(emptyHistory);
  const [tool, setTool] = useState<Tool>(part.sketch?.shapes.length ? "select" : "rect");
  const [mode, setMode] = useState<SnapMode>("angle");
  const [draft, setDraft] = useState<Draft>(null);
  const [cursor, setCursor] = useState<SkPt | null>(null);
  /** The object snap the pointer is on (its marker is shown), if any. */
  const [snapHit, setSnapHit] = useState<SnapHit | null>(null);
  /** Polar tracking: the increment angle, and the ray the pointer is on (shown dashed), if any. */
  const [polarInc, setPolarInc] = useState<number>(POLAR_DEFAULT);
  const [polarHit, setPolarHit] = useState<{ from: SkPt; hit: PolarHit } | null>(null);
  const [typed, setTyped] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [pan, setPan] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [size, setSize] = useState({ w: 600, h: 500 });
  const [view, setView] = useState<{ cx: number; cy: number; k: number } | null>(null);
  const [next, setNext] = useState({ h: 10, wallH: 60, thick: 4, op: "auto" as SkShape["op"], mount: "clear" as Mount });
  const [result, setResult] = useState<{ key: string; r?: EvalResult; error?: string } | null>(null);
  const [shift, setShift] = useState(false);
  const [last, setLast] = useState<SkKind | Special | undefined>(undefined);
  const [offsetD, setOffsetD] = useState<number | undefined>(undefined);
  const [filletR, setFilletR] = useState<number | undefined>(undefined);
  const [chamferD, setChamferD] = useState<ChamferSpec | undefined>(undefined);
  /** FILLET / CHAMFER between two lines: leave the lines as they are (T). */
  const [noTrim, setNoTrim] = useState<true | undefined>(undefined);
  const [plateM, setPlateM] = useState<number | undefined>(undefined);
  const [polyN, setPolyN] = useState<number | undefined>(undefined);
  const [textH, setTextH] = useState<number | undefined>(undefined);
  const [hatchSet, setHatchSet] = useState<HatchSet | undefined>(undefined);
  /** Put the hatching in the DXF too (off: a laser would cut every hatch line). */
  const [dxfHatch, setDxfHatch] = useState(false);
  /** Put the dimensions in the DXF too (off: a cutting file, so a laser cutter never cuts them). */
  const [dxfDims, setDxfDims] = useState(false);
  /** A DXF file being opened: its window is over the board until it is added or cancelled. */
  const [dxfFile, setDxfFile] = useState<{ name: string; doc: DxfDoc } | null>(null);
  const dxfInput = useRef<HTMLInputElement>(null);
  /** The layer new shapes go on (none: Default). */
  const [curLayer, setCurLayer] = useState<string | undefined>(undefined);
  const [newLayer, setNewLayer] = useState("");
  const [msg, setMsg] = useState<Msg | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const host3d = useRef<HTMLDivElement>(null);
  const preview = useRef<SketchPreview | null>(null);
  const grown = useRef(0);
  /** Where and when the last part was placed by a click (to ignore the second half of a double-click). */
  const lastPlace = useRef<{ x: number; y: number; t: number } | null>(null);

  // ---- the plan view: millimetres (Y up) ↔ screen pixels
  const k = view?.k ?? Math.min(size.w / 260, size.h / 200);
  const cx = view?.cx ?? 100, cy = view?.cy ?? 60;
  const toS = useCallback((p: SkPt): [number, number] => [size.w / 2 + (p[0] - cx) * k, size.h / 2 - (p[1] - cy) * k], [size, cx, cy, k]);
  const toMm = (e: { clientX: number; clientY: number }): SkPt => {
    const r = svgRef.current!.getBoundingClientRect();
    return [cx + (e.clientX - r.left - size.w / 2) / k, cy - (e.clientY - r.top - size.h / 2) / k];
  };
  useEffect(() => {
    const el = svgRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(100, el.clientWidth), h: Math.max(100, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- commands (lib/workshop/sketch-commands): every click, typed entry, Enter and Esc goes through run()
  const board: Board = { sk, tool, draft, last, offsetD, filletR, chamferD, noTrim, plateM, polyN, sel, layer: curLayer, textH, hatchSet };
  // The latest board and typed text, updated at once by every key and click: keys typed faster than the
  // screen redraws (or sent by a test) must never be lost or read stale. Synced after every render.
  const live = useRef<{ board: Board; typed: string; hist: History<Sketch> } | null>(null);
  useLayoutEffect(() => { live.current = { board: { sk, tool, draft, last, offsetD, filletR, chamferD, noTrim, plateM, polyN, sel, layer: curLayer, textH, hatchSet }, typed, hist }; });
  const latest = () => (live.current ??= { board, typed, hist });
  const setHist = (h: History<Sketch>) => { latest().hist = h; setHistState(h); };
  const setText = (t: string) => { latest().typed = t; setTyped(t); };
  /** One command changed the sketch: one undo step (`group`: keystrokes in one field join one step). */
  const commit = (nextSk0: Sketch, group?: string, before?: Sketch) => {
    // Dimensions of a shape that is gone go with it.
    const nextSk = pruneDims(nextSk0);
    const L = latest(), prev = before ?? L.board.sk;
    L.board = { ...L.board, sk: nextSk };
    setHist(record(L.hist, prev, group)); setSk(nextSk);
  };
  const restore = (s: Sketch) => { const L = latest(); L.board = { ...L.board, sk: s }; setSk(s); setSel((id) => (id && s.shapes.some((x) => x.id === id) ? id : null)); };
  /** Undo: while drawing, the last point; otherwise the last command. False when there is nothing to undo. */
  const undo = () => {
    const L = latest(), d = L.board.draft;
    if (d?.pts.length) { const nd = d.pts.length > 1 || d.ids ? { ...d, pts: d.pts.slice(0, -1) } : null; L.board = { ...L.board, draft: nd }; setDraft(nd); return true; }
    const r = undoHistory(L.hist, L.board.sk);
    if (!r) return false;
    setHist(r.history); restore(r.restore); return true;
  };
  const redo = () => {
    const L = latest();
    if (drawing(L.board.draft)) return false;
    const r = redoHistory(L.hist, L.board.sk);
    if (!r) return false;
    setHist(r.history); restore(r.restore); return true;
  };
  const undoMsg = (ok: boolean): Msg => (ok ? { kind: "info", text: "Undone." } : { kind: "error", text: "Nothing to undo." });
  const redoMsg = (ok: boolean): Msg => (ok ? { kind: "info", text: "Redone." } : { kind: "error", text: "Nothing to redo." });
  const newId = () => wid("s");
  const run = (s: Step, echo?: string) => {
    const L = latest(), prev = L.board;
    if (echo !== undefined) setLog((l) => [...l.slice(-3), `${prev.tool === "select" && !prev.draft ? "Command" : TOOLS.find((t) => t.id === prev.tool)?.label}: ${echo}`]);
    if (s.undo) { setMsg(undoMsg(undo())); return; }
    if (s.redo) { setMsg(redoMsg(redo())); return; }
    if (s.zoom) fitPlan(visibleSketch(s.board.sk).shapes);
    // New shapes go on the current layer (copies and offsets keep their source's); dimensions of erased shapes go.
    const b = s.board.sk !== prev.sk ? { ...s.board, sk: pruneDims(s.keepLayers ? s.board.sk : layerNewShapes(prev.sk, s.board.sk, s.board.layer)) } : s.board;
    if (b.sk !== prev.sk) commit(b.sk);
    L.board = b;
    setTool(b.tool); setDraft(b.draft); setLast(b.last); setOffsetD(b.offsetD); setFilletR(b.filletR); setChamferD(b.chamferD); setNoTrim(b.noTrim); setPlateM(b.plateM); setPolyN(b.polyN); setCurLayer(b.layer); setTextH(b.textH); setHatchSet(b.hatchSet);
    if (s.made) setSel(s.made);
    else if (b.sel === null || !b.sk.shapes.some((x) => x.id === b.sel)) setSel(null);
    setMsg(s.msg ?? null);
  };
  const pickTool = (t: Tool) => { setText(""); run(t === "select" ? cancel(latest().board) : startTool(latest().board, t), t === "select" ? undefined : COMMAND_OF[t]); };
  /** A placed component's pieces act together: picking, moving or removing one acts on the whole part. */
  const groupOf = (s: SkShape | undefined) => s?.comp?.group;
  const without = (shapes: SkShape[], id: string) => { const g = groupOf(shapes.find((x) => x.id === id)); return shapes.filter((x) => x.id !== id && !(g && x.comp?.group === g)); };
  const selGroup = groupOf(sk.shapes.find((x) => x.id === sel));

  // ---- snapping: other corners first (8 px), then the grid / angle steps
  // Object snaps (endpoint, midpoint, centre, intersection): each switchable, all with F3; remembered.
  // Stored as the kinds that are on, with "!" in front when snapping is off as a whole.
  const [osRaw, setOsRaw] = useStoredValue("stembuild-workshop-osnap");
  const osOn = !osRaw?.startsWith("!");
  const osKinds = (osRaw === null ? SNAP_KINDS : SNAP_KINDS.filter((x) => osRaw.replace(/^!/, "").split(",").includes(x)));
  const setOs = (on: boolean, kinds: SnapKind[]) => setOsRaw(`${on ? "" : "!"}${kinds.join(",")}`);
  // What the plan shows: shapes on hidden layers are not drawn, picked or snapped to.
  const shownSk = useMemo(() => visibleSketch(sk), [sk]);
  const snapPts = useMemo(() => snapPoints(shownSk), [shownSk]);
  /** Where a pointer position lands: on an object snap within 10 px, else on the grid / ortho / angle steps. */
  const snapAt = (raw: SkPt, from: SkPt | null): { p: SkPt; hit: SnapHit | null; polar?: { from: SkPt; hit: PolarHit } } => {
    const hit = osOn ? findSnap(snapPts, raw, 10 / k, osKinds, draft?.pts ?? []) : null;
    if (hit) return { p: hit.pt, hit };
    const m: SnapMode = shift ? "ortho" : mode;
    const base = draft && (multi(draft.kind) || draft.kind === "mirror" || draft.kind === "dist" || draft.kind === "area" || (draft.kind === "stretch" && draft.pts.length === 3)) ? from : null;
    if (m === "polar") {
      // Polar tracking: on a tracking ray only when the pointer is near one; otherwise free (on the grid).
      const ph = base ? polarTrack(raw, base, polarInc, sk.grid) : null;
      return ph ? { p: ph.p, hit: null, polar: { from: base!, hit: ph } } : { p: snap(raw, sk.grid, null, "free"), hit: null };
    }
    return { p: snap(raw, sk.grid, base, m), hit: null };
  };
  const snapPt = (raw: SkPt, from: SkPt | null): SkPt => snapAt(raw, from).p;

  // ---- keyboard, AutoCAD style: everything typed goes to the command line; Enter or Space runs it,
  // Esc cancels, Ctrl+Z undoes, F8 toggles ortho. Number fields in the toolbar keep their own typing.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // The Open DXF window has the keyboard while it is there.
      if (dxfFile) { if (e.key === "Escape") { e.preventDefault(); setDxfFile(null); } return; }
      if (e.key === "Shift") setShift(true);
      // While a shape is being dragged, nothing else changes the drawing (the drag is one undo step).
      if (drag) { e.preventDefault(); return; }
      const el = e.target as HTMLElement | null, tag = el?.tagName;
      if (tag === "TEXTAREA" || (tag === "INPUT" && !["checkbox", "radio"].includes((el as HTMLInputElement).type))) {
        // Enter or Esc in a toolbar field hands the keyboard back to the drawing.
        if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); el!.blur(); }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "z" && !e.shiftKey) { e.preventDefault(); setMsg(undoMsg(undo())); return; }
        if (key === "y" || (key === "z" && e.shiftKey)) { e.preventDefault(); setMsg(redoMsg(redo())); return; }
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // F8: ortho on / off, F3: object snaps on / off; both work in the middle of a command.
      if (e.key === "F8") { e.preventDefault(); setMode((m) => (m === "ortho" ? "angle" : "ortho")); return; }
      // F10: polar tracking on / off (off goes back to the 15° steps).
      if (e.key === "F10") { e.preventDefault(); setMode((m) => (m === "polar" ? "angle" : "polar")); setPolarHit(null); return; }
      if (e.key === "F3") { e.preventDefault(); setOs(!osOn, osKinds); setSnapHit(null); return; }
      const L = latest();
      if (e.key === "Escape") {
        e.preventDefault();
        if (L.typed) { setText(""); return; }
        if (!L.board.draft && L.board.tool === "select") setSel(null);
        run(cancel(L.board)); return;
      }
      // Typing the words of a text: every character counts, spaces too; only Enter ends it.
      const words = L.board.draft?.kind === "text" && L.board.draft.th !== undefined && L.board.draft.ang !== undefined;
      if (words && e.key.length === 1) { e.preventDefault(); setText((L.typed + e.key).slice(0, 200)); return; }
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const t = L.typed; setText(""); run(textInput(L.board, t, cursor, next, newId), t || "Enter"); return; }
      if (e.key === "Backspace" && L.typed) { e.preventDefault(); setText(L.typed.slice(0, -1)); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && sel && !drawing(L.board.draft)) { e.preventDefault(); const why = lockedWhy(L.board.sk, L.board.sk.shapes.find((x) => x.id === sel)); if (why) { setMsg({ kind: "error", text: why }); return; } commit({ ...L.board.sk, shapes: without(L.board.sk.shapes, sel) }); setSel(null); return; }
      if (e.key.length === 1 && /[\w.,<@+-]/.test(e.key)) { e.preventDefault(); setText((L.typed + e.key).slice(0, 40)); }
    };
    const up = (e: KeyboardEvent) => { if (e.key === "Shift") setShift(false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });

  // ---- pointer on the plan
  // The smallest shape under the pointer is picked (a hole before its plate, a part before the plate
  // round it, a vent drawn on a part before the part); a flat line near the pointer before any area;
  // between equals, the one drawn last. A placed component is picked anywhere inside its outline.
  const hitShape = (p: SkPt, only?: (s: SkShape) => boolean): SkShape | undefined => {
    let best: SkShape | undefined, bestA = Infinity;
    for (const s of [...sk.shapes].reverse()) {
      // Shapes on hidden or locked layers are never picked.
      if (!editable(sk, s) || (only && !only(s))) continue;
      let a: number | null = null;
      if (s.kind === "circle") { const r = dist(s.pts[0], s.pts[1]); if (dist(p, s.pts[0]) <= r) a = Math.PI * r * r; }
      else if (isFlat(s) && !s.comp) { if (shapeLines(s).some((l) => l.pts.slice(1).some((q, i) => segDist(p, l.pts[i], q) * k < 6))) a = 0; }
      else {
        let inside = false;
        for (const poly of outlinePolys(s)) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, yi] = poly[i], [xj, yj] = poly[j];
          if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) a = outlinePolys(s).reduce((t, poly) => t + Math.abs(polyArea(poly)), 0);
      }
      if (a !== null && a < bestA - 1e-9) { best = s; bestA = a; }
    }
    return best;
  };
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    svgRef.current?.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2) { setPan({ x: e.clientX, y: e.clientY, cx, cy }); return; }
    const raw = toMm(e);
    if (tool === "select") {
      const s = sel ? sk.shapes.find((x) => x.id === sel) : undefined;
      // A component's corners and holes are its real ones: it moves as a whole, never one corner.
      const vi = s && !s.comp && editable(sk, s) ? s.pts.findIndex((q) => dist(q, raw) * k < 8) : -1;
      if (s && vi >= 0) { setDrag({ id: s.id, vertex: vi, start: raw, orig: s, before: sk }); return; }
      const hit = hitShape(raw);
      setSel(hit?.id ?? null);
      if (hit) setDrag({ id: hit.id, vertex: -1, start: raw, orig: hit, before: sk, group: groupOf(hit) });
      return;
    }
    const p = snapPt(raw, draft?.pts.at(-1) ?? null);
    setText("");
    const b = latest().board, d = b.draft;
    // A click on the first point closes an outline or a room.
    if (d && multi(d.kind) && d.pts.length >= 3 && dist(p, d.pts[0]) * k < 10) { run(finish(b, true, next, newId)); return; }
    // A second click on the same point (half of a double-click) adds nothing and says nothing.
    if (d && d.pts.length && dist(p, d.pts.at(-1)!) < 1e-6 && multi(d.kind)) return;
    // The same: a second click placing a part where one was just placed (a double-click). Judged on the
    // screen, not on the snapped point: the part just placed brings new snap points under the pointer.
    const lp = lastPlace.current;
    if (d?.kind === "insert" && lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) < 5 && e.timeStamp - lp.t < 500) return;
    if (d?.kind === "insert") lastPlace.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    // And the second click of a double-click while extending: it would go on to the shape after that.
    if (d?.kind === "extend") {
      if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) < 5 && e.timeStamp - lp.t < 500) return;
      lastPlace.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    }
    // And a click on the very spot of the same part placed earlier.
    if (d?.kind === "insert" && b.sk.shapes.some((s) => s.comp?.role === "outline" && s.comp.id === d.part && dist([Math.min(s.pts[0][0], s.pts[1][0]), Math.min(s.pts[0][1], s.pts[1][1])], p) < 1e-6)) return;
    // Offset: a click first picks the shape (exactly where it is, not snapped), then shows the side.
    if (d?.kind === "offset" && (d.dist || d.through) && !d.target) { run(pickShape(b, hitShape(raw)?.id)); return; }
    // Path array: a click picks the path, exactly where clicked.
    if (d?.kind === "array" && d.pathA && !d.target) { run(arrayPathPick(b, hitShape(raw)?.id)); return; }
    // Fillet: a click on (within 10 px of) a corner rounds it; otherwise it picks the shape (a line,
    // or with P a whole shape). Exactly where clicked, not snapped.
    if (d?.kind === "fillet" || d?.kind === "chamfer") {
      let best: { id: string; vertex: number } | undefined, bd = 10 / k;
      if (!d.target && !d.all) for (const s of b.sk.shapes) {
        if (!canRound(s) || !editable(b.sk, s)) continue;
        const cs = cornerPoints(s);
        for (let vertex = 0; vertex < cs.length; vertex++) { const e = dist(cs[vertex], raw); if (e < bd) { bd = e; best = { id: s.id, vertex }; } }
      }
      // A placed part's pieces are never rounded: a click on one goes to the plate (or line) under it.
      // Shift held on the second line: a sharp corner, as in AutoCAD.
      run((d.kind === "fillet" ? filletPick : chamferPick)(b, best ? { ...best, at: raw } : { id: hitShape(raw, (s) => !s.comp)?.id, at: raw, sharp: e.shiftKey }, newId));
      return;
    }
    // Area: after O a click measures the shape under the pointer; a click on the first corner measures the corners.
    if (d?.kind === "area" && d.obj) { run(areaPick(b, hitShape(raw)?.id)); return; }
    if (d?.kind === "area" && d.pts.length >= 3 && dist(p, d.pts[0]) * k < 10) { run(areaClose(b)); return; }
    // Hatch: the smallest closed shape round the point, exactly where clicked.
    if (d?.kind === "hatch") { run(hatchPick(b, hitShape(raw, canHatch)?.id, newId)); return; }
    // Plate: a click picks the part under the pointer (or leaves it out again).
    if (d?.kind === "plate") { run(platePick(b, hitShape(raw)?.id)); return; }
    // Dimension: a click on an edge, circle or arc picks it (exactly where clicked); then a click places the line.
    if (d?.kind === "dim") { run(d.dimT ? pointInput(b, raw, next, newId) : dimPick(b, pickDimTarget(visibleSketch(b.sk), raw, 10 / k))); return; }
    // Break: the first click picks the nearest edge, exactly where clicked; the second point snaps.
    if (d?.kind === "break" && !d.target) { run(breakPick(b, trimPick(visibleSketch(b.sk), raw, 10 / k), raw)); return; }
    // Trim: the piece under the pointer, exactly where clicked.
    // Trim / extend with a fence (F): each click is a point of the fence (snapped like any point).
    if ((d?.kind === "trim" || d?.kind === "extend") && d.fence) { run(fencePoint(b, p)); return; }
    // Shift+click swaps: TRIM extends, EXTEND trims.
    if (d?.kind === "trim") { run(trimClick(b, raw, 10 / k, newId, e.shiftKey)); return; }
    // Extend: the end nearest to the pointer.
    if (d?.kind === "extend") { run(extendClick(b, raw, 10 / k, newId, e.shiftKey)); return; }
    // Edits: while picking, a click picks the shape under the pointer (or leaves it out again).
    if (d?.kind === "join") { run(editPick(b, (hitShape(raw, canJoin) ?? hitShape(raw))?.id)); return; }
    if (d && EDITS.includes(d.kind as never) && !d.chosen) { run(editPick(b, hitShape(raw)?.id)); return; }
    run(pointInput(b, p, next, newId));
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pan) { setView({ k, cx: pan.cx - (e.clientX - pan.x) / k, cy: pan.cy + (e.clientY - pan.y) / k }); return; }
    const raw = toMm(e);
    if (drag) {
      const g = sk.grid > 0 ? sk.grid : 0.1;
      const d: SkPt = [Math.round((raw[0] - drag.start[0]) / g) * g, Math.round((raw[1] - drag.start[1]) / g) * g];
      if (!d[0] && !d[1]) { if (sk !== drag.before) setSk(drag.before); return; }
      const mv = (q: SkPt): SkPt => [Math.round((q[0] + d[0]) * 1000) / 1000, Math.round((q[1] + d[1]) * 1000) / 1000];
      const moves = (s: SkShape) => s.id === drag.id || (!!drag.group && s.comp?.group === drag.group);
      setSk({ ...drag.before, grid: sk.grid, shapes: drag.before.shapes.map((s) => (moves(s) ? { ...s, pts: s.pts.map((q, i) => (drag.vertex < 0 || drag.vertex === i ? mv(q) : q)) } : s)) });
      return;
    }
    if (tool === "select" || ((tool === "trim" || tool === "extend") && !draft?.fence)) { setCursor(raw); setSnapHit(null); setPolarHit(null); return; }
    const at = snapAt(raw, draft?.pts.at(-1) ?? null);
    setCursor(at.p); setSnapHit(at.hit); setPolarHit(at.polar ?? null);
  };
  // A drag is one command: recorded once, when the button is let go, and only if something moved.
  const onUp = () => { setPan(null); if (drag && sk !== drag.before) commit(sk, undefined, drag.before); setDrag(null); };
  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const at = toMm(e), f = e.deltaY < 0 ? 1.2 : 1 / 1.2, nk = Math.min(80, Math.max(0.02, k * f));
    setView({ k: nk, cx: at[0] - (at[0] - cx) * (k / nk), cy: at[1] - (at[1] - cy) * (k / nk) });
  };
  const exportPlan = (kind: "dxf" | "svg") => {
    const text = kind === "dxf" ? planDxf(sk, { dims: dxfDims, hatch: dxfHatch }) : planSvg(sk, { title: part.name, hatch: true });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: kind === "dxf" ? "application/dxf" : "image/svg+xml" }));
    a.download = `${(part.name || "plan").replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") || "plan"}-plan.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setMsg({ kind: "info", text: `Saved ${a.download}: 1:1 in millimetres, holes exactly as drawn.` });
  };
  const openDxf = async (file: File | undefined) => {
    if (!file) return;
    setMsg({ kind: "info", text: `Reading ${file.name}…` });
    let doc: ReturnType<typeof parseDxf>;
    try { doc = file.size > DXF_LIMIT ? { error: "This file is too big to open here (over 25 MB). Save only the part you need as its own DXF." } : parseDxf(await file.text()); }
    catch { doc = { error: "The file could not be read. Is it still there?" }; }
    if ("error" in doc) { setMsg({ kind: "error", text: doc.error }); return; }
    setMsg(null); setDxfFile({ name: file.name, doc });
  };
  /** Puts the opened file on the board: one undo step. */
  const addFile = (plan: DxfPlan, h: number): string | null => {
    const r = addDxf(latest().board.sk, plan, h, newId);
    if ("error" in r) return r.error;
    run(cancel(latest().board));
    commit(r.sketch); setSel(null); fitPlan(r.sketch.shapes);
    setMsg({ kind: "info", text: `${dxfFile?.name ?? "DXF"} added: ${r.made.length} ${r.made.length === 1 ? "shape" : "shapes"}. Undo takes it all off again.` });
    setDxfFile(null);
    return null;
  };
  const fitPlan = (shapes: SkShape[]) => {
    const pts = shapes.flatMap((s) => shapeLines(s).flatMap((l) => l.pts));
    if (!pts.length) { setView(null); return; }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, k: Math.min(size.w / (w * 1.3 + 20), size.h / (h * 1.3 + 20)) });
  };

  // ---- the 3D solid, made by the CAD kernel a moment after the sketch changes
  const made = useMemo(() => applySketch(part, sk), [part, sk]);
  const valid = sk.shapes.filter((s) => !shapeProblem(s));
  const buildKey = JSON.stringify(made.features);
  useEffect(() => {
    if (!made.features.length) return;
    const t = window.setTimeout(() => {
      buildPart(made).then((r) => setResult({ key: buildKey, r }), (e: Error) => setResult({ key: buildKey, error: e.message }));
    }, 250);
    return () => window.clearTimeout(t);
  }, [buildKey, made]);
  const cur = made.features.length ? (result?.key === buildKey ? result : null) : null;
  const shown = made.features.length ? (cur?.r ?? result?.r) : undefined;
  useEffect(() => {
    if (!host3d.current) return;
    const p = new SketchPreview(host3d.current);
    preview.current = p;
    return () => { p.destroy(); preview.current = null; };
  }, []);
  useEffect(() => {
    const grow = valid.length > grown.current;
    grown.current = valid.length;
    preview.current?.setSolid(shown?.mesh ?? null, part.colour ?? DEFAULT_COLOUR, grow);
  }, [shown, part.colour, valid.length]);
  // What each shape is now: automatic shapes are holes or solid depending on what they are inside.
  const resolved = useMemo(() => resolveSketch(sk), [sk]);
  const isHole = (s: SkShape) => (resolved.get(s.id)?.op ?? s.op) === "cut";
  const through = (s: SkShape) => s.v === 2 && s.op === "auto" && isHole(s) && !!resolved.get(s.id)?.parent;
  useEffect(() => { preview.current?.setPlan(sk.shapes.flatMap((s) => shapeLines(s).map((l) => ({ polys: [l.pts], cut: (resolved.get(s.id)?.op ?? s.op) === "cut", open: !l.closed, flat: isFlat(s) }))), sk.grid); }, [sk, resolved]);
  /** Shapes that rise into the solid (lines, arcs and open polylines stay flat). */
  // A part's holes with no plate round them make nothing.
  // A part's mounting holes are never solids (on their own they make nothing).
  const solids = valid.filter((s) => (!isFlat(s) && s.comp?.role !== "hole") || (s.kind === "text" && s.relief?.mode === "raise"));

  const done = () => { onDone(made); };
  // Typing "12" into a height field is one change, not two.
  const setShape = (id: string, patch: Partial<SkShape>) => commit({ ...sk, shapes: sk.shapes.map((s) => (s.id === id ? { ...s, ...patch } : s)) }, `${id}:${Object.keys(patch).join(",")}`);

  // ---- drawing the plan
  const grid = (() => {
    const out: React.ReactElement[] = [];
    let g = sk.grid > 0 ? sk.grid : 10;
    while (g * k < 7) g *= 2;
    const major = g * 10;
    const x0 = cx - size.w / 2 / k, x1 = cx + size.w / 2 / k, y0 = cy - size.h / 2 / k, y1 = cy + size.h / 2 / k;
    if ((x1 - x0) / g > 400) return out;
    for (let x = Math.ceil(x0 / g) * g; x <= x1; x += g) { const sx = toS([x, 0])[0]; out.push(<line key={`x${x}`} x1={sx} x2={sx} y1={0} y2={size.h} className={Math.abs(x) < 1e-6 ? "axis" : Math.abs(x / major - Math.round(x / major)) < 1e-6 ? "major" : "minor"} />); }
    for (let y = Math.ceil(y0 / g) * g; y <= y1; y += g) { const sy = toS([0, y])[1]; out.push(<line key={`y${y}`} y1={sy} y2={sy} x1={0} x2={size.w} className={Math.abs(y) < 1e-6 ? "axis" : Math.abs(y / major - Math.round(y / major)) < 1e-6 ? "major" : "minor"} />); }
    return out;
  })();
  const path = (polys: SkPt[][]) => polys.map((p) => `M${p.map((q) => toS(q).map((v) => v.toFixed(1)).join(" ")).join("L")}Z`).join("");
  // Labels already on the plan this render: a label that would sit on top of another is left out
  // (a floor and the wall drawn along its edge share the same length).
  const placed: [number, number][] = [];
  const dimLabel = (a: SkPt, b: SkPt, text: string, key: string, off = 12) => {
    const [ax, ay] = toS(a), [bx, by] = toS(b);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 26) return null;
    let ang = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
    if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    const mx = (ax + bx) / 2 - nx * off, my = (ay + by) / 2 - ny * off;
    if (placed.some(([x, y]) => Math.hypot(x - mx, y - my) < 16)) return null;
    placed.push([mx, my]);
    return <text key={key} x={mx} y={my} transform={`rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})`} className="ws-sk-dim">{text}</text>;
  };
  /** The shapes an edit command has picked (a placed part's pieces together). */
  const picked = useMemo(() => (draft?.ids?.length ? withGroups(sk.shapes, draft.ids) : new Set<string>()), [draft, sk.shapes]);
  /** The dimensions of a sketch on the plan: lines and arrows to scale, text at a readable size. */
  const dimsEl = (s: Sketch) => dimEntities(s).map((e, i) => {
    if (e.type === "line") { const [ax, ay] = toS(e.a), [bx, by] = toS(e.b); return <line key={i} x1={ax} y1={ay} x2={bx} y2={by} className="ws-sk-dimline" />; }
    if (e.type === "text") { const [x, y] = toS(e.at); return <text key={i} x={x} y={y} transform={e.angle ? `rotate(${(-e.angle).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})` : undefined} className="ws-sk-dimtext">{e.text}</text>; }
    return null;
  });
  const shapeEl = (s: SkShape) => {
    const isSel = s.id === sel || (!!selGroup && s.comp?.group === selGroup) || (draft?.kind === "plate" && !!s.comp && !!draft.parts?.includes(s.comp.group)) || picked.has(s.id);
    const flat = isFlat(s);
    const cls = `ws-sk-shape${isLockedShape(sk, s) ? " locked" : ""} ${s.guide ? `guide ${s.comp?.role ?? ""}` : flat ? "flat" : isHole(s) ? "cut" : s.kind === "wall" ? "wall" : "add"}${s.comp ? " comp" : ""}${isSel ? " sel" : ""}`;
    const arc = s.kind === "arc" ? arcGeom(s.pts[0], s.pts[1], s.pts[2]) : null;
    // A component's outline shows its name and size; its port and keep-out zones only their name.
    const guideDims = () => {
      const [[x1, y1], [x2, y2]] = s.pts, [ax, ay] = toS([Math.min(x1, x2), Math.max(y1, y2)]), [bx, by] = toS([Math.max(x1, x2), Math.min(y1, y2)]);
      const name = s.name && bx - ax > s.name.length * 5.5 + 8 && by - ay > 14
        ? <text key="n" x={(ax + bx) / 2} y={s.comp?.role === "outline" ? ay + 15 : (ay + by) / 2 + 4} className="ws-sk-guide-name">{s.name}</text> : null;
      return [name, ...(s.comp?.role === "outline" ? edgeLengths(s).slice(0, 2).map((e, i) => dimLabel(e.a, e.b, f1(e.len), `e${i}`)) : [])];
    };
    const dims = s.guide && s.kind === "rect" ? guideDims() : s.kind === "circle"
      ? [(() => { const [x, y] = toS(s.pts[0]); return <text key="d" x={x} y={y + 4} className="ws-sk-dim">Ø{f1(dist(s.pts[0], s.pts[1]) * 2)}</text>; })()]
      : arc ? [(() => { const [x, y] = toS(s.pts[1]); return <text key="r" x={x} y={y - 8} className="ws-sk-dim">R{f1(arc.r)}</text>; })()]
      : edgeLengths(s).map((e, i) => dimLabel(e.a, e.b, f1(e.len), `e${i}`, s.kind === "wall" ? (s.thick ?? 4) * k / 2 + 10 : 12));
    return <g key={s.id} data-shape={s.id}>
      {flat
        ? shapeLines(s).map((l, i) => { const P = l.closed ? "polygon" : "polyline"; return <P key={i} points={l.pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} className={cls} />; })
        : <path d={path(shapePolys(s))} className={cls} fillRule="evenodd" />}
      {s.kind === "wall" ? <polyline points={[...s.pts, ...(s.closed ? [s.pts[0]] : [])].map((q) => toS(q).join(",")).join(" ")} className="ws-sk-centre" /> : null}
      {dims}
      {isSel && tool === "select" && !s.comp ? s.pts.map((q, i) => { const [x, y] = toS(q); return <rect key={i} x={x - 4} y={y - 4} width={8} height={8} className="ws-sk-grip" />; }) : null}
    </g>;
  };
  const draftEl = (() => {
    if ((draft?.kind === "trim" || draft?.kind === "extend") && draft.fence && draft.pts.length) {
      // The fence so far, on to the pointer: what it crosses is trimmed or extended on Enter.
      const pts = cursor ? [...draft.pts, cursor] : draft.pts;
      return <g className="ws-sk-ghost ws-sk-fence" data-testid="sk-fence"><polyline points={pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} /></g>;
    }
    if ((draft?.kind === "fillet" || draft?.kind === "chamfer") && draft.target) {
      // The first of two lines, highlighted until the second is clicked.
      const first = sk.shapes.find((x) => x.id === draft.target);
      return first ? <g className="ws-sk-ghost">{shapeLines(first).map((l, j) => <polyline key={j} points={l.pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} className="picked" />)}</g> : null;
    }
    if (draft?.kind === "plate" && draft.dist !== undefined) {
      // The plate as it will be made: round the picked parts, or all of them.
      const r = plateAround(sk.shapes, draft.parts ?? [], draft.dist, next.h, () => "ghost");
      if ("error" in r) return null;
      const [[x0, y0], [x1, y1]] = r.shape.pts, [sx, sy] = toS([x1, y0]);
      return <g className="ws-sk-ghost" data-testid="sk-plate-ghost">
        <path d={path(shapePolys(r.shape))} className={r.warn ? "warn" : ""} />
        <text x={sx + 8} y={sy + 16} className="ws-sk-live">plate {f1(x1 - x0)} × {f1(y1 - y0)} mm{r.warn ? ` · hole too near the edge: margin ${r.needed} mm` : ""}</text>
      </g>;
    }
    if (draft?.kind === "offset") {
      // The picked shape highlighted, and its copy where it would go for the side the pointer is on.
      const src = draft.target ? sk.shapes.find((x) => x.id === draft.target) : undefined;
      if (!src || !cursor || !(draft.dist || draft.through)) return null;
      // Through: the copy passes through the pointer.
      const path = draft.through ? pathOf(src) : null, far = path ? nearestOn(path, cursor).d : draft.dist!;
      const r = far >= 0.01 ? offsetShape(src, far, cursor, () => "ghost") : { error: "" };
      const line = (s: SkShape, cls: string) => shapeLines(s).map((l, j) => { const P = l.closed ? "polygon" : "polyline"; return <P key={`${cls}${j}`} points={l.pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} className={cls} />; });
      const [sx, sy] = toS(cursor);
      return <g className="ws-sk-ghost" data-testid="sk-offset-ghost">
        {line(src, "picked")}
        {"shape" in r ? line(r.shape, "") : null}
        <text x={sx + 12} y={sy + 18} className="ws-sk-live">{"shape" in r ? `offset ${f1(far)} mm` : r.error}</text>
      </g>;
    }
    if (draft?.kind === "align" && draft.chosen && draft.pts.length) {
      // Each source point joined to its destination (the last one on to the pointer while it is placed).
      const pts = draft.pts.length % 2 && cursor && draft.pts.length < 4 ? [...draft.pts, cursor] : draft.pts;
      return <g className="ws-sk-ghost" data-testid="sk-align-ghost">
        {[0, 2].filter((i) => pts[i + 1]).map((i) => { const [x1, y1] = toS(pts[i]), [x2, y2] = toS(pts[i + 1]); return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className="ws-sk-rubber" />; })}
        {pts.map((q, i) => { const [x, y] = toS(q); return <circle key={`p${i}`} cx={x} cy={y} r={4} className={i % 2 ? "" : "picked"} />; })}
      </g>;
    }
    // Rotate by reference: nothing to show until the reference angle is known.
    if (draft?.kind === "rotate" && draft.refRot && draft.rref === undefined) return null;
    if (draft && (draft.kind === "move" || draft.kind === "copy" || draft.kind === "rotate") && draft.chosen && draft.pts.length && cursor && !draft.disp) {
      // The picked shapes where they would go for the pointer.
      const base = draft.pts[0], [sx, sy] = toS(cursor);
      const ang = Math.round(((Math.atan2(cursor[1] - base[1], cursor[0] - base[0]) * 180) / Math.PI - (draft.kind === "rotate" ? draft.rref ?? 0 : 0)) * 10) / 10;
      const moved = draft.kind === "rotate"
        ? (() => { const r = rotateShapes(sk.shapes, draft.ids ?? [], base, ang); return "shapes" in r ? r.shapes.filter((x) => picked.has(x.id)) : []; })()
        : sk.shapes.filter((x) => picked.has(x.id)).map((x) => ({ ...x, pts: x.pts.map((q) => [q[0] + cursor[0] - base[0], q[1] + cursor[1] - base[1]] as SkPt) }));
      return <g className="ws-sk-ghost" data-testid="sk-edit-ghost">
        {moved.flatMap((x, i) => shapeLines(x).map((l, j) => { const P = l.closed ? "polygon" : "polyline"; return <P key={`${i}.${j}`} points={l.pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} />; }))}
        <line x1={toS(base)[0]} y1={toS(base)[1]} x2={sx} y2={sy} className="ws-sk-rubber" />
        <text x={sx + 12} y={sy + 18} className="ws-sk-live">{draft.kind === "rotate" ? `${ang}°` : `${f1(cursor[0] - base[0])}, ${f1(cursor[1] - base[1])} mm`}</text>
      </g>;
    }
    if (draft?.kind === "mirror" && draft.pts.length && (draft.pts.length > 1 || cursor)) {
      // The mirror line, and the mirrored shapes where they would go.
      const a = draft.pts[0], b = draft.pts[1] ?? cursor!, [ax, ay] = toS(a), [bx, by] = toS(b);
      const r = mirrorShapes(sk, draft.ids ?? [], a, b, true, () => "ghost");
      const flipped = "sketch" in r ? r.sketch.shapes.slice(sk.shapes.length) : [];
      return <g className="ws-sk-ghost" data-testid="sk-mirror-ghost">
        {flipped.flatMap((x, i) => shapeLines(x).map((l, j) => { const P = l.closed ? "polygon" : "polyline"; return <P key={`${i}.${j}`} points={l.pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} />; }))}
        <line x1={ax} y1={ay} x2={bx} y2={by} className="ws-sk-rubber" />
        {"error" in r && dist(a, b) > 1e-6 ? <text x={bx + 12} y={by + 18} className="ws-sk-live">{r.error}</text> : null}
      </g>;
    }
    // Shift swaps TRIM and EXTEND, so the preview swaps too. Nothing while a fence is drawn or R erases.
    const swapped = shift && (draft?.kind === "trim" || draft?.kind === "extend");
    if ((draft?.kind === "trim" || draft?.kind === "extend") && (draft.fence || draft.rm)) return null;
    if (((draft?.kind === "extend" && !swapped) || (draft?.kind === "trim" && swapped)) && cursor) {
      // What a click here would add.
      const id = trimPick(sk, cursor, 10 / k, canExtend), r = id && editable(sk, sk.shapes.find((x) => x.id === id)!) ? extendAt(sk, id, cursor) : null;
      return r && "sketch" in r ? <polyline points={r.added.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} fill="none" stroke="#4ade80" strokeWidth={4} strokeLinecap="round" pointerEvents="none" data-testid="sk-extend-ghost" /> : null;
    }
    if ((draft?.kind === "trim" || draft?.kind === "extend") && cursor) {
      // The piece a click would remove, in red.
      const id = trimPick(sk, cursor, 10 / k), r = id && editable(sk, sk.shapes.find((x) => x.id === id)!) ? trimAt(sk, id, cursor, () => "ghost") : null;
      return r && "sketch" in r ? <polyline points={r.removed.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} fill="none" stroke="#ff6b6b" strokeWidth={4} strokeLinecap="round" pointerEvents="none" data-testid="sk-trim-ghost" /> : null;
    }
    if (draft?.kind === "dim" && draft.dimT && cursor) {
      // The dimension where it would go for the pointer.
      const t = draft.dimT, probe: SkDim = { id: "ghost", shape: t.shape, kind: t.kind, ...(t.edge !== undefined ? { edge: t.edge } : {}), ...(t.ang !== undefined ? { ang: t.ang } : {}) };
      const sk0 = { ...sk, dims: [probe] }, g0 = dimGeom(sk0, probe);
      if (!g0) return null;
      if (g0.kind === "radial") probe.ang = (Math.atan2(cursor[1] - g0.c[1], cursor[0] - g0.c[0]) * 180) / Math.PI;
      else probe.off = offsetThrough(sk0, probe, cursor);
      return <g className="ws-sk-ghost" data-testid="sk-dim-ghost">{dimsEl(sk0)}</g>;
    }
    if (draft?.kind === "polygon" && draft.sides && draft.pts.length && cursor && dist(cursor, draft.pts[0]) > 1e-6) {
      const pts = regularPolygon(draft.pts[0], draft.sides, dist(cursor, draft.pts[0]), !!draft.flats, cursor), [sx, sy] = toS(cursor);
      return <g className="ws-sk-ghost" data-testid="sk-polygon-ghost">
        <polygon points={pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} />
        <text x={sx + 12} y={sy + 18} className="ws-sk-live">{draft.flats ? "flats" : "corners"} R {f1(dist(cursor, draft.pts[0]))} mm</text>
      </g>;
    }
    if (draft?.kind === "stretch" && draft.pts.length && (cursor || draft.pts.length > 1)) {
      // The crossing window, then the shapes as they would be stretched for the pointer.
      const a = draft.pts[0], b2 = draft.pts.length > 1 ? draft.pts[1] : cursor!, [ax, ay] = toS(a), [bx, by] = toS(b2);
      let ghost: SkShape[] = [];
      if (draft.pts.length === 3 && cursor) {
        const r = stretchShapes(sk, a, b2, [cursor[0] - draft.pts[2][0], cursor[1] - draft.pts[2][1]]);
        if ("sketch" in r) ghost = r.sketch.shapes.filter((x, i) => x !== sk.shapes[i]);
      }
      return <g className="ws-sk-ghost" data-testid="sk-stretch-ghost">
        <rect x={Math.min(ax, bx)} y={Math.min(ay, by)} width={Math.abs(bx - ax)} height={Math.abs(by - ay)} className="ws-sk-window" />
        {ghost.flatMap((x, i) => shapeLines(x).map((l, j) => { const P = l.closed ? "polygon" : "polyline"; return <P key={`${i}.${j}`} points={l.pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} />; }))}
        {draft.pts.length === 3 && cursor ? <line x1={toS(draft.pts[2])[0]} y1={toS(draft.pts[2])[1]} x2={toS(cursor)[0]} y2={toS(cursor)[1]} className="ws-sk-rubber" /> : null}
      </g>;
    }
    if (draft?.kind === "break" && draft.target && cursor) {
      // The piece the second point would take out, in red.
      const r = breakAt(sk, draft.target, draft.pts[0], cursor, () => "ghost");
      const [sx, sy] = toS(cursor);
      return <g data-testid="sk-break-ghost">
        {"sketch" in r && r.removed.length > 1 ? <polyline points={r.removed.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} fill="none" stroke="#ff6b6b" strokeWidth={4} strokeLinecap="round" pointerEvents="none" /> : null}
        {"error" in r ? <text x={sx + 12} y={sy + 18} className="ws-sk-live">{r.error}</text> : null}
      </g>;
    }
    if (draft?.kind === "ellipse" && draft.pts.length && cursor) {
      const [c] = draft.pts, e = draft.pts[1] ?? cursor, a = dist(c, e), [sx, sy] = toS(cursor);
      const minor = draft.pts[1] && a > 1e-9 ? Math.abs((e[0] - c[0]) * (cursor[1] - c[1]) - (e[1] - c[1]) * (cursor[0] - c[0])) / a : null;
      return <g className="ws-sk-ghost" data-testid="sk-ellipse-ghost">
        {minor && minor > 0.05 ? <polygon points={ellipsePoints(c, e, minor, 0.2).map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} /> : null}
        <line x1={toS(c)[0]} y1={toS(c)[1]} x2={toS(e)[0]} y2={toS(e)[1]} className="ws-sk-rubber" />
        <text x={sx + 12} y={sy - 10} className="ws-sk-live">{minor !== null ? `${f2(2 * a)} × ${f2(2 * minor)} mm` : `half-axis ${f2(a)} mm`}</text>
      </g>;
    }
    if (draft?.kind === "text" && draft.pts.length) {
      // The height or angle being shown, then the words as they are typed.
      const base = draft.pts[0], c = cursor ?? base, [bx, by] = toS(base), [sx, sy] = toS(c);
      const h = draft.th ?? dist(base, c), ang = draft.ang ?? (draft.th !== undefined && dist(base, c) > 1e-9 ? angleOf(base, c) : 0);
      const words = draft.th !== undefined && draft.ang !== undefined ? typed : "TEXT";
      const strokes = h >= 0.5 ? textStrokes({ pts: textPoints(base, h, ang), text: words || " " }) : [];
      return <g className="ws-sk-ghost" data-testid="sk-text-ghost">
        {strokes.map((st, i) => <polyline key={i} points={st.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} />)}
        {draft.ang === undefined ? <line x1={bx} y1={by} x2={sx} y2={sy} className="ws-sk-rubber" /> : null}
        {draft.ang === undefined ? <text x={sx + 12} y={sy - 10} className="ws-sk-live">{draft.th === undefined ? `height ${f2(h)} mm` : `${f2(ang)}°`}</text> : null}
      </g>;
    }
    if (draft?.kind === "dist" || draft?.kind === "area") {
      // What is being measured: the points so far to the pointer, or the last result, until the next one.
      const live = draft.pts.length ? (cursor && !draft.obj ? [...draft.pts, cursor] : draft.pts) : draft.shown ?? [];
      if (live.length < 2) return null;
      const scr = live.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" "), end = toS(live.at(-1)!);
      let label: string;
      if (draft.kind === "dist") { const m = measureDist(live[0], live[1]); label = `${f2(m.dist)} mm · ΔX ${f2(m.dx)} · ΔY ${f2(m.dy)} · ${f2(m.angle)}°`; }
      else label = live.length >= 3 ? `${areaText(pointsArea(live).area)} · perimeter ${f2(pointsArea(live).perimeter)} mm` : `${f2(dist(live[0], live[1]))} mm`;
      return <g className="ws-sk-measure" data-testid="sk-measure-ghost">
        {draft.kind === "area" && live.length >= 3 ? <polygon points={scr} /> : <polyline points={scr} />}
        {live.map((q, i) => { const [x, y] = toS(q); return <circle key={i} cx={x} cy={y} r={3} />; })}
        <text x={end[0] + 12} y={end[1] - 10} className="ws-sk-live">{label}</text>
      </g>;
    }
    if (draft?.kind === "insert") {
      // The part as it will be placed, with its lower-left corner at the pointer.
      const d = draft.part ? partData(draft.part) : undefined;
      if (!d || !cursor) return null;
      const ghost = footprintShapes(d, cursor, draft.rot ?? 0, next.mount, next.h, () => "ghost", "ghost");
      const [sx, sy] = toS(cursor);
      return <g className="ws-sk-ghost" data-testid="sk-ghost">
        {ghost.flatMap((s, i) => shapeLines(s).map((l, j) => <polygon key={`${i}.${j}`} points={l.pts.map((q) => toS(q).map((v) => v.toFixed(1)).join(",")).join(" ")} className={s.comp?.role ?? ""} />))}
        <text x={sx + 12} y={sy + 18} className="ws-sk-live">{d.name}{draft.rot ? ` · ${draft.rot}°` : ""} · {f1(cursor[0])}, {f1(cursor[1])}</text>
      </g>;
    }
    if (!draft || !draft.pts.length) return null;
    const last = draft.pts.at(-1)!, c = cursor ?? last;
    if (draft.kind === "arc") {
      const [sx, sy] = toS(c);
      const line = (a: SkPt, b: SkPt) => <line x1={toS(a)[0]} y1={toS(a)[1]} x2={toS(b)[0]} y2={toS(b)[1]} className="ws-sk-rubber" />;
      // Centre mode: centre → start sets the radius; then the arc runs anticlockwise to the pointer.
      const three = draft.centre ? (draft.pts.length === 2 ? arcFromCentre(draft.pts[0], draft.pts[1], c) : null) : draft.pts.length === 2 && arcGeom(draft.pts[0], draft.pts[1], c) ? [draft.pts[0], draft.pts[1], c] as [SkPt, SkPt, SkPt] : null;
      const g = three ? arcGeom(three[0], three[1], three[2]) : null;
      return <g>
        {three ? <polyline points={arcPoints(three[0], three[1], three[2]).map((q) => toS(q).join(",")).join(" ")} className="ws-sk-draft open" /> : null}
        {draft.centre ? <>{line(draft.pts[0], draft.pts.length === 1 ? c : draft.pts[1])}{draft.pts.length === 2 ? line(draft.pts[0], c) : null}</> : !three ? line(last, c) : null}
        <text x={sx + 12} y={sy - 10} className="ws-sk-live">{g ? `R ${f1(g.r)} mm · ${f1(Math.abs(g.sweep) * 180 / Math.PI)}°` : draft.centre && draft.pts.length === 1 ? `R ${f1(dist(draft.pts[0], c))} mm` : `${f1(dist(last, c))} mm`}</text>
      </g>;
    }
    if (draft.kind === "rect") {
      const s: SkShape = { id: "draft", kind: "rect", pts: [draft.pts[0], c], h: 1, op: "add" };
      const w = Math.abs(c[0] - draft.pts[0][0]), h = Math.abs(c[1] - draft.pts[0][1]);
      const [sx, sy] = toS(c);
      return <g><path d={path(shapePolys(s))} className="ws-sk-draft" />{edgeLengths(s).slice(0, 2).map((e, i) => dimLabel(e.a, e.b, f1(e.len), `r${i}`))}<text x={sx + 12} y={sy - 10} className="ws-sk-live">{f1(w)} × {f1(h)} mm</text></g>;
    }
    if (draft.kind === "circle") {
      const r = dist(draft.pts[0], c), [x, y] = toS(draft.pts[0]), [sx, sy] = toS(c);
      return <g><circle cx={x} cy={y} r={r * k} className="ws-sk-draft" /><line x1={x} y1={y} x2={sx} y2={sy} className="ws-sk-rubber" /><text x={sx + 12} y={sy - 10} className="ws-sk-live">R {f1(r)} · Ø {f1(r * 2)} mm</text></g>;
    }
    const pts = [...draft.pts, c];
    const [sx, sy] = toS(c);
    const closing = draft.pts.length >= 3 && dist(c, draft.pts[0]) * k < 10;
    return <g>
      {draft.kind === "wall" && pts.length >= 2 ? <path d={path(shapePolys({ id: "d", kind: "wall", pts, h: 1, op: "add", thick: next.thick }))} className="ws-sk-draft" fillRule="evenodd" /> : null}
      <polyline points={draft.pts.map((q) => toS(q).join(",")).join(" ")} className="ws-sk-rubber solid" />
      <line x1={toS(last)[0]} y1={toS(last)[1]} x2={sx} y2={sy} className="ws-sk-rubber" />
      {draft.pts.slice(1).map((q, i) => dimLabel(draft.pts[i], q, f1(dist(draft.pts[i], q)), `d${i}`))}
      <text x={sx + 12} y={sy - 10} className="ws-sk-live">{f1(dist(last, c))} mm  ∠{f1(angleOf(last, c))}°</text>
      {closing ? <circle cx={toS(draft.pts[0])[0]} cy={toS(draft.pts[0])[1]} r={9} className="ws-sk-close" /> : null}
    </g>;
  })();

  /** One row per placed component (on its first piece): its name, how it is fixed, and its holes. */
  /** The layer a shape (a placed part as a whole) is on, changeable. */
  // An open menu keeps every key typed (the page never sees them), so a command typed after choosing a row
  // would be lost. The first click on a row only chooses it; its menus open once it is chosen.
  const chooseFirst = (e: React.MouseEvent, id: string, chosen: boolean) => {
    if (chosen || !(e.target instanceof HTMLSelectElement)) return;
    e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); setSel(id);
  };
  const layerSelect = (s: SkShape, i: number, label: string) => <select value={layerOf(s)} onClick={(e) => e.stopPropagation()} onChange={(e) => { const why = lockedWhy(sk, s); if (why) { setMsg({ kind: "error", text: why }); return; } commit(moveToLayer(sk, [s.id], e.target.value)); }}
    aria-label={`${label}: layer`} title="The layer it is on" data-testid={`sk-layer-of-${i}`} className={isHiddenShape(sk, s) ? "ws-sk-hiddenrow" : undefined}>{layerList(sk).map((l) => <option key={l.name} value={l.name}>{l.name}{l.hidden ? " (hidden)" : ""}{l.locked ? " (locked)" : ""}</option>)}</select>;
  const partRow = (s: SkShape, i: number) => {
    const c = s.comp!, g = c.group;
    if (sk.shapes.findIndex((x) => x.comp?.group === g) !== i) return null;
    const d = partData(c.id);
    const holes = sk.shapes.filter((x) => x.comp?.group === g && x.comp.role === "hole");
    const mount = holes[0]?.comp?.mount ?? "clear";
    const sizes = [...new Set(holes.map((h) => (h.comp?.boardD ? plateHole(h.comp.boardD, mount).label : "")).filter(Boolean))].join(" / ");
    const nThrough = holes.filter((h) => holeHasPlate(resolved, h.id)).length;
    const todo = d ? unverified(d).filter((x) => x === "mounting holes" || x === "board outline") : [];
    return <li key={g} className={`ws-sk-part${selGroup === g ? " sel" : ""}`} onMouseDownCapture={(e) => chooseFirst(e, s.id, selGroup === g)} onClick={() => setSel(s.id)} data-testid={`sk-part-${i}`}>
      <span className="ws-sk-name">{i + 1}. {d?.name ?? c.id}{todo.length ? <span className="pcb-warn" title={`Not verified in the data: ${todo.join(", ")}. Measure your part before printing.`} data-testid={`sk-unverified-${i}`}> ⚠ not verified</span> : null}</span>
      {holes.length ? <>
        <select value={mount} onClick={(e) => e.stopPropagation()} onChange={(e) => commit({ ...sk, shapes: setGroupMount(sk.shapes, g, e.target.value as Mount) })} aria-label={`${d?.name ?? "Part"}: how it is fixed`} data-testid={`sk-part-mount-${i}`}>{MOUNTS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
        <span className="pcb-muted" data-testid={`sk-part-holes-${i}`}>{holes.length} hole{holes.length === 1 ? "" : "s"} {sizes}{nThrough === holes.length ? " · through" : nThrough ? ` · ${nThrough} through` : " · draw a plate round it"}</span>
      </> : <span className="pcb-muted">no mounting holes</span>}
      {layerSelect(s, i, d?.name ?? "Part")}
      <button type="button" className="kit-clear" onClick={(e) => { e.stopPropagation(); commit({ ...sk, shapes: without(sk.shapes, s.id) }); }} aria-label={`Remove ${d?.name ?? "part"} ${i + 1}`}>✕</button>
    </li>;
  };
  /** A text in the shape list: its words, and flat, raised or engraved with depth and stroke width. */
  const textRow = (s: SkShape, i: number) => {
    const rel = s.relief, h = dist(s.pts[0], s.pts[1]), stroke = rel?.stroke ?? autoStroke(h), host = rel ? textHost(sk, s, resolved) : undefined;
    const setRel = (r: SkShape["relief"]) => setShape(s.id, { relief: r });
    const warn = !rel ? null
      : rel.mode === "engrave" && !host ? "Draw it on a solid shape to engrave it."
      : rel.mode === "engrave" && host && rel.depth >= host.h ? `${rel.depth} mm goes right through the ${host.h} mm shape: a stencil (the middles of A, B, O… fall out).`
      : stroke < MIN_PRINT_STROKE ? `Strokes ${stroke} mm wide are too thin for a 0.4 mm nozzle: make them ${MIN_PRINT_STROKE} mm or more, or the letters taller.`
      : null;
    return <>
      <input value={s.text ?? ""} maxLength={200} onClick={(e) => e.stopPropagation()} onChange={(e) => { if (e.target.value.trim()) setShape(s.id, { text: e.target.value }); }} aria-label={`Shape ${i + 1}: text`} data-testid={`sk-text-${i}`} />
      <select value={rel?.mode ?? "flat"} onClick={(e) => e.stopPropagation()} onChange={(e) => { const m = e.target.value; setRel(m === "flat" ? undefined : { mode: m as "raise" | "engrave", depth: rel?.depth ?? 1, ...(rel?.stroke ? { stroke: rel.stroke } : {}) }); }}
        aria-label={`Shape ${i + 1}: flat, raised or engraved`} title="Flat: a label on the drawing only. Raised: letters standing on the top of the solid under them. Engraved: cut down into it." data-testid={`sk-relief-${i}`}>
        <option value="flat">flat label</option><option value="raise">raised</option><option value="engrave">engraved</option>
      </select>
      {rel ? <>
        <label title={rel.mode === "raise" ? "How high the letters stand" : "How deep the letters are cut"}>{rel.mode === "raise" ? "up" : "down"} <input type="number" min={0.2} step={0.2} value={rel.depth} onChange={(e) => setRel({ ...rel, depth: Math.max(0.2, Number(e.target.value) || 0.2) })} aria-label={`Shape ${i + 1}: relief depth`} data-testid={`sk-relief-depth-${i}`} /></label>
        <label title="Width of each stroke of the letters (empty: 15% of the letter height)">w <input type="number" min={0.2} step={0.1} value={rel.stroke ?? ""} placeholder={String(autoStroke(h))} onChange={(e) => { const v = Number(e.target.value); const { stroke: _s, ...rest } = rel; void _s; setRel(v > 0 ? { ...rest, stroke: Math.max(0.2, v) } : rest); }} aria-label={`Shape ${i + 1}: stroke width`} data-testid={`sk-relief-stroke-${i}`} /></label>
      </> : null}
      {warn ? <small className="pcb-warn" data-testid={`sk-relief-warn-${i}`}>{warn}</small> : null}
    </>;
  };
  const hint = TOOLS.find((t) => t.id === tool)!.hint;
  const r = shown;
  const solidSize = r ? r.bbox.max.map((v, i) => v - r.bbox.min[i]) : null;

  return createPortal(<div className="ws-bp-backdrop">
    <div className="ws-bp ws-sk" role="dialog" aria-modal="true" aria-label="Drawing board" data-testid="sketch-board">
      <div className="ws-bp-bar">
        <b>Drawing board</b>
        <span className="ws-sk-tools" role="toolbar" aria-label="Drawing tools">
          {TOOLS.filter((t) => !t.hide).map((t) => <button key={t.id} type="button" className={tool === t.id ? "active" : ""} aria-pressed={tool === t.id} onClick={() => pickTool(t.id)} title={t.id === "select" ? "Select (Esc)" : `${t.label}: type ${t.key} and Enter`} data-testid={`sk-tool-${t.id}`}>{t.label} <kbd>{t.key}</kbd></button>)}
        </span>
        <label title="Place a real component on the plan (type I and its name)">Part <select value={draft?.kind === "insert" ? draft.part ?? "" : ""} onChange={(e) => { const id = e.target.value; e.target.blur(); if (!id) return; setText(""); run(startInsert(latest().board, id), PART_LIST.find((p) => p.id === id)?.typed); }} aria-label="Part to place" data-testid="sk-part">
          <option value="">choose…</option>
          {PART_LIST.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.typed}){unverified(COMPONENT_DATA[p.id]).some((x) => x === "mounting holes" || x === "board outline") ? " ⚠" : ""}</option>)}
        </select></label>
        <label title="How the next parts are fixed: this sets their hole sizes (from the hole presets)">Fix <select value={next.mount} onChange={(e) => { setNext({ ...next, mount: e.target.value as Mount }); e.target.blur(); }} aria-label="How placed parts are fixed" data-testid="sk-mount">{MOUNTS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
        <label>Grid <select value={sk.grid} onChange={(e) => setSk({ ...sk, grid: Number(e.target.value) })} aria-label="Grid">{[0, 0.5, 1, 2, 5, 10, 50, 100].map((g) => <option key={g} value={g}>{g ? `${g} mm` : "off"}</option>)}</select></label>
        <span className="ws-sk-osnap" role="group" aria-label="Object snaps">
          <label title="Object snaps on or off (F3)"><input type="checkbox" checked={osOn} onChange={(e) => setOs(e.target.checked, osKinds)} data-testid="sk-osnap" /> Snap to</label>
          {SNAP_KINDS.map((x) => <label key={x} title={`Snap to ${SNAP_NAME[x].toLowerCase()}s`} className={osOn ? "" : "off"}><input type="checkbox" checked={osKinds.includes(x)} onChange={(e) => setOs(osOn, e.target.checked ? SNAP_KINDS.filter((y) => y === x || osKinds.includes(y)) : osKinds.filter((y) => y !== x))} data-testid={`sk-os-${x}`} /> {SNAP_NAME[x].replace("Intersection", "Cross").replace("point", "")}</label>)}
        </span>
        <label>Angle <select value={mode} onChange={(e) => setMode(e.target.value as SnapMode)} aria-label="Snap angle" data-testid="sk-snap"><option value="angle">15° steps</option><option value="polar">Polar tracking (F10)</option><option value="ortho">Ortho 90° (F8)</option><option value="free">Free</option></select></label>
        {mode === "polar" ? <label title="Polar tracking: the pointer is pulled onto multiples of this angle when it comes near one">Every <select value={polarInc} onChange={(e) => setPolarInc(Number(e.target.value))} aria-label="Polar tracking angle" data-testid="sk-polar-inc">{POLAR_INCS.map((a) => <option key={a} value={a}>{a}°</option>)}</select></label> : null}
        <label title="Height of the next shape">Height <input type="number" min={0.2} step={1} value={next.h} onChange={(e) => setNext({ ...next, h: Math.max(0.2, Number(e.target.value) || 0.2) })} data-testid="sk-next-h" /></label>
        <label title="Height and thickness of the next wall">Wall <input type="number" min={0.2} step={1} value={next.wallH} onChange={(e) => setNext({ ...next, wallH: Math.max(0.2, Number(e.target.value) || 0.2) })} aria-label="Wall height" /> × <input type="number" min={0.4} step={0.5} value={next.thick} onChange={(e) => setNext({ ...next, thick: Math.max(0.4, Number(e.target.value) || 0.4) })} aria-label="Wall thickness" data-testid="sk-next-thick" /></label>
        <select value={next.op} onChange={(e) => setNext({ ...next, op: e.target.value as SkShape["op"] })} aria-label="Next shape: solid or hole" title="Automatic: a shape drawn inside another is a hole through it; a shape inside a hole is solid again" data-testid="sk-next-op"><option value="auto">Auto: inside = hole</option><option value="add">Always solid</option><option value="cut">Always a hole</option></select>
        <button type="button" onClick={() => setMsg(undoMsg(undo()))} disabled={!hist.past.length && !draft} title="Undo (Ctrl+Z, or type U)" data-testid="sk-undo">Undo</button>
        <button type="button" onClick={() => setMsg(redoMsg(redo()))} disabled={!hist.future.length || drawing(draft)} title="Redo (Ctrl+Y, or type REDO)" data-testid="sk-redo">Redo</button>
        <button type="button" onClick={() => fitPlan(sk.shapes)} title="Show the whole plan" data-testid="sk-fit">Fit</button>
        <button type="button" onClick={() => dxfInput.current?.click()} title="Open a DXF drawing (AutoCAD, LibreCAD, Fusion 360, laser-cutting sites) and add it to this plan" data-testid="sk-open-dxf">Open DXF</button>
        <input ref={dxfInput} type="file" accept=".dxf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void openDxf(f); }} aria-label="DXF file" data-testid="sk-dxf-file" />
        <button type="button" onClick={() => exportPlan("dxf")} disabled={!sk.shapes.length} title="Download the plan as DXF (millimetres, 1:1) for a laser cutter, CNC router or other CAD. Holes are exactly as drawn (no print compensation); placed parts' outlines are left out." data-testid="sk-export-dxf">Save DXF</button>
        <label title="Put the hatching in the DXF (lines on their own HATCH layer; a solid fill is not written). Leave off for a laser cutter or CNC, so the hatch lines are not cut."><input type="checkbox" checked={dxfHatch} onChange={(e) => setDxfHatch(e.target.checked)} data-testid="sk-dxf-hatch" /> Hatch</label>
        <label title="Put the dimensions in the DXF (on their own DIMS layer). Leave off for a laser cutter or CNC, so they are not cut."><input type="checkbox" checked={dxfDims} onChange={(e) => setDxfDims(e.target.checked)} data-testid="sk-dxf-dims" /> Dims</label>
        <button type="button" onClick={() => exportPlan("svg")} disabled={!sk.shapes.length} title="Download the plan as SVG at 1:1 in millimetres" data-testid="sk-export-svg">Save SVG</button>
        <button type="button" className="ws-sk-done" onClick={done} disabled={!solids.length} title={solids.length ? undefined : "Draw a closed shape (rectangle, circle, closed polyline or wall) to make a solid"} data-testid="sk-done">Done: make 3D</button>
        <button type="button" onClick={onClose} aria-label="Close without saving" className="ws-bp-close">✕</button>
      </div>
      <p className="ws-sk-hint" data-testid="sk-hint"><b>{TOOLS.find((t) => t.id === tool)!.label}:</b> {hint}</p>
      <div className="ws-sk-body">
        <div className="ws-sk-plan">
          <svg ref={svgRef} width="100%" height="100%" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onLostPointerCapture={onUp} onPointerLeave={() => { setCursor(null); setSnapHit(null); }} onWheel={onWheel}
            onDoubleClick={() => { const b = latest().board, d = b.draft; if (d && multi(d.kind)) run(finish(b, false, next, newId)); }} onContextMenu={(e) => e.preventDefault()} data-testid="sk-plan" style={{ cursor: tool === "select" ? "default" : "crosshair" }}>
            <g className="ws-sk-grid">{grid}</g>
            <g data-testid="sk-hatches">{shownHatches(shownSk).map((h) => {
              if (h.pattern === "solid") return <path key={h.id} d={path(hatchRegion(sk, h.shape))} fillRule="evenodd" className="ws-sk-hatch solid" data-hatch={h.shape} />;
              const ls = hatchLines(sk, h) ?? [];
              return <g key={h.id} className="ws-sk-hatch" data-hatch={h.shape}>{ls.map(([a, b2], i) => { const [x1, y1] = toS(a), [x2, y2] = toS(b2); return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />; })}</g>;
            })}</g>
            {[...shownSk.shapes].sort((a, b) => Number(b.id === sel) - Number(a.id === sel)).map(shapeEl)}
            <g data-testid="sk-dims">{dimsEl(shownSk)}</g>
            {draftEl}
            {cursor && tool !== "select" ? (() => { const [x, y] = toS(cursor); return <g className="ws-sk-cursor"><line x1={x - 10} x2={x + 10} y1={y} y2={y} /><line x1={x} x2={x} y1={y - 10} y2={y + 10} /></g>; })() : null}
            {polarHit && !snapHit && cursor && tool !== "select" ? (() => {
              // Polar tracking: a dashed ray from the last point along the tracking angle, and its length and angle.
              const [x1, y1] = toS(polarHit.from), [x2, y2] = toS(polarRayEnd(polarHit.from, polarHit.hit.ang, 4000 / k)), [cx, cy] = toS(cursor);
              return <g className="ws-sk-polar" data-testid="sk-polar" data-ang={polarHit.hit.ang}><line x1={x1} y1={y1} x2={x2} y2={y2} /><text x={cx + 14} y={cy + 22}>{polarText(polarHit.hit)}</text></g>;
            })() : null}
            {snapHit && tool !== "select" ? (() => {
              // The snap marker, shaped as in AutoCAD: square endpoint, triangle midpoint, circle centre, X intersection.
              const [x, y] = toS(snapHit.pt), s = 7;
              const mark = snapHit.kind === "end" ? <rect x={x - s} y={y - s} width={2 * s} height={2 * s} />
                : snapHit.kind === "mid" ? <polygon points={`${x},${y - s} ${x + s},${y + s * 0.8} ${x - s},${y + s * 0.8}`} />
                : snapHit.kind === "cen" ? <circle cx={x} cy={y} r={s} />
                : <><line x1={x - s} y1={y - s} x2={x + s} y2={y + s} /><line x1={x - s} y1={y + s} x2={x + s} y2={y - s} /></>;
              return <g className="ws-sk-snap" data-testid="sk-snap-marker" data-kind={snapHit.kind}>{mark}<text x={x + 11} y={y + 18}>{SNAP_NAME[snapHit.kind]}</text></g>;
            })() : null}
          </svg>
          {/* The command line: the last entries, what to give next, what is being typed, and any mistake. */}
          <div className="ws-sk-cmd" data-testid="sk-cmdline" aria-live="polite">
            {log.map((l, i) => <div key={i} className="ws-sk-cmd-log">{l}</div>)}
            {msg ? <div className={`ws-sk-cmd-${msg.kind}`} role={msg.kind === "error" ? "alert" : undefined} data-testid="sk-msg" data-kind={msg.kind}>{msg.text}</div> : null}
            <div className="ws-sk-cmd-now"><span data-testid="sk-prompt">{prompt(board)}</span> <kbd className="ws-sk-cmd-typed" data-testid="sk-typed">{typed}<i className="ws-sk-caret" /></kbd></div>
          </div>
          <p className="ws-sk-status">{cursor ? `X ${f1(cursor[0])}  Y ${f1(cursor[1])} mm` : "Move over the plan"} · <span data-testid="sk-ortho-status">{shift ? "Ortho (Shift)" : mode === "ortho" ? "Ortho on (F8)" : mode === "angle" ? "15° steps" : "free"}</span> · <span data-testid="sk-osnap-status">{osOn && osKinds.length ? `snap: ${osKinds.map((x) => SNAP_NAME[x]).join(", ")} (F3)` : "snap off (F3)"}</span> · grid {sk.grid || "off"} · layer <b data-testid="sk-current-layer">{curLayer ?? "Default"}</b> · scroll to zoom, right-drag to pan</p>
          {!sk.shapes.length && !draft ? <div className="ws-sk-welcome" data-testid="sk-welcome">
            <b>New here? Three steps:</b>
            <ol><li>Pick a tool above (Rectangle is a good start) and click two corners on the grid. The sizes show while you draw. Or type: <kbd>REC</kbd> Enter, <kbd>0,0</kbd> Enter, <kbd>@60,40</kbd> Enter.</li>
              <li>Each shape rises into 3D on the right. Set its height in the list; a shape drawn inside another becomes a hole through it (switch it in the list if you want it solid).</li>
              <li>Press <b>Done: make 3D</b>. The part keeps the sketch, so you can open it again and change it.</li></ol>
            <small>For a house: draw the floor with Rectangle, then the walls with Wall and click back on the first point to close the room.</small>
          </div> : null}
        </div>
        <div className="ws-sk-side">
          <div className="ws-sk-3d" ref={host3d} data-testid="sk-3d"><button type="button" onClick={() => preview.current?.fit()} className="ws-sk-fit3d">Fit view</button></div>
          <p className="ws-sk-facts" data-testid="sk-facts" aria-live="polite">{!made.features.length ? (sk.shapes.some((s) => s.comp) ? "Parts are guides: draw a plate round them (a rectangle is fine) and their holes go through it." : sk.shapes.length ? "Only flat lines so far: close a polyline, or draw a rectangle, circle or wall, to make a solid." : "Nothing drawn yet.") : cur?.error ? <span className="pcb-bad">{cur.error}</span> : r ? <>{solidSize!.map(f1).join(" × ")} mm · {(r.volume / 1000).toFixed(2)} cm³ · {r.watertight ? <span className="pcb-ok">watertight</span> : <span className="pcb-bad">not watertight</span>}{!cur ? " · updating…" : ""}</> : "Building the solid…"}</p>
          <ul className="ws-sk-list" aria-label="Shapes" data-testid="sk-list">
            {sk.shapes.map((s, i) => { if (s.comp) return partRow(s, i); const prob = shapeProblem(s); return <li key={s.id} className={s.id === sel ? "sel" : ""} onMouseDownCapture={(e) => chooseFirst(e, s.id, s.id === sel)} onClick={() => setSel(s.id)}>
              <span className="ws-sk-name">{i + 1}. {shapeName(s)}{s.kind === "wall" ? (s.closed ? " (room)" : "") : ""}</span>
              {layerSelect(s, i, `Shape ${i + 1}`)}
              {s.kind === "text" ? <>{textRow(s, i)}</>
              : isFlat(s) ? <span className="pcb-muted" title="Lines, arcs and open polylines are drawing lines: they do not rise into the solid" data-testid={`sk-flat-${i}`}>flat drawing line</span> : <><select value={s.op} onChange={(e) => setShape(s.id, { op: e.target.value as SkShape["op"] })} aria-label={`Shape ${i + 1}: solid or hole`} data-testid={`sk-op-${i}`}>
                {s.v === 2 && s.kind !== "wall" ? <option value="auto">auto: {isHole(s) ? "hole" : "solid"}</option> : null}
                <option value="add">solid</option><option value="cut">hole</option>
              </select>
              {through(s) ? <span className="pcb-muted" title="An automatic hole goes right through the shape it is drawn in" data-testid={`sk-through-${i}`}>through</span> : <>
                <label>h <input type="number" min={0.2} step={1} value={s.h} onChange={(e) => setShape(s.id, { h: Math.max(0.2, Number(e.target.value) || 0.2) })} aria-label={`Shape ${i + 1} height`} data-testid={`sk-h-${i}`} /></label>
                <label title="Starts this high above the plan">z <input type="number" step={1} value={s.z ?? 0} onChange={(e) => setShape(s.id, { z: Number(e.target.value) || 0 })} aria-label={`Shape ${i + 1} start height`} /></label>
              </>}</>}
              {s.kind === "wall" ? <label>t <input type="number" min={0.4} step={0.5} value={s.thick ?? 4} onChange={(e) => setShape(s.id, { thick: Math.max(0.4, Number(e.target.value) || 0.4) })} aria-label={`Shape ${i + 1} wall thickness`} /></label> : null}
              <button type="button" className="kit-clear" onClick={(e) => { e.stopPropagation(); commit({ ...sk, shapes: sk.shapes.filter((x) => x.id !== s.id) }); }} aria-label={`Remove shape ${i + 1}`}>✕</button>
              {prob ? <small className="pcb-warn">{prob}</small> : null}
            </li>; })}
          </ul>
          <div className="ws-sk-layers" data-testid="sk-layers">
            <b>Layers</b>
            <ul className="ws-sk-list" aria-label="Layers">
              {layerList(sk).map((l) => {
                const n = sk.shapes.filter((x) => layerOf(x) === l.name).length, cur = (curLayer ?? "Default") === l.name;
                return <li key={l.name} className={cur ? "sel" : ""} data-testid={`sk-layer-${l.name}`}>
                  <label title="Draw new shapes on this layer"><input type="radio" name="sk-cur-layer" checked={cur} onChange={() => { const v = l.name === "Default" ? undefined : l.name; latest().board = { ...latest().board, layer: v }; setCurLayer(v); }} data-testid={`sk-layer-current-${l.name}`} /> {l.name}</label>
                  <span className="pcb-muted">{n} shape{n === 1 ? "" : "s"}</span>
                  <label title="Hide: off the plan and out of the DXF / SVG. It still builds in 3D."><input type="checkbox" checked={!!l.hidden} onChange={(e) => commit(setLayerFlag(sk, l.name, "hidden", e.target.checked))} data-testid={`sk-layer-hide-${l.name}`} /> hide</label>
                  <label title="Lock: shown and snapped to, but nothing on it can be picked or changed"><input type="checkbox" checked={!!l.locked} onChange={(e) => commit(setLayerFlag(sk, l.name, "locked", e.target.checked))} data-testid={`sk-layer-lock-${l.name}`} /> lock</label>
                  {l.name !== "Default" ? <button type="button" className="kit-clear" onClick={() => { const r = deleteLayer(sk, l.name); if ("error" in r) { setMsg({ kind: "error", text: r.error }); return; } commit(r.sketch); if (curLayer === l.name) { latest().board = { ...latest().board, layer: undefined }; setCurLayer(undefined); } }} aria-label={`Delete layer ${l.name}`} title="Delete this layer (only when it is empty)">✕</button> : null}
                </li>;
              })}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); const r = addLayer(sk, newLayer); if ("error" in r) { setMsg({ kind: "error", text: r.error }); return; } if (r.sketch !== sk) commit(r.sketch); latest().board = { ...latest().board, layer: r.name === "Default" ? undefined : r.name }; setCurLayer(r.name === "Default" ? undefined : r.name); setNewLayer(""); setMsg({ kind: "info", text: `Now drawing on ${r.name}.` }); }}>
              <input value={newLayer} onChange={(e) => setNewLayer(e.target.value)} placeholder="New layer name" aria-label="New layer name" maxLength={30} data-testid="sk-layer-new"
                // Enter adds the layer here (the board would otherwise take Enter back for the command line).
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); e.currentTarget.form?.requestSubmit(); e.currentTarget.blur(); } }} />
              <button type="submit" disabled={!newLayer.trim()} data-testid="sk-layer-add">Add</button>
            </form>
          </div>
          {liveDims(sk).length ? <ul className="ws-sk-list ws-sk-dims" aria-label="Dimensions" data-testid="sk-dim-list">
            {liveDims(sk).map((d, i) => {
              const g = dimGeom(sk, d)!, si = sk.shapes.findIndex((x) => x.id === d.shape), shp = sk.shapes[si];
              const what = d.kind === "diameter" ? "diameter" : d.kind === "radius" ? "radius" : d.kind === "h" ? "width" : d.kind === "v" ? "height" : `edge ${(d.edge ?? 0) + 1}`;
              return <li key={d.id} onClick={() => setSel(d.shape)}>
                <span className="ws-sk-name">{si + 1}. {shapeName(shp)}: {what}</span>
                <label>{d.kind === "diameter" ? "Ø" : d.kind === "radius" ? "R" : ""}<input key={`${d.id}:${g.value}`} type="number" min={0.01} step={0.1} defaultValue={Math.round(g.value * 100) / 100} disabled={!!shp.comp} title={shp.comp ? "A placed part keeps its real size" : "Type a new value and press Enter: the shape changes to it"}
                  onBlur={(e) => { const v = Number(e.target.value); if (!(Math.abs(v - g.value) > 0.001)) return; const r = driveDim(sk, d, v); if ("error" in r) { setMsg({ kind: "error", text: r.error }); e.target.value = String(Math.round(g.value * 100) / 100); return; } commit(r.sketch); setMsg({ kind: "info", text: `${shapeName(shp)}: ${what} now ${dimGeom(r.sketch, d)!.text} mm.` }); }}
                  aria-label={`Dimension ${i + 1} value`} data-testid={`sk-dim-${i}`} /> mm</label>
                <button type="button" className="kit-clear" onClick={(e) => { e.stopPropagation(); commit({ ...sk, dims: (sk.dims ?? []).filter((x) => x.id !== d.id) }); }} aria-label={`Remove dimension ${i + 1}`}>✕</button>
              </li>;
            })}
          </ul> : null}
          <p className="pcb-muted ws-sk-note">Shapes are built in list order: a <i>hole</i> takes away from the shapes above it. An <i>auto</i> shape inside another is a hole right through it; one inside a hole is solid again. Holes, fillets and other features added in the part editor stay after you change the sketch.</p>
        </div>
      </div>
      {dxfFile ? <DxfOpen name={dxfFile.name} doc={dxfFile.doc} has={sk.shapes.length} height={next.h} onAdd={addFile} onClose={() => setDxfFile(null)} /> : null}
    </div>
  </div>, document.body);
}
