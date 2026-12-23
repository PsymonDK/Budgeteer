import { describe, it, expect } from 'vitest'
import { Decimal } from '@prisma/client/runtime/client'
import {
  amBidragWarning, changeRows, changeTitle, entryAmountWarning, isSameRecord, listConflicts, monthlyDifference, netFromLines, payslipMismatch, PrepareChangeSchema,
  snapshot, toPayslipLines, unusualPayWarning,
} from './agentChanges'

// Gross 30,000: pension 1,200 and ATP 99 before tax, 8% AM-bidrag of 28,701, then tax and canteen
const lines = toPayslipLines([
  { label: 'Pension', amount: 1200, type: 'employee_pension' },
  { label: 'ATP', amount: 99, type: 'atp' },
  { label: 'AM-bidrag', amount: 2296, type: 'am_bidrag' },
  { label: 'A-skat', amount: 8000, type: 'a_skat' },
  { label: 'Canteen', amount: 300, type: 'net_deduction' },
  { label: 'Free phone', amount: 275, type: 'benefit_in_kind' },
])

describe('payslip figures', () => {
  it('takes every line from the gross except a benefit in kind', () => {
    expect(netFromLines(30000, lines)).toBe(18105)
  })

  it('accepts a net within 1 of the lines and refuses anything else', () => {
    expect(payslipMismatch(30000, 18105, lines)).toBeNull()
    expect(payslipMismatch(30000, 18104, lines)).toBeNull()
    expect(payslipMismatch(30000, 18150, lines)).toContain('45.00 apart')
    // One line missing
    expect(payslipMismatch(30000, 18105, lines.slice(0, 4))).not.toBeNull()
    // A decimal separator read wrongly
    expect(payslipMismatch(3000, 18105, lines)).not.toBeNull()
  })

  it('allows for reimbursements in the amount paid out', () => {
    expect(payslipMismatch(30000, 18329, lines)).toContain('224.00 apart')
    expect(payslipMismatch(30000, 18329, lines, 224)).toBeNull()
    expect(payslipMismatch(30000, 18105, lines, 224)).toContain('plus reimbursements')
  })

  it('expects AM-bidrag to be 8%, with or without the benefit in the base', () => {
    const withAm = (amount: number) => lines.map((l) => (l.type === 'am_bidrag' ? { ...l, amount } : l))
    expect(amBidragWarning(30000, withAm(2296))).toBeNull()
    expect(amBidragWarning(30000, withAm(2318))).toBeNull()
    expect(amBidragWarning(30000, withAm(2700))).toContain('AM-bidrag is 2700.00')
    expect(amBidragWarning(30000, lines.filter((l) => l.type !== 'am_bidrag'))).toBeNull()
  })
})

describe('unusual amounts', () => {
  it('warns when pay is more than 20% from the usual', () => {
    expect(unusualPayWarning('Gross', 35000, 30000)).toBeNull()
    expect(unusualPayWarning('Gross', 39000, 30000)).toContain('30% higher')
    expect(unusualPayWarning('Net', 15000, 20000)).toContain('25% lower')
    expect(unusualPayWarning('Net', 15000, 0)).toBeNull()
  })

  it('points at the decimal separator for a factor of ten', () => {
    expect(unusualPayWarning('Gross', 300000, 30000)).toContain('decimal separator')
    expect(entryAmountWarning({ monthlyEquivalent: '299.00' }, { monthlyEquivalent: '2.99' })).toContain('decimal separator')
    expect(entryAmountWarning({ monthlyEquivalent: '299.00' }, { monthlyEquivalent: '349.00' })).toBeNull()
  })
})

const expense = {
  id: 'e1', label: 'Internet', amount: new Decimal('299'), frequency: 'MONTHLY', monthlyEquivalent: new Decimal('299'), forwardMonthlyEquivalent: null,
  startMonth: null, endMonth: null, dueDay: 1, paymentMethod: 'AUTOMATIC', notes: null, currencyCode: null, originalAmount: null, rateUsed: null,
  rateDate: null, ownership: 'CUSTOM', ownedByUserId: null, categoryId: 'c1', accountId: null, updatedAt: new Date(),
  customSplits: [{ id: 's1', userId: 'u2', pct: new Decimal('40') }, { id: 's2', userId: 'u1', pct: new Decimal('60') }],
}
const names = new Map([['c1', 'Utilities'], ['u1', 'Alice'], ['u2', 'Bob']])

describe('isSameRecord', () => {
  const stored = snapshot('EXPENSE', expense)

  it('survives being stored as JSON', () => {
    expect(isSameRecord(JSON.parse(JSON.stringify(stored)), stored)).toBe(true)
  })

  it('ignores the daily currency update, but not an edit', () => {
    expect(isSameRecord(stored, { ...stored, monthlyEquivalent: '301.12', rateUsed: '7.46' })).toBe(true)
    expect(isSameRecord(stored, { ...stored, amount: '300' })).toBe(false)
    expect(isSameRecord(stored, { ...stored, customSplits: [{ userId: 'u1', pct: 100 }] })).toBe(false)
  })

  it('ignores a new net only when it is calculated from the tax card', () => {
    const salary = (deductionsSource: string, netAmount: string) => snapshot('SALARY', { effectiveFrom: new Date('2026-01-01'), grossAmount: '30000', netAmount, deductionsSource })
    expect(isSameRecord(salary('CALCULATED', '18000'), salary('CALCULATED', '18100'))).toBe(true)
    expect(isSameRecord(salary('MANUAL', '18000'), salary('MANUAL', '18100'))).toBe(false)
  })
})

