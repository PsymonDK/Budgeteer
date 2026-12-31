/**
 * Month-by-month forecast of a calendar year, or the rest of one, for one household.
 *
 * Where a budget year's dashboard uses one salary for the whole year, the
 * forecast works out every month on its own, so a raise, a new job or a planned
 * payslip moves the income shares from the month it applies. Nothing is stored.
 *
 * The rules match the dashboard's: shares follow allocated gross income, bonuses
 * count as a yearly average (amount / 12), and expenses follow the household's
 * budget model, so a month shows what the dashboard's Monthly obligations will be when
 * that month comes. Only current members count, since the forecast looks ahead.
 */
import { Decimal } from '@prisma/client/runtime/client'
import type { ObligationLookup } from './budgetTransfer'
import { activeMonthCount, calcOccurrenceScheduledAmount } from './calculations'
import { findExpenseChanges, type ExpenseLine } from './expenseChanges'
import { computeIncomeShares, formatSharePct, splitByShares } from './incomeShare'
import {
  bonusMonthlyAverageForYear, isJobActiveInMonth, salaryForMonth, type JobIncomeData, type SalarySource,
} from './jobIncome'
import { partitionByOwnership, resolveEffectiveAmount } from './ownership'
import { buildTransferBreakdown } from './transferBreakdown'
import { pickDefaultBudgetYear } from './budgetYearSelection'

const ZERO = new Decimal(0)
const HUNDRED = new Decimal(100)

export type BudgetModel = 'AVERAGE' | 'FORWARD_LOOKING' | 'PAY_NO_PAY'

export interface ForecastJob extends JobIncomeData {
  name: string
}

export interface ForecastAllocation {
  job: ForecastJob
  userId: string
  allocationPct: Decimal
}

export interface ForecastEntry {
  id: string
  monthlyEquivalent: Decimal
  ownership: string
  ownedByUserId: string | null
  customSplits: { userId: string; pct: Decimal }[]
  account: { id: string; name: string; type: string } | null
}

export interface ForecastExpense extends ForecastEntry, ExpenseLine {
  category: { id: string; name: string; icon: string | null }
}

export interface ForecastInput {
  year: number
  /** The first month to show: the current one in the current year, else January */
  firstMonth?: number
  budgetModel: BudgetModel
  members: { userId: string; name: string }[]
  allocations: ForecastAllocation[]
  expenses: ForecastExpense[]
  savings: ForecastEntry[]
  /** Pay/No-pay: what the running budget already keeps as due per month, with unpaid amounts carried over */
  obligations?: (month: number) => ObligationLookup
  /** Forward-looking: what the running budget plans to set aside per expense and month */
  setAside?: (expenseId: string, month: number) => Decimal | undefined
}

/** Why a job's income differs from the month before. */
export type IncomeChangeType = 'JOB_START' | 'JOB_END' | 'SALARY_CHANGE' | 'OVERRIDE' | 'OVERRIDE_END'

// ── Basis ─────────────────────────────────────────────────────────────────────

export interface BasisCandidate {
  id: string
  year: number
  status: string
  entryCount: number
}

/**
 * The budget year whose expenses and savings the forecast uses: the year's own
 * regular budget once it has entries, else the default (current) budget, else the
 * newest retired one. Null when the household has no regular budget year.
 */
export function pickForecastBasis<T extends BasisCandidate>(years: T[], year: number): T | null {
  const own = years.find((y) => y.year === year && (y.status === 'FUTURE' || y.status === 'ACTIVE') && y.entryCount > 0)
  if (own) return own
  return (
    pickDefaultBudgetYear(years.filter((y) => y.entryCount > 0)) ??
    pickDefaultBudgetYear(years) ??
    years.filter((y) => y.status === 'RETIRED').sort((a, b) => b.year - a.year)[0] ??
    null
  )
}

/**
 * The budget year whose income allocations apply: the basis when it has any
 * (a year created empty, or copied before 0.60.0, has none), else the default year, else the
 * newest year that has some.
 */
export function pickAllocationYear<T extends { id: string; year: number; status: string; allocationCount: number }>(
  years: T[],
  basisId: string,
): T | null {
  const withAllocations = years.filter((y) => y.allocationCount > 0)
  return (
    withAllocations.find((y) => y.id === basisId) ??
    pickDefaultBudgetYear(withAllocations) ??
    [...withAllocations].sort((a, b) => b.year - a.year)[0] ??
    null
  )
}

const monthsFrom = (first: number) => Array.from({ length: 13 - first }, (_, i) => first + i)

/** Jobs that earn in the year but have no allocation, so the forecast can't count them. */
export function findUnallocatedJobs<J extends { id: string; startDate: Date; endDate: Date | null }>(
  jobs: J[],
  allocatedJobIds: Set<string>,
  year: number,
  firstMonth = 1,
): J[] {
  return jobs.filter(
    (job) => !allocatedJobIds.has(job.id) && monthsFrom(firstMonth).some((m) => isJobActiveInMonth(job, year, m)),
  )
}

