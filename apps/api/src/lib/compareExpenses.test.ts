import { describe, it, expect } from 'vitest'
import { Decimal } from '@prisma/client/runtime/client'
import { compareExpenses } from './compareExpenses'

const expense = (id: string, label: string, monthly: number, categoryId = 'loans') => ({
  id, label, categoryId,
  category: { id: categoryId, name: categoryId, icon: null },
  amount: new Decimal(monthly), monthlyEquivalent: new Decimal(monthly), frequency: 'MONTHLY',
})

describe('compareExpenses', () => {
  it('keeps every expense when several share a name and category', () => {
    const rows = compareExpenses([expense('a1', 'Loan', 500), expense('a2', 'loan', 900)], [expense('b1', 'Loan', 900), expense('b2', 'Loan', 450)])
    expect(rows.map((r) => [r.a?.id, r.b?.id, r.status, r.monthlyDelta])).toEqual([
      ['a2', 'b1', 'unchanged', '0.00'],
      ['a1', 'b2', 'changed', '-50.00'],
    ])
  })

  it('marks what only one budget has', () => {
    const rows = compareExpenses([expense('a1', 'Gym', 200)], [expense('b1', 'Gym', 200), expense('b2', 'Gym', 100), expense('b3', 'Rent', 5000, 'home')])
    expect(rows.map((r) => [r.label, r.status, r.monthlyDelta])).toEqual([
      ['Rent', 'new', '5000.00'], ['Gym', 'unchanged', '0.00'], ['Gym', 'new', '100.00'],
    ])
    expect(compareExpenses([expense('a1', 'Gym', 200)], [])[0]).toMatchObject({ status: 'removed', monthlyDelta: '-200.00' })
  })
})
