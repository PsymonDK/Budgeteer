import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { authenticate } from '../plugins/authenticate'
import { assertHouseholdAccess } from '../lib/ownership'
import { findNextChange, loadForecast, type ForecastError } from '../lib/forecastData'

const ForecastQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  basisId: z.cuid().optional(),
})

const NOT_FOUND: Record<ForecastError, { error: string; code?: string }> = {
  HOUSEHOLD_NOT_FOUND: { error: 'Household not found' },
  BASIS_NOT_FOUND: { error: 'Budget year not found' },
  NO_BUDGET_YEAR: { error: 'This household has no budget year to forecast from', code: 'NO_BUDGET_YEAR' },
}

export async function forecastRoutes(fastify: FastifyInstance) {
  // GET /households/:id/forecast?year=2027&basisId= — read-only, nothing is stored
  fastify.get('/households/:id/forecast', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user

    const query = ForecastQuerySchema.safeParse(request.query)
    if (!query.success) return reply.status(400).send({ error: 'Invalid query parameters' })

    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    if (query.data.year < new Date().getFullYear()) {
      return reply.status(400).send({ error: 'Pick the current year or a later one', code: 'FORECAST_YEAR_PAST' })
    }

    const result = await loadForecast({ householdId, userId, ...query.data })
    if (result.error) return reply.status(404).send(NOT_FOUND[result.error])
    return reply.send(result.forecast)
  })

  // GET /households/:id/next-change — the next month in which income or an expense changes
  fastify.get('/households/:id/next-change', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return
    return reply.send({ nextChange: await findNextChange(householdId, userId) })
  })
}
