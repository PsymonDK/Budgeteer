import { ChevronDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { BudgetYear } from '../../api/types'
import { budgetYearStatusClass, budgetYearStatusMarker, statusLabel, YEARS_AHEAD, yearLabel } from '../../lib/budgetYear'
import type { DashboardSummary } from './types'

/** Marks the option values that are a year without a budget rather than a budget year's id */
const NO_BUDGET = 'year:'
const optionClass = 'bg-gray-900 text-gray-200'

/** "2026 · Active", or "2026 · No car" for a simulation. */
const optionLabel = (y: BudgetYear) => `${y.year} · ${y.status === 'SIMULATION' ? y.simulationName ?? 'Simulation' : statusLabel(y.status)}`

const noBudgetLabel = (year: number) => `${year} · No budget yet`

/** A budget year, a future year that has no budget yet, or null for the active year */
export type YearPick = { budgetYearId: string } | { year: number } | null

/** The household's running budget year, which the dashboard opens on. */
const findActive = (years: BudgetYear[]) => years.filter((y) => y.status === 'ACTIVE').sort((a, b) => a.year - b.year)[0]

interface YearPickerProps {
  years: BudgetYear[]
  shown: BudgetYear | undefined
  /** The shown year when it has no budget */
  projectedYear: number | null
  onPick: (pick: YearPick) => void
}

/**
 * The budget year badge above the household's name, as a picker. It also offers the coming years
 * without a budget, which the server projects from the current one.
 */
export function YearPicker({ years, shown, projectedYear, onPick }: YearPickerProps) {
  if (years.length === 0) return null

  const active = findActive(years)
  const regular = years.filter((y) => y.status !== 'SIMULATION')
  const simulations = years.filter((y) => y.status === 'SIMULATION')
  const thisYear = new Date().getFullYear()
  const withoutBudget = Array.from({ length: YEARS_AHEAD }, (_, i) => thisYear + 1 + i)
    .filter((year) => !regular.some((y) => y.year === year && y.status !== 'RETIRED'))
  const options = [
    ...regular.map((y) => ({ value: y.id, year: y.year, label: optionLabel(y) })),
    ...withoutBudget.map((year) => ({ value: `${NO_BUDGET}${year}`, year, label: noBudgetLabel(year) })),
  ].sort((a, b) => b.year - a.year)
  const status = shown?.status ?? (projectedYear ? 'FUTURE' : 'RETIRED')
  const label = shown ? optionLabel(shown) : projectedYear ? noBudgetLabel(projectedYear) : null

  function handleChange(value: string) {
    if (value.startsWith(NO_BUDGET)) onPick({ year: Number(value.slice(NO_BUDGET.length)) })
    else onPick(value === active?.id ? null : { budgetYearId: value })
  }

  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
      {/* The select lies invisibly over the badge, so the badge is as wide as the shown year, not the longest option */}
      <span className={`relative inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider focus-within:ring-2 focus-within:ring-amber-400 ${budgetYearStatusClass(status)}`}>
        <span aria-hidden="true" className={`block w-1.5 h-1.5 shrink-0 ${budgetYearStatusMarker(status)}`} />
        <span aria-hidden="true" className="truncate">{label ?? 'Choose a year'}</span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0" />
        <select
          aria-label="Budget year"
          value={shown?.id ?? (projectedYear ? `${NO_BUDGET}${projectedYear}` : '')}
          onChange={(e) => handleChange(e.target.value)}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        >
          {!label && <option value="" disabled className={optionClass}>Choose a year</option>}
          {options.map((o) => <option key={o.value} value={o.value} className={optionClass}>{o.label}</option>)}
          {simulations.length > 0 && (
            <optgroup label="Simulations" className={optionClass}>
              {simulations.map((y) => <option key={y.id} value={y.id} className={optionClass}>{optionLabel(y)}</option>)}
            </optgroup>
          )}
        </select>
      </span>
      {active && label && shown?.id !== active.id && (
        <button type="button" onClick={() => onPick(null)} className="text-sm text-amber-400 hover:text-amber-300">
          Back to {active.year}
        </button>
      )}
    </div>
  )
}

/** One line on how to read a year that isn't the running one. Renders nothing for the active year. */
export function YearNote({ householdId, year, basedOn, allocationsFrom }: {
  householdId: string | undefined
  year: NonNullable<DashboardSummary['budgetYear']>
  basedOn: DashboardSummary['basedOn']
  allocationsFrom: DashboardSummary['allocationsFrom']
}) {
  if (year.status === 'ACTIVE') return null
  const borrowed = allocationsFrom && (basedOn
    ? ` Income allocations come from ${allocationsFrom.year}.`
    : ` It has no income allocations of its own, so it uses those from ${allocationsFrom.year}.`)
  return (
    <p className="-mt-3 mb-6 max-w-3xl text-sm text-gray-400">
      {year.status === 'FUTURE' ? (
        <>
          {basedOn && `There is no budget for ${year.year} yet, so expenses and savings come from ${yearLabel(basedOn)}. `}
          Income is the average of the twelve months of {year.year}, with the changes you have planned.{borrowed}{' '}
          <Link to={`/households/${householdId}/forecast?year=${year.year}`} className="text-amber-400 hover:text-amber-300">
            See it month by month →
          </Link>
        </>
      ) : year.status === 'SIMULATION' ? (
        <>A simulation of {year.year}, not your running budget.{borrowed}</>
      ) : (
        <>A closed budget year. Income is the average of the twelve months of {year.year}.</>
      )}
    </p>
  )
}
