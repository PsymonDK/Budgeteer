import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import fs from 'fs'
import path from 'path'
import { prisma, type PrismaTx } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { assertHouseholdAccess, findUsableCategory, validateAccountAccess } from '../lib/ownership'
import { BASE_CURRENCY } from '../lib/currency'
import { buildReceiptSummaryDateFilter, summarizeReceiptConsumption } from '../lib/receiptConsumption'
import { buildReceiptMappingExportKit, confirmReceiptMappingImport, previewReceiptMappingImport } from '../lib/receiptMappingImport'
import { correctReceiptOcrText, learnReceiptMappings, loadReceiptClassifierConfig, normalizeReceiptLabel, parseReceipt, type ParsedReceipt } from '../lib/receiptParser'
import type { ReceiptClassifierConfig } from '../lib/receiptClassifier'
import { extractReceiptOcrText } from '../lib/receiptOcr'
import { detectReceiptFileType } from '../lib/receiptFiles'
import { findApiTokenById } from '../lib/apiTokens'
import { createUploadLink, UPLOAD_LINK_MINUTES, useUploadLink } from '../lib/receiptUploadLinks'

const ConfidenceSchema = z.enum(['LOW', 'MEDIUM', 'HIGH'])

const ParseReceiptSchema = z.object({
  rawText: z.string().max(120_000).optional(),
  accountId: z.string().nullable().optional(),
}).refine(
  (data) => Boolean(data.rawText?.trim()),
  { message: 'rawText is required for JSON receipt parsing' },
)

const ALLOWED_RECEIPT_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg'])
const UPLOAD_DIR = process.env.UPLOAD_DIR ?? './uploads'
const SAFE_STORAGE_SEGMENT = /^[a-z0-9_-]+$/i
type ReceiptFileExtension = 'pdf' | 'png' | 'jpg'
type ReceiptMimeType = 'application/pdf' | 'image/png' | 'image/jpeg'
const ALREADY_CONFIRMED = { error: 'This receipt is already confirmed', code: 'RECEIPT_ALREADY_CONFIRMED' }

const LineAmount = z.number().min(-99_999_999.99).max(99_999_999.99)

const UpdateReceiptSchema = z.object({
  merchantName: z.string().max(200).nullable().optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // The TOTAL printed on the receipt; the line-item sum (totalAmount) is server-computed
  printedTotal: z.number().nonnegative().nullable().optional(),
  taxAmount: z.number().nonnegative().nullable().optional(),
  feeAmount: z.number().nonnegative().nullable().optional(),
  currencyCode: z.string().length(3).optional(),
  accountId: z.string().nullable().optional(),
})

const UpdateLineItemSchema = z.object({
  label: z.string().min(1).max(200).optional(),
  originalText: z.string().min(1).max(500).optional(),
  quantity: z.number().nonnegative().nullable().optional(),
  // Negative for bottle returns, refunds and discounts on the whole receipt
  amount: LineAmount.optional(),
  categoryId: z.string().nullable().optional(),
  subcategoryId: z.string().nullable().optional(),
  confidence: ConfidenceSchema.optional(),
  isIgnored: z.boolean().optional(),
})

const LineItemEditsSchema = z.array(UpdateLineItemSchema.extend({ id: z.string() })).max(500)

// Saving the review sends the header and any edited lines together
const SaveReceiptSchema = UpdateReceiptSchema.extend({ lineItems: LineItemEditsSchema.optional() })

// Confirm saves the review's header and line edits and confirms in one transaction
const ConfirmReceiptSchema = z.object({
  receipt: UpdateReceiptSchema.optional(),
  lineItems: LineItemEditsSchema.optional(),
}).optional()

const CreateLineItemSchema = z.object({
  label: z.string().min(1).max(200),
  originalText: z.string().min(1).max(500).optional(),
  quantity: z.number().nonnegative().nullable().optional(),
  amount: LineAmount,
  categoryId: z.string().nullable().optional(),
  subcategoryId: z.string().nullable().optional(),
  confidence: ConfidenceSchema.optional(),
  isIgnored: z.boolean().optional(),
})

const ReceiptSummaryQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2500).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  period: z.enum([
    'allTime',
    'currentMonth',
    'previousMonth',
    'currentQuarter',
    'previousQuarter',
    'currentYear',
    'previousYear',
    'last12Months',
    'custom',
  ]).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).superRefine((data, ctx) => {
  if (data.period === 'custom' && (!data.startDate || !data.endDate)) {
    ctx.addIssue({ code: 'custom', message: 'startDate and endDate are required for custom period' })
  }
})

const ReceiptMappingImportSchema = z.object({
  csvText: z.string().min(1).max(1_000_000),
})

const receiptInclude = {
  uploadedBy: { select: { id: true, name: true } },
  account: { select: { id: true, name: true, type: true } },
  lineItems: {
    include: {
      category: { select: { id: true, name: true, icon: true } },
      subcategory: { select: { id: true, name: true } },
    },
    orderBy: { sortOrder: 'asc' as const },
  },
} as const

