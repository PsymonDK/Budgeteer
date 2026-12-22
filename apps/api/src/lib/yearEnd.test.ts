import { describe, it, expect } from 'vitest'
import type { BudgetStatus } from '@prisma/client'
import { missingBudgetYear, paymentsOpen, pickLastRetired } from './yearEnd'

const retired2026 = { status: 'RETIRED' as const, year: 2026 }

describe('paymentsOpen', () => {
  it('keeps last year open through 31 March', () => {
    expect(paymentsOpen(retired2026, new Date(2027, 0, 1))).toBe(true)
    expect(paymentsOpen(retired2026, new Date(2027, 2, 31, 23, 59))).toBe(true)
    expect(paymentsOpen(retired2026, new Date(2027, 3, 1))).toBe(false)
  })

  it('keeps older years, and a year retired early, closed', () => {
    expect(paymentsOpen({ status: 'RETIRED', year: 2025 }, new Date(2027, 0, 5))).toBe(false)
    expect(paymentsOpen(retired2026, new Date(2026, 1, 1))).toBe(false)
  })

  it('is open for years that are not retired', () => {
    expect(paymentsOpen({ status: 'ACTIVE', year: 2026 }, new Date(2026, 6, 1))).toBe(true)
  })
})

describe('pickLastRetired', () => {
  it('takes the budget retired last, not one replaced by a simulation earlier in the year', () => {
    const replaced = { id: 'a', householdId: 'h1', updatedAt: new Date(2026, 4, 1) }
    const used = { id: 'b', householdId: 'h1', updatedAt: new Date(2027, 0, 1) }
    const other = { id: 'c', householdId: 'h2', updatedAt: new Date(2026, 1, 1) }
    expect(pickLastRetired([used, replaced, other]).map((y) => y.id)).toEqual(['b', 'c'])
  })
})

describe('missingBudgetYear', () => {
  const y = (year: number, status: BudgetStatus) => ({ year, status })

  it('flags next year in December only', () => {
    expect(missingBudgetYear([y(2026, 'ACTIVE')], new Date(2026, 10, 30))).toBeNull()
    expect(missingBudgetYear([y(2026, 'ACTIVE')], new Date(2026, 11, 1))).toBe(2027)
    expect(missingBudgetYear([y(2026, 'ACTIVE'), y(2027, 'FUTURE')], new Date(2026, 11, 1))).toBeNull()
  })

  it('flags the current year once it has started without a budget', () => {
    expect(missingBudgetYear([y(2026, 'RETIRED')], new Date(2027, 0, 2))).toBe(2027)
    expect(missingBudgetYear([y(2026, 'RETIRED'), y(2027, 'RETIRED')], new Date(2027, 0, 2))).toBe(2027)
  })

  it('says nothing for a household that is only starting next year, or has no budgets', () => {
    expect(missingBudgetYear([y(2027, 'FUTURE')], new Date(2026, 11, 1))).toBeNull()
    expect(missingBudgetYear([], new Date(2026, 11, 1))).toBeNull()
  })
})
