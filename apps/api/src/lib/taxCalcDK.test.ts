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