export async function receiptRoutes(fastify: FastifyInstance) {
  // POST /households/:id/receipts/parse
  fastify.post('/households/:id/receipts/parse', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user

    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const body = ParseReceiptSchema.safeParse(request.body)
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(body.error) })
    }

    if (body.data.accountId) {
      const accountError = await validateAccountAccess(body.data.accountId, householdId, userId)
      if (accountError) return reply.status(400).send({ error: accountError })
    }

    try {
      const fallbackCurrency = await getHouseholdReceiptCurrency(householdId)
      const classifierConfig = await loadReceiptClassifierConfig(householdId)
      const rawText = body.data.rawText?.trim() ?? ''
      const parsed = await parseRawText(rawText, householdId, classifierConfig, fallbackCurrency)
      const receiptCurrency = await resolveReceiptCurrency(parsed.currencyCode, fallbackCurrency)
      const receipt = await prisma.receipt.create({
        data: {
          householdId,
          uploadedByUserId: userId,
          accountId: body.data.accountId ?? null,
          rawText: body.data.rawText ?? null,
          status: 'DRAFT',
          ...parsedReceiptData(parsed, receiptCurrency),
        },
        include: receiptInclude,
      })

      return reply.status(201).send(serializeReceipt(receipt))
    } catch (err) {
      request.log.warn({ err }, 'Receipt parsing failed')
      return reply.status(422).send({ error: 'Receipt parsing failed', code: 'PARSE_ERROR' })
    }
  })

  // POST /households/:id/receipts/upload
  fastify.post('/households/:id/receipts/upload', {
    preHandler: authenticate,
    config: { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const receipt = await storeUploadedReceipt(request, reply, householdId, userId)
    if (receipt) return reply.status(201).send(serializeReceipt(receipt))
  })

  // POST /households/:id/receipts/upload-links — a one-time address an agent sends a file to
  fastify.post('/households/:id/receipts/upload-links', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!request.apiToken) return reply.status(403).send({ error: 'Upload the file with POST /households/:id/receipts/upload' })
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const secret = createUploadLink({ householdId, userId, apiTokenId: request.apiToken.id })
    return reply.status(201).send({ path: `/receipt-uploads/${secret}`, expiresInMinutes: UPLOAD_LINK_MINUTES })
  })

  // POST /receipt-uploads/:token — no login: the address is the permission, for one file that becomes a draft
  fastify.post('/receipt-uploads/:token', {
    config: { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const { token } = request.params as { token: string }
    const link = useUploadLink(token)
    if (!link || (await findApiTokenById(link.apiTokenId))?.scope !== 'WRITE') {
      return reply.status(410).send({ error: 'This address was used before or has expired. Ask Budgeteer for a new one with add_receipt.', code: 'LINK_EXPIRED' })
    }
    if (!await assertHouseholdAccess(link.householdId, link.userId, 'USER', reply)) return

    const receipt = await storeUploadedReceipt(request, reply, link.householdId, link.userId)
    if (!receipt) return
    const { id, status, merchantName, purchaseDate, totalAmount, printedTotal, totalMismatch, currencyCode, itemCount, lowConfidenceCount } = serializeReceiptSummary(receipt)
    return reply.status(201).send({
      id, status, merchantName, purchaseDate, totalAmount, printedTotal, totalMismatch, currencyCode, itemCount, linesToReview: lowConfidenceCount, notes: receipt.notes,
      next: 'This is a draft. It counts only after the user has reviewed and confirmed it in Budgeteer, under Receipts.',
    })
  })

  // GET /households/:id/receipts
  fastify.get('/households/:id/receipts', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const receipts = await prisma.receipt.findMany({
      where: { householdId, deletedAt: null },
      include: receiptSummaryInclude,
      orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }],
    })

    return reply.send(receipts.map(serializeReceiptSummary))
  })

  // GET /households/:id/receipts/summary
  fastify.get('/households/:id/receipts/summary', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const query = ReceiptSummaryQuerySchema.safeParse(request.query)
    if (!query.success) return reply.status(400).send({ error: 'Invalid query parameters', details: z.flattenError(query.error) })

    let periodInfo
    try {
      periodInfo = buildReceiptSummaryDateFilter(query.data)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid query parameters'
      return reply.status(400).send({ error: message })
    }

    const lineItems = await prisma.receiptLineItem.findMany({
      where: {
        isIgnored: false,
        receipt: {
          householdId,
          status: 'CONFIRMED',
          deletedAt: null,
          ...(periodInfo.filter ? { purchaseDate: periodInfo.filter } : {}),
        },
      },
      include: {
        category: { select: { id: true, name: true, icon: true } },
        subcategory: { select: { id: true, name: true } },
        receipt: { select: { purchaseDate: true, currencyCode: true } },
      },
    })

    return reply.send(await summarizeReceiptConsumption(lineItems, periodInfo))
  })

  // GET /households/:id/receipt-mappings/export-kit
  fastify.get('/households/:id/receipt-mappings/export-kit', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    return reply.send(await buildReceiptMappingExportKit(householdId))
  })

  // POST /households/:id/receipt-mappings/import-preview
  fastify.post('/households/:id/receipt-mappings/import-preview', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const body = ReceiptMappingImportSchema.safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(body.error) })

    try {
      return reply.send(await previewReceiptMappingImport(householdId, body.data.csvText))
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to preview receipt mappings'
      return reply.status(400).send({ error: message })
    }
  })

  // POST /households/:id/receipt-mappings/import-confirm
  fastify.post('/households/:id/receipt-mappings/import-confirm', { preHandler: authenticate }, async (request, reply) => {
    const { id: householdId } = request.params as { id: string }
    const { sub: userId, role } = request.user
    if (!await assertHouseholdAccess(householdId, userId, role, reply)) return

    const body = ReceiptMappingImportSchema.safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(body.error) })

    try {
      return reply.send(await confirmReceiptMappingImport(householdId, body.data.csvText))
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to import receipt mappings'
      return reply.status(400).send({ error: message })
    }
  })

  // GET /households/:id/receipts/:receiptId
  fastify.get('/households/:id/receipts/:receiptId', { preHandler: authenticate }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return
    return reply.send(serializeReceipt(receipt))
  })

  // GET /households/:id/receipts/:receiptId/file
  fastify.get('/households/:id/receipts/:receiptId/file', {
    preHandler: authenticate,
    config: { rateLimit: { max: 120, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return
    if (!receipt.sourceStoragePath || !receipt.sourceMimeType) {
      return reply.status(404).send({ error: 'Receipt file not found' })
    }

    const filePath = storedReceiptFile(receipt)
    if (!filePath) {
      return reply.status(404).send({ error: 'Receipt file not found' })
    }

    return reply.type(receipt.sourceMimeType).send(fs.createReadStream(filePath))
  })

  // POST /households/:id/receipts/:receiptId/reread — reads a draft again, replacing its header and lines
  fastify.post('/households/:id/receipts/:receiptId/reread', {
    preHandler: authenticate,
    config: { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return
    if (receipt.status === 'CONFIRMED') return reply.status(409).send(ALREADY_CONFIRMED)

    const fallbackCurrency = await getHouseholdReceiptCurrency(receipt.householdId)
    const filePath = storedReceiptFile(receipt)
    let read: { rawText: string; parsed: ParsedReceipt }
    if (filePath) {
      read = await readStoredReceipt(request, {
        householdId: receipt.householdId,
        filePath,
        fileName: receipt.sourceFileName ?? 'receipt',
        mimeType: receipt.sourceMimeType as ReceiptMimeType,
        fallbackCurrency,
      })
    } else if (receipt.rawText) {
      const config = await loadReceiptClassifierConfig(receipt.householdId)
      read = { rawText: receipt.rawText, parsed: await parseRawText(receipt.rawText, receipt.householdId, config, fallbackCurrency) }
    } else {
      return reply.status(422).send({ error: 'This receipt has no file or text to read', code: 'PARSE_ERROR' })
    }
    // A failed reading must not throw away the lines there are
    if (read.parsed.lineItems.length === 0) {
      return reply.status(422).send({ error: 'No items could be read. The receipt was not changed.', code: 'PARSE_ERROR' })
    }

    const currency = await resolveReceiptCurrency(read.parsed.currencyCode, fallbackCurrency)
    const updated = await prisma.$transaction(async (tx) => {
      // Guarded: confirming in another tab while this was reading wins
      const claimed = await tx.receipt.updateMany({
        where: { id: receipt.id, status: { not: 'CONFIRMED' }, deletedAt: null },
        data: { status: 'DRAFT', rawText: read.rawText },
      })
      if (claimed.count === 0) return null
      await tx.receiptLineItem.deleteMany({ where: { receiptId: receipt.id } })
      return tx.receipt.update({ where: { id: receipt.id }, data: parsedReceiptData(read.parsed, currency), include: receiptInclude })
    })
    if (!updated) return reply.status(409).send(ALREADY_CONFIRMED)
    return reply.send(serializeReceipt(updated))
  })

  // PUT /households/:id/receipts/:receiptId — the header and, optionally, edited lines, saved together
  fastify.put('/households/:id/receipts/:receiptId', { preHandler: authenticate }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return

    const body = SaveReceiptSchema.safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(body.error) })
    const { lineItems: lineEdits = [], ...header } = body.data

    const headerError = await validateReceiptHeader(header, receipt.householdId, request.user.sub)
    if (headerError) return reply.status(400).send({ error: headerError })
    const lineError = await validateLineEdits(lineEdits, receipt)
    if (lineError) return reply.status(lineError.status).send({ error: lineError.error })

    const config = lineEdits.some((edit) => edit.label !== undefined) ? await loadReceiptClassifierConfig(receipt.householdId) : null
    const updated = await prisma.$transaction(async (tx) => {
      await applyReceiptHeader(tx, receipt.id, header)
      for (const { id, ...edit } of lineEdits) await applyLineItemUpdate(tx, id, edit, config)
      await syncReceiptTotalFromLines(tx, receipt.id)
      return tx.receipt.findUniqueOrThrow({ where: { id: receipt.id }, include: receiptInclude })
    })
    await learnFromCorrections(receipt, updated)

    return reply.send(serializeReceipt(updated))
  })

  // PUT /households/:id/receipts/:receiptId/line-items/:lineItemId
  fastify.put('/households/:id/receipts/:receiptId/line-items/:lineItemId', { preHandler: authenticate }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return

    const { lineItemId } = request.params as { lineItemId: string }
    const body = UpdateLineItemSchema.safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(body.error) })

    const existing = receipt.lineItems.find((item) => item.id === lineItemId)
    if (!existing) return reply.status(404).send({ error: 'Receipt line item not found' })

    const lineError = await validateLineItemUpdate(body.data, existing, receipt.householdId)
    if (lineError) return reply.status(400).send({ error: lineError })

    const config = body.data.label !== undefined ? await loadReceiptClassifierConfig(receipt.householdId) : null
    const updated = await prisma.$transaction(async (tx) => {
      const line = await applyLineItemUpdate(tx, lineItemId, body.data, config)
      await syncReceiptTotalFromLines(tx, receipt.id)
      return line
    })
    await learnFromCorrections(receipt, { ...receipt, lineItems: [updated] })
    return reply.send(serializeLineItem(updated))
  })

  // POST /households/:id/receipts/:receiptId/line-items
  fastify.post('/households/:id/receipts/:receiptId/line-items', { preHandler: authenticate }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return

    const body = CreateLineItemSchema.safeParse(request.body)
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(body.error) })

    if (body.data.categoryId) {
      const category = await validateExpenseCategory(body.data.categoryId, receipt.householdId)
      if (!category) return reply.status(400).send({ error: 'Category not found' })
    }
    if (body.data.subcategoryId) {
      const subcategory = await validateReceiptSubcategory(body.data.subcategoryId, body.data.categoryId ?? null, receipt.householdId)
      if (!subcategory) return reply.status(400).send({ error: 'Subcategory not found' })
    }

    const sortOrder = await nextReceiptLineSortOrder(receipt.id)
    const lineItem = await prisma.receiptLineItem.create({
      data: {
        receiptId: receipt.id,
        originalText: body.data.originalText?.trim() || body.data.label.trim(),
        label: body.data.label.trim(),
        normalizedLabel: normalizeReceiptLabel(body.data.label, await loadReceiptClassifierConfig(receipt.householdId)),
        quantity: body.data.quantity != null ? new Decimal(body.data.quantity) : null,
        amount: new Decimal(body.data.amount),
        currencyCode: receipt.currencyCode,
        categoryId: body.data.categoryId ?? null,
        subcategoryId: body.data.subcategoryId ?? null,
        confidence: body.data.confidence ?? 'HIGH',
        isIgnored: body.data.isIgnored ?? false,
        sortOrder,
      },
      include: {
        category: { select: { id: true, name: true, icon: true } },
        subcategory: { select: { id: true, name: true } },
      },
    })

    await syncReceiptTotalFromLines(prisma, receipt.id)
    return reply.status(201).send(serializeLineItem(lineItem))
  })

  // POST /households/:id/receipts/:receiptId/confirm
  fastify.post('/households/:id/receipts/:receiptId/confirm', { preHandler: authenticate }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return

    const body = ConfirmReceiptSchema.safeParse(request.body ?? undefined)
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(body.error) })
    // Confirming teaches the classifier; doing it twice would count the same
    // receipt twice (and could promote noise tokens), so it happens once.
    if (receipt.status === 'CONFIRMED') {
      return reply.status(409).send(ALREADY_CONFIRMED)
    }

    const header = body.data?.receipt
    const lineEdits = body.data?.lineItems ?? []
    if (header) {
      const headerError = await validateReceiptHeader(header, receipt.householdId, request.user.sub)
      if (headerError) return reply.status(400).send({ error: headerError })
    }
    const lineError = await validateLineEdits(lineEdits, receipt)
    if (lineError) return reply.status(lineError.status).send({ error: lineError.error })

    const config = lineEdits.some((edit) => edit.label !== undefined) ? await loadReceiptClassifierConfig(receipt.householdId) : null
    const confirmed = await prisma.$transaction(async (tx) => {
      if (header) await applyReceiptHeader(tx, receipt.id, header)
      for (const { id, ...edit } of lineEdits) await applyLineItemUpdate(tx, id, edit, config)
      await syncReceiptTotalFromLines(tx, receipt.id)
      // Guarded update: a concurrent confirm (double click) finds nothing to update
      const claimed = await tx.receipt.updateMany({
        where: { id: receipt.id, status: { not: 'CONFIRMED' } },
        data: { status: 'CONFIRMED', confirmedAt: new Date() },
      })
      if (claimed.count === 0) return null
      return tx.receipt.findUniqueOrThrow({ where: { id: receipt.id }, include: receiptInclude })
    })
    if (!confirmed) {
      return reply.status(409).send(ALREADY_CONFIRMED)
    }

    await learnReceiptMappings({
      householdId: confirmed.householdId,
      merchantName: confirmed.merchantName,
      items: confirmed.lineItems.map((item) => ({
        normalizedLabel: item.normalizedLabel,
        originalText: item.originalText,
        label: item.label,
        categoryId: item.categoryId,
        subcategoryId: item.subcategoryId,
        isIgnored: item.isIgnored,
        confidence: item.confidence,
      })),
    })

    return reply.send(serializeReceipt(confirmed))
  })

  // DELETE /households/:id/receipts/:receiptId
  fastify.delete('/households/:id/receipts/:receiptId', { preHandler: authenticate }, async (request, reply) => {
    const receipt = await loadReceiptForHousehold(request, reply)
    if (!receipt) return
    await prisma.receipt.update({ where: { id: receipt.id }, data: { deletedAt: new Date() } })
    return reply.status(204).send()
  })
}

