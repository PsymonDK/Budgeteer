import type { PayPartForm } from './types'
import { grossOfParts } from './helpers'
import { inputClass } from '../../lib/styles'

interface PayPartsEditorProps {
  parts: PayPartForm[]
  /** The gross before it's split; becomes the first part */
  gross: string
  /** Also gets the new gross, the sum of the parts */
  onChange: (parts: PayPartForm[], gross: string) => void
}

/** Splits a gross amount into parts, such as salary, a supplement and fritvalg. */
export function PayPartsEditor({ parts, gross, onChange }: PayPartsEditorProps) {
  const update = (next: PayPartForm[]) => onChange(next, next.length > 0 ? grossOfParts(next) : gross)
  const edit = (i: number, change: Partial<PayPartForm>) => update(parts.map((p, idx) => (idx === i ? { ...p, ...change } : p)))

  if (parts.length === 0) {
    return (
      <button type="button" className="text-xs text-amber-400 hover:text-amber-300 transition-colors"
        onClick={() => update([{ label: 'Salary', amount: gross, pensionable: true }, { label: '', amount: '', pensionable: true }])}>
        + Split into salary, supplements and fritvalg
      </button>
    )
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500">The gross is the sum of these. Untick Pension for pay that pension isn&apos;t calculated from.</p>
      {parts.map((part, i) => (
        <div key={i} className="flex gap-2 items-center">
          <input aria-label="Name of this part of the pay" type="text" value={part.label} onChange={(e) => edit(i, { label: e.target.value })}
            placeholder="e.g. Supplement" className={`${inputClass} text-xs min-w-0 flex-1`} />
          <div className="w-28 shrink-0">
            <input aria-label="Amount per month" type="number" value={part.amount} onChange={(e) => edit(i, { amount: e.target.value })}
              min="0" step="0.01" placeholder="0.00" className={`${inputClass} text-xs`} />
          </div>
          <label className="flex items-center gap-1 text-xs text-gray-400 shrink-0">
            <input type="checkbox" checked={part.pensionable} onChange={(e) => edit(i, { pensionable: e.target.checked })} /> Pension
          </label>
          <button type="button" aria-label="Remove this part" onClick={() => update(parts.filter((_, idx) => idx !== i))}
            className="text-red-400 hover:text-red-300 text-xs px-1">✕</button>
        </div>
      ))}
      <button type="button" onClick={() => update([...parts, { label: '', amount: '', pensionable: true }])}
        className="text-xs text-amber-400 hover:text-amber-300 transition-colors">+ Add part</button>
    </div>
  )
}
