// What stays possible around New Year: the budget year that just closed is read-only, but its
// payments can still be settled for a while, and a missing next budget is flagged in December.
import type { BudgetStatus, Prisma } from '@prisma/client'
import { prisma, notDeleted } from './prisma'
import { isListable } from './occurrences'

/** How many months into the new year last year's payments can still be marked paid (to 31 March). */
export const LATE_PAYMENT_MONTHS = 3

/**
 * Whether payments (occurrences and transfers) of a budget year can still be marked. True for
 * every year that isn't retired, and for last calendar year's retired year until 31 March.
 * Amounts, entries and income of a retired year stay read-only throughout.
 */
export function paymentsOpen(budgetYear: { status: BudgetStatus; year: number }, now: Date = new Date()): boolean {
  if (budgetYear.status !== 'RETIRED') return true
  return budgetYear.year === now.getFullYear() - 1 && now.getMonth() < LATE_PAYMENT_MONTHS
}

/**
 * The budget each household used last year: of its retired budgets for that year, the one retired
 * last. A budget replaced by a promoted simulation was retired earlier and is not it.
 */
export function pickLastRetired<T extends { householdId: string; updatedAt: Date }>(years: T[]): T[] {
  const latest = new Map<string, T>()
  for (const y of years) {
    const best = latest.get(y.householdId)
    if (!best || y.updatedAt.getTime() > best.updatedAt.getTime()) latest.set(y.householdId, y)
  }
  return [...latest.values()]
}

/** Prisma filter for the budget years whose payments are followed up: ACTIVE, and last year's while open. */
export async function followedYearsWhere(now: Date = new Date()): Promise<Prisma.BudgetYearWhereInput> {
  const lastYear = { status: 'RETIRED' as const, year: now.getFullYear() - 1 }
  if (!paymentsOpen(lastYear, now)) return { status: 'ACTIVE' }
  const retired = await prisma.budgetYear.findMany({ where: lastYear, select: { id: true, householdId: true, updatedAt: true } })
  return { OR: [{ status: 'ACTIVE' }, { id: { in: pickLastRetired(retired).map((y) => y.id) } }] }
}

/**
 * The calendar year whose budget should exist by now but doesn't: the current year for a
 * household that budgeted before, or in December next year. Null when nothing is missing.
 * `years` are the household's regular (non-simulation) budget years.
 */
export function missingBudgetYear(years: { year: number; status: BudgetStatus }[], now: Date = new Date()): number | null {
  const current = now.getFullYear()
  const isLive = (year: number) => years.some((y) => y.year === year && y.status !== 'RETIRED')
  if (!isLive(current)) return years.some((y) => y.year < current) ? current : null
  return now.getMonth() === 11 && !isLive(current + 1) ? current + 1 : null
}

/** Last year's budget when it still has unpaid manual payments that can be marked, else null. */
export async function findOpenPreviousYear(householdId: string, now: Date = new Date()): Promise<{ id: string; year: number } | null> {
  const previous = await prisma.budgetYear.findFirst({
    where: { householdId, status: 'RETIRED', year: now.getFullYear() - 1 },
    orderBy: { updatedAt: 'desc' }, // the one retired last, see pickLastRetired
    select: { id: true, year: true, status: true, household: { select: { transferPaymentMethod: true } } },
  })
  if (!previous || !paymentsOpen(previous, now)) return null

  const pending = { year: previous.year, status: 'PENDING' as const }
  const manual = { budgetYearId: previous.id, paymentMethod: 'MANUAL' as const, ...notDeleted }
  const [expenses, savings, transfers] = await Promise.all([
    prisma.expenseOccurrence.findMany({ where: { ...pending, expense: manual } }),
    prisma.savingsOccurrence.findMany({ where: { ...pending, savingsEntry: manual } }),
    previous.household.transferPaymentMethod === 'MANUAL'
      ? prisma.budgetTransfer.count({ where: { budgetYearId: previous.id, ...pending } })
      : 0,
  ])
  const open = transfers > 0 || expenses.some(isListable) || savings.some(isListable)
  return open ? { id: previous.id, year: previous.year } : null
}
