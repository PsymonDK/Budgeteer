// Splits the monthly amounts of a budget by account and by household member
// (GET /budget-years/:id/transfers/breakdown).
import { ownershipTarget } from './ownership'

type AccountRef = { id: string; name: string; type: string }

export interface BreakdownItem {
  amount: number
  ownership: string
  ownedByUserId: string | null
  account: AccountRef | null
  customSplits: { userId: string; pct: { toString(): string } }[]
}

const UNTAGGED = '__untagged__'
const cents = (v: number) => Math.round(v * 100) / 100

/**
 * What each member puts into each account per month under the current budget.
 *
 * `settledAmount` is the stored amount of the transfer on screen when it's already paid or from
 * a past month. It may have been planned from other entries than today's (or, before 0.60.0,
 * without savings), so it only sets `transferShare`, each member's part of that transfer. The
 * monthly amounts always add up to the current entries.
 */
export function buildTransferBreakdown(
  items: BreakdownItem[],
  members: { userId: string; name: string }[],
  shares: Map<string, number>,
  settledAmount: number | null = null,
) {
  const accounts = new Map<string, { account: AccountRef | null; total: number }>()
  const byMemberAccount = new Map(members.map((m) => [m.userId, new Map<string, number>()]))

  const addToMember = (userId: string, key: string, amount: number) => {
    const own = byMemberAccount.get(userId)
    if (own) own.set(key, (own.get(key) ?? 0) + amount)
  }

  for (const item of items) {
    const key = item.account?.id ?? UNTAGGED
    accounts.set(key, { account: item.account, total: (accounts.get(key)?.total ?? 0) + item.amount })

    const target = ownershipTarget(item)
    if (target === 'individual') {
      addToMember(item.ownedByUserId!, key, item.amount)
    } else if (target === 'custom') {
      for (const split of item.customSplits) addToMember(split.userId, key, item.amount * parseFloat(split.pct.toString()) / 100)
    } else {
      // SHARED: split by income share (consistent with summary memberSplits)
      for (const m of members) addToMember(m.userId, key, item.amount * (shares.get(m.userId) ?? 1 / members.length))
    }
  }

  const total = items.reduce((sum, item) => sum + item.amount, 0)
  const settledRatio = settledAmount !== null && total > 0 ? settledAmount / total : 1
  const accountName = (key: string) => accounts.get(key)?.account?.name ?? 'Untagged'

  return {
    monthlyTotal: cents(total),
    byAccount: [...accounts.values()].map(({ account, total: amount }) => ({
      accountId: account?.id ?? null,
      accountName: account?.name ?? 'Untagged',
      accountType: account?.type ?? null,
      monthlyAmount: cents(amount),
    })),
    byMember: members.map((m) => {
      const byAccount = [...byMemberAccount.get(m.userId)!].map(([key, amount]) => ({
        accountId: key === UNTAGGED ? null : key,
        accountName: accountName(key),
        monthlyAmount: cents(amount),
      }))
      const monthlyTotal = cents(byAccount.reduce((s, a) => s + a.monthlyAmount, 0))
      return { userId: m.userId, name: m.name, monthlyTotal, transferShare: cents(monthlyTotal * settledRatio), byAccount }
    }),
  }
}
