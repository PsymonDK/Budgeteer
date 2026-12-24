import { describe, expect, it } from 'vitest'
import type { Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import { calcMonthlyInBase } from './calculations'
import { linesForLaterYear, planPriceLines } from './priceLines'

const line = (frequency: Frequency = 'MONTHLY', startMonth: number | null = null, endMonth: number | null = null) =>
  ({ amount: new Decimal(270), frequency, startMonth, endMonth, isOneMonthPrice: false })

/** "270 –11", the line's price and months; * marks a price for one month */
function plan(from: ReturnType<typeof line>, month: number, oneMonth = false, amount = 332) {
  const result = planPriceLines(from, { amount, month, oneMonth })
  if ('error' in result) return result.error
  return result.lines.map((l) => `${l.amount} ${l.startMonth ?? ''}-${l.endMonth ?? ''}${l.isOneMonthPrice ? '*' : ''}`)
}

describe('planPriceLines', () => {
  it('ends the line and starts a new one', () => {
    expect(plan(line(), 12)).toEqual(['270 -11', '332 12-'])
    expect(plan(line('MONTHLY', 3, 10), 6)).toEqual(['270 3-5', '332 6-10'])
  })

  it('keeps the old price around a price for one month', () => {
    expect(plan(line(), 6, true)).toEqual(['270 -5', '332 6-6*', '270 7-'])
    expect(plan(line(), 12, true)).toEqual(['270 -11', '332 12-*'])
    // The line itself keeps its price
    expect(plan(line(), 1, true)).toEqual(['270 2-', '332 -1*'])
  })

  it('changes the line itself when no month keeps the old price', () => {
    expect(plan(line(), 1)).toEqual(['332 -'])
    expect(plan(line('MONTHLY', 4, 4), 4, true)).toEqual(['332 4-4'])
  })

  it('changes a quarterly or half-yearly price between payments, with the months they are for', () => {
    expect(plan(line('QUARTERLY'), 6, true)).toEqual(['270 -3', '332 4-6*', '270 7-'])
    expect(plan(line('QUARTERLY'), 7)).toEqual(['270 -6', '332 7-'])
    expect(plan(line('BIANNUAL'), 12)).toEqual(['270 -6', '332 7-'])
    // October and November have no payment, so there is no line for them alone
    expect(plan(line('QUARTERLY', null, 11), 9, true)).toEqual(['270 -6', '332 7-11*'])
  })

  it('gives every line exactly the payments it should have', () => {
    const inYear = (amount: number, frequency: Frequency, startMonth: number | null, endMonth: number | null) => calcMonthlyInBase(amount, 1, frequency, startMonth, endMonth).mul(12).toNumber()
    for (const [frequency, payments] of [['MONTHLY', 12], ['QUARTERLY', 4], ['BIANNUAL', 2]] as const) {
      for (const month of Array.from({ length: payments }, (_, i) => (i + 1) * (12 / payments))) {
        const result = planPriceLines(line(frequency), { amount: 332, month, oneMonth: true })
        const total = 'lines' in result ? result.lines.reduce((s, l) => s + inYear(l.amount.toNumber(), frequency, l.startMonth, l.endMonth), 0) : 0
        expect(total).toBeCloseTo(270 * (payments - 1) + 332, 6)
      }
    }
  })

  it('refuses what it cannot do', () => {
    expect(plan(line('ANNUAL'), 6)).toMatch(/once a year/)
    expect(plan(line(), 6, false, 270)).toMatch(/already the price/)
    expect(plan(line('MONTHLY', null, 11), 12)).toMatch(/only counts from January to November/)
    expect(plan(line('QUARTERLY'), 5, true)).toMatch(/Nothing is paid in May.*March, June, September, December/)
  })
})

describe('linesForLaterYear', () => {
  const stored = (label: string, amount: number, startMonth: number | null, endMonth: number | null, priceGroupId: string | null, isOneMonthPrice = false) => ({
    label, amount: new Decimal(amount), startMonth, endMonth, priceGroupId, isOneMonthPrice, frequency: 'MONTHLY' as const, rateUsed: null,
    monthlyEquivalent: calcMonthlyInBase(amount, 1, 'MONTHLY', startMonth, endMonth),
  })
  const show = (lines: ReturnType<typeof stored>[]) => linesForLaterYear(lines).map((l) => `${l.label} ${l.amount} ${l.startMonth ?? ''}-${l.endMonth ?? ''} ${l.monthlyEquivalent.toFixed(2)}`)

  it('uses only the latest price, for the whole year', () => {
    expect(show([stored('Power', 332, 12, null, 'a'), stored('Power', 270, null, 11, 'a'), stored('Rent', 900, null, null, null)]))
      .toEqual(['Power 332 - 332.00', 'Rent 900 - 900.00'])
  })

  it('leaves out a price for one month', () => {
    expect(show([stored('Power', 270, null, 11, 'a'), stored('Power', 332, 12, null, 'a', true)])).toEqual(['Power 270 - 270.00'])
  })

  it('keeps the months the expense had', () => {
    expect(show([stored('Loan', 100, 3, 5, 'a'), stored('Loan', 200, 6, 8, 'a')])).toEqual(['Loan 200 3-8 100.00'])
  })

  it('leaves lines alone that are not marked as one expense', () => {
    expect(show([stored('Power', 270, null, 11, null), stored('Power', 332, 12, null, null)])).toEqual(['Power 270 -11 247.50', 'Power 332 12- 27.67'])
  })
})
