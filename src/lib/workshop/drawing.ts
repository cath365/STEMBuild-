// 2D engineering drawings of a part: front, top and right-side views (third-angle projection) on an A4
// landscape sheet, with overall dimensions, a standard scale and a title block, as an SVG document.
// The edges drawn are the part's real outline and feature edges (where faces meet at an angle), taken
// from its solid mesh. Hidden edges are not removed: every edge is drawn, as on a wireframe drawing.

import type { MeshData } from "./cad";

type P2 = [number, number];
export type DrawingInfo = { name: string; material: string; revision: number; project: string; date?: string };
export type Drawing = { svg: string; scale: string; size: [number, number, number]; edges: number };

const SCALES: [number, string][] = [[5, "5:1"], [2, "2:1"], [1, "1:1"], [0.5, "1:2"], [0.2, "1:5"], [0.1, "1:10"], [0.05, "1:20"], [0.02, "1:50"], [0.01, "1:100"]];
const r2 = (n: number) => Math.round(n * 100) / 100;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

/** Feature edges: mesh edges on the boundary, or where the two faces meet at more than `angle` degrees. */
export function featureEdges(mesh: MeshData, angle = 20): [number, number, number, number, number, number][] {
  const { positions: p, indices: ix } = mesh;
  // Weld vertices that share a position (the kernel may duplicate them along seams).
  const key = (i: number) => `${r2(p[3 * i])},${r2(p[3 * i + 1])},${r2(p[3 * i + 2])}`;
  const weld = new Map<string, number>(), id: number[] = [];
  for (let i = 0; i < p.length / 3; i++) { const k = key(i); if (!weld.has(k)) weld.set(k, i); id[i] = weld.get(k)!; }
  const normals: [number, number, number][] = [];
  const edges = new Map<string, { a: number; b: number; faces: number[] }>();
  for (let t = 0; t < ix.length / 3; t++) {
    const [a, b, c] = [id[ix[3 * t]], id[ix[3 * t + 1]], id[ix[3 * t + 2]]];
    const u = [p[3 * b] - p[3 * a], p[3 * b + 1] - p[3 * a + 1], p[3 * b + 2] - p[3 * a + 2]];
    const v = [p[3 * c] - p[3 * a], p[3 * c + 1] - p[3 * a + 1], p[3 * c + 2] - p[3 * a + 2]];
    const n: [number, number, number] = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    normals.push([n[0] / len, n[1] / len, n[2] / len]);
    for (const [x, y] of [[a, b], [b, c], [c, a]]) {
      if (x === y) continue;
      const k = x < y ? `${x}|${y}` : `${y}|${x}`;
      const e = edges.get(k) ?? { a: Math.min(x, y), b: Math.max(x, y), faces: [] };
      e.faces.push(t); edges.set(k, e);
    }
  }
  const cos = Math.cos((angle * Math.PI) / 180), out: [number, number, number, number, number, number][] = [];
  for (const e of edges.values()) {
    const sharp = e.faces.length !== 2 || (() => { const [m, n] = [normals[e.faces[0]], normals[e.faces[1]]]; return m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < cos; })();
    if (sharp) out.push([p[3 * e.a], p[3 * e.a + 1], p[3 * e.a + 2], p[3 * e.b], p[3 * e.b + 1], p[3 * e.b + 2]]);
  }
  return out;
}

