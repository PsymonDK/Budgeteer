import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { Prisma, type AgentChange, type AgentChangeAction, type AgentChangeKind, type Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import { prisma, includingTrashed, type PrismaTx } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { APPLY_HEADER, APPLY_KEY } from '../lib/apiTokens'
import {
  amBidragWarning, changeRows, changeTitle, entryAmountWarning, isSameRecord, netFromLines, payslipMismatch, PrepareChangeSchema, reimbursementNote,
  snapshot, toPayslipLines, unusualPayWarning, type ChangeRow, type Names, type Snapshot,
} from '../lib/agentChanges'
import { recalculateTransfer } from '../lib/budgetTransfer'
import { calcMonthlyInBase } from '../lib/calculations'
import { BASE_CURRENCY, resolveSaveRate } from '../lib/currency'
import { toNum } from '../lib/decimal'
import { JOB_INCOME_INCLUDE } from '../lib/incomeCalc'
import { bonusNetFromTaxCard, isJobActiveInMonth, salaryForMonth, yearMonthOfStoredDate } from '../lib/jobIncome'
import { assertBudgetYearAccess, findUsableCategory, validateAccountAccess, validateOwnership } from '../lib/ownership'
import { recalculateSalaryDeductions, resolveDeductions } from './jobs'

const PREPARED_FOR_MS = 60 * 60 * 1000
const LISTED = 50

type Prepare = z.infer<typeof PrepareChangeSchema>
type Input<K extends Prepare['kind']> = Extract<Prepare, { kind: K }>

/** A change that was checked, ready to be stored and shown. */
interface Prepared {
  kind: AgentChangeKind
  action: AgentChangeAction
  parentId: string
  context: string
  recordId: string | null
  body: Record<string, unknown> | null
  before: Snapshot | null
  after: Snapshot | null
  warnings: (string | null | undefined | false)[]
}

/** Answered with its status and message by the global error handler. */
function fail(statusCode: number, message: string, code?: string): never {
  throw Object.assign(new Error(message), { statusCode, ...(code && { code }) })
}

const isEntry = (kind: AgentChangeKind): kind is 'EXPENSE' | 'SAVINGS' => kind === 'EXPENSE' || kind === 'SAVINGS'
const json = (value: unknown) => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue))
const withoutUndefined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

// ── Records ───────────────────────────────────────────────────────────────────

/** A record by id, trashed ones included. */
async function findRecord(kind: AgentChangeKind, id: string) {
  const where = { id, ...includingTrashed }
  const include = { customSplits: true }
  const row = kind === 'EXPENSE' ? await prisma.expense.findFirst({ where, include })
    : kind === 'SAVINGS' ? await prisma.savingsEntry.findFirst({ where, include })
    : kind === 'PAYSLIP' ? await prisma.monthlyIncomeOverride.findFirst({ where })
    : kind === 'SALARY' ? await prisma.salaryRecord.findFirst({ where })
    : await prisma.bonus.findFirst({ where })
  if (!row) return null
  return {
    id: row.id,
    parentId: 'budgetYearId' in row ? row.budgetYearId : row.jobId,
    isTrashed: row.deletedAt !== null,
    values: snapshot(kind, { ...row }),
  }
}

async function writeRecord(tx: PrismaTx, kind: AgentChangeKind, id: string, data: Record<string, unknown>) {
  const where = { id }
  switch (kind) {
    case 'EXPENSE': return tx.expense.update({ where, data })
    case 'SAVINGS': return tx.savingsEntry.update({ where, data })
    case 'PAYSLIP': return tx.monthlyIncomeOverride.update({ where, data })
    case 'SALARY': return tx.salaryRecord.update({ where, data })
    case 'BONUS': return tx.bonus.update({ where, data })
  }
}

/** Puts back every stored field, the splits and a locked exchange rate included. */
async function restoreValues(tx: PrismaTx, kind: AgentChangeKind, id: string, values: Snapshot) {
  const { customSplits, ...fields } = values
  if ('payslipLines' in fields) fields.payslipLines = json(fields.payslipLines)
  await writeRecord(tx, kind, id, fields)
  const splits = (customSplits ?? []) as { userId: string; pct: number }[]
  if (kind === 'EXPENSE') {
    await tx.expenseCustomSplit.deleteMany({ where: { expenseId: id } })
    await tx.expenseCustomSplit.createMany({ data: splits.map((s) => ({ ...s, expenseId: id })) })
  } else if (kind === 'SAVINGS') {
    await tx.savingsCustomSplit.deleteMany({ where: { savingsEntryId: id } })
    await tx.savingsCustomSplit.createMany({ data: splits.map((s) => ({ ...s, savingsEntryId: id })) })
  }
}

