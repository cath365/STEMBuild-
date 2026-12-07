// Draws a board side onto a 2D canvas from the same artwork the Gerber writer uses (copper with
// zone fills, solder-mask openings, silkscreen). The 3D view uses these canvases as textures, so
// what you see in 3D is generated from the layout data, not painted by hand.

import { connectivity, type Prim } from "@/lib/pcb/copper";
import { allPads, bbox, flatten, MASK_COLOURS, type CuLayer, type PcbDoc, type Pt, type Side } from "@/lib/pcb/model";
import { silkArt } from "@/lib/pcb/silk";

export const COPPER = "#c8753a";
export const FINISH = { HASL: "#d9dcdf", ENIG: "#d8b45a" } as const;
const FR4 = "#c9b87a";

export type ArtKind = "composite" | "copper" | "mask" | "silk";
export type ArtOptions = { copper?: boolean; mask?: boolean; silk?: boolean };

function pathOf(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.closePath();
}
function padPath(ctx: CanvasRenderingContext2D, p: { x: number; y: number; w: number; h: number; shape: string }, grow = 0) {
  const w = p.w + 2 * grow, h = p.h + 2 * grow;
  if (p.shape === "rect") { ctx.rect(p.x - w / 2, p.y - h / 2, w, h); return; }
  const r = p.shape === "roundrect" ? Math.min(w, h) * 0.25 : Math.min(w, h) / 2;
  ctx.roundRect(p.x - w / 2, p.y - h / 2, w, h, r);
}
function prim(ctx: CanvasRenderingContext2D, p: Prim) {
  ctx.beginPath();
  if (p.t === "circle") { ctx.arc(p.c.x, p.c.y, p.d / 2, 0, Math.PI * 2); ctx.fill(); return; }
  if (p.t === "rect" || p.t === "obround") { padPath(ctx, { ...p.c, w: p.w, h: p.h, shape: p.t === "rect" ? "rect" : "oval" }); ctx.fill(); return; }
  if (p.t === "poly") { pathOf(ctx, p.pts); ctx.fill(); return; }
  ctx.lineWidth = p.w; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.moveTo(p.pts[0].x, p.pts[0].y);
  for (const q of p.pts.slice(1)) ctx.lineTo(q.x, q.y);
  if (p.closed) ctx.closePath();
  ctx.stroke();
}

