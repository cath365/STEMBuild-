import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProjects } from "../../src/lib/build-catalog";
import { BUILD_DEFS, caseSeen, makeLook, solutionDoc, VIRTUAL_BUILDS } from "../../src/lib/studio/experiments/build-projects";
import { EMPTY_OBS, observeFrame, resolve, sevenSegDigit, type Obs } from "../../src/lib/studio/experiments/framework";
import { PROJECT_BY_ID, projectCode } from "../../src/lib/studio/experiments/projects";
import { CHALLENGES } from "../../src/lib/studio/challenges";
import type { StudioDoc } from "../../src/lib/studio/circuit";

const BY_ID = { ...PROJECT_BY_ID, ...Object.fromEntries(BUILD_DEFS.map((d) => [d.id, d])) };

test("every project in the catalogue has a virtual build you can assemble", () => {
  for (const p of buildProjects) {
    const vb = VIRTUAL_BUILDS[p.slug];
    assert.ok(vb, p.slug);
    assert.ok(BY_ID[vb.defId], `${p.slug} → ${vb.defId}`);
    assert.ok(vb.scene, p.slug);
  }
});

test("each new build: the reference wiring passes every rule and the generated sketch uses those pins", () => {
  for (const def of BUILD_DEFS) {
    const doc = solutionDoc(def);
    const r = resolve(doc, def);
    assert.equal(r.ok, true, `${def.id}: ${JSON.stringify([...r.faults.map((f) => f.title), ...r.reqs.filter((x) => !x.ok).map((x) => x.detail)])}`);
    const code = projectCode(def, doc, r.pins);
    assert.ok(def.codeOk(code, r.pins), `${def.id}: generated sketch fails its own check`);
    for (const [, pin] of Object.entries(r.pins)) if (/^D\d+$/.test(pin)) assert.ok(code.includes(String(Number(pin.slice(1)))), `${def.id}: sketch mentions ${pin}`);
    assert.ok(def.guide.bom.length && def.guide.wiring.length && def.concepts.length, def.id);
    assert.ok(CHALLENGES.some((c) => c.id === `${def.id}-assess`), `${def.id} has an assessment`);
  }
});

test("LED pins in generated sketches come from the real LED circuits (through their resistors)", () => {
  const def = BUILD_DEFS.find((d) => d.id === "bp-parking-assistant")!;
  const doc = solutionDoc(def);
  const code = projectCode(def, doc, resolve(doc, def).pins);
  const green = doc.wires.find((w) => w.b === `${doc.parts.find((p) => p.type === "resistor" && doc.wires.some((x) => x.a === `${p.id}:b` && x.b === `${doc.parts.find((l) => l.type === "led" && l.props.colour === "green")!.id}:anode`))!.id}:a`)!.a.replace("uno:D", "");
  assert.match(code, new RegExp(`GREEN_LED = ${green};`));
});

test("wrong wiring is caught: a reversed LED, a missing ground, two signals on one pin", () => {
  const def = BUILD_DEFS.find((d) => d.id === "bp-door-alarm")!;
  const good = solutionDoc(def);
  const led = good.parts.find((p) => p.type === "led")!;
  const reversed: StudioDoc = { ...good, wires: good.wires.map((w) => (w.b === `${led.id}:anode` ? { ...w, b: `${led.id}:cathode` } : w.a === `${led.id}:cathode` ? { ...w, a: `${led.id}:anode` } : w)) };
  assert.ok(resolve(reversed, def).faults.some((f) => /backwards/.test(f.title)));
  const noGround: StudioDoc = { ...good, wires: good.wires.filter((w) => !w.a.endsWith(":gnd")) };
  assert.equal(resolve(noGround, def).ok, false);
  const pirOut = good.wires.find((w) => w.a.endsWith(":out"))!, bz = good.wires.find((w) => w.a.endsWith(":plus"))!;
  const shared: StudioDoc = { ...good, wires: good.wires.map((w) => (w === bz ? { ...w, b: pirOut.b } : w)) };
  assert.ok(resolve(shared, def).faults.some((f) => /share/.test(f.title)));
});

