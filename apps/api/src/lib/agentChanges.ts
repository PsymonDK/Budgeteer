// Changes an AI agent makes in two steps: it prepares one, shows the user exactly what would be
// saved, and saves it once the user agrees. This file has the parts without a database: what can
// be asked for, how old and new values are shown, and the checks that catch a misread amount.
// The steps themselves are in routes/agentChanges.ts.
import type { AgentChangeKind } from '@prisma/client'
import { z } from 'zod'
import { BASE_CURRENCY } from './currency'
import { pensionBasis, type BenefitItem, type BruttoItem, type PayPart, type PayslipLine } from './taxCalcDK'

// ── What can be asked for ─────────────────────────────────────────────────────

const amount = z.number().positive().max(99_999_999.99)
const currencyCode = z.string().length(3).toUpperCase()
const recordId = z.string().min(1).max(50)
const dayOfMonth = z.number().int().min(1).max(31)
const monthNumber = z.number().int().min(1).max(12)

const AMOUNT_NOTE = 'A plain number: the Danish 12.345,67 is 12345.67.'

const entryFields = {
  id: recordId.optional().describe('The entry to change. Leave out to add a new one. When changing, pass only the fields that change.'),
  budgetYearId: recordId.optional().describe('Budget year to add it to. Default: the active one.'),
  label: z.string().trim().min(1).max(200).optional().describe('Name, e.g. "Internet"'),
  amount: amount.optional().describe(`Amount per payment, not per month unless it is paid monthly. ${AMOUNT_NOTE}`),
  frequency: z.enum(['WEEKLY', 'FORTNIGHTLY', 'MONTHLY', 'QUARTERLY', 'BIANNUAL', 'ANNUAL']).optional().describe('How often that amount is paid'),
  currencyCode: currencyCode.optional().describe(`Default for a new entry: ${BASE_CURRENCY}`),
  accountId: recordId.nullable().optional().describe('Account it is paid from, from list_categories_and_accounts'),
  dueDay: dayOfMonth.nullable().optional().describe('Day of the month it is paid'),
  paymentMethod: z.enum(['AUTOMATIC', 'MANUAL']).optional().describe('AUTOMATIC (default) for direct debit or card, MANUAL when someone has to pay it'),
  ownership: z.enum(['SHARED', 'INDIVIDUAL', 'CUSTOM']).optional().describe('Who pays: SHARED by income (default), INDIVIDUAL with ownedByUserId, CUSTOM with customSplits'),
  ownedByUserId: recordId.nullable().optional().describe('Member who pays all of it, from list_households'),
  customSplits: z.array(z.object({ userId: recordId, pct: z.number().min(0).max(100) })).max(50).optional().describe('Percentage per member, adding up to 100'),
  notes: z.string().max(2000).nullable().optional(),
}

const ExpenseInput = z.object({
  ...entryFields,
  categoryId: recordId.optional().describe('From list_categories_and_accounts. Needed for a new expense.'),
  startMonth: monthNumber.nullable().optional().describe('First month of the year it applies, when not all year'),
  endMonth: monthNumber.nullable().optional().describe('Last month of the year it applies, when not all year. A yearly payment falls in this month.'),
})

const SavingsInput = z.object({
  ...entryFields,
  categoryId: recordId.nullable().optional().describe('A savings category from list_categories_and_accounts'),
})

export const PAYSLIP_LINE_TYPES = ['benefit_in_kind', 'employee_pension', 'atp', 'gross_deduction', 'am_bidrag', 'a_skat', 'net_deduction'] as const

const lines = z.array(z.object({
  label: z.string().trim().min(1).max(200).describe('As printed on the payslip'),
  amount: z.number().nonnegative().max(99_999_999.99).describe('Positive, also when printed with a minus'),
  type: z.enum(PAYSLIP_LINE_TYPES),
  pensionable: z.boolean().optional().describe('Only for benefit_in_kind: whether pension is calculated from it too. Default: no'),
})).max(50)

const LINES_NOTE = 'employee_pension: the employee\'s own share only; atp; gross_deduction: other deductions before tax (salary sacrifice, health insurance before tax); am_bidrag; a_skat; net_deduction: after tax (canteen, staff club, health insurance after tax); benefit_in_kind: the taxed value of a benefit such as a free phone, which is not taken from the pay. Leave out the employer\'s pension, holiday pay sections and year-to-date columns.'

const jobId = recordId.optional().describe("One of the user's own jobs, from get_my_income. Not needed with one job. For a job that is prepared but not saved yet: the id prepare_job returned.")

const reimbursements = amount.optional().describe('Mileage, travel or other expenses paid back to the user in the same payment, added together. They are not income, so the saved net leaves them out.')

const payParts = z.array(z.object({
  label: z.string().trim().min(1).max(200),
  amount,
  pensionable: z.boolean().describe('Whether pension is calculated from it. The payslip often prints the amount pension is calculated from (Grundlag): the parts with pension, and any benefit with pension, add up to it'),
})).max(50).optional().describe('What the gross consists of, such as salary, supplements and fritvalg. They add up to the gross. Needed when pension is not calculated from all of it. An empty list: no longer split.')

const pensionEmployer = z.number().nonnegative().max(99_999_999.99).optional().describe("The employer's own pension payment (firmabidrag), when printed. It is not taken from the pay, so never put it in lines.")

const taxRate = z.number().min(0).max(100)
const TAX_RATE_NOTE = 'Trækprocent, e.g. 38'
const MONTHLY_DEDUCTION_NOTE = 'Månedsfradrag: the monthly deduction, not the yearly one'

