import type { Decimal } from '@prisma/client/runtime/client'
import { toNum } from './decimal'

export interface ComparableExpense {
  id: string
  label: string
  categoryId: string
  category: { id: string; name: string; icon: string | null }
  amount: Decimal
  monthlyEquivalent: Decimal
  frequency: string
}

type Side = { id: string; amount: string; monthlyEquivalent: string; frequency: string }

export interface ExpenseComparisonRow {
  status: 'unchanged' | 'changed' | 'new' | 'removed'
  label: string
  category: { id: string; name: string; icon: string | null }
  frequency: string
  a: Side | null
  b: Side | null
  monthlyDelta: string
}

const side = (e: ComparableExpense): Side =>
  ({ id: e.id, amount: e.amount.toString(), monthlyEquivalent: e.monthlyEquivalent.toString(), frequency: e.frequency })

const sameAmount = (a: ComparableExpense, b: ComparableExpense) =>
  Math.abs(toNum(a.monthlyEquivalent) - toNum(b.monthlyEquivalent)) < 0.005

/**
 * Pairs the expenses of two budgets by name (ignoring case) and category. Several expenses can
 * share both, e.g. two loans called "Loan": each is paired with one of the other budget's, equal
 * amounts first, so every expense is on exactly one row and the rows add up to the totals.
 */
export function compareExpenses(expensesA: ComparableExpense[], expensesB: ComparableExpense[]): ExpenseComparisonRow[] {
  const key = (e: ComparableExpense) => `${e.label.toLowerCase()}::${e.categoryId}`
  const groups = new Map<string, { a: ComparableExpense[]; b: ComparableExpense[] }>()
  const groupOf = (e: ComparableExpense) => {
    const group = groups.get(key(e)) ?? { a: [], b: [] }
    groups.set(key(e), group)
    return group
  }
  for (const e of expensesA) groupOf(e).a.push(e)
  for (const e of expensesB) groupOf(e).b.push(e)

  const rows: ExpenseComparisonRow[] = []
  const add = (a: ComparableExpense | undefined, b: ComparableExpense | undefined) => {
    const any = (a ?? b)!
    const delta = (b ? toNum(b.monthlyEquivalent) : 0) - (a ? toNum(a.monthlyEquivalent) : 0)
    rows.push({
      status: a && b ? (sameAmount(a, b) ? 'unchanged' : 'changed') : b ? 'new' : 'removed',
      label: any.label,
      category: any.category,
      frequency: (b ?? any).frequency,
      a: a ? side(a) : null,
      b: b ? side(b) : null,
      monthlyDelta: delta.toFixed(2),
    })
  }

  for (const { a, b } of groups.values()) {
    const restB = [...b]
    const restA = a.filter((ea) => {
      const i = restB.findIndex((eb) => sameAmount(ea, eb))
      if (i === -1) return true
      add(ea, restB.splice(i, 1)[0])
      return false
    })
    for (let i = 0; i < Math.max(restA.length, restB.length); i++) add(restA[i], restB[i])
  }

  return rows.sort((x, y) => x.category.name.localeCompare(y.category.name) || x.label.localeCompare(y.label))
}