async function loadReceiptForHousehold(request: FastifyRequest, reply: FastifyReply) {
  const { id: householdId, receiptId } = request.params as { id: string; receiptId: string }
  const { sub: userId, role } = request.user
  if (!await assertHouseholdAccess(householdId, userId, role, reply)) return null

  const receipt = await prisma.receipt.findFirst({
    where: { id: receiptId, householdId, deletedAt: null },
    include: receiptInclude,
  })
  if (!receipt) {
    reply.status(404).send({ error: 'Receipt not found' })
    return null
  }
  return receipt
}

function getReceiptFileExtension(mimeType: string): ReceiptFileExtension | null {
  if (mimeType === 'application/pdf') return 'pdf'
  if (mimeType === 'image/png') return 'png'
  if (mimeType === 'image/jpeg') return 'jpg'
  return null
}

function buildReceiptStoragePath(receiptId: string, ext: ReceiptFileExtension) {
  const safeReceiptId = assertSafeStorageSegment(receiptId, 'receiptId')
  const uploadRoot = path.resolve(UPLOAD_DIR)
  const relativePath = path.join('receipts', `${safeReceiptId}.${ext}`)
  const storagePath = path.join(uploadRoot, relativePath)
  return {
    receiptDir: path.dirname(storagePath),
    relativePath,
    storagePath,
  }
}

