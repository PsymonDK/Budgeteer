import { describe, it, expect } from 'vitest'
import { Decimal } from '@prisma/client/runtime/client'
import { findExpenseChanges, type ExpenseLine } from './expenseChanges'

const line = (amount: number, startMonth: number | null, endMonth: number | null, extra: Partial<ExpenseLine> = {}): ExpenseLine => ({
  label: 'Internet', categoryId: 'c', amount: new Decimal(amount), frequency: 'MONTHLY', rateUsed: null,
  startMonth, endMonth, priceGroupId: 'g', isOneMonthPrice: false, ...extra,
})
const brief = (lines: ExpenseLine[]) => findExpenseChanges(lines).map((c) => [c.month, c.label, c.type, c.before?.amount ?? null, c.after?.amount ?? null])

describe('findExpenseChanges', () => {
  it('reads two linked lines as one expense with a new price', () => {
    expect(brief([line(300, null, 3), line(350, 4, null)])).toEqual([[4, 'Internet', 'PRICE', '300.00', '350.00']])
  })

  it('names a price for one month and the way back', () => {
    expect(brief([line(300, null, 5), line(500, 6, 6, { isOneMonthPrice: true }), line(300, 7, null)])).toEqual([
      [6, 'Internet', 'ONE_MONTH_PRICE', '300.00', '500.00'],
      [7, 'Internet', 'ONE_MONTH_PRICE_END', '500.00', '300.00'],
    ])
  })

  it('reads lines split by hand as one expense by name and category', () => {
    const own = { priceGroupId: null }
    expect(brief([line(300, null, 3, own), line(350, 4, null, { ...own, label: 'internet ' })])).toEqual([[4, 'internet ', 'PRICE', '300.00', '350.00']])
    expect(brief([line(300, null, 3, own), line(350, 4, null, { ...own, categoryId: 'other' })]).map((c) => c[2])).toEqual(['START', 'END'])
  })

  it('lists an expense that starts or ends, and one that only moves account', () => {
    expect(brief([line(100, 5, null, { label: 'Gym' })])).toEqual([[5, 'Gym', 'START', null, '100.00']])
    expect(brief([line(100, null, 8, { label: 'Gym' })])).toEqual([[9, 'Gym', 'END', '100.00', null]])
    expect(brief([line(100, null, 8), line(100, 9, null)])).toEqual([[9, 'Internet', 'DETAILS', '100.00', '100.00']])
  })

  it('shows prices in base currency', () => {
    expect(brief([line(10, 2, null, { rateUsed: new Decimal('7.45') })])[0][4]).toBe('74.50')
  })

  it('has nothing to list for expenses that run all year', () => {
    expect(brief([line(100, null, null), line(100, 1, 12)])).toEqual([])
  })
})
