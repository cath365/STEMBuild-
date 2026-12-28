// The drawing board's lettering: a single-line engineering font (capitals, as on technical drawings), so
// text is made of plain strokes. It draws the same on the plan, in the SVG and in the DXF (as lines a laser
// or CNC can engrave in one pass), and moves, turns, scales and copies like any other shape.
//
// A text shape stores two points: the start of the baseline (lower-left of the first letter) and the top
// of the letters above it. Their distance is the letter height, their direction sets the angle.

import type { SkPt, SkShape } from "./sketch";

/** Letter cell: 4 wide, 6 tall (the capital height), 5 between starts. */
const CAP = 6, ADVANCE = 5;
const dot = (x: number, y: number) => `${x - 0.25},${y} ${x + 0.25},${y} ${x + 0.25},${y + 0.5} ${x - 0.25},${y + 0.5} ${x - 0.25},${y}`;
/** Each glyph: strokes separated by ";", each stroke "x,y x,y …" in the letter cell. */
const GLYPHS: Record<string, string> = {
  A: "0,0 0,4 2,6 4,4 4,0;0,3 4,3",
  B: "0,0 0,6 3,6 4,5 4,4 3,3 0,3;3,3 4,2 4,1 3,0 0,0",
  C: "4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1",
  D: "0,0 0,6 3,6 4,5 4,1 3,0 0,0",
  E: "4,6 0,6 0,0 4,0;0,3 3,3",
  F: "4,6 0,6 0,0;0,3 3,3",
  G: "4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,3 2,3",
  H: "0,0 0,6;4,0 4,6;0,3 4,3",
  I: "1,6 3,6;2,6 2,0;1,0 3,0",
  J: "4,6 4,1 3,0 1,0 0,1",
  K: "0,0 0,6;4,6 0,2;1.5,3.5 4,0",
  L: "0,6 0,0 4,0",
  M: "0,0 0,6 2,3 4,6 4,0",
  N: "0,0 0,6 4,0 4,6",
  O: "1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0",
  P: "0,0 0,6 3,6 4,5 4,4 3,3 0,3",
  Q: "1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0;2.5,1.5 4,0",
  R: "0,0 0,6 3,6 4,5 4,4 3,3 0,3;2,3 4,0",
  S: "4,5 3,6 1,6 0,5 0,4 1,3 3,3 4,2 4,1 3,0 1,0 0,1",
  T: "0,6 4,6;2,6 2,0",
  U: "0,6 0,1 1,0 3,0 4,1 4,6",
  V: "0,6 2,0 4,6",
  W: "0,6 1,0 2,4 3,0 4,6",
  X: "0,0 4,6;0,6 4,0",
  Y: "0,6 2,3 4,6;2,3 2,0",
  Z: "0,6 4,6 0,0 4,0",
  // A zero with a slash, so it is never read as the letter O.
  "0": "1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0;0.5,1 3.5,5",
  "1": "1,5 2,6 2,0;1,0 3,0",
  "2": "0,5 1,6 3,6 4,5 4,4 0,0 4,0",
  "3": "0,5 1,6 3,6 4,5 4,4 3,3 4,2 4,1 3,0 1,0 0,1;1,3 3,3",
  "4": "3,0 3,6 0,2 4,2",
  "5": "4,6 0,6 0,3 3,3 4,2 4,1 3,0 1,0 0,1",
  "6": "4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,2 3,3 0,3",
  "7": "0,6 4,6 1,0",
  "8": "1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3 1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3",
  "9": "0,1 1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,4 1,3 4,3",
  "-": "1,3 3,3",
  "+": "0,3 4,3;2,1 2,5",
  "=": "0,2 4,2;0,4 4,4",
  "/": "0,0 4,6",
  "\\": "0,6 4,0",
  "(": "3,6 1.5,4.5 1.5,1.5 3,0",
  ")": "1,6 2.5,4.5 2.5,1.5 1,0",
  "[": "3,6 1.5,6 1.5,0 3,0",
  "]": "1,6 2.5,6 2.5,0 1,0",
  "<": "4,5 0,3 4,1",
  ">": "0,5 4,3 0,1",
  "_": "0,-0.5 4,-0.5",
  ".": dot(2, 0),
  ",": "2.2,0.5 2.2,0 1.6,-1",
  ":": `${dot(2, 0)};${dot(2, 3)}`,
  ";": `${dot(2, 3)};2.2,0.5 2.2,0 1.6,-1`,
  "!": `2,6 2,2;${dot(2, 0)}`,
  "?": `0,5 1,6 3,6 4,5 4,4 2,3 2,2;${dot(2, 0)}`,
  "'": "2,6 2,4.5",
  "\"": "1.3,6 1.3,4.5;2.7,6 2.7,4.5",
  "#": "1,0 1.5,6;2.5,0 3,6;0,2 4,2;0,4 4,4",
  "%": "0,0 4,6;0,6 1,6 1,5 0,5 0,6;3,1 4,1 4,0 3,0 3,1",
  "°": "1.5,6 2.5,6 2.5,5 1.5,5 1.5,6",
  "Ø": "1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0;0,-0.5 4,6.5",
  "*": "2,1.5 2,4.5;0.7,2.2 3.3,3.8;0.7,3.8 3.3,2.2",
  "&": "4,0 0,4 0,5 1,6 2,6 3,5 0,1 1,0 2,0 4,2",
  "@": "3,2 3,4 1.5,4 1.5,2 4,2 4,5 3,6 1,6 0,5 0,1 1,0 4,0",
  "$": "4,5 3,5.5 1,5.5 0,4.5 1,3 3,3 4,1.5 3,0.5 1,0.5 0,1.5;2,6.5 2,-0.5",
  "~": "0,3 1,4 3,2 4,3",
};
const PARSED = new Map(Object.entries(GLYPHS).map(([c, g]) => [c, g.split(";").map((st) => st.trim().split(/\s+/).map((p) => p.split(",").map(Number) as SkPt))]));

