"use client";

// Turning files and text into printable features, in the browser:
// - 3D files (STL, 3MF, OBJ, GLB/glTF) become mesh features (see mesh-import.ts);
// - STEP files are read by Open CASCADE in a worker, one mesh feature per body (see step-import.ts);
// - text is drawn with the computer's own fonts and its outline traced (no font files needed);
// - SVG drawings are read path by path (three.js SVGLoader);
// - pictures are traced as a logo (dark = solid) or made into a lithophane (thickness = darkness).

import { meshHash, type Feature } from "@/lib/workshop/cad";
import { importMesh, IMPORT_LIMITS } from "@/lib/workshop/mesh-import";
import { fitOutline, lithophane, outlineSize, traceBitmap, type Poly } from "@/lib/workshop/outline";
import { MESH_LIMIT_TRIANGLES, wid } from "@/lib/workshop/project";
import { stepFeatures, type StepDetail, type StepResult } from "@/lib/workshop/step-import";

export const MESH_TYPES = /\.(stl|3mf|obj|glb|gltf)$/i;
export const IMAGE_TYPES = /\.(png|jpe?g|webp|gif|bmp)$/i;
export const ACCEPT = ".step,.stp,.stl,.3mf,.obj,.glb,.gltf,.svg,.png,.jpg,.jpeg,.webp,.gif,.bmp";
/** Fonts every computer has; the browser falls back sensibly if one is missing. */
export const FONTS = ["Arial", "Verdana", "Georgia", "Times New Roman", "Courier New", "Trebuchet MS", "Impact", "Comic Sans MS"];

const round = (polys: Poly[]) => polys.map((p) => p.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000] as [number, number]));

/** 3D text: each line drawn with the chosen font, outlines traced, `size` mm tall capitals. */
export function textPolys(text: string, font: string, bold: boolean, size: number): Poly[] {
  const lines = text.split("\n").map((l) => l.trimEnd()).filter((l, i, a) => l || i < a.length - 1);
  if (!lines.some((l) => l.trim())) return [];
  const pxPerMm = Math.max(4, Math.min(24, 240 / size));           // ~240 px per line: smooth curves
  const fontPx = size * pxPerMm * 1.4;                              // cap height is about 0.7 of the font size
  const css = `${bold ? "bold " : ""}${Math.round(fontPx)}px "${font.replace(/"/g, "")}", Arial, sans-serif`;
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = css;
  const width = Math.ceil(Math.max(...lines.map((l) => probe.measureText(l).width)) + fontPx * 0.4);
  const lineH = Math.ceil(fontPx * 1.2), height = lineH * lines.length + Math.ceil(fontPx * 0.3);
  if (width * height > 16_000_000) throw new Error("That text is too long to make in one piece: split it into several lines or parts.");
  const c = document.createElement("canvas"); c.width = width; c.height = height;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, width, height);
  g.fillStyle = "#000"; g.font = css; g.textBaseline = "alphabetic";
  lines.forEach((l, i) => g.fillText(l, fontPx * 0.2, lineH * (i + 1) - fontPx * 0.15));
  const px = g.getImageData(0, 0, width, height).data;
  const polys = traceBitmap(width, height, (x, y) => px[(y * width + x) * 4] < 128, 0.6);
  const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  return round(polys.map((p) => p.map(([x, y]) => [(x - minX) / pxPerMm, (y - minY) / pxPerMm] as [number, number])));
}

export function textFeature(text: string, font: string, bold: boolean, size: number, h = 3, at: [number, number, number] = [0, 0, 0]): Feature {
  const polys = textPolys(text, font, bold, size);
  if (!polys.length) throw new Error("Type some text first.");
  return { id: wid("f"), type: "outline", name: `Text “${text.slice(0, 30)}”`, polys, h, at, op: "add", text: { value: text, font, bold, size } };
}

/** An SVG drawing: every filled shape, holes included, scaled to `widthMm` across. */
export async function svgPolys(svg: string, widthMm: number): Promise<Poly[]> {
  const { SVGLoader } = await import("three/examples/jsm/loaders/SVGLoader.js");
  const data = new SVGLoader().parse(svg);
  const polys: Poly[] = [];
  for (const path of data.paths) {
    const fill = (path.userData as { style?: { fill?: string } } | undefined)?.style?.fill;
    if (fill === "none") continue;
    for (const shape of SVGLoader.createShapes(path)) {
      const { shape: outer, holes } = shape.extractPoints(16);
      for (const loop of [outer, ...holes]) if (loop.length >= 3) polys.push(loop.map((v) => [v.x, -v.y] as [number, number]));   // SVG y points down
    }
  }
  if (!polys.length) throw new Error("No filled shapes found in this SVG. Lines and strokes cannot be printed: convert strokes to paths (\"Stroke to path\" in Inkscape) first.");
  return round(fitOutline(polys, widthMm));
}