const PayslipInput = z.object({
  jobId,
  year: z.number().int().min(2000).max(2100),
  month: monthNumber,
  grossAmount: amount.describe(`Pay for the period before all deductions, without reimbursements. ${AMOUNT_NOTE}`),
  netAmount: amount.describe('The amount paid out, exactly as printed. Never calculate it yourself: it is used to check the other figures.'),
  currencyCode: currencyCode.describe(`Currency printed on the payslip. Only ${BASE_CURRENCY} can be saved for a single month.`),
  lines: lines.min(1).describe(`Every deduction for the period. ${LINES_NOTE}`),
  reimbursements,
  payParts,
  pensionEmployer,
  note: z.string().max(500).nullable().optional(),
  useAsSalary: z.boolean().optional().describe('Also use this pay as the usual salary from this month on. Only when the user asked for it or said yes to it.'),
  taxCard: z.object({
    taxRate: taxRate.optional().describe(`${TAX_RATE_NOTE}. Left out: kept from the current tax card`),
    monthlyDeduction: z.number().nonnegative().max(99_999_999.99).optional().describe(`${MONTHLY_DEDUCTION_NOTE}. Left out: kept from the current tax card`),
  }).optional().describe("Also make this payslip the job's tax card from this month on. Pension, ATP, benefits and fixed deductions are worked out from the lines, so only pass it when they are the same every month. Only when the user asked for it or said yes to it. Danish jobs only."),
})

const SalaryInput = z.object({
  jobId,
  effectiveFrom: z.iso.date().describe('First day the salary applies, YYYY-MM-DD. A salary that already starts that day is replaced.'),
  grossAmount: amount.describe(`Monthly pay before deductions. ${AMOUNT_NOTE}`),
  netAmount: amount.optional().describe('Monthly pay after deductions. Leave out when it is not known: it is calculated when the job has a Danish tax card. Needed together with lines.'),
  currencyCode: currencyCode.describe('Currency the salary is paid in'),
  lines: lines.optional().describe(`Deductions, when known from a payslip. Without them the net is calculated from the tax card if there is one. ${LINES_NOTE}`),
  reimbursements,
  payParts,
  pensionEmployer: pensionEmployer.describe("The employer's own pension payment, together with lines. Without lines it is calculated from the tax card."),
})

const items = z.array(z.object({ label: z.string().trim().min(1).max(100), amount: z.number().nonnegative().max(99_999_999.99) })).max(50).optional()

const TaxCardInput = z.object({
  id: recordId.optional().describe('The tax card to change, from get_my_income. Leave out to add a new one. When changing, pass only the fields that change.'),
  jobId,
  effectiveFrom: z.iso.date().optional().describe('First day it applies, YYYY-MM-DD. Usually the first of a month'),
  taxRate: taxRate.optional().describe(TAX_RATE_NOTE),
  monthlyDeduction: z.number().nonnegative().max(99_999_999.99).optional().describe(MONTHLY_DEDUCTION_NOTE),
  municipality: z.string().trim().min(1).max(100).nullable().optional(),
  pensionEmployeePct: z.number().min(0).max(100).nullable().optional().describe("The employee's own pension, in percent of the pay"),
  pensionEmployerPct: z.number().min(0).max(100).nullable().optional().describe("The employer's pension, in percent of the pay"),
  atpAmount: z.number().nonnegative().max(9_999).nullable().optional().describe("The employee's monthly ATP. Null: the standard 99"),
  deductionsBeforeTax: items.describe('Fixed monthly deductions before tax, such as salary sacrifice. Replaces the whole list'),
  taxedBenefits: z.array(z.object({ label: z.string().trim().min(1).max(100), amount: z.number().nonnegative().max(99_999_999.99), pensionable: z.boolean() })).max(50).optional()
    .describe('Taxed but not paid out, such as a company car or a free phone. Replaces the whole list'),
  deductionsAfterTax: items.describe('Fixed monthly deductions after tax, such as canteen. Replaces the whole list'),
})

const BonusInput = z.object({
  id: recordId.optional().describe('The bonus to change. Leave out to add a new one. When changing, pass only the fields that change.'),
  jobId,
  label: z.string().trim().min(1).max(200).optional(),
  grossAmount: amount.optional().describe(`Before tax. ${AMOUNT_NOTE}`),
  netAmount: amount.nullable().optional().describe('After tax. Null or left out: calculated when the job has a Danish tax card.'),
  includePension: z.boolean().optional().describe("Whether the employee's pension percentage is taken from it, when the net is calculated"),
  paymentDate: z.iso.date().optional(),
  includeInBudget: z.boolean().optional().describe('Whether it counts as income in the budget. Ask the user when adding one.'),
  budgetMode: z.enum(['ONE_OFF', 'SPREAD_ANNUALLY']).optional().describe('When it counts: ONE_OFF in the month it is paid, or SPREAD_ANNUALLY over twelve months'),
  currencyCode: currencyCode.optional(),
})

const PriceInput = z.object({
  id: recordId.describe('The expense line that counts in that month, from list_expenses'),
  amount: amount.describe(`The new amount per payment. ${AMOUNT_NOTE}`),
  month: monthNumber.describe('The month whose payment has the new price'),
  appliesTo: z.enum(['THIS_MONTH_ONLY', 'FROM_THIS_MONTH_ON']).describe('Ask the user, unless they already said it'),
})

const JobInput = z.object({
  id: recordId.optional().describe('The job to change. Leave out to add a new one. When changing, pass only the fields that change.'),
  name: z.string().trim().min(1).max(200).optional().describe('Job title or another name the user knows it by'),
  employer: z.string().trim().min(1).max(200).nullable().optional(),
  country: z.string().trim().min(2).max(10).toUpperCase().optional().describe('Country the pay is taxed in, as a two-letter code. Default for a new job: DK'),
  startDate: z.iso.date().optional().describe('First day of the job. Ask the user when the payslip does not say it: income counts from this month on.'),
  endDate: z.iso.date().nullable().optional().describe('Last day, when the job has ended or will. The whole month still counts.'),
})

