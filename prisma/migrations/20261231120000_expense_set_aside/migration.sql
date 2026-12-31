-- CreateTable
CREATE TABLE "ExpenseSetAside" (
    "expenseId" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "ExpenseSetAside_pkey" PRIMARY KEY ("expenseId","month")
);

-- AddForeignKey
ALTER TABLE "ExpenseSetAside" ADD CONSTRAINT "ExpenseSetAside_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
