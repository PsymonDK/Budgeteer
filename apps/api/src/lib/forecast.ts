/**
 * Month-by-month forecast of a calendar year for one household.
 *
 * Where a budget year's dashboard uses one salary for the whole year, the
 * forecast works out every month on its own, so a raise, a new job or a planned
 * payslip moves the income shares from the month it applies. Nothing is stored.
 *
 * The rules match the dashboard's: shares follow allocated gross income, bonuses
 * count as a yearly average (amount / 12), and expenses follow the household's
 * budget model. Only current members count, since the forecast looks ahead.
 */
import type { Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import { activeMonthCount, calcOccurrenceScheduledAmount } from './calculations'
import { computeIncomeShares, formatSharePct, splitByShares } from './incomeShare'
import {
  bonusMonthlyAverageForYear, isJobActiveInMonth, salaryForMonth, type JobIncomeData, type SalarySource,
} from './jobIncome'
import { partitionByOwnership } from './ownership'
import { pickDefaultBudgetYear } from './budgetYearSelection'

const ZERO = new Decimal(0)
const HUNDRED = new Decimal(100)
const TWELVE = new Decimal(12)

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
  monthlyEquivalent: Decimal
  startMonth?: number | null
  endMonth?: number | null
  amount?: Decimal
  frequency?: Frequency
  rateUsed?: Decimal | null
  ownership: string
  ownedByUserId: string | null
  customSplits: { userId: string; pct: Decimal }[]
}

export interface ForecastInput {
  year: number
  budgetModel: BudgetModel
  members: { userId: string; name: string }[]
  allocations: ForecastAllocation[]
  expenses: ForecastEntry[]
  savings: ForecastEntry[]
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

/** Jobs that earn in the year but have no allocation, so the forecast can't count them. */
export function findUnallocatedJobs<J extends { id: string; startDate: Date; endDate: Date | null }>(
  jobs: J[],
  allocatedJobIds: Set<string>,
  year: number,
): J[] {
  return jobs.filter(
    (job) => !allocatedJobIds.has(job.id) && Array.from({ length: 12 }, (_, i) => i + 1).some((m) => isJobActiveInMonth(job, year, m)),
  )
}

// ── Monthly amounts ───────────────────────────────────────────────────────────

/**
 * What an entry costs in a month. Pay/No-pay households pay an entry only in its
 * active months; the other models set aside the same yearly average every month.
 */
function amountInMonth(entry: ForecastEntry, month: number, budgetModel: BudgetModel): number {
  if (budgetModel !== 'PAY_NO_PAY') return Number(entry.monthlyEquivalent.toString())
  const bounds = { ...entry, startMonth: entry.startMonth ?? null, endMonth: entry.endMonth ?? null }
  if (activeMonthCount(bounds.startMonth, bounds.endMonth) === 0) return 0
  return calcOccurrenceScheduledAmount(bounds, month)?.toNumber() ?? 0
}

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
  const { year, budgetModel, members } = input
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
  const expenses = partitionByOwnership(input.expenses, (e) => amountInMonth(e, month, budgetModel))
  const savings = partitionByOwnership(input.savings, (s) => amountInMonth(s, month, budgetModel))
  const sharedExpenses = splitByShares(expenses.shared, shares)
  const sharedSavings = splitByShares(savings.shared, shares)

  const memberRows = members.map(({ userId }) => {
    const ownExpenses = cents(expenses.individual.get(userId) ?? 0).plus(cents(expenses.custom.get(userId) ?? 0))
    const ownSavings = cents(savings.individual.get(userId) ?? 0).plus(cents(savings.custom.get(userId) ?? 0))
    const shared = sharedExpenses.get(userId) ?? ZERO
    const savingsOwed = (sharedSavings.get(userId) ?? ZERO).plus(ownSavings)
    const income = cents(net.get(userId) ?? ZERO)
    const totalOwed = shared.plus(ownExpenses).plus(savingsOwed)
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
    }
  })

  const totalExpenses = cents(sum(input.expenses, (e) => new Decimal(amountInMonth(e, month, budgetModel))))
  const totalSavings = cents(sum(input.savings, (s) => new Decimal(amountInMonth(s, month, budgetModel))))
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
  }
}

/** Every month a job's allocated salary moves, January compared with the December before. */
function incomeChanges(input: ForecastInput, allocations: ForecastAllocation[]) {
  const names = new Map(input.members.map((m) => [m.userId, m.name]))
  const changes = []
  for (let month = 1; month <= 12; month++) {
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
  const months = Array.from({ length: 12 }, (_, i) => forecastMonth(input, allocations, i + 1))

  const totals = (of: (m: (typeof months)[number]) => Decimal) => {
    const year = sum(months, of)
    return { year: year.toFixed(2), monthlyAverage: year.div(TWELVE).toFixed(2) }
  }

  return {
    year: input.year,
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
    months: months.map((m) => ({
      month: m.month,
      income: m.income.toFixed(2),
      expenses: m.expenses.toFixed(2),
      savings: m.savings.toFixed(2),
      surplus: m.surplus.toFixed(2),
      equalSplit: m.equalSplit,
      members: m.members.map((r) => ({
        userId: r.userId,
        sharePct: formatSharePct(r.share),
        incomeGross: r.incomeGross.toFixed(2),
        incomeNet: r.incomeNet.toFixed(2),
        sharedExpenses: r.sharedExpenses.toFixed(2),
        ownExpenses: r.ownExpenses.toFixed(2),
        savings: r.savings.toFixed(2),
        totalOwed: r.totalOwed.toFixed(2),
        left: r.left.toFixed(2),
      })),
    })),
    changes: incomeChanges(input, allocations),
  }
}