function buildReceiptFileCandidates(receiptId: string, householdId: string, ext: ReceiptFileExtension): string[] {
  const currentPath = buildReceiptStoragePath(receiptId, ext).storagePath
  const safeHouseholdId = assertSafeStorageSegment(householdId, 'householdId')
  const safeReceiptId = assertSafeStorageSegment(receiptId, 'receiptId')
  const legacyPath = path.join(path.resolve(UPLOAD_DIR), 'receipts', safeHouseholdId, `${safeReceiptId}.${ext}`)
  return currentPath === legacyPath ? [currentPath] : [currentPath, legacyPath]
}

/** Path of the uploaded original, or null when there is none (pasted text) or it is gone. */
function storedReceiptFile(receipt: { id: string; householdId: string; sourceStoragePath: string | null; sourceMimeType: string | null }): string | null {
  const ext = receipt.sourceStoragePath && receipt.sourceMimeType ? getReceiptFileExtension(receipt.sourceMimeType) : null
  if (!ext) return null
  return buildReceiptFileCandidates(receipt.id, receipt.householdId, ext).find((candidate) => fs.existsSync(candidate)) ?? null
}

function parseRawText(rawText: string, householdId: string, config: ReceiptClassifierConfig, fallbackCurrency: string): Promise<ParsedReceipt> {
  return parseReceipt({
    rawText: correctReceiptOcrText(rawText, config) || rawText,
    displayRawText: rawText,
    fallbackCurrency,
  }, householdId, config)
}

