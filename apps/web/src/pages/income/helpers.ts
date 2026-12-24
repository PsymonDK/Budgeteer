import { toLocalISODate } from '../../lib/dates'
import { pensionBasis, r2, type LiveDeductions, type MonthlyItem, type PayPart, type TaxCardPreview } from '../../lib/danishTaxPreview'
import type { ExtractedLine } from '../../lib/parsePayslipCsv'
import type {
  BonusForm, DeductionOverrides, ItemForm, JobForm, OverrideForm, PayPartForm, SalaryForm, TaxCardForm, TaxCardSettings,
} from './types'

export const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

export function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' })
}

/** True when a stored date falls after this month; salaries and jobs count from the month they start in. */
export function isUpcoming(iso: string) {
  return iso.slice(0, 7) > toLocalISODate().slice(0, 7)
}

export function toDateInput(iso: string) {
  return iso.slice(0, 10)
}

// ── Empty forms ───────────────────────────────────────────────────────────────

export const emptyJob = (): JobForm => ({ name: '', employer: '', country: 'DK', startDate: toLocalISODate(), endDate: '' })
export const emptySalary = (baseCurrency: string): SalaryForm => ({ grossAmount: '', netAmount: '', effectiveFrom: toLocalISODate(), currencyCode: baseCurrency, payParts: [] })
export const emptyOverride: OverrideForm = { year: String(new Date().getFullYear()), month: String(new Date().getMonth() + 1), grossAmount: '', netAmount: '', note: '', payParts: [] }
export const emptyBonus = (baseCurrency: string): BonusForm => ({ label: '', grossAmount: '', netAmount: '', paymentDate: toLocalISODate(), includeInBudget: true, budgetMode: 'ONE_OFF', currencyCode: baseCurrency, typeNet: false, includePension: false })
export const emptyTaxCard = (): TaxCardForm => ({ effectiveFrom: toLocalISODate(), traekprocent: '', personfradragMonthly: '', municipality: '', pensionEmployeePct: '', pensionEmployerPct: '', atpAmount: '', bruttoItems: [], benefitItems: [], netItems: [] })
export const emptyDeductionOverrides = (): DeductionOverrides => ({ amBidragAmount: '', aSkattAmount: '', pensionEmployeeAmount: '', atpAmount: '' })

// ── Request payload builders ──────────────────────────────────────────────────

const monthlyItems = (items: ItemForm[]): MonthlyItem[] =>
  items.filter((i) => i.label && i.monthlyAmount).map((i) => ({ label: i.label, monthlyAmount: parseFloat(i.monthlyAmount) }))
const benefits = (items: ItemForm[]) =>
  items.filter((i) => i.label && i.monthlyAmount).map((i) => ({ label: i.label, monthlyAmount: parseFloat(i.monthlyAmount), pensionable: !!i.pensionable }))

/** The parts that are filled in, with a name for those left without one. */
export const payPartsOf = (parts: PayPartForm[]): PayPart[] =>
  parts.filter((p) => parseFloat(p.amount) > 0).map((p) => ({ label: p.label.trim() || 'Pay', amount: parseFloat(p.amount), pensionable: p.pensionable }))
export const payPartForms = (parts: PayPart[] | null | undefined): PayPartForm[] =>
  (parts ?? []).map((p) => ({ label: p.label, amount: String(p.amount), pensionable: p.pensionable }))
/** The gross that the parts add up to, as typed in a form. */
export const grossOfParts = (parts: PayPartForm[]) => String(r2(payPartsOf(parts).reduce((s, p) => s + p.amount, 0)))

/** Emptied fields are sent as null: the API leaves a field that is missing from an update unchanged. */
export function buildTaxCardPayload(data: TaxCardForm) {
  return {
    effectiveFrom: data.effectiveFrom,
    traekprocent: parseFloat(data.traekprocent),
    personfradragMonthly: parseFloat(data.personfradragMonthly),
    municipality: data.municipality || null,
    pensionEmployeePct: data.pensionEmployeePct ? parseFloat(data.pensionEmployeePct) : null,
    pensionEmployerPct: data.pensionEmployerPct ? parseFloat(data.pensionEmployerPct) : null,
    atpAmount: data.atpAmount ? parseFloat(data.atpAmount) : null,
    bruttoItems: monthlyItems(data.bruttoItems),
    benefitItems: benefits(data.benefitItems),
    netItems: monthlyItems(data.netItems),
  }
}

