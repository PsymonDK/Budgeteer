import { describe, it, expect } from 'vitest'
import { Decimal } from '@prisma/client/runtime/client'
import { calcMonthlyEquivalent, deriveBudgetStatus, calcMonthlyInBase, calcOccurrenceScheduledAmount, expenseMonthSchedule, incomeSplitPct } from './calculations'

// ── calcMonthlyEquivalent ─────────────────────────────────────────────────────

describe('calcMonthlyEquivalent', () => {
  const d = (v: string) => new Decimal(v)

  it('MONTHLY returns amount unchanged', () => {
    expect(calcMonthlyEquivalent(d('1200'), 'MONTHLY').toNumber()).toBeCloseTo(1200, 2)
  })

  it('WEEKLY × 52 / 12', () => {
    // 100/week → 100 * 52 / 12 = 433.33...
    expect(calcMonthlyEquivalent(d('100'), 'WEEKLY').toNumber()).toBeCloseTo(433.33, 1)
  })

  it('FORTNIGHTLY × 26 / 12', () => {
    // 200/fortnight → 200 * 26 / 12 = 433.33...
    expect(calcMonthlyEquivalent(d('200'), 'FORTNIGHTLY').toNumber()).toBeCloseTo(433.33, 1)
  })

  it('QUARTERLY ÷ 3', () => {
    // 300/quarter → 100/month
    expect(calcMonthlyEquivalent(d('300'), 'QUARTERLY').toNumber()).toBeCloseTo(100, 2)
  })

  it('BIANNUAL ÷ 6', () => {
    // 600 every 6 months → 100/month
    expect(calcMonthlyEquivalent(d('600'), 'BIANNUAL').toNumber()).toBeCloseTo(100, 2)
  })

  it('ANNUAL ÷ 12', () => {
    // 1200/year → 100/month
    expect(calcMonthlyEquivalent(d('1200'), 'ANNUAL').toNumber()).toBeCloseTo(100, 2)
  })

  it('handles decimal amounts precisely', () => {
    // 52.50/week → 52.50 * 52 / 12 = 227.50
    expect(calcMonthlyEquivalent(d('52.50'), 'WEEKLY').toNumber()).toBeCloseTo(227.5, 2)
  })

  it('handles zero amount', () => {
    expect(calcMonthlyEquivalent(d('0'), 'MONTHLY').toNumber()).toBe(0)
  })
})

// ── deriveBudgetStatus ────────────────────────────────────────────────────────

describe('deriveBudgetStatus', () => {
  const currentYear = new Date().getFullYear()

  it('current year → ACTIVE', () => {
    expect(deriveBudgetStatus(currentYear)).toBe('ACTIVE')
  })

  it('next year → FUTURE', () => {
    expect(deriveBudgetStatus(currentYear + 1)).toBe('FUTURE')
  })

  it('far future year → FUTURE', () => {
    expect(deriveBudgetStatus(currentYear + 5)).toBe('FUTURE')
  })

  it('last year → RETIRED', () => {
    expect(deriveBudgetStatus(currentYear - 1)).toBe('RETIRED')
  })

  it('far past year → RETIRED', () => {
    expect(deriveBudgetStatus(currentYear - 10)).toBe('RETIRED')
  })
})

// ── calcMonthlyInBase ─────────────────────────────────────────────────────────

describe('calcMonthlyInBase', () => {
  it('converts, normalises frequency and averages partial years like save-time', () => {
    // 100 EUR monthly for June–August at 7.46: 746/month active → 186.50 annual average
    expect(calcMonthlyInBase('100', '7.46', 'MONTHLY', 6, 8).toFixed(2)).toBe('186.50')
  })

  it('handles full-year entries and non-monthly frequencies', () => {
    expect(calcMonthlyInBase('1200', '1', 'ANNUAL').toFixed(2)).toBe('100.00')
    expect(calcMonthlyInBase('300', '2', 'QUARTERLY').toFixed(2)).toBe('200.00')
  })

  it('counts the payments of a lump sum with a first or last month', () => {
    expect(calcMonthlyInBase('1200', '1', 'ANNUAL', null, 10).toFixed(2)).toBe('100.00')
    expect(calcMonthlyInBase('1200', '1', 'ANNUAL', 10, 10).toFixed(2)).toBe('100.00')
    expect(calcMonthlyInBase('1200', '1', 'QUARTERLY', 12, null).toFixed(2)).toBe('100.00')
    expect(calcMonthlyInBase('1200', '1', 'QUARTERLY', null, 9).toFixed(2)).toBe('300.00')
    expect(calcMonthlyInBase('1200', '1', 'BIANNUAL', 7, null).toFixed(2)).toBe('100.00')
  })
})

// ── expenseMonthSchedule ──────────────────────────────────────────────────────

describe('expenseMonthSchedule', () => {
  const base = { startMonth: null, endMonth: null, rateUsed: null }
  const d = (v: string) => new Decimal(v)

  it('spreads recurring expenses over the active months', () => {
    const s = expenseMonthSchedule({ ...base, frequency: 'MONTHLY', startMonth: 6, endMonth: 8, monthlyEquivalent: d('250'), amount: d('1000') })
    expect(s).toEqual([null, null, null, null, null, '1000.00', '1000.00', '1000.00', null, null, null, null])
  })

  it('shows the price itself, not one worked back from the rounded average', () => {
    const december = { ...base, frequency: 'MONTHLY' as const, startMonth: 12, monthlyEquivalent: d('27.67'), amount: d('332') }
    expect(expenseMonthSchedule(december)[11]).toBe('332.00')
    expect(calcOccurrenceScheduledAmount(december, 12)?.toFixed(2)).toBe('332.00')
  })

  it('puts quarterly lump sums on quarter ends at the exact converted amount', () => {
    const s = expenseMonthSchedule({ ...base, frequency: 'QUARTERLY', monthlyEquivalent: d('333.33'), amount: d('134'), rateUsed: d('7.4627') })
    expect(s.filter(Boolean)).toEqual(['1000.00', '1000.00', '1000.00', '1000.00'])
    expect(s[2]).toBe('1000.00')
    expect(s[0]).toBeNull()
  })

  it('places annual and biannual amounts in their months', () => {
    expect(expenseMonthSchedule({ ...base, frequency: 'ANNUAL', endMonth: 10, monthlyEquivalent: d('100'), amount: d('1200') })[9]).toBe('1200.00')
    const bi = expenseMonthSchedule({ ...base, frequency: 'BIANNUAL', startMonth: 7, monthlyEquivalent: d('50'), amount: d('600') })
    expect(bi[5]).toBeNull()
    expect(bi[11]).toBe('600.00')
  })
})

// ── incomeSplitPct ────────────────────────────────────────────────────────────

describe('incomeSplitPct', () => {
  it('splits income into expenses, savings and surplus shares', () => {
    expect(incomeSplitPct(10000, 6000, 1500)).toEqual({ expensesPct: '60.0', savingsPct: '15.0', surplusPct: '25.0' })
  })

  it('shows a negative surplus when spending exceeds income', () => {
    expect(incomeSplitPct(1000, 1100, 100)?.surplusPct).toBe('-20.0')
  })

  it('is null without income', () => {
    expect(incomeSplitPct(0, 500, 0)).toBeNull()
  })
})
