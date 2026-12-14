// Everything STEMBuild stores about one person, for a data request (by the person, or by an administrator).
import type { Prisma } from "@/generated/prisma/client";

export const USER_EXPORT_SELECT = {
  id: true, email: true, username: true, displayName: true, role: true, isActive: true, createdAt: true, updatedAt: true, schoolId: true,
  school: { select: { name: true } },
  enrollments: { select: { status: true, joinedAt: true, classroom: { select: { name: true } } } },
  taughtClasses: { select: { name: true, createdAt: true } },
  lessonProgress: { select: { status: true, startedAt: true, completedAt: true, lesson: { select: { title: true } } } },
  activityProgress: { select: { kind: true, ref: true, startedAt: true, completedAt: true } },
  challengeAttempts: { select: { challengeId: true, passed: true, checks: true, createdAt: true } },
  quizAttempts: { select: { attemptNo: true, score: true, maxScore: true, passed: true, startedAt: true, completedAt: true } },
  practicalSubmissions: { select: { status: true, submissionNo: true, studentNotes: true, createdAt: true } },
  projectSubmissions: { select: { status: true, createdAt: true } },
  learningEvents: { select: { type: true, outcome: true, occurredAt: true }, take: 2000, orderBy: { occurredAt: "desc" } },
  badges: { select: { awardedAt: true } },
  certificates: { select: { status: true, issuedAt: true } },
  studioProjects: true,
  hardwareAssemblies: true,
  robotBuilds: true,
  articleBookmarks: { select: { createdAt: true, article: { select: { title: true } } } },
  articleReads: { select: { readAt: true, article: { select: { title: true } } } },
} satisfies Prisma.UserSelect;

export function exportResponse(user: { id: string }) {
  const body = JSON.stringify({ exportedAt: new Date().toISOString(), note: "Personal data held by STEMBuild for this account. Passwords are never stored in readable form and are not included. 3D Workshop projects are kept in your browser, not on our server: save them from the Workshop's File menu.", user }, null, 2);
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="stembuild-data-${user.id}.json"`, "Cache-Control": "no-store" } });
}
