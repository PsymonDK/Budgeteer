import { FastifyInstance } from 'fastify'
import type { BudgetStatus } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { calcIncomeForYearDetailed, getIncomeReferenceDate } from '../lib/incomeCalc'
import { assertHouseholdAccess } from '../lib/ownership'
import { toNum } from '../lib/decimal'
import { compareExpenses } from '../lib/compareExpenses'

/**
 * Monthly net income of a compared year. A year without income allocations (its own, or the ones
 * a planned year borrows) uses those of the newest year that has some, still with the salaries
 * and bonuses of the compared year.
 */
async function comparedIncome(year: { id: string; year: number; status: BudgetStatus; householdId: string }): Promise<number> {
  const referenceDate = getIncomeReferenceDate(year.year, year.status)
  const income = await calcIncomeForYearDetailed(year.id, referenceDate)
  if (income.allocations.length > 0) return income.totalMonthlyNet.toNumber()

  const fallback = await prisma.budgetYear.findFirst({
    where: { householdId: year.householdId, incomeAllocations: { some: {} } },
    orderBy: { year: 'desc' },
    select: { id: true },
  })
  if (!fallback) return 0
  return (await calcIncomeForYearDetailed(fallback.id, referenceDate, year)).totalMonthlyNet.toNumber()
}

export async function compareRoutes(fastify: FastifyInstance) {
  // GET /households/:id/compare?a=budgetYearIdA&b=budgetYearIdB
  fastify.get('/households/:id/compare', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { a: yearIdA, b: yearIdB } = request.query as { a?: string; b?: string }
    const { sub: userId, role } = request.user

    // Auth
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    if (!yearIdA || !yearIdB) {
      return reply.status(400).send({ error: 'Query params a and b (budget year IDs) are required' })
    }

    // Load both budget years (must belong to this household)
    const [yearA, yearB] = await Promise.all([
      prisma.budgetYear.findFirst({ where: { id: yearIdA, householdId } }),
      prisma.budgetYear.findFirst({ where: { id: yearIdB, householdId } }),
    ])

    if (!yearA) return reply.status(404).send({ error: 'Budget year A not found' })
    if (!yearB) return reply.status(404).send({ error: 'Budget year B not found' })

    // Load expenses for both years
    const [expensesA, expensesB] = await Promise.all([
      prisma.expense.findMany({
        where: { budgetYearId: yearIdA },
        include: { category: { select: { id: true, name: true, icon: true } } },
        orderBy: [{ category: { name: 'asc' } }, { label: 'asc' }],
      }),
      prisma.expense.findMany({
        where: { budgetYearId: yearIdB },
        include: { category: { select: { id: true, name: true, icon: true } } },
        orderBy: [{ category: { name: 'asc' } }, { label: 'asc' }],
      }),
    ])

    // Load savings for both years
    const [savingsA, savingsB] = await Promise.all([
      prisma.savingsEntry.findMany({ where: { budgetYearId: yearIdA } }),
      prisma.savingsEntry.findMany({ where: { budgetYearId: yearIdB } }),
    ])

    const [incomeA, incomeB] = await Promise.all([comparedIncome(yearA), comparedIncome(yearB)])

    const expTotalA = expensesA.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
    const expTotalB = expensesB.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
    const savTotalA = savingsA.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
    const savTotalB = savingsB.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
    const surplusA = incomeA - expTotalA - savTotalA
    const surplusB = incomeB - expTotalB - savTotalB

    const rows = compareExpenses(expensesA, expensesB)

    return reply.send({
      yearA: { id: yearA.id, year: yearA.year, status: yearA.status, simulationName: yearA.simulationName },
      yearB: { id: yearB.id, year: yearB.year, status: yearB.status, simulationName: yearB.simulationName },
      summary: {
        income:   { a: incomeA.toFixed(2),   b: incomeB.toFixed(2),   delta: (incomeB - incomeA).toFixed(2) },
        expenses: { a: expTotalA.toFixed(2),  b: expTotalB.toFixed(2), delta: (expTotalB - expTotalA).toFixed(2) },
        savings:  { a: savTotalA.toFixed(2),  b: savTotalB.toFixed(2), delta: (savTotalB - savTotalA).toFixed(2) },
        surplus:  { a: surplusA.toFixed(2),   b: surplusB.toFixed(2),  delta: (surplusB - surplusA).toFixed(2) },
      },
      expenses: rows,
    })
  })
}