const IncomeShareInput = z.object({
  jobId,
  householdId: recordId.optional().describe('From list_households. Not needed with one household.'),
  pct: z.number().min(0).max(100).describe("Percentage of the job's income that counts in the household's budget. Ask the user."),
})

const PaymentInput = z.object({
  paymentId: recordId.describe('From get_month_overview'),
  status: z.enum(['PAID', 'PENDING', 'DISMISSED']).describe('PENDING takes a payment that was marked by mistake back to unpaid. DISMISSED takes it off the list without marking it paid, and needs a reason'),
  reason: z.enum(['PAID_ELSEWHERE', 'SKIPPED']).optional().describe('Only with DISMISSED. PAID_ELSEWHERE: paid in a way Budgeteer does not follow; SKIPPED: not paid this month. Ask the user'),
})

const TransferInput = z.object({
  transferId: recordId.describe('From get_month_overview'),
  status: z.enum(['PAID', 'PENDING']).describe('PENDING takes a transfer that was marked by mistake back to unpaid'),
  amount: amount.optional().describe(`What was transferred, when it was not the planned amount. ${AMOUNT_NOTE}`),
})

const REMOVABLE = ['EXPENSE', 'SAVINGS', 'PAYSLIP', 'SALARY', 'BONUS', 'TAX_CARD'] as const

const RestoreInput = z.object({
  record: z.enum(REMOVABLE).describe('From list_trash'),
  id: recordId,
})

const RemovalInput = z.object({
  record: z.enum(REMOVABLE).describe('PAYSLIP is one month\'s pay (an "override" in get_my_income)'),
  id: recordId,
})

/** What each prepare tool takes. */
export const CHANGE_INPUTS = { EXPENSE: ExpenseInput, SAVINGS: SavingsInput, PAYSLIP: PayslipInput, SALARY: SalaryInput, TAX_CARD: TaxCardInput, BONUS: BonusInput, JOB: JobInput, INCOME_SHARE: IncomeShareInput, PAYMENT: PaymentInput, TRANSFER: TransferInput, PRICE: PriceInput, REMOVAL: RemovalInput, RESTORE: RestoreInput }

export const PrepareChangeSchema = z.discriminatedUnion('kind', [
  ExpenseInput.extend({ kind: z.literal('EXPENSE') }),
  SavingsInput.extend({ kind: z.literal('SAVINGS') }),
  PayslipInput.extend({ kind: z.literal('PAYSLIP') }),
  SalaryInput.extend({ kind: z.literal('SALARY') }),
  TaxCardInput.extend({ kind: z.literal('TAX_CARD') }),
  BonusInput.extend({ kind: z.literal('BONUS') }),
  JobInput.extend({ kind: z.literal('JOB') }),
  IncomeShareInput.extend({ kind: z.literal('INCOME_SHARE') }),
  PaymentInput.extend({ kind: z.literal('PAYMENT') }),
  TransferInput.extend({ kind: z.literal('TRANSFER') }),
  PriceInput.extend({ kind: z.literal('PRICE') }),
  RemovalInput.extend({ kind: z.literal('REMOVAL') }),
  RestoreInput.extend({ kind: z.literal('RESTORE') }),
])

export type AgentPayslipLine = z.infer<typeof lines>[number]

const LINE_TYPES: Record<(typeof PAYSLIP_LINE_TYPES)[number], Pick<PayslipLine, 'type' | 'sankeyGroup'>> = {
  benefit_in_kind: { type: 'benefit_in_kind', sankeyGroup: 'brutto_benefits' },
  employee_pension: { type: 'pre_am', sankeyGroup: 'pension_employee' },
  atp: { type: 'pre_am', sankeyGroup: 'atp' },
  gross_deduction: { type: 'pre_am', sankeyGroup: 'brutto_benefits' },
  am_bidrag: { type: 'am_bidrag', sankeyGroup: 'am_bidrag' },
  a_skat: { type: 'a_skat', sankeyGroup: 'a_skat' },
  net_deduction: { type: 'post_tax', sankeyGroup: 'other_deductions' },
}

export const toPayslipLines = (given: AgentPayslipLine[]): PayslipLine[] =>
  given.map(({ label, amount, type }) => ({ label, amount, ...LINE_TYPES[type], isCalculated: false }))

/** The parts of the pay must be the gross. */
export function payPartsMismatch(gross: number, parts: PayPart[] | null): string | null {
  if (!parts || parts.length === 0) return null
  const sum = round2(parts.reduce((s, p) => s + p.amount, 0))
  return Math.abs(sum - gross) <= 0.01 ? null : `The parts of the pay add up to ${sum.toFixed(2)}, not the gross ${gross.toFixed(2)}. Read the document again, and ask the user if it still does not add up.`
}

/** The app's fields of a tax card, from what an agent passes. */
export function toTaxCardFields(input: Omit<z.infer<typeof TaxCardInput>, 'id' | 'jobId'>) {
  const { taxRate: rate, monthlyDeduction, deductionsBeforeTax, taxedBenefits, deductionsAfterTax, ...same } = input
  const monthly = (list: { label: string; amount: number }[] | undefined): BruttoItem[] | undefined => list?.map(({ label, amount: monthlyAmount }) => ({ label, monthlyAmount }))
  return {
    ...same,
    traekprocent: rate,
    personfradragMonthly: monthlyDeduction,
    bruttoItems: monthly(deductionsBeforeTax),
    benefitItems: taxedBenefits?.map(({ label, amount: monthlyAmount, pensionable }): BenefitItem => ({ label, monthlyAmount, pensionable })),
    netItems: monthly(deductionsAfterTax),
  }
}

