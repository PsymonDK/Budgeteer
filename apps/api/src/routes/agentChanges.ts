import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { Prisma, type AgentChange, type AgentChangeAction, type AgentChangeKind, type Frequency } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/client'
import { prisma, includingTrashed, type PrismaTx } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { APPLY_HEADER, APPLY_KEY } from '../lib/apiTokens'
import {
  amBidragWarning, changeRows, changeTitle, entryAmountWarning, isPayChange, isSameRecord, listConflicts, monthlyDifference, netFromLines, payPartsMismatch, payRecordsOf, payslipMismatch, pensionPctWarning, PrepareChangeSchema, priceSnapshot, priceWarning, reimbursementNote,
  samePayRecords, snapshot, taxCardFromPayslip, taxCardWarnings, toPayslipLines, toTaxCardFields, unusualPayWarning, type ChangeRow, type Names, type PayRecord, type Snapshot, type SnapshotLine,
} from '../lib/agentChanges'
import { applyPayChange, previewPayChange, undoPayChange, type PayChange } from './agentPay'
import { allocationPctByYear } from '../lib/incomeAllocation'
import { dueAmount } from '../lib/occurrences'
import { paymentsOpen } from '../lib/yearEnd'
import { recalculateTransfer } from '../lib/budgetTransfer'
import { calcMonthlyInBase, paymentMonths } from '../lib/calculations'
import { planPriceLines } from '../lib/priceLines'
import { BASE_CURRENCY, resolveSaveRate } from '../lib/currency'
import { toNum } from '../lib/decimal'
import { JOB_INCOME_INCLUDE } from '../lib/incomeCalc'
import { bonusNetFromTaxCard, isJobActiveInMonth, monthStartUTC, pickTaxCardAt, salaryForMonth, salaryRecordForMonth, yearMonthOfStoredDate } from '../lib/jobIncome'
import { assertBudgetYearAccess, findUsableCategory, getActiveMembership, validateAccountAccess, validateOwnership } from '../lib/ownership'
import type { PayPart } from '../lib/taxCalcDK'
import { findDefaultBudgetYear, NO_BUDGET_YEAR_ERROR, recalculateSalaryDeductions, resolveDeductions } from './jobs'

const PREPARED_FOR_MS = 60 * 60 * 1000
const LISTED = 50
const MAX_IN_LIST = 50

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

interface StoredRecord { id: string; parentId: string; isTrashed: boolean; values: Snapshot }

/** The month's payment of an expense or savings entry. */
async function findPayment(id: string): Promise<StoredRecord | null> {
  const entry = { select: { label: true, budgetYearId: true, deletedAt: true } }
  const expense = await prisma.expenseOccurrence.findUnique({ where: { id }, include: { expense: entry } })
  const savings = expense ? null : await prisma.savingsOccurrence.findUnique({ where: { id }, include: { savingsEntry: entry } })
  const row = expense ?? savings
  if (!row) return null
  const { label, budgetYearId, deletedAt } = expense ? expense.expense : savings!.savingsEntry
  return {
    id,
    parentId: budgetYearId,
    isTrashed: deletedAt !== null,
    values: snapshot('PAYMENT', { ...row, type: expense ? 'expense' : 'savings', entryLabel: label, dueAmount: dueAmount(row) }),
  }
}

/** A record by id, trashed ones included. */
async function findRecord(kind: AgentChangeKind, id: string): Promise<StoredRecord | null> {
  if (kind === 'PRICE') return findRecord('EXPENSE', id)
  if (kind === 'PAYMENT') return findPayment(id)
  if (kind === 'TRANSFER') {
    const transfer = await prisma.budgetTransfer.findUnique({ where: { id } })
    return transfer && { id, parentId: transfer.budgetYearId, isTrashed: false, values: snapshot(kind, { ...transfer }) }
  }
  if (kind === 'PAY_SETUP') return findRecord('PAYSLIP', id)
  if (kind === 'JOB') {
    const job = await prisma.job.findUnique({ where: { id } })
    return job && { id, parentId: job.userId, isTrashed: false, values: snapshot(kind, { ...job }) }
  }
  if (kind === 'INCOME_SHARE') {
    const share = await prisma.householdIncomeAllocation.findUnique({ where: { id }, include: { budgetYear: { select: { householdId: true } } } })
    return share && { id, parentId: share.jobId, isTrashed: false, values: snapshot(kind, { ...share, householdId: share.budgetYear.householdId }) }
  }
  const where = { id, ...includingTrashed }
  const include = { customSplits: true }
  const row = kind === 'EXPENSE' ? await prisma.expense.findFirst({ where, include })
    : kind === 'SAVINGS' ? await prisma.savingsEntry.findFirst({ where, include })
    : kind === 'PAYSLIP' ? await prisma.monthlyIncomeOverride.findFirst({ where })
    : kind === 'SALARY' ? await prisma.salaryRecord.findFirst({ where })
    : kind === 'TAX_CARD' ? await prisma.taxCardSettings.findFirst({ where })
    : await prisma.bonus.findFirst({ where })
  if (!row) return null
  return {
    id: row.id,
    parentId: 'budgetYearId' in row ? row.budgetYearId : row.jobId,
    isTrashed: row.deletedAt !== null,
    values: snapshot(kind, { ...row }),
  }
}

/** The lines of an expense that a new price made, or null when one is gone. */
async function priceLinesNow(lines: SnapshotLine[]): Promise<SnapshotLine[] | null> {
  const found = await Promise.all(lines.map((l) => findRecord('EXPENSE', l.id!)))
  return found.every((r) => r !== null && !r.isTrashed) ? found.map((r) => ({ id: r!.id, values: r!.values })) : null
}

const linesOf = (s: unknown) => (s as Snapshot).lines as SnapshotLine[]
const sameLines = (a: SnapshotLine[], b: SnapshotLine[] | null) => b !== null && a.every((line, i) => isSameRecord(line.values, b[i].values))

/** Joins the lines a new price made: the expense as it was, with the payments of all its months. */
async function restorePrice(tx: PrismaTx, before: Snapshot, after: Snapshot, userId: string) {
  const { id, values } = linesOf(before)[0]
  const added = linesOf(after).slice(1).map((l) => l.id!)
  await restoreValues(tx, 'EXPENSE', id!, values)
  await tx.expense.updateMany({ where: { id: { in: added } }, data: { deletedAt: new Date(), deletedByUserId: userId } })
  const own = await tx.expenseOccurrence.findMany({ where: { expenseId: id! }, select: { month: true } })
  await tx.expenseOccurrence.updateMany({ where: { expenseId: { in: added }, month: { notIn: own.map((o) => o.month) } }, data: { expenseId: id! } })
}

async function writeRecord(tx: PrismaTx, kind: AgentChangeKind, id: string, data: Record<string, unknown>) {
  const where = { id }
  switch (kind) {
    case 'EXPENSE': return tx.expense.update({ where, data })
    case 'SAVINGS': return tx.savingsEntry.update({ where, data })
    case 'PAYSLIP': return tx.monthlyIncomeOverride.update({ where, data })
    case 'SALARY': return tx.salaryRecord.update({ where, data })
    case 'BONUS': return tx.bonus.update({ where, data })
    case 'TAX_CARD': return tx.taxCardSettings.update({ where, data })
    case 'PAY_SETUP': return // see undoPayChange
    case 'JOB': return tx.job.update({ where, data })
    case 'INCOME_SHARE': return tx.householdIncomeAllocation.update({ where, data })
    case 'PAYMENT': return // see restoreValues
    case 'TRANSFER': return tx.budgetTransfer.update({ where, data })
    case 'PRICE': return // see restorePrice
  }
}

