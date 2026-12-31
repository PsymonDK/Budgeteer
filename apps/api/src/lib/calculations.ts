import { Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'

export function calcMonthlyEquivalent(amount: Decimal, frequency: Frequency): Decimal {
  const a = new Decimal(amount.toString())
  switch (frequency) {
    case 'WEEKLY':      return a.mul(52).div(12)
    case 'FORTNIGHTLY': return a.mul(26).div(12)
    case 'MONTHLY':     return a
    case 'QUARTERLY':   return a.div(3)
    case 'BIANNUAL':    return a.div(6)
    case 'ANNUAL':      return a.div(12)
  }
}

/**
 * Returns the number of active months an expense covers within a year.
 * If neither bound is set, returns 12.
 */
export function activeMonthCount(startMonth: number | null, endMonth: number | null): number {
  const start = startMonth ?? 1
  const end = endMonth ?? 12
  return Math.max(0, end - start + 1)
}

/**
 * The months (1-12) an expense is paid in: every active month, or for lump sums the quarter ends
 * (QUARTERLY), June and December (BIANNUAL) or the last active month (ANNUAL).
 */
export function paymentMonths(frequency: Frequency, startMonth: number | null, endMonth: number | null): number[] {
  const start = startMonth ?? 1
  const end = endMonth ?? 12
  if (frequency === 'ANNUAL') return [end]
  const every = frequency === 'QUARTERLY' ? 3 : frequency === 'BIANNUAL' ? 6 : 1
  return Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => m % every === 0 && m >= start && m <= end)
}

/**
 * What an expense costs per active month. Worked out from the amount when it is given: the
 * stored average is rounded, so 332 in one month would come back as 332.04.
 */
export function calcMonthlyWhenActive(expense: {
  monthlyEquivalent: Decimal
  startMonth: number | null
  endMonth: number | null
  amount?: Decimal
  frequency?: Frequency
  rateUsed?: Decimal | null
}): Decimal {
  const { monthlyEquivalent, startMonth, endMonth, amount, frequency, rateUsed } = expense
  const months = activeMonthCount(startMonth, endMonth)
  if (months === 12) return new Decimal(monthlyEquivalent.toString())
  if (months === 0) return new Decimal(0)
  const average = amount && frequency
    ? calcMonthlyInBase(amount, rateUsed ?? 1, frequency, startMonth, endMonth)
    : new Decimal(monthlyEquivalent.toString())
  return average.mul(12).div(months).toDecimalPlaces(2)
}

/**
 * What a forward-looking household sets aside for one expense in `currentMonth`: its cost over
 * the rest of the year, spread evenly over the months left.
 */
export function calcForwardShare(
  e: { monthlyEquivalent: Decimal; startMonth: number | null; endMonth: number | null },
  currentMonth: number, // 1-12
): Decimal {
  const remainingMonths = 13 - currentMonth
  const start = Math.max(e.startMonth ?? 1, currentMonth)
  const end = e.endMonth ?? 12
  if (remainingMonths <= 0 || start > end) return new Decimal(0) // the year or the expense has ended
  const monthlyWhenActive = new Decimal(e.monthlyEquivalent.toString()).mul(12).div(activeMonthCount(e.startMonth, e.endMonth))
  return monthlyWhenActive.mul(end - start + 1).div(remainingMonths)
}

/**
 * Calculates the recommended transfer amount for remaining months of the year.
 * Only counts expenses that are still active in currentMonth or later.
 * No deficit carry-over from past months — purely forward-looking.
 * Formula: sum(monthlyWhenActive × activeRemainingMonths) / (13 - currentMonth)
 */
export function calcForwardMonthlyNeed(
  expenses: { monthlyEquivalent: Decimal; startMonth: number | null; endMonth: number | null }[],
  currentMonth: number, // 1-12
): Decimal {
  return expenses.reduce((sum, e) => sum.add(calcForwardShare(e, currentMonth)), new Decimal(0))
}

/**
 * Returns the scheduled amount due for a single occurrence of an expense in a given month.
 * Returns null if the expense is not active in that month (outside startMonth/endMonth).
 */
export function calcOccurrenceScheduledAmount(
  expense: Parameters<typeof calcMonthlyWhenActive>[0],
  month: number,
): Decimal | null {
  const start = expense.startMonth ?? 1
  const end = expense.endMonth ?? 12
  if (month < start || month > end) return null
  return calcMonthlyWhenActive(expense)
}

export function deriveBudgetStatus(year: number): 'ACTIVE' | 'FUTURE' | 'RETIRED' {
  const current = new Date().getFullYear()
  if (year < current) return 'RETIRED'
  if (year === current) return 'ACTIVE'
  return 'FUTURE'
}

/**
 * The stored monthlyEquivalent in base currency: what is paid in the year (amount × rate,
 * in the months it is active) divided by 12. Used on save and by the daily FX sync so both
 * always agree.
 */
export function calcMonthlyInBase(
  amount: Decimal | number | string,
  rate: Decimal | number | string,
  frequency: Frequency,
  startMonth: number | null = null,
  endMonth: number | null = null,
): Decimal {
  const inBase = new Decimal(amount.toString()).mul(new Decimal(rate.toString()))
  const payments = paymentMonths(frequency, startMonth, endMonth).length
  const isLumpSum = frequency === 'QUARTERLY' || frequency === 'BIANNUAL' || frequency === 'ANNUAL'
  return (isLumpSum ? inBase : calcMonthlyEquivalent(inBase, frequency)).mul(payments).div(12)
}

/**
 * The amount an expense falls due in each month of the year (index 0 = January),
 * or null when nothing is due. Recurring frequencies spread the per-active-month
 * amount over the active months; lump sums land on quarter ends (QUARTERLY), June
 * and December (BIANNUAL), or the last active month (ANNUAL), using the exact
 * base-currency occurrence amount so e.g. 1000/quarter doesn't show as 999.99.
 */
export function expenseMonthSchedule(expense: {
  frequency: Frequency
  startMonth: number | null
  endMonth: number | null
  monthlyEquivalent: Decimal
  amount: Decimal
  rateUsed: Decimal | null
}): (string | null)[] {
  const perOccurrence = new Decimal(expense.amount.toString())
    .mul(new Decimal(expense.rateUsed?.toString() ?? '1'))
    .toDecimalPlaces(2)
    .toFixed(2)

  const schedule: (string | null)[] = Array(12).fill(null)
  const isLumpSum = ['QUARTERLY', 'BIANNUAL', 'ANNUAL'].includes(expense.frequency)
  const due = isLumpSum ? perOccurrence : calcMonthlyWhenActive(expense).toFixed(2)
  for (const m of paymentMonths(expense.frequency, expense.startMonth, expense.endMonth)) schedule[m - 1] = due
  return schedule
}

/**
 * How net monthly income divides into expenses, savings and what's left (percent, one decimal).
 * Null without income. Surplus can be negative when expenses and savings exceed income.
 */
export function incomeSplitPct(income: number, expenses: number, savings: number): {
  expensesPct: string
  savingsPct: string
  surplusPct: string
} | null {
  if (!(income > 0)) return null
  const pct = (v: number) => ((v / income) * 100).toFixed(1)
  return { expensesPct: pct(expenses), savingsPct: pct(savings), surplusPct: pct(income - expenses - savings) }
}
