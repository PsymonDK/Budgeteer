// Live preview of Danish payroll deductions for the salary / override / bonus forms.
// Frontend preview ONLY — the API recalculates and stores the real values
// (apps/api/src/lib/taxCalcDK.ts).

// ── Inline DK tax calculation (mirrors apps/api/src/lib/taxCalcDK.ts) ──────────

const AM_BIDRAG_RATE = 0.08
const DEFAULT_ATP = 99

export function r2(n: number) { return Math.round(n * 100) / 100 }

export interface LiveDeductions {
  amBidrag: number; aSkat: number; atp: number
  pensionEmployee: number; pensionEmployer: number; bruttoTotal: number; bruttoItems: MonthlyItem[]
  benefitItems: BenefitItem[]; netItems: MonthlyItem[]; netTotal: number; net: number
}

export interface MonthlyItem { label: string; monthlyAmount: number }
/** Taxed but not paid out; `pensionable`: pension is calculated from it too */
export interface BenefitItem extends MonthlyItem { pensionable: boolean }
/** One part of the gross pay */
export interface PayPart { label: string; amount: number; pensionable: boolean }

export interface TaxCardPreview {
  traekprocent: number; personfradragMonthly: number; pensionEmployeePct?: number | null; pensionEmployerPct?: number | null; atpAmount?: number | null
  bruttoItems?: MonthlyItem[] | null; benefitItems?: BenefitItem[] | null; netItems?: MonthlyItem[] | null
}

const total = (items: MonthlyItem[]) => r2(items.reduce((s, i) => s + i.monthlyAmount, 0))

/** What pension is calculated from: the whole gross, unless parts of the pay or benefits say otherwise. */
export function pensionBasis(gross: number, payParts?: PayPart[] | null, benefitItems?: BenefitItem[] | null): number {
  const withoutPension = (payParts ?? []).filter((p) => !p.pensionable).reduce((s, p) => s + p.amount, 0)
  return r2(gross - withoutPension + total((benefitItems ?? []).filter((b) => b.pensionable)))
}

/**
 * Correct Danish payroll calculation order:
 *   1. Pre-AM: brutto items + pension employee + ATP → all reduce AM base; taxed benefits add to it
 *   2. AM-bidrag = 8% of AM-indkomst (truncated to whole DKK)
 *   3. A-skat = trækprocent of what's left after personfradrag (truncated to whole DKK);
 *      the tax card's percentage already includes top tax
 *   4. Net = gross − preAmTotal − amBidrag − aSkat − deductions after tax
 */
export function calcDanishDeductions(
  gross: number,
  settings: TaxCardPreview,
  payParts?: PayPart[] | null,
): LiveDeductions {
  const bruttoItems = settings.bruttoItems ?? []
  const bruttoTotal = total(bruttoItems)
  const benefitItems = settings.benefitItems ?? []
  const netItems = settings.netItems ?? []
  const netTotal = total(netItems)
  const pensionBase = pensionBasis(gross, payParts, benefitItems)
  const pensionEmployee = settings.pensionEmployeePct ? r2(pensionBase * settings.pensionEmployeePct / 100) : 0
  const atp = Math.floor(settings.atpAmount ?? DEFAULT_ATP)
  const preAmTotal = r2(bruttoTotal + pensionEmployee + atp)
  const amBase = r2(gross - preAmTotal + total(benefitItems))
  const amBidrag = Math.floor(amBase * AM_BIDRAG_RATE)
  const aIndkomst = amBase - amBidrag
  const taxableBase = Math.max(0, aIndkomst - settings.personfradragMonthly)
  const aSkat = Math.floor(taxableBase * settings.traekprocent / 100)
  const pensionEmployer = settings.pensionEmployerPct ? r2(pensionBase * settings.pensionEmployerPct / 100) : 0
  const net = r2(gross - preAmTotal - amBidrag - aSkat - netTotal)
  return { amBidrag, aSkat, atp, pensionEmployee, pensionEmployer, bruttoTotal, bruttoItems, benefitItems, netItems, netTotal, net }
}

export interface LiveBonusDeductions { pension: number; amBidrag: number; aSkat: number; net: number }

/** Bonus on top of a salary: no personfradrag or ATP (the salary uses them), pension only when chosen. */
export function calcDanishBonus(
  gross: number,
  settings: { traekprocent: number; pensionEmployeePct?: number | null },
  includePension: boolean,
): LiveBonusDeductions {
  const pension = includePension && settings.pensionEmployeePct ? r2(gross * settings.pensionEmployeePct / 100) : 0
  const amBase = gross - pension
  const amBidrag = Math.floor(amBase * AM_BIDRAG_RATE)
  const aSkat = Math.floor((amBase - amBidrag) * settings.traekprocent / 100)
  return { pension, amBidrag, aSkat, net: r2(amBase - amBidrag - aSkat) }
}
