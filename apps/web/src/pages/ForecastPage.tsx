import { Fragment, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { api } from '../api/client'
import { qk } from '../api/queryKeys'
import { useBudgetYears } from '../api/queries'
import { useAuth } from '../contexts/AuthContext'
import { PageLoader } from '../components/LoadingSpinner'
import { PageHeader } from '../components/PageHeader'
import { Page } from '../components/Page'
import { useFmt } from '../hooks/useFmt'
import { axisAmount, chartChrome, legendInOrder, personColor } from '../lib/charts'
import { YEARS_AHEAD, yearLabel } from '../lib/budgetYear'
import { apiErrorCode } from '../lib/apiError'
import { changeLines, MONTH_NAMES } from './forecast/changes'
import { MonthDetail } from './forecast/MonthDetail'
import type { Forecast } from './forecast/types'

// ── Helpers ───────────────────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const selectClass =
  'bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-gray-300 focus:outline-none focus:ring-2 focus:ring-amber-400 max-w-full'
const sectionTitle = 'font-mono text-xs font-medium text-gray-400 uppercase tracking-widest mb-3'
const card = 'bg-gray-900 border border-gray-800 rounded-xl'

const surplusClass = (v: string) => (parseFloat(v) < 0 ? 'text-red-400' : 'text-green-400')

// ── Component ─────────────────────────────────────────────────────────────────

/**
 * The rest of this year or a later year month by month, with the income that applies in each month.
 * `?year=&month=` opens a month.
 */
export function ForecastPage() {
  const { id: householdId } = useParams<{ id: string }>()
  const { user: me } = useAuth()
  const fmt = useFmt()
  const today = new Date()
  const thisYear = today.getFullYear()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedYear = Number(searchParams.get('year'))
  // In December nothing is left of this year to look ahead at, so it starts with the next
  const defaultYear = today.getMonth() === 11 ? thisYear + 1 : thisYear
  const year = requestedYear >= thisYear && requestedYear <= thisYear + YEARS_AHEAD ? requestedYear : defaultYear
  const openMonth = Number(searchParams.get('month')) || null
  const show = (nextYear: number, month: number | null) =>
    setSearchParams({ year: String(nextYear), ...(month ? { month: String(month) } : {}) }, { replace: true })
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

  // A link to a month, such as the dashboard's, brings it into view
  const linkedMonth = useRef(openMonth)
  const linkedRow = useRef<HTMLTableRowElement>(null)
  const isLoaded = !!forecast
  useEffect(() => {
    if (isLoaded) linkedRow.current?.scrollIntoView({ block: 'center' })
  }, [isLoaded])

  const chartData = forecast?.months.map((m) => ({
    month: MONTHS[m.month - 1],
    ...Object.fromEntries(m.members.map((r) => [r.userId, parseFloat(r.sharedExpenses)])),
  }))
  // This year only has its remaining months
  const period = forecast && forecast.months.length < 12 ? `the rest of ${forecast.year}` : String(year)
  const equalSplitMonths = forecast?.months.filter((m) => m.equalSplit).map((m) => MONTHS[m.month - 1]) ?? []
  const changeMonths = [...new Set([...(forecast?.changes ?? []), ...(forecast?.expenseChanges ?? [])].map((c) => c.month))].sort((a, b) => a - b)
  const allocationsFromElsewhere = forecast?.allocationYear && forecast.allocationYear.id !== forecast.basis.id

  return (
    <Page template="analysis">
      <PageHeader
        title="Forecast"
        subtitle="The months ahead, with the salaries, payslips and prices you have planned. Open a month to see its details."
        action={
          <div className="flex flex-wrap gap-2">
            <select aria-label="Forecast year" value={year} onChange={(e) => show(Number(e.target.value), null)} className={selectClass}>
              {Array.from({ length: YEARS_AHEAD + 1 }, (_, i) => thisYear + i).map((y) => <option key={y} value={y}>{y}</option>)}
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
                No income is allocated in {equalSplitMonths.length === forecast.months.length ? `any month of ${period}` : equalSplitMonths.join(', ')}, so shared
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
                <p className="text-xs text-gray-500 tabular-nums mt-1">{fmt(totals.year)} in {period}</p>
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
              <h2 className={sectionTitle}>Planned changes</h2>
              <div className={`${card} p-5`}>
                {changeMonths.length === 0 ? (
                  <p className="text-sm text-gray-500">
                    No planned changes in {period}. Add a salary record or monthly override with a {forecast.year} date on the{' '}
                    <Link to="/income" className="text-amber-400 hover:text-amber-300">income page</Link>, or a new price on an expense.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {changeMonths.map((month) => (
                      <li key={month} className="flex gap-3 text-sm">
                        <span className="font-mono text-xs text-gray-400 w-8 shrink-0 pt-0.5">{MONTHS[month - 1]}</span>
                        <div className="min-w-0 space-y-2">
                          {changeLines(forecast, month, fmt).map((c, i) => (
                            <div key={i}>
                              <p className="text-gray-200">{c.title}</p>
                              <p className="text-xs text-gray-500 tabular-nums">{c.detail}</p>
                            </div>
                          ))}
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
            <div className={`${card} @container overflow-x-auto`}>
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
                  {forecast.months.map((row) => {
                    const isOpen = row.month === openMonth
                    const detailId = `forecast-month-${row.month}`
                    return (
                      <Fragment key={row.month}>
                        {/* The button in the first cell is what the keyboard uses; its clicks reach the row too */}
                        <tr
                          ref={row.month === linkedMonth.current ? linkedRow : undefined}
                          onClick={() => show(year, isOpen ? null : row.month)}
                          className={`border-b border-gray-800/50 cursor-pointer hover:bg-gray-800/40 ${isOpen ? 'bg-gray-800/40' : ''}`}
                        >
                          <td className="px-2 py-1">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-controls={isOpen ? detailId : undefined}
                              className="flex items-center gap-1.5 rounded px-1 py-1 text-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                            >
                              <ChevronRight size={14} aria-hidden="true" className={`shrink-0 text-gray-500 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                              <span aria-hidden="true">{MONTHS[row.month - 1]}</span>
                              <span className="sr-only">{MONTH_NAMES[row.month - 1]}{changeMonths.includes(row.month) && ', has changes'}</span>
                              {changeMonths.includes(row.month) && <span title="Something changes this month" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />}
                            </button>
                          </td>
                          {row.members.map((m) => [
                            <td key={`${m.userId}-share`} className="px-4 py-2 text-right text-gray-400 border-l border-gray-800">{m.sharePct}%</td>,
                            <td key={`${m.userId}-pays`} className="px-4 py-2 text-right text-gray-100 whitespace-nowrap">{fmt(m.totalOwed, '')}</td>,
                            <td key={`${m.userId}-left`} className={`px-4 py-2 text-right whitespace-nowrap ${parseFloat(m.left) < 0 ? 'text-red-400' : 'text-gray-400'}`}>{fmt(m.left, '')}</td>,
                          ])}
                          <td className={`px-4 py-2 text-right whitespace-nowrap border-l border-gray-800 ${surplusClass(row.surplus)}`}>{fmt(row.surplus, '')}</td>
                        </tr>
                        {isOpen && (
                          <tr id={detailId} className="border-b border-gray-800">
                            <td colSpan={2 + 3 * row.members.length} className="p-0">
                              {/* As wide as the card, so on a phone it stays in view while the table scrolls sideways */}
                              <div className="sticky left-0 w-[100cqw]"><MonthDetail forecast={forecast} month={row} meId={me?.id} /></div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-semibold text-gray-100">
                    <td className="px-4 py-3">{period}</td>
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
              Open a month to see its details. A dot marks the months in which something changes.{' '}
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
