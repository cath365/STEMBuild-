// Test scenarios and engineering test reports for the Testing Lab. A scenario is a list of steps the
// lab carries out on the running virtual machine (move the test object, wait, check a joint or the
// serial output). A report records what was observed, for which design and firmware revision, so a
// result is never attributed to a design or program that has changed since.

import type { Journey } from "@/lib/robotics/referee";
import type { WorkshopProject } from "./project";

export type ScenarioStep =
  | { kind: "place"; mm: number }
  | { kind: "wait"; s: number }
  | { kind: "expect-joint"; jointId: string; op: "<=" | ">="; deg: number }
  | { kind: "expect-serial"; text: string }
  // For a robot driving in the arena. Their times count from the moment the robot starts.
  | { kind: "reach-goal"; s: number }
  | { kind: "follow-line"; s: number; /** Furthest the robot may stray from the line. */ mm: number }
  | { kind: "drive"; cm: number; s: number }
  | { kind: "no-touch" };
export type DriveStep = Extract<ScenarioStep, { kind: "reach-goal" | "follow-line" | "drive" | "no-touch" }>;
export const isDriveStep = (s: ScenarioStep): s is DriveStep => s.kind === "reach-goal" || s.kind === "follow-line" || s.kind === "drive" || s.kind === "no-touch";
/** Does this test need the robot on the arena floor, starting from its own place? */
export const isDrivingTest = (t: Pick<TestScenario, "steps">) => t.steps.some(isDriveStep);
export type TestScenario = { id: string; name: string; steps: ScenarioStep[] };
export type StepResult = { step: number; text: string; ok: boolean | null; observed: string };
export type TestReport = {
  id: string; scenarioId: string; scenarioName: string; at: number;
  projectId: string; projectName: string; designRev: string; firmwareRev: string;
  config: { sensorModel: string; servoSpeed: string; controller: string };
  results: StepResult[]; status: "pass" | "fail" | "error"; error?: string;
  /** What this test does not show. */
  limitations: string[];
  /** Driving tests: a fingerprint of the arena, its goal and its boxes. */
  arenaRev?: string;
  /** What the computer worked out, and the values it had to take on trust (older reports have neither). */
  simulated?: string[]; assumed?: string[];
  /** What the robot did, in numbers. */
  measured?: { name: string; value: string }[];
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
/** The arena revision: its size, line and goal, and where everything in it stands. */
export const arenaRev = (p: WorkshopProject) => fingerprint(JSON.stringify([p.arena ? [p.arena.size, !!p.arena.line, p.arena.goal ? [p.arena.goal.x, p.arena.goal.y, p.arena.goal.r] : null] : null, p.bodies.filter((b) => b.kind === "stock" && b.stockId === "test-object").map((b) => [b.id, b.t])]));
/** Why a report no longer describes the project as it is now (or null if it still does). */
export function staleness(r: TestReport, p: WorkshopProject): string | null {
  const why = [r.designRev !== designRev(p) ? "the design or wiring changed" : "", r.firmwareRev !== firmwareRev(p) ? "the code changed" : "", r.arenaRev && r.arenaRev !== arenaRev(p) ? "the arena changed" : ""].filter(Boolean);
  return why.length ? `Out of date: ${why.join(" and ").replace(/ and (?=.* and )/, ", ")} since this test ran.` : null;
}

export function describeStep(s: ScenarioStep, jointName: (id: string) => string): string {
  switch (s.kind) {
    case "place": return `Put the test object ${s.mm} mm in front of the sensor`;
    case "wait": return `Wait ${s.s} s`;
    case "expect-joint": return `Expect ${jointName(s.jointId)} ${s.op === "<=" ? "at or below" : "at or above"} ${s.deg}°`;
    case "reach-goal": return `Reach the goal within ${s.s} s of the start`;
    case "follow-line": return `Go once round the line within ${s.s} s, never more than ${s.mm} mm from it`;
    case "drive": return `Drive at least ${s.cm} cm within ${s.s} s of the start`;
    case "no-touch": return "Touch nothing on the way";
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

/**
 * Judge a driving step from what the robot has done so far. Null: not decided yet, the test goes on.
 * `clock` is how far the test has come (seconds since the start): what happens later does not count.
 * `at` is when the step was decided.
 */
export function judgeDrive(s: DriveStep, j: Readonly<Journey>, clock: number, name: (id: string) => string): { ok: boolean; observed: string; at: number } | null {
  const sec = (t: number) => `${t.toFixed(1)} s`;
  if (s.kind === "no-touch") {
    if (clock <= 0) return { ok: false, observed: "nothing to judge yet: put a driving or waiting step before this one", at: 0 };
    if (j.t < clock - 1e-9) return null;
    const hits = j.touches.filter((x) => x.t <= clock + 1e-9);
    const list = hits.slice(0, 3).map((h) => `${name(h.id)} at ${sec(h.t)}`).join(", ");
    return { ok: !hits.length, observed: hits.length ? `touched ${list}${hits.length > 3 ? ` and ${hits.length - 3} more` : ""}` : `touched nothing in ${sec(clock)}`, at: clock };
  }
  const over = j.t >= s.s;
  if (s.kind === "reach-goal") {
    if (j.goalAt === 0) return { ok: false, observed: "the robot already stands in the goal at the start: move the goal", at: 0 };
    if (j.goalAt !== null && j.goalAt <= s.s) return { ok: true, observed: `reached after ${sec(j.goalAt)}`, at: j.goalAt };
    if (!over) return null;
    return { ok: false, observed: j.nearest === null ? "there is no goal in the arena" : j.goalAt !== null ? `too late: reached after ${sec(j.goalAt)}` : `not reached: it came within ${(j.nearest / 10).toFixed(0)} cm of the middle of the goal`, at: s.s };
  }
  if (s.kind === "drive") {
    const cm = j.mm / 10;
    if (cm >= s.cm) return { ok: true, observed: `${cm.toFixed(0)} cm after ${sec(j.t)}`, at: j.t };
    return over ? { ok: false, observed: `only ${cm.toFixed(0)} cm`, at: s.s } : null;
  }
  if (!j.off) return over ? { ok: false, observed: "there is no line on the floor", at: s.s } : null;
  if (j.off.mm > s.mm) return { ok: false, observed: `left the line: ${j.off.mm.toFixed(0)} mm away after ${sec(j.off.t)}, ${Math.floor(Math.abs(j.round) * 100)}% of the way round`, at: j.off.t };
  if (j.lapAt !== null && j.lapAt <= s.s) return { ok: true, observed: `round after ${sec(j.lapAt)}, at most ${j.off.mm.toFixed(0)} mm from the line`, at: j.lapAt };
  return over ? { ok: false, observed: `only ${Math.floor(Math.abs(j.round) * 100)}% of the way round`, at: s.s } : null;
}

/** Ready-made driving tests for the arena as it is set up. */
export function drivePresets(p: WorkshopProject): Omit<TestScenario, "id">[] {
  if (!p.arena) return [];
  return [
    ...(p.arena.line ? [{ name: "Go once round the line", steps: [{ kind: "follow-line", s: 60, mm: 80 }, { kind: "no-touch" }] as ScenarioStep[] }] : []),
    ...(p.arena.goal ? [{ name: "Reach the goal without touching anything", steps: [{ kind: "reach-goal", s: 90 }, { kind: "no-touch" }] as ScenarioStep[] }] : []),
    ...(!p.arena.line && !p.arena.goal ? [{ name: "Drive for 30 s without touching anything", steps: [{ kind: "wait", s: 30 }, { kind: "drive", cm: 50, s: 30 }, { kind: "no-touch" }] as ScenarioStep[] }] : []),
  ];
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