/** The letters as they are drawn: capitals; a character the font has not got is drawn as "?". */
export const shownText = (t: string) => [...t.toUpperCase()].map((c) => (c === " " || PARSED.has(c) ? c : "?")).join("");
/** Characters the font cannot draw (each is drawn as "?"). */
export const missingChars = (t: string) => [...new Set([...t.toUpperCase()].filter((c) => c !== " " && !PARSED.has(c)))];

/** Letter height, and the direction of the baseline (unit vector), of a text shape. */
export function textFrame(s: Pick<SkShape, "pts">): { h: number; dir: SkPt; up: SkPt } {
  const [b, t] = s.pts, ux = t[0] - b[0], uy = t[1] - b[1], h = Math.hypot(ux, uy) || 1;
  return { h, up: [ux / h, uy / h], dir: [uy / h, -ux / h] };
}
/** How long the line of text is along its baseline (mm). */
export function textWidth(text: string, h: number): number {
  const n = [...text].length;
  return n ? ((n - 1) * ADVANCE + 4) * (h / CAP) : 0;
}
/** The strokes of a text shape, in plan millimetres. */
export function textStrokes(s: Pick<SkShape, "pts" | "text">): SkPt[][] {
  if (s.pts.length !== 2 || !s.text) return [];
  const { h, dir, up } = textFrame(s), k = h / CAP, b = s.pts[0], out: SkPt[][] = [];
  [...shownText(s.text)].forEach((c, i) => {
    for (const st of PARSED.get(c) ?? []) out.push(st.map(([x, y]) => {
      const u = (x + i * ADVANCE) * k, v = y * k;
      return [b[0] + u * dir[0] + v * up[0], b[1] + u * dir[1] + v * up[1]] as SkPt;
    }));
  });
  return out;
}
/** The two points of a text starting at `base`, `h` high, at `angle` degrees (anticlockwise from +X). */
export function textPoints(base: SkPt, h: number, angle: number): [SkPt, SkPt] {
  const a = ((angle + 90) * Math.PI) / 180, r = (n: number) => Math.round(n * 1000) / 1000;
  return [base, [r(base[0] + h * Math.cos(a)), r(base[1] + h * Math.sin(a))]];
}
/**
 * A text mirrored by the point map `f` that still reads the right way (as AutoCAD with MIRRTEXT off): it
 * lands where the mirror image would be, but its letters are not reversed.
 */
export function mirrorText(s: SkShape, f: (p: SkPt) => SkPt): SkShape {
  const { h, dir, up } = textFrame(s), w = textWidth(s.text ?? "", h), b = s.pts[0];
  const at = (u: number, v: number): SkPt => [b[0] + u * dir[0] + v * up[0], b[1] + u * dir[1] + v * up[1]];
  const m = (p: SkPt) => f(p), sub = (p: SkPt, q: SkPt): SkPt => [p[0] - q[0], p[1] - q[1]];
  const md = sub(m(at(1, 0)), m(at(0, 0)));
  // Two ways to read the mirror image: along the mirrored baseline from the image of the top-left corner,
  // or back along it from the image of the end; keep the one whose baseline turns least from the original.
  const along = md[0] * dir[0] + md[1] * dir[1] >= 0;
  const base = along ? m(at(0, h)) : m(at(w, 0)), d: SkPt = along ? md : [-md[0], -md[1]];
  const upNew: SkPt = [-d[1], d[0]];
  return { ...s, pts: [base, [base[0] + upNew[0] * h, base[1] + upNew[1] * h]].map(([x, y]) => [Math.round(x * 1e9) / 1e9, Math.round(y * 1e9) / 1e9] as SkPt) };
}

/** Raised or engraved letters: how far up or down (mm), and how wide each stroke is (mm; none: from the height). */
export type TextRelief = { mode: "raise" | "engrave"; depth: number; stroke?: number };
/** The stroke width used when none is set: 15% of the letter height, never under 0.6 mm. */
export const autoStroke = (h: number) => Math.max(0.6, Math.round(h * 0.15 * 100) / 100);
/** Under this a 0.4 mm nozzle cannot print a stroke cleanly (two lines wide). */
export const MIN_PRINT_STROKE = 0.8;
const ccw = (p: SkPt[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a < 0 ? p.reverse() : p; };
/**
 * The strokes of a text as solid outlines `w` mm wide, for raising or engraving: a band along each piece of
 * stroke, and a round blob at every point (round ends and joins). All anticlockwise and overlapping: they
 * are joined as a union (the outline feature's `union`), never filled even-odd.
 */
export function textReliefPolys(s: Pick<SkShape, "pts" | "text">, w: number): SkPt[][] {
  const out: SkPt[][] = [], r = w / 2, N = 12, R = r / Math.cos(Math.PI / N);
  const blob = (c: SkPt) => out.push(Array.from({ length: N }, (_, i) => [c[0] + R * Math.cos((2 * Math.PI * i) / N), c[1] + R * Math.sin((2 * Math.PI * i) / N)] as SkPt));
  for (const st of textStrokes(s)) {
    st.forEach(blob);
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1], b = st[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-9) continue;
      const nx = (-(b[1] - a[1]) / l) * r, ny = ((b[0] - a[0]) / l) * r;
      out.push(ccw([[a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny]]));
    }
  }
  return out;
}
