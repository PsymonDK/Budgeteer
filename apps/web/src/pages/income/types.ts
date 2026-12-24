import type { PayslipLine } from '../../lib/parsePayslipCsv'
import type { BenefitItem, MonthlyItem, PayPart } from '../../lib/danishTaxPreview'

// Types for the personal income screen (jobs, salary history, overrides, bonuses, tax cards).

export type BudgetMode = 'ONE_OFF' | 'SPREAD_ANNUALLY'

export interface SalaryRecord {
  id: string
  jobId: string
  grossAmount: string
  netAmount: string
  effectiveFrom: string
  currencyCode: string | null
  rateUsed: string | null
  amBidragAmount: string | null
  aSkattAmount: string | null
  pensionEmployeeAmount: string | null
  pensionEmployerAmount: string | null
  atpAmount: string | null
  bruttoDeductionAmount: string | null
  payParts: PayPart[] | null
  deductionsSource: string | null
  createdAt: string
}

export interface MonthlyOverride {
  id: string
  jobId: string
  year: number
  month: number
  grossAmount: string
  netAmount: string
  note: string | null
  amBidragAmount: string | null
  aSkattAmount: string | null
  pensionEmployeeAmount: string | null
  pensionEmployerAmount: string | null
  atpAmount: string | null
  bruttoDeductionAmount: string | null
  payslipLines: { label: string; amount: number; isCalculated: boolean }[] | null
  payParts: PayPart[] | null
  deductionsSource: string | null
  createdAt: string
}

export interface TaxCardSettings {
  id: string
  jobId: string
  effectiveFrom: string
  traekprocent: string
  personfradragMonthly: string
  municipality: string | null
  pensionEmployeePct: string | null
  pensionEmployerPct: string | null
  atpAmount: string | null
  bruttoItems: MonthlyItem[] | null
  benefitItems: BenefitItem[] | null
  netItems: MonthlyItem[] | null
  createdAt: string
}

export interface Bonus {
  id: string
  jobId: string
  label: string
  grossAmount: string
  netAmount: string
  paymentDate: string
  includeInBudget: boolean
  budgetMode: BudgetMode | null
  currencyCode: string | null
  rateUsed: string | null
  /** CALCULATED from the tax card, otherwise typed */
  deductionsSource: string | null
  includePension: boolean
  createdAt: string
}

export interface JobAllocation {
  budgetYearId: string
  allocationPct: string
  /** The household's default (active, else earliest future) year — the one allocation edits target */
  isDefaultYear: boolean
  budgetYear: {
    id: string
    year: number
    status: string
    household: { id: string; name: string }
  }
}

export interface Job {
  id: string
  name: string
  employer: string | null
  country: string
  startDate: string
  endDate: string | null
  isActive: boolean
  /** The salary that applies this month */
  latestSalary: SalaryRecord | null
  /** The next planned salary, effective after this month */
  upcomingSalary: SalaryRecord | null
  upcomingBonusCount: number
  allocations: JobAllocation[]
}

export interface HistoryBucket {
  period: string
  gross: number
  net: number
  total: number
  perJob: { jobId: string; jobName: string; gross: number; net: number }[]
  bonuses: { jobId: string; label: string; gross: number; net: number }[]
}

export type Tab = 'jobs' | 'overrides' | 'bonuses' | 'trash'
export type Granularity = 'monthly' | 'quarterly' | 'yearly'

// ── Forms ─────────────────────────────────────────────────────────────────────

export interface JobForm { name: string; employer: string; country: string; startDate: string; endDate: string }
export interface SalaryForm { grossAmount: string; netAmount: string; effectiveFrom: string; currencyCode: string; payParts: PayPartForm[] }
export interface OverrideForm { year: string; month: string; grossAmount: string; netAmount: string; note: string; payParts: PayPartForm[] }
export interface BonusForm { label: string; grossAmount: string; netAmount: string; paymentDate: string; includeInBudget: boolean; budgetMode: BudgetMode | ''; currencyCode: string; typeNet: boolean; includePension: boolean }

/** The parts of a gross amount; without any, the gross is typed */
export interface PayPartForm { label: string; amount: string; pensionable: boolean }
export interface ItemForm { label: string; monthlyAmount: string; pensionable?: boolean }

export interface TaxCardForm {
  effectiveFrom: string
  traekprocent: string
  personfradragMonthly: string
  municipality: string
  pensionEmployeePct: string
  pensionEmployerPct: string
  atpAmount: string
  bruttoItems: ItemForm[]
  benefitItems: ItemForm[]
  netItems: ItemForm[]
}

/** A payslip as checked in the review dialog. The net leaves out reimbursements. */
export interface ReviewedPayslipDraft {
  year: number
  month: number
  employerName: string
  grossAmount: number
  netAmount: number
  payParts: PayPart[]
  lines: PayslipLine[]
  pensionEmployer: number
  taxCard: TaxCardForm | null
  useAsSalary: boolean
}

export interface DeductionOverrides {
  amBidragAmount: string
  aSkattAmount: string
  pensionEmployeeAmount: string
  atpAmount: string
}
