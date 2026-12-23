import { useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { TriangleAlert } from 'lucide-react'
import { api } from '../api/client'
import { qk } from '../api/queryKeys'
import { useBudgetYears } from '../api/queries'
import { useAuth } from '../contexts/AuthContext'
import { PageLoader } from '../components/LoadingSpinner'
import { PageHeader } from '../components/PageHeader'
import { Page } from '../components/Page'
import { useFmt } from '../hooks/useFmt'
import { axisAmount, chartChrome, legendInOrder, personColor } from '../lib/charts'
import { yearLabel } from '../lib/budgetYear'
import { apiErrorCode } from '../lib/apiError'

// ── Types ─────────────────────────────────────────────────────────────────────

interface BasisYear { id: string; year: number; status: string; simulationName: string | null }
interface Totals { year: string; monthlyAverage: string }

interface MemberMonth {
  userId: string
  sharePct: string
  incomeNet: string
  sharedExpenses: string
  totalOwed: string
  left: string
}

interface ForecastMonth {
  month: number
  income: string
  expenses: string
  savings: string
  surplus: string
  equalSplit: boolean
  members: MemberMonth[]
}

type ChangeType = 'JOB_START' | 'JOB_END' | 'SALARY_CHANGE' | 'OVERRIDE' | 'OVERRIDE_END'

interface IncomeChange {
  month: number
  userId: string
  memberName: string
  jobName: string
  type: ChangeType
  grossBefore: string
  grossAfter: string
}

interface Forecast {
  year: number
  basis: BasisYear
  allocationYear: BasisYear | null
  unallocatedJobs: { id: string; name: string }[]
  summary: { income: Totals; expenses: Totals; savings: Totals; surplus: Totals }
  members: { userId: string; name: string; income: Totals; sharedExpenses: Totals; totalOwed: Totals; left: Totals }[]
  months: ForecastMonth[]
  changes: IncomeChange[]
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const YEARS_AHEAD = 5

const CHANGE_LABEL: Record<ChangeType, string> = {
  JOB_START: 'starts',
  JOB_END: 'has ended',
  SALARY_CHANGE: 'salary changes',
  OVERRIDE: 'one-month pay',
  OVERRIDE_END: 'back to regular salary',
}

const selectClass =
  'bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-amber-400 max-w-full'
const sectionTitle = 'font-mono text-xs font-medium text-gray-400 uppercase tracking-widest mb-3'
const card = 'bg-gray-900 border border-gray-800 rounded-xl'

const surplusClass = (v: string) => (parseFloat(v) < 0 ? 'text-red-400' : 'text-green-400')

// ── Component ─────────────────────────────────────────────────────────────────

/** A future year month by month, with the income that applies in each month. */
export function ForecastPage() {
  const { id: householdId } = useParams<{ id: string }>()
  const { user: me } = useAuth()
  const fmt = useFmt()
  const thisYear = new Date().getFullYear()
  const [searchParams] = useSearchParams()
  const [year, setYear] = useState(() => {
    const requested = Number(searchParams.get('year'))
    return requested > thisYear && requested <= thisYear + YEARS_AHEAD ? requested : thisYear + 1
  })
  const [basisId, setBasisId] = useState('')

  const { data: budgetYears = [] } = useBudgetYears(householdId)
  const { data: forecast, isLoading, error } = useQuery<Forecast>({
    queryKey: qk.forecast(householdId, year, basisId),
    queryFn: async () =>
      (await api.get<Forecast>(`/households/${householdId}/forecast`, { params: { year, ...(basisId ? { basisId } : {}) } })).data,
    enabled: !!householdId,
    retry: false,
    meta: { optional: true }, // the page shows its own message
  })

  const chartData = forecast?.months.map((m) => ({
    month: MONTHS[m.month - 1],
    ...Object.fromEntries(m.members.map((r) => [r.userId, parseFloat(r.sharedExpenses)])),
  }))
  const equalSplitMonths = forecast?.months.filter((m) => m.equalSplit).map((m) => MONTHS[m.month - 1]) ?? []
  const allocationsFromElsewhere = forecast?.allocationYear && forecast.allocationYear.id !== forecast.basis.id

  return (
    <Page template="analysis">
      <PageHeader
        title="Forecast"
        subtitle="A future year, month by month, with the salaries and one-off payslips you have planned."
        action={
          <div className="flex flex-wrap gap-2">
            <select aria-label="Forecast year" value={year} onChange={(e) => setYear(Number(e.target.value))} className={selectClass}>
              {Array.from({ length: YEARS_AHEAD }, (_, i) => thisYear + 1 + i).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <select aria-label="Budget to use" value={basisId} onChange={(e) => setBasisId(e.target.value)} className={selectClass}>
              <option value="">Best matching budget</option>
              {budgetYears.filter((y) => y.status !== 'RETIRED').map((y) => <option key={y.id} value={y.id}>{yearLabel(y)}</option>)}
            </select>
          </div>
        }
      />

      {isLoading ? (
        <PageLoader />
      ) : !forecast ? (
        <div className="text-center py-20 text-gray-500">
          {apiErrorCode(error) === 'NO_BUDGET_YEAR' ? (
            <>
              <p className="mb-2">A forecast needs a budget to start from, and this household has none.</p>
              <Link to={`/households/${householdId}/budget-years`} className="text-sm text-amber-400 hover:text-amber-300">Go to Budget years →</Link>
            </>
          ) : (
            <p>The forecast could not be loaded. Try again.</p>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          <div className="space-y-3">
            <p className="text-sm text-gray-400">
              Expenses and savings come from {yearLabel(forecast.basis)}.
              {allocationsFromElsewhere && ` Income allocations come from ${yearLabel(forecast.allocationYear!)}.`}
              {' '}Bonuses dated in {forecast.year} are spread over its twelve months.{' '}
              <Link to="/income" className="text-amber-400 hover:text-amber-300">Plan income →</Link>
            </p>
            {forecast.unallocatedJobs.length > 0 && (
              <Warning>
                Not included: {forecast.unallocatedJobs.map((j) => j.name).join(', ')}. Allocate {forecast.unallocatedJobs.length === 1 ? 'it' : 'them'} to
                this household on the <Link to="/income" className="underline">income page</Link> to count {forecast.unallocatedJobs.length === 1 ? 'it' : 'them'}.
              </Warning>
            )}
            {equalSplitMonths.length > 0 && (
              <Warning>
                No income is allocated in {equalSplitMonths.length === 12 ? `any month of ${forecast.year}` : equalSplitMonths.join(', ')}, so shared
                expenses are split equally there.
              </Warning>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {([
              ['Net income', forecast.summary.income, 'text-white'],
              ['Expenses', forecast.summary.expenses, 'text-white'],
              ['Savings', forecast.summary.savings, 'text-white'],
              ['Surplus', forecast.summary.surplus, surplusClass(forecast.summary.surplus.year)],
            ] as const).map(([label, totals, colour]) => (
              <div key={label} className={`${card} p-4`}>
                <p className="font-mono text-[11px] text-gray-400 uppercase tracking-widest mb-1">{label} / month</p>
                <p className={`text-xl sm:text-2xl font-bold tabular-nums ${colour}`}>{fmt(totals.monthlyAverage)}</p>
                <p className="text-xs text-gray-500 tabular-nums mt-1">{fmt(totals.year)} in {forecast.year}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-8 xl:grid-cols-[2fr_1fr]">
            <section className="min-w-0">
              <h2 className={sectionTitle}>Shared expenses per member</h2>
              <div className={`${card} p-4 sm:p-6`}>
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid {...chartChrome.grid} vertical={false} />
                    <XAxis dataKey="month" tick={chartChrome.tick} axisLine={false} tickLine={false} />
                    <YAxis tick={chartChrome.tick} axisLine={false} tickLine={false} tickFormatter={axisAmount} />
                    <Tooltip {...chartChrome.tooltip} cursor={{ fillOpacity: 0.08 }} formatter={(value) => fmt(Number(value))} />
                    <Legend wrapperStyle={{ ...chartChrome.legend, paddingTop: 12 }} itemSorter={legendInOrder(forecast.members.map((m) => m.userId))} />
                    {forecast.members.map((m, i) => (
                      <Bar key={m.userId} dataKey={m.userId} name={m.name} stackId="shared" fill={personColor(i)} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section>
              <h2 className={sectionTitle}>Income changes</h2>
              <div className={`${card} p-5`}>
                {forecast.changes.length === 0 ? (
                  <p className="text-sm text-gray-500">
                    No planned changes in {forecast.year}. Add a salary record or monthly override with a {forecast.year} date on the{' '}
                    <Link to="/income" className="text-amber-400 hover:text-amber-300">income page</Link>.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {forecast.changes.map((c, i) => (
                      <li key={i} className="flex gap-3 text-sm">
                        <span className="font-mono text-xs text-gray-400 w-8 shrink-0 pt-0.5">{MONTHS[c.month - 1]}</span>
                        <div className="min-w-0">
                          <p className="text-gray-200">{c.memberName}: {c.jobName} {CHANGE_LABEL[c.type]}</p>
                          <p className="text-xs text-gray-500 tabular-nums">{fmt(c.grossBefore)} → {fmt(c.grossAfter)} gross</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          <section>
            <h2 className={sectionTitle}>What each member pays</h2>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-xs text-gray-500 border-b border-gray-800">
                    <th rowSpan={2} className="px-4 py-2 text-left font-medium align-bottom">Month</th>
                    {forecast.members.map((m) => (
                      <th key={m.userId} colSpan={3} className="px-4 pt-3 pb-1 text-left font-semibold text-gray-300 border-l border-gray-800">
                        {m.name}{m.userId === me?.id && <span className="text-gray-500 font-normal"> (you)</span>}
                      </th>
                    ))}
                    <th rowSpan={2} className="px-4 py-2 text-right font-medium align-bottom border-l border-gray-800">Household surplus</th>
                  </tr>
                  <tr className="text-xs text-gray-500 border-b border-gray-800">
                    {forecast.members.map((m) => [
                      <th key={`${m.userId}-share`} className="px-4 pb-2 text-right font-medium border-l border-gray-800">Share</th>,
                      <th key={`${m.userId}-pays`} className="px-4 pb-2 text-right font-medium">Pays</th>,
                      <th key={`${m.userId}-left`} className="px-4 pb-2 text-right font-medium">Left</th>,
                    ])}
                  </tr>
                </thead>
                <tbody>
                  {forecast.months.map((row) => (
                    <tr key={row.month} className="border-b border-gray-800/50">
                      <td className="px-4 py-2 text-gray-300">{MONTHS[row.month - 1]}</td>
                      {row.members.map((m) => [
                        <td key={`${m.userId}-share`} className="px-4 py-2 text-right text-gray-400 border-l border-gray-800">{m.sharePct}%</td>,
                        <td key={`${m.userId}-pays`} className="px-4 py-2 text-right text-gray-100 whitespace-nowrap">{fmt(m.totalOwed, '')}</td>,
                        <td key={`${m.userId}-left`} className={`px-4 py-2 text-right whitespace-nowrap ${parseFloat(m.left) < 0 ? 'text-red-400' : 'text-gray-400'}`}>{fmt(m.left, '')}</td>,
                      ])}
                      <td className={`px-4 py-2 text-right whitespace-nowrap border-l border-gray-800 ${surplusClass(row.surplus)}`}>{fmt(row.surplus, '')}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold text-gray-100">
                    <td className="px-4 py-3">{forecast.year}</td>
                    {forecast.members.map((m) => [
                      <td key={`${m.userId}-share`} className="border-l border-gray-800" />,
                      <td key={`${m.userId}-pays`} className="px-4 py-3 text-right whitespace-nowrap">{fmt(m.totalOwed.year, '')}</td>,
                      <td key={`${m.userId}-left`} className="px-4 py-3 text-right whitespace-nowrap">{fmt(m.left.year, '')}</td>,
                    ])}
                    <td className="px-4 py-3 text-right whitespace-nowrap border-l border-gray-800">{fmt(forecast.summary.surplus.year, '')}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="text-xs text-gray-500 mt-2">
              Share is the member's part of the household's gross income that month. Pays covers their part of shared expenses and savings plus their own
              items. Left is their net income after that.
            </p>
          </section>
        </div>
      )}
    </Page>
  )
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-orange-950 border border-orange-700 text-orange-300 px-4 py-3 rounded-lg text-sm flex items-start gap-2">
      <TriangleAlert size={16} className="shrink-0 text-orange-400 mt-0.5" aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}
