-- AlterTable
ALTER TABLE "SalaryRecord" ADD COLUMN     "payParts" JSONB;

-- AlterTable
ALTER TABLE "MonthlyIncomeOverride" ADD COLUMN     "payParts" JSONB;

-- AlterTable
ALTER TABLE "TaxCardSettings" ADD COLUMN     "benefitItems" JSONB,
ADD COLUMN     "netItems" JSONB;
