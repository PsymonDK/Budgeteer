import { describe, it, expect } from 'vitest'
import type { Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import { calcMonthlyInBase } from './calculations'
import { addedMonth, assumeSetAside, planForwardLooking, type MonthAmounts, type PlannedExpense } from './setAsidePlan'

const YEAR = 2027
const expense = (amount: number, startMonth: number | null, endMonth: number | null, extra: { added?: number; frequency?: Frequency; id?: string; group?: string } = {}): PlannedExpense => {
  const frequency = extra.frequency ?? 'MONTHLY'
  return {
    id: extra.id ?? 'e', priceGroupId: extra.group ?? null, frequency, amount: new Decimal(amount), rateUsed: null, startMonth, endMonth,
    createdAt: new Date(YEAR, (extra.added ?? 1) - 1, 5),
    monthlyEquivalent: calcMonthlyInBase(amount, 1, frequency, startMonth, endMonth).toDecimalPlaces(2),
  }
}
const from = (month: number) => Array.from({ length: 13 - month }, (_, i) => month + i)
const amounts = (months: [number, number][]): MonthAmounts => new Map(months.map(([m, a]) => [m, new Decimal(a)]))
const months = (plan: Map<string, MonthAmounts>, id = 'e') => [...plan.get(id)!.values()].map((a) => a.toNumber())
const total = (values: number[]) => Math.round(values.reduce((s, v) => s + v, 0) * 100) / 100

/** Steps through the year, planning again each month from what the months before set aside. */
function stepThrough(e: PlannedExpense, first: number) {
  const done: MonthAmounts = new Map()
  for (const m of from(first)) done.set(m, planForwardLooking([e], new Map([['e', done]]), from(m), YEAR).get('e')!.get(m)!)
  return [...done.values()].map((a) => a.toNumber())
}

describe('planForwardLooking', () => {
  it('covers an expense that starts later exactly, with the same amount every month', () => {
    const steps = stepThrough(expense(100, 3, null), 1)
    expect(total(steps)).toBe(1000)
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(0.011)
  })

  it('covers an expense that ends early', () => {
    expect(stepThrough(expense(100, null, 6), 1)).toEqual(Array(12).fill(50))
  })

  it('counts what an expense costs from the month it was added', () => {
    expect(stepThrough(expense(100, null, null, { added: 7 }), 7)).toEqual(Array(6).fill(100))
    expect(stepThrough(expense(100, 9, null, { added: 7 }), 7).slice(0, 2)).toEqual([66.67, 66.67])
    // A yearly bill paid in December has to be covered by the months left
    expect(stepThrough(expense(1200, null, null, { added: 7, frequency: 'ANNUAL' }), 7)).toEqual(Array(6).fill(200))
  })

  it('plans the same later on as it does now', () => {
    const e = expense(1000, null, null, { frequency: 'QUARTERLY' })
    expect(stepThrough(e, 1)).toEqual(months(planForwardLooking([e], new Map(), from(1), YEAR)))
    expect(total(stepThrough(e, 1))).toBe(4000)
  })

  it('makes up for too much or too little set aside earlier', () => {
    const e = expense(100, 3, null)
    const plan = months(planForwardLooking([e], new Map([['e', amounts([[1, 83.33], [2, 90.91], [3, 100]])]]), from(4), YEAR))
    expect(total([83.33, 90.91, 100, ...plan])).toBe(1000)
  })

  it('leaves out months whose transfer is already paid', () => {
    const e = expense(100, 3, null)
    expect([...planForwardLooking([e], new Map(), [2, 4, 5], YEAR).get('e')!.keys()]).toEqual([2, 4, 5])
  })

  it('counts what was set aside for the old price line towards the new one', () => {
    // 100 until June, 110 from July, changed in April
    const lines = [expense(100, null, 6, { id: 'old', group: 'g' }), expense(110, 7, null, { id: 'new', group: 'g', added: 4 })]
    const plan = planForwardLooking(lines, new Map([['old', amounts([[1, 100], [2, 100], [3, 100]])]]), from(4), YEAR)
    expect(total([300, ...months(plan, 'old'), ...months(plan, 'new')])).toBe(1260)
    // A price corrected back to March in June: the old line already has more than it costs
    const late = [expense(100, null, 2, { id: 'old', group: 'g' }), expense(90, 3, null, { id: 'new', group: 'g', added: 6 })]
    const latePlan = planForwardLooking(late, new Map([['old', amounts([1, 2, 3, 4, 5].map((m) => [m, 100]))]]), from(6), YEAR)
    expect(total(months(latePlan, 'old'))).toBe(0)
    expect(total(months(latePlan, 'new'))).toBe(600)
  })

  it('never plans a negative amount', () => {
    expect(months(planForwardLooking([expense(100, null, 2)], new Map([['e', amounts([[1, 300]])]]), from(2), YEAR))).toEqual(Array(11).fill(0))
  })
})

describe('assumeSetAside', () => {
  const list = (m: MonthAmounts) => [...m].map(([month, a]) => [month, a.toNumber()])
  const base = { currentMonth: 4, year: YEAR, hadTransfers: true }

  it('takes over what a forward-looking month was before 0.69.0', () => {
    expect(list(assumeSetAside(expense(100, 3, null), [1, 2, 3], { ...base, model: 'FORWARD_LOOKING' }))).toEqual([[1, 83.33], [2, 90.91], [3, 100]])
  })

  it('assumes an even spread for a budget that had no transfers', () => {
    expect(list(assumeSetAside(expense(100, 3, null), [1, 2], { ...base, model: 'FORWARD_LOOKING', hadTransfers: false }))).toEqual([[1, 83.33], [2, 83.33]])
  })

  it('uses the average or the month cost in the other models, from the month it was added', () => {
    const e = expense(100, 3, null, { added: 2 })
    expect(list(assumeSetAside(e, [1, 2, 3], { ...base, model: 'AVERAGE' }))).toEqual([[2, 83.33], [3, 83.33]])
    expect(list(assumeSetAside(e, [1, 2, 3], { ...base, model: 'PAY_NO_PAY' }))).toEqual([[2, 0], [3, 100]])
  })
})

describe('addedMonth', () => {
  it('is January for an expense from before the year', () => {
    expect(addedMonth(new Date(2026, 11, 20), YEAR)).toBe(1)
    expect(addedMonth(new Date(YEAR, 6, 1), YEAR)).toBe(7)
  })
})