/** The drawing sheet for one part. Units are millimetres throughout (the SVG is A4: 297 × 210 mm). */
export function partDrawing(mesh: MeshData, info: DrawingInfo): Drawing {
  const edges = featureEdges(mesh);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], mesh.positions[i + k]); max[k] = Math.max(max[k], mesh.positions[i + k]); }
  const size: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const [W, D, H] = size;
  // Layout (third angle): top view above the front view, right-side view to the right of the front view.
  const areaW = 297 - 20 - 40, areaH = 210 - 20 - 45, gap = 22;
  const fit = Math.min(areaW / (W + D + gap * 2 + 1e-9), areaH / (D + H + gap * 2 + 1e-9));
  const [s, scale] = SCALES.find(([v]) => v <= fit) ?? SCALES[SCALES.length - 1];
  const ox = 20 + (areaW - (W + D) * s - gap) / 2, frontTop = 15 + D * s + gap + (areaH - (D + H) * s - gap) / 2;
  const front = (x: number, _y: number, z: number): P2 => [ox + (x - min[0]) * s, frontTop + (max[2] - z) * s];
  const top = (x: number, y: number): P2 => [ox + (x - min[0]) * s, frontTop - gap - (y - min[1]) * s];
  const side = (_x: number, y: number, z: number): P2 => [ox + W * s + gap + (max[1] - y) * s, frontTop + (max[2] - z) * s];
  const seg = new Set<string>(), lines: string[] = [];
  const line = (a: P2, b: P2) => {
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05) return;        // an edge seen end-on is a point
    const k = [a, b].map((q) => `${r2(q[0])},${r2(q[1])}`).sort().join(" ");
    if (seg.has(k)) return; seg.add(k);
    lines.push(`<line x1="${r2(a[0])}" y1="${r2(a[1])}" x2="${r2(b[0])}" y2="${r2(b[1])}"/>`);
  };
  for (const [x1, y1, z1, x2, y2, z2] of edges) {
    line(front(x1, y1, z1), front(x2, y2, z2));
    line(top(x1, y1), top(x2, y2));
    line(side(x1, y1, z1), side(x2, y2, z2));
  }
  // Overall dimensions: width under the front view, height left of it, depth right of the top view.
  const dims: string[] = [];
  const dimH = (x1: number, x2: number, y: number, label: string) => dims.push(`<line x1="${r2(x1)}" y1="${r2(y)}" x2="${r2(x2)}" y2="${r2(y)}" marker-start="url(#arr)" marker-end="url(#arr)"/><text x="${r2((x1 + x2) / 2)}" y="${r2(y - 1.2)}" text-anchor="middle">${label}</text>`);
  const dimV = (x: number, y1: number, y2: number, label: string) => dims.push(`<line x1="${r2(x)}" y1="${r2(y1)}" x2="${r2(x)}" y2="${r2(y2)}" marker-start="url(#arr)" marker-end="url(#arr)"/><text x="${r2(x - 1.5)}" y="${r2((y1 + y2) / 2)}" text-anchor="middle" transform="rotate(-90 ${r2(x - 1.5)} ${r2((y1 + y2) / 2)})">${label}</text>`);
  const fl = front(min[0], 0, min[2]), fr = front(max[0], 0, max[2]);
  dimH(fl[0], fr[0], fl[1] + 9, fmt(W));
  dimV(fl[0] - 9, fr[1], fl[1], fmt(H));
  const tb = top(max[0], min[1]), tt = top(max[0], max[1]);
  dimV(tb[0] + 9 + 3, tt[1], tb[1], fmt(D));
  const title = `<g class="tb"><rect x="187" y="170" width="100" height="30"/><line x1="187" y1="180" x2="287" y2="180"/><line x1="187" y1="190" x2="287" y2="190"/><line x1="237" y1="180" x2="237" y2="200"/>
<text x="189" y="177" class="big">${esc(info.name.slice(0, 40))}</text>
<text x="189" y="186">Material: ${esc(info.material)}</text><text x="239" y="186">Scale: ${scale}</text>
<text x="189" y="196">Units: mm · rev ${info.revision}</text><text x="239" y="196">${esc((info.date ?? new Date().toISOString().slice(0, 10)))}</text></g>
<text x="20" y="191" class="note">${esc(info.project.slice(0, 60))} · STEMBuild 3D Workshop</text>
<text x="20" y="196" class="note">Third-angle projection · all edges shown (hidden edges are not removed) · overall sizes in mm</text>`;
  const labels = `<text x="${r2(fl[0])}" y="${r2(fl[1] + 16)}" class="v">FRONT</text><text x="${r2(top(min[0], max[1])[0])}" y="${r2(top(min[0], max[1])[1] - 3)}" class="v">TOP</text><text x="${r2(side(0, max[1], min[2])[0])}" y="${r2(fl[1] + 16)}" class="v">RIGHT SIDE</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="297mm" height="210mm" viewBox="0 0 297 210" font-family="Arial, sans-serif">
<defs><marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#000"/></marker></defs>
<style>.e line{stroke:#000;stroke-width:0.3;stroke-linecap:round}.d line{stroke:#0a4a9e;stroke-width:0.2}.d text{font-size:3px;fill:#0a4a9e}.tb rect,.tb line{fill:none;stroke:#000;stroke-width:0.4}.tb text{font-size:3px}.tb .big{font-size:4.2px;font-weight:bold}.note{font-size:2.6px;fill:#444}.v{font-size:2.8px;fill:#444;letter-spacing:.3px}</style>
<rect x="10" y="10" width="277" height="190" fill="#fff" stroke="#000" stroke-width="0.5"/>
<g class="e">${lines.join("")}</g><g class="d">${dims.join("")}</g>${labels}${title}
</svg>`;
  return { svg, scale, size: [r2(W), r2(D), r2(H)], edges: lines.length };
}