/** The settings of a tax card that follow from a payslip's lines, as in the app's payslip import. */
export function taxCardFromPayslip(gross: number, parts: PayPart[] | null, given: AgentPayslipLine[], employerPension: number | undefined) {
  const of = (type: AgentPayslipLine['type']) => given.filter((l) => l.type === type)
  const sum = (type: AgentPayslipLine['type']) => of(type).reduce((s, l) => s + l.amount, 0)
  const monthly = (type: AgentPayslipLine['type']): BruttoItem[] => of(type).map((l) => ({ label: l.label, monthlyAmount: l.amount }))
  const benefitItems = of('benefit_in_kind').map((l): BenefitItem => ({ label: l.label, monthlyAmount: l.amount, pensionable: l.pensionable === true }))
  const basis = pensionBasis(gross, parts, benefitItems)
  const pctOf = (paid: number) => (paid > 0 && basis > 0 ? round2(paid / basis * 100) : null)
  return {
    pensionEmployeePct: pctOf(sum('employee_pension')),
    pensionEmployerPct: pctOf(employerPension ?? 0),
    atpAmount: of('atp').length > 0 ? sum('atp') : null,
    bruttoItems: monthly('gross_deduction'),
    benefitItems,
    netItems: monthly('net_deduction'),
  }
}

/** A pension percentage is nearly always a round one, unless it is worked out from the wrong amount. */
export function pensionPctWarning(...pcts: (number | null)[]): string | null {
  const odd = pcts.find((p) => p !== null && Math.abs(p * 4 - Math.round(p * 4)) > 0.08)
  return odd ? `Pension is ${odd.toFixed(2)}% of the pay it is calculated from, which is an unusual percentage. Check which parts of the pay and which benefits have pension.` : null
}

/** A yearly deduction or a tax rate that is unlikely on a tax card. */
export function taxCardWarnings(rate: number, monthlyDeduction: number): string[] {
  return [
    ...(rate < 20 || rate > 65 ? [`A tax rate of ${rate}% is unusual. Check it with the tax card.`] : []),
    ...(monthlyDeduction > 20_000 ? [`A monthly deduction of ${kr(monthlyDeduction)} is unusually high. Check that it is not the yearly one.`] : []),
  ]
}

// ── Stored values, as kept in AgentChange.before and .after ───────────────────

/** A record's stored fields with amounts as strings and dates as ISO strings. */
export type Snapshot = Record<string, unknown>

const ENTRY_FIELDS = [
  'label', 'amount', 'frequency', 'monthlyEquivalent', 'forwardMonthlyEquivalent', 'dueDay', 'paymentMethod', 'notes',
  'currencyCode', 'originalAmount', 'rateUsed', 'rateDate', 'ownership', 'ownedByUserId', 'categoryId', 'accountId',
]
const PAY_FIELDS = ['grossAmount', 'netAmount', 'payParts', 'payslipLines', 'pensionEmployerMonthly', 'deductionsSource']

/** The columns an undo puts back. */
export const STORED_FIELDS: Record<AgentChangeKind, string[]> = {
  EXPENSE: [...ENTRY_FIELDS, 'startMonth', 'endMonth', 'priceGroupId', 'isOneMonthPrice'],
  SAVINGS: ENTRY_FIELDS,
  PAYSLIP: ['year', 'month', 'note', ...PAY_FIELDS],
  SALARY: ['effectiveFrom', 'currencyCode', 'rateUsed', ...PAY_FIELDS],
  BONUS: ['label', 'grossAmount', 'netAmount', 'paymentDate', 'includeInBudget', 'budgetMode', 'currencyCode', 'rateUsed', 'deductionsSource', 'includePension'],
  TAX_CARD: ['effectiveFrom', 'traekprocent', 'personfradragMonthly', 'municipality', 'pensionEmployeePct', 'pensionEmployerPct', 'atpAmount', 'bruttoItems', 'benefitItems', 'netItems'],
  PAY_SETUP: [], // several records, see PayRecord
  JOB: ['name', 'employer', 'country', 'startDate', 'endDate'],
  INCOME_SHARE: ['householdId', 'budgetYearId', 'allocationPct'],
  PAYMENT: ['type', 'entryLabel', 'month', 'dueAmount', 'status', 'dismissReason', 'actualAmount', 'paidAt'],
  TRANSFER: ['year', 'month', 'calculatedAmount', 'status', 'actualAmount', 'paidAt'],
  PRICE: [], // several lines, see priceSnapshot
}

// Changed by the daily currency update, so a difference isn't someone's edit
const SYSTEM_FIELDS = new Set(['monthlyEquivalent', 'forwardMonthlyEquivalent', 'rateUsed', 'rateDate', 'originalAmount', 'entryLabel', 'dueAmount', 'calculatedAmount'])
// Follow the tax card when the net is calculated from it
const TAX_CARD_FIELDS = new Set(['netAmount', 'payslipLines', 'pensionEmployerMonthly'])

interface CustomSplit { userId: string; pct: { toString(): string } }

export function snapshot(kind: AgentChangeKind, row: Record<string, unknown>): Snapshot {
  const out: Snapshot = {}
  for (const field of STORED_FIELDS[kind]) {
    const value = row[field]
    if (value === null || value === undefined) out[field] = null
    else if (value instanceof Date) out[field] = value.toISOString()
    else if (typeof value === 'object' && !Array.isArray(value)) out[field] = String(value) // Decimal
    else out[field] = value
  }
  if (kind === 'EXPENSE' || kind === 'SAVINGS') {
    out.customSplits = ((row.customSplits ?? []) as CustomSplit[])
      .map((s) => ({ userId: s.userId, pct: Number(s.pct) }))
      .sort((a, b) => a.userId.localeCompare(b.userId))
  }
  return out
}

/** A line of an expense with a changed price. Without an id it isn't saved yet. */
export interface SnapshotLine { id: string | null; values: Snapshot }

