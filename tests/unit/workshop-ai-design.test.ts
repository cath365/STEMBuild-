import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { designPrompt, DESIGN_SYSTEM_PROMPT, parseDesign } from "../../src/lib/workshop/ai-design";

let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });

// A reply in the shape the system prompt asks for (a pencil holder), wrapped in chatter as models sometimes do.
const reply = `Here is the design:
{"name":"Pencil holder","summary":"A round cup with three compartments.","material":"PLA","colour":"#1F6FD6",
 "params":[{"name":"d","value":70,"label":"outside diameter"},{"name":"h","value":90},{"name":"wall","value":2}],
 "features":[
  {"id":"cup","type":"cylinder","d":"d","h":"h","at":[0,0,0],"axis":"z","op":"add"},
  {"id":"inside","type":"cylinder","d":"d - 2*wall","h":"h","at":[0,0,"wall"],"axis":"z","op":"cut"},
  {"id":"divider","type":"box","size":["d - 2*wall",2,"h - 10"],"at":["-(d - 2*wall)/2",-1,"wall"],"op":"add","colour":"#F6C90E"},
  {"id":"evil","type":"mesh","name":"x","positions":[0,0,0],"indices":[0,0,0]}
 ],
 "notes":["Print upright without supports."]}
Hope that helps!`;

test("a model reply becomes a validated, buildable part; meshes from the model are dropped", () => {
  const r = parseDesign(reply, "ai1");
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.part.id, "ai1");
  assert.equal(r.part.colour, "#1f6fd6");
  assert.deepEqual(r.part.features.map((f) => f.type), ["cylinder", "cylinder", "box"]);
  assert.match(r.part.source!, /Designed by AI/);
  assert.deepEqual(r.notes, ["Print upright without supports."]);
  const built = evaluatePart(k, r.part);
  assert.equal(built.watertight, true);
  assert.equal(built.regions?.length, 2, "the yellow divider is its own colour region");
  assert.ok(Math.abs(built.bbox.max[2] - 90) < 1e-6);
});

test("refusals, empty and malformed replies give a clear message", () => {
  const refused = parseDesign(`{"refuse":"I can't design weapon parts."}`, "x");
  assert.deepEqual(refused, { ok: false, refused: true, message: "I can't design weapon parts." });
  const empty = parseDesign(`{"name":"Nothing","features":[{"id":"m","type":"mesh"}]}`, "x");
  assert.equal(empty.ok, false);
  assert.match(!empty.ok ? empty.message : "", /no usable shapes/);
  assert.match((parseDesign("Sorry, I cannot help", "x") as { message: string }).message, /did not reply with a design/);
  assert.equal(parseDesign("{not json}", "x").ok, false);
});

test("prompts: the description is cleaned and limited; repairs include the error and previous design", () => {
  assert.match(DESIGN_SYSTEM_PROMPT, /Never design weapons/);
  assert.match(DESIGN_SYSTEM_PROMPT, /"type":"revolve"/);
  const p = designPrompt("a  stand\u0000 for a phone".padEnd(900, "!"));
  assert.ok(!p.includes("\u0000"));
  assert.ok(p.length < 700);
  const fix = designPrompt("a stand", { previous: "{...}", error: "box: sizes must be positive" });
  assert.match(fix, /failed to build with this error:\nbox: sizes must be positive/);
});

test("the example design in the system prompt is itself valid and builds", () => {
  const start = DESIGN_SYSTEM_PROMPT.indexOf("EXAMPLE"), end = DESIGN_SYSTEM_PROMPT.indexOf("Note: an extrude");
  const r = parseDesign(DESIGN_SYSTEM_PROMPT.slice(start, end), "ex");
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const built = evaluatePart(k, r.part);
  assert.equal(built.watertight, true);
  assert.ok(built.volume > 1000);
});
