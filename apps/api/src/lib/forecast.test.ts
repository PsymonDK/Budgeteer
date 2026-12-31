import { describe, it, expect, vi } from 'vitest'
import { Decimal } from '@prisma/client/runtime/client'

vi.mock('./prisma', () => ({ prisma: {}, notDeleted: { deletedAt: null }, includingTrashed: { deletedAt: undefined } }))

import {
  buildForecast, findUnallocatedJobs, pickAllocationYear, pickForecastBasis,
  type ForecastExpense, type ForecastInput, type ForecastJob,
} from './forecast'

const d = (v: number | string) => new Decimal(v)
const date = (s: string) => new Date(s)

function job(id: string, salaries: [string, number, number][], extra: Partial<ForecastJob> = {}): ForecastJob {
  return {
    id,
    name: `Job ${id}`,
    country: 'SE',
    startDate: date('2020-01-01'),
    endDate: null,
    salaryRecords: salaries.map(([from, gross, net]) => ({
      effectiveFrom: date(from), grossAmount: d(gross), netAmount: d(net), rateUsed: null, deductionsSource: null,
    })),
    overrides: [],
    bonuses: [],
    ...extra,
  }
}

const shared = (monthly: number, extra: Partial<ForecastExpense> = {}): ForecastExpense =>
  ({
    id: 'e', label: 'Rent', monthlyEquivalent: d(monthly), amount: d(monthly), frequency: 'MONTHLY', rateUsed: null, startMonth: null, endMonth: null,
    priceGroupId: null, isOneMonthPrice: false, categoryId: 'c', category: { id: 'c', name: 'Housing', icon: null }, account: null,
    ownership: 'SHARED', ownedByUserId: null, customSplits: [], ...extra,
  })

function forecast(jobs: { userId: string; job: ForecastJob; pct?: number }[], extra: Partial<ForecastInput> = {}) {
  return buildForecast({
    year: 2027,
    budgetModel: 'AVERAGE',
    members: [{ userId: 'a', name: 'A' }, { userId: 'b', name: 'B' }],
    allocations: jobs.map((j) => ({ userId: j.userId, job: j.job, allocationPct: d(j.pct ?? 100) })),
    expenses: [shared(1000)],
    savings: [],
    ...extra,
  })
}

const member = (f: ReturnType<typeof forecast>, month: number, userId: string) =>
  f.months[month - 1].members.find((m) => m.userId === userId)!

