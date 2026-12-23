import { ChevronDown } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import type { BudgetYear } from '../../api/types'
import { budgetYearStatusClass, budgetYearStatusMarker, statusLabel } from '../../lib/budgetYear'

const FORECAST = 'forecast'
const optionClass = 'bg-gray-900 text-gray-200'

/** "2026 · Active", or "2026 · No car" for a simulation. */
const optionLabel = (y: BudgetYear) => `${y.year} · ${y.status === 'SIMULATION' ? y.simulationName ?? 'Simulation' : statusLabel(y.status)}`

/** The household's running budget year, which the dashboard opens on. */
const findActive = (years: BudgetYear[]) => years.filter((y) => y.status === 'ACTIVE').sort((a, b) => a.year - b.year)[0]

interface YearPickerProps {
  householdId: string | undefined
  years: BudgetYear[]
  shown: BudgetYear | undefined
  /** null goes back to the active year */
  onPick: (budgetYearId: string | null) => void
}

/**
 * The budget year badge above the household's name, as a picker. While next year has no budget
 * it offers next year's forecast instead, which opens the Forecast page.
 */
export function YearPicker({ householdId, years, shown, onPick }: YearPickerProps) {
  const navigate = useNavigate()
  if (years.length === 0) return null

  const active = findActive(years)
  const regular = years.filter((y) => y.status !== 'SIMULATION')
  const simulations = years.filter((y) => y.status === 'SIMULATION')
  const nextYear = new Date().getFullYear() + 1
  const offerForecast = !regular.some((y) => y.year === nextYear && y.status !== 'RETIRED')
  const status = shown?.status ?? 'RETIRED'

  function handleChange(value: string) {
    if (value === FORECAST) navigate(`/households/${householdId}/forecast?year=${nextYear}`)
    else onPick(value === active?.id ? null : value)
  }

  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
      {/* The select lies invisibly over the badge, so the badge is as wide as the shown year, not the longest option */}
      <span className={`relative inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider focus-within:ring-2 focus-within:ring-amber-400 ${budgetYearStatusClass(status)}`}>
        <span aria-hidden="true" className={`block w-1.5 h-1.5 shrink-0 ${budgetYearStatusMarker(status)}`} />
        <span aria-hidden="true" className="truncate">{shown ? optionLabel(shown) : 'Choose a year'}</span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0" />
        <select
          aria-label="Budget year"
          value={shown?.id ?? ''}
          onChange={(e) => handleChange(e.target.value)}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        >
          {!shown && <option value="" disabled className={optionClass}>Choose a year</option>}
          {offerForecast && <option value={FORECAST} className={optionClass}>{nextYear} · Forecast</option>}
          {regular.map((y) => <option key={y.id} value={y.id} className={optionClass}>{optionLabel(y)}</option>)}
          {simulations.length > 0 && (
            <optgroup label="Simulations" className={optionClass}>
              {simulations.map((y) => <option key={y.id} value={y.id} className={optionClass}>{optionLabel(y)}</option>)}
            </optgroup>
          )}
        </select>
      </span>
      {active && shown && shown.id !== active.id && (
        <button type="button" onClick={() => onPick(null)} className="text-sm text-amber-400 hover:text-amber-300">
          Back to {active.year}
        </button>
      )}
    </div>
  )
}

/** One line on how to read a year that isn't the running one. Renders nothing for the active year. */
export function YearNote({ householdId, year, allocationsFrom }: {
  householdId: string | undefined
  year: BudgetYear
  allocationsFrom: { year: number } | null
}) {
  if (year.status === 'ACTIVE') return null
  const borrowed = allocationsFrom && ` It has no income allocations of its own, so it uses those from ${allocationsFrom.year}.`
  return (
    <p className="-mt-3 mb-6 max-w-3xl text-sm text-gray-400">
      {year.status === 'FUTURE' ? (
        <>
          Income is what applies on 1 January {year.year}.{borrowed}{' '}
          <Link to={`/households/${householdId}/forecast?year=${year.year}`} className="text-amber-400 hover:text-amber-300">
            See it month by month →
          </Link>
        </>
      ) : year.status === 'SIMULATION' ? (
        <>A simulation of {year.year}, not your running budget.{borrowed}</>
      ) : (
        <>A closed budget year. Income is what applied in December {year.year}.</>
      )}
    </p>
  )
}
