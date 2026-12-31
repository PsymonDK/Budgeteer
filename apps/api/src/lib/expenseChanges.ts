/**
 * Every month an expense of a budget starts, ends or changes price. A changed price is a new
 * line in the budget (see priceLines.ts), so a line that ends the month before another starts
 * is the same expense when they share a price group, or a name and category for lines that were
 * split by hand.
 */
import type { Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'

export interface ExpenseLine {
  label: string
  categoryId: string
  amount: Decimal
  frequency: Frequency
  rateUsed: Decimal | null
  startMonth: number | null
  endMonth: number | null
  priceGroupId: string | null
  isOneMonthPrice: boolean
}

/** DETAILS: the price stays, but something else does not, such as the account or who pays. */
export type ExpenseChangeType = 'START' | 'END' | 'PRICE' | 'ONE_MONTH_PRICE' | 'ONE_MONTH_PRICE_END' | 'DETAILS'

export interface ExpenseChange {
  month: number
  label: string
  type: ExpenseChangeType
  /** Per payment, in base currency. Null before the expense starts and after it ends */
  before: { amount: string; frequency: Frequency } | null
  after: { amount: string; frequency: Frequency } | null
}

const price = (line: ExpenseLine) => ({
  amount: new Decimal(line.amount.toString()).mul((line.rateUsed ?? 1).toString()).toFixed(2),
  frequency: line.frequency,
})

const sameName = (a: ExpenseLine, b: ExpenseLine) =>
  a.categoryId === b.categoryId && a.label.trim().toLowerCase() === b.label.trim().toLowerCase()

export function findExpenseChanges(lines: ExpenseLine[]): ExpenseChange[] {
  const changes: ExpenseChange[] = []
  for (let month = 2; month <= 12; month++) {
    const ending = lines.filter((l) => l.endMonth === month - 1)
    const starting = lines.filter((l) => l.startMonth === month)

    const take = (match: (line: ExpenseLine) => boolean) => {
      const i = ending.findIndex(match)
      return i < 0 ? null : ending.splice(i, 1)[0]
    }
    // Linked lines first, so a namesake split by hand can't take their place
    const pairs = new Map(starting.map((l) => [l, l.priceGroupId ? take((e) => e.priceGroupId === l.priceGroupId) : null]))
    for (const [line, previous] of pairs) {
      const before = previous ?? take((e) => sameName(e, line))
      const [from, to] = [before && price(before), price(line)]
      const type = !from ? 'START'
        : from.amount === to.amount && from.frequency === to.frequency ? 'DETAILS'
        : line.isOneMonthPrice ? 'ONE_MONTH_PRICE'
        : before?.isOneMonthPrice ? 'ONE_MONTH_PRICE_END' : 'PRICE'
      changes.push({ month, label: line.label, type, before: from, after: to })
    }
    for (const line of ending) changes.push({ month, label: line.label, type: 'END', before: price(line), after: null })
  }
  return changes
}