/** What a new price does: the lines of the expense, the changed one first. */
export function priceSnapshot(lines: SnapshotLine[], change: { month: number; oneMonth: boolean }): Snapshot {
  const { label, currencyCode } = lines[0].values
  const monthlyEquivalent = lines.reduce((sum, l) => sum + Number(l.values.monthlyEquivalent), 0).toFixed(2)
  return { label, currencyCode, monthlyEquivalent, ...change, lines }
}

/**
 * A tax card changes the pay that is calculated from it, and a payslip can become the tax card and
 * the salary too. Such a change keeps every record it touches, so that all of it can be shown and undone.
 */
export type PayRecordKind = 'PAYSLIP' | 'TAX_CARD' | 'SALARY' | 'BONUS'
export interface PayRecord {
  kind: PayRecordKind
  /** Null for a record that isn't saved yet */
  id: string | null
  values: Snapshot
  /** For a new salary: the pay it takes over from */
  replaces?: Snapshot
}

export const isPayChange = (kind: AgentChangeKind): kind is 'TAX_CARD' | 'PAY_SETUP' => kind === 'TAX_CARD' || kind === 'PAY_SETUP'
export const payRecordsOf = (s: Snapshot | null) => (s?.records ?? []) as PayRecord[]

const RECORD_ORDER: PayRecordKind[] = ['PAYSLIP', 'TAX_CARD', 'SALARY', 'BONUS']
const recordDate = ({ values: v }: PayRecord) => String(v.effectiveFrom ?? v.paymentDate ?? `${v.year}-${String(v.month).padStart(2, '0')}`)
const byKindAndDate = (a: PayRecord, b: PayRecord) => RECORD_ORDER.indexOf(a.kind) - RECORD_ORDER.indexOf(b.kind) || recordDate(a).localeCompare(recordDate(b)) || String(a.id).localeCompare(String(b.id))

/** The records that differ between two states of a job's pay. */
export function payDifference(before: PayRecord[], after: PayRecord[]): { before: PayRecord[]; after: PayRecord[] } {
  const isIn = (list: PayRecord[]) => (r: PayRecord) => list.some((o) => o.id === r.id && JSON.stringify(o.values) === JSON.stringify(r.values))
  const start = (r: PayRecord) => String(r.values.effectiveFrom)
  const changed = after.filter((r) => !isIn(before)(r)).map((r) => {
    if (r.kind !== 'SALARY' || before.some((b) => b.id === r.id)) return r
    const [previous] = before.filter((b) => b.kind === 'SALARY' && start(b) <= start(r)).sort((a, b) => start(b).localeCompare(start(a)))
    return previous ? { ...r, replaces: previous.values } : r
  })
  return { before: before.filter((r) => !isIn(after)(r)).sort(byKindAndDate), after: changed.sort(byKindAndDate) }
}

/** Whether saving did what was shown. A record that wasn't saved yet had no id. */
export function samePayRecords(shown: PayRecord[], saved: PayRecord[]): boolean {
  // Stored as jsonb in between, which orders the keys its own way
  const inOrder = (_key: string, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v)
  const comparableRecords = (list: PayRecord[]) => JSON.stringify(list.map((r) => [r.kind, r.values]), inOrder)
  return comparableRecords(shown) === comparableRecords(saved) && shown.every((r, i) => r.id === null || r.id === saved[i].id)
}

const comparable = (field: string, value: unknown) =>
  JSON.stringify(field === 'payslipLines' && Array.isArray(value) ? (value as PayslipLine[]).map((l) => [l.label, l.amount, l.type]) : value ?? null)

const comparableSplits = (value: unknown) => ((value ?? []) as CustomSplit[]).map((s) => `${s.userId}:${Number(s.pct)}`).join()

/** Whether a record still has the values someone chose, ignoring what the app updates by itself. */
export function isSameRecord(a: Snapshot, b: Snapshot): boolean {
  const calculated = a.deductionsSource === 'CALCULATED' && b.deductionsSource === 'CALCULATED'
  return comparableSplits(a.customSplits) === comparableSplits(b.customSplits) && Object.keys(a).every((field) =>
    field === 'customSplits' || SYSTEM_FIELDS.has(field) || (calculated && TAX_CARD_FIELDS.has(field)) || comparable(field, a[field]) === comparable(field, b[field]))
}

// ── Old and new values, as shown ──────────────────────────────────────────────

export interface ChangeRow {
  label: string
  from: string | null
  to: string | null
  /** Set when from and to are amounts */
  currency?: string
}

/** Names of the categories, accounts and members a snapshot refers to, by id. */
export type Names = Map<string, string>