test("smart dustbin: working only after the learner has seen the lid open AND close", () => {
  const def = BUILD_DEFS.find((d) => d.id === "bp-smart-dustbin")!;
  const doc = solutionDoc(def);
  const us = doc.parts.find((p) => p.type === "ultrasonic")!, sv = doc.parts.find((p) => p.type === "servo")!;
  const r = resolve(doc, def);
  const frame = (obs: Obs, t: number, cm: number, angle: number) => observeFrame(obs, t, { ...doc, parts: doc.parts.map((p) => (p.id === us.id ? { ...p, props: { distance: cm } } : p)) }, { [sv.id]: { angle, powered: true } }, "");
  let obs = frame(EMPTY_OBS, 0, 80, 0);
  obs = frame(obs, 200, 10, 90);
  const ctx = (o: Obs) => ({ doc, resolved: r, obs: o });
  assert.deepEqual(def.caseSeen!(ctx(obs)), [true, true], "hand close → open, hand away → closed (from the first frame)");
  // Lid stuck open: the "closes" case is never seen.
  let stuck = frame(EMPTY_OBS, 0, 10, 90);
  stuck = frame(stuck, 300, 80, 90);
  assert.equal(def.working(ctx(stuck)), false);
  // Opening at the wrong distance does not count.
  const wrong = frame(EMPTY_OBS, 0, 80, 90);
  assert.equal(caseSeen(ctx(wrong), { name: "x", set: [], expect: (o) => (o.servo() ?? 0) >= 80 }), true);
  assert.equal(def.caseSeen!(ctx(wrong))[0], false);
});

test("outputs: 7-segment digits decode and motor speed is signed", () => {
  assert.equal(sevenSegDigit({ a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 0 }), "0");
  assert.equal(sevenSegDigit({ b: 1, c: 1 }), "1");
  assert.equal(sevenSegDigit({ a: 1, c: 1, d: 1, f: 1, g: 1 }), "5");
  assert.equal(sevenSegDigit({}), "");
  const doc = { version: 1, parts: [{ id: "m", type: "motor-driver", x: 0, y: 0, props: {} }], wires: [], code: "" } as unknown as StudioDoc;
  const obs = observeFrame(EMPTY_OBS, 0, doc, { m: { speed: 0.8, direction: -1, powered: true } }, "");
  assert.equal(makeLook(doc, (id) => obs.samples[0].outputs[id]).motor(0), -0.8);
});

test("reference circuits survive Maker Studio's file validation unchanged", async () => {
  const { parseDoc } = await import("../../src/lib/studio/doc");
  for (const def of BUILD_DEFS) {
    const doc = solutionDoc(def);
    const parsed = parseDoc(JSON.stringify(doc))!;
    assert.equal(parsed.parts.length, doc.parts.length, def.id);
    assert.equal(parsed.wires.length, doc.wires.length, def.id);
  }
});

test("teachers can assign every project's virtual build; status comes from recorded progress", async () => {
  const { ACTIVITIES, activityStatus, findActivity, KIND_LABEL } = await import("../../src/lib/activities");
  assert.equal(KIND_LABEL.VIRTUAL_BUILD, "Virtual build");
  for (const p of buildProjects) {
    const a = findActivity("VIRTUAL_BUILD", p.slug);
    assert.ok(a, p.slug);
    assert.equal(a!.href, `/studio/build/${p.slug}`);
  }
  assert.equal(ACTIVITIES.filter((a) => a.kind === "VIRTUAL_BUILD").length, buildProjects.length);
  const t = new Date("2026-11-19T10:00:00Z");
  assert.equal(activityStatus("VIRTUAL_BUILD", "smart-dustbin", [], []).state, "not-started");
  assert.equal(activityStatus("VIRTUAL_BUILD", "smart-dustbin", [{ kind: "VIRTUAL_BUILD", ref: "smart-dustbin", startedAt: t, completedAt: null }], []).state, "started");
  const done = activityStatus("VIRTUAL_BUILD", "smart-dustbin", [{ kind: "VIRTUAL_BUILD", ref: "smart-dustbin", startedAt: t, completedAt: t }], []);
  assert.equal(done.state, "done");
  assert.equal(done.detail, "Built and seen working");
  // Another project's progress does not count.
  assert.equal(activityStatus("VIRTUAL_BUILD", "traffic-light", [{ kind: "VIRTUAL_BUILD", ref: "smart-dustbin", startedAt: t, completedAt: t }], []).state, "not-started");
  const schema = (await import("node:fs")).readFileSync("prisma/schema.prisma", "utf8");
  assert.match(schema, /enum ActivityKind \{[^}]*VIRTUAL_BUILD/);
});
