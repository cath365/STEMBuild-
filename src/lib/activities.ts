// Activities a teacher can assign to a class, and how a learner's status on each is worked out.
// Pure functions over plain records, so the rules can be unit-tested without a database.
import { buildProjects, componentCatalog } from "@/lib/build-catalog";
import { ROADMAP } from "@/lib/learn/roadmap";
import { ROBOT_KITS } from "@/lib/robot-kits";
import { CHALLENGES } from "@/lib/studio/challenges";
import { WORKSHOP_TASKS } from "@/lib/workshop/tasks";

export type ActivityKind = "COMPONENT_LESSON" | "ROADMAP_STAGE" | "STUDIO_CHALLENGE" | "ROBOT_BUILD" | "VIRTUAL_BUILD" | "WORKSHOP_PROJECT";
export type Activity = { kind: ActivityKind; ref: string; title: string; group: string; href: string; done: string };

export const KIND_LABEL: Record<ActivityKind, string> = {
  COMPONENT_LESSON: "Component lesson",
  ROADMAP_STAGE: "Roadmap stage",
  STUDIO_CHALLENGE: "Maker Studio challenge",
  ROBOT_BUILD: "Robot build",
  VIRTUAL_BUILD: "Virtual build",
  WORKSHOP_PROJECT: "3D Workshop task",
};

const names = new Map(componentCatalog.map((c) => [c.slug, c.name]));
const robots = [{ id: "obstacle", title: "Obstacle-avoiding robot" }, ...ROBOT_KITS.map((k) => ({ id: k.id, title: k.title }))];

export const ACTIVITIES: Activity[] = [
  ...ROADMAP.map((stage, i) => ({
    kind: "ROADMAP_STAGE" as const, ref: stage.id, title: `Stage ${i + 1}: ${stage.title}`, group: "Roadmap stages",
    href: `/start#stage-${stage.id}`, done: `Answer the check question in all ${stage.core.length} core component lessons`,
  })),
  ...ROADMAP.flatMap((stage, i) => [...stage.core, ...stage.more].map((slug) => ({
    kind: "COMPONENT_LESSON" as const, ref: slug, title: names.get(slug) ?? slug, group: `Lessons · Stage ${i + 1}: ${stage.title}`,
    href: `/components/${slug}`, done: "Answer the lesson's check question correctly",
  }))),
  ...CHALLENGES.map((c) => ({
    kind: "STUDIO_CHALLENGE" as const, ref: c.id, title: c.title, group: `Maker Studio challenges · ${c.level}`,
    href: `/studio?challenge=${c.id}`, done: "Pass every automatic check in Maker Studio",
  })),
  ...robots.map((r) => ({
    kind: "ROBOT_BUILD" as const, ref: r.id, title: r.title, group: "Robot builds",
    href: `/3d-lab?robot=${r.id}#robot-arena`, done: "Assemble it, wire it correctly and run it in the arena",
  })),
  ...buildProjects.map((p) => ({
    kind: "VIRTUAL_BUILD" as const, ref: p.slug, title: `Build: ${p.title}`, group: `Virtual builds · ${p.level}`,
    href: `/studio/build/${p.slug}`, done: "Assemble and wire it on the virtual bench, run the code, and see every test case work",
  })),
  ...WORKSHOP_TASKS.map((t) => ({
    kind: "WORKSHOP_PROJECT" as const, ref: t.id, title: t.title, group: `3D Workshop tasks · ${t.level}`,
    href: `/workshop?task=${t.id}`, done: "Pass every automatic check on the saved Workshop project",
  })),
];

const BY_KEY = new Map(ACTIVITIES.map((a) => [`${a.kind}:${a.ref}`, a]));
export function findActivity(kind: string, ref: string) {
  return BY_KEY.get(`${kind}:${ref}`) ?? null;
}

export type ProgressRecord = { kind: string; ref: string; startedAt: Date; completedAt: Date | null };
export type ChallengeRecord = { challengeId: string; passed: boolean; createdAt: Date };
export type ActivityStatus = { state: "done" | "started" | "not-started"; detail: string; completedAt: Date | null };

/** A learner's status on one activity, from their recorded progress and challenge attempts. */
export function activityStatus(kind: ActivityKind, ref: string, progress: ProgressRecord[], challenges: ChallengeRecord[]): ActivityStatus {
  if (kind === "STUDIO_CHALLENGE") {
    const tries = challenges.filter((c) => c.challengeId === ref);
    const pass = tries.filter((c) => c.passed).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
    if (pass) {
      const attempts = tries.filter((t) => t.createdAt <= pass.createdAt).length;
      return { state: "done", detail: attempts > 1 ? `Passed after ${attempts} tries` : "Passed first time", completedAt: pass.createdAt };
    }
    return tries.length ? { state: "started", detail: `${tries.length} ${tries.length === 1 ? "try" : "tries"}, not passed yet`, completedAt: null } : { state: "not-started", detail: "Not started", completedAt: null };
  }
  if (kind === "ROADMAP_STAGE") {
    const stage = ROADMAP.find((s) => s.id === ref);
    if (!stage) return { state: "not-started", detail: "Unknown stage", completedAt: null };
    const learned = progress.filter((p) => p.kind === "COMPONENT_LESSON" && p.completedAt && stage.core.includes(p.ref));
    const touched = progress.some((p) => p.kind === "COMPONENT_LESSON" && stage.core.includes(p.ref));
    const detail = `${learned.length}/${stage.core.length} lessons`;
    if (learned.length === stage.core.length) return { state: "done", detail, completedAt: new Date(Math.max(...learned.map((p) => p.completedAt!.getTime()))) };
    return { state: learned.length || touched ? "started" : "not-started", detail, completedAt: null };
  }
  const record = progress.find((p) => p.kind === kind && p.ref === ref);
  if (record?.completedAt) return { state: "done", detail: kind === "ROBOT_BUILD" ? "Built and tested" : kind === "VIRTUAL_BUILD" ? "Built and seen working" : kind === "WORKSHOP_PROJECT" ? "Every check passed" : "Learned", completedAt: record.completedAt };
  return record ? { state: "started", detail: "Opened, not finished", completedAt: null } : { state: "not-started", detail: "Not started", completedAt: null };
}
