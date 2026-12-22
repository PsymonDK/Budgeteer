import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Decimal } from '@prisma/client/runtime/client'
import { prisma, notDeleted } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { calcMonthlyInBase } from '../lib/calculations'
import { resolveSaveRate, BASE_CURRENCY } from '../lib/currency'
import { calcIncomeForYear, getIncomeReferenceDate } from '../lib/incomeCalc'
import { assertBudgetYearAccess, assertHouseholdAccess, findUsableCategory, validateAccountAccess, validateOwnership } from '../lib/ownership'
import { toNum } from '../lib/decimal'
import { recalculateTransfer } from '../lib/budgetTransfer'

// ── Schemas ───────────────────────────────────────────────────────────────────

const FrequencyEnum = z.enum(['WEEKLY', 'FORTNIGHTLY', 'MONTHLY', 'QUARTERLY', 'BIANNUAL', 'ANNUAL'])
const OwnershipEnum = z.enum(['SHARED', 'INDIVIDUAL', 'CUSTOM'])
// How it's paid: AUTOMATIC items are treated as paid at Pay/No-pay month close; MANUAL ones are ticked off
const PaymentMethodEnum = z.enum(['AUTOMATIC', 'MANUAL'])

const CustomSplitSchema = z.object({
  userId: z.string(),
  pct: z.number().min(0).max(100),
})

const SavingsBaseSchema = z.object({
  label: z.string().min(1).max(200),
  amount: z.number().positive(),
  frequency: FrequencyEnum,
  // Day of the month it's paid, for the dashboard's payments timeline; null clears it
  dueDay: z.number().int().min(1).max(31).nullable().optional(),
  paymentMethod: PaymentMethodEnum,
  // null clears an optional field on update
  notes: z.string().nullable().optional(),
  currencyCode: z.string().length(3).optional(),
  ownership: OwnershipEnum,
  ownedByUserId: z.string().nullable().optional(),
  categoryId: z.string().nullable().optional(),
  customSplits: z.array(CustomSplitSchema).optional(),
  accountId: z.string().nullable().optional(),
})

// The default lives only on the create schema: Zod 4 applies defaults inside
// .partial() too, so an update without `ownership` would reset it to SHARED.
export const CreateSavingsSchema = SavingsBaseSchema.extend({ ownership: OwnershipEnum.default('SHARED'), paymentMethod: PaymentMethodEnum.default('AUTOMATIC') })

export const UpdateSavingsSchema = SavingsBaseSchema.partial().refine(
  (d) => Object.keys(d).length > 0,
  { message: 'At least one field is required' }
)

export const BulkUpdateSavingsSchema = z.object({
  ids: z.array(z.string()).min(1, { message: 'At least one savings ID required' }),
  paymentMethod: PaymentMethodEnum.optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
}).refine(
  (d) => d.categoryId !== undefined || d.accountId !== undefined || d.paymentMethod !== undefined,
  { message: 'At least one field to update is required' }
)

const savingsInclude = {
  category: { select: { id: true, name: true, icon: true, categoryType: true } },
  ownedBy: { select: { id: true, name: true } },
  customSplits: { include: { user: { select: { id: true, name: true } } } },
  account: { select: { id: true, name: true, type: true } },
} as const

// ── Routes ────────────────────────────────────────────────────────────────────