// An override field left blank uses the calculated amount; an explicit 0 is a real value.
function overrideOr(value: string, calculated: number): number {
  if (value.trim() === '') return calculated
  const parsed = parseFloat(value)
  return Number.isFinite(parsed) ? parsed : calculated
}

function computeManualNet(gross: number, calc: LiveDeductions, overrides: DeductionOverrides): number {
  const pension = overrideOr(overrides.pensionEmployeeAmount, calc.pensionEmployee)
  const atp = overrideOr(overrides.atpAmount, calc.atp)
  const amBidrag = overrideOr(overrides.amBidragAmount, calc.amBidrag)
  const aSkat = overrideOr(overrides.aSkattAmount, calc.aSkat)
  return r2(gross - calc.bruttoTotal - pension - atp - amBidrag - aSkat - calc.netTotal)
}

function buildPayslipLines(calc: LiveDeductions, overrides: DeductionOverrides) {
  type LineType = 'benefit_in_kind' | 'pre_am' | 'am_bidrag' | 'a_skat' | 'post_tax'
  const lines: { label: string; amount: number; type: LineType; sankeyGroup?: string; isCalculated: boolean }[] = []
  for (const item of calc.bruttoItems) {
    lines.push({ label: item.label, amount: item.monthlyAmount, type: 'pre_am', sankeyGroup: 'brutto_benefits', isCalculated: true })
  }
  const pension = overrideOr(overrides.pensionEmployeeAmount, calc.pensionEmployee)
  if (pension > 0) {
    lines.push({ label: 'Pension (employee)', amount: pension, type: 'pre_am', sankeyGroup: 'pension_employee', isCalculated: !overrides.pensionEmployeeAmount.trim() })
  }
  lines.push({ label: 'ATP', amount: overrideOr(overrides.atpAmount, calc.atp), type: 'pre_am', sankeyGroup: 'atp', isCalculated: !overrides.atpAmount.trim() })
  lines.push({ label: 'AM-bidrag (8%)', amount: overrideOr(overrides.amBidragAmount, calc.amBidrag), type: 'am_bidrag', sankeyGroup: 'am_bidrag', isCalculated: !overrides.amBidragAmount.trim() })
  lines.push({ label: 'A-skat', amount: overrideOr(overrides.aSkattAmount, calc.aSkat), type: 'a_skat', sankeyGroup: 'a_skat', isCalculated: !overrides.aSkattAmount.trim() })
  for (const item of calc.benefitItems) {
    lines.push({ label: item.label, amount: item.monthlyAmount, type: 'benefit_in_kind', sankeyGroup: 'brutto_benefits', isCalculated: true })
  }
  for (const item of calc.netItems) {
    lines.push({ label: item.label, amount: item.monthlyAmount, type: 'post_tax', sankeyGroup: 'other_deductions', isCalculated: true })
  }
  return lines
}

/**
 * Salary / override request fields derived from the DK deduction preview:
 * the net to submit and, when a deduction was edited by hand, the payslip lines.
 */
export function deductionSubmission(grossAmount: string, netAmount: string, deductionOverrides: DeductionOverrides, liveCalc: LiveDeductions | null) {
  const hasManualOverride = Object.values(deductionOverrides).some((v) => v !== '')
  const deductionPayload = (liveCalc && hasManualOverride) ? {
    payslipLines: buildPayslipLines(liveCalc, deductionOverrides),
  } : {}
  const net = liveCalc
    ? (hasManualOverride ? computeManualNet(parseFloat(grossAmount), liveCalc, deductionOverrides) : liveCalc.net)
    : parseFloat(netAmount)
  return { net, deductionPayload }
}

/** The tax card in effect on a date (YYYY-MM-DD), like the API picks it; null before the first card. */
export function taxCardAt<T extends { effectiveFrom: string }>(cards: T[], date: string): T | null {
  return cards
    .filter((c) => c.effectiveFrom.slice(0, 10) <= date)
    .reduce<T | null>((best, c) => (!best || c.effectiveFrom > best.effectiveFrom ? c : best), null)
}