describe('buildForecast', () => {
  const b = { userId: 'b', job: job('b', [['2020-01-01', 1000, 700]]) }

  it('moves the split of shared expenses from the month a future salary starts', () => {
    const f = forecast([{ userId: 'a', job: job('a', [['2020-01-01', 1000, 700], ['2027-04-01', 3000, 2000]]) }, b])

    expect(member(f, 3, 'a')).toMatchObject({ sharePct: '50.0', sharedExpenses: '500.00', left: '200.00' })
    expect(member(f, 4, 'a')).toMatchObject({ sharePct: '75.0', sharedExpenses: '750.00', left: '1250.00' })
    expect(member(f, 12, 'b')).toMatchObject({ sharePct: '25.0', sharedExpenses: '250.00' })
    expect(f.changes).toEqual([
      { month: 4, userId: 'a', memberName: 'A', jobName: 'Job a', type: 'SALARY_CHANGE', grossBefore: '1000.00', grossAfter: '3000.00' },
    ])
    // 3 × 700 + 9 × 2000 + 12 × 700
    expect(f.summary.income).toEqual({ year: '28500.00', monthlyAverage: '2375.00' })
    expect(f.members[0].sharedExpenses.year).toBe('8250.00')
  })

  it('follows a job change, and splits equally in months without any income', () => {
    const f = forecast([
      { userId: 'a', job: job('old', [['2020-01-01', 1000, 700]], { endDate: date('2027-02-28') }) },
      { userId: 'a', job: job('new', [['2027-05-01', 3000, 2000]], { startDate: date('2027-05-01') }) },
    ])
    expect(member(f, 2, 'a').sharePct).toBe('100.0')
    expect(f.months[2]).toMatchObject({ income: '0.00', equalSplit: true, surplus: '-1000.00' })
    expect(member(f, 3, 'b').sharedExpenses).toBe('500.00')
    expect(f.months[4].equalSplit).toBe(false)
    expect(f.changes.map((c) => [c.month, c.type])).toEqual([[3, 'JOB_END'], [5, 'JOB_START']])
  })

  it('applies a planned payslip to its month only and averages bonuses over the year', () => {
    const a = job('a', [['2020-01-01', 1000, 700]], {
      overrides: [{ year: 2027, month: 6, grossAmount: d(3000), netAmount: d(2100), deductionsSource: null }],
      bonuses: [{
        id: 'x', label: 'Bonus', paymentDate: date('2027-12-01'), grossAmount: d(2400), netAmount: d(1200),
        includeInBudget: true, budgetMode: 'ONE_OFF', rateUsed: null,
      }],
    })
    const f = forecast([{ userId: 'a', job: a }, b])
    expect(member(f, 1, 'a')).toMatchObject({ incomeGross: '1200.00', incomeNet: '800.00' })
    expect(member(f, 6, 'a')).toMatchObject({ incomeGross: '3200.00', incomeNet: '2200.00' })
    expect(member(f, 7, 'a').incomeGross).toBe('1200.00')
    expect(f.changes.map((c) => [c.month, c.type])).toEqual([[6, 'OVERRIDE'], [7, 'OVERRIDE_END']])
  })

  it('compares January with the December before', () => {
    const f = forecast([{ userId: 'a', job: job('a', [['2020-01-01', 1000, 700], ['2027-01-01', 1100, 760]]) }, b])
    expect(f.changes).toHaveLength(1)
    expect(f.changes[0]).toMatchObject({ month: 1, grossBefore: '1000.00', grossAfter: '1100.00' })
  })

  it('keeps individual and custom items out of the income split', () => {
    const f = forecast([{ userId: 'a', job: job('a', [['2020-01-01', 3000, 2000]]) }, b], {
      expenses: [
        shared(1000),
        shared(200, { ownership: 'INDIVIDUAL', ownedByUserId: 'b' }),
        shared(100, { ownership: 'CUSTOM', customSplits: [{ userId: 'a', pct: d(20) }, { userId: 'b', pct: d(80) }] }),
      ],
      savings: [shared(400)],
    })
    expect(member(f, 1, 'a')).toMatchObject({ sharedExpenses: '750.00', ownExpenses: '20.00', savings: '300.00', totalOwed: '1070.00' })
    expect(member(f, 1, 'b')).toMatchObject({ sharedExpenses: '250.00', ownExpenses: '280.00', savings: '100.00', totalOwed: '630.00' })
    expect(f.months[0]).toMatchObject({ expenses: '1300.00', savings: '400.00' })
  })

  it('charges part-year expenses in their months for Pay/No-pay, and averages them otherwise', () => {
    const jobs = [{ userId: 'a', job: job('a', [['2020-01-01', 1000, 700]]) }, b]
    // 600 a month from January to June, stored as a yearly average of 300
    const expenses = [shared(300, { amount: d(600), startMonth: 1, endMonth: 6 })]
    const payNoPay = forecast(jobs, { expenses, budgetModel: 'PAY_NO_PAY' })
    expect(payNoPay.months.map((m) => m.expenses)).toEqual([...Array(6).fill('600.00'), ...Array(6).fill('0.00')])
    const average = forecast(jobs, { expenses })
    expect(average.months.every((m) => m.expenses === '300.00')).toBe(true)
    expect(average.summary.expenses.year).toBe(payNoPay.summary.expenses.year)
  })

  it('follows the plan of the running budget for a forward-looking household, else the average', () => {
    const expenses = [shared(300, { amount: d(600), startMonth: 1, endMonth: 6 })]
    const extra = { expenses, savings: [shared(50)], budgetModel: 'FORWARD_LOOKING' as const }
    const planned = forecast([b], { ...extra, firstMonth: 11, setAside: (_id, month) => d(month === 11 ? 80 : 90) })
    expect(planned.months.map((m) => [m.expenses, m.savings])).toEqual([['80.00', '50.00'], ['90.00', '50.00']])
    expect(new Set(forecast([b], extra).months.map((m) => m.expenses))).toEqual(new Set(['300.00']))
  })

  it('uses the amounts already due for Pay/No-pay, with what was carried over', () => {
    const f = forecast([b], {
      budgetModel: 'PAY_NO_PAY',
      firstMonth: 11,
      obligations: (month) => () => (month === 11 ? { scheduledAmount: d(1000), carriedAmount: d(200) } : undefined),
    })
    expect(f.months.map((m) => [m.month, m.expenses])).toEqual([[11, '1200.00'], [12, '1000.00']])
  })

  it('covers only the months from the first one, and leaves out changes before it', () => {
    const f = forecast([{ userId: 'a', job: job('a', [['2020-01-01', 1000, 700], ['2027-04-01', 3000, 2000], ['2027-11-01', 1000, 700]]) }, b], { firstMonth: 10 })
    expect(f.months.map((m) => m.month)).toEqual([10, 11, 12])
    expect(f.changes.map((c) => c.month)).toEqual([11])
    expect(f.summary.expenses).toEqual({ year: '3000.00', monthlyAverage: '1000.00' })
    expect(member(f, 10 - 9, 'a').payChange).toBeNull()
    expect(member(f, 11 - 9, 'a').payChange).toBe('-250.00')
    expect(member(f, 11 - 9, 'b').payChange).toBe('250.00')
  })

  it('splits what each member pays by account, and the expenses by category', () => {
    const account = (id: string) => ({ id, name: id, type: 'BUDGET' })
    const f = forecast([b, { userId: 'a', job: job('a', [['2020-01-01', 3000, 2000]]) }], {
      expenses: [
        shared(1000, { account: account('Budget') }),
        shared(200, { account: account('Own'), ownership: 'INDIVIDUAL', ownedByUserId: 'b', category: { id: 'x', name: 'Fun', icon: null } }),
      ],
      savings: [shared(400)],
    })
    expect(member(f, 1, 'b').transfers).toEqual([
      { accountId: 'Budget', accountName: 'Budget', monthlyAmount: '250.00' },
      { accountId: 'Own', accountName: 'Own', monthlyAmount: '200.00' },
      { accountId: null, accountName: 'Untagged', monthlyAmount: '100.00' },
    ])
    expect(member(f, 1, 'b').totalOwed).toBe('550.00')
    expect(f.months[0].byCategory.map((c) => [c.categoryName, c.amount])).toEqual([['Housing', '1000.00'], ['Fun', '200.00']])
  })

  it('ignores the income of people who have left the household', () => {
    const f = forecast([b, { userId: 'gone', job: job('g', [['2020-01-01', 9000, 6000]]) }])
    expect(f.months[0].income).toBe('700.00')
    expect(member(f, 1, 'b').sharePct).toBe('100.0')
  })

  it('counts only the allocated part of a job', () => {
    const f = forecast([{ userId: 'a', job: job('a', [['2020-01-01', 2000, 1400]]), pct: 50 }, b])
    expect(member(f, 1, 'a')).toMatchObject({ sharePct: '50.0', incomeNet: '700.00' })
  })
})

