import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Decimal } from '@prisma/client/runtime/client'
import { Prisma } from '@prisma/client'
import { prisma, type PrismaTx } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { monthStartUTC, pickTaxCardAt } from '../lib/jobIncome'
import { parsePayslipWithAI } from '../lib/payslipParser'
import { assertJobOwnership, carrySalaryToTaxCard, CreateTaxCardSchema, OverrideSchema, recalculateSalaryDeductions } from './jobs'

const ParseBodySchema = z.object({
  fileBase64: z.string().optional(),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']).optional(),
  rawText: z.string().min(1).max(100_000).optional(),
}).refine(
  (d) => (d.fileBase64 && d.mimeType) || d.rawText,
  { message: 'Either fileBase64+mimeType or rawText is required' },
)

export const SavePayslipSchema = z.object({
  /** The month's pay. The net leaves out reimbursements such as mileage */
  payslip: OverrideSchema.refine((p) => (p.payslipLines?.length ?? 0) > 0, { message: 'The deduction lines are required', path: ['payslipLines'] }),
  pensionEmployerMonthly: z.number().nonnegative().nullable().optional(),
  /** Tax card settings from this month on */
  taxCard: CreateTaxCardSchema.omit({ effectiveFrom: true }).optional(),
  /** Also use the pay as the salary from this month on */
  useAsSalary: z.boolean().default(false),
})

type PayslipJob = Parameters<typeof carrySalaryToTaxCard>[0]

/** Saves the month's pay and, when asked to, the tax card and the salary from that month on. */
export async function savePayslip(tx: PrismaTx, job: PayslipJob, data: z.infer<typeof SavePayslipSchema>) {
  const jobId = job.id
  const { payslip, taxCard, useAsSalary } = data
  const { year, month, note } = payslip
  const lines = payslip.payslipLines!
  const cashDeductions = lines.filter((l) => l.type !== 'benefit_in_kind').reduce((s, l) => s + l.amount, 0)
  const pay = {
    grossAmount: new Decimal(payslip.grossAmount),
    netAmount: new Decimal(Math.round((payslip.grossAmount - cashDeductions) * 100) / 100),
    payParts: payslip.payParts?.length ? payslip.payParts : Prisma.DbNull,
    payslipLines: lines,
    pensionEmployerMonthly: data.pensionEmployerMonthly ? new Decimal(data.pensionEmployerMonthly) : null,
    // The payslip's own figures: a tax card never recalculates them
    deductionsSource: 'MANUAL',
  }
  const from = monthStartUTC(year, month)

  if (taxCard) {
    const cards = await tx.taxCardSettings.findMany({ where: { jobId: job.id } })
    const existing = cards.find((c) => c.effectiveFrom.getTime() === from.getTime())
    const values = {
      ...taxCard,
      // Not on a payslip
      municipality: taxCard.municipality ?? pickTaxCardAt(cards, from)?.municipality ?? null,
    }
    if (existing) await tx.taxCardSettings.update({ where: { id: existing.id }, data: values })
    else await tx.taxCardSettings.create({ data: { ...values, jobId, effectiveFrom: from } })
  }

  const saved = await tx.monthlyIncomeOverride.upsert({
    where: { jobId_year_month: { jobId, year, month } },
    create: { jobId, year, month, note, ...pay },
    update: { note, ...pay, deletedAt: null, deletedByUserId: null },
  })

  if (useAsSalary) {
    // With the tax card the net is calculated, so it follows later cards. Without, the payslip's net is kept.
    const salary = { ...pay, currencyCode: null, rateUsed: null, deductionsSource: taxCard ? 'CALCULATED' : 'MANUAL' }
    // The latest salary that starts in a month counts for the whole month
    const sameMonth = await tx.salaryRecord.findFirst({
      where: { jobId, effectiveFrom: { gte: from, lt: monthStartUTC(year, month + 1) } }, orderBy: { effectiveFrom: 'desc' },
    })
    if (sameMonth) await tx.salaryRecord.update({ where: { id: sameMonth.id }, data: salary })
    else await tx.salaryRecord.create({ data: { ...salary, jobId, effectiveFrom: from } })
  }

  if (taxCard) {
    await recalculateSalaryDeductions(jobId, job.country, tx)
    await carrySalaryToTaxCard(job, from, tx)
    if (useAsSalary) {
      const later = await tx.taxCardSettings.findMany({ where: { jobId, effectiveFrom: { gt: from } }, orderBy: { effectiveFrom: 'asc' } })
      for (const card of later) await carrySalaryToTaxCard(job, card.effectiveFrom, tx)
    }
  }
  return saved
}

export async function payslipRoutes(fastify: FastifyInstance) {
  /**
   * POST /jobs/:id/payslips
   *
   * Saves a reviewed payslip as the month's pay and, when asked to, as the tax card
   * and the salary from that month on. All of it is saved, or nothing.
   */
  fastify.post('/jobs/:id/payslips', { onRequest: [authenticate] }, async (request, reply) => {
    const { id: jobId } = request.params as { id: string }
    const job = await assertJobOwnership(jobId, request.user.sub, request.user.role)
    if (!job) return reply.status(404).send({ error: 'Job not found', code: 'NOT_FOUND' })

    const body = SavePayslipSchema.safeParse(request.body)
    if (!body.success) {
      return reply.status(400).send({ error: body.error.issues[0].message, code: 'VALIDATION_ERROR' })
    }
    if (body.data.taxCard && job.country !== 'DK') {
      return reply.status(400).send({ error: 'Only a Danish job has a tax card', code: 'VALIDATION_ERROR' })
    }
    const override = await prisma.$transaction((tx) => savePayslip(tx, job, body.data))

    return reply.status(201).send(override)
  })

  /**
   * POST /jobs/:id/payslips/parse
   *
   * AI-assisted payslip parsing (opt-in only).
   * Requires ANTHROPIC_API_KEY env var and explicit user consent (enforced in frontend).
   * No data is persisted — returns extraction result for user review.
   */
  fastify.post('/jobs/:id/payslips/parse', {
    onRequest: [authenticate],
    // A 10 MB file grows by a third as base64; Fastify's default limit is 1 MB
    bodyLimit: 14 * 1024 * 1024,
  }, async (request, reply) => {
    if (!process.env.ANTHROPIC_API_KEY) {
      return reply.status(503).send({ error: 'AI parsing is not enabled on this server', code: 'AI_NOT_CONFIGURED' })
    }

    const { id: jobId } = request.params as { id: string }
    const { sub: userId } = request.user

    // Verify job belongs to authenticated user
    const job = await prisma.job.findFirst({
      where: { id: jobId, userId },
    })
    if (!job) {
      return reply.status(404).send({ error: 'Job not found', code: 'NOT_FOUND' })
    }

    const body = ParseBodySchema.safeParse(request.body)
    if (!body.success) {
      return reply.status(400).send({ error: body.error.issues[0].message, code: 'VALIDATION_ERROR' })
    }

    try {
      const extraction = await parsePayslipWithAI(body.data)
      return reply.status(200).send(extraction)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Parsing failed'
      return reply.status(422).send({ error: message, code: 'PARSE_ERROR' })
    }
  })
}