// ── Monthly amounts ───────────────────────────────────────────────────────────

/**
 * What a household sets aside for an expense in a month. Average households set aside the same
 * yearly average every month, and so do Forward-looking ones over a whole year; their running
 * budget has a plan that counts what was already set aside. Pay/No-pay ones pay it only in its active months.
 */
function expenseInMonth(expense: ForecastExpense, month: number, { budgetModel, obligations, setAside }: ForecastInput): number {
  if (budgetModel !== 'PAY_NO_PAY') return Number((setAside?.(expense.id, month) ?? expense.monthlyEquivalent).toString())
  const due = obligations?.(month)('expense', expense.id)
  if (due) return resolveEffectiveAmount(expense, budgetModel, due)
  if (activeMonthCount(expense.startMonth, expense.endMonth) === 0) return 0
  return calcOccurrenceScheduledAmount(expense, month)?.toNumber() ?? 0
}

/** Savings are the same every month, apart from what Pay/No-pay carries over. */
const savingsInMonth = (entry: ForecastEntry, month: number, { budgetModel, obligations }: ForecastInput): number =>
  resolveEffectiveAmount(entry, budgetModel, obligations?.(month)('savings', entry.id))

function previousMonth(year: number, month: number): [number, number] {
  return month === 1 ? [year - 1, 12] : [year, month - 1]
}

function changeType(before: SalarySource, after: SalarySource): IncomeChangeType {
  if (after === 'inactive') return 'JOB_END'
  if (before === 'inactive') return 'JOB_START'
  if (after === 'override') return 'OVERRIDE'
  if (before === 'override') return 'OVERRIDE_END'
  return 'SALARY_CHANGE'
}

// ── Forecast ──────────────────────────────────────────────────────────────────

const cents = (v: Decimal | number) => new Decimal(v.toString()).toDecimalPlaces(2)
const sum = <T>(items: T[], of: (item: T) => Decimal) => items.reduce((s, i) => s.plus(of(i)), ZERO)

function forecastMonth(input: ForecastInput, allocations: ForecastAllocation[], month: number) {
  const { year, members } = input
  const gross = new Map<string, Decimal>()
  const net = new Map<string, Decimal>()
  for (const { job, userId, allocationPct } of allocations) {
    const pct = new Decimal(allocationPct.toString()).div(HUNDRED)
    const salary = salaryForMonth(job, year, month)
    const bonus = bonusMonthlyAverageForYear(job, year)
    gross.set(userId, (gross.get(userId) ?? ZERO).plus(salary.gross.plus(bonus.gross).mul(pct)))
    net.set(userId, (net.get(userId) ?? ZERO).plus(salary.net.plus(bonus.net).mul(pct)))
  }

  const memberIds = members.map((m) => m.userId)
  const shares = computeIncomeShares(memberIds, gross)
  const expenseItems = input.expenses.map((e) => ({ ...e, amount: expenseInMonth(e, month, input) }))
  const savingsItems = input.savings.map((s) => ({ ...s, amount: savingsInMonth(s, month, input) }))
  const expenses = partitionByOwnership(expenseItems, (e) => e.amount)
  const savings = partitionByOwnership(savingsItems, (s) => s.amount)
  const sharedExpenses = splitByShares(expenses.shared, shares)
  const sharedSavings = splitByShares(savings.shared, shares)

  // The same split per account as Monthly obligations, so what a member pays is what they transfer
  const breakdown = buildTransferBreakdown(
    [...expenseItems, ...savingsItems],
    members,
    new Map([...shares].map(([id, share]) => [id, share.toNumber()])),
  )

  const memberRows = members.map(({ userId }, i) => {
    const ownExpenses = cents(expenses.individual.get(userId) ?? 0).plus(cents(expenses.custom.get(userId) ?? 0))
    const ownSavings = cents(savings.individual.get(userId) ?? 0).plus(cents(savings.custom.get(userId) ?? 0))
    const shared = sharedExpenses.get(userId) ?? ZERO
    const savingsOwed = (sharedSavings.get(userId) ?? ZERO).plus(ownSavings)
    const income = cents(net.get(userId) ?? ZERO)
    const totalOwed = new Decimal(breakdown.byMember[i].monthlyTotal)
    return {
      userId,
      share: shares.get(userId) ?? ZERO,
      incomeGross: cents(gross.get(userId) ?? ZERO),
      incomeNet: income,
      sharedExpenses: shared,
      ownExpenses,
      savings: savingsOwed,
      totalOwed,
      left: income.minus(totalOwed),
      transfers: breakdown.byMember[i].byAccount.filter((a) => a.monthlyAmount !== 0),
    }
  })

  const totalExpenses = cents(sum(expenseItems, (e) => new Decimal(e.amount)))
  const totalSavings = cents(sum(savingsItems, (s) => new Decimal(s.amount)))
  const income = sum(memberRows, (m) => m.incomeNet)
  return {
    month,
    income,
    expenses: totalExpenses,
    savings: totalSavings,
    surplus: income.minus(totalExpenses).minus(totalSavings),
    // Nobody has allocated income this month, so shared items are split equally
    equalSplit: sum([...gross.values()], (v) => v).lte(0),
    members: memberRows,
    byCategory: sumByCategory(expenseItems),
  }
}