async function lookUpNames(...snapshots: (Snapshot | null)[]): Promise<Names> {
  const ids = (field: string) => snapshots.map((s) => s?.[field]).filter((v): v is string => typeof v === 'string')
  const inSplits = snapshots.flatMap((s) => ((s?.customSplits ?? []) as { userId: string }[]).map((c) => c.userId))
  const select = { id: true, name: true } as const
  const rows = await Promise.all([
    prisma.category.findMany({ where: { id: { in: ids('categoryId') } }, select }),
    prisma.account.findMany({ where: { id: { in: ids('accountId') } }, select }),
    prisma.user.findMany({ where: { id: { in: [...ids('ownedByUserId'), ...inSplits] } }, select }),
  ])
  return new Map(rows.flat().map((r) => [r.id, r.name]))
}

const rowsFor = async (kind: AgentChangeKind, before: Snapshot | null, after: Snapshot | null) =>
  changeRows(kind, before, after, await lookUpNames(before, after))

// ── Access ────────────────────────────────────────────────────────────────────

async function editableBudgetYear(id: string, userId: string) {
  const year = await assertBudgetYearAccess(id, userId, false)
  if (!year) return fail(404, 'Budget year not found')
  if (year.status === 'RETIRED') return fail(400, 'Retired budget years are read-only', 'BUDGET_YEAR_READ_ONLY')
  return { householdId: year.householdId, context: `${year.household.name}, ${year.simulationName ?? year.year}` }
}

/** One of the user's own jobs: the given one, or the only one there is. */
async function ownJob(userId: string, id: string | undefined) {
  const jobs = await prisma.job.findMany({ where: { userId, ...(id && { id }) }, include: JOB_INCOME_INCLUDE })
  if (jobs.length === 1) return jobs[0]
  if (id) return fail(404, 'Job not found')
  if (jobs.length === 0) return fail(404, 'This user has no job yet. A job is added in the app, under Income.')
  return fail(400, `Pass jobId. The user's jobs: ${jobs.map((j) => `${j.name} (${j.id})`).join(', ')}`)
}

type Job = Awaited<ReturnType<typeof ownJob>>

/** What the job pays in a month without this record or any one-month payslip, in base currency. */
function usualPay(job: Job, year: number, month: number, exceptSalaryId?: string) {
  const salaryRecords = job.salaryRecords.filter((r) => r.id !== exceptSalaryId)
  const { gross, net } = salaryForMonth({ ...job, overrides: [], salaryRecords }, year, month)
  return { gross: gross.toNumber(), net: net.toNumber() }
}

const inactiveJobWarning = (job: Job, year: number, month: number) =>
  !isJobActiveInMonth(job, year, month) && `${job.name} has not started or has ended in that month, so this will not count as income.`

async function rateFor(currency: string, existing?: Parameters<typeof resolveSaveRate>[1]) {
  return (await resolveSaveRate(currency, existing))?.rate ?? fail(400, `No exchange rate found for ${currency}`)
}

// ── Preparing ─────────────────────────────────────────────────────────────────
// The checks repeat those of the route that saves the change, so a mistake shows up before the
// user is asked. That route still makes the final decision.

