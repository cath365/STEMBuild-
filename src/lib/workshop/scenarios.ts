// Test scenarios and engineering test reports for the Testing Lab. A scenario is a list of steps the
// lab carries out on the running virtual machine (move the test object, wait, check a joint or the
// serial output). A report records what was observed, for which design and firmware revision, so a
// result is never attributed to a design or program that has changed since.

import type { WorkshopProject } from "./project";

export type ScenarioStep =
  | { kind: "place"; mm: number }
  | { kind: "wait"; s: number }
  | { kind: "expect-joint"; jointId: string; op: "<=" | ">="; deg: number }
  | { kind: "expect-serial"; text: string };
export type TestScenario = { id: string; name: string; steps: ScenarioStep[] };
export type StepResult = { step: number; text: string; ok: boolean | null; observed: string };
export type TestReport = {
  id: string; scenarioId: string; scenarioName: string; at: number;
  projectId: string; projectName: string; designRev: string; firmwareRev: string;
  config: { sensorModel: string; servoSpeed: string; controller: string };
  results: StepResult[]; status: "pass" | "fail" | "error"; error?: string;
  limitations: string[];
};

/** A short fingerprint (FNV-1a) of some text. */
function fingerprint(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
/** The firmware revision: a fingerprint of the sketch as written. */
export const firmwareRev = (p: WorkshopProject) => fingerprint(p.circuit.code);
/** The design revision: parts, placements, joints and wiring (not the code, not test objects or reports). */
export function designRev(p: WorkshopProject) {
  const bodies = p.bodies.filter((b) => !(b.kind === "stock" && b.stockId === "test-object"));
  return fingerprint(JSON.stringify([p.parts.map((x) => [x.id, x.revision, x.params, x.features.length]), bodies.map((b) => [b.id, b.t, b.kind === "stock" ? b.studioPartId : b.partId]), p.joints, p.circuit.parts.map((x) => [x.id, x.type]), p.circuit.wires.map((w) => [w.a, w.b])]));
}
/** Why a report no longer describes the project as it is now (or null if it still does). */
export function staleness(r: TestReport, p: WorkshopProject): string | null {
  const why = [r.designRev !== designRev(p) ? "the design or wiring changed" : "", r.firmwareRev !== firmwareRev(p) ? "the code changed" : ""].filter(Boolean);
  return why.length ? `Out of date: ${why.join(" and ")} since this test ran.` : null;
}

export function describeStep(s: ScenarioStep, jointName: (id: string) => string): string {
  switch (s.kind) {
    case "place": return `Put the test object ${s.mm} mm in front of the sensor`;
    case "wait": return `Wait ${s.s} s`;
    case "expect-joint": return `Expect ${jointName(s.jointId)} ${s.op === "<=" ? "at or below" : "at or above"} ${s.deg}°`;
    case "expect-serial": return `Expect the serial monitor to show “${s.text}”`;
  }
}
/** Judge one expectation against what the running machine shows. */
export function judge(s: ScenarioStep, live: { joints: Record<string, number>; serialSinceStart: string }): { ok: boolean; observed: string } | null {
  if (s.kind === "expect-joint") {
    const v = live.joints[s.jointId];
    if (v === undefined) return { ok: false, observed: "that joint is not in the project" };
    return { ok: s.op === "<=" ? v <= s.deg + 1e-6 : v >= s.deg - 1e-6, observed: `${v.toFixed(1)}°` };
  }
  if (s.kind === "expect-serial") {
    const ok = live.serialSinceStart.includes(s.text);
    const last = live.serialSinceStart.trim().split(/\r?\n/).pop() ?? "";
    return { ok, observed: ok ? "seen" : `not seen (last line: “${last.slice(0, 60)}”)` };
  }
  return null;
}

/** A ready-made dustbin check, built from the project's own driven joint (if it has one). */
export function dustbinPreset(p: WorkshopProject, id: string): TestScenario | null {
  const j = p.joints.find((x) => x.drive?.kind === "servo-angle");
  if (!j || !p.bodies.some((b) => b.kind === "stock" && b.stockId === "hc-sr04")) return null;
  // "Open" is the end of the joint's range furthest from rest (0); within 10 % of it counts as open.
  const openAt = Math.abs(j.min) > Math.abs(j.max) ? j.min : j.max;
  const open = openAt < 0 ? { op: "<=" as const, deg: Math.round(openAt * 0.9) } : { op: ">=" as const, deg: Math.round(openAt * 0.9) };
  const shut = openAt < 0 ? { op: ">=" as const, deg: -5 } : { op: "<=" as const, deg: 5 };
  return {
    id, name: "Lid opens for a hand and closes again (twice)",
    steps: [
      { kind: "place", mm: 400 }, { kind: "wait", s: 1.5 }, { kind: "expect-joint", jointId: j.id, ...shut },
      { kind: "place", mm: 100 }, { kind: "wait", s: 1.5 }, { kind: "expect-joint", jointId: j.id, ...open },
      { kind: "place", mm: 600 }, { kind: "wait", s: 2 }, { kind: "expect-joint", jointId: j.id, ...shut },
      { kind: "place", mm: 100 }, { kind: "wait", s: 1.5 }, { kind: "expect-joint", jointId: j.id, ...open },
    ],
  };
}

export const LIMITATIONS = [
  "Virtual test only: the firmware ran on an emulated ATmega328P; no physical hardware was tested.",
  "HC-SR04 modelled as a ±7.5° beam with a 2–400 cm range; real echoes depend on surface angle and material.",
  "Servos turn at a typical no-load speed (600 °/s) with no load, torque or power-supply limits.",
  "Electrical checks cover connections, power and shorts, not current draw.",
];
