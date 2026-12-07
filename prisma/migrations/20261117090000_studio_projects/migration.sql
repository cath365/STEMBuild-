-- Additive: one new table for saved Maker Studio projects, owned by a user.
CREATE TABLE "StudioProject" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudioProject_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StudioProject_ownerId_updatedAt_idx" ON "StudioProject"("ownerId", "updatedAt");

ALTER TABLE "StudioProject" ADD CONSTRAINT "StudioProject_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