/** Stores the request's file and reads it into a draft. Null when it was refused, which is then already answered. */
async function storeUploadedReceipt(request: FastifyRequest, reply: FastifyReply, householdId: string, userId: string) {
  const refuse = (status: number, body: { error: string; code?: string }) => {
    reply.status(status).send(body)
    return null
  }

  const data = await request.file()
  if (!data) return refuse(400, { error: 'No file uploaded' })
  if (!ALLOWED_RECEIPT_MIME_TYPES.has(data.mimetype)) {
    return refuse(400, { error: 'Only PNG, JPEG, and PDF receipts are supported' })
  }
  const accountId = getMultipartFieldValue(data.fields, 'accountId')
  if (accountId) {
    const accountError = await validateAccountAccess(accountId, householdId, userId)
    if (accountError) return refuse(400, { error: accountError })
  }

  const ext = data.mimetype === 'application/pdf' ? 'pdf' : data.mimetype === 'image/png' ? 'png' : 'jpg'
  const buffer = await data.toBuffer()
  // toBuffer() misses the limit when it's hit in the last chunk, and returns the file cut off
  if (data.file.truncated) return refuse(413, { error: 'The file is too large. A receipt can be at most 10 MB.', code: 'FILE_TOO_LARGE' })
  // The declared type is served back with the stored file, so it must match the bytes
  if (detectReceiptFileType(buffer) !== data.mimetype) {
    return refuse(400, { error: 'The file content does not match a PNG, JPEG or PDF receipt', code: 'INVALID_FILE' })
  }
  const fallbackCurrency = await getHouseholdReceiptCurrency(householdId)
  const receipt = await prisma.receipt.create({
    data: {
      householdId,
      uploadedByUserId: userId,
      accountId: accountId || null,
      sourceMimeType: data.mimetype,
      sourceFileName: data.filename,
      currencyCode: fallbackCurrency,
      status: 'DRAFT',
      confidence: 'LOW',
      notes: [],
    },
    include: receiptInclude,
  })

  const { receiptDir, relativePath, storagePath } = buildReceiptStoragePath(receipt.id, ext)
  fs.mkdirSync(receiptDir, { recursive: true })

  let fileSize: number
  try {
    fs.writeFileSync(storagePath, buffer)
    const stat = fs.statSync(storagePath)
    fileSize = stat.size
  } catch (err) {
    try {
      if (fs.existsSync(storagePath)) fs.unlinkSync(storagePath)
    } catch {
      // best-effort cleanup; the failure is recorded below
    }
    // Filesystem errors carry absolute server paths: log them, don't show them
    request.log.error({ err }, 'Receipt file could not be stored')
    await prisma.receipt.update({
      where: { id: receipt.id },
      data: { status: 'FAILED', notes: ['Receipt upload failed'] },
    })
    return refuse(422, { error: 'Receipt upload failed', code: 'PARSE_ERROR' })
  }

  const { rawText, parsed } = await readStoredReceipt(request, {
    householdId,
    filePath: storagePath,
    fileName: data.filename,
    mimeType: data.mimetype as ReceiptMimeType,
    fallbackCurrency,
  })

  const receiptCurrency = await resolveReceiptCurrency(parsed.currencyCode, fallbackCurrency)
  const updated = await prisma.receipt.update({
    where: { id: receipt.id },
    data: {
      sourceStoragePath: relativePath,
      sourceFileSize: fileSize,
      rawText: rawText || null,
      ...parsedReceiptData(parsed, receiptCurrency),
    },
    include: receiptInclude,
  })
  return updated
}

