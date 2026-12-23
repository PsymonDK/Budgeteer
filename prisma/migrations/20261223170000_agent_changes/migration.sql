-- Access tokens that may make changes, and the changes agents prepare and save.
-- A new enum value and a new table only; existing tokens stay read-only.
-- AlterEnum
ALTER TYPE "ApiTokenScope" ADD VALUE 'WRITE';

-- CreateEnum
CREATE TYPE "AgentChangeKind" AS ENUM ('EXPENSE', 'SAVINGS', 'PAYSLIP', 'SALARY', 'BONUS');

-- CreateEnum
CREATE TYPE "AgentChangeAction" AS ENUM ('ADD', 'UPDATE', 'DELETE');

-- CreateEnum
CREATE TYPE "AgentChangeStatus" AS ENUM ('PREPARED', 'SAVED', 'UNDONE');

-- CreateTable
CREATE TABLE "AgentChange" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "kind" "AgentChangeKind" NOT NULL,
    "action" "AgentChangeAction" NOT NULL,
    "status" "AgentChangeStatus" NOT NULL DEFAULT 'PREPARED',
    "title" TEXT NOT NULL,
    "context" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "recordId" TEXT,
    "body" JSONB,
    "before" JSONB,
    "after" JSONB,
    "changes" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "savedAt" TIMESTAMP(3),
    "undoneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentChange_userId_status_savedAt_idx" ON "AgentChange"("userId", "status", "savedAt");

-- CreateIndex
CREATE INDEX "AgentChange_parentId_idx" ON "AgentChange"("parentId");

-- AddForeignKey
ALTER TABLE "AgentChange" ADD CONSTRAINT "AgentChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentChange" ADD CONSTRAINT "AgentChange_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "ApiToken"("id") ON DELETE CASCADE ON UPDATE CASCADE;