async function prepareEntry(input: Input<'EXPENSE' | 'SAVINGS'>, userId: string): Promise<Prepared> {
  const { kind, id, budgetYearId, ...given } = input
  const existing = id ? await findRecord(kind, id) : null
  if (id && (!existing || existing.isTrashed)) return fail(404, `${kind === 'EXPENSE' ? 'Expense' : 'Savings entry'} not found`)
  const yearId = existing?.parentId ?? budgetYearId
  if (!yearId) return fail(400, 'Pass budgetYearId')
  const { householdId, context } = await editableBudgetYear(yearId, userId)

  const fields = withoutUndefined(given)
  if (existing && Object.keys(fields).length === 0) return fail(400, 'Pass at least one field to change')
  if (!existing) {
    const needed = ['label', 'amount', 'frequency', ...(kind === 'EXPENSE' ? ['categoryId'] : [])].filter((f) => fields[f] === undefined)
    if (needed.length > 0) return fail(400, `A new entry also needs: ${needed.join(', ')}`)
  }

  const before = existing?.values ?? null
  const after: Snapshot = { ...snapshot(kind, { ownership: 'SHARED', paymentMethod: 'AUTOMATIC' }), ...before, ...fields }
  const currency = given.currencyCode ?? (before?.currencyCode as string | null | undefined) ?? BASE_CURRENCY
  after.currencyCode = currency === BASE_CURRENCY ? null : currency
  if (after.ownership !== 'INDIVIDUAL') after.ownedByUserId = null
  if (after.ownership !== 'CUSTOM') after.customSplits = []

  if (given.categoryId && !await findUsableCategory(given.categoryId, householdId, kind, before?.categoryId as string | null)) {
    return fail(400, `Category not found. list_categories_and_accounts has the ${kind === 'EXPENSE' ? 'expense' : 'savings'} categories of this household.`)
  }
  if (given.accountId) {
    const error = await validateAccountAccess(given.accountId, householdId, userId, before?.accountId as string | null)
    if (error) return fail(400, error)
  }
  if (given.ownership !== undefined || given.ownedByUserId !== undefined || given.customSplits !== undefined) {
    const error = await validateOwnership(after.ownership as 'SHARED' | 'INDIVIDUAL' | 'CUSTOM', after.ownedByUserId as string | null, given.customSplits, householdId)
    if (error) return fail(400, error)
  }
  const startMonth = (after.startMonth ?? null) as number | null
  const endMonth = (after.endMonth ?? null) as number | null
  if (startMonth !== null && endMonth !== null && startMonth > endMonth) return fail(400, 'The first month must not be after the last month')

  const rate = await rateFor(currency, before && {
    currencyCode: before.currencyCode as string | null,
    rateUsed: before.rateUsed ? new Decimal(before.rateUsed as string) : null,
    rateDate: before.rateDate ? new Date(before.rateDate as string) : null,
  })
  after.monthlyEquivalent = calcMonthlyInBase(after.amount as number | string, rate, after.frequency as Frequency, startMonth, endMonth).toFixed(2)

  const warnings: Prepared['warnings'] = [before && entryAmountWarning(before, after)]
  if (given.label !== undefined) {
    const where = { budgetYearId: yearId, label: { equals: given.label, mode: 'insensitive' as const }, ...(id && { id: { not: id } }) }
    const same = kind === 'EXPENSE' ? await prisma.expense.findFirst({ where }) : await prisma.savingsEntry.findFirst({ where })
    if (same) warnings.push(`There is already an entry called "${same.label}" (id ${same.id}, ${same.amount.toFixed(2)} ${same.currencyCode ?? BASE_CURRENCY}, ${same.frequency}). Ask whether that one should be changed instead.`)
  }
  return { kind, action: existing ? 'UPDATE' : 'ADD', parentId: yearId, context, recordId: existing?.id ?? null, body: fields, before, after, warnings }
}

async function preparePayslip(input: Input<'PAYSLIP'>, userId: string): Promise<Prepared> {
  const { kind, year, month, grossAmount, netAmount, note } = input
  if (input.currencyCode !== BASE_CURRENCY) {
    return fail(400, `A single month can only be saved in ${BASE_CURRENCY}. Ask the user for the amounts in ${BASE_CURRENCY}.`)
  }
  const job = await ownJob(userId, input.jobId)
  const payslipLines = toPayslipLines(input.lines)
  const mismatch = payslipMismatch(grossAmount, netAmount, payslipLines, input.reimbursements)
  if (mismatch) return fail(400, mismatch, 'PAYSLIP_MISMATCH')

  const existing = job.overrides.find((o) => o.year === year && o.month === month)
  const net = netFromLines(grossAmount, payslipLines)
  const after = snapshot(kind, {
    ...existing, year, month, grossAmount, netAmount: net, payslipLines, pensionEmployerMonthly: null, deductionsSource: 'MANUAL',
    ...(note !== undefined && { note }),
  })

  const usual = usualPay(job, year, month)
  const now = new Date()
  const monthsAhead = (year - now.getFullYear()) * 12 + month - (now.getMonth() + 1)
  return {
    kind,
    action: existing ? 'UPDATE' : 'ADD',
    parentId: job.id,
    context: job.name,
    recordId: existing?.id ?? null,
    body: withoutUndefined({ year, month, grossAmount, netAmount: net, note, payslipLines }),
    before: existing ? snapshot(kind, { ...existing }) : null,
    after,
    warnings: [
      reimbursementNote(input.reimbursements),
      existing && 'That month already has a payslip, which will be replaced.',
      unusualPayWarning('Gross', grossAmount, usual.gross),
      unusualPayWarning('Net', net, usual.net),
      job.country === 'DK' && amBidragWarning(grossAmount, payslipLines),
      inactiveJobWarning(job, year, month),
      (monthsAhead > 1 || monthsAhead < -12) && `The payslip is for ${year}-${String(month).padStart(2, '0')}. Check that the period was read correctly.`,
    ],
  }
}

