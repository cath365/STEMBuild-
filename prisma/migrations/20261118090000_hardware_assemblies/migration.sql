-- Additive: one new table for saved 3D Hardware Lab assemblies, owned by a user.
CREATE TABLE "HardwareAssembly" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HardwareAssembly_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HardwareAssembly_ownerId_updatedAt_idx" ON "HardwareAssembly"("ownerId", "updatedAt");

ALTER TABLE "HardwareAssembly" ADD CONSTRAINT "HardwareAssembly_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
