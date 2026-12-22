import { describe, it, expect } from 'vitest'
import { calcDanishDeductions } from './taxCalcDK'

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
