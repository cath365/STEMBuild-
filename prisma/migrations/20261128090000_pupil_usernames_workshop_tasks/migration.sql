-- Pupil accounts: an optional, unique username (existing accounts keep NULL; nothing is removed).
ALTER TABLE "User" ADD COLUMN "username" TEXT;
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- 3D Workshop tasks can be assigned to a class.
ALTER TYPE "ActivityKind" ADD VALUE 'WORKSHOP_PROJECT';