async function prepareSalary(input: Input<'SALARY'>, userId: string): Promise<Prepared> {
  const { kind, effectiveFrom, grossAmount, currencyCode } = input
  const job = await ownJob(userId, input.jobId)
  const from = new Date(effectiveFrom)
  const { year, month } = yearMonthOfStoredDate(from)
  const payslipLines = input.lines?.length ? toPayslipLines(input.lines) : undefined

  if (payslipLines) {
    if (input.netAmount === undefined) return fail(400, 'Pass netAmount as printed on the payslip together with the lines')
    const mismatch = payslipMismatch(grossAmount, input.netAmount, payslipLines, input.reimbursements)
    if (mismatch) return fail(400, mismatch, 'PAYSLIP_MISMATCH')
  }
  const resolved = await resolveDeductions(job.id, job.country, grossAmount, from, payslipLines)
  const net = resolved.netAmount?.toNumber() ?? input.netAmount
  if (net === undefined) return fail(400, 'Pass netAmount: this job has no Danish tax card in effect on that date to calculate it from')
  if (net <= 0) return fail(400, 'The net amount must be more than 0')

  const existing = job.salaryRecords.find((r) => r.effectiveFrom.getTime() === from.getTime())
  const rate = await rateFor(currencyCode)
  const isBase = currencyCode === BASE_CURRENCY
  const after = snapshot(kind, { ...resolved, effectiveFrom: from, grossAmount, netAmount: net, currencyCode: isBase ? null : currencyCode, rateUsed: isBase ? null : rate })

  const sameMonth = job.salaryRecords.find((r) => {
    const starts = yearMonthOfStoredDate(r.effectiveFrom)
    return r.id !== existing?.id && starts.year === year && starts.month === month
  })
  return {
    kind,
    action: existing ? 'UPDATE' : 'ADD',
    parentId: job.id,
    context: job.name,
    recordId: existing?.id ?? null,
    body: withoutUndefined({ effectiveFrom, grossAmount, netAmount: net, currencyCode, payslipLines }),
    before: existing ? snapshot(kind, { ...existing }) : null,
    after,
    warnings: [
      payslipLines && reimbursementNote(input.reimbursements),
      existing && 'A salary already starts on that date, and will be replaced.',
      sameMonth && `Another salary starts in the same month (${sameMonth.effectiveFrom.toISOString().slice(0, 10)}). The later date counts for the whole month.`,
      resolved.deductionsSource === 'CALCULATED' && input.netAmount !== undefined && Math.abs(input.netAmount - net) > 1
        && `The net is calculated from the tax card as ${net.toFixed(2)}, not the ${input.netAmount.toFixed(2)} that was passed. Pass the payslip's lines to keep its net.`,
      unusualPayWarning('Gross', grossAmount * rate.toNumber(), usualPay(job, year, month, existing?.id).gross),
      job.country === 'DK' && payslipLines && amBidragWarning(grossAmount, payslipLines),
      inactiveJobWarning(job, year, month),
    ],
  }
}

