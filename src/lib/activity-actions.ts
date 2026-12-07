"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser, requireRole } from "@/lib/session";
import { KIND_LABEL, findActivity, type ActivityKind } from "@/lib/activities";
import type { FormState } from "@/lib/account-actions";

const KINDS = Object.keys(KIND_LABEL) as ActivityKind[];
const MAX_RECORDS_PER_HOUR = 300;

async function teacherClass(classroomId: string) {
  const teacher = await requireRole("TEACHER");
  const classroom = await db.classroom.findFirst({ where: { id: classroomId, teacherId: teacher.id } });
  if (!classroom) throw new Error("Class not found.");
  return { teacher, classroom };
}

/** Teacher: assign a component lesson, roadmap stage, Maker Studio challenge or robot build to a class. */
export async function assignActivity(classroomId: string, _: FormState, formData: FormData): Promise<FormState> {
  const { teacher, classroom } = await teacherClass(classroomId);
  const [kind, ref] = String(formData.get("activity") ?? "").split("|");
  const activity = KINDS.includes(kind as ActivityKind) ? findActivity(kind, ref) : null;
  if (!activity) return { error: "Choose an activity from the list." };
  if (await db.hiddenActivity.findFirst({ where: { kind: activity.kind, ref: activity.ref, OR: [{ schoolId: null }, ...(classroom.schoolId ? [{ schoolId: classroom.schoolId }] : [])] } })) return { error: "Your administrator has hidden this activity, so it cannot be assigned." };
  const due = String(formData.get("dueAt") ?? "");
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "Enter the due date as a date." };
  const dueAt = due ? new Date(`${due}T21:59:59Z`) : null;   // end of the day in Zambia (UTC+2)
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;
  await db.activityAssignment.upsert({
    where: { classroomId_kind_ref: { classroomId, kind: activity.kind, ref: activity.ref } },
    create: { classroomId, kind: activity.kind, ref: activity.ref, note, dueAt, assignedById: teacher.id },
    update: { status: "ACTIVE", note, dueAt },
  });
  revalidatePath(`/dashboard/teacher/classes/${classroomId}`);
  return { message: `Assigned: ${activity.title}. It now appears on every learner's dashboard in this class.` };
}

/** Teacher: close an assignment (it leaves learners' dashboards; progress is kept) or reopen it. */
export async function setActivityAssignmentStatus(classroomId: string, assignmentId: string, status: "ACTIVE" | "CLOSED") {
  await teacherClass(classroomId);
  await db.activityAssignment.updateMany({ where: { id: assignmentId, classroomId }, data: { status } });
  revalidatePath(`/dashboard/teacher/classes/${classroomId}`);
}

export type RecordResult = { saved: boolean };

/**
 * Learner: record that an activity was opened (completed = false) or finished (completed = true).
 * Anyone who is not a signed-in student is ignored. A finished activity stays finished.
 */
export async function recordActivity(kind: ActivityKind, ref: string, completed: boolean): Promise<RecordResult> {
  const user = await getCurrentUser();
  if (!user || user.role !== "STUDENT") return { saved: false };
  if (!KINDS.includes(kind) || kind === "STUDIO_CHALLENGE" || kind === "ROADMAP_STAGE" || !findActivity(kind, ref)) return { saved: false };
  const recent = await db.activityProgress.count({ where: { studentId: user.id, OR: [{ startedAt: { gte: new Date(Date.now() - 3_600_000) } }, { completedAt: { gte: new Date(Date.now() - 3_600_000) } }] } });
  if (recent >= MAX_RECORDS_PER_HOUR) return { saved: false };
  const now = new Date();
  const existing = await db.activityProgress.findUnique({ where: { studentId_kind_ref: { studentId: user.id, kind, ref } } });
  if (!existing) await db.activityProgress.create({ data: { studentId: user.id, kind, ref, completedAt: completed ? now : null } });
  else if (completed && !existing.completedAt) await db.activityProgress.update({ where: { id: existing.id }, data: { completedAt: now } });
  return { saved: true };
}
