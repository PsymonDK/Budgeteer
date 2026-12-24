/**
 * An expense whose price changes is several lines in the budget: the old line ends and a new
 * one starts, so the history stays visible. Lines that are one expense share a `priceGroupId`,
 * which is what tells a later year to use only the latest price.
 */
import type { BudgetStatus, Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import { prisma, includingTrashed } from './prisma'
import { calcMonthlyInBase, paymentMonths } from './calculations'
import { recalculateTransfer } from './budgetTransfer'

interface MonthRange { startMonth: number | null; endMonth: number | null }

export interface PriceChange {
  amount: number
  /** The month whose payment has the new price */
  month: number
  /** Only that month's payment, instead of from then on */
  oneMonth: boolean
}

export interface PriceLine extends MonthRange {
  amount: Decimal
  isOneMonthPrice: boolean
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthName = (month: number) => MONTHS[month - 1]

// A quarterly or half-yearly payment is for the months before it too. Lines change between
// two such periods, so that each month's share of the payment stays right.
const MONTHS_PER_PAYMENT: Partial<Record<Frequency, number>> = { QUARTERLY: 3, BIANNUAL: 6 }

/**
 * The lines an expense line becomes with a new price: the first is the line itself, the others
 * are new. Returns why not when the price can't be used.
 */
export function planPriceLines(
  line: MonthRange & { amount: Decimal; frequency: Frequency; isOneMonthPrice: boolean },
  { amount, month, oneMonth }: PriceChange,
): { lines: PriceLine[] } | { error: string } {
  if (line.frequency === 'ANNUAL') return { error: 'This is paid once a year, so it has one price. Change its amount instead.' }
  const price = new Decimal(amount)
  if (price.eq(line.amount)) return { error: 'This is already the price' }

  const start = line.startMonth ?? 1
  const end = line.endMonth ?? 12
  if (month < start || month > end) return { error: `This line only counts from ${monthName(start)} to ${monthName(end)}. Change the line that counts in ${monthName(month)}.` }
  const months = paymentMonths(line.frequency, line.startMonth, line.endMonth)
  const paid = oneMonth ? months.find((m) => m === month) : months.find((m) => m >= month)
  if (paid === undefined) return { error: `Nothing is paid ${oneMonth ? 'in' : 'from'} ${monthName(month)}${oneMonth ? '' : ' on'}. This line is paid in: ${months.map(monthName).join(', ') || 'no month'}.` }

  const isFirst = paid === months[0]
  const isLast = !oneMonth || paid === months[months.length - 1]
  const from = isFirst ? line.startMonth : paid - (MONTHS_PER_PAYMENT[line.frequency] ?? 1) + 1
  const kept = { amount: line.amount, isOneMonthPrice: line.isOneMonthPrice }

  const before = isFirst ? [] : [{ ...kept, startMonth: line.startMonth, endMonth: from! - 1 }]
  const after = isLast ? [] : [{ ...kept, startMonth: paid + 1, endMonth: line.endMonth }]
  const isWhole = isFirst && isLast
  const changed = { amount: price, isOneMonthPrice: isWhole ? line.isOneMonthPrice : oneMonth, startMonth: from, endMonth: isLast ? line.endMonth : paid }
  // The line itself keeps its price wherever it still has months
  return { lines: [...before, ...after.slice(0, isFirst ? 1 : 0), changed, ...after.slice(isFirst ? 1 : 0)] }
}

type GroupedLine = MonthRange & {
  amount: Decimal
  frequency: Frequency
  rateUsed: Decimal | null
  monthlyEquivalent: Decimal
  priceGroupId: string | null
  isOneMonthPrice: boolean
}

/**
 * The expenses as they go on in a later year: of lines that are one expense, only the latest
 * price, for all the months they cover together. Prices for one month are left out.
 */
export function linesForLaterYear<T extends GroupedLine>(lines: T[]): T[] {
  const groups = new Map<string | T, T[]>()
  for (const line of lines) {
    const key = line.priceGroupId ?? line
    groups.set(key, [...(groups.get(key) ?? []), line])
  }
  return [...groups.values()].map((group) => {
    const regular = group.filter((l) => !l.isOneMonthPrice)
    const latest = (regular.length > 0 ? regular : group).reduce((a, b) => ((b.startMonth ?? 1) > (a.startMonth ?? 1) ? b : a))
    const start = Math.min(...group.map((l) => l.startMonth ?? 1))
    const end = Math.max(...group.map((l) => l.endMonth ?? 12))
    const range = { startMonth: start === 1 ? null : start, endMonth: end === 12 ? null : end }
    if (group.length === 1) return latest
    return {
      ...latest,
      ...range,
      priceGroupId: null,
      isOneMonthPrice: false,
      monthlyEquivalent: calcMonthlyInBase(latest.amount, latest.rateUsed ?? 1, latest.frequency, range.startMonth, range.endMonth).toDecimalPlaces(2),
    }
  })
}

/**
 * Before 0.64.0 a quarterly, half-yearly or yearly expense with a first or last month was
 * averaged by its number of months instead of its payments, so a yearly 1200 ending in October
 * counted as 83.33 a month instead of 100. Corrects what is stored, also in the trash. Runs at
 * startup, and changes nothing once the averages are right. Retired years stay as they are.
 */
export async function correctStoredAverages(): Promise<number> {
  const expenses = await prisma.expense.findMany({
    where: {
      ...includingTrashed,
      frequency: { in: ['QUARTERLY', 'BIANNUAL', 'ANNUAL'] },
      OR: [{ startMonth: { not: null } }, { endMonth: { not: null } }],
      budgetYear: { status: { in: ['ACTIVE', 'FUTURE', 'SIMULATION'] as BudgetStatus[] } },
    },
  })
  const budgetYearIds = new Set<string>()
  let corrected = 0
  for (const e of expenses) {
    if (e.currencyCode && !e.rateUsed) continue
    const monthlyEquivalent = calcMonthlyInBase(e.amount, e.rateUsed ?? 1, e.frequency, e.startMonth, e.endMonth).toDecimalPlaces(2)
    if (monthlyEquivalent.sub(e.monthlyEquivalent).abs().lte('0.01')) continue
    await prisma.expense.update({ where: { id: e.id }, data: { monthlyEquivalent } })
    budgetYearIds.add(e.budgetYearId)
    corrected++
  }
  for (const id of budgetYearIds) await recalculateTransfer(id)
  return corrected
}