/** Runs OCR on a stored receipt and parses the result; never throws, so an upload always leaves a draft. */
async function readStoredReceipt(request: FastifyRequest, args: {
  householdId: string
  filePath: string
  fileName: string
  mimeType: ReceiptMimeType
  fallbackCurrency: string
}): Promise<{ rawText: string; parsed: ParsedReceipt }> {
  const ocr = await extractReceiptOcrText({ filePath: args.filePath, mimeType: args.mimeType })
  try {
    const config = await loadReceiptClassifierConfig(args.householdId)
    const parsed = await parseReceipt({
      rawText: (ocr.rawText && correctReceiptOcrText(ocr.rawText, config)) || ocr.rawText || undefined,
      displayRawText: ocr.rawText || undefined,
      fileName: args.fileName,
      mimeType: args.mimeType,
      fileBase64: args.mimeType.startsWith('image/') ? fs.readFileSync(args.filePath).toString('base64') : undefined,
      fallbackCurrency: args.fallbackCurrency,
    }, args.householdId, config)
    return { rawText: ocr.rawText, parsed: { ...parsed, notes: [...ocr.notes, ...parsed.notes] } }
  } catch (err) {
    request.log.warn({ err }, 'Receipt parsing failed')
    return {
      rawText: ocr.rawText,
      parsed: {
        merchantName: args.fileName.replace(/\.[^.]+$/, ''),
        purchaseDate: null,
        totalAmount: null,
        taxAmount: null,
        feeAmount: null,
        currencyCode: args.fallbackCurrency,
        confidence: 'LOW',
        notes: [...ocr.notes, 'Receipt parsing failed. Review the stored receipt manually.'],
        lineItems: [],
      },
    }
  }
}

function assertSafeStorageSegment(value: string, label: string): string {
  if (!SAFE_STORAGE_SEGMENT.test(value)) {
    throw new Error(`Invalid ${label}`)
  }
  return value
}

async function getHouseholdReceiptCurrency(_householdId: string): Promise<string> {
  return BASE_CURRENCY
}

async function resolveReceiptCurrency(currencyCode: string | null | undefined, fallbackCurrency: string): Promise<string> {
  const code = currencyCode?.toUpperCase() || fallbackCurrency
  if (await isEnabledReceiptCurrency(code)) return code
  return fallbackCurrency
}

async function isEnabledReceiptCurrency(currencyCode: string): Promise<boolean> {
  if (currencyCode === BASE_CURRENCY) return true
  const currency = await prisma.currency.findFirst({
    where: { code: currencyCode, isEnabled: true },
    select: { code: true },
  })
  return Boolean(currency)
}

function validateExpenseCategory(categoryId: string, householdId: string) {
  return findUsableCategory(categoryId, householdId, 'EXPENSE')
}

async function validateReceiptSubcategory(subcategoryId: string, categoryId: string | null, householdId: string) {
  if (!categoryId) return null
  return prisma.receiptSubcategory.findFirst({
    where: {
      id: subcategoryId,
      categoryId,
      isActive: true,
      OR: [{ isSystemWide: true }, { householdId }],
    },
  })
}

async function nextReceiptLineSortOrder(receiptId: string): Promise<number> {
  const latest = await prisma.receiptLineItem.findFirst({
    where: { receiptId },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  })
  return (latest?.sortOrder ?? -1) + 1
}

type ReceiptUpdate = z.infer<typeof UpdateReceiptSchema>
type LineItemUpdate = z.infer<typeof UpdateLineItemSchema>
type ExistingLine = { categoryId: string | null }