async function loadImage(file: File, maxSide: number): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(2, Math.round(bmp.width * k)), h = Math.max(2, Math.round(bmp.height * k));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);   // transparent areas count as white (empty)
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { data: g.getImageData(0, 0, w, h).data, w, h };
}
const luma = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** A picture traced as a logo or stencil: pixels darker than `threshold` (0–255) become solid. */
export async function imagePolys(file: File, widthMm: number, threshold = 128, invert = false): Promise<Poly[]> {
  const { data, w, h } = await loadImage(file, 600);
  const polys = traceBitmap(w, h, (x, y) => (luma(data, (y * w + x) * 4) < threshold) !== invert, 0.7);
  if (!polys.length) throw new Error("Nothing dark enough to trace. Try a higher threshold, or Invert for a light logo on a dark background.");
  return round(fitOutline(polys, widthMm));
}

/** A lithophane plate from a photo: thick where the picture is dark, thin where it is light. */
export async function lithophaneFeature(file: File, o: { widthMm: number; minMm: number; maxMm: number; invert?: boolean }): Promise<Feature> {
  // Stay under the mesh limit: about 4 triangles per pixel.
  const { data, w: iw, h: ih } = await loadImage(file, 400);
  const k = Math.sqrt(MESH_LIMIT_TRIANGLES * 0.9 / 4 / (iw * ih));
  const w = Math.max(2, Math.floor(iw * Math.min(1, k))), h = Math.max(2, Math.floor(ih * Math.min(1, k)));
  const grey = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) grey[y * w + x] = luma(data, (Math.floor((y * ih) / h) * iw + Math.floor((x * iw) / w)) * 4);
  const m = lithophane(grey, w, h, o);
  const positions = m.positions.map((v) => Math.round(v * 1e4) / 1e4);
  return { id: wid("f"), type: "mesh", name: `Lithophane ${file.name}`.slice(0, 80), hash: meshHash(positions, m.indices), positions, indices: m.indices, at: [0, 0, 0], rot: [0, 0, 0], op: "add" };
}

export async function outlineFeature(name: string, polys: Poly[], h: number): Promise<Feature> {
  return { id: wid("f"), type: "outline", name: name.slice(0, 80), polys, h, at: [0, 0, 0], op: "add" };
}

/** STL, 3MF, OBJ, GLB or glTF → a mesh feature. */
export async function meshFeature(file: File): Promise<{ feature: Feature; notes: string[] }> {
  const m = await importMesh(file.name, new Uint8Array(await file.arrayBuffer()));
  if (m.triangles > MESH_LIMIT_TRIANGLES) throw new Error(`${file.name} has ${m.triangles.toLocaleString()} triangles. Parts are stored in this browser, which holds meshes up to ${MESH_LIMIT_TRIANGLES.toLocaleString()} triangles: simplify (decimate) the mesh in your CAD or mesh program and import it again.`);
  const positions = Array.from(m.positions, (v) => Math.round(v * 1e4) / 1e4), indices = Array.from(m.indices);
  return { feature: { id: wid("f"), type: "mesh", name: file.name.slice(0, 80), hash: meshHash(positions, indices), positions, indices, at: [0, 0, 0], rot: [0, 0, 0], op: "add" }, notes: [`${m.triangles.toLocaleString()} triangles, units: ${m.units}.`, ...m.warnings] };
}
/** STEP → one mesh feature per body. The reader (8 MB) is loaded for this import and closed after it. */
export async function stepFileFeatures(file: File): Promise<{ features: Feature[]; notes: string[] }> {
  if (file.size > IMPORT_LIMITS.bytes) throw new Error(`${file.name} is ${(file.size / 2 ** 20).toFixed(0)} MB; the importer accepts up to ${IMPORT_LIMITS.bytes / 2 ** 20} MB.`);
  let worker: Worker | null = null, id = 0;
  const read = (bytes: Uint8Array, d: StepDetail) => new Promise<StepResult>((resolve, reject) => {
    const w = worker ??= new Worker("/workshop/step-worker.js"), mine = ++id;
    w.onmessage = (e: MessageEvent<{ id: number; result?: StepResult; error?: string }>) => {
      if (e.data.id !== mine) return;
      if (e.data.result) resolve(e.data.result); else reject(new Error(`The STEP reader stopped on ${file.name}: ${e.data.error}. Export the file again, or as STL.`));
    };
    w.onerror = (e) => { e.preventDefault(); reject(new Error("The STEP reader could not be loaded. Check your internet connection and try again.")); };
    w.postMessage({ id: mine, bytes, ...d });
  });
  try { return await stepFeatures(file.name, new Uint8Array(await file.arrayBuffer()), read); }
  finally { (worker as Worker | null)?.terminate(); }
}
export { outlineSize };