function sumByCategory(items: { amount: number; category: ForecastExpense['category'] }[]) {
  const totals = new Map<string, { category: ForecastExpense['category']; amount: Decimal }>()
  for (const { category, amount } of items) {
    totals.set(category.id, { category, amount: (totals.get(category.id)?.amount ?? ZERO).plus(amount) })
  }
  return [...totals.values()].filter((c) => !c.amount.isZero()).sort((a, b) => b.amount.comparedTo(a.amount))
}

/** Every month a job's allocated salary moves, January compared with the December before. */
function incomeChanges(input: ForecastInput, allocations: ForecastAllocation[]) {
  const names = new Map(input.members.map((m) => [m.userId, m.name]))
  const changes = []
  for (const month of monthsFrom(input.firstMonth ?? 1)) {
    for (const { job, userId, allocationPct } of allocations) {
      const pct = new Decimal(allocationPct.toString()).div(HUNDRED)
      const before = salaryForMonth(job, ...previousMonth(input.year, month))
      const after = salaryForMonth(job, input.year, month)
      const from = cents(before.gross.mul(pct))
      const to = cents(after.gross.mul(pct))
      if (from.eq(to)) continue
      changes.push({
        month,
        userId,
        memberName: names.get(userId)!,
        jobName: job.name,
        type: changeType(before.source, after.source),
        grossBefore: from.toFixed(2),
        grossAfter: to.toFixed(2),
      })
    }
  }
  return changes
}

/** The response body of GET /households/:id/forecast, without the basis. */
export function buildForecast(input: ForecastInput) {
  const memberIds = new Set(input.members.map((m) => m.userId))
  const allocations = input.allocations.filter((a) => memberIds.has(a.userId))
  const firstMonth = input.firstMonth ?? 1
  const months = monthsFrom(firstMonth).map((month) => forecastMonth(input, allocations, month))

  const totals = (of: (m: (typeof months)[number]) => Decimal) => {
    const year = sum(months, of)
    return { year: year.toFixed(2), monthlyAverage: year.div(months.length).toFixed(2) }
  }

  return {
    year: input.year,
    budgetModel: input.budgetModel,
    summary: {
      income: totals((m) => m.income),
      expenses: totals((m) => m.expenses),
      savings: totals((m) => m.savings),
      surplus: totals((m) => m.surplus),
    },
    members: input.members.map(({ userId, name }, i) => ({
      userId,
      name,
      income: totals((m) => m.members[i].incomeNet),
      sharedExpenses: totals((m) => m.members[i].sharedExpenses),
      totalOwed: totals((m) => m.members[i].totalOwed),
      left: totals((m) => m.members[i].left),
    })),
    months: months.map((m, i) => ({
      month: m.month,
      income: m.income.toFixed(2),
      expenses: m.expenses.toFixed(2),
      savings: m.savings.toFixed(2),
      surplus: m.surplus.toFixed(2),
      equalSplit: m.equalSplit,
      byCategory: m.byCategory.map(({ category, amount }) => ({
        categoryId: category.id, categoryName: category.name, categoryIcon: category.icon, amount: amount.toFixed(2),
      })),
      members: m.members.map((r, j) => ({
        userId: r.userId,
        sharePct: formatSharePct(r.share),
        incomeGross: r.incomeGross.toFixed(2),
        incomeNet: r.incomeNet.toFixed(2),
        sharedExpenses: r.sharedExpenses.toFixed(2),
        ownExpenses: r.ownExpenses.toFixed(2),
        savings: r.savings.toFixed(2),
        totalOwed: r.totalOwed.toFixed(2),
        // Compared with the month before; null in the first month shown
        payChange: i === 0 ? null : r.totalOwed.minus(months[i - 1].members[j].totalOwed).toFixed(2),
        left: r.left.toFixed(2),
        transfers: r.transfers.map((t) => ({ ...t, monthlyAmount: t.monthlyAmount.toFixed(2) })),
      })),
    })),
    changes: incomeChanges(input, allocations),
    expenseChanges: findExpenseChanges(input.expenses).filter((c) => c.month >= firstMonth),
  }
}
