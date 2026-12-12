/// <reference lib="webworker" />
// Geometry worker: builds parametric parts and slices them, off the main thread.

import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "./cad";
import { clearance, interference, sweepJoint, type InterferenceKernel, type SolidSpec } from "./interference";
import type { WorkshopProject } from "./project";
import { planResin, RESIN_BY_ID, type ResinKernel, type ResinSettings } from "../print/resin";
import { estimate, type CompareOptions, type Process } from "../print/compare";
import { planPowder, POWDER_BY_ID, type PowderSettings } from "../print/powder";
import { slice, sliceColours, toGcode, type Material, type PrinterProfile, type SliceKernel, type SliceMesh, type SliceSettings } from "./slicer";

type Wasm = Kernel & SliceKernel & { Manifold: { new (mesh: unknown): SliceMesh & { delete(): void } }; Mesh: new (o: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }) => unknown };
const ready: Promise<Wasm> = Module({ locateFile: () => "/workshop/manifold-3.5.5.wasm" }).then((w) => { w.setup(); return w as unknown as Wasm; });

export type KernelRequest =
  | { id: number; op: "evaluate"; part: PartDef }
  | { id: number; op: "slice"; part: PartDef; printer: PrinterProfile; settings: SliceSettings; material: Material; rot?: [number, number, number] }
  | { id: number; op: "interference"; project: WorkshopProject; specs: SolidSpec[]; values?: Record<string, number> }
  | { id: number; op: "clearance"; project: WorkshopProject; specs: SolidSpec[]; a: string; b: string }
  | { id: number; op: "sweep"; project: WorkshopProject; specs: SolidSpec[]; joint: string }
  | { id: number; op: "resin"; part: PartDef; printerId: string; settings: ResinSettings }
  | { id: number; op: "powder"; part: PartDef; printerId: string; settings: PowderSettings }
  | { id: number; op: "estimate"; part: PartDef; process: Process; options: CompareOptions };

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

self.onmessage = async (e: MessageEvent<KernelRequest>) => {
  const req = e.data;
  try {
    const k = await ready;
    if (req.op === "evaluate") {
      const r = evaluatePart(k, req.part);
      post({ id: req.id, ok: true, result: r }, [r.mesh.positions.buffer, r.mesh.indices.buffer]);
      return;
    }
    if (req.op === "interference") { post({ id: req.id, ok: true, result: interference(k as unknown as InterferenceKernel, req.project, req.specs, { values: req.values }) }); return; }
    if (req.op === "clearance") { post({ id: req.id, ok: true, result: clearance(k as unknown as InterferenceKernel, req.project, req.specs, req.a, req.b) }); return; }
    if (req.op === "sweep") { post({ id: req.id, ok: true, result: sweepJoint(k as unknown as InterferenceKernel, req.project, req.specs, req.joint, { steps: 36 }) }); return; }
    if (req.op === "estimate") {
      const r = evaluatePart(k, req.part);
      const solid = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: r.mesh.positions, triVerts: r.mesh.indices }));
      try { post({ id: req.id, ok: true, result: estimate(k as unknown as ResinKernel, solid as unknown as Parameters<typeof estimate>[1], r.mesh, req.process, req.options) }); }
      finally { solid.delete(); }
      return;
    }
    if (req.op === "powder") {
      const r = evaluatePart(k, req.part);
      const solid = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: r.mesh.positions, triVerts: r.mesh.indices }));
      try { post({ id: req.id, ok: true, result: { plan: planPowder(k as unknown as ResinKernel, solid as unknown as Parameters<typeof planPowder>[1], POWDER_BY_ID[req.printerId], req.settings), watertight: r.watertight } }); }
      finally { solid.delete(); }
      return;
    }
    if (req.op === "resin") {
      // Resin: plan the whole build (tilt, supports, raft, layers). Laser vectors stay here (the page
      // draws a layer's own on demand); their length and the times come back.
      const r = evaluatePart(k, req.part);
      const solid = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: r.mesh.positions, triVerts: r.mesh.indices }));
      try {
        const plan = planResin(k as unknown as ResinKernel, solid as unknown as Parameters<typeof planResin>[1], RESIN_BY_ID[req.printerId], req.settings);
        for (const l of plan.layers) delete l.vectors;
        post({ id: req.id, ok: true, result: { plan, watertight: r.watertight } });
      } finally { solid.delete(); }
      return;
    }
    const r = evaluatePart(k, req.part);
    // Turn the part to the chosen orientation, then lay it on the bed: lowest point at z = 0.
    const asDesigned = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: r.mesh.positions, triVerts: r.mesh.indices }));
    const turned = asDesigned.rotate(req.rot ?? [0, 0, 0]); asDesigned.delete();
    const lift = -turned.boundingBox().min[2];
    const solid = turned.translate([0, 0, lift]) as typeof asDesigned; turned.delete();
    // Multi-colour parts: each colour region turned and lifted exactly like the whole part.
    const regions = (r.regions ?? []).map((g) => {
      const m = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: g.mesh.positions, triVerts: g.mesh.indices }));
      const t = m.rotate(req.rot ?? [0, 0, 0]); m.delete();
      const placed = t.translate([0, 0, lift]) as typeof asDesigned; t.delete();
      return { colour: g.colour, mesh: placed };
    });
    const settings = { ...req.settings, colour: req.settings.colour ?? req.part.colour };
    try {
      const sliced = regions.length > 1 ? sliceColours(k, solid, regions, req.printer, settings) : slice(k, solid, req.printer, settings);
      const g = sliced.layers.length ? toGcode(sliced, req.printer, settings, req.material, req.part.name) : null;
      post({ id: req.id, ok: true, result: { sliced, gcode: g, volume: r.volume, mesh: r.mesh } });
    } finally { solid.delete(); for (const g of regions) g.mesh.delete(); }
  } catch (err) {
    post({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
