// Response shapes of GET /households/:id/forecast and /next-change.

export interface BasisYear { id: string; year: number; status: string; simulationName: string | null }
export interface Totals { year: string; monthlyAverage: string }

export interface MemberMonth {
  userId: string
  sharePct: string
  incomeNet: string
  sharedExpenses: string
  totalOwed: string
  /** What they pay compared with the month before; null in the first month shown */
  payChange: string | null
  left: string
  transfers: { accountId: string | null; accountName: string; monthlyAmount: string }[]
}

export interface ForecastMonth {
  month: number
  income: string
  expenses: string
  savings: string
  surplus: string
  equalSplit: boolean
  byCategory: { categoryId: string; categoryName: string; categoryIcon: string | null; amount: string }[]
  members: MemberMonth[]
}

export interface IncomeChange {
  month: number
  userId: string
  memberName: string
  jobName: string
  type: 'JOB_START' | 'JOB_END' | 'SALARY_CHANGE' | 'OVERRIDE' | 'OVERRIDE_END'
  grossBefore: string
  grossAfter: string
}

interface Price { amount: string; frequency: string }

export interface ExpenseChange {
  month: number
  label: string
  type: 'START' | 'END' | 'PRICE' | 'ONE_MONTH_PRICE' | 'ONE_MONTH_PRICE_END' | 'DETAILS'
  before: Price | null
  after: Price | null
}

export interface Forecast {
  year: number
  budgetModel: 'AVERAGE' | 'FORWARD_LOOKING' | 'PAY_NO_PAY'
  basis: BasisYear
  allocationYear: BasisYear | null
  unallocatedJobs: { id: string; name: string }[]
  summary: { income: Totals; expenses: Totals; savings: Totals; surplus: Totals }
  members: { userId: string; name: string; income: Totals; sharedExpenses: Totals; totalOwed: Totals; left: Totals }[]
  months: ForecastMonth[]
  changes: IncomeChange[]
  expenseChanges: ExpenseChange[]
}

export interface NextChange {
  year: number
  month: number
  changes: IncomeChange[]
  expenseChanges: ExpenseChange[]
}
