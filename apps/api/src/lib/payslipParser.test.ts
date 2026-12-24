import { describe, it, expect } from 'vitest'
import { completeExtraction, matchPensionBasis } from './payslipParser'

const line = (label: string, amount: number, type: 'benefit_in_kind' | 'pre_am') => ({ label, amount, type, isCalculated: false as const })
const payslip = {
  period: { year: 2026, month: 5 }, employerName: 'Example A/S', grossSalary: 53000, netPay: 30000, currency: 'DKK', confidence: 'high' as const,
  payParts: [{ label: 'Salary', amount: 50000 }, { label: 'Supplement', amount: 3000 }],
  lines: [line('Company car', 4000, 'benefit_in_kind'), line('Free phone', 300, 'benefit_in_kind'), line('ATP', 99, 'pre_am')],
  pensionEmployerMonthly: undefined, taxRate: 40, taxDeduction: 5000, reimbursements: undefined, notes: undefined,
}

describe('matchPensionBasis', () => {
  it('finds the parts and benefits that add up to the basis', () => {
    expect(matchPensionBasis(50300, [50000, 3000], [4000, 300])).toEqual({ parts: [true, false], benefits: [false, true] })
  })
  it('prefers all pay and no benefits when several combinations fit', () => {
    expect(matchPensionBasis(3000, [3000], [3000])).toEqual({ parts: [true], benefits: [false] })
  })
  it('gives null when nothing adds up', () => {
    expect(matchPensionBasis(12345, [50000, 3000], [4000])).toBeNull()
  })
})

describe('completeExtraction', () => {
  it('marks what pension is calculated from', () => {
    const result = completeExtraction({ ...payslip, pensionBasis: 50300 })
    expect(result.payParts?.map((p) => p.pensionable)).toEqual([true, false])
    expect(result.lines.map((l) => l.pensionable)).toEqual([false, true, undefined])
    expect(result).not.toHaveProperty('pensionBasis')
  })
  it('counts all pay when the basis is missing, and says when it does not fit', () => {
    expect(completeExtraction({ ...payslip, pensionBasis: undefined }).payParts?.every((p) => p.pensionable)).toBe(true)
    expect(completeExtraction({ ...payslip, pensionBasis: 12345 }).notes).toHaveLength(1)
  })
  it('leaves out parts that do not add up to the gross', () => {
    const result = completeExtraction({ ...payslip, grossSalary: 60000, pensionBasis: undefined })
    expect(result.payParts).toBeUndefined()
    expect(result.notes).toHaveLength(1)
  })
})
