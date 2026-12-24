import type { FormEvent } from 'react'
import { toLocalISODate } from '../../lib/dates'
import { taxCardAt } from './helpers'
import { TaxCardFields } from './TaxCardFields'
import type { TaxCardForm, TaxCardSettings } from './types'

interface TaxCardSectionProps {
  jobId: string
  cards: TaxCardSettings[]
  isExpanded: boolean
  onToggle: () => void
  showForm: boolean
  editingCardId: string | null
  onShowForm: () => void
  onEditCard: (card: TaxCardSettings) => void
  onHideForm: () => void
  onImportFromPayslip: () => void
  form: TaxCardForm
  onFormChange: (f: TaxCardForm) => void
  onSubmit: (e: FormEvent) => void
  isPending: boolean
  error: string
  fmt: (v: number | string) => string
}

export function TaxCardSection({ jobId: _jobId, cards, isExpanded, onToggle, showForm, editingCardId, onShowForm, onEditCard, onHideForm, onImportFromPayslip, form, onFormChange, onSubmit, isPending, error, fmt }: TaxCardSectionProps) {
  const activeCard = taxCardAt(cards, toLocalISODate())
  return (
    <div className="border-t border-gray-800 pt-4 mt-2">
      <button type="button" onClick={onToggle}
        className="flex items-center gap-2 text-xs font-medium text-gray-400 hover:text-white transition-colors mb-2">
        <span>Tax card settings</span>
        {activeCard && <span className="text-green-400">● Active</span>}
        <span>{isExpanded ? '▲' : '▼'}</span>
      </button>
      {isExpanded && (
        <div className="space-y-3">
          {cards.length > 0 && (
            <div className="space-y-2">
              {cards.map((card) => (
                <div key={card.id} className="bg-gray-800 rounded-lg p-3 text-sm">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-gray-300 font-medium">
                      {new Date(card.effectiveFrom).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' })}
                    </span>
                    {card.id === activeCard?.id && <span className="text-xs bg-green-900/50 text-green-400 border border-green-700 px-1.5 py-0.5 rounded">Active</span>}
                    <button type="button" onClick={() => onEditCard(card)}
                      className="ml-auto text-xs text-gray-500 hover:text-amber-400 transition-colors px-1.5 py-0.5 rounded border border-transparent hover:border-amber-700">
                      Edit
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-gray-400">
                    <span>Trækprocent: <span className="text-white">{parseFloat(card.traekprocent).toFixed(2)}%</span></span>
                    <span>Deduction: <span className="text-white">{fmt(card.personfradragMonthly)}</span></span>
                    {card.pensionEmployeePct && <span>Pension emp.: <span className="text-white">{parseFloat(card.pensionEmployeePct).toFixed(2)}%</span></span>}
                    {card.pensionEmployerPct && <span>Pension er.: <span className="text-white">{parseFloat(card.pensionEmployerPct).toFixed(2)}%</span></span>}
                    {card.municipality && <span>Municipality: <span className="text-white">{card.municipality}</span></span>}
                  </div>
                  {([['Before tax', card.bruttoItems], ['Taxed benefits', card.benefitItems], ['After tax', card.netItems]] as const).map(([title, items]) => items && items.length > 0 && (
                    <div key={title} className="mt-1.5 text-xs text-gray-500">
                      {title}: {items.map((b) => `${b.label} (${fmt(b.monthlyAmount)})`).join(', ')}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {!showForm ? (
            <div className="flex gap-2">
              <button type="button" onClick={onShowForm}
                className="text-xs text-amber-400 hover:text-amber-300 border border-amber-700 px-3 py-1.5 rounded-lg transition-colors">
                + Add tax card record
              </button>
              <button type="button" onClick={onImportFromPayslip}
                className="text-xs text-gray-400 hover:text-white border border-gray-600 hover:border-gray-400 px-3 py-1.5 rounded-lg transition-colors">
                Import from payslip
              </button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="bg-gray-800 rounded-lg p-4 space-y-3">
              <p className="text-xs font-medium text-gray-300 mb-2">{editingCardId ? 'Edit tax card settings' : 'New tax card settings'}</p>
              {!editingCardId && cards.length > 0 && (
                <p className="text-xs text-gray-500">Filled in from your latest tax card. From its date on, your salary is calculated with these settings; earlier months keep theirs.</p>
              )}
              <TaxCardFields idPrefix="tax-card-section" form={form} onChange={onFormChange} />
              {error && <div className="bg-red-950 border border-red-800 text-red-300 px-3 py-2 rounded text-xs">{error}</div>}
              <div className="flex gap-2">
                <button type="submit" disabled={isPending}
                  className="bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-gray-950 font-semibold text-xs px-3 py-1.5 rounded transition-colors">
                  {isPending ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={onHideForm} className="text-xs text-gray-500 hover:text-gray-300 transition-colors">Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
