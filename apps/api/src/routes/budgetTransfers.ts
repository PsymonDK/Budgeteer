import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Decimal } from '@prisma/client/runtime/client'
import { prisma } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { assertBudgetYearAccess, modelForYear, ownershipTarget, resolveEffectiveAmount } from '../lib/ownership'
import { effectiveCurrentMonth, loadMonthObligations, recalculateTransfer } from '../lib/budgetTransfer'
import { paymentsOpen } from '../lib/yearEnd'
import { calcIncomeForYearDetailed, getIncomeReferenceDate } from '../lib/incomeCalc'
import { calcProjectedIncome, isFutureYear } from '../lib/projectedYear'
import { computeIncomeShares } from '../lib/incomeShare'

const MarkPaidSchema = z.object({
  actualAmount: z.number().positive(),
})

export async function budgetTransferRoutes(fastify: FastifyInstance) {
  // GET /budget-years/:id/transfers
  fastify.get('/budget-years/:id/transfers', { preHandler: authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })

    const transfers = await prisma.budgetTransfer.findMany({
      where: { budgetYearId: id },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    })

    return reply.send(transfers)
  })

  // PATCH /budget-years/:id/transfers/:transferId/mark-paid
  fastify.patch('/budget-years/:id/transfers/:transferId/mark-paid', { preHandler: authenticate }, async (request, reply) => {
    const { id, transferId } = request.params as { id: string; transferId: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })
    if (!paymentsOpen(budgetYear)) {
      return reply.status(400).send({ error: 'Retired budget years are read-only', code: 'BUDGET_YEAR_READ_ONLY' })
    }

    const result = MarkPaidSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const transfer = await prisma.budgetTransfer.findUnique({ where: { id: transferId } })
    if (!transfer || transfer.budgetYearId !== id) {
      return reply.status(404).send({ error: 'Transfer not found' })
    }

    const actualAmount = new Decimal(result.data.actualAmount)
    const status = actualAmount.eq(new Decimal(transfer.calculatedAmount.toString())) ? 'PAID' : 'ADJUSTED'

    const updated = await prisma.budgetTransfer.update({
      where: { id: transferId },
      data: {
        actualAmount,
        status,
        paidAt: new Date(),
      },
    })

    await recalculateTransfer(id).catch((err) => fastify.log.error({ err }, 'recalculateTransfer failed'))

    return reply.send(updated)
  })

  // PATCH /budget-years/:id/transfers/:transferId/mark-pending
  fastify.patch('/budget-years/:id/transfers/:transferId/mark-pending', { preHandler: authenticate }, async (request, reply) => {
    const { id, transferId } = request.params as { id: string; transferId: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })
    if (!paymentsOpen(budgetYear)) {
      return reply.status(400).send({ error: 'Retired budget years are read-only', code: 'BUDGET_YEAR_READ_ONLY' })
    }

    const transfer = await prisma.budgetTransfer.findUnique({ where: { id: transferId } })
    if (!transfer || transfer.budgetYearId !== id) {
      return reply.status(404).send({ error: 'Transfer not found' })
    }

    const updated = await prisma.budgetTransfer.update({
      where: { id: transferId },
      data: {
        status: 'PENDING',
        actualAmount: null,
        paidAt: null,
      },
    })

    await recalculateTransfer(id).catch((err) => fastify.log.error({ err }, 'recalculateTransfer failed'))

    return reply.send(updated)
  })

  // GET /budget-years/:id/transfers/breakdown
  // Returns monthly transfer amounts broken down by account and by household member.
  // Optional ?forYear= projects this budget onto a future year that has none (see lib/projectedYear.ts).
  fastify.get('/budget-years/:id/transfers/breakdown', { preHandler: authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })

    const query = z.object({ forYear: z.coerce.number().int().min(2000).max(2100).optional() }).safeParse(request.query)
    if (!query.success) return reply.status(400).send({ error: 'Invalid query parameters' })
    const { forYear } = query.data
    if (forYear && !isFutureYear(forYear)) {
      return reply.status(400).send({ error: 'Pick a year after the current one', code: 'FORECAST_YEAR_NOT_FUTURE' })
    }
    const status = forYear ? 'FUTURE' : budgetYear.status

    const now = new Date()
    const budgetModel = modelForYear(budgetYear.household.budgetModel, status)
    const currentMonth = now.getMonth() + 1
    const currentYear = now.getFullYear()

    // The transfer the dashboard shows: for a standing order this month's, otherwise the next
    // unpaid one, which isn't necessarily this month's.
    const thisMonths = budgetYear.household.transferPaymentMethod === 'AUTOMATIC'
      ? await prisma.budgetTransfer.findFirst({ where: { budgetYearId: id, year: currentYear, month: currentMonth } })
      : null
    // Only the active budget has a transfer to follow up; other years show an average month.
    const shown = status !== 'ACTIVE' ? null : thisMonths ?? await prisma.budgetTransfer.findFirst({
      where: { budgetYearId: id, status: 'PENDING' },
      orderBy: [{ year: 'asc' }, { month: 'asc' }],
    })
    const targetMonth = shown?.month ?? currentMonth
    const targetYear = shown?.year ?? currentYear

    const [expenses, savings, members] = await Promise.all([
      prisma.expense.findMany({
        where: { budgetYearId: id },
        select: {
          id: true,
          monthlyEquivalent: true,
          forwardMonthlyEquivalent: true,
          ownership: true,
          ownedByUserId: true,
          account: { select: { id: true, name: true, type: true } },
          customSplits: { select: { userId: true, pct: true } },
        },
      }),
      prisma.savingsEntry.findMany({
        where: { budgetYearId: id },
        select: {
          id: true,
          monthlyEquivalent: true,
          forwardMonthlyEquivalent: true,
          ownership: true,
          ownedByUserId: true,
          account: { select: { id: true, name: true, type: true } },
          customSplits: { select: { userId: true, pct: true } },
        },
      }),
      prisma.householdMember.findMany({
        where: { household: { budgetYears: { some: { id } } } },
        select: { userId: true, user: { select: { id: true, name: true } } },
      }),
    ])

    // PAY_NO_PAY: the target month's obligations (paid or not), matching its transfer amount
    const obligation = budgetModel === 'PAY_NO_PAY' ? await loadMonthObligations(id, targetYear, targetMonth) : () => undefined
    const itemAmount = (item: { id: string; _kind: 'expense' | 'savings' } & Parameters<typeof resolveEffectiveAmount>[0]) =>
      resolveEffectiveAmount(item, budgetModel, obligation(item._kind, item.id))

    const memberIds = members.map((m) => m.userId)
    const memberCount = memberIds.length

    // Compute income share per member for SHARED expense/savings allocation.
    // Falls back to equal split if no income is allocated.
    const incomeResult = forYear
      ? await calcProjectedIncome(budgetYear, forYear)
      : await calcIncomeForYearDetailed(id, getIncomeReferenceDate(budgetYear.year, budgetYear.status))
    const shares = computeIncomeShares(
      memberIds,
      new Map(incomeResult.members.map((m) => [m.userId, m.monthlyAllocatedGross])),
    )
    const memberShareMap = new Map([...shares].map(([uid, share]) => [uid, share.toNumber()]))

    // Accumulator types
    type AccountKey = string // accountId or '__untagged__'
    const accountMap = new Map<AccountKey, { accountId: string | null; accountName: string; accountType: string | null; total: number }>()
    const memberMap = new Map<string, { userId: string; name: string; byAccount: Map<AccountKey, number> }>()

    for (const m of members) {
      memberMap.set(m.userId, { userId: m.userId, name: m.user.name, byAccount: new Map() })
    }

    const addToAccount = (accountKey: AccountKey, accountId: string | null, accountName: string, accountType: string | null, amount: number) => {
      const existing = accountMap.get(accountKey)
      if (existing) {
        existing.total += amount
      } else {
        accountMap.set(accountKey, { accountId, accountName, accountType, total: amount })
      }
    }

    const addToMember = (userId: string, accountKey: AccountKey, amount: number) => {
      const member = memberMap.get(userId)
      if (!member) return
      member.byAccount.set(accountKey, (member.byAccount.get(accountKey) ?? 0) + amount)
    }

    const taggedExpenses = expenses.map((e) => ({ ...e, _kind: 'expense' as const }))
    const taggedSavings = savings.map((s) => ({ ...s, _kind: 'savings' as const }))
    const allItems = [...taggedExpenses, ...taggedSavings]

    // A transfer that is paid or from a past month keeps its planned amount, while the items below
    // may have changed since: split that amount in the proportions of the current items.
    const itemsTotal = allItems.reduce((sum, item) => sum + itemAmount(item), 0)
    const isSettled = shown !== null && (shown.status !== 'PENDING' || shown.month < effectiveCurrentMonth(shown.year, now))
    const scale = isSettled && itemsTotal > 0 ? parseFloat(shown.calculatedAmount.toString()) / itemsTotal : 1

    for (const item of allItems) {
      const me = itemAmount(item) * scale
      const accountKey = item.account?.id ?? '__untagged__'
      const accountId = item.account?.id ?? null
      const accountName = item.account?.name ?? 'Untagged'
      const accountType = item.account?.type ?? null

      addToAccount(accountKey, accountId, accountName, accountType, me)

      const target = ownershipTarget(item)
      if (target === 'individual') {
        addToMember(item.ownedByUserId!, accountKey, me)
      } else if (target === 'custom') {
        for (const split of item.customSplits) {
          addToMember(split.userId, accountKey, me * parseFloat(split.pct.toString()) / 100)
        }
      } else {
        // SHARED: split by income share (consistent with summary memberSplits)
        for (const uid of memberIds) {
          const share = memberShareMap.get(uid) ?? (memberCount > 0 ? 1 / memberCount : 0)
          addToMember(uid, accountKey, me * share)
        }
      }
    }

    const byAccount = Array.from(accountMap.values()).map((a) => ({
      accountId: a.accountId,
      accountName: a.accountName,
      accountType: a.accountType,
      monthlyAmount: Math.round(a.total * 100) / 100,
    }))

    const byMember = Array.from(memberMap.values()).map((m) => {
      const accountEntries = Array.from(m.byAccount.entries()).map(([key, amount]) => {
        const acct = accountMap.get(key)!
        return {
          accountId: acct.accountId,
          accountName: acct.accountName,
          monthlyAmount: Math.round(amount * 100) / 100,
        }
      })
      const monthlyTotal = Math.round(accountEntries.reduce((s, a) => s + a.monthlyAmount, 0) * 100) / 100
      return { userId: m.userId, name: m.name, monthlyTotal, byAccount: accountEntries }
    })

    return reply.send({ monthlyTotal: Math.round(itemsTotal * scale * 100) / 100, byAccount, byMember })
  })
}
