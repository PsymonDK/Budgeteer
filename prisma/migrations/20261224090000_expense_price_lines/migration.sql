-- AlterEnum
ALTER TYPE "AgentChangeKind" ADD VALUE 'PRICE';

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "isOneMonthPrice" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "priceGroupId" TEXT;
