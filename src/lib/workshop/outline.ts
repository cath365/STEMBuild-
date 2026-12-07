// Two-dimensional outlines for 3D printing: traced from a bitmap (text drawn with the computer's own
// fonts, or a logo image), read from an SVG, or turned into a lithophane height map. Outlines are
// lists of closed polygons in millimetres; holes (the inside of an "O") are separate polygons and
// are filled by the even-odd rule, so winding direction does not matter.

export type Poly = [number, number][];

/**
 * Trace the boundary between "inside" and "outside" pixels into closed loops (pixel-edge tracing),
 * then simplify each loop. `inside(x, y)` is true for filled pixels. Coordinates are in pixels, with y
 * pointing up (row 0 is the top of the image, so y = height - row).
 */
export function traceBitmap(width: number, height: number, inside: (x: number, y: number) => boolean, tolerance = 0.6): Poly[] {
  const fill = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && inside(x, y);
  // Directed boundary edges with the filled pixel on their left; vertices are pixel corners.
  const out = new Map<number, number[]>();
  const key = (x: number, y: number) => y * (width + 1) + x;
  const addEdge = (x1: number, y1: number, x2: number, y2: number) => { const k = key(x1, y1); const list = out.get(k); const v = key(x2, y2); if (list) list.push(v); else out.set(k, [v]); };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!fill(x, y)) continue;
    // Corner coordinates in "row" space; converted to y-up when the loops are built.
    if (!fill(x, y - 1)) addEdge(x + 1, y, x, y);        // top edge
    if (!fill(x, y + 1)) addEdge(x, y + 1, x + 1, y + 1); // bottom edge
    if (!fill(x - 1, y)) addEdge(x, y, x, y + 1);        // left edge
    if (!fill(x + 1, y)) addEdge(x + 1, y + 1, x + 1, y); // right edge
  }
  const loops: Poly[] = [];
  for (const [start, list] of out) {
    while (list.length) {
      const loop: number[] = [start];
      let cur = list.pop()!;
      let guard = 0;
      while (cur !== start && guard++ < 4_000_000) {
        loop.push(cur);
        const next = out.get(cur);
        if (!next?.length) break;
        cur = next.pop()!;
      }
      if (loop.length >= 4) loops.push(simplify(loop.map((k) => [k % (width + 1), height - Math.floor(k / (width + 1))] as [number, number]), tolerance));
    }
  }
  return loops.filter((l) => l.length >= 3 && Math.abs(area(l)) > 1);
}

export const area = (p: Poly) => p.reduce((s, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + x * y2 - x2 * y; }, 0) / 2;

/** Douglas–Peucker simplification of a closed loop. */
export function simplify(loop: Poly, tol: number): Poly {
  if (loop.length < 8 || tol <= 0) return loop;
  // Split the loop at its farthest point from the start so both halves are open chains.
  let far = 0, fd = -1;
  for (let i = 1; i < loop.length; i++) { const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]); if (d > fd) { fd = d; far = i; } }
  const closed = [...loop, loop[0]];
  const keepC = new Uint8Array(closed.length); keepC[0] = keepC[far] = keepC[closed.length - 1] = 1;
  const dpc = (a: number, b: number) => {
    const [ax, ay] = closed[a], [bx, by] = closed[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let best = -1, bd = 0;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((closed[i][0] - ax) * dy - (closed[i][1] - ay) * dx) / len; if (d > bd) { bd = d; best = i; } }
    if (best > 0 && bd > tol) { keepC[best] = 1; dpc(a, best); dpc(best, b); }
  };
  dpc(0, far); dpc(far, closed.length - 1);
  return closed.slice(0, -1).filter((_, i) => keepC[i]);
}

/** Scale and move outlines so they span `widthMm` across, with the lower-left corner at (0, 0). */
export function fitOutline(polys: Poly[], widthMm: number): Poly[] {
  const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
  if (!xs.length) return [];
  const minX = Math.min(...xs), minY = Math.min(...ys), w = Math.max(...xs) - minX || 1;
  const k = widthMm / w;
  return polys.map((p) => p.map(([x, y]) => [Math.round((x - minX) * k * 1000) / 1000, Math.round((y - minY) * k * 1000) / 1000] as [number, number]));
}
export function outlineSize(polys: Poly[]): [number, number] {
  const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
  return xs.length ? [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] : [0, 0];
}

/**
 * A lithophane: a thin plate whose thickness follows the picture's darkness, so it shows the photo
 * when held up to light. `grey` holds 0 (black) … 255 (white) per pixel, row 0 at the top.
 * Returns a closed triangle mesh (top surface, flat back, four side walls) in millimetres.
 */
export function lithophane(grey: Uint8Array | number[], w: number, h: number, o: { widthMm: number; minMm: number; maxMm: number; invert?: boolean }) {
  const px = o.widthMm / (w - 1);
  const t = (x: number, y: number) => { const g = grey[(h - 1 - y) * w + x] / 255; const dark = o.invert ? g : 1 - g; return o.minMm + dark * (o.maxMm - o.minMm); };
  const pos: number[] = [], idx: number[] = [];
  const top = (x: number, y: number) => y * w + x;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pos.push(x * px, y * px, t(x, y));
  const base = pos.length / 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pos.push(x * px, y * px, 0);
  const bot = (x: number, y: number) => base + y * w + x;
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    idx.push(top(x, y), top(x + 1, y), top(x + 1, y + 1), top(x, y), top(x + 1, y + 1), top(x, y + 1));
    idx.push(bot(x, y), bot(x + 1, y + 1), bot(x + 1, y), bot(x, y), bot(x, y + 1), bot(x + 1, y + 1));
  }
  // Side walls: walk the rim (counter-clockwise seen from above) and join top to bottom.
  const rim: [number, number][] = [];
  for (let x = 0; x < w - 1; x++) rim.push([x, 0]);
  for (let y = 0; y < h - 1; y++) rim.push([w - 1, y]);
  for (let x = w - 1; x > 0; x--) rim.push([x, h - 1]);
  for (let y = h - 1; y > 0; y--) rim.push([0, y]);
  for (let i = 0; i < rim.length; i++) {
    const [ax, ay] = rim[i], [bx, by] = rim[(i + 1) % rim.length];
    idx.push(bot(ax, ay), bot(bx, by), top(bx, by), bot(ax, ay), top(bx, by), top(ax, ay));
  }
  return { positions: pos, indices: idx };
}
