// Silkscreen artwork: component outlines with polarity / pin-1 marks, reference designators and
// user text. Ink that would land on a solder-mask opening is clipped off, as fabs do, so the result
// is what will really be printed.

import { textStrokes, strokeWidthFor } from "./font";
import { LIB_BY_ID, type LibPart } from "./library";
import { allPads, rotPt, type PcbDoc, type Part, type Pt, type Side } from "./model";
import { padShape, gap } from "./copper";

type Line = Pt[];
const rect = (w: number, h: number): Line => [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }, { x: -w / 2, y: -h / 2 }];
const circle = (r: number, cx = 0, cy = 0, from = 0, to = 2 * Math.PI, n = 40): Line => Array.from({ length: n + 1 }, (_, i) => { const t = from + ((to - from) * i) / n; return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) }; });

/** Outline strokes in footprint coordinates (mm, centred). */
export function footprintSilk(lib: LibPart): Line[] {
  const { w, h } = lib.footprint.body;
  const p1 = lib.footprint.pads.find((p) => p.num === "1");
  switch (lib.model) {
    case "led5": { const r = w / 2, a = 0.45, fx = -r * Math.cos(a); return [circle(r, 0, 0, -Math.PI + a, Math.PI - a, 40), [{ x: fx, y: -r * Math.sin(a) }, { x: fx, y: r * Math.sin(a) }]]; } // flat = cathode (pad 1)
    case "radial-cap": return [circle(w / 2 + 0.1, 1.0, 0), [{ x: -0.6, y: -2.2 }, { x: -0.6, y: -1.4 }], [{ x: -1.0, y: -1.8 }, { x: -0.2, y: -1.8 }]];
    case "do35": case "do41": case "axial": {
      const lines: Line[] = [rect(w, h), [{ x: -lib.footprint.pads[1].x + 0.9, y: 0 }, { x: -w / 2, y: 0 }], [{ x: w / 2, y: 0 }, { x: lib.footprint.pads[1].x - 0.9, y: 0 }]];
      if (lib.model !== "axial") { const bx = (p1?.x ?? -1) < 0 ? -w / 2 + 0.8 : w / 2 - 0.8; lines.push([{ x: bx, y: -h / 2 }, { x: bx, y: h / 2 }], [{ x: bx + 0.2 * Math.sign(-bx), y: -h / 2 }, { x: bx + 0.2 * Math.sign(-bx), y: h / 2 }]); }
      return lines;
    }
    case "dip": {
      const inner = Math.abs(lib.footprint.pads[0].x) - lib.footprint.pads[0].w / 2 - 0.25;
      const top = -h / 2;
      return [[{ x: -1, y: top }, { x: -inner, y: top }, { x: -inner, y: -top }, { x: inner, y: -top }, { x: inner, y: top }, { x: 1, y: top }], circle(1, 0, top, 0, Math.PI, 16)];
    }
    case "to92": return [[{ x: -2.2, y: 1.6 }, { x: 2.2, y: 1.6 }], circle(2.4, 0, 0, Math.PI + 0.75, 2 * Math.PI - 0.75, 24)];
    case "to220": return [rect(w, h).map((p) => ({ x: p.x, y: p.y - 0.3 })), [{ x: -w / 2, y: -h / 2 + 1.0 }, { x: w / 2, y: -h / 2 + 1.0 }]];
    case "chip0805": case "led0805": return lib.model === "led0805" ? [[{ x: -1.9, y: -0.9 }, { x: -1.9, y: 0.9 }], [{ x: -1.9, y: -0.9 }, { x: 1.0, y: -0.9 }], [{ x: -1.9, y: 0.9 }, { x: 1.0, y: 0.9 }]] : [[{ x: -0.2, y: -0.9 }, { x: 0.2, y: -0.9 }], [{ x: -0.2, y: 0.9 }, { x: 0.2, y: 0.9 }]];
    case "hc49": return [[{ x: -w / 2 + h / 2, y: -h / 2 }, { x: w / 2 - h / 2, y: -h / 2 }], circle(h / 2, w / 2 - h / 2, 0, -Math.PI / 2, Math.PI / 2, 16), [{ x: w / 2 - h / 2, y: h / 2 }, { x: -w / 2 + h / 2, y: h / 2 }], circle(h / 2, -w / 2 + h / 2, 0, Math.PI / 2, 3 * Math.PI / 2, 16)];
    case "header": case "terminal": {
      const lines = [rect(w, h)];
      if (p1) lines.push([{ x: p1.x - 1.27, y: -h / 2 - 0.5 }, { x: p1.x + 1.27, y: -h / 2 - 0.5 }]);
      return lines;
    }
    default: return [rect(w, h)];
  }
}

