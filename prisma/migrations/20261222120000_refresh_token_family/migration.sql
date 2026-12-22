-- Links refresh tokens of one sign-in, so token reuse ends that device's session only
ALTER TABLE "RefreshToken" ADD COLUMN "familyId" TEXT,
ADD COLUMN "parentId" TEXT;

CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");
CREATE INDEX "RefreshToken_parentId_idx" ON "RefreshToken"("parentId");