/** All copper on one layer, in `colour`, on a transparent background (board coordinates, mm). */
export function drawCopper(ctx: CanvasRenderingContext2D, doc: PcbDoc, layer: CuLayer, colour: string, conn = connectivity(doc)) {
  for (const zf of conn.zones.filter((z) => z.zone.layer === layer)) {
    const off = document.createElement("canvas"); off.width = ctx.canvas.width; off.height = ctx.canvas.height;
    const z = off.getContext("2d")!;
    z.setTransform(ctx.getTransform());
    z.fillStyle = colour; z.strokeStyle = colour;
    z.beginPath(); pathOf(z, zf.art.region); z.fill();
    z.globalCompositeOperation = "destination-out";
    for (const p of zf.art.clear) prim(z, p);
    if (zf.art.spokes.length) {
      z.globalCompositeOperation = "source-over";
      for (const p of zf.art.spokes) prim(z, p);
      z.globalCompositeOperation = "destination-out";
      for (const p of zf.art.clear) if (p.t === "stroke" || p.t === "poly" || !zf.art.spokes.some((s) => s.t === "stroke" && Math.abs((s.pts[0].x + s.pts[1].x) / 2 - p.c.x) < 1e-6 && Math.abs((s.pts[0].y + s.pts[1].y) / 2 - p.c.y) < 1e-6)) prim(z, p);
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(off, 0, 0); ctx.restore();
  }
  ctx.fillStyle = colour; ctx.strokeStyle = colour; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const t of doc.tracks.filter((t) => t.layer === layer)) {
    ctx.beginPath(); ctx.lineWidth = t.width;
    ctx.moveTo(t.pts[0].x, t.pts[0].y); for (const p of t.pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  for (const p of allPads(doc)) if (p.layers.includes(layer)) { ctx.beginPath(); padPath(ctx, p); ctx.fill(); }
  for (const v of doc.vias) { ctx.beginPath(); ctx.arc(v.x, v.y, v.d / 2, 0, Math.PI * 2); ctx.fill(); }
  for (const h of doc.holes) if (h.plated && h.pad) { ctx.beginPath(); ctx.arc(h.x, h.y, h.pad / 2, 0, Math.PI * 2); ctx.fill(); }
}

function maskOpenings(ctx: CanvasRenderingContext2D, doc: PcbDoc, side: Side) {
  const e = doc.rules.maskExpansion;
  ctx.beginPath();
  for (const p of allPads(doc)) if (p.drill || p.side === side) padPath(ctx, p, e);
  ctx.fill();
  for (const h of doc.holes) { ctx.beginPath(); ctx.arc(h.x, h.y, (h.plated && h.pad ? h.pad : h.drill) / 2 + e, 0, Math.PI * 2); ctx.fill(); }
}

export function drawSilk(ctx: CanvasRenderingContext2D, doc: PcbDoc, side: Side, colour: string) {
  ctx.strokeStyle = colour; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const g of silkArt(doc, side)) {
    ctx.lineWidth = g.width;
    ctx.beginPath();
    for (const l of g.lines) { ctx.moveTo(l[0].x, l[0].y); for (const p of l.slice(1)) ctx.lineTo(p.x, p.y); }
    ctx.stroke();
  }
}

/** A canvas covering the board's bounding box at `pxPerMm`, with the transform set to board mm. */
export function boardCanvas(doc: PcbDoc, pxPerMm: number) {
  const b = bbox(flatten(doc.board.outline));
  const scale = Math.min(pxPerMm, 4096 / Math.max(b.w, b.h));
  const c = document.createElement("canvas");
  c.width = Math.max(2, Math.ceil(b.w * scale)); c.height = Math.max(2, Math.ceil(b.h * scale));
  const ctx = c.getContext("2d")!;
  ctx.setTransform(scale, 0, 0, scale, -b.minX * scale, -b.minY * scale);
  return { canvas: c, ctx, box: b };
}

/**
 * Paint one side of the board.
 * composite: what a finished board looks like (mask over copper, exposed pads plated, silkscreen).
 * copper / mask / silk: one physical layer on a transparent background, for the exploded view.
 */
export function paintSide(doc: PcbDoc, side: Side, kind: ArtKind, opts: ArtOptions = {}, pxPerMm = 24, conn = connectivity(doc)) {
  const { canvas, ctx } = boardCanvas(doc, pxPerMm);
  const layer: CuLayer = side === "top" ? "F.Cu" : "B.Cu";
  const colours = MASK_COLOURS[doc.board.maskColour];
  const finish = FINISH[doc.board.finish];
  const outline = flatten(doc.board.outline);
  ctx.save();
  ctx.beginPath(); pathOf(ctx, outline); ctx.clip();
  const show = { copper: opts.copper !== false, mask: opts.mask !== false, silk: opts.silk !== false };

  if (kind === "copper") drawCopper(ctx, doc, layer, COPPER, conn);
  if (kind === "silk") drawSilk(ctx, doc, side, colours.silk);
  if (kind === "mask") {
    ctx.fillStyle = colours.mask; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
    ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "#000"; maskOpenings(ctx, doc, side);
    ctx.globalCompositeOperation = "source-over";
  }
  if (kind === "composite") {
    ctx.fillStyle = FR4; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
    if (show.copper) drawCopper(ctx, doc, layer, show.mask ? COPPER : "#c98a4e", conn);
    if (show.mask) {
      // Solder mask is translucent: copper under it shows as a lighter tint of the mask colour.
      const m = document.createElement("canvas"); m.width = canvas.width; m.height = canvas.height;
      const mc = m.getContext("2d")!; mc.setTransform(ctx.getTransform());
      mc.fillStyle = colours.mask; mc.globalAlpha = 0.86; mc.fillRect(-1e4, -1e4, 2e4, 2e4);
      mc.globalAlpha = 1; mc.globalCompositeOperation = "destination-out"; mc.fillStyle = "#000"; maskOpenings(mc, doc, side);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(m, 0, 0); ctx.restore();
      // Exposed copper gets the surface finish.
      if (show.copper) {
        const f = document.createElement("canvas"); f.width = canvas.width; f.height = canvas.height;
        const fc = f.getContext("2d")!; fc.setTransform(ctx.getTransform());
        drawCopper(fc, doc, layer, finish, conn);
        fc.globalCompositeOperation = "destination-in"; fc.fillStyle = "#000"; maskOpenings(fc, doc, side);
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(f, 0, 0); ctx.restore();
      }
    }
    if (show.silk) drawSilk(ctx, doc, side, colours.silk);
  }
  ctx.restore();
  return canvas;
}