function toBoard(line: Line, part: Part): Line {
  const at = part.pcb!;
  const bottom = at.side === "bottom";
  return line.map((p) => { const r = rotPt(bottom ? -p.x : p.x, p.y, bottom ? -at.rot : at.rot); return { x: at.x + r.x, y: at.y + r.y }; });
}

/** Cut strokes where they come within `keep` mm of an exposed pad, sampling every 0.05 mm. */
function clip(lines: Line[], pads: { x: number; y: number; w: number; h: number; shape: string }[], keep: number): Line[] {
  if (!pads.length) return lines;
  const shapes = pads.map((p) => padShape(p, keep));
  const hit = (q: Pt) => shapes.some((s) => gap(s, { kind: "cap", a: q, b: q, r: 0 }) <= 0);
  const out: Line[] = [];
  for (const line of lines) {
    let cur: Line = [];
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(len / 0.05));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const q = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
        if (hit(q)) { if (cur.length > 1) out.push(simplify(cur)); cur = []; } else cur.push(q);
      }
    }
    if (cur.length > 1) out.push(simplify(cur));
  }
  return out;
}
/** Drop collinear sample points so the Gerber stays small. */
function simplify(line: Line): Line {
  if (line.length < 3) return line;
  const out = [line[0]];
  for (let i = 1; i < line.length - 1; i++) {
    const a = out[out.length - 1], b = line[i], c = line[i + 1];
    if (Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) > 1e-4) out.push(b);
  }
  out.push(line[line.length - 1]);
  return out;
}

export type SilkArt = { lines: Line[]; width: number }[];

/** Everything printed on one side, as stroke groups of a given pen width. */
export function silkArt(doc: PcbDoc, side: Side): SilkArt {
  const pads = allPads(doc).filter((p) => p.drill || p.side === side);
  const keep = doc.rules.maskExpansion + 0.1;
  const outlines: Line[] = [];
  const groups: SilkArt = [];
  for (const part of doc.parts) {
    if (!part.pcb || part.pcb.side !== side) continue;
    const lib = LIB_BY_ID[part.libId];
    if (!lib) continue;
    outlines.push(...footprintSilk(lib).map((l) => toBoard(l, part)));
    const size = lib.footprint.smd ? 0.8 : 1.0;
    const local = { x: 0, y: -lib.footprint.courtyard.h / 2 - size * 0.8 };
    const p = toBoard([local], part)[0];
    const rot = (part.pcb.rot % 180 === 90) ? 90 : 0;
    groups.push({ lines: clip(textStrokes(part.ref, p.x, p.y, size, rot, side === "bottom"), pads, keep), width: strokeWidthFor(size, doc.rules.silkWidth) });
  }
  groups.unshift({ lines: clip(outlines, pads, keep), width: Math.max(0.15, doc.rules.silkWidth) });
  for (const t of doc.texts) if (t.side === side) groups.push({ lines: clip(textStrokes(t.text, t.x, t.y, t.size, t.rot, side === "bottom"), pads, keep), width: strokeWidthFor(t.size, doc.rules.silkWidth) });
  return groups.filter((g) => g.lines.length);
}