async function prepareBonus(input: Input<'BONUS'>, userId: string): Promise<Prepared> {
  const { kind, id, jobId, ...given } = input
  const existing = id ? await findRecord(kind, id) : null
  if (id && (!existing || existing.isTrashed)) return fail(404, 'Bonus not found')
  const job = await ownJob(userId, existing?.parentId ?? jobId)

  const fields = withoutUndefined(given)
  if (existing && Object.keys(fields).length === 0) return fail(400, 'Pass at least one field to change')
  if (!existing) {
    const needed = ['label', 'grossAmount', 'paymentDate', 'includeInBudget'].filter((f) => fields[f] === undefined)
    if (needed.length > 0) return fail(400, `A new bonus also needs: ${needed.join(', ')}`)
  }

  const before = existing?.values ?? null
  const after: Snapshot = { ...snapshot(kind, { includePension: false }), ...before, ...fields }
  const paid = new Date(after.paymentDate as string)
  after.paymentDate = paid.toISOString()
  if (!after.includeInBudget) after.budgetMode = null
  else if (!after.budgetMode) return fail(400, 'Pass budgetMode for a bonus that counts in the budget')
  const currency = given.currencyCode ?? (before?.currencyCode as string | null | undefined) ?? BASE_CURRENCY
  const rate = await rateFor(currency)
  after.currencyCode = currency === BASE_CURRENCY ? null : currency

  // Same rule as when saving: a typed net is kept, otherwise it follows the tax card
  const mustCalculate = given.netAmount === null || (!existing && given.netAmount === undefined)
  if (given.netAmount != null) {
    after.deductionsSource = 'MANUAL'
  } else if (mustCalculate || before?.deductionsSource === 'CALCULATED') {
    const net = bonusNetFromTaxCard(job.country, job.taxCardSettings, Number(after.grossAmount), paid, after.includePension === true)
    if (net) Object.assign(after, { netAmount: net.toString(), deductionsSource: 'CALCULATED' })
    else if (mustCalculate) return fail(400, 'Pass netAmount: this job has no Danish tax card in effect on the payment date to calculate it from', 'BONUS_NET_REQUIRED')
  }

  const { year, month } = yearMonthOfStoredDate(paid)
  const similar = !existing && job.bonuses.find((b) => {
    const at = yearMonthOfStoredDate(b.paymentDate)
    return at.year === year && at.month === month
      && (b.label.toLowerCase() === given.label?.toLowerCase() || toNum(b.grossAmount) === given.grossAmount)
  })
  return {
    kind,
    action: existing ? 'UPDATE' : 'ADD',
    parentId: job.id,
    context: job.name,
    recordId: existing?.id ?? null,
    body: fields,
    before,
    after,
    warnings: [
      Number(after.netAmount) > Number(after.grossAmount) && 'The net amount is higher than the gross amount.',
      similar && `There is already a bonus "${similar.label}" of ${similar.grossAmount.toFixed(2)} in that month (id ${similar.id}). Ask whether this is the same one.`,
      before && unusualPayWarning('Gross', Number(after.grossAmount) * rate.toNumber(), Number(before.grossAmount) * Number(before.rateUsed ?? 1)),
      inactiveJobWarning(job, year, month),
    ],
  }
}

async function prepareRemoval({ record: kind, id }: Input<'REMOVAL'>, userId: string): Promise<Prepared> {
  const existing = await findRecord(kind, id)
  if (!existing || existing.isTrashed) return fail(404, 'Record not found')
  const context = isEntry(kind) ? (await editableBudgetYear(existing.parentId, userId)).context : (await ownJob(userId, existing.parentId)).name
  return { kind, action: 'DELETE', parentId: existing.parentId, context, recordId: id, body: null, before: existing.values, after: null, warnings: [] }
}

function prepare(input: Prepare, userId: string): Promise<Prepared> {
  switch (input.kind) {
    case 'EXPENSE':
    case 'SAVINGS': return prepareEntry(input, userId)
    case 'PAYSLIP': return preparePayslip(input, userId)
    case 'SALARY': return prepareSalary(input, userId)
    case 'BONUS': return prepareBonus(input, userId)
    case 'REMOVAL': return prepareRemoval(input, userId)
  }
}

// ── Saving ────────────────────────────────────────────────────────────────────

const COLLECTION: Record<AgentChangeKind, string> = { EXPENSE: 'expenses', SAVINGS: 'savings', PAYSLIP: 'overrides', SALARY: 'salary', BONUS: 'bonuses' }

