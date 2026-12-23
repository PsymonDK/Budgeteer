-- AlterEnum
ALTER TYPE "AgentChangeKind" ADD VALUE 'JOB';
ALTER TYPE "AgentChangeKind" ADD VALUE 'INCOME_SHARE';
ALTER TYPE "AgentChangeKind" ADD VALUE 'PAYMENT';

-- AlterTable
ALTER TABLE "AgentChange" ADD COLUMN     "warnings" JSONB NOT NULL DEFAULT '[]';
