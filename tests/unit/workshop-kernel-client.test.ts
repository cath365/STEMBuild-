import test from "node:test";
import assert from "node:assert/strict";
import type { PartDef } from "../../src/lib/workshop/cad";

// The geometry engine is a web worker the browser downloads. On a weak connection the download can drop:
// the app must try again by itself, and give up with a message only when it keeps failing.

type Msg = { id: number; op: string };
let failures = 0, started = 0;
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  private dead = false;
  constructor() { started++; if (failures-- > 0) setTimeout(() => this.onerror?.({ message: "failed to load" }), 5); else this.ready = true; }
  private ready = false;
  postMessage(m: Msg) { if (this.ready) setTimeout(() => { if (!this.dead) this.onmessage?.({ data: { id: m.id, ok: true, result: m.op } }); }, 5); }
  terminate() { this.dead = true; }
}
(globalThis as unknown as { Worker: unknown }).Worker = FakeWorker;

test("a geometry engine that fails to download is started again, and no request is lost", async () => {
  const { buildPart } = await import("../../src/lib/workshop/kernel-client");
  failures = 2;
  const first = buildPart({} as PartDef);
  const during = new Promise((r) => setTimeout(r, 200)).then(() => buildPart({} as PartDef));   // asked while it waits to restart
  assert.deepEqual(await Promise.all([first, during]), ["evaluate", "evaluate"]);
  assert.equal(started, 3);
});

test("an engine that keeps failing stops with a message, and the next request tries afresh", async () => {
  // A fresh copy of the module, so that no engine is running yet.
  const { buildPart } = (await import("../../src/lib/workshop/kernel-client?again" as string)) as typeof import("../../src/lib/workshop/kernel-client");
  failures = 3; started = 0;
  await assert.rejects(buildPart({} as PartDef), /The geometry engine stopped: failed to load/);
  assert.equal(started, 3);
  assert.equal(await buildPart({} as PartDef), "evaluate");
  assert.equal(started, 4);
  assert.equal(await buildPart({} as PartDef), "evaluate");
  assert.equal(started, 4, "an engine that works is kept");
});
