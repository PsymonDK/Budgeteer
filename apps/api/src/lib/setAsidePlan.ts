/**
 * What a Forward-looking household sets aside for each expense in each month of the year, so
 * that the year's transfers add up to what the expenses cost.
 *
 * An expense counts from the month it was added: what it still costs from then on, minus what was
 * already set aside for it, spread evenly over the months whose transfer is still open. Pure;
 * budgetTransfer.ts loads and stores the plan (`ExpenseSetAside`).
 */
import type { BudgetModelType, Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import { calcForwardShare, calcOccurrenceScheduledAmount, expenseMonthSchedule } from './calculations'

export interface PlannedExpense {
  id: string
  createdAt: Date
  priceGroupId: string | null
  frequency: Frequency
  amount: Decimal
  rateUsed: Decimal | null
  startMonth: number | null
  endMonth: number | null
  monthlyEquivalent: Decimal
}

/** Amount per month (1-12) for one expense. */
export type MonthAmounts = Map<number, Decimal>

const ZERO = new Decimal(0)
const sum = (amounts: Iterable<Decimal>) => [...amounts].reduce((s, a) => s.add(a), ZERO)

/** The month of the budget year an expense was added in; January when it was there from the start. */
export function addedMonth(createdAt: Date, year: number): number {
  if (createdAt.getFullYear() < year) return 1
  return createdAt.getFullYear() > year ? 13 : createdAt.getMonth() + 1
}

/** What an expense costs in the year from a month on. */
const costFrom = (e: PlannedExpense, month: number) =>
  sum(expenseMonthSchedule(e).slice(month - 1).map((due) => new Decimal(due ?? 0)))

/**
 * The amount per open month for every expense. `setAside` holds the settled months, which are
 * never changed. Lines that are one expense with a new price share what was set aside for it.
 */
export function planForwardLooking(
  expenses: PlannedExpense[],
  setAside: Map<string, MonthAmounts>,
  openMonths: number[],
  year: number,
): Map<string, MonthAmounts> {
  const groups = new Map<string, PlannedExpense[]>()
  for (const e of expenses) {
    const key = e.priceGroupId ?? e.id
    groups.set(key, [...(groups.get(key) ?? []), e])
  }

  const plan = new Map<string, MonthAmounts>()
  for (const lines of groups.values()) {
    const added = Math.min(...lines.map((l) => addedMonth(l.createdAt, year)))
    const needs = lines.map((l) => costFrom(l, added).sub(sum(setAside.get(l.id)?.values() ?? [])))
    // A line with more set aside than it costs pays for the others; what is left over stays in the account
    const positive = sum(needs.filter((n) => n.gt(0)))
    const factor = positive.gt(0) ? Decimal.max(sum(needs), 0).div(positive) : ZERO

    lines.forEach((line, i) => {
      let left = Decimal.max(needs[i], 0).mul(factor)
      const months: MonthAmounts = new Map()
      openMonths.forEach((month, j) => {
        const amount = left.div(openMonths.length - j).toDecimalPlaces(2)
        months.set(month, amount)
        left = left.sub(amount)
      })
      plan.set(line.id, months)
    })
  }
  return plan
}

/** What the other models set aside: the average every month, or for Pay/No-pay the month's cost. */
export function plainSetAside(e: PlannedExpense, model: BudgetModelType, month: number): Decimal {
  if (model === 'PAY_NO_PAY') return calcOccurrenceScheduledAmount(e, month) ?? ZERO
  return new Decimal(e.monthlyEquivalent.toString())
}

/**
 * What was set aside for an expense in settled months that nothing is stored for. In a budget
 * from before this was stored (0.68.0 and older), a Forward-looking month was worked out as if
 * nothing had been set aside yet (`calcForwardShare`). A budget without transfers of its own, such
 * as a simulation that has just replaced the running one, takes over what an even spread gives.
 */
export function assumeSetAside(
  e: PlannedExpense,
  months: number[],
  { model, currentMonth, year, hadTransfers }: { model: BudgetModelType; currentMonth: number; year: number; hadTransfers: boolean },
): MonthAmounts {
  const added = addedMonth(e.createdAt, year)
  const amountFor = (month: number) => {
    if (model !== 'FORWARD_LOOKING') return plainSetAside(e, model, month)
    // A month paid ahead was planned in the current one
    if (hadTransfers) return calcForwardShare(e, Math.min(month, currentMonth))
    return costFrom(e, added).div(13 - added)
  }
  return new Map(months.filter((m) => m >= added).map((m) => [m, amountFor(m).toDecimalPlaces(2)]))
}
