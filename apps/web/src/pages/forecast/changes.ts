import { FREQ_LABELS } from '../../lib/constants'
import type { ExpenseChange, IncomeChange } from './types'

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const INCOME_LABEL: Record<IncomeChange['type'], string> = {
  JOB_START: 'starts',
  JOB_END: 'has ended',
  SALARY_CHANGE: 'salary changes',
  OVERRIDE: 'one-month pay',
  OVERRIDE_END: 'back to regular salary',
}

const EXPENSE_LABEL: Record<ExpenseChange['type'], string> = {
  START: 'starts',
  END: 'has ended',
  PRICE: 'new price',
  ONE_MONTH_PRICE: 'price for this month only',
  ONE_MONTH_PRICE_END: 'back to regular price',
  DETAILS: 'same price, other details',
}

type Fmt = (v: number | string, suffix?: string) => string

export interface ChangeLine { title: string; detail: string }

const incomeLine = (c: IncomeChange, fmt: Fmt): ChangeLine => ({
  title: `${c.memberName}: ${c.jobName} ${INCOME_LABEL[c.type]}`,
  detail: `${fmt(c.grossBefore)} → ${fmt(c.grossAfter)} gross`,
})

function expenseLine({ label, type, before, after }: ExpenseChange, fmt: Fmt): ChangeLine {
  const price = (p: NonNullable<ExpenseChange['before']>) => `${fmt(p.amount)} ${(FREQ_LABELS[p.frequency] ?? p.frequency).toLowerCase()}`
  const detail = before && after && type !== 'DETAILS'
    ? before.frequency === after.frequency ? `${fmt(before.amount)} → ${price(after)}` : `${price(before)} → ${price(after)}`
    : price((after ?? before)!)
  return { title: `${label}: ${EXPENSE_LABEL[type]}`, detail }
}

/** The income and expense changes of one month, as text. */
export function changeLines(source: { changes: IncomeChange[]; expenseChanges: ExpenseChange[] }, month: number, fmt: Fmt): ChangeLine[] {
  return [
    ...source.changes.filter((c) => c.month === month).map((c) => incomeLine(c, fmt)),
    ...source.expenseChanges.filter((c) => c.month === month).map((c) => expenseLine(c, fmt)),
  ]
}
