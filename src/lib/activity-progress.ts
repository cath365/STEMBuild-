// Loads activity assignments with every learner's status, for the teacher's class page and the
// student dashboard. Server-only: reads the database.
import { db } from "@/lib/db";
import { activityStatus, findActivity, type Activity, type ActivityKind, type ActivityStatus } from "@/lib/activities";

export type AssignedActivity = { id: string; kind: ActivityKind; ref: string; note: string | null; dueAt: Date | null; status: "ACTIVE" | "CLOSED"; activity: Activity };

function withActivity<T extends { kind: ActivityKind; ref: string }>(rows: T[]) {
  return rows.flatMap((row) => { const activity = findActivity(row.kind, row.ref); return activity ? [{ ...row, activity }] : []; });
}

/** Every assignment in a class, with each enrolled learner's status on it. */
export async function classActivityProgress(classroomId: string) {
  const [assignments, enrollments] = await Promise.all([
    db.activityAssignment.findMany({ where: { classroomId }, orderBy: [{ status: "asc" }, { createdAt: "asc" }] }),
    db.classEnrollment.findMany({ where: { classroomId, status: "ACTIVE" }, include: { student: { select: { id: true, displayName: true } } }, orderBy: { student: { displayName: "asc" } } }),
  ]);
  const studentIds = enrollments.map((e) => e.studentId);
  const [progress, challenges] = studentIds.length ? await Promise.all([
    db.activityProgress.findMany({ where: { studentId: { in: studentIds } } }),
    db.challengeAttempt.findMany({ where: { studentId: { in: studentIds } }, select: { studentId: true, challengeId: true, passed: true, createdAt: true } }),
  ]) : [[], []];
  const items = withActivity(assignments) as AssignedActivity[];
  const rows = enrollments.map((e) => {
    const mine = progress.filter((p) => p.studentId === e.studentId);
    const tries = challenges.filter((c) => c.studentId === e.studentId);
    const cells = items.map((a) => activityStatus(a.kind, a.ref, mine, tries));
    const active = items.map((a, i) => (a.status === "ACTIVE" ? cells[i] : null)).filter((c): c is ActivityStatus => c !== null);
    return { student: e.student, cells, done: active.filter((c) => c.state === "done").length, total: active.length };
  });
  return { assignments: items, rows };
}

/** A learner's active assignments across all their classes, most urgent first. */
export async function studentActivities(studentId: string) {
  const assignments = await db.activityAssignment.findMany({
    where: { status: "ACTIVE", classroom: { enrollments: { some: { studentId, status: "ACTIVE" } } } },
    include: { classroom: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (!assignments.length) return [];
  const [progress, challenges] = await Promise.all([
    db.activityProgress.findMany({ where: { studentId } }),
    db.challengeAttempt.findMany({ where: { studentId }, select: { challengeId: true, passed: true, createdAt: true } }),
  ]);
  const now = Date.now();
  return withActivity(assignments).map((a) => {
    const status = activityStatus(a.kind, a.ref, progress, challenges);
    return { ...a, status, overdue: status.state !== "done" && a.dueAt !== null && a.dueAt.getTime() < now };
  }).sort((x, y) => Number(x.status.state === "done") - Number(y.status.state === "done") || (x.dueAt?.getTime() ?? Infinity) - (y.dueAt?.getTime() ?? Infinity));
}
