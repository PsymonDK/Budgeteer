import { beforeEach, describe, expect, it, vi } from 'vitest'

const findMany = vi.hoisted(() => vi.fn())
vi.mock('./prisma', () => ({ prisma: { budgetYear: { findMany } }, notDeleted: { deletedAt: null }, includingTrashed: { deletedAt: undefined } }))

import { findBudgetForFutureYear, isFutureYear } from './projectedYear'

const budget = (id: string, year: number, status: string, expenses = 1) => ({
  id, year, status, _count: { expenses, savingsEntries: 0, incomeAllocations: 1 },
})

describe('findBudgetForFutureYear', () => {
  beforeEach(() => findMany.mockReset())

  it('projects a year without a budget from the active one', async () => {
    findMany.mockResolvedValue([budget('active', 2026, 'ACTIVE'), budget('old', 2025, 'RETIRED')])
    expect(await findBudgetForFutureYear('h', 2027)).toMatchObject({ budget: { id: 'active' }, projected: true })
  })

  it("uses the year's own budget once it exists, even while it is empty", async () => {
    findMany.mockResolvedValue([budget('active', 2026, 'ACTIVE'), budget('next', 2027, 'FUTURE', 0)])
    expect(await findBudgetForFutureYear('h', 2027)).toMatchObject({ budget: { id: 'next' }, projected: false })
  })

  it('ignores a simulation of the year', async () => {
    findMany.mockResolvedValue([budget('active', 2026, 'ACTIVE'), budget('sim', 2027, 'SIMULATION')])
    expect(await findBudgetForFutureYear('h', 2027)).toMatchObject({ budget: { id: 'active' }, projected: true })
  })

  it('returns null without any regular budget year', async () => {
    findMany.mockResolvedValue([])
    expect(await findBudgetForFutureYear('h', 2027)).toBeNull()
  })
})

describe('isFutureYear', () => {
  it('is true only after the current year', () => {
    const now = new Date(2026, 11, 31)
    expect(isFutureYear(2026, now)).toBe(false)
    expect(isFutureYear(2027, now)).toBe(true)
  })
})