const FREQUENCY: Record<string, string> = {
  WEEKLY: 'Weekly', FORTNIGHTLY: 'Every two weeks', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', BIANNUAL: 'Twice a year', ANNUAL: 'Yearly',
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

interface Field { label: string; amountIn?: 'own' | 'base'; show: (s: Snapshot, names: Names) => string | null }

const text = (field: string) => (s: Snapshot) => (s[field] === null || s[field] === undefined ? null : String(s[field]))
const money = (field: string) => (s: Snapshot) => (s[field] === null || s[field] === undefined ? null : Number(s[field]).toFixed(2))
const day = (field: string) => (s: Snapshot) => (s[field] ? String(s[field]).slice(0, 10) : null)
const named = (field: string) => (s: Snapshot, names: Names) => (s[field] ? names.get(String(s[field])) ?? 'Unknown' : null)
const month = (field: string) => (s: Snapshot) => (s[field] ? MONTHS[Number(s[field]) - 1] : null)

function paidBy(s: Snapshot, names: Names): string {
  if (s.ownership === 'INDIVIDUAL') return named('ownedByUserId')(s, names) ?? 'Unknown'
  if (s.ownership === 'CUSTOM') return (s.customSplits as CustomSplit[]).map((c) => `${names.get(c.userId) ?? 'Unknown'} ${Number(c.pct)}%`).join(', ')
  return 'Shared by income'
}

function deductions(s: Snapshot): string | null {
  const given = s.payslipLines as PayslipLine[] | null
  if (!given || given.length === 0) return null
  return given.map((l) => `${l.label} ${l.amount.toFixed(2)}${l.type === 'benefit_in_kind' ? ' (benefit, not deducted)' : ''}`).join('; ')
}

function parts(s: Snapshot): string | null {
  const given = (s.payParts ?? []) as PayPart[]
  return given.length === 0 ? null : given.map((p) => `${p.label} ${p.amount.toFixed(2)}${p.pensionable ? '' : ' (without pension)'}`).join('; ')
}

/** "270.00 DKK January to November, then 332.00 DKK in December" */
function prices(s: Snapshot): string {
  const start = (l: SnapshotLine) => Number(l.values.startMonth ?? 1)
  return [...(s.lines as SnapshotLine[])].sort((a, b) => start(a) - start(b)).map((l) => {
    const [from, to] = [start(l), Number(l.values.endMonth ?? 12)]
    const months = from === 1 && to === 12 ? 'all year' : from === to ? `in ${MONTHS[from - 1]}` : `${MONTHS[from - 1]} to ${MONTHS[to - 1]}`
    return `${kr(Number(l.values.amount), currencyOf(s))} ${months}`
  }).join(', then ')
}

const ENTRY_ROWS: Field[] = [
  { label: 'Name', show: text('label') },
  { label: 'Amount', amountIn: 'own', show: money('amount') },
  { label: 'Paid', show: (s) => FREQUENCY[String(s.frequency)] },
  { label: 'Monthly average', amountIn: 'base', show: money('monthlyEquivalent') },
  { label: 'Category', show: named('categoryId') },
  { label: 'First month', show: month('startMonth') },
  { label: 'Last month', show: month('endMonth') },
  { label: 'Account', show: named('accountId') },
  { label: 'Due day', show: text('dueDay') },
  { label: 'Payment', show: (s) => (s.paymentMethod === 'MANUAL' ? 'By hand' : 'Automatic') },
  { label: 'Paid by', show: paidBy },
  { label: 'Notes', show: text('notes') },
]
const PAY_ROWS: Field[] = [
  { label: 'Gross', amountIn: 'own', show: money('grossAmount') },
  { label: 'Net', amountIn: 'own', show: money('netAmount') },
  { label: 'Deductions', show: deductions },
  { label: 'Pay parts', show: parts },
  { label: 'Employer pension', amountIn: 'own', show: money('pensionEmployerMonthly') },
]

const percent = (field: string) => (s: Snapshot) => (s[field] === null || s[field] === undefined ? null : `${Number(s[field])}%`)
const monthlyItems = (field: string) => (s: Snapshot) => {
  const list = (s[field] ?? []) as (BruttoItem & { pensionable?: boolean })[]
  return list.length === 0 ? null : list.map((i) => `${i.label} ${i.monthlyAmount.toFixed(2)}${i.pensionable ? ' (with pension)' : ''}`).join('; ')
}
const TAX_CARD_ROWS: Field[] = [
  { label: 'From', show: day('effectiveFrom') },
  { label: 'Tax rate', show: percent('traekprocent') },
  { label: 'Monthly deduction', amountIn: 'base', show: money('personfradragMonthly') },
  { label: 'Municipality', show: text('municipality') },
  { label: 'Own pension', show: percent('pensionEmployeePct') },
  { label: 'Employer pension', show: percent('pensionEmployerPct') },
  { label: 'ATP', amountIn: 'base', show: money('atpAmount') },
  { label: 'Deductions before tax', show: monthlyItems('bruttoItems') },
  { label: 'Taxed benefits', show: monthlyItems('benefitItems') },
  { label: 'Deductions after tax', show: monthlyItems('netItems') },
]

const PAYMENT_STATUS: Record<string, string> = { PENDING: 'Not paid', PAID: 'Paid', DISMISSED: 'Taken off the list', SKIPPED: 'Moved to the next month' }

const SHOWN: Record<AgentChangeKind, Field[]> = {
  EXPENSE: ENTRY_ROWS,
  SAVINGS: ENTRY_ROWS,
  PAYSLIP: [{ label: 'Month', show: (s) => `${MONTHS[Number(s.month) - 1]} ${s.year}` }, ...PAY_ROWS, { label: 'Note', show: text('note') }],
  SALARY: [{ label: 'From', show: day('effectiveFrom') }, ...PAY_ROWS],
  BONUS: [
    { label: 'Name', show: text('label') },
    { label: 'Payment date', show: day('paymentDate') },
    { label: 'Gross', amountIn: 'own', show: money('grossAmount') },
    { label: 'Net', amountIn: 'own', show: money('netAmount') },
    { label: 'In the budget', show: (s) => (!s.includeInBudget ? 'No' : s.budgetMode === 'SPREAD_ANNUALLY' ? 'Spread over twelve months' : 'In the month it is paid') },
  ],
  TAX_CARD: TAX_CARD_ROWS,
  PAY_SETUP: [], // see payRows
  JOB: [
    { label: 'Name', show: text('name') },
    { label: 'Employer', show: text('employer') },
    { label: 'Country', show: text('country') },
    { label: 'First day', show: day('startDate') },
    { label: 'Last day', show: day('endDate') },
  ],
  INCOME_SHARE: [
    { label: 'Household', show: named('householdId') },
    { label: 'Share of the income', show: (s) => `${Number(s.allocationPct)}%` },
  ],
  PAYMENT: [
    { label: 'Status', show: (s) => `${PAYMENT_STATUS[String(s.status)]}${s.dismissReason ? ` (${s.dismissReason === 'SKIPPED' ? 'skipped this month' : 'paid elsewhere'})` : ''}` },
    { label: 'Paid amount', amountIn: 'base', show: money('actualAmount') },
  ],
  TRANSFER: [
    { label: 'Status', show: (s) => (s.status === 'PENDING' ? 'Not paid' : 'Paid') },
    { label: 'Transferred amount', amountIn: 'base', show: money('actualAmount') },
  ],
  PRICE: [
    { label: 'Price', show: prices },
    { label: 'Monthly average', amountIn: 'base', show: money('monthlyEquivalent') },
  ],
}

const currencyOf = (s: Snapshot | null) => (s?.currencyCode as string | null | undefined) ?? BASE_CURRENCY

/** The values that differ. Without `before` it's a new record, without `after` a removed one. */
export function changeRows(kind: AgentChangeKind, before: Snapshot | null, after: Snapshot | null, names: Names): ChangeRow[] {
  return isPayChange(kind) ? payRows(kind, before, after, names) : fieldRows(SHOWN[kind], before, after, names)
}

/** What a tax card, or a payslip that becomes more than one month's pay, changes in all records. */
function payRows(kind: 'TAX_CARD' | 'PAY_SETUP', wasAll: Snapshot | null, nowAll: Snapshot | null, names: Names): ChangeRow[] {
  const before = payRecordsOf(wasAll)
  const after = payRecordsOf(nowAll)
  // The record the change is about is shown in full, the others by what the user is paid
  const main = kind === 'TAX_CARD' ? 'TAX_CARD' : 'PAYSLIP'
  const pairs = [
    ...after.map((now) => ({ now, was: before.find((b) => b.id !== null && b.id === now.id) })),
    ...before.filter((b) => !after.some((now) => now.id === b.id)).map((was) => ({ now: undefined, was })),
  ]
  const isMain = ({ kind: own, values: v }: PayRecord) =>
    own === main && (main === 'TAX_CARD' || (v.year === nowAll?.year && v.month === nowAll?.month))
  return pairs.flatMap(({ now, was }) => {
    const record = (now ?? was)!
    const from = was?.values ?? null
    const to = now?.values ?? null
    if (isMain(record)) return fieldRows(SHOWN[main], from, to, names)
    if (record.kind === 'TAX_CARD') return fieldRows(TAX_CARD_ROWS, from, to, names).map((row) => ({ ...row, label: `Tax card: ${row.label.toLowerCase().replace('atp', 'ATP')}` }))
    const v = record.values
    const name = record.kind === 'SALARY' ? `salary from ${day('effectiveFrom')(v)}`
      : record.kind === 'PAYSLIP' ? `payslip ${MONTHS[Number(v.month) - 1]} ${v.year}`
      : `bonus "${v.label}" ${day('paymentDate')(v)}`
    const shown = record.kind === 'BONUS' ? [{ label: 'Net', amountIn: 'own' as const, show: money('netAmount') }] : PAY_ROWS.filter((f) => f.label !== 'Deductions')
    const rows = fieldRows(shown, from ?? record.replaces ?? null, to, names)
    // A new salary with the same net is still a new salary
    if (!was && !rows.some((r) => r.label === 'Net')) rows.push({ label: 'Net', from: null, to: money('netAmount')(v), currency: currencyOf(v) })
    return rows.map((row) => ({ ...row, label: `${row.label}, ${name}` }))
  })
}

function fieldRows(fields: Field[], before: Snapshot | null, after: Snapshot | null, names: Names): ChangeRow[] {
  const currencyChanges = before !== null && after !== null && currencyOf(before) !== currencyOf(after)
  const rows: ChangeRow[] = []
  for (const field of fields) {
    const from = before && field.show(before, names)
    const to = after && field.show(after, names)
    if (field.amountIn === 'own' && currencyChanges) {
      rows.push({ label: field.label, from: `${from} ${currencyOf(before)}`, to: `${to} ${currencyOf(after)}` })
    } else if (from !== to) {
      rows.push({ label: field.label, from, to, ...(field.amountIn && { currency: field.amountIn === 'base' ? BASE_CURRENCY : currencyOf(after ?? before) }) })
    }
  }
  return rows
}

export function changeTitle(kind: AgentChangeKind, s: Snapshot): string {
  if (kind === 'PAYSLIP') return `Payslip ${MONTHS[Number(s.month) - 1]} ${s.year}`
  if (kind === 'TAX_CARD') return `Tax card from ${day('effectiveFrom')(s)}`
  if (kind === 'PAY_SETUP') return `Payslip ${MONTHS[Number(s.month) - 1]} ${s.year}`
  if (kind === 'SALARY') return `Salary from ${day('effectiveFrom')(s)}`
  if (kind === 'JOB') return String(s.name)
  if (kind === 'INCOME_SHARE') return 'Share of income'
  if (kind === 'PAYMENT') return `${s.entryLabel}, ${MONTHS[Number(s.month) - 1]}`
  if (kind === 'TRANSFER') return `Household transfer, ${MONTHS[Number(s.month) - 1]} ${s.year}`
  if (kind === 'PRICE') return `${s.label}, new price ${s.oneMonth ? 'in' : 'from'} ${MONTHS[Number(s.month) - 1]}`
  return String(s.label)
}

// ── Several changes as one list ───────────────────────────────────────────────

interface ListedChange { kind: AgentChangeKind; action: string; title: string; parentId: string; recordId: string | null; after: Snapshot | null }

/** What tells a record apart, so that two changes to the same one are noticed. */
function target({ kind, title, parentId, recordId, after }: ListedChange): string {
  // A new record has no id yet: the same month's payslip, or the same name in one budget, is the same record
  return recordId ?? `${kind === 'PAY_SETUP' ? 'PAYSLIP' : kind} ${parentId} ${after?.householdId ?? title.toLowerCase()}`
}

/** Changes in one list that get in each other's way, by their number in the list. */
export function listConflicts(changes: ListedChange[]): string[] {
  const seen = new Map<string, number>()
  const conflicts: string[] = []
  changes.forEach((change, i) => {
    const first = seen.get(target(change))
    if (first === undefined) seen.set(target(change), i + 1)
    else conflicts.push(`Changes ${first} and ${i + 1} are about the same thing (${change.title}). Prepare one change with all of it, or leave one out.`)
  })
  changes.forEach((change, i) => {
    if (!payRecordsOf(change.after).some((r) => r.kind === 'TAX_CARD') && !(change.kind === 'TAX_CARD' && change.action === 'DELETE')) return
    changes.forEach((other, j) => {
      const followsCard = (other.kind === 'SALARY' && !(other.after?.deductionsSource === 'MANUAL' && other.after.payslipLines)) || (other.kind === 'BONUS' && other.after?.deductionsSource === 'CALCULATED')
      if (other.parentId === change.parentId && other.action !== 'DELETE' && followsCard) {
        conflicts.push(`Change ${i + 1} changes the tax card that the net of change ${j + 1} is calculated from. Save change ${i + 1} first, then prepare ${j + 1} again.`)
      }
    })
  })
  return conflicts
}

/** How a list moves a budget year's monthly average, from the entries' stored averages. */
export function monthlyDifference(changes: { before: Snapshot | null; after: Snapshot | null }[]): number {
  const average = (s: Snapshot | null) => Number(s?.monthlyEquivalent ?? 0)
  return round2(changes.reduce((sum, c) => sum + average(c.after) - average(c.before), 0))
}

// ── Checks for misread amounts ────────────────────────────────────────────────

const round2 = (n: number) => Math.round(n * 100) / 100
const kr = (n: number, currency = BASE_CURRENCY) => `${n.toFixed(2)} ${currency}`

/** Gross minus everything taken from the pay. A benefit in kind is taxed but not taken from it. */
export const netFromLines = (gross: number, given: PayslipLine[]) =>
  round2(gross - given.filter((l) => l.type !== 'benefit_in_kind').reduce((s, l) => s + l.amount, 0))

/** Why the figures of a payslip don't fit together, or null when they do (within 1). `net` is the amount paid out. */
export function payslipMismatch(gross: number, net: number, given: PayslipLine[], reimbursed = 0): string | null {
  const expected = round2(netFromLines(gross, given) + reimbursed)
  if (Math.abs(expected - net) <= 1) return null
  return `Gross ${gross.toFixed(2)} minus the deductions${reimbursed ? ' plus reimbursements' : ''} is ${expected.toFixed(2)}, but the net is ${net.toFixed(2)}: ${Math.abs(round2(expected - net)).toFixed(2)} apart. `
    + 'A line is missing, counted twice or misread, or the payment includes reimbursements such as mileage. Read the document again, and ask the user if it still does not add up. Do not change a figure just to make it fit.'
}

/** Tells why the saved net is lower than the amount on the payslip. */
export const reimbursementNote = (reimbursed: number | undefined) =>
  reimbursed ? `The net leaves out ${kr(reimbursed)} in reimbursements: they are paid out, but are not income.` : null

/** AM-bidrag is 8% of the pay after pension, ATP and other deductions before tax. */
export function amBidragWarning(gross: number, given: PayslipLine[]): string | null {
  const sum = (type: PayslipLine['type']) => given.filter((l) => l.type === type).reduce((s, l) => s + l.amount, 0)
  const paid = sum('am_bidrag')
  if (paid === 0) return null
  const base = gross - sum('pre_am')
  // Payslips differ in whether a taxed benefit is already part of the gross
  const possible = [base, base + sum('benefit_in_kind')].map((b) => b * 0.08)
  if (possible.some((p) => Math.abs(p - paid) <= Math.max(5, p * 0.02))) return null
  return `AM-bidrag is ${paid.toFixed(2)}, but 8% of the pay after deductions before tax is ${possible[0].toFixed(2)}. Check the gross amount, the pension and the line types.`
}

const UNUSUAL = 0.2
/** A misplaced decimal separator is a factor of ten or more; half of that leaves room for a real difference on top. */
const SHIFT = 5

function shiftWarning(what: string, value: number, usual: number, currency?: string): string | null {
  const ratio = value / usual
  if (ratio < SHIFT && ratio > 1 / SHIFT) return null
  return `${what} ${kr(value, currency)} is ${ratio > 1 ? `${ratio.toFixed(1)} times` : `only ${Math.round(ratio * 100)}% of`} ${kr(usual, currency)}. Check the decimal separator, and that the figures are not from the year-to-date column.`
}

/** Pay that is far from what the job usually pays. Amounts in base currency. */
export function unusualPayWarning(what: 'Gross' | 'Net', value: number, usual: number): string | null {
  if (usual <= 0) return null
  const difference = value / usual - 1
  if (Math.abs(difference) <= UNUSUAL) return null
  return shiftWarning(what, value, usual)
    ?? `${what} ${kr(value)} is ${Math.round(Math.abs(difference) * 100)}% ${difference > 0 ? 'higher' : 'lower'} than the usual ${kr(usual)}.`
}

/** A new price that is far from the current one. */
export const priceWarning = (price: number, usual: number, currency: string) => shiftWarning('The new price', price, usual, currency)

/** A changed entry whose monthly average moves by a factor that suggests a misread amount. */
export function entryAmountWarning(before: Snapshot, after: Snapshot): string | null {
  const usual = Number(before.monthlyEquivalent)
  return usual > 0 ? shiftWarning('The new monthly average', Number(after.monthlyEquivalent), usual) : null
}
