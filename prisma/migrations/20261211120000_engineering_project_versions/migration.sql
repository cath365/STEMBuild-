-- Version history for engineering projects: snapshots on manual save, first save and before restore.
CREATE TABLE "EngineeringProjectVersion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EngineeringProjectVersion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EngineeringProjectVersion_projectId_createdAt_idx" ON "EngineeringProjectVersion"("projectId", "createdAt");

ALTER TABLE "EngineeringProjectVersion" ADD CONSTRAINT "EngineeringProjectVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "EngineeringProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