export async function savingsRoutes(fastify: FastifyInstance) {
  // GET /budget-years/:id/savings
  fastify.get('/budget-years/:id/savings', { preHandler: authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })

    const entries = await prisma.savingsEntry.findMany({
      where: { budgetYearId: id },
      include: savingsInclude,
      orderBy: { label: 'asc' },
    })

    return reply.send(entries)
  })

  // POST /budget-years/:id/savings
  fastify.post('/budget-years/:id/savings', { preHandler: authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })
    if (budgetYear.status === 'RETIRED') return reply.status(400).send({ error: 'Retired budget years are read-only' })

    const result = CreateSavingsSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const { label, amount, frequency, dueDay, paymentMethod, notes, currencyCode, ownership, ownedByUserId, categoryId, customSplits, accountId } = result.data

    if (categoryId) {
      const category = await findUsableCategory(categoryId, budgetYear.householdId, 'SAVINGS')
      if (!category) return reply.status(400).send({ error: 'Category not found' })
    }

    if (accountId) {
      const accountError = await validateAccountAccess(accountId, budgetYear.householdId, userId)
      if (accountError) return reply.status(400).send({ error: accountError })
    }

    const ownershipError = await validateOwnership(ownership, ownedByUserId, customSplits, budgetYear.householdId)
    if (ownershipError) return reply.status(400).send({ error: ownershipError })

    const currency = currencyCode ? currencyCode.toUpperCase() : BASE_CURRENCY
    const resolved = await resolveSaveRate(currency)
    if (!resolved) return reply.status(400).send({ error: `No exchange rate found for ${currency}` })
    const { rate } = resolved

    const monthlyEquivalent = calcMonthlyInBase(amount, rate, frequency)

    const entry = await prisma.$transaction(async (tx) => {
      const created = await tx.savingsEntry.create({
        data: {
          budgetYearId: id,
          label,
          amount: new Decimal(amount),
          frequency,
          monthlyEquivalent,
          dueDay: dueDay ?? null,
          paymentMethod,
          notes,
          currencyCode: currency !== BASE_CURRENCY ? currency : null,
          originalAmount: currency !== BASE_CURRENCY ? new Decimal(amount) : null,
          rateUsed: currency !== BASE_CURRENCY ? rate : null,
          ownership,
          ownedByUserId: ownership === 'INDIVIDUAL' ? (ownedByUserId ?? null) : null,
          categoryId: categoryId ?? null,
          accountId: accountId ?? null,
        },
        include: savingsInclude,
      })

      if (ownership === 'CUSTOM' && customSplits?.length) {
        await tx.savingsCustomSplit.createMany({
          data: customSplits.map((s) => ({
            savingsEntryId: created.id,
            userId: s.userId,
            pct: new Decimal(s.pct),
          })),
        })
        return tx.savingsEntry.findUniqueOrThrow({ where: { id: created.id }, include: savingsInclude })
      }

      return created
    })

    await recalculateTransfer(id).catch((err) => fastify.log.error({ err }, 'recalculateTransfer failed'))
    return reply.status(201).send(entry)
  })

  // PUT /budget-years/:id/savings/:entryId
  fastify.put('/budget-years/:id/savings/:entryId', { preHandler: authenticate }, async (request, reply) => {
    const { id, entryId } = request.params as { id: string; entryId: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })
    if (budgetYear.status === 'RETIRED') return reply.status(400).send({ error: 'Retired budget years are read-only' })

    const existing = await prisma.savingsEntry.findFirst({ where: { id: entryId, budgetYearId: id } })
    if (!existing) return reply.status(404).send({ error: 'Savings entry not found' })

    const result = UpdateSavingsSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const { ownership, ownedByUserId, categoryId, customSplits, accountId, ...data } = result.data

    if (categoryId) {
      const category = await findUsableCategory(categoryId, budgetYear.householdId, 'SAVINGS', existing.categoryId)
      if (!category) return reply.status(400).send({ error: 'Category not found' })
    }

    if (accountId) {
      const accountError = await validateAccountAccess(accountId, budgetYear.householdId, userId, existing.accountId)
      if (accountError) return reply.status(400).send({ error: accountError })
    }

    const newOwnership = ownership ?? existing.ownership
    const newOwnedByUserId = ownedByUserId !== undefined ? ownedByUserId : existing.ownedByUserId

    // Only when the request changes it: a new name mustn't fail because the owner has left
    const changesOwnership = ownership !== undefined || ownedByUserId !== undefined || customSplits !== undefined
    const ownershipError = changesOwnership
      ? await validateOwnership(newOwnership, newOwnedByUserId, customSplits, budgetYear.householdId)
      : null
    if (ownershipError) return reply.status(400).send({ error: ownershipError })

    const newCurrency = data.currencyCode ? data.currencyCode.toUpperCase()
      : (existing.currencyCode ?? BASE_CURRENCY)
    // A locked rate is kept only while the currency is unchanged
    const resolved = await resolveSaveRate(newCurrency, existing)
    if (!resolved) return reply.status(400).send({ error: `No exchange rate found for ${newCurrency}` })
    const { rate } = resolved

    const newAmount = data.amount !== undefined ? new Decimal(data.amount) : new Decimal(existing.amount.toString())
    const newFrequency = data.frequency ?? existing.frequency
    const monthlyEquivalent = calcMonthlyInBase(newAmount, rate, newFrequency)

    const updated = await prisma.$transaction(async (tx) => {
      // Replace custom splits only when the request touches ownership; a label-only
      // edit must not wipe an existing custom split
      const touchesOwnership = ownership !== undefined || customSplits !== undefined
      if (touchesOwnership) await tx.savingsCustomSplit.deleteMany({ where: { savingsEntryId: entryId } })

      const savedEntry = await tx.savingsEntry.update({
        where: { id: entryId },
        data: {
          label: data.label,
          amount: newAmount,
          frequency: newFrequency,
          monthlyEquivalent,
          notes: data.notes,
          ...(data.dueDay !== undefined && { dueDay: data.dueDay }),
          ...(data.paymentMethod !== undefined && { paymentMethod: data.paymentMethod }),
          currencyCode: newCurrency !== BASE_CURRENCY ? newCurrency : null,
          originalAmount: newCurrency !== BASE_CURRENCY ? newAmount : null,
          rateUsed: newCurrency !== BASE_CURRENCY ? rate : null,
          rateDate: newCurrency !== BASE_CURRENCY ? resolved.rateDate : null,
          ownership: newOwnership,
          ownedByUserId: newOwnership === 'INDIVIDUAL' ? (newOwnedByUserId ?? null) : null,
          ...(categoryId !== undefined && { categoryId: categoryId ?? null }),
          ...(accountId !== undefined && { accountId: accountId ?? null }),
        },
        include: savingsInclude,
      })

      if (touchesOwnership && newOwnership === 'CUSTOM' && customSplits?.length) {
        await tx.savingsCustomSplit.createMany({
          data: customSplits.map((s) => ({
            savingsEntryId: entryId,
            userId: s.userId,
            pct: new Decimal(s.pct),
          })),
        })
        return tx.savingsEntry.findUniqueOrThrow({ where: { id: entryId }, include: savingsInclude })
      }

      return savedEntry
    })

    await recalculateTransfer(id).catch((err) => fastify.log.error({ err }, 'recalculateTransfer failed'))
    return reply.send(updated)
  })

  // PATCH /budget-years/:id/savings/bulk
  fastify.patch('/budget-years/:id/savings/bulk', { preHandler: authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const { sub: userId, role } = request.user

    const result = BulkUpdateSavingsSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })
    if (budgetYear.status === 'RETIRED') return reply.status(400).send({ error: 'Retired budget years are read-only' })

    const { ids, categoryId, accountId, paymentMethod } = result.data

    if (categoryId !== undefined && categoryId !== null) {
      const category = await findUsableCategory(categoryId, budgetYear.householdId, 'SAVINGS')
      if (!category) return reply.status(400).send({ error: 'Category not found' })
    }

    if (accountId !== undefined && accountId !== null) {
      const accountError = await validateAccountAccess(accountId, budgetYear.householdId, userId)
      if (accountError) return reply.status(400).send({ error: accountError })
    }

    const { count } = await prisma.savingsEntry.updateMany({
      where: { id: { in: ids }, budgetYearId: id },
      data: {
        ...(categoryId !== undefined && { categoryId }),
        ...(accountId !== undefined && { accountId }),
        ...(paymentMethod !== undefined && { paymentMethod }),
      },
    })

    await recalculateTransfer(id).catch((err) => fastify.log.error({ err }, 'recalculateTransfer failed'))
    return reply.send({ updated: count })
  })

  // DELETE /budget-years/:id/savings/:entryId
  fastify.delete('/budget-years/:id/savings/:entryId', { preHandler: authenticate }, async (request, reply) => {
    const { id, entryId } = request.params as { id: string; entryId: string }
    const { sub: userId, role } = request.user

    const budgetYear = await assertBudgetYearAccess(id, userId, role === 'SYSTEM_ADMIN')
    if (!budgetYear) return reply.status(403).send({ error: 'Forbidden' })
    if (budgetYear.status === 'RETIRED') return reply.status(400).send({ error: 'Retired budget years are read-only' })

    const existing = await prisma.savingsEntry.findFirst({ where: { id: entryId, budgetYearId: id } })
    if (!existing) return reply.status(404).send({ error: 'Savings entry not found' })

    // Moves to the household trash (restorable); never hard-deleted
    await prisma.savingsEntry.update({ where: { id: entryId }, data: { deletedAt: new Date(), deletedByUserId: userId } })

    await recalculateTransfer(id).catch((err) => fastify.log.error({ err }, 'recalculateTransfer failed'))
    return reply.status(204).send()
  })

  // GET /households/:id/savings-history — savings rate per non-simulation year
  fastify.get('/households/:id/savings-history', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user

    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const years = await prisma.budgetYear.findMany({
      where: { householdId, status: { not: 'SIMULATION' } },
      include: { savingsEntries: { where: notDeleted } },
      orderBy: { year: 'asc' },
    })

    // For each year, calculate income and savings totals
    const rows = await Promise.all(
      years.map(async (y) => {
        const refDate = getIncomeReferenceDate(y.year, y.status)
        const incomeResult = await calcIncomeForYear(y.id, refDate)
        const income = incomeResult.totalMonthlyNet
        const savings = y.savingsEntries.reduce((s, e) => s + toNum(e.monthlyEquivalent), 0)
        return {
          year: y.year,
          status: y.status,
          totalMonthlyIncome: income.toFixed(2),
          totalMonthlySavings: savings.toFixed(2),
          savingsRate: income > 0 ? ((savings / income) * 100).toFixed(1) : null,
        }
      })
    )

    return reply.send(rows)
  })
}
