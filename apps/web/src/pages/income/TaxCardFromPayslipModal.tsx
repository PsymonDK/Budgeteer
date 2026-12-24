import { useState } from 'react'
import type { PayslipExtraction } from '../../lib/parsePayslipCsv'
import { Modal } from '../../components/Modal'
import { primaryBtn, secondaryBtn } from '../../lib/styles'
import { changedFields, taxCardFormFromPayslip, taxCardFormPreview } from './helpers'
import { TaxCardFields } from './TaxCardFields'
import type { TaxCardForm, TaxCardSettings } from './types'

interface TaxCardFromPayslipModalProps {
  extraction: PayslipExtraction
  jobName: string
  /** The job's card in effect in the payslip's month */
  currentCard: TaxCardSettings | null
  onClose: () => void
  onConfirm: (taxCard: TaxCardForm) => void
  isPending: boolean
}

export function TaxCardFromPayslipModal({ extraction, jobName, currentCard, onClose, onConfirm, isPending }: TaxCardFromPayslipModalProps) {
  const [edits, setEdits] = useState<Partial<TaxCardForm>>({})
  const form = taxCardFormFromPayslip({
    ...extraction,
    effectiveFrom: `${extraction.period.year}-${String(extraction.period.month).padStart(2, '0')}-01`,
    gross: extraction.grossSalary, payParts: extraction.payParts ?? [], pensionEmployer: extraction.pensionEmployerMonthly ?? 0,
  }, currentCard, edits)
  const complete = taxCardFormPreview(form) !== null

  return (
    <Modal title={`Tax card from payslip — ${jobName}`} onClose={onClose} size="lg">
      <div className="space-y-4">
        <p className="text-xs text-gray-400">Filled in from the payslip. Remove deductions that were for this month only.</p>
        <div className="bg-gray-800/50 border border-gray-700 rounded-lg px-3 py-2 text-xs text-gray-400">
          Source: <span className="text-gray-300">{extraction.employerName || 'Unknown employer'}</span>
          {' · '}{new Date(0, extraction.period.month - 1).toLocaleString('en', { month: 'long' })} {extraction.period.year}
          {' · '}Gross {extraction.grossSalary.toLocaleString('en', { minimumFractionDigits: 2 })} {extraction.currency}
        </div>
        <TaxCardFields idPrefix="tax-card-from-payslip-modal" form={form} fixedDate onChange={(next) => setEdits((prev) => ({ ...prev, ...changedFields(form, next) }))} />
        {!complete && <p className="text-xs text-amber-400">Enter the tax rate and the monthly deduction.</p>}
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={() => onConfirm(form)} disabled={isPending || !complete} className={`flex-1 ${primaryBtn}`}>
            {isPending ? 'Saving…' : 'Save Tax Card'}
          </button>
          <button type="button" onClick={onClose} className={`flex-1 ${secondaryBtn}`}>Cancel</button>
        </div>
      </div>
    </Modal>
  )
}
