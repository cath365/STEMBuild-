-- Additive: one new enum, a defaulted column on Course and Lesson, and one new join table.
-- Existing rows become SECONDARY, which matches the current beginner curriculum.
CREATE TYPE "EducationLevel" AS ENUM ('PRIMARY', 'SECONDARY', 'TVET', 'UNDERGRAD_LOWER', 'UNDERGRAD_UPPER', 'POSTGRAD');

ALTER TABLE "Course" ADD COLUMN "level" "EducationLevel" NOT NULL DEFAULT 'SECONDARY';

ALTER TABLE "Lesson" ADD COLUMN "level" "EducationLevel" NOT NULL DEFAULT 'SECONDARY';

CREATE INDEX "Lesson_level_idx" ON "Lesson"("level");

CREATE TABLE "LessonPrerequisite" (
    "lessonId" TEXT NOT NULL,
    "prerequisiteId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LessonPrerequisite_pkey" PRIMARY KEY ("lessonId","prerequisiteId"),
    CONSTRAINT "LessonPrerequisite_not_self" CHECK ("lessonId" <> "prerequisiteId")
);

CREATE INDEX "LessonPrerequisite_prerequisiteId_idx" ON "LessonPrerequisite"("prerequisiteId");

ALTER TABLE "LessonPrerequisite" ADD CONSTRAINT "LessonPrerequisite_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LessonPrerequisite" ADD CONSTRAINT "LessonPrerequisite_prerequisiteId_fkey" FOREIGN KEY ("prerequisiteId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
