-- Additive: one new table for Robot Builder progress saved to a learner's account (one row per robot).
CREATE TABLE "RobotBuild" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "robotId" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RobotBuild_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RobotBuild_ownerId_robotId_key" ON "RobotBuild"("ownerId", "robotId");

ALTER TABLE "RobotBuild" ADD CONSTRAINT "RobotBuild_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