/** The app's own route that makes the change. */
function saveRequest(change: AgentChange): { method: 'POST' | 'PUT' | 'DELETE'; url: string } {
  const collection = `/${isEntry(change.kind) ? 'budget-years' : 'jobs'}/${change.parentId}/${COLLECTION[change.kind]}`
  if (change.action === 'DELETE') return { method: 'DELETE', url: `${collection}/${change.recordId}` }
  // A month's payslip is added and replaced by the same request
  if (change.action === 'ADD' || change.kind === 'PAYSLIP') return { method: 'POST', url: collection }
  return { method: 'PUT', url: `${collection}/${change.recordId}` }
}

/** Refuses when the record is no longer what the user was shown. */
async function assertUnchanged(change: AgentChange) {
  let unchanged: boolean
  if (change.recordId) {
    const current = await findRecord(change.kind, change.recordId)
    unchanged = current !== null && !current.isTrashed && isSameRecord(change.before as Snapshot, current.values)
  } else {
    // Another payslip for the month, or salary from the date, would be replaced or doubled
    const after = change.after as Snapshot
    const where = { jobId: change.parentId }
    const added = change.kind === 'PAYSLIP' ? await prisma.monthlyIncomeOverride.count({ where: { ...where, year: Number(after.year), month: Number(after.month) } })
      : change.kind === 'SALARY' ? await prisma.salaryRecord.count({ where: { ...where, effectiveFrom: new Date(after.effectiveFrom as string) } })
      : 0
    unchanged = added === 0
  }
  if (!unchanged) fail(409, 'This was changed in Budgeteer after the change was prepared. Prepare it again and show the user the new values.', 'CHANGED_SINCE')
}

async function saveChange(fastify: FastifyInstance, request: FastifyRequest, id: string): Promise<AgentChange> {
  const where = { id, userId: request.user.sub }
  // Claimed first, so the same change can't be saved twice at once
  const { count } = await prisma.agentChange.updateMany({
    where: { ...where, status: 'PREPARED', expiresAt: { gt: new Date() } },
    data: { status: 'SAVED', savedAt: new Date() },
  })
  const change = await prisma.agentChange.findFirst({ where })
  if (!change) return fail(404, 'Change not found. It may have expired: prepare it again.')
  if (count === 0) return fail(409, change.status === 'PREPARED' ? 'This change has expired. Prepare it again.' : 'This change was already saved.')

  let recordId = change.recordId
  try {
    await assertUnchanged(change)
    const response = await fastify.inject({
      ...saveRequest(change),
      headers: { authorization: request.headers.authorization!, [APPLY_HEADER]: APPLY_KEY },
      remoteAddress: request.ip,
      ...(change.body !== null && { payload: change.body as object }),
    })
    const body = response.body ? JSON.parse(response.body) as { id?: string; error?: string; code?: string } : null
    if (response.statusCode >= 400) fail(response.statusCode, body?.error ?? 'The change could not be saved', body?.code)
    recordId ??= body?.id ?? null
  } catch (err) {
    await prisma.agentChange.update({ where: { id }, data: { status: 'PREPARED', savedAt: null } })
    throw err
  }

  // What was really stored, which is what an undo compares with
  const saved = recordId && change.action !== 'DELETE' ? await findRecord(change.kind, recordId) : null
  return prisma.agentChange.update({
    where: { id },
    data: {
      recordId,
      ...(saved && { after: json(saved.values), changes: json(await rowsFor(change.kind, change.before as Snapshot | null, saved.values)) }),
    },
  })
}

// ── Undoing ───────────────────────────────────────────────────────────────────

async function undoChange(id: string, userId: string, log: FastifyInstance['log']): Promise<AgentChange> {
  const change = await prisma.agentChange.findFirst({ where: { id, userId, status: { not: 'PREPARED' } } })
  if (!change?.recordId) return fail(404, 'Change not found')
  if (change.status === 'UNDONE') return fail(409, 'This change was already undone')
  const { kind, action, recordId, parentId } = change
  if (isEntry(kind)) await editableBudgetYear(parentId, userId)
  else await ownJob(userId, parentId)

  const current = await findRecord(kind, recordId)
  const untouched = current && (action === 'DELETE' ? current.isTrashed : !current.isTrashed && isSameRecord(change.after as Snapshot, current.values))
  if (!untouched) return fail(409, 'This was changed again afterwards, so it can no longer be undone here. Edit it in the app instead.', 'CHANGED_SINCE')

  const undone = await prisma.$transaction(async (tx) => {
    const { count } = await tx.agentChange.updateMany({ where: { id, status: 'SAVED' }, data: { status: 'UNDONE', undoneAt: new Date() } })
    if (count === 0) fail(409, 'This change was already undone')
    if (action === 'ADD') await writeRecord(tx, kind, recordId, { deletedAt: new Date(), deletedByUserId: userId })
    else if (action === 'DELETE') await writeRecord(tx, kind, recordId, { deletedAt: null, deletedByUserId: null })
    else await restoreValues(tx, kind, recordId, change.before as Snapshot)
    return tx.agentChange.findUniqueOrThrow({ where: { id } })
  })

  if (isEntry(kind)) {
    await recalculateTransfer(parentId).catch((err) => log.error({ err }, 'recalculateTransfer failed'))
  } else if (action === 'UPDATE' && (change.before as Snapshot).deductionsSource === 'CALCULATED') {
    // The tax card may have changed since the values that were put back
    const { country } = await prisma.job.findUniqueOrThrow({ where: { id: parentId }, select: { country: true } })
    await recalculateSalaryDeductions(parentId, country)
  }
  return undone
}

