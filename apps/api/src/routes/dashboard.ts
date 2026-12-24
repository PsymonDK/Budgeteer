import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma, notDeleted } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { Decimal } from '@prisma/client/runtime/client'
import { calcIncomeForYear, calcIncomeForYearDetailed, getIncomeReferenceDate } from '../lib/incomeCalc'
import { assertHouseholdAccess, modelForYear, partitionByOwnership, resolveEffectiveAmount } from '../lib/ownership'
import { toNum } from '../lib/decimal'
import { incomeSplitPct } from '../lib/calculations'
import { pickDefaultBudgetYear } from '../lib/budgetYearSelection'
import { computeIncomeShares, formatSharePct, splitByShares } from '../lib/incomeShare'
import { loadMonthObligations } from '../lib/budgetTransfer'
import { buildIncomeFlow } from '../lib/incomeFlow'
import { findOpenPreviousYear, missingBudgetYear, paymentsOpen } from '../lib/yearEnd'
import { linesForLaterYear } from '../lib/priceLines'
import { calcProjectedIncome, findBudgetForFutureYear, isFutureYear } from '../lib/projectedYear'

export async function dashboardRoutes(fastify: FastifyInstance) {
  // ── GET /me/summary ──────────────────────────────────────────────────────────
  // Aggregated overview across all households the user belongs to
  fastify.get('/me/summary', { preHandler: authenticate }, async (request, reply) => {
    const { sub: userId } = request.user

    const memberships = await prisma.householdMember.findMany({
      where: { userId },
      include: {
        household: {
          include: { _count: { select: { members: true } } },
        },
      },
      orderBy: { joinedAt: 'asc' },
    })

    const householdSummaries = await Promise.all(
      memberships.map(async (m) => {
        const h = m.household

        const defaultYears = await prisma.budgetYear.findMany({
          where: { householdId: h.id, status: { in: ['ACTIVE', 'FUTURE'] } },
          orderBy: { year: 'asc' },
        })
        const activeBY = pickDefaultBudgetYear(defaultYears)

        if (!activeBY) {
          return {
            id: h.id, name: h.name, myRole: m.role, memberCount: h._count.members,
            monthlyGrossIncome: '0.00', monthlyIncome: '0.00', monthlyExpenses: '0.00', monthlySavings: '0.00', monthlySurplus: '0.00',
            budgetYear: null,
            warnings: { expensesExceedIncome: false, noSavings: false },
            previousYear: null,
          }
        }

        const refDate = getIncomeReferenceDate(activeBY.year, activeBY.status)
        const incomeResult = await calcIncomeForYear(activeBY.id, refDate)
        const totalGrossIncome = incomeResult.totalMonthlyGross
        const totalIncome = incomeResult.totalMonthlyNet
        const householdNetIncome = incomeResult.totalMonthlyNet

        const [expenses, savingsEntries] = await Promise.all([
          prisma.expense.findMany({ where: { budgetYearId: activeBY.id }, select: { monthlyEquivalent: true } }),
          prisma.savingsEntry.findMany({ where: { budgetYearId: activeBY.id }, select: { monthlyEquivalent: true } }),
        ])
        const totalExpenses = expenses.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
        const totalSavings = savingsEntries.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)

        // Previous retired budget year for period comparison
        const previousBY = await prisma.budgetYear.findFirst({
          where: { householdId: h.id, status: 'RETIRED', year: { lt: activeBY.year } },
          orderBy: { year: 'desc' },
        })

        let previousYear = null
        if (previousBY) {
          const prevRef = getIncomeReferenceDate(previousBY.year, previousBY.status)
          const prevIncome = await calcIncomeForYear(previousBY.id, prevRef)
          const [prevExp, prevSav] = await Promise.all([
            prisma.expense.findMany({ where: { budgetYearId: previousBY.id }, select: { monthlyEquivalent: true } }),
            prisma.savingsEntry.findMany({ where: { budgetYearId: previousBY.id }, select: { monthlyEquivalent: true } }),
          ])
          const prevTotalExpenses = prevExp.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
          const prevTotalSavings = prevSav.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
          previousYear = {
            year: previousBY.year,
            monthlyGrossIncome: prevIncome.totalMonthlyGross.toFixed(2),
            monthlyIncome: prevIncome.totalMonthlyNet.toFixed(2),
            monthlyExpenses: prevTotalExpenses.toFixed(2),
            monthlySavings: prevTotalSavings.toFixed(2),
            monthlySurplus: (prevIncome.totalMonthlyNet - prevTotalExpenses - prevTotalSavings).toFixed(2),
          }
        }

        return {
          id: h.id, name: h.name, myRole: m.role, memberCount: h._count.members,
          monthlyGrossIncome: totalGrossIncome.toFixed(2),
          monthlyIncome: totalIncome.toFixed(2),
          monthlyExpenses: totalExpenses.toFixed(2),
          monthlySavings: totalSavings.toFixed(2),
          monthlySurplus: (householdNetIncome - totalExpenses - totalSavings).toFixed(2),
          budgetYear: { id: activeBY.id, year: activeBY.year, status: activeBY.status },
          warnings: {
            expensesExceedIncome: totalExpenses > totalIncome && totalIncome > 0,
            noSavings: savingsEntries.length === 0,
          },
          previousYear,
        }
      })
    )

    // Aggregate totals across all households
    const totalGrossIncome = householdSummaries.reduce((s, h) => s + parseFloat(h.monthlyGrossIncome), 0)
    const totalIncome = householdSummaries.reduce((s, h) => s + parseFloat(h.monthlyIncome), 0)
    const totalExpenses = householdSummaries.reduce((s, h) => s + parseFloat(h.monthlyExpenses), 0)
    const totalSavings = householdSummaries.reduce((s, h) => s + parseFloat(h.monthlySavings), 0)

    const withPrev = householdSummaries.filter((h) => h.previousYear !== null)
    const prevTotalGrossIncome = withPrev.reduce((s, h) => s + parseFloat(h.previousYear!.monthlyGrossIncome), 0)
    const prevTotalIncome = withPrev.reduce((s, h) => s + parseFloat(h.previousYear!.monthlyIncome), 0)
    const prevTotalExpenses = withPrev.reduce((s, h) => s + parseFloat(h.previousYear!.monthlyExpenses), 0)
    const prevTotalSavings = withPrev.reduce((s, h) => s + parseFloat(h.previousYear!.monthlySavings), 0)

    return reply.send({
      totals: {
        monthlyGrossIncome: totalGrossIncome.toFixed(2),
        monthlyIncome: totalIncome.toFixed(2),
        monthlyExpenses: totalExpenses.toFixed(2),
        monthlySavings: totalSavings.toFixed(2),
        monthlySurplus: (totalIncome - totalExpenses - totalSavings).toFixed(2),
      },
      previousTotals: withPrev.length > 0 ? {
        monthlyGrossIncome: prevTotalGrossIncome.toFixed(2),
        monthlyIncome: prevTotalIncome.toFixed(2),
        monthlyExpenses: prevTotalExpenses.toFixed(2),
        monthlySavings: prevTotalSavings.toFixed(2),
        monthlySurplus: (prevTotalIncome - prevTotalExpenses - prevTotalSavings).toFixed(2),
      } : null,
      householdCount: householdSummaries.length,
      households: householdSummaries,
    })
  })

  // ── GET /households/:id/summary ─────────────────────────────────────────────
  // Optional ?budgetYearId= to view any year (including retired) as read-only, or ?year= for a
  // future year that may not have a budget yet: it is then projected from the forecast's basis
  fastify.get('/households/:id/summary', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const queryResult = z.object({
      budgetYearId: z.cuid().optional(),
      year: z.coerce.number().int().min(2000).max(2100).optional(),
    }).refine((q) => !(q.budgetYearId && q.year)).safeParse(request.query)
    if (!queryResult.success) return reply.status(400).send({ error: 'Invalid query parameters' })
    const { budgetYearId: requestedYearId, year: futureYear } = queryResult.data
    const isDefaultView = !requestedYearId && !futureYear
    const { sub: userId, role } = request.user

    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    if (futureYear && !isFutureYear(futureYear)) {
      return reply.status(400).send({ error: 'Pick a year after the current one', code: 'FORECAST_YEAR_NOT_FUTURE' })
    }

    // Get household + members
    const household = await prisma.household.findUnique({
      where: { id: householdId },
      include: {
        members: {
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: { joinedAt: 'asc' },
        },
      },
    })
    if (!household) return reply.status(404).send({ error: 'Household not found' })

    // Resolve budget year — specific or default active/future
    let activeBudgetYear
    // The budget a future year without one is projected from
    let basedOn = null
    if (requestedYearId) {
      activeBudgetYear = await prisma.budgetYear.findFirst({
        where: { id: requestedYearId, householdId },
      })
      if (!activeBudgetYear) return reply.status(404).send({ error: 'Budget year not found' })
    } else if (futureYear) {
      const found = await findBudgetForFutureYear(householdId, futureYear)
      if (!found) {
        return reply.status(404).send({ error: 'This household has no budget year to forecast from', code: 'NO_BUDGET_YEAR' })
      }
      if (found.projected) basedOn = found.budget
      activeBudgetYear = found.projected ? { ...found.budget, year: futureYear, status: 'FUTURE' as const } : found.budget
    } else {
      const defaultYears = await prisma.budgetYear.findMany({
        where: { householdId, status: { in: ['ACTIVE', 'FUTURE'] } },
        orderBy: { year: 'asc' },
      })
      activeBudgetYear = pickDefaultBudgetYear(defaultYears)
    }

    // Around New Year: last year's budget while it has payments left to mark, and the budget
    // year that should exist by now but doesn't. Not part of a historical view.
    const [previousYearOpen, regularYears] = !isDefaultView ? [null, []] : await Promise.all([
      findOpenPreviousYear(householdId),
      prisma.budgetYear.findMany({ where: { householdId, status: { not: 'SIMULATION' } }, select: { year: true, status: true } }),
    ])
    const yearEnd = { previousYearOpen, missingBudgetYear: missingBudgetYear(regularYears) }

    if (!activeBudgetYear) {
      return reply.send({
        budgetYear: null,
        basedOn: null,
        allocationsFrom: null,
        ...yearEnd,
        income: { totalMonthly: '0.00', members: [] },
        expenses: { totalMonthly: '0.00', items: [], byCategory: [] },
        savings: { totalMonthly: '0.00' },
        surplus: '0.00',
        incomeSplit: null,
        memberSplits: [],
        warnings: {
          expensesExceedIncome: false,
          noSavings: false,
          unnamedSimulations: false,
        },
      })
    }

    // ── Income ──────────────────────────────────────────────────────────────
    const referenceDate = getIncomeReferenceDate(activeBudgetYear.year, activeBudgetYear.status)
    const incomeResult = basedOn
      ? await calcProjectedIncome(basedOn, activeBudgetYear.year)
      : await calcIncomeForYearDetailed(activeBudgetYear.id, referenceDate)
    const totalMonthlyIncome = incomeResult.totalMonthlyNet.toNumber()
    const memberGrossMap = new Map(incomeResult.members.map((m) => [m.userId, m.monthlyAllocatedGross]))
    const memberNetMap = new Map(incomeResult.members.map((m) => [m.userId, m.monthlyAllocatedNet]))
    // Unrounded income shares (equal split when no income is allocated, like
    // /transfers/breakdown); sharePct is rounded for display only.
    const memberShares = computeIncomeShares(household.members.map((m) => m.userId), memberGrossMap)
    const incomeMembers = household.members.map((m) => {
      const allocatedGross = memberGrossMap.get(m.userId) ?? new Decimal(0)
      const allocatedNet = memberNetMap.get(m.userId) ?? new Decimal(0)
      return {
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        monthlyAllocated: allocatedNet.toFixed(2),
        monthlyAllocatedGross: allocatedGross.toFixed(2),
        monthlyAllocatedNet: allocatedNet.toFixed(2),
        sharePct: formatSharePct(memberShares.get(m.userId)),
      }
    })

    // ── Expenses ─────────────────────────────────────────────────────────────
    const storedExpenses = await prisma.expense.findMany({
      where: { budgetYearId: activeBudgetYear.id },
      include: {
        category: { select: { id: true, name: true, icon: true } },
        ownedBy: { select: { id: true, name: true } },
        customSplits: true,
        account: { select: { id: true, name: true, type: true } },
      },
      orderBy: [{ category: { name: 'asc' } }, { label: 'asc' }],
    })
    const expenses = basedOn && activeBudgetYear.year > basedOn.year ? linesForLaterYear(storedExpenses) : storedExpenses
    const totalMonthlyExpenses = expenses.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)

    const byCategoryMap = new Map<string, { categoryId: string; categoryName: string; categoryIcon: string | null; totalMonthly: number }>()
    for (const e of expenses) {
      const existing = byCategoryMap.get(e.categoryId) ?? { categoryId: e.categoryId, categoryName: e.category.name, categoryIcon: e.category.icon, totalMonthly: 0 }
      existing.totalMonthly += toNum(e.monthlyEquivalent)
      byCategoryMap.set(e.categoryId, existing)
    }
    const byCategory = [...byCategoryMap.values()]
      .sort((a, b) => b.totalMonthly - a.totalMonthly)
      .map((c) => ({ ...c, totalMonthly: c.totalMonthly.toFixed(2) }))

    const byAccountMap = new Map<string, { accountId: string; accountName: string; accountType: string; totalMonthly: number }>()
    for (const e of expenses) {
      if (!e.accountId || !e.account) continue
      const existing = byAccountMap.get(e.accountId) ?? {
        accountId: e.accountId,
        accountName: e.account.name,
        accountType: e.account.type,
        totalMonthly: 0,
      }
      existing.totalMonthly += toNum(e.monthlyEquivalent)
      byAccountMap.set(e.accountId, existing)
    }
    const byAccount = [...byAccountMap.values()]
      .sort((a, b) => b.totalMonthly - a.totalMonthly)
      .map((a) => ({ ...a, totalMonthly: a.totalMonthly.toFixed(2) }))

    // ── Savings ──────────────────────────────────────────────────────────────
    const savingsEntries = await prisma.savingsEntry.findMany({
      where: { budgetYearId: activeBudgetYear.id },
      include: { customSplits: true },
    })
    const totalMonthlySavings = savingsEntries.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)

    // ── Budget-model-aware member obligation splits ───────────────────────────
    // Fetch current-month occurrences for PAY_NO_PAY so per-member obligations
    // reflect carried amounts rather than the annual-average monthlyEquivalent.
    const now = new Date()
    const budgetModel = modelForYear(household.budgetModel, activeBudgetYear.status)
    const obligation = budgetModel === 'PAY_NO_PAY'
      ? await loadMonthObligations(activeBudgetYear.id, now.getFullYear(), now.getMonth() + 1)
      : () => undefined

    const expensesWithEffective = expenses.map((e) => ({
      ...e,
      effectiveAmount: resolveEffectiveAmount(e, budgetModel, obligation('expense', e.id)),
    }))
    const savingsWithEffective = savingsEntries.map((s) => ({
      ...s,
      effectiveAmount: resolveEffectiveAmount(s, budgetModel, obligation('savings', s.id)),
    }))

    const { shared: sharedPool, individual: individualOwedMap, custom: customExpensesMap } = partitionByOwnership(expensesWithEffective, (e) => e.effectiveAmount)
    const { shared: sharedSavingsPoolEff, individual: individualSavingsMapEff, custom: customSavingsMapEff } = partitionByOwnership(savingsWithEffective, (s) => s.effectiveAmount)

    // ── Surplus + splits ─────────────────────────────────────────────────────
    const surplus = totalMonthlyIncome - totalMonthlyExpenses - totalMonthlySavings
    // Shared pools split by unrounded share into cents that add up to the pool
    const sharedOwedMap = splitByShares(sharedPool, memberShares)
    const sharedSavingsOwedMap = splitByShares(sharedSavingsPoolEff, memberShares)
    const cents = (v: number) => new Decimal(v).toDecimalPlaces(2)
    const memberSplits = incomeMembers.map((m) => {
      const sharedOwed = sharedOwedMap.get(m.userId) ?? new Decimal(0)
      const individualOwed = cents(individualOwedMap.get(m.userId) ?? 0)
      const customOwed = cents(customExpensesMap.get(m.userId) ?? 0)
      const sharedSavingsOwed = sharedSavingsOwedMap.get(m.userId) ?? new Decimal(0)
      const individualSavingsOwed = cents(individualSavingsMapEff.get(m.userId) ?? 0)
      const customSavingsOwed = cents(customSavingsMapEff.get(m.userId) ?? 0)
      const totalSavingsOwed = sharedSavingsOwed.plus(individualSavingsOwed).plus(customSavingsOwed)
      return {
        userId: m.userId,
        name: m.name,
        sharePct: m.sharePct,
        monthlyIncomeAllocated: m.monthlyAllocated,
        monthlySharedOwed: sharedOwed.toFixed(2),
        monthlyIndividualOwed: individualOwed.toFixed(2),
        monthlyCustomOwed: customOwed.toFixed(2),
        monthlyTotalOwed: sharedOwed.plus(individualOwed).plus(customOwed).plus(totalSavingsOwed).toFixed(2),
        monthlySavingsSharedOwed: sharedSavingsOwed.toFixed(2),
        monthlySavingsIndividualOwed: individualSavingsOwed.toFixed(2),
        monthlySavingsCustomOwed: customSavingsOwed.toFixed(2),
        monthlySavingsTotalOwed: totalSavingsOwed.toFixed(2),
      }
    })

    // ── Warnings (only relevant for active/future, not historical views) ──────
    const unnamedSimulations = !isDefaultView ? 0 : await prisma.budgetYear.count({
      where: { householdId, status: 'SIMULATION', simulationName: null },
    })
    const warnings = {
      expensesExceedIncome: totalMonthlyExpenses > totalMonthlyIncome && totalMonthlyIncome > 0,
      noSavings: savingsEntries.length === 0,
      unnamedSimulations: unnamedSimulations > 0,
    }

    return reply.send({
      // A projected year has no budget, so no id
      budgetYear: {
        id: basedOn ? null : activeBudgetYear.id,
        year: activeBudgetYear.year,
        status: activeBudgetYear.status,
        paymentsOpen: !basedOn && paymentsOpen(activeBudgetYear, now),
      },
      basedOn: basedOn && { id: basedOn.id, year: basedOn.year, status: basedOn.status, simulationName: basedOn.simulationName },
      // The year whose income allocations are used while a future year or simulation has none
      allocationsFrom: incomeResult.allocationsFrom,
      ...yearEnd,
      income: { totalMonthly: totalMonthlyIncome.toFixed(2), members: incomeMembers },
      expenses: {
        totalMonthly: totalMonthlyExpenses.toFixed(2),
        items: expenses.map((e) => ({
          id: e.id, label: e.label, amount: e.amount, frequency: e.frequency,
          frequencyPeriod: e.frequencyPeriod, monthlyEquivalent: e.monthlyEquivalent,
          notes: e.notes, category: e.category,
          ownership: e.ownership, ownedByUserId: e.ownedByUserId, ownedBy: e.ownedBy,
          customSplits: e.customSplits,
        })),
        byCategory,
        byAccount,
      },
      savings: { totalMonthly: totalMonthlySavings.toFixed(2) },
      surplus: surplus.toFixed(2),
      // Savings as a percentage of net income (null without income)
      savingsRate: totalMonthlyIncome > 0 ? ((totalMonthlySavings / totalMonthlyIncome) * 100).toFixed(1) : null,
      // Expenses / savings / surplus as shares of net income, for the dashboard's income split bar
      incomeSplit: incomeSplitPct(totalMonthlyIncome, totalMonthlyExpenses, totalMonthlySavings),
      incomeFlow: buildIncomeFlow(
        incomeMembers.map((m) => ({ userId: m.userId, name: m.name, net: memberNetMap.get(m.userId) ?? new Decimal(0) })),
        byCategory.map((c) => ({ categoryId: c.categoryId, categoryName: c.categoryName, total: new Decimal(c.totalMonthly) })),
        new Decimal(totalMonthlySavings.toFixed(2)),
        new Decimal(surplus.toFixed(2)),
      ),
      memberSplits,
      warnings,
    })
  })

  // ── GET /households/:id/trends ──────────────────────────────────────────────
  // Year-over-year income / expenses / savings for all non-simulation budget years
  fastify.get('/households/:id/trends', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user

    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const household = await prisma.household.findUnique({
      where: { id: householdId },
      include: { members: true },
    })
    if (!household) return reply.status(404).send({ error: 'Household not found' })

    const years = await prisma.budgetYear.findMany({
      where: { householdId, status: { not: 'SIMULATION' } },
      include: {
        expenses: { where: notDeleted, include: { category: { select: { id: true, name: true, icon: true } } } },
        savingsEntries: { where: notDeleted },
      },
      orderBy: { year: 'asc' },
    })

    const rows = await Promise.all(
      years.map(async (y) => {
        const refDate = getIncomeReferenceDate(y.year, y.status)
        const incomeResult = await calcIncomeForYear(y.id, refDate)
        const totalIncome = incomeResult.totalMonthlyNet
        const totalExpenses = y.expenses.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
        const totalSavings = y.savingsEntries.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)

        // Category breakdown for this year
        const catMap = new Map<string, { categoryId: string; categoryName: string; categoryIcon: string | null; totalMonthly: number }>()
        for (const e of y.expenses) {
          const cur = catMap.get(e.categoryId) ?? { categoryId: e.categoryId, categoryName: e.category.name, categoryIcon: e.category.icon, totalMonthly: 0 }
          cur.totalMonthly += toNum(e.monthlyEquivalent)
          catMap.set(e.categoryId, cur)
        }

        return {
          budgetYearId: y.id,
          year: y.year,
          status: y.status,
          totalMonthlyIncome: totalIncome.toFixed(2),
          totalMonthlyExpenses: totalExpenses.toFixed(2),
          totalMonthlySavings: totalSavings.toFixed(2),
          surplus: (totalIncome - totalExpenses - totalSavings).toFixed(2),
          expensesByCategory: [...catMap.values()]
            .sort((a, b) => b.totalMonthly - a.totalMonthly)
            .map((c) => ({ ...c, totalMonthly: c.totalMonthly.toFixed(2) })),
        }
      })
    )

    return reply.send(rows)
  })
}