describe('pickForecastBasis', () => {
  const active = { id: 'active', year: 2026, status: 'ACTIVE', entryCount: 5 }
  const future = { id: 'future', year: 2027, status: 'FUTURE', entryCount: 5 }
  const sim = { id: 'sim', year: 2027, status: 'SIMULATION', entryCount: 5 }

  it("uses the year's own budget once it has entries", () => {
    expect(pickForecastBasis([active, future, sim], 2027)?.id).toBe('future')
    expect(pickForecastBasis([active, { ...future, entryCount: 0 }, sim], 2027)?.id).toBe('active')
  })

  it('projects the current budget when the year has none, and never a simulation', () => {
    expect(pickForecastBasis([active, future], 2028)?.id).toBe('active')
    expect(pickForecastBasis([sim], 2027)).toBeNull()
  })

  it('falls back to the newest retired year', () => {
    const retired = [2023, 2025, 2024].map((year) => ({ id: String(year), year, status: 'RETIRED', entryCount: 1 }))
    expect(pickForecastBasis(retired, 2027)?.id).toBe('2025')
  })
})

describe('pickAllocationYear', () => {
  const active = { id: 'active', year: 2026, status: 'ACTIVE', allocationCount: 2 }

  it('uses the current allocations when a copied year has none', () => {
    const copy = { id: 'copy', year: 2027, status: 'FUTURE', allocationCount: 0 }
    expect(pickAllocationYear([copy, active], 'copy')?.id).toBe('active')
    expect(pickAllocationYear([{ ...copy, allocationCount: 1 }, active], 'copy')?.id).toBe('copy')
    expect(pickAllocationYear([copy], 'copy')).toBeNull()
  })
})

describe('findUnallocatedJobs', () => {
  it('lists jobs that earn in the year and have no allocation', () => {
    const jobs = [
      { id: 'allocated', startDate: date('2020-01-01'), endDate: null },
      { id: 'ended', startDate: date('2020-01-01'), endDate: date('2026-12-31') },
      { id: 'later', startDate: date('2028-01-01'), endDate: null },
      { id: 'new', startDate: date('2027-08-01'), endDate: null },
    ]
    expect(findUnallocatedJobs(jobs, new Set(['allocated']), 2027).map((j) => j.id)).toEqual(['new'])
  })
})
