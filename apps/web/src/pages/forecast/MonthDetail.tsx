import type { ReactNode } from 'react'
import { CategoryIcon } from '../../components/CategoryIcon'
import { useFmt } from '../../hooks/useFmt'
import { changeLines, MONTH_NAMES } from './changes'
import type { Forecast, ForecastMonth } from './types'

const MODEL_NOTE: Record<Forecast['budgetModel'], string | null> = {
  AVERAGE: 'This household sets aside the same yearly average every month, so a changed expense does not move the transfers from one month to the next.',
  FORWARD_LOOKING: "This household spreads the year's costs evenly over the months left, so a change you have planned is already part of every month's transfer.",
  PAY_NO_PAY: null,
}

/** One month of the forecast opened: what changed, where to transfer money, and income and expenses. View only. */
export function MonthDetail({ forecast, month, meId }: { forecast: Forecast; month: ForecastMonth; meId: string | undefined }) {
  const fmt = useFmt()
  const changes = changeLines(forecast, month.month, fmt)
  const nameOf = (userId: string) => forecast.members.find((m) => m.userId === userId)?.name ?? ''
  const isCompared = month.members.some((m) => m.payChange !== null)
  const moved = month.members.filter((m) => m.payChange !== null && parseFloat(m.payChange) !== 0)
  const hasExpenseChange = forecast.expenseChanges.some((c) => c.month === month.month)

  return (
    <div className="grid gap-x-8 gap-y-6 bg-gray-950/40 p-4 text-sm normal-nums @2xl:grid-cols-2 @5xl:grid-cols-3">
      <Section title="What changes">
        {changes.length === 0 ? (
          <p className="text-gray-400">No planned changes in {MONTH_NAMES[month.month - 1]}.</p>
        ) : (
          <ul className="space-y-2">
            {changes.map((c, i) => (
              <li key={i}>
                <p className="text-gray-200">{c.title}</p>
                <p className="text-xs text-gray-500">{c.detail}</p>
              </li>
            ))}
          </ul>
        )}
        {isCompared && (moved.length === 0 ? (
          <p className="mt-3 text-gray-400">Everyone pays the same as the month before.</p>
        ) : (
          <ul className="mt-3 space-y-1 text-gray-300">
            {moved.map((m) => {
              const isLess = m.payChange!.startsWith('-')
              return (
                <li key={m.userId}>
                  {nameOf(m.userId)} pays <b className="font-semibold text-gray-100">{fmt(m.payChange!.replace('-', ''))}</b> {isLess ? 'less' : 'more'} than the month before.
                </li>
              )
            })}
          </ul>
        ))}
        {hasExpenseChange && MODEL_NOTE[forecast.budgetModel] && <p className="mt-3 text-xs text-gray-500">{MODEL_NOTE[forecast.budgetModel]}</p>}
      </Section>

      <Section title="Where to transfer">
        <div className="space-y-4">
          {month.members.map((m) => (
            <div key={m.userId}>
              <p className="mb-1 flex justify-between gap-3 font-semibold text-gray-100">
                <span>{nameOf(m.userId)}{m.userId === meId && <span className="font-normal text-gray-500"> (you)</span>}</span>
                <span className="whitespace-nowrap tabular-nums">{fmt(m.totalOwed)}</span>
              </p>
              {m.transfers.length === 0
                ? <p className="text-gray-500">Nothing to transfer.</p>
                : m.transfers.map((t) => <Line key={t.accountId ?? 'untagged'} label={t.accountName} amount={fmt(t.monthlyAmount, '')} />)}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Income and expenses">
        {month.members.map((m) => <Line key={m.userId} label={`${nameOf(m.userId)}, net income`} amount={fmt(m.incomeNet, '')} />)}
        <Line label="Income" amount={fmt(month.income, '')} isTotal />
        <div className="mt-3">
          {month.byCategory.map((c) => (
            <Line
              key={c.categoryId}
              label={<span className="inline-flex items-center gap-2"><CategoryIcon name={c.categoryIcon} size={14} className="shrink-0 text-gray-500" />{c.categoryName}</span>}
              amount={fmt(c.amount, '')}
            />
          ))}
          <Line label="Expenses" amount={fmt(month.expenses, '')} isTotal />
        </div>
        <div className="mt-3">
          <Line label="Savings" amount={fmt(month.savings, '')} />
          <Line label="Household surplus" amount={fmt(month.surplus, '')} isTotal />
        </div>
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-2 font-mono text-xs font-medium uppercase tracking-widest text-gray-400">{title}</h3>
      {children}
    </section>
  )
}

function Line({ label, amount, isTotal = false }: { label: ReactNode; amount: string; isTotal?: boolean }) {
  return (
    <p className={`flex justify-between gap-3 py-0.5 ${isTotal ? 'mt-1 border-t border-gray-800 pt-1.5 font-semibold text-gray-100' : 'text-gray-400'}`}>
      <span className="min-w-0">{label}</span>
      <span className={`whitespace-nowrap tabular-nums ${isTotal ? '' : 'text-gray-300'}`}>{amount}</span>
    </p>
  )
}
