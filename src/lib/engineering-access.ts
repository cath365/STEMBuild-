// Who may look at an engineering project besides its owner. One rule, used by every page and action
// that shows other people's projects, so it cannot drift between them.
//
// A teacher may view (never change) the projects of students who are actively enrolled in one of
// their own classes. Nobody else sees another user's projects. A student who leaves the class, or a
// class that is archived for them, takes the access away at once: it is checked on every request.

import type { Prisma } from "@/generated/prisma/client";

/** Prisma filter: engineering projects the teacher `teacherId` may view, read-only. */
export function reviewableByTeacher(teacherId: string): Prisma.EngineeringProjectWhereInput {
  return {
    ownerId: { not: teacherId },
    owner: { role: "STUDENT", enrollments: { some: { status: "ACTIVE", classroom: { teacherId } } } },
  };
}
