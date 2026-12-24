/**
 * Danish payroll tax calculation engine.
 *
 * Constants:
 *   - AM-bidrag rate:      8%
 *   - Default ATP:         99 DKK/month (full-time employee share)
 *
 * There is no separate top tax: the trækprocent on the tax card is set by the tax agency
 * from the expected yearly income and already includes it (mellem-, top- and toptopskat
 * from 2026). An employer withholds only that percentage.
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export interface BruttoItem {
  label: string
  monthlyAmount: number
}

/** Taxed but not paid out, such as a company car or a free phone. */
export interface BenefitItem extends BruttoItem {
  /** Whether pension is calculated from it too */
  pensionable: boolean
}

/** One part of the gross pay, such as salary, a supplement or fritvalg. */
export interface PayPart {
  label: string
  amount: number
  /** Whether pension is calculated from it */
  pensionable: boolean
}

export interface TaxCardInput {
  traekprocent: number          // the tax card's withholding rate, all state and municipal tax, e.g. 38
  personfradragMonthly: number  // personal deduction, e.g. 3875
  pensionEmployeePct?: number | null
  pensionEmployerPct?: number | null
  atpAmount?: number | null
  bruttoItems?: BruttoItem[] | null
  benefitItems?: BenefitItem[] | null
  /** Fixed deductions after tax */
  netItems?: BruttoItem[] | null
}

export type PayslipLineType = 'benefit_in_kind' | 'pre_am' | 'am_bidrag' | 'a_skat' | 'post_tax'
export type SankeyGroup = 'brutto_benefits' | 'am_bidrag' | 'a_skat' | 'pension_employee' | 'atp' | 'other_deductions'

export interface PayslipLine {
  label: string
  /** Positive — deduction or benefit amount */
  amount: number
  type: PayslipLineType
  /** Which Sankey node this line aggregates into */
  sankeyGroup?: SankeyGroup
  isCalculated: boolean
}

export interface DeductionResult {
  lines: PayslipLine[]
  pensionEmployer: number
  net: number
  /** Always true — calculation uses trækprocent directly, not marginal rate tables */
  isApproximate: true
}

// ── Constants ─────────────────────────────────────────────────────────────────

const AM_BIDRAG_RATE = 0.08
const DEFAULT_ATP = 99 // DKK/month, full-time

// ── Helpers ───────────────────────────────────────────────────────────────────

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** What pension is calculated from: the whole gross, unless parts of the pay or benefits say otherwise. */
export function pensionBasis(gross: number, payParts?: PayPart[] | null, benefitItems?: BenefitItem[] | null): number {
  const withoutPension = (payParts ?? []).filter((p) => !p.pensionable).reduce((s, p) => s + p.amount, 0)
  const benefits = (benefitItems ?? []).filter((b) => b.pensionable).reduce((s, b) => s + b.monthlyAmount, 0)
  return round2(gross - withoutPension + benefits)
}

// ── Core calculation ──────────────────────────────────────────────────────────

/**
 * Calculate Danish payroll deductions for a given gross monthly salary.
 *
 * Correct calculation order (matching real Danish payroll):
 *   1. Pre-AM deductions: bruttolønsordning items + pension employee % + ATP
 *      → all reduce AM-indkomst (the base for AM-bidrag). Taxed benefits add to it
 *   2. AM-bidrag = 8% of AM-indkomst, truncated to whole DKK
 *   3. A-skat = trækprocent of what's left after personfradrag, truncated to whole DKK
 *   4. Net = gross − preAmTotal − amBidrag − aSkat − deductions after tax
 *
 * Pension is a percentage of the gross without the pay parts it isn't calculated
 * from, plus the benefits it is. Brutto items don't lower it.
 *
 * Pension employer contribution is returned separately — it is an employer cost
 * only and does not appear on the employee's net pay.
 */
