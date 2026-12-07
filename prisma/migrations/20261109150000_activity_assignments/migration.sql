-- CreateEnum
CREATE TYPE "ActivityKind" AS ENUM ('COMPONENT_LESSON', 'ROADMAP_STAGE', 'STUDIO_CHALLENGE', 'ROBOT_BUILD');

-- CreateTable
CREATE TABLE "ActivityAssignment" (
    "id" TEXT NOT NULL,
    "classroomId" TEXT NOT NULL,
    "kind" "ActivityKind" NOT NULL,
    "ref" TEXT NOT NULL,
    "note" TEXT,
    "dueAt" TIMESTAMP(3),
    "status" "AssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "assignedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityProgress" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "kind" "ActivityKind" NOT NULL,
    "ref" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ActivityProgress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActivityAssignment_classroomId_status_idx" ON "ActivityAssignment"("classroomId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityAssignment_classroomId_kind_ref_key" ON "ActivityAssignment"("classroomId", "kind", "ref");

-- CreateIndex
CREATE INDEX "ActivityProgress_studentId_idx" ON "ActivityProgress"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityProgress_studentId_kind_ref_key" ON "ActivityProgress"("studentId", "kind", "ref");

-- AddForeignKey
ALTER TABLE "ActivityAssignment" ADD CONSTRAINT "ActivityAssignment_classroomId_fkey" FOREIGN KEY ("classroomId") REFERENCES "Classroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityAssignment" ADD CONSTRAINT "ActivityAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityProgress" ADD CONSTRAINT "ActivityProgress_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

