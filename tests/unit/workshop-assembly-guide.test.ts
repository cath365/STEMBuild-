import { test } from "node:test";
import assert from "node:assert/strict";
import { assemblySteps, explodeOffsets, layersOf, type GuideItem, type GuideJoint } from "../../src/lib/workshop/assembly-guide";

type V = [number, number, number];
const box = (min: V, max: V) => ({ min, max });
const item = (id: string, name: string, min: V, max: V, key = id, kind: GuideItem["kind"] = "printed"): GuideItem => ({ id, name, box: box(min, max), key, kind });

// A 200 × 120 mm model house: floor 4 mm, walls 4 mm thick and 80 mm high, a roof on top,
// a door and windows set into the walls, listed in a muddled order on purpose.
const house: GuideItem[] = [
  item("roof", "Gable roof", [-4, -4, 84], [204, 124, 124]),
  item("win", "Front window", [120, 1, 30], [150, 3, 50], "window"),
  item("front", "Front wall", [0, 0, 4], [200, 4, 84], "front"),
  item("floor", "Floor slab", [0, 0, 0], [200, 120, 4]),
  item("back", "Back wall", [0, 116, 4], [200, 120, 84], "back"),
  item("left", "Left wall", [0, 4, 4], [4, 116, 84], "side"),
  item("right", "Right wall", [196, 4, 4], [200, 116, 84], "side"),
  item("door", "Front door", [30, 1, 4], [48, 3, 46], "door"),
  item("win2", "Back window", [50, 117, 30], [80, 119, 50], "window"),
];
const joints: GuideJoint[] = house.filter((h) => h.id !== "floor").map((h) => ({ parent: "floor", child: h.id, type: "fixed", name: `${h.name} glued to the floor` }));

test("layers: floor, then walls (doors and windows set into them), then the roof", () => {
  const lay = layersOf(house);
  assert.equal(lay.count, 3);
  assert.equal(lay.layer.get("floor"), 0);
  for (const w of ["front", "back", "left", "right", "door", "win", "win2"]) assert.equal(lay.layer.get(w), 1, w);
  assert.equal(lay.layer.get("roof"), 2);
  assert.equal(lay.host.get("door"), "front");
  assert.equal(lay.host.get("win"), "front");
  assert.equal(lay.host.get("win2"), "back");
  assert.deepEqual(lay.support.get("front"), ["floor"]);
  assert.deepEqual(lay.support.get("roof")?.sort(), ["back", "front", "left", "right"]);
});

test("exploded: each layer lifts off the one below; windows slide out of their wall", () => {
  const lay = layersOf(house);
  const none = explodeOffsets(house, lay, 0);
  assert.ok([...none.values()].every((o) => o.every((v) => v === 0)));
  const o = explodeOffsets(house, lay, 1);
  assert.deepEqual(o.get("floor"), [0, 0, 0]);
  const wallLift = o.get("front")![2], roofLift = o.get("roof")![2];
  assert.ok(wallLift > 0 && roofLift > wallLift * 1.9, `${wallLift} ${roofLift}`);
  assert.equal(o.get("left")![2], wallLift);
  // The front wall is thin in Y and on the -Y side: its window comes out towards -Y; the back one +Y.
  assert.equal(o.get("win")![2], wallLift);
  assert.ok(o.get("win")![1] < -10 && o.get("win")![0] === 0);
  assert.ok(o.get("win2")![1] > 10);
  // Half way is half as far.
  assert.equal(explodeOffsets(house, lay, 0.5).get("roof")![2], roofLift / 2);
  // Apart: away from the middle.
  const apart = explodeOffsets(house, lay, 1, "apart");
  assert.ok(apart.get("left")![0] < 0 && apart.get("right")![0] > 0);
});

test("steps: floor first, walls (same walls together), then what fits into them, roof last", () => {
  const steps = assemblySteps(house, joints);
  const order = steps.map((s) => s.ids.join("+"));
  assert.deepEqual(order, ["floor", "front", "back", "left+right", "door", "win", "win2", "roof"]);
  assert.equal(steps[0].title, "Start with Floor slab");
  assert.match(steps[1].text, /on top of Floor slab/);
  assert.equal(steps[3].title, "Add Left wall and Right wall");
  assert.equal(steps[4].text, "Push Front door into Front wall.");
  assert.match(steps[7].text, /on top of .*Front wall/);
  assert.ok(steps[1].notes.some((n) => n.includes("glued to the floor")));
  assert.deepEqual(steps.map((s) => s.n), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("steps: a part joined to another never comes before it; screws and boards are worded as such", () => {
  const items: GuideItem[] = [
    item("arm", "Arm", [0, 0, 0], [100, 10, 10]),          // on the table, but turns on the base
    item("base", "Base", [200, 0, 0], [260, 60, 20]),
    item("uno", "Arduino Uno", [205, 5, 20], [258, 55, 35], "uno", "electronics"),
    item("s1", "M3 screw", [210, 10, 5], [213, 13, 25], "m3", "fastener"),
    item("s2", "M3 screw", [250, 10, 5], [253, 13, 25], "m3", "fastener"),
  ];
  const steps = assemblySteps(items, [{ parent: "base", child: "arm", type: "revolute", name: "shoulder" }]);
  const order = steps.map((s) => s.ids.join("+"));
  assert.ok(order.indexOf("base") < order.indexOf("arm"), order.join(" "));
  const arm = steps.find((s) => s.ids.includes("arm"))!;
  assert.ok(arm.notes.some((n) => n.includes("must turn on Base (shoulder)")));
  const uno = steps.find((s) => s.ids.includes("uno"))!;
  assert.equal(uno.title, "Mount Arduino Uno");
  const screws = steps.find((s) => s.ids.includes("s1"))!;
  assert.deepEqual(screws.ids, ["s1", "s2"]);
  assert.equal(screws.title, "Screw in 2 × M3 screw");
});

test("empty and unbuilt parts do not break anything", () => {
  assert.deepEqual(assemblySteps([], []), []);
  const items = [item("a", "A", [0, 0, 0], [0, 0, 0]), item("b", "B", [0, 0, 0], [10, 10, 10])];
  const lay = layersOf(items);
  assert.equal(lay.layer.get("a"), 0);
  assert.equal(explodeOffsets(items, lay, 1).size, 2);
  assert.equal(assemblySteps(items, []).length, 2);
});

test("a window frame thicker than its wall still fits into the wall; same-size walls keep their order", () => {
  const items = [
    item("floor", "Floor", [0, 0, 0], [200, 150, 3]),
    item("front", "Front wall", [0, 0, 3], [200, 4, 63], "fw"),
    item("back", "Back wall", [0, 146, 3], [200, 150, 63.0000001], "bw"),
    item("win", "Window", [120, -0.5, 27], [153.4, 4.5, 45.6], "w"),
    item("roof", "Roof", [-4, -4, 63], [204, 154, 103]),
  ];
  const lay = layersOf(items);
  assert.equal(lay.host.get("win"), "front");
  const steps = assemblySteps(items, []);
  assert.deepEqual(steps.map((s) => s.ids.join("+")), ["floor", "front", "back", "win", "roof"]);
  assert.equal(steps[3].text, "Push Window into Front wall.");
  assert.equal(steps[4].text, "Put Roof on top of Front wall and Back wall.");
});
