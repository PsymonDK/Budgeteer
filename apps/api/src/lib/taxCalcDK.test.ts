import { describe, it, expect } from 'vitest'
import { calcDanishBonusNet, calcDanishDeductions } from './taxCalcDK'

const card = { traekprocent: 40, personfradragMonthly: 4000 }
const lineOf = (gross: number, type: string) => calcDanishDeductions(gross, card).lines.find((l) => l.type === type)?.amount

describe('calcDanishDeductions', () => {
  it('takes ATP, then 8% AM-bidrag, then the tax card percentage after the personal deduction', () => {
    expect(lineOf(40000, 'pre_am')).toBe(99)
    expect(lineOf(40000, 'am_bidrag')).toBe(3192) // 8% of 39,901
    expect(lineOf(40000, 'a_skat')).toBe(13083) // 40% of 39,901 - 3,192 - 4,000
    expect(calcDanishDeductions(40000, card).net).toBe(23626)
  })

  it('adds no top tax for high salaries: the tax card percentage already includes it', () => {
    const amBase = 90000 - 99
    const amBidrag = Math.floor(amBase * 0.08)
    expect(lineOf(90000, 'a_skat')).toBe(Math.floor((amBase - amBidrag - 4000) * 0.4))
  })

  it('takes no tax below the personal deduction', () => {
    expect(lineOf(3000, 'a_skat')).toBe(0)
  })
})

describe('calcDanishDeductions with pay parts, benefits and deductions after tax', () => {
  const settings = {
    traekprocent: 40, personfradragMonthly: 5000, pensionEmployeePct: 5, pensionEmployerPct: 10, atpAmount: 99,
    bruttoItems: [{ label: 'Car scheme', monthlyAmount: 2000 }],
    benefitItems: [
      { label: 'Company car', monthlyAmount: 4000, pensionable: false },
      { label: 'Free phone', monthlyAmount: 300, pensionable: true },
    ],
    netItems: [{ label: 'Canteen', monthlyAmount: 400 }, { label: 'Staff club', monthlyAmount: 50 }],
  }
  const parts = [
    { label: 'Salary', amount: 50000, pensionable: true },
    { label: 'Supplement', amount: 3000, pensionable: false },
  ]
  const result = calcDanishDeductions(53000, settings, parts)
  const amount = (label: string) => result.lines.find((l) => l.label === label)?.amount

  it('calculates pension from the pensionable parts and benefits, not lowered by salary sacrifice', () => {
    expect(amount('Pension (employee)')).toBe(2515) // 5% of 50,300
    expect(result.pensionEmployer).toBe(5030)
  })

  it('taxes benefits without paying them out, and takes the last deductions after tax', () => {
    expect(amount('AM-bidrag (8%)')).toBe(4214) // 8% of 53,000 - 2,000 - 2,515 - 99 + 4,300 = 52,686
    expect(amount('A-skat')).toBe(17388) // 40% of 52,686 - 4,214 - 5,000
    expect(result.net).toBe(26334) // 53,000 - 2,000 - 2,515 - 99 - 4,214 - 17,388 - 450
  })

  it('has lines that lead from gross to net when benefits are left out', () => {
    const taken = result.lines.filter((l) => l.type !== 'benefit_in_kind').reduce((s, l) => s + l.amount, 0)
    expect(53000 - taken).toBeCloseTo(result.net, 2)
  })

  it('gives the same result as before when nothing new is filled in', () => {
    const old = { traekprocent: 40, personfradragMonthly: 5000, pensionEmployeePct: 5 }
    expect(calcDanishDeductions(53000, { ...old, benefitItems: null, netItems: null }, null)).toEqual(calcDanishDeductions(53000, old))
  })
})

describe('calcDanishBonusNet', () => {
  it('taxes the whole bonus: 8% AM-bidrag, then the percentage, without personal deduction or ATP', () => {
    expect(calcDanishBonusNet(10000, card, false)).toBe(5520) // 10,000 - 800 - 40% of 9,200
  })

  it('equals what a payslip with salary and bonus adds to net pay', () => {
    expect(calcDanishDeductions(50000, card).net - calcDanishDeductions(40000, card).net).toBeCloseTo(calcDanishBonusNet(10000, card, false), -1)
  })

  it('takes pension out before tax only when asked to', () => {
    const withPension = { ...card, pensionEmployeePct: 5 }
    expect(calcDanishBonusNet(10000, withPension, true)).toBe(5244) // 9,500 - 760 - 40% of 8,740
    expect(calcDanishBonusNet(10000, withPension, false)).toBe(5520)
    expect(calcDanishBonusNet(10000, card, true)).toBe(5520)
  })
})