/** Prepared changes nobody saved can hold payslip details, so they don't stay. */
export async function purgePreparedChanges(now: Date = new Date()): Promise<number> {
  const { count } = await prisma.agentChange.deleteMany({ where: { status: 'PREPARED', expiresAt: { lt: now } } })
  return count
}

// ── Routes ────────────────────────────────────────────────────────────────────

const listed = ({ id, kind, action, status, title, context, changes, savedAt, undoneAt }: AgentChange) =>
  ({ id, kind, action, status, title, context, changes: changes as unknown as ChangeRow[], savedAt, undoneAt })

const TOKEN_ONLY = { error: 'Only for access tokens', code: 'API_TOKEN_REQUIRED' }

export async function agentChangeRoutes(fastify: FastifyInstance) {
  // GET /users/me/agent-changes — the user's saved changes, undone ones included, newest first
  fastify.get('/users/me/agent-changes', { preHandler: authenticate }, async (request, reply) => {
    const changes = await prisma.agentChange.findMany({
      where: { userId: request.user.sub, status: { not: 'PREPARED' } },
      include: { token: { select: { name: true } } },
      orderBy: { savedAt: 'desc' },
      take: LISTED,
    })
    return reply.send(changes.map((c) => ({ ...listed(c), tokenName: c.token.name })))
  })

  // POST /users/me/agent-changes — checks a change and returns what would be saved. The budget
  // isn't touched. Only for access tokens: the app saves through the ordinary routes.
  fastify.post('/users/me/agent-changes', { preHandler: authenticate }, async (request, reply) => {
    if (!request.apiToken) return reply.status(403).send(TOKEN_ONLY)
    const result = PrepareChangeSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }
    const userId = request.user.sub
    const { warnings, before, after, body, ...prepared } = await prepare(result.data, userId)
    const changes = await rowsFor(prepared.kind, before, after)
    if (changes.length === 0) return reply.status(400).send({ error: 'Nothing would change: Budgeteer already has these values', code: 'NO_CHANGE' })

    const { id, kind, action, title, context, expiresAt } = await prisma.agentChange.create({
      data: {
        ...prepared,
        userId,
        tokenId: request.apiToken.id,
        title: changeTitle(prepared.kind, (after ?? before)!),
        body: json(body),
        before: json(before),
        after: json(after),
        changes: json(changes),
        expiresAt: new Date(Date.now() + PREPARED_FOR_MS),
      },
    })
    return reply.status(201).send({ id, kind, action, title, context, changes, warnings: warnings.filter((w) => typeof w === 'string'), expiresAt })
  })

  // POST /users/me/agent-changes/:changeId/save — saves exactly what was prepared
  fastify.post('/users/me/agent-changes/:changeId/save', { preHandler: authenticate }, async (request, reply) => {
    if (!request.apiToken) return reply.status(403).send(TOKEN_ONLY)
    const { changeId } = request.params as { changeId: string }
    return reply.send(listed(await saveChange(fastify, request, changeId)))
  })

  // POST /users/me/agent-changes/:changeId/undo — trashes what was added, restores the rest
  fastify.post('/users/me/agent-changes/:changeId/undo', { preHandler: authenticate }, async (request, reply) => {
    const { changeId } = request.params as { changeId: string }
    return reply.send(listed(await undoChange(changeId, request.user.sub, fastify.log)))
  })
}
