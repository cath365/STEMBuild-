-- Engineering projects saved to an account (Workshop first; other labs later, by `kind`).
CREATE TABLE "EngineeringProject" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EngineeringProject_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EngineeringProject_ownerId_kind_docId_key" ON "EngineeringProject"("ownerId", "kind", "docId");

CREATE INDEX "EngineeringProject_ownerId_kind_updatedAt_idx" ON "EngineeringProject"("ownerId", "kind", "updatedAt");

ALTER TABLE "EngineeringProject" ADD CONSTRAINT "EngineeringProject_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