/** Receipt columns from a parse result: header fields, printed total and line items. */
function parsedReceiptData(parsed: ParsedReceipt, currencyCode: string) {
  const purchaseDate = parsed.purchaseDate ? new Date(`${parsed.purchaseDate}T00:00:00.000Z`) : null
  return {
    merchantName: parsed.merchantName ?? null,
    // Invalid dates (e.g. from a local AI model) are dropped rather than failing the request
    purchaseDate: purchaseDate && !Number.isNaN(purchaseDate.getTime()) ? purchaseDate : null,
    totalAmount: parsed.lineItems.reduce((sum, item) => sum.plus(item.amount), new Decimal(0)),
    printedTotal: parsed.totalAmount != null ? new Decimal(parsed.totalAmount) : null,
    taxAmount: parsed.taxAmount != null ? new Decimal(parsed.taxAmount) : null,
    feeAmount: parsed.feeAmount != null ? new Decimal(parsed.feeAmount) : null,
    currencyCode,
    confidence: parsed.confidence,
    notes: parsed.notes,
    lineItems: {
      create: parsed.lineItems.map((item, index) => ({
        originalText: item.originalText,
        label: item.label,
        normalizedLabel: item.normalizedLabel,
        quantity: item.quantity != null ? new Decimal(item.quantity) : null,
        amount: new Decimal(item.amount),
        currencyCode,
        categoryId: item.categoryId ?? null,
        subcategoryId: item.subcategoryId ?? null,
        confidence: item.confidence,
        sortOrder: index,
      })),
    },
  }
}

/** Null when the header edit is valid, else an error message. */
async function validateReceiptHeader(data: ReceiptUpdate, householdId: string, userId: string): Promise<string | null> {
  if (data.accountId) {
    const accountError = await validateAccountAccess(data.accountId, householdId, userId)
    if (accountError) return accountError
  }
  if (data.currencyCode !== undefined && !await isEnabledReceiptCurrency(data.currencyCode.toUpperCase())) {
    return 'Currency is not enabled'
  }
  return null
}

async function applyReceiptHeader(tx: PrismaTx, receiptId: string, data: ReceiptUpdate) {
  const decimalOrNull = (v: number | null) => (v != null ? new Decimal(v) : null)
  await tx.receipt.update({
    where: { id: receiptId },
    data: {
      ...(data.merchantName !== undefined && { merchantName: data.merchantName }),
      ...(data.purchaseDate !== undefined && { purchaseDate: data.purchaseDate ? new Date(`${data.purchaseDate}T00:00:00.000Z`) : null }),
      ...(data.printedTotal !== undefined && { printedTotal: decimalOrNull(data.printedTotal) }),
      ...(data.taxAmount !== undefined && { taxAmount: decimalOrNull(data.taxAmount) }),
      ...(data.feeAmount !== undefined && { feeAmount: decimalOrNull(data.feeAmount) }),
      ...(data.currencyCode !== undefined && { currencyCode: data.currencyCode.toUpperCase() }),
      ...(data.accountId !== undefined && { accountId: data.accountId }),
    },
  })
}

/** Null when the line edit is valid, else an error message. */
async function validateLineItemUpdate(data: LineItemUpdate, existing: ExistingLine, householdId: string): Promise<string | null> {
  if (data.categoryId) {
    const category = await validateExpenseCategory(data.categoryId, householdId)
    if (!category) return 'Category not found'
  }
  if (data.subcategoryId) {
    // Validate against the category the line will have after this edit
    const nextCategoryId = data.categoryId !== undefined ? data.categoryId : existing.categoryId
    if (!nextCategoryId) return 'Choose a category before a subcategory'
    const subcategory = await validateReceiptSubcategory(data.subcategoryId, nextCategoryId, householdId)
    if (!subcategory) return 'Subcategory not found'
  }
  return null
}

/** Null when every edit is of a line on this receipt and valid. */
async function validateLineEdits(edits: z.infer<typeof LineItemEditsSchema>, receipt: ReceiptWithLines): Promise<{ status: 400 | 404; error: string } | null> {
  for (const edit of edits) {
    const existing = receipt.lineItems.find((item) => item.id === edit.id)
    if (!existing) return { status: 404, error: 'Receipt line item not found' }
    const error = await validateLineItemUpdate(edit, existing, receipt.householdId)
    if (error) return { status: 400, error: `${existing.label}: ${error}` }
  }
  return null
}

/** A category corrected after confirming is learned too; confirming had taught the wrong one. */
async function learnFromCorrections(before: ReceiptWithLines, after: ReceiptWithLines) {
  if (before.status !== 'CONFIRMED') return
  const corrected = after.lineItems.filter((line) => {
    const old = before.lineItems.find((item) => item.id === line.id)
    return old && (old.categoryId !== line.categoryId || old.subcategoryId !== line.subcategoryId)
  })
  if (corrected.length === 0) return
  await learnReceiptMappings({ householdId: after.householdId, merchantName: after.merchantName, items: corrected, learnTerms: false })
}