/** Preview input for calcDanishDeductions from a job's active tax card. */
export function taxCardPreviewSettings(card: TaxCardSettings): TaxCardPreview {
  return {
    traekprocent: parseFloat(card.traekprocent),
    personfradragMonthly: parseFloat(card.personfradragMonthly),
    pensionEmployeePct: card.pensionEmployeePct ? parseFloat(card.pensionEmployeePct) : null,
    pensionEmployerPct: card.pensionEmployerPct ? parseFloat(card.pensionEmployerPct) : null,
    atpAmount: card.atpAmount ? parseFloat(card.atpAmount) : null,
    bruttoItems: card.bruttoItems,
    benefitItems: card.benefitItems,
    netItems: card.netItems,
  }
}

export function taxCardFormOf(card: TaxCardSettings): TaxCardForm {
  const items = (list: (MonthlyItem & { pensionable?: boolean })[] | null): ItemForm[] =>
    (list ?? []).map((i) => ({ ...i, monthlyAmount: String(i.monthlyAmount) }))
  return {
    effectiveFrom: card.effectiveFrom.slice(0, 10),
    traekprocent: card.traekprocent,
    personfradragMonthly: card.personfradragMonthly,
    municipality: card.municipality ?? '',
    pensionEmployeePct: card.pensionEmployeePct ?? '',
    pensionEmployerPct: card.pensionEmployerPct ?? '',
    atpAmount: card.atpAmount ?? '',
    bruttoItems: items(card.bruttoItems),
    benefitItems: items(card.benefitItems),
    netItems: items(card.netItems),
  }
}

export interface ReviewedPayslip {
  effectiveFrom: string
  gross: number
  payParts: PayPart[]
  lines: ExtractedLine[]
  pensionEmployer: number
  taxRate?: number
  taxDeduction?: number
}

/**
 * Tax card settings that follow from a payslip. `edits` are the fields the user changed in
 * the form; the rest is worked out again when the payslip's figures change. The tax rate and
 * deduction come from the job's current card when the payslip doesn't show them.
 */
export function taxCardFormFromPayslip(payslip: ReviewedPayslip, current: TaxCardSettings | null, edits: Partial<TaxCardForm>): TaxCardForm {
  const { gross, payParts, lines, pensionEmployer } = payslip
  const items = (picked: ExtractedLine[]): ItemForm[] => picked.map((l) => ({ label: l.label, monthlyAmount: String(l.amount) }))
  const benefitItems = edits.benefitItems
    ?? lines.filter((l) => l.type === 'benefit_in_kind').map((l) => ({ label: l.label, monthlyAmount: String(l.amount), pensionable: !!l.pensionable }))
  const base = pensionBasis(gross, payParts, benefits(benefitItems))
  const pctOf = (amount: number) => (amount > 0 && base > 0 ? String(r2(amount / base * 100)) : '')
  const atp = lines.find((l) => l.sankeyGroup === 'atp')
  return {
    effectiveFrom: payslip.effectiveFrom,
    traekprocent: payslip.taxRate !== undefined ? String(payslip.taxRate) : current?.traekprocent ?? '',
    personfradragMonthly: payslip.taxDeduction !== undefined ? String(payslip.taxDeduction) : current?.personfradragMonthly ?? '',
    municipality: current?.municipality ?? '',
    pensionEmployeePct: pctOf(lines.filter((l) => l.sankeyGroup === 'pension_employee').reduce((s, l) => s + l.amount, 0)),
    pensionEmployerPct: pctOf(pensionEmployer),
    atpAmount: atp ? String(atp.amount) : '',
    bruttoItems: items(lines.filter((l) => l.type === 'pre_am' && l.sankeyGroup !== 'pension_employee' && l.sankeyGroup !== 'atp')),
    netItems: items(lines.filter((l) => l.type === 'post_tax')),
    ...edits,
    benefitItems,
  }
}

/** The fields of a form that differ from what it showed. */
export function changedFields(before: TaxCardForm, after: TaxCardForm): Partial<TaxCardForm> {
  return Object.fromEntries((Object.keys(after) as (keyof TaxCardForm)[])
    .filter((k) => after[k] !== before[k]).map((k) => [k, after[k]])) as Partial<TaxCardForm>
}

/** Preview input from a tax card form, or null while the tax rate or deduction is missing. */
export function taxCardFormPreview(form: TaxCardForm): TaxCardPreview | null {
  const card = buildTaxCardPayload(form)
  return Number.isFinite(card.traekprocent) && Number.isFinite(card.personfradragMonthly) ? card : null
}
