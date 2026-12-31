/** Loads what the forecast needs and builds it (see forecast.ts). Read-only: nothing is stored. */
import { prisma, notDeleted } from './prisma'
import { loadSetAside, loadYearObligations } from './budgetTransfer'
import { buildForecast, findUnallocatedJobs, pickAllocationYear, pickForecastBasis } from './forecast'
import { JOB_INCOME_INCLUDE } from './incomeCalc'
import { linesForLaterYear } from './priceLines'

export type ForecastError = 'HOUSEHOLD_NOT_FOUND' | 'BASIS_NOT_FOUND' | 'NO_BUDGET_YEAR'

/**
 * The forecast of a household for the rest of the current year, from this month on, or for a
 * whole later year. `userId` is the caller, for the jobs only they may see.
 */
export async function loadForecast(
  { householdId, userId, year, basisId }: { householdId: string; userId: string; year: number; basisId?: string },
  now: Date = new Date(),
) {
  const household = await prisma.household.findUnique({
    where: { id: householdId },
    include: {
      members: { include: { user: { select: { id: true, name: true } } }, orderBy: { joinedAt: 'asc' } },
      budgetYears: {
        include: {
          _count: {
            select: { expenses: { where: notDeleted }, savingsEntries: { where: notDeleted }, incomeAllocations: true },
          },
        },
      },
    },
  })
  if (!household) return { error: 'HOUSEHOLD_NOT_FOUND' as ForecastError }

  const years = household.budgetYears.map((y) => ({
    id: y.id,
    year: y.year,
    status: y.status,
    simulationName: y.simulationName,
    entryCount: y._count.expenses + y._count.savingsEntries,
    allocationCount: y._count.incomeAllocations,
  }))
  const basis = basisId ? years.find((y) => y.id === basisId) : pickForecastBasis(years, year)
  if (!basis) return { error: (basisId ? 'BASIS_NOT_FOUND' : 'NO_BUDGET_YEAR') as ForecastError }

  const isCurrentYear = year === now.getFullYear()
  // The running budget itself: its months are what the dashboard shows when they come, so it uses
  // its own income allocations and, for Pay/No-pay, the amounts due it already keeps per month
  const isRunning = isCurrentYear && basis.year === year && basis.status === 'ACTIVE'
  const allocationYear = isRunning ? basis : pickAllocationYear(years, basis.id)

  const entryInclude = {
    customSplits: true,
    account: { select: { id: true, name: true, type: true } },
    category: { select: { id: true, name: true, icon: true } },
  }
  const [expenses, savings, allocations, myJobs, obligations, setAside] = await Promise.all([
    prisma.expense.findMany({ where: { budgetYearId: basis.id }, include: entryInclude, orderBy: { createdAt: 'asc' } }),
    prisma.savingsEntry.findMany({ where: { budgetYearId: basis.id }, include: entryInclude, orderBy: { createdAt: 'asc' } }),
    allocationYear
      ? prisma.householdIncomeAllocation.findMany({
          where: { budgetYearId: allocationYear.id },
          include: { job: { include: JOB_INCOME_INCLUDE } },
        })
      : [],
    // Only the caller's own jobs: whether other members share a job is theirs to tell
    household.members.some((m) => m.userId === userId)
      ? prisma.job.findMany({ where: { userId }, select: { id: true, name: true, startDate: true, endDate: true } })
      : [],
    isRunning && household.budgetModel === 'PAY_NO_PAY' ? loadYearObligations(basis.id, year) : undefined,
    isRunning && household.budgetModel === 'FORWARD_LOOKING' ? loadSetAside(basis.id) : undefined,
  ])

  const describe = (y: (typeof years)[number]) => ({ id: y.id, year: y.year, status: y.status, simulationName: y.simulationName })
  const allocatedJobIds = new Set(allocations.map((a) => a.jobId))
  const firstMonth = isCurrentYear ? now.getMonth() + 1 : 1
  // The current month as the dashboard shows it, also when its transfer was paid before an expense changed
  const shownNow = new Map(expenses.map((e) => [e.id, e.forwardMonthlyEquivalent]))

  return {
    forecast: {
      basis: describe(basis),
      allocationYear: allocationYear ? describe(allocationYear) : null,
      unallocatedJobs: findUnallocatedJobs(myJobs, allocatedJobIds, year, firstMonth).map((j) => ({ id: j.id, name: j.name })),
      ...buildForecast({
        year,
        firstMonth,
        budgetModel: household.budgetModel,
        members: household.members.map((m) => ({ userId: m.userId, name: m.user.name })),
        allocations: allocations.map((a) => ({ job: a.job, userId: a.job.userId, allocationPct: a.allocationPct })),
        expenses: year > basis.year ? linesForLaterYear(expenses) : expenses,
        savings,
        obligations,
        setAside: setAside && ((id, month) => (month === firstMonth ? shownNow.get(id) : null) ?? setAside(id, month)),
      }),
    },
  }
}

/** The first month after this one in which income or an expense changes, this year or next. */
export async function findNextChange(householdId: string, userId: string, now: Date = new Date()) {
  for (const year of [now.getFullYear(), now.getFullYear() + 1]) {
    const { forecast } = await loadForecast({ householdId, userId, year }, now)
    if (!forecast) return null
    const isComing = (c: { month: number }) => year > now.getFullYear() || c.month > now.getMonth() + 1
    const income = forecast.changes.filter(isComing)
    const expenses = forecast.expenseChanges.filter(isComing)
    if (income.length + expenses.length === 0) continue
    const month = Math.min(...[...income, ...expenses].map((c) => c.month))
    return {
      year,
      month,
      changes: income.filter((c) => c.month === month),
      expenseChanges: expenses.filter((c) => c.month === month),
    }
  }
  return null
}
