import { prisma, notDeleted } from './prisma'
import { calcIncomeForYearDetailed, getIncomeReferenceDate } from './incomeCalc'
import { pickAllocationYear, pickForecastBasis } from './forecast'

// A future year without a budget of its own, seen through the budget the forecast would use.
// Read-only: nothing is created or stored.

async function loadCandidates(householdId: string) {
  const years = await prisma.budgetYear.findMany({
    where: { householdId },
    include: {
      _count: {
        select: { expenses: { where: notDeleted }, savingsEntries: { where: notDeleted }, incomeAllocations: true },
      },
    },
  })
  return years.map(({ _count, ...y }) => ({
    ...y,
    entryCount: _count.expenses + _count.savingsEntries,
    allocationCount: _count.incomeAllocations,
  }))
}

export function isFutureYear(year: number, now: Date = new Date()): boolean {
  return year > now.getFullYear()
}

/**
 * The budget to show for a future year: its own when it has one, else the budget the forecast
 * uses. `projected` tells which. Null when the household has no regular budget year.
 */
export async function findBudgetForFutureYear(householdId: string, year: number) {
  const years = await loadCandidates(householdId)
  const own = years.find((y) => y.year === year && (y.status === 'FUTURE' || y.status === 'ACTIVE'))
  if (own) return { budget: own, projected: false }
  const basis = pickForecastBasis(years, year)
  return basis && { budget: basis, projected: true }
}

/**
 * Average monthly income of a future year for a budget projected onto it, with the allocations the
 * forecast uses. `allocationsFrom` names their year when it isn't the budget itself.
 */
export async function calcProjectedIncome(basis: { id: string; householdId: string }, year: number) {
  const allocationYear = pickAllocationYear(await loadCandidates(basis.householdId), basis.id)
  const income = await calcIncomeForYearDetailed(
    allocationYear?.id ?? basis.id,
    getIncomeReferenceDate(year, 'FUTURE'),
    { year, status: 'FUTURE' },
  )
  return {
    ...income,
    allocationsFrom: allocationYear && allocationYear.id !== basis.id ? { id: allocationYear.id, year: allocationYear.year } : null,
  }
}