export function calcDanishDeductions(gross: number, settings: TaxCardInput, payParts?: PayPart[] | null): DeductionResult {
  const lines: PayslipLine[] = []

  // ── Step 1: Pre-AM deductions (reduce AM base) ─────────────────────────────
  const bruttoItems = settings.bruttoItems ?? []
  const bruttoTotal = round2(bruttoItems.reduce((s, i) => s + i.monthlyAmount, 0))

  for (const item of bruttoItems) {
    lines.push({
      label: item.label,
      amount: item.monthlyAmount,
      type: 'pre_am',
      sankeyGroup: 'brutto_benefits',
      isCalculated: true,
    })
  }

  const benefitItems = settings.benefitItems ?? []
  const benefitTotal = round2(benefitItems.reduce((s, i) => s + i.monthlyAmount, 0))
  const pensionBase = pensionBasis(gross, payParts, benefitItems)

  const pensionEmployee = settings.pensionEmployeePct
    ? round2(pensionBase * settings.pensionEmployeePct / 100)
    : 0
  if (pensionEmployee > 0) {
    lines.push({
      label: 'Pension (employee)',
      amount: pensionEmployee,
      type: 'pre_am',
      sankeyGroup: 'pension_employee',
      isCalculated: true,
    })
  }

  const atp = Math.floor(settings.atpAmount ?? DEFAULT_ATP)
  if (atp > 0) {
    lines.push({ label: 'ATP', amount: atp, type: 'pre_am', sankeyGroup: 'atp', isCalculated: true })
  }

  const preAmTotal = round2(bruttoTotal + pensionEmployee + atp)

  for (const item of benefitItems) {
    lines.push({
      label: item.label,
      amount: item.monthlyAmount,
      type: 'benefit_in_kind',
      sankeyGroup: 'brutto_benefits',
      isCalculated: true,
    })
  }

  // ── Step 2: AM-bidrag — 8% of AM-indkomst, truncated ──────────────────────
  const amBase = round2(gross - preAmTotal + benefitTotal)
  const amBidrag = Math.floor(amBase * AM_BIDRAG_RATE)
  lines.push({ label: 'AM-bidrag (8%)', amount: amBidrag, type: 'am_bidrag', sankeyGroup: 'am_bidrag', isCalculated: true })

  // ── Step 3: A-skat — truncated to whole DKK ───────────────────────────────
  const aIndkomst = amBase - amBidrag
  const taxableBase = Math.max(0, aIndkomst - settings.personfradragMonthly)
  const aSkat = Math.floor(taxableBase * settings.traekprocent / 100)
  lines.push({
    label: 'A-skat',
    amount: aSkat,
    type: 'a_skat',
    sankeyGroup: 'a_skat',
    isCalculated: true,
  })

  // ── Step 4: fixed deductions after tax ────────────────────────────────────
  const netItems = settings.netItems ?? []
  for (const item of netItems) {
    lines.push({
      label: item.label,
      amount: item.monthlyAmount,
      type: 'post_tax',
      sankeyGroup: 'other_deductions',
      isCalculated: true,
    })
  }
  const netTotal = round2(netItems.reduce((s, i) => s + i.monthlyAmount, 0))

  // ── Pension employer (employer cost only, not deducted from net) ───────────
  const pensionEmployer = settings.pensionEmployerPct
    ? round2(pensionBase * settings.pensionEmployerPct / 100)
    : 0

  const net = round2(gross - preAmTotal - amBidrag - aSkat - netTotal)

  return { lines, pensionEmployer, net, isApproximate: true }
}

/**
 * Net amount of a bonus paid on top of a month's salary.
 *
 * The salary already uses the month's personfradrag, ATP and brutto items, so
 * the whole bonus is taxed: AM-bidrag (8%), then the tax card's trækprocent.
 * Not every bonus is pensionable, so the employee pension percentage is taken
 * out first only when includePension is set.
 */
export function calcDanishBonusNet(
  gross: number,
  settings: Pick<TaxCardInput, 'traekprocent' | 'pensionEmployeePct'>,
  includePension: boolean,
): number {
  const pension = includePension && settings.pensionEmployeePct
    ? round2(gross * settings.pensionEmployeePct / 100)
    : 0
  const amBase = gross - pension
  const amBidrag = Math.floor(amBase * AM_BIDRAG_RATE)
  const aSkat = Math.floor((amBase - amBidrag) * settings.traekprocent / 100)
  return round2(amBase - amBidrag - aSkat)
}