describe('changeRows', () => {
  const before = snapshot('EXPENSE', expense)

  it('shows only what changes, with names instead of ids', () => {
    const after = { ...before, amount: 349, monthlyEquivalent: '349.00', ownership: 'SHARED', customSplits: [] }
    expect(changeRows('EXPENSE', before, after, names)).toEqual([
      { label: 'Amount', from: '299.00', to: '349.00', currency: 'DKK' },
      { label: 'Monthly average', from: '299.00', to: '349.00', currency: 'DKK' },
      { label: 'Paid by', from: 'Alice 60%, Bob 40%', to: 'Shared by income' },
    ])
  })

  it('names both currencies when the currency changes', () => {
    expect(changeRows('EXPENSE', before, { ...before, currencyCode: 'EUR' }, names)).toEqual([{ label: 'Amount', from: '299.00 DKK', to: '299.00 EUR' }])
  })

  it('shows every value of a new and of a removed record', () => {
    const added = changeRows('EXPENSE', null, before, names)
    expect(added).toContainEqual({ label: 'Category', from: null, to: 'Utilities' })
    expect(changeRows('EXPENSE', before, null, names)).toEqual(added.map((r) => ({ ...r, from: r.to, to: null })))
  })

  it('lists the deductions of a payslip', () => {
    const after = snapshot('PAYSLIP', { year: 2026, month: 12, grossAmount: 30000, netAmount: 18105, payslipLines: lines, deductionsSource: 'MANUAL' })
    expect(changeTitle('PAYSLIP', after)).toBe('Payslip December 2026')
    expect(changeRows('PAYSLIP', null, after, names).find((r) => r.label === 'Deductions')?.to).toContain('Canteen 300.00; Free phone 275.00 (benefit, not deducted)')
  })
})

describe('PrepareChangeSchema', () => {
  const payslip = { kind: 'PAYSLIP', year: 2026, month: 12, grossAmount: 30000, netAmount: 18105, currencyCode: 'dkk', lines: [{ label: 'A-skat', amount: 8000, type: 'a_skat' }] }

  it('needs the deductions of a payslip', () => {
    expect(PrepareChangeSchema.safeParse(payslip).success).toBe(true)
    expect(PrepareChangeSchema.safeParse({ ...payslip, lines: [] }).success).toBe(false)
  })

  it('refuses amounts as text and dates that do not exist', () => {
    expect(PrepareChangeSchema.safeParse({ ...payslip, grossAmount: '30.000,00' }).success).toBe(false)
    expect(PrepareChangeSchema.safeParse({ kind: 'SALARY', effectiveFrom: '2026-02-30', grossAmount: 1, currencyCode: 'DKK' }).success).toBe(false)
  })
})

describe('several changes as one list', () => {
  const add = (kind: 'PAYSLIP' | 'EXPENSE' | 'INCOME_SHARE', title: string, after: Record<string, unknown> = {}) =>
    ({ kind, action: 'ADD', title, parentId: 'p1', recordId: null, after })
  const update = (recordId: string) => ({ kind: 'EXPENSE' as const, action: 'UPDATE', title: 'Internet', parentId: 'p1', recordId, after: {} })

  it('notices two changes to the same record, or two new ones for the same thing', () => {
    expect(listConflicts([update('e1'), add('PAYSLIP', 'Payslip May 2026'), update('e1')])[0]).toContain('Changes 1 and 3')
    expect(listConflicts([add('PAYSLIP', 'Payslip May 2026'), add('PAYSLIP', 'Payslip May 2026')])).toHaveLength(1)
    expect(listConflicts([add('EXPENSE', 'Internet'), add('EXPENSE', 'internet')])).toHaveLength(1)
  })

  it('leaves different records alone', () => {
    expect(listConflicts([
      update('e1'), update('e2'), add('PAYSLIP', 'Payslip May 2026'), add('PAYSLIP', 'Payslip June 2026'),
      add('INCOME_SHARE', 'Share of income', { householdId: 'h1' }), add('INCOME_SHARE', 'Share of income', { householdId: 'h2' }),
    ])).toEqual([])
  })

  it('adds up what the entries do to the monthly average', () => {
    expect(monthlyDifference([
      { before: null, after: { monthlyEquivalent: '100.10' } },
      { before: { monthlyEquivalent: '50.20' }, after: { monthlyEquivalent: '70.40' } },
      { before: { monthlyEquivalent: '30.00' }, after: null },
    ])).toBe(90.3)
  })
})
