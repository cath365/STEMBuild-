import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { cleanPart } from "../../src/lib/workshop/project";

// The building parts: each builds as one solid, printable piece and survives saving.
let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });

for (const t of PART_TEMPLATES.filter((x) => x.id.startsWith("bld-"))) {
  test(`${t.title} builds as one watertight solid`, () => {
    const def = { ...t.make(), id: "p1" };
    assert.ok(cleanPart(def), "passes the project validator");
    const r = evaluatePart(k, def);
    assert.equal(r.watertight, true);
    assert.ok(r.volume > 0);
  });
}
test("the wall's door and window are real openings (less material than a plain wall)", () => {
  const wall = evaluatePart(k, { ...PART_TEMPLATES.find((x) => x.id === "bld-wall-openings")!.make(), id: "w" });
  assert.ok(wall.volume < 200 * 4 * 60 - 18 * 4 * 42 - 30 * 4 * 18 + 1);
  assert.equal(wall.genus, 1, "the window is a hole through the wall; the door is a notch");
});
