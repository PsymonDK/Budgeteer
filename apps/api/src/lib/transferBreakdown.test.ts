import { describe, it, expect } from 'vitest'
import { buildTransferBreakdown, type BreakdownItem } from './transferBreakdown'

const members = [{ userId: 'a', name: 'Ann' }, { userId: 'b', name: 'Ben' }]
const shares = new Map([['a', 0.6], ['b', 0.4]])
const account = (id: string) => ({ id, name: id, type: 'BANK' })
const item = (amount: number, accountId: string | null, over: Partial<BreakdownItem> = {}): BreakdownItem =>
  ({ amount, ownership: 'SHARED', ownedByUserId: null, account: accountId ? account(accountId) : null, customSplits: [], ...over })
const half = { ownership: 'CUSTOM', customSplits: [{ userId: 'a', pct: '50' }, { userId: 'b', pct: '50' }] }

const budget = [
  item(6000, 'bills'),
  item(4000, 'food', half),
  item(3000, 'house', half),
  item(1000, 'ann-savings', { ownership: 'INDIVIDUAL', ownedByUserId: 'a' }),
  item(1000, null),
]

describe('buildTransferBreakdown', () => {
  it('splits by account and by member', () => {
    const { monthlyTotal, byAccount, byMember } = buildTransferBreakdown(budget, members, shares)
    expect(monthlyTotal).toBe(15000)
    expect(byAccount.map((a) => [a.accountName, a.monthlyAmount])).toEqual([
      ['bills', 6000], ['food', 4000], ['house', 3000], ['ann-savings', 1000], ['Untagged', 1000],
    ])
    expect(byMember.map((m) => m.monthlyTotal)).toEqual([8700, 6300])
    expect(byMember[1].byAccount.map((a) => a.monthlyAmount)).toEqual([2400, 2000, 1500, 400])
    expect(byMember.map((m) => m.transferShare)).toEqual([8700, 6300])
  })

  // #318: a transfer paid before 0.60.0 was planned without savings
  it('keeps the full monthly amounts when the transfer was paid at a lower amount', () => {
    const open = buildTransferBreakdown(budget, members, shares)
    const paid = buildTransferBreakdown(budget, members, shares, 10000)
    expect(paid.byAccount).toEqual(open.byAccount)
    expect(paid.byMember.map((m) => m.byAccount)).toEqual(open.byMember.map((m) => m.byAccount))
    expect(paid.byMember.map((m) => m.monthlyTotal)).toEqual([8700, 6300])
    expect(paid.byMember.map((m) => m.transferShare)).toEqual([5800, 4200])
  })

  it('handles a budget without entries', () => {
    const empty = buildTransferBreakdown([], members, shares, 500)
    expect(empty.monthlyTotal).toBe(0)
    expect(empty.byMember.map((m) => m.transferShare)).toEqual([0, 0])
  })
})
