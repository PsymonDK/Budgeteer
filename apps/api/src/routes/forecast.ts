import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma, notDeleted } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { assertHouseholdAccess } from '../lib/ownership'
import { JOB_INCOME_INCLUDE } from '../lib/incomeCalc'
import { linesForLaterYear } from '../lib/priceLines'
import { buildForecast, findUnallocatedJobs, pickAllocationYear, pickForecastBasis } from '../lib/forecast'

const ForecastQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  basisId: z.cuid().optional(),
})

export async function forecastRoutes(fastify: FastifyInstance) {
  // GET /households/:id/forecast?year=2027&basisId= — read-only, nothing is stored
  fastify.get('/households/:id/forecast', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user

    const query = ForecastQuerySchema.safeParse(request.query)
    if (!query.success) return reply.status(400).send({ error: 'Invalid query parameters' })
    const { year, basisId } = query.data

    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    if (year <= new Date().getFullYear()) {
      return reply.status(400).send({ error: 'Pick a year after the current one', code: 'FORECAST_YEAR_NOT_FUTURE' })
    }

    const household = await prisma.household.findUnique({
      where: { id: householdId },
      include: {
        members: { include: { user: { select: { id: true, name: true } } }, orderBy: { joinedAt: 'asc' } },
        budgetYears: {
          include: {
            _count: {
              select: { expenses: { where: notDeleted }, savingsEntries: { where: notDeleted }, incomeAllocations: true },
            },
          },
        },
      },
    })
    if (!household) return reply.status(404).send({ error: 'Household not found' })

    const years = household.budgetYears.map((y) => ({
      id: y.id,
      year: y.year,
      status: y.status,
      simulationName: y.simulationName,
      entryCount: y._count.expenses + y._count.savingsEntries,
      allocationCount: y._count.incomeAllocations,
    }))
    const basis = basisId ? years.find((y) => y.id === basisId) : pickForecastBasis(years, year)
    if (!basis) {
      return basisId
        ? reply.status(404).send({ error: 'Budget year not found' })
        : reply.status(404).send({ error: 'This household has no budget year to forecast from', code: 'NO_BUDGET_YEAR' })
    }
    const allocationYear = pickAllocationYear(years, basis.id)

    const [expenses, savings, allocations, myJobs] = await Promise.all([
      prisma.expense.findMany({ where: { budgetYearId: basis.id }, include: { customSplits: true } }),
      prisma.savingsEntry.findMany({ where: { budgetYearId: basis.id }, include: { customSplits: true } }),
      allocationYear
        ? prisma.householdIncomeAllocation.findMany({
            where: { budgetYearId: allocationYear.id },
            include: { job: { include: JOB_INCOME_INCLUDE } },
          })
        : [],
      // Only the caller's own jobs: whether other members share a job is theirs to tell
      household.members.some((m) => m.userId === userId)
        ? prisma.job.findMany({ where: { userId }, select: { id: true, name: true, startDate: true, endDate: true } })
        : [],
    ])

    const describe = (y: (typeof years)[number]) => ({ id: y.id, year: y.year, status: y.status, simulationName: y.simulationName })
    const allocatedJobIds = new Set(allocations.map((a) => a.jobId))

    return reply.send({
      basis: describe(basis),
      allocationYear: allocationYear ? describe(allocationYear) : null,
      unallocatedJobs: findUnallocatedJobs(myJobs, allocatedJobIds, year).map((j) => ({ id: j.id, name: j.name })),
      ...buildForecast({
        year,
        budgetModel: household.budgetModel,
        members: household.members.map((m) => ({ userId: m.userId, name: m.user.name })),
        allocations: allocations.map((a) => ({ job: a.job, userId: a.job.userId, allocationPct: a.allocationPct })),
        expenses: year > basis.year ? linesForLaterYear(expenses) : expenses,
        savings,
      }),
    })
  })
}
