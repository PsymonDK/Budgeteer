import { FastifyInstance } from 'fastify'
import { prisma } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { calcIncomeForYear, getIncomeReferenceDate } from '../lib/incomeCalc'
import { assertHouseholdAccess } from '../lib/ownership'
import { toNum } from '../lib/decimal'
import { compareExpenses } from '../lib/compareExpenses'

async function resolveAllocationYearId(
  budgetYearId: string,
  householdId: string
): Promise<string> {
  const count = await prisma.householdIncomeAllocation.count({
    where: { budgetYearId },
  })
  if (count > 0) return budgetYearId

  const fallback = await prisma.budgetYear.findFirst({
    where: { householdId, incomeAllocations: { some: {} } },
    orderBy: { year: 'desc' },
    select: { id: true },
  })
  return fallback?.id ?? budgetYearId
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

    // Income: resolve allocation year IDs (fall back to most recent year with
    // allocations if the requested year has none), then compute income at the
    // reference date of the *actual* compared year so salary snapshots stay correct.
    const [allocYearIdA, allocYearIdB] = await Promise.all([
      resolveAllocationYearId(yearIdA, yearA.householdId),
      resolveAllocationYearId(yearIdB, yearB.householdId),
    ])
    const [incomeResultA, incomeResultB] = await Promise.all([
      calcIncomeForYear(allocYearIdA, getIncomeReferenceDate(yearA.year, yearA.status)),
      calcIncomeForYear(allocYearIdB, getIncomeReferenceDate(yearB.year, yearB.status)),
    ])
    const incomeA = incomeResultA.totalMonthlyNet
    const incomeB = incomeResultB.totalMonthlyNet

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
