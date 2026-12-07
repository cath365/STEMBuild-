import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { featureEdges, partDrawing } from "../../src/lib/workshop/drawing";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";

let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });
const part = (id: string) => ({ ...PART_TEMPLATES.find((t) => t.id === id)!.make(), id: "p" });

test("a box has exactly its 12 edges, and its views are three rectangles", () => {
  const r = evaluatePart(k, part("bld-floor"));
  assert.equal(featureEdges(r.mesh).length, 12);
  const d = partDrawing(r.mesh, { name: "Floor slab", material: "PLA", revision: 1, project: "House" });
  assert.equal(d.edges, 12, "4 lines in each of the 3 views");
  assert.deepEqual(d.size, [200, 150, 3]);
});

test("overall sizes, a standard scale that fits A4, and a title block", () => {
  const r = evaluatePart(k, part("bld-wall-openings"));
  const d = partDrawing(r.mesh, { name: "Front wall", material: "PLA", revision: 2, project: "House", date: "2026-11-29" });
  assert.deepEqual(d.size, [200, 4, 60]);
  assert.equal(d.scale, "1:2", "200 mm plus the side view does not fit across A4 at 1:1");
  for (const s of [">200<", ">60<", ">4<", "Front wall", "Scale: 1:2", "rev 2", "Third-angle projection"]) assert.ok(d.svg.includes(s), s);
  assert.ok(d.edges > 12, "the door and window openings add edges");
});

test("a large part gets a reducing scale; names are escaped", () => {
  const r = evaluatePart(k, { ...part("bld-floor"), params: [{ name: "L", value: 900 }, { name: "W", value: 600 }, { name: "T", value: 3 }] });
  const d = partDrawing(r.mesh, { name: "<Big> & slab", material: "PLA", revision: 1, project: "P" });
  assert.equal(d.scale, "1:10");
  assert.ok(d.svg.includes("&lt;Big&gt; &amp; slab"));
});