/** Puts back every stored field, the splits and a locked exchange rate included. */
async function restoreValues(tx: PrismaTx, kind: AgentChangeKind, id: string, values: Snapshot) {
  if (kind === 'INCOME_SHARE') {
    await writeRecord(tx, kind, id, { allocationPct: values.allocationPct })
    return
  }
  if (kind === 'TRANSFER') {
    await writeRecord(tx, kind, id, { status: values.status, actualAmount: values.actualAmount, paidAt: values.paidAt })
    return
  }
  if (kind === 'PAYMENT') {
    const { type, status, dismissReason, actualAmount, paidAt } = values
    const payment = { where: { id }, data: { status, dismissReason, actualAmount, paidAt } as Prisma.ExpenseOccurrenceUpdateInput & Prisma.SavingsOccurrenceUpdateInput }
    if (type === 'expense') await tx.expenseOccurrence.update(payment)
    else await tx.savingsOccurrence.update(payment)
    return
  }
  const { customSplits, ...fields } = values
  for (const field of ['payslipLines', 'payParts', 'bruttoItems', 'benefitItems', 'netItems']) if (field in fields) fields[field] = json(fields[field])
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

/**
 * Takes back a job an agent added. A job has no trash, and without its income it's only an empty
 * name, so it is deleted, with the income an agent added to it and that was undone before.
 */
async function removeAddedJob(tx: PrismaTx, jobId: string, userId: string) {
  const undone = await tx.agentChange.findMany({ where: { userId, parentId: jobId, status: 'UNDONE' } })
  const added = undone.flatMap((c) => (isPayChange(c.kind) ? payRecordsOf(c.after as Snapshot | null).map((r) => r.id!) : c.action === 'ADD' ? [c.recordId!] : []))
  const own = { jobId, deletedAt: { not: null }, id: { in: added } }
  await tx.taxCardSettings.deleteMany({ where: own })
  await tx.monthlyIncomeOverride.deleteMany({ where: own })
  await tx.salaryRecord.deleteMany({ where: own })
  await tx.bonus.deleteMany({ where: own })

  const where = { jobId, ...includingTrashed }
  const left = await tx.monthlyIncomeOverride.count({ where }) + await tx.salaryRecord.count({ where }) + await tx.bonus.count({ where })
    + await tx.taxCardSettings.count({ where }) + await tx.householdIncomeAllocation.count({ where: { jobId } })
  if (left > 0) fail(409, 'This job has pay or a share of income. Undo those changes first, or end the job in the app.', 'JOB_IN_USE')
  await tx.job.delete({ where: { id: jobId } })
}

async function lookUpNames(...snapshots: (Snapshot | null)[]): Promise<Names> {
  const ids = (field: string) => snapshots.map((s) => s?.[field]).filter((v): v is string => typeof v === 'string')
  const inSplits = snapshots.flatMap((s) => ((s?.customSplits ?? []) as { userId: string }[]).map((c) => c.userId))
  const select = { id: true, name: true } as const
  const rows = await Promise.all([
    prisma.category.findMany({ where: { id: { in: ids('categoryId') } }, select }),
    prisma.account.findMany({ where: { id: { in: ids('accountId') } }, select }),
    prisma.user.findMany({ where: { id: { in: [...ids('ownedByUserId'), ...inSplits] } }, select }),
    prisma.household.findMany({ where: { id: { in: ids('householdId') } }, select }),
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
  return { householdId: year.householdId, year: year.year, context: `${year.household.name}, ${year.simulationName ?? year.year}` }
}

/** A budget year whose payments can be marked: also last year's for a while after it closed. */
async function payableBudgetYear(id: string, userId: string) {
  const year = await assertBudgetYearAccess(id, userId, false)
  if (!year) return fail(404, 'Payment not found')
  if (!paymentsOpen(year)) return fail(400, 'The payments of this budget year are closed', 'BUDGET_YEAR_READ_ONLY')
  return year
}

const NO_RECORDS: never[] = []

/** A job that is prepared but not saved, so that its income can be prepared in the same list. */
async function preparedJob(userId: string, changeId: string) {
  const change = await prisma.agentChange.findFirst({ where: { id: changeId, userId, kind: 'JOB', action: 'ADD', status: 'PREPARED', expiresAt: { gt: new Date() } } })
  if (!change) return null
  const { name, employer, country, startDate, endDate } = change.after as Record<string, string | null>
  return {
    id: change.id, userId, name: name!, employer, country: country!, startDate: new Date(startDate!), endDate: endDate ? new Date(endDate) : null,
    createdAt: change.createdAt, updatedAt: change.createdAt,
    salaryRecords: NO_RECORDS, overrides: [], bonuses: [], taxCardSettings: [],
  }
}

/** One of the user's own jobs: the given one, or the only one there is. */
async function ownJob(userId: string, id: string | undefined) {
  const jobs = await prisma.job.findMany({ where: { userId, ...(id && { id }) }, include: JOB_INCOME_INCLUDE })
  if (jobs.length === 1) return jobs[0]
  if (id) return await preparedJob(userId, id) ?? fail(404, 'Job not found')
  if (jobs.length === 0) return fail(404, 'This user has no job yet. Prepare one with prepare_job, and pass the id it returns as jobId.')
  return fail(400, `Pass jobId. The user's jobs: ${jobs.map((j) => `${j.name} (${j.id})`).join(', ')}`)
}

type Job = Awaited<ReturnType<typeof ownJob>>

/** What the job pays in a month without this record or any one-month payslip, in base currency. */
function usualPay(job: Job, year: number, month: number, exceptSalaryId?: string) {
  const salaryRecords = job.salaryRecords.filter((r) => r.id !== exceptSalaryId)
  const { gross, net } = salaryForMonth({ ...job, overrides: [], salaryRecords }, year, month)
  return { gross: gross.toNumber(), net: net.toNumber() }
}

/** The pay is split into parts, and pension may not be calculated from all of them, so they never just disappear. */
function payPartsFor(given: PayPart[] | undefined, gross: number, current: { grossAmount: Decimal; payParts?: unknown } | null | undefined): PayPart[] | null {
  const now = (current?.payParts ?? null) as PayPart[] | null
  if (given === undefined && now?.length) {
    if (Number(current!.grossAmount) === gross) return now
    const list = now.map((p) => `${p.label} ${p.amount.toFixed(2)}${p.pensionable ? '' : ' (without pension)'}`).join(', ')
    return fail(400, `The current pay is split into ${list}. Pass payParts that add up to ${gross.toFixed(2)}, or an empty list if it is no longer split. Ask the user when the document does not show them.`, 'PAY_PARTS_NEEDED')
  }
  const parts = given?.length ? given.map(({ label, amount, pensionable }) => ({ label, amount, pensionable })) : null
  const mismatch = payPartsMismatch(gross, parts)
  return mismatch ? fail(400, mismatch, 'PAY_PARTS_MISMATCH') : parts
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

  const warnings: Prepared['warnings'] = [
    before && entryAmountWarning(before, after),
    before && given.amount !== undefined && given.amount !== Number(before.amount) && (kind === 'SAVINGS'
      ? 'This changes the amount for the whole year. Savings have no separate amounts per month.'
      : after.frequency !== 'ANNUAL' && 'This changes the price in every month this line counts, also months that have passed. For a price from a month on or for one month, use prepare_price_change instead.'),
    kind === 'EXPENSE' && paymentMonths(after.frequency as Frequency, startMonth, endMonth).length === 0
      && 'No payment falls in these months: quarterly bills count in March, June, September and December, and half-yearly ones in June and December. So this adds nothing to the budget.',
  ]
  if (given.label !== undefined) {
    const where = { budgetYearId: yearId, label: { equals: given.label, mode: 'insensitive' as const }, ...(id && { id: { not: id } }) }
    const same = kind === 'EXPENSE' ? await prisma.expense.findFirst({ where }) : await prisma.savingsEntry.findFirst({ where })
    if (same) warnings.push(`There is already an entry called "${same.label}" (id ${same.id}, ${same.amount.toFixed(2)} ${same.currencyCode ?? BASE_CURRENCY}, ${same.frequency}). Ask whether that one should be changed instead.`)
  }
  return { kind, action: existing ? 'UPDATE' : 'ADD', parentId: yearId, context, recordId: existing?.id ?? null, body: fields, before, after, warnings }
}

async function preparePrice({ kind, id, amount, month, appliesTo }: Input<'PRICE'>, userId: string): Promise<Prepared> {
  const existing = await findRecord('EXPENSE', id)
  if (!existing || existing.isTrashed) return fail(404, 'Expense not found')
  const { householdId, year, context } = await editableBudgetYear(existing.parentId, userId)
  const { values } = existing
  const line = {
    amount: new Decimal(values.amount as string), frequency: values.frequency as Frequency, isOneMonthPrice: values.isOneMonthPrice === true,
    startMonth: values.startMonth as number | null, endMonth: values.endMonth as number | null,
  }
  const change = { month, oneMonth: appliesTo === 'THIS_MONTH_ONLY' }
  const plan = planPriceLines(line, { amount, ...change })
  if ('error' in plan) return fail(400, plan.error, 'INVALID_PRICE_CHANGE')

  const currency = (values.currencyCode as string | null) ?? BASE_CURRENCY
  const rate = await rateFor(currency, {
    currencyCode: values.currencyCode as string | null,
    rateUsed: values.rateUsed ? new Decimal(values.rateUsed as string) : null,
    rateDate: values.rateDate ? new Date(values.rateDate as string) : null,
  })
  const lines = plan.lines.map((l, i) => ({
    id: i === 0 ? id : null,
    values: {
      ...values, ...l, amount: l.amount.toFixed(2),
      monthlyEquivalent: calcMonthlyInBase(l.amount, rate, line.frequency, l.startMonth, l.endMonth).toFixed(2),
    },
  }))
  const later = await prisma.budgetYear.findFirst({ where: { householdId, year: { gt: year }, status: 'FUTURE' }, orderBy: { year: 'asc' }, select: { year: true } })
  return {
    kind, action: 'UPDATE', parentId: existing.parentId, context, recordId: id, body: { amount, ...change },
    before: priceSnapshot([{ id, values }], change), after: priceSnapshot(lines, change),
    warnings: [
      priceWarning(amount, line.amount.toNumber(), currency),
      !change.oneMonth && later && `The budget for ${later.year} already exists and keeps its own price. Ask whether it should change there too.`,
    ],
  }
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
  let payParts = payPartsFor(input.payParts, grossAmount, existing)
  if (!payParts && input.useAsSalary) payParts = payPartsFor(input.payParts, grossAmount, salaryRecordForMonth<Job['salaryRecords'][number]>(job.salaryRecords, year, month))
  const samePay = existing && Number(existing.grossAmount) === grossAmount
  const pensionEmployerMonthly = input.pensionEmployer ?? (samePay ? toNum(existing.pensionEmployerMonthly ?? new Decimal(0)) : 0)
  const after = snapshot(kind, {
    ...existing, year, month, grossAmount, netAmount: net, payParts, payslipLines, pensionEmployerMonthly: pensionEmployerMonthly || null, deductionsSource: 'MANUAL',
    ...(note !== undefined && { note }),
  })

  const usual = usualPay(job, year, month)
  const now = new Date()
  const monthsAhead = (year - now.getFullYear()) * 12 + month - (now.getMonth() + 1)
  const prepared: Prepared = {
    kind,
    action: existing ? 'UPDATE' : 'ADD',
    parentId: job.id,
    context: job.name,
    recordId: existing?.id ?? null,
    body: {
      payslip: withoutUndefined({ year, month, grossAmount, netAmount: net, note: note === undefined ? existing?.note : note, payslipLines, payParts }),
      pensionEmployerMonthly: pensionEmployerMonthly || null,
    },
    before: existing ? snapshot(kind, { ...existing }) : null,
    after,
    warnings: [
      reimbursementNote(input.reimbursements),
      existing && 'That month already has a payslip, which will be replaced.',
      existing?.pensionEmployerMonthly && !pensionEmployerMonthly && "The payslip that is replaced has the employer's pension, and this one doesn't. Pass pensionEmployer when it is printed.",
      unusualPayWarning('Gross', grossAmount, usual.gross),
      unusualPayWarning('Net', net, usual.net),
      job.country === 'DK' && amBidragWarning(grossAmount, payslipLines),
      inactiveJobWarning(job, year, month),
      (monthsAhead > 1 || monthsAhead < -12) && `The payslip is for ${year}-${String(month).padStart(2, '0')}. Check that the period was read correctly.`,
    ],
  }
  return input.taxCard || input.useAsSalary ? preparePaySetup(input, job, prepared, userId) : prepared
}

/** The same payslip, also as the tax card, the salary or both. */
async function preparePaySetup(input: Input<'PAYSLIP'>, job: Job, payslip: Prepared, userId: string): Promise<Prepared> {
  const { year, month, grossAmount, useAsSalary = false } = input
  const { payslip: pay, ...body } = payslip.body as { payslip: { payParts: PayPart[] | null }; pensionEmployerMonthly: number | null }
  const warnings = [...payslip.warnings]
  let taxCard: Record<string, unknown> | undefined
  if (input.taxCard) {
    if (job.country !== 'DK') return fail(400, 'Only a Danish job has a tax card')
    const current = pickTaxCardAt<Job['taxCardSettings'][number]>(job.taxCardSettings, monthStartUTC(year, month))
    const rate = input.taxCard.taxRate ?? (current ? toNum(current.traekprocent) : undefined)
    const deduction = input.taxCard.monthlyDeduction ?? (current ? toNum(current.personfradragMonthly) : undefined)
    if (rate === undefined || deduction === undefined) return fail(400, 'This job has no tax card yet: pass taxRate and monthlyDeduction. Ask the user when they are not on the payslip.')
    const derived = taxCardFromPayslip(grossAmount, pay.payParts, input.lines, body.pensionEmployerMonthly ?? undefined)
    taxCard = { traekprocent: rate, personfradragMonthly: deduction, ...derived }
    warnings.push(
      (input.taxCard.taxRate === undefined || input.taxCard.monthlyDeduction === undefined) && 'The tax rate or the monthly deduction was not given, and is kept from the current tax card.',
      ...taxCardWarnings(rate, deduction), pensionPctWarning(derived.pensionEmployeePct, derived.pensionEmployerPct),
    )
  }
  const change: PayChange = { kind: 'PAY_SETUP', action: payslip.action, recordId: payslip.recordId, body: { ...body, payslip: pay, taxCard, useAsSalary } }
  const result = await previewPayChange(job, unsavedJob(job), change, userId)
  const from = monthStartUTC(year, month).toISOString()
  const salary = result.after.find((r) => r.kind === 'SALARY' && String(r.values.effectiveFrom) >= from)
  const net = Number(payslip.after!.netAmount)
  warnings.push(
    useAsSalary && taxCard && salary && Math.abs(Number(salary.values.netAmount) - net) > 1
      && `The payslip's net is ${net.toFixed(2)}, but with this tax card Budgeteer calculates ${Number(salary.values.netAmount).toFixed(2)} for the months after it. Check the tax rate, the monthly deduction and what pension is calculated from.`,
    useAsSalary && !taxCard && job.country === 'DK' && "The salary keeps this payslip's net, so it won't follow a new tax card. Pass taxCard as well to have it calculated.",
    ...payEffectWarnings(job, result, from),
  )
  return { ...payslip, ...change, body: change.body as Record<string, unknown>, before: { year, month, records: result.before }, after: { year, month, records: result.after }, warnings }
}

/** The job when it is only prepared, so that a preview can add it. */
const unsavedJob = (job: Job) => {
  if (job.salaryRecords !== NO_RECORDS) return null
  const { id, userId, name, employer, country, startDate, endDate } = job
  return { id, userId, name, employer, country, startDate, endDate }
}

function payEffectWarnings(job: Job, { after, before }: { before: PayRecord[]; after: PayRecord[] }, from: string): Prepared['warnings'] {
  const now = new Date()
  const { year, month } = yearMonthOfStoredDate(new Date(from))
  const salaries = [...before, ...after].some((r) => r.kind === 'SALARY')
  const current = salaryRecordForMonth<Job['salaryRecords'][number]>(job.salaryRecords, year, month)
  return [
    ...after.filter((r) => r.kind === 'SALARY').map((r) => {
      const was = (before.find((b) => b.id === r.id)?.values ?? r.replaces)
      return was && unusualPayWarning('Net', Number(r.values.netAmount), Number(was.netAmount))
    }),
    salaries && monthStartUTC(year, month) < monthStartUTC(now.getFullYear(), now.getMonth() + 1) && 'This starts in a month that has passed, so the income of those months changes too.',
    !salaries && current?.deductionsSource === 'MANUAL' && 'The net of the current salary was typed or comes from a payslip, so the tax card does not change it. To have it calculated, save this first and then prepare the salary again without a net amount or lines.',
    inactiveJobWarning(job, year, month),
  ]
}

async function prepareTaxCard({ kind, id, jobId, ...input }: Input<'TAX_CARD'>, userId: string): Promise<Prepared> {
  const given = id ? await findRecord(kind, id) : null
  if (id && (!given || given.isTrashed)) return fail(404, 'Tax card not found')
  const job = await ownJob(userId, given?.parentId ?? jobId)
  if (job.country !== 'DK') return fail(400, 'Only a Danish job has a tax card. For another country, prepare the salary with its net amount.')
  const cards: Job['taxCardSettings'][number][] = job.taxCardSettings
  const fields = withoutUndefined(toTaxCardFields(input)) as { effectiveFrom?: string; traekprocent?: number; personfradragMonthly?: number }

  const warnings: Prepared['warnings'] = []
  let recordId = id ?? null
  let body: Record<string, unknown> = fields
  if (id) {
    if (Object.keys(fields).length === 0) return fail(400, 'Pass at least one field to change')
  } else {
    const needed = Object.entries({ effectiveFrom: input.effectiveFrom, taxRate: input.taxRate, monthlyDeduction: input.monthlyDeduction }).filter(([, v]) => v === undefined).map(([k]) => k)
    if (needed.length > 0) return fail(400, `A new tax card also needs: ${needed.join(', ')}. Ask the user when they are not in the document.`)
    const from = new Date(input.effectiveFrom!)
    const sameDay = cards.find((c) => c.effectiveFrom.getTime() === from.getTime())
    if (sameDay) {
      recordId = sameDay.id
      warnings.push('A tax card already starts on that date, and will be changed.')
    } else {
      const previous = pickTaxCardAt(cards, from)
      if (previous) {
        const { effectiveFrom: _from, traekprocent: _rate, personfradragMonthly: _deduction, ...rest } = snapshot(kind, { ...previous })
        const numbers = ['pensionEmployeePct', 'pensionEmployerPct', 'atpAmount']
        body = { ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null).map(([k, v]) => [k, numbers.includes(k) ? Number(v) : v])), ...fields }
        warnings.push(`Pension, ATP, benefits, fixed deductions and municipality are copied from the tax card of ${previous.effectiveFrom.toISOString().slice(0, 10)}, except those you passed. Ask the user whether they still apply.`)
      }
    }
  }
  const sameDate = fields.effectiveFrom && cards.find((c) => c.id !== recordId && c.effectiveFrom.getTime() === new Date(fields.effectiveFrom!).getTime())
  if (sameDate) return fail(409, `Another tax card already starts on that date (id ${sameDate.id}).`)

  return payChange(job, { kind, action: recordId ? 'UPDATE' : 'ADD', recordId, body }, userId, [...warnings, ...taxCardWarnings(fields.traekprocent ?? 38, fields.personfradragMonthly ?? 0)])
}

/** A change to a tax card, with everything it does to the job's pay. */
async function payChange(job: Job, change: PayChange, userId: string, warnings: Prepared['warnings']): Promise<Prepared> {
  const { before, after } = await previewPayChange(job, unsavedJob(job), change, userId)
  const card = [...after, ...before].find((r) => r.kind === 'TAX_CARD')
  if (!card) return fail(400, 'Nothing would change: Budgeteer already has these values', 'NO_CHANGE')
  const { effectiveFrom } = card.values
  return {
    ...change, parentId: job.id, context: job.name, body: change.body as Record<string, unknown> | null,
    before: { effectiveFrom, records: before }, after: { effectiveFrom, records: after },
    warnings: [...warnings, ...payEffectWarnings(job, { before, after }, String(effectiveFrom))],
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
  const existing = job.salaryRecords.find((r) => r.effectiveFrom.getTime() === from.getTime())
  const payParts = payPartsFor(input.payParts, grossAmount, existing ?? salaryRecordForMonth<Job['salaryRecords'][number]>(job.salaryRecords, year, month))
  if (input.pensionEmployer !== undefined && !payslipLines) return fail(400, "Pass pensionEmployer only together with lines. Without them the employer's pension is calculated from the tax card.")
  const resolved = await resolveDeductions(job.id, job.country, grossAmount, from, payslipLines, payParts, input.pensionEmployer)
  const net = resolved.netAmount?.toNumber() ?? input.netAmount
  if (net === undefined) return fail(400, 'Pass netAmount: this job has no Danish tax card in effect on that date to calculate it from')
  if (net <= 0) return fail(400, 'The net amount must be more than 0')

  const rate = await rateFor(currencyCode)
  const isBase = currencyCode === BASE_CURRENCY
  const after = snapshot(kind, { ...resolved, payParts, effectiveFrom: from, grossAmount, netAmount: net, currencyCode: isBase ? null : currencyCode, rateUsed: isBase ? null : rate })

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
    body: withoutUndefined({ effectiveFrom, grossAmount, netAmount: net, currencyCode, payslipLines, payParts, pensionEmployerMonthly: input.pensionEmployer }),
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

async function prepareJob({ kind, id, ...given }: Input<'JOB'>, userId: string): Promise<Prepared> {
  const existing = id ? await findRecord(kind, id) : null
  if (id && existing?.parentId !== userId) return fail(404, 'Job not found')
  const fields = withoutUndefined(given)
  if (existing && Object.keys(fields).length === 0) return fail(400, 'Pass at least one field to change')
  if (!existing) {
    const needed = ['name', 'startDate'].filter((f) => fields[f] === undefined)
    if (needed.length > 0) return fail(400, `A new job also needs: ${needed.join(', ')}`)
  }
  const before = existing?.values ?? null
  const after: Snapshot = { ...snapshot(kind, { country: 'DK' }), ...before, ...fields }
  for (const field of ['startDate', 'endDate']) if (after[field]) after[field] = new Date(after[field] as string).toISOString()
  if (after.endDate && (after.endDate as string) < (after.startDate as string)) return fail(400, 'The last day is before the first day')

  const jobs = existing ? [] : await prisma.job.findMany({ where: { userId } })
  const same = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
  const similar = jobs.find((j) => same(j.name, after.name) || same(j.employer, after.employer))
  return {
    kind, action: existing ? 'UPDATE' : 'ADD', parentId: userId, context: 'Income', recordId: id ?? null, body: fields, before, after,
    warnings: [
      similar && `There is already a job "${similar.name}"${similar.employer ? ` at ${similar.employer}` : ''} (id ${similar.id}). Ask whether this is the same one.`,
    ],
  }
}

async function prepareIncomeShare({ kind, jobId, householdId, pct }: Input<'INCOME_SHARE'>, userId: string): Promise<Prepared> {
  if (!householdId) return fail(400, 'Pass householdId')
  const job = await ownJob(userId, jobId)
  const membership = await getActiveMembership(householdId, userId)
  if (!membership) return fail(404, 'Household not found')
  const year = await findDefaultBudgetYear(householdId)
  if (!year) return fail(409, NO_BUDGET_YEAR_ERROR.error, NO_BUDGET_YEAR_ERROR.code)

  const shares = await prisma.householdIncomeAllocation.findMany({ where: { jobId: job.id }, include: { budgetYear: { select: { id: true, year: true, status: true } } } })
  const current = shares.find((s) => s.budgetYearId === year.id)
  const before = current ? snapshot(kind, { ...current, householdId }) : null
  const total = allocationPctByYear([
    ...shares.filter((s) => s !== current),
    { jobId: job.id, allocationPct: new Decimal(pct), budgetYear: { year: year.year, status: year.status } },
  ]).get(year.year)!.get(job.id)!
  return {
    kind, action: current ? 'UPDATE' : 'ADD', parentId: job.id, context: `${job.name}, ${year.year}`, recordId: current?.id ?? null,
    body: { allocationPct: pct }, before, after: snapshot(kind, { householdId, budgetYearId: year.id, allocationPct: String(new Decimal(pct)) }),
    warnings: [total.gt(100) && `Together with other households, ${total}% of this job's income would be counted in ${year.year}.`],
  }
}

async function preparePayment({ kind, paymentId, status, reason }: Input<'PAYMENT'>, userId: string): Promise<Prepared> {
  if ((status === 'DISMISSED') !== (reason !== undefined)) return fail(400, 'Pass a reason with DISMISSED, and only then. Ask the user which one it is.')
  const existing = await findRecord(kind, paymentId)
  if (!existing || existing.isTrashed) return fail(404, 'Payment not found')
  const year = await payableBudgetYear(existing.parentId, userId)
  const before = existing.values
  const isExpense = before.type === 'expense'
  const entry = isExpense
    ? (await prisma.expenseOccurrence.findUniqueOrThrow({ where: { id: paymentId }, select: { expense: { select: { paymentMethod: true } } } })).expense
    : (await prisma.savingsOccurrence.findUniqueOrThrow({ where: { id: paymentId }, select: { savingsEntry: { select: { paymentMethod: true } } } })).savingsEntry
  if (entry.paymentMethod === 'AUTOMATIC') return fail(409, 'This is paid automatically, so there is nothing to mark', 'OCCURRENCE_AUTOMATIC')
  if (before.status === 'SKIPPED') return fail(409, 'This month is closed; its unpaid amount was moved to the next month', 'OCCURRENCE_CLOSED')
  const paid = status === 'PAID'
  return {
    kind, action: 'UPDATE', parentId: existing.parentId, context: `${year.household.name}, ${year.year}`, recordId: paymentId, body: withoutUndefined({ status, reason }), before,
    after: { ...before, status, dismissReason: reason ?? null, actualAmount: paid ? before.dueAmount : null, paidAt: paid ? new Date().toISOString() : null },
    warnings: [],
  }
}

async function prepareTransfer({ kind, transferId, status, amount }: Input<'TRANSFER'>, userId: string): Promise<Prepared> {
  const existing = await findRecord(kind, transferId)
  if (!existing) return fail(404, 'Transfer not found')
  const year = await assertBudgetYearAccess(existing.parentId, userId, false)
  if (!year) return fail(404, 'Transfer not found')
  if (!paymentsOpen(year)) return fail(400, 'The payments of this budget year are closed', 'BUDGET_YEAR_READ_ONLY')
  const before = existing.values
  const paid = status === 'PAID'
  if (!paid && amount !== undefined) return fail(400, 'Pass amount only with PAID')
  const planned = Number(before.calculatedAmount)
  // Marked before, and no other amount given: what was marked stays
  const actualAmount = amount ?? (before.status === 'PENDING' ? planned : Number(before.actualAmount))
  if (paid && actualAmount <= 0) return fail(400, 'Nothing is planned for this month. Pass the amount that was transferred.')
  const now = new Date()
  const isAhead = Number(before.year) * 12 + Number(before.month) > now.getFullYear() * 12 + now.getMonth() + 1
  return {
    kind, action: 'UPDATE', parentId: existing.parentId, context: `${year.household.name}, ${year.simulationName ?? year.year}`, recordId: transferId,
    body: paid ? { actualAmount } : null, before,
    after: { ...before, status: !paid ? 'PENDING' : actualAmount === planned ? 'PAID' : 'ADJUSTED', actualAmount: paid ? actualAmount : null, paidAt: paid ? now.toISOString() : null },
    warnings: [
      paid && actualAmount !== planned && `The planned amount is ${planned.toFixed(2)} ${BASE_CURRENCY}.`,
      paid && priceWarning(actualAmount, planned, BASE_CURRENCY),
      paid && isAhead && 'This transfer is for a later month.',
      year.household.transferPaymentMethod === 'AUTOMATIC' && 'This household has an automatic transfer, which Budgeteer marks as paid by itself when it is due.',
    ],
  }
}

const sameDate = (a: unknown, b: unknown) => new Date(a as string).getTime() === new Date(b as string).getTime()

/** Takes a record out of the trash, also one that a person removed. */
async function prepareRestore({ record: kind, id }: Input<'RESTORE'>, userId: string): Promise<Prepared> {
  const existing = await findRecord(kind, id)
  if (!existing?.isTrashed) return fail(404, 'Not found in the trash')
  const { parentId, values } = existing
  if (isEntry(kind)) {
    const { householdId, context } = await editableBudgetYear(parentId, userId)
    const where = { budgetYearId: parentId, label: { equals: String(values.label), mode: 'insensitive' as const } }
    const same = kind === 'EXPENSE' ? await prisma.expense.findFirst({ where }) : await prisma.savingsEntry.findFirst({ where })
    return {
      kind, action: 'RESTORE', parentId, context, recordId: id, body: { householdId }, before: null, after: values,
      warnings: [same && `There is already an entry called "${same.label}" (id ${same.id}, ${same.amount.toFixed(2)} ${same.currencyCode ?? BASE_CURRENCY}, ${same.frequency}). With this one it would count twice.`],
    }
  }
  const job = await ownJob(userId, parentId)
  if (kind === 'TAX_CARD') {
    if (job.taxCardSettings.some((c) => sameDate(c.effectiveFrom, values.effectiveFrom))) return fail(409, 'Another tax card already starts on that date. Change or remove that one first.')
    return payChange(job, { kind, action: 'RESTORE', recordId: id, body: null }, userId, [])
  }
  const isDouble = kind === 'SALARY' ? job.salaryRecords.some((r) => sameDate(r.effectiveFrom, values.effectiveFrom))
    : kind === 'BONUS' && job.bonuses.some((b) => sameDate(b.paymentDate, values.paymentDate) && b.label.toLowerCase() === String(values.label).toLowerCase())
  return {
    kind, action: 'RESTORE', parentId, context: job.name, recordId: id, body: null, before: null, after: values,
    warnings: [
      isDouble && (kind === 'SALARY' ? 'Another salary starts on the same date. Ask which one counts, and remove the other.' : 'There is already a bonus with this name on that date. With this one it would count twice.'),
      values.deductionsSource === 'CALCULATED' && 'Its net was calculated when it was removed, and does not follow a tax card that changed after that.',
    ],
  }
}

async function prepareRemoval({ record: kind, id }: Input<'REMOVAL'>, userId: string): Promise<Prepared> {
  const existing = await findRecord(kind, id)
  if (!existing || existing.isTrashed) return fail(404, 'Record not found')
  if (kind === 'TAX_CARD') return payChange(await ownJob(userId, existing.parentId), { kind, action: 'DELETE', recordId: id, body: null }, userId, [])
  const context = isEntry(kind) ? (await editableBudgetYear(existing.parentId, userId)).context : (await ownJob(userId, existing.parentId)).name
  return { kind, action: 'DELETE', parentId: existing.parentId, context, recordId: id, body: null, before: existing.values, after: null, warnings: [] }
}

function prepare(input: Prepare, userId: string): Promise<Prepared> {
  switch (input.kind) {
    case 'EXPENSE':
    case 'SAVINGS': return prepareEntry(input, userId)
    case 'PAYSLIP': return preparePayslip(input, userId)
    case 'SALARY': return prepareSalary(input, userId)
    case 'TAX_CARD': return prepareTaxCard(input, userId)
    case 'BONUS': return prepareBonus(input, userId)
    case 'JOB': return prepareJob(input, userId)
    case 'INCOME_SHARE': return prepareIncomeShare(input, userId)
    case 'PAYMENT': return preparePayment(input, userId)
    case 'PRICE': return preparePrice(input, userId)
    case 'TRANSFER': return prepareTransfer(input, userId)
    case 'REMOVAL': return prepareRemoval(input, userId)
    case 'RESTORE': return prepareRestore(input, userId)
  }
}

// ── Saving ────────────────────────────────────────────────────────────────────

const COLLECTION: Record<Exclude<AgentChangeKind, 'JOB' | 'INCOME_SHARE' | 'PAYMENT' | 'TRANSFER' | 'PRICE' | 'TAX_CARD' | 'PAY_SETUP'>, string> = { EXPENSE: 'expenses', SAVINGS: 'savings', PAYSLIP: 'overrides', SALARY: 'salary', BONUS: 'bonuses' }

const TRASH_KIND: Record<keyof typeof COLLECTION, string> = { EXPENSE: 'expense', SAVINGS: 'savings', PAYSLIP: 'override', SALARY: 'salary', BONUS: 'bonus' }

/** The app's own route that makes the change. */
function saveRequest(change: AgentChange & { kind: Exclude<AgentChangeKind, 'TAX_CARD' | 'PAY_SETUP'> }): { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; url: string } {
  const after = change.after as Snapshot
  if (change.kind === 'TRANSFER') return { method: 'PATCH', url: `/budget-years/${change.parentId}/transfers/${change.recordId}/${after.status === 'PENDING' ? 'mark-pending' : 'mark-paid'}` }
  if (change.kind === 'JOB') {
    const url = `/users/${change.parentId}/jobs`
    return change.recordId ? { method: 'PUT', url: `${url}/${change.recordId}` } : { method: 'POST', url }
  }
  if (change.kind === 'INCOME_SHARE') return { method: 'PUT', url: `/income/${change.parentId}/allocations/${after.householdId}` }
  if (change.kind === 'PAYMENT') return { method: 'PATCH', url: `/budget-years/${change.parentId}/occurrences/${after.type}/${change.recordId}` }
  if (change.kind === 'PRICE') return { method: 'POST', url: `/budget-years/${change.parentId}/expenses/${change.recordId}/price` }
  if (change.action === 'RESTORE') {
    const trash = isEntry(change.kind) ? `/households/${(change.body as { householdId: string }).householdId}/trash` : `/users/${change.userId}/income/trash`
    return { method: 'POST', url: `${trash}/${TRASH_KIND[change.kind]}/${change.recordId}/restore` }
  }
  const collection = `/${isEntry(change.kind) ? 'budget-years' : 'jobs'}/${change.parentId}/${COLLECTION[change.kind]}`
  if (change.action === 'DELETE') return { method: 'DELETE', url: `${collection}/${change.recordId}` }
  // A month's payslip is added and replaced by the same request
  if (change.kind === 'PAYSLIP') return { method: 'POST', url: `/jobs/${change.parentId}/payslips` }
  if (change.action === 'ADD') return { method: 'POST', url: collection }
  return { method: 'PUT', url: `${collection}/${change.recordId}` }
}

const CHANGED_SINCE = 'This was changed in Budgeteer after the change was prepared. Prepare it again and show the user the new values.'

/** Whether a net that follows the tax card is still the one the user was shown. */
async function hasSameNet(change: AgentChange): Promise<boolean> {
  const after = change.after as Snapshot | null
  const body = change.body as { payslipLines?: unknown; netAmount?: number | null } | null
  if (!after || change.action === 'DELETE' || change.action === 'RESTORE') return true
  const shown = after.deductionsSource === 'CALCULATED' ? Number(after.netAmount) : null
  const job = () => prisma.job.findUniqueOrThrow({ where: { id: change.parentId }, include: JOB_INCOME_INCLUDE })
  if (change.kind === 'SALARY' && !body?.payslipLines) {
    const { netAmount } = await resolveDeductions(change.parentId, (await job()).country, Number(after.grossAmount), new Date(after.effectiveFrom as string), undefined, after.payParts as PayPart[] | null)
    return (netAmount?.toNumber() ?? null) === shown
  }
  if (change.kind === 'BONUS' && shown !== null) {
    const { country, taxCardSettings } = await job()
    const net = bonusNetFromTaxCard(country, taxCardSettings, Number(after.grossAmount), new Date(after.paymentDate as string), after.includePension === true)
    return net === null || net.toNumber() === shown
  }
  return true
}

/** Refuses when the record is no longer what the user was shown. */
async function assertUnchanged(change: AgentChange) {
  let unchanged: boolean
  if (change.kind === 'PRICE') {
    const lines = linesOf(change.before)
    unchanged = sameLines(lines, await priceLinesNow(lines))
  } else if (change.recordId) {
    const current = await findRecord(change.kind, change.recordId)
    unchanged = current !== null && current.isTrashed === (change.action === 'RESTORE') && isSameRecord((change.before ?? change.after) as Snapshot, current.values)
  } else {
    // Another payslip for the month, or salary from the date, would be replaced or doubled
    const after = change.after as Snapshot
    const where = { jobId: change.parentId }
    const added = change.kind === 'PAYSLIP' ? await prisma.monthlyIncomeOverride.count({ where: { ...where, year: Number(after.year), month: Number(after.month) } })
      : change.kind === 'SALARY' ? await prisma.salaryRecord.count({ where: { ...where, effectiveFrom: new Date(after.effectiveFrom as string) } })
      : change.kind === 'INCOME_SHARE' ? await prisma.householdIncomeAllocation.count({ where: { ...where, budgetYearId: after.budgetYearId as string } })
      : 0
    unchanged = added === 0
  }
  if (!unchanged || !await hasSameNet(change)) fail(409, CHANGED_SINCE, 'CHANGED_SINCE')
}

/** Income of a job from the same list belongs to the saved job, not to the change that added it. */
async function withSavedJob(change: AgentChange): Promise<AgentChange> {
  if (isEntry(change.kind) || change.kind === 'JOB' || change.kind === 'PAYMENT' || change.kind === 'TRANSFER' || change.kind === 'PRICE') return change
  const added = await prisma.agentChange.findFirst({ where: { id: change.parentId, userId: change.userId, kind: 'JOB' } })
  if (!added) return change
  if (added.status !== 'SAVED' || !added.recordId) return fail(409, `Save the new job "${added.title}" first.`, 'JOB_NOT_SAVED')
  return prisma.agentChange.update({ where: { id: change.id }, data: { parentId: added.recordId } })
}

/** Makes the change in one transaction, which is only kept when it does what the user was shown. */
async function savePayChange(change: AgentChange & { kind: 'TAX_CARD' | 'PAY_SETUP' }): Promise<AgentChange> {
  const { id, userId, parentId } = change
  const job = await ownJob(userId, parentId)
  const [before, after] = [change.before, change.after] as Snapshot[]
  if (change.recordId) {
    const record = await findRecord(change.kind, change.recordId)
    if (!record || record.isTrashed !== (change.action === 'RESTORE')) return fail(409, CHANGED_SINCE, 'CHANGED_SINCE')
  }
  return prisma.$transaction(async (tx) => {
    const result = await applyPayChange(tx, job, change, userId)
    if (!samePayRecords(payRecordsOf(before), result.before) || !samePayRecords(payRecordsOf(after), result.after)) fail(409, CHANGED_SINCE, 'CHANGED_SINCE')
    return tx.agentChange.update({ where: { id }, data: { recordId: result.recordId, after: json({ ...after, records: result.after, state: result.state }) } })
  })
}

async function saveChange(fastify: FastifyInstance, request: FastifyRequest, id: string): Promise<AgentChange> {
  const where = { id, userId: request.user.sub }
  // Claimed first, so the same change can't be saved twice at once
  const { count } = await prisma.agentChange.updateMany({
    where: { ...where, status: 'PREPARED', expiresAt: { gt: new Date() } },
    data: { status: 'SAVED', savedAt: new Date() },
  })
  let change = await prisma.agentChange.findFirst({ where })
  if (!change) return fail(404, 'Change not found. It may have expired: prepare it again.')
  if (count === 0) return fail(409, change.status === 'PREPARED' ? 'This change has expired. Prepare it again.' : 'This change was already saved.')

  let recordId = change.recordId
  let lineIds: string[]
  try {
    change = await withSavedJob(change)
    if (isPayChange(change.kind)) return await savePayChange({ ...change, kind: change.kind })
    await assertUnchanged(change)
    const response = await fastify.inject({
      ...saveRequest(change as Parameters<typeof saveRequest>[0]),
      headers: { authorization: request.headers.authorization!, [APPLY_HEADER]: APPLY_KEY },
      remoteAddress: request.ip,
      ...(change.body !== null && { payload: change.body as object }),
    })
    const body = response.body ? JSON.parse(response.body) as { id?: string; lineIds?: string[]; error?: string; code?: string } : null
    if (response.statusCode >= 400) fail(response.statusCode, body?.error ?? 'The change could not be saved', body?.code)
    recordId ??= body?.id ?? null
    lineIds = body?.lineIds ?? []
  } catch (err) {
    await prisma.agentChange.update({ where: { id }, data: { status: 'PREPARED', savedAt: null } })
    throw err
  }

  // What was really stored, which is what an undo compares with
  const { month, oneMonth } = (change.after ?? {}) as { month: number; oneMonth: boolean }
  const lines = change.kind === 'PRICE' ? await priceLinesNow(lineIds.map((lineId) => ({ id: lineId, values: {} }))) : null
  const saved = lines ? { values: priceSnapshot(lines, { month, oneMonth }) }
    : recordId && change.action !== 'DELETE' && change.kind !== 'PRICE' ? await findRecord(change.kind, recordId) : null
  return prisma.agentChange.update({
    where: { id },
    data: {
      recordId,
      ...(saved && { after: json(saved.values), changes: json(await rowsFor(change.kind, change.before as Snapshot | null, saved.values)) }),
    },
  })
}

// ── Undoing ───────────────────────────────────────────────────────────────────

const CHANGED_AGAIN = 'This was changed again afterwards, so it can no longer be undone here. Edit it in the app instead.'

async function undoPay({ id, userId, parentId, before, after }: AgentChange): Promise<AgentChange> {
  const [was, now] = [payRecordsOf(before as Snapshot), payRecordsOf(after as Snapshot)]
  const records = [...now, ...was.filter((r) => !now.some((n) => n.id === r.id)).map((r) => ({ ...r, isGone: true }))]
  for (const { kind, id: recordId, values, ...rest } of records) {
    const current = await findRecord(kind, recordId!)
    if (!current || current.isTrashed !== 'isGone' in rest || !isSameRecord(values, current.values)) return fail(409, CHANGED_AGAIN, 'CHANGED_SINCE')
  }
  const job = await ownJob(userId, parentId)
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.agentChange.updateMany({ where: { id, status: 'SAVED' }, data: { status: 'UNDONE', undoneAt: new Date() } })
    if (count === 0) fail(409, 'This change was already undone')
    await undoPayChange(tx, job, { before: was, after: now, state: String((after as Snapshot).state) }, userId, { restore: restoreValues, write: writeRecord })
    return tx.agentChange.findUniqueOrThrow({ where: { id } })
  })
}

async function undoChange(id: string, userId: string, log: FastifyInstance['log']): Promise<AgentChange> {
  const change = await prisma.agentChange.findFirst({ where: { id, userId, status: { not: 'PREPARED' } } })
  if (!change?.recordId) return fail(404, 'Change not found')
  if (change.status === 'UNDONE') return fail(409, 'This change was already undone')
  const { kind, action, recordId, parentId } = change
  if (isEntry(kind) || kind === 'PRICE') await editableBudgetYear(parentId, userId)
  else if (kind === 'PAYMENT' || kind === 'TRANSFER') await payableBudgetYear(parentId, userId)
  else await ownJob(userId, kind === 'JOB' ? recordId : parentId)
  if (isPayChange(kind)) return undoPay(change)

  const current = await findRecord(kind, recordId)
  const untouched = kind === 'PRICE' ? sameLines(linesOf(change.after), await priceLinesNow(linesOf(change.after))) : current && (action === 'DELETE' ? current.isTrashed : !current.isTrashed && isSameRecord(change.after as Snapshot, current.values))
  if (!untouched) return fail(409, CHANGED_AGAIN, 'CHANGED_SINCE')

  const undone = await prisma.$transaction(async (tx) => {
    const { count } = await tx.agentChange.updateMany({ where: { id, status: 'SAVED' }, data: { status: 'UNDONE', undoneAt: new Date() } })
    if (count === 0) fail(409, 'This change was already undone')
    if (kind === 'PRICE') await restorePrice(tx, change.before as Snapshot, change.after as Snapshot, userId)
    else if (action === 'ADD' && kind === 'JOB') await removeAddedJob(tx, recordId, userId)
    else if (action === 'ADD' && kind === 'INCOME_SHARE') await tx.householdIncomeAllocation.delete({ where: { id: recordId } })
    else if (action === 'ADD' || action === 'RESTORE') await writeRecord(tx, kind, recordId, { deletedAt: new Date(), deletedByUserId: userId })
    else if (action === 'DELETE') await writeRecord(tx, kind, recordId, { deletedAt: null, deletedByUserId: null })
    else await restoreValues(tx, kind, recordId, change.before as Snapshot)
    return tx.agentChange.findUniqueOrThrow({ where: { id } })
  })

  if (isEntry(kind) || kind === 'PAYMENT' || kind === 'TRANSFER' || kind === 'PRICE') {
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

const ListQuerySchema = z.object({ ids: z.string().min(1).transform((ids) => [...new Set(ids.split(','))]).pipe(z.array(z.string().max(50)).max(MAX_IN_LIST)) })

/** Prepared changes as one numbered list for the user, with what they do together. */
async function reviewList(ids: string[], userId: string) {
  const found = await prisma.agentChange.findMany({ where: { id: { in: ids }, userId, status: 'PREPARED', expiresAt: { gt: new Date() } } })
  const missing = ids.filter((id) => !found.some((c) => c.id === id))
  if (missing.length > 0) return fail(404, `Not found, already saved or expired: ${missing.join(', ')}. Prepare these again or leave them out.`)

  // A new job comes before its income
  const order = (c: AgentChange) => (c.kind === 'JOB' ? -1 : ids.indexOf(c.id))
  const changes = found.sort((a, b) => order(a) - order(b))
  const snapshots = (c: AgentChange) => ({ before: c.before as Snapshot | null, after: c.after as Snapshot | null })

  const entries = changes.filter((c) => isEntry(c.kind) || c.kind === 'PRICE')
  const budgets = await Promise.all([...new Set(entries.map((c) => c.parentId))].map(async (budgetYearId) => {
    const own = entries.filter((c) => c.parentId === budgetYearId)
    const total = { where: { budgetYearId }, _sum: { monthlyEquivalent: true } } as const
    const totals = { EXPENSE: await prisma.expense.aggregate(total), SAVINGS: await prisma.savingsEntry.aggregate(total) }
    const move = (kind: 'EXPENSE' | 'SAVINGS') => {
      const from = toNum(totals[kind]._sum.monthlyEquivalent ?? new Decimal(0))
      return { from: from.toFixed(2), to: (from + monthlyDifference(own.filter((c) => (c.kind === 'PRICE' ? 'EXPENSE' : c.kind) === kind).map(snapshots))).toFixed(2) }
    }
    return { budget: own[0].context, expensesPerMonth: move('EXPENSE'), savingsPerMonth: move('SAVINGS') }
  }))

  const warningsOf = (c: AgentChange) => {
    const withoutShare = c.kind === 'JOB' && c.action === 'ADD' && !changes.some((other) => other.kind === 'INCOME_SHARE' && other.parentId === c.id)
    return [...(c.warnings as string[]), ...(withoutShare ? ['This job counts in no household yet. Ask whether it should, and prepare its share with prepare_income_share.'] : [])]
  }

  return {
    changes: changes.map((c, i) => ({
      number: i + 1, id: c.id, kind: c.kind, action: c.action, title: c.title, context: c.context, changes: c.changes, warnings: warningsOf(c), expiresAt: c.expiresAt,
    })),
    conflicts: listConflicts(changes.map((c) => ({ ...c, after: c.after as Snapshot | null }))),
    budgets,
  }
}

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

  // GET /users/me/agent-changes/prepared?ids=a,b — prepared changes as one list to show the user
  fastify.get('/users/me/agent-changes/prepared', { preHandler: authenticate }, async (request, reply) => {
    const query = ListQuerySchema.safeParse(request.query)
    if (!query.success) return reply.status(400).send({ error: 'Invalid query parameters', details: z.flattenError(query.error) })
    return reply.send(await reviewList(query.data.ids, request.user.sub))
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
    const { warnings: found, before, after, body, ...prepared } = await prepare(result.data, userId)
    const warnings = found.filter((w) => typeof w === 'string')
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
        warnings,
        expiresAt: new Date(Date.now() + PREPARED_FOR_MS),
      },
    })
    return reply.status(201).send({ id, kind, action, title, context, changes, warnings, expiresAt })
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