async function applyLineItemUpdate(tx: PrismaTx, lineItemId: string, data: LineItemUpdate, config: ReceiptClassifierConfig | null) {
  // Changing (or clearing) the category drops a subcategory that isn't re-specified
  const clearsSubcategory = data.categoryId !== undefined && data.subcategoryId === undefined
  return tx.receiptLineItem.update({
    where: { id: lineItemId },
    data: {
      ...(data.originalText !== undefined && { originalText: data.originalText }),
      ...(data.label !== undefined && {
        label: data.label,
        normalizedLabel: config ? normalizeReceiptLabel(data.label, config) : normalizeReceiptLabel(data.label),
      }),
      ...(data.quantity !== undefined && { quantity: data.quantity != null ? new Decimal(data.quantity) : null }),
      ...(data.amount !== undefined && { amount: new Decimal(data.amount) }),
      ...(data.categoryId !== undefined && { categoryId: data.categoryId }),
      ...(data.categoryId === null && { subcategoryId: null }),
      ...(clearsSubcategory && { subcategoryId: null }),
      ...(data.subcategoryId !== undefined && data.categoryId !== null && { subcategoryId: data.subcategoryId }),
      ...(data.confidence !== undefined && { confidence: data.confidence }),
      ...(data.isIgnored !== undefined && { isIgnored: data.isIgnored }),
    },
    include: lineItemInclude,
  })
}

async function syncReceiptTotalFromLines(client: PrismaTx | typeof prisma, receiptId: string) {
  const lines = await client.receiptLineItem.findMany({
    where: { receiptId, isIgnored: false },
    select: { amount: true },
  })
  const total = lines.reduce((sum, line) => sum.plus(line.amount), new Decimal(0))
  return client.receipt.update({ where: { id: receiptId }, data: { totalAmount: total } })
}

/** True when the printed total is known and the line items don't add up to it. */
export function isTotalMismatch(totalAmount: Prisma.Decimal | null, printedTotal: Prisma.Decimal | null, currencyCode?: string): boolean {
  if (printedTotal == null || totalAmount == null) return false
  return new Decimal(totalAmount.toString()).minus(new Decimal(printedTotal.toString())).abs()
    .gt(new Decimal(currencyCode === 'DKK' ? '0.25' : '0.01')) // Danish cash totals are rounded to the nearest 50 øre
}

const lineItemInclude = {
  category: { select: { id: true, name: true, icon: true } },
  subcategory: { select: { id: true, name: true } },
} as const

const receiptSummaryInclude = {
  uploadedBy: { select: { id: true, name: true } },
  account: { select: { id: true, name: true, type: true } },
  lineItems: { select: { amount: true, isIgnored: true, confidence: true, categoryId: true } },
} as const

type ReceiptWithLines = Prisma.ReceiptGetPayload<{ include: typeof receiptInclude }>
type ReceiptSummaryRow = Prisma.ReceiptGetPayload<{ include: typeof receiptSummaryInclude }>
type LineItemRow = Prisma.ReceiptLineItemGetPayload<{ include: typeof lineItemInclude }>

function serializeReceipt(receipt: ReceiptWithLines) {
  const { sourceStoragePath: _sourceStoragePath, ...safeReceipt } = receipt
  return {
    ...safeReceipt,
    purchaseDate: receipt.purchaseDate ? receipt.purchaseDate.toISOString().slice(0, 10) : null,
    totalAmount: receipt.totalAmount?.toString() ?? null,
    printedTotal: receipt.printedTotal?.toString() ?? null,
    totalMismatch: isTotalMismatch(receipt.totalAmount, receipt.printedTotal, receipt.currencyCode),
    taxAmount: receipt.taxAmount?.toString() ?? null,
    feeAmount: receipt.feeAmount?.toString() ?? null,
    hasSourceFile: Boolean(receipt.sourceStoragePath),
    lineItems: receipt.lineItems.map(serializeLineItem),
  }
}

function serializeReceiptSummary(receipt: ReceiptSummaryRow) {
  const itemTotal = receipt.lineItems
    .filter((item) => !item.isIgnored)
    .reduce((sum, item) => sum.plus(item.amount), new Decimal(0))
  const lowConfidenceCount = receipt.lineItems.filter((item) => !item.isIgnored && (item.confidence === 'LOW' || !item.categoryId)).length
  return {
    id: receipt.id,
    merchantName: receipt.merchantName,
    purchaseDate: receipt.purchaseDate ? receipt.purchaseDate.toISOString().slice(0, 10) : null,
    totalAmount: receipt.totalAmount?.toString() ?? null,
    printedTotal: receipt.printedTotal?.toString() ?? null,
    totalMismatch: isTotalMismatch(receipt.totalAmount, receipt.printedTotal, receipt.currencyCode),
    currencyCode: receipt.currencyCode,
    status: receipt.status,
    confidence: receipt.confidence,
    uploadedBy: receipt.uploadedBy,
    account: receipt.account,
    hasSourceFile: Boolean(receipt.sourceStoragePath),
    itemCount: receipt.lineItems.length,
    itemTotal: itemTotal.toFixed(2),
    lowConfidenceCount,
    createdAt: receipt.createdAt,
  }
}

function serializeLineItem(item: LineItemRow) {
  return {
    ...item,
    amount: item.amount.toString(),
    quantity: item.quantity?.toString() ?? null,
  }
}

function getMultipartFieldValue(fields: Record<string, unknown> | undefined, key: string): string | null {
  const field = fields?.[key] as { value?: unknown } | undefined
  return typeof field?.value === 'string' && field.value.trim() ? field.value.trim() : null
}
