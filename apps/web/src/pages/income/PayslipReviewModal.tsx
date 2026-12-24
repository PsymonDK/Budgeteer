import { useState } from 'react'
import type { ExtractedLine, PayslipExtraction, PayslipLineType } from '../../lib/parsePayslipCsv'
import { detectSankeyGroup } from '../../lib/parsePayslipCsv'
import { calcDanishDeductions, r2 } from '../../lib/danishTaxPreview'
import { Modal } from '../../components/Modal'
import { inputClass, primaryBtn, secondaryBtn } from '../../lib/styles'
import { changedFields, MONTHS, payPartForms, payPartsOf, taxCardAt, taxCardFormFromPayslip, taxCardFormPreview } from './helpers'
import { LINE_TYPE_LABELS } from './payslipLineTypes'
import { PayPartsEditor } from './PayPartsEditor'
import { TaxCardFields } from './TaxCardFields'
import type { PayPartForm, ReviewedPayslipDraft, TaxCardForm, TaxCardSettings } from './types'

interface PayslipReviewModalProps {
  extraction: PayslipExtraction
  jobName: string
  /** Only a Danish job has a tax card */
  isDanish: boolean
  taxCards: TaxCardSettings[]
  onClose: () => void
  onConfirm: (draft: ReviewedPayslipDraft) => void
  isPending: boolean
}

const money = (n: number) => n.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function PayslipReviewModal({ extraction, jobName, isDanish, taxCards, onClose, onConfirm, isPending }: PayslipReviewModalProps) {
  const [employer, setEmployer] = useState(extraction.employerName)
  const [year, setYear] = useState(extraction.period.year)
  const [month, setMonth] = useState(extraction.period.month)
  const [gross, setGross] = useState(String(extraction.grossSalary))
  const [parts, setParts] = useState<PayPartForm[]>(() => payPartForms(extraction.payParts))
  const [net, setNet] = useState(extraction.netPay)
  const [reimbursed, setReimbursed] = useState(() => r2((extraction.reimbursements ?? []).reduce((s, r) => s + r.amount, 0)))
  const [pensionEmployer, setPensionEmployer] = useState(extraction.pensionEmployerMonthly ?? 0)
  const [lines, setLines] = useState<ExtractedLine[]>(extraction.lines)
  const [updateTaxCard, setUpdateTaxCard] = useState(false)
  const [useAsSalary, setUseAsSalary] = useState(false)
  const [taxCardEdits, setTaxCardEdits] = useState<Partial<TaxCardForm>>({})

  const grossAmount = parseFloat(gross) || 0
  const payParts = payPartsOf(parts)
  const deductions = lines.filter((l) => l.type !== 'benefit_in_kind').reduce((s, l) => s + l.amount, 0)
  // Mileage and travel are paid out in the same payment, but aren't income
  const income = r2(net - reimbursed)
  const netDiff = Math.abs(r2(grossAmount - deductions) - income)
  const netValid = netDiff <= 1

  const effectiveFrom = `${year}-${String(month).padStart(2, '0')}-01`
  const taxCard = taxCardFormFromPayslip({
    effectiveFrom, gross: grossAmount, payParts, lines, pensionEmployer, taxRate: extraction.taxRate, taxDeduction: extraction.taxDeduction,
  }, taxCardAt(taxCards, effectiveFrom), taxCardEdits)
  const preview = taxCardFormPreview(taxCard)
  const calculatedNet = preview && calcDanishDeductions(grossAmount, preview, payParts).net

  function updateLine(i: number, changes: Partial<ExtractedLine>) {
    setLines((prev) => prev.map((l, idx) => {
      if (idx !== i) return l
      const updated = { ...l, ...changes }
      if (changes.type || changes.label !== undefined) updated.sankeyGroup = detectSankeyGroup(updated.type, updated.label)
      return updated
    }))
  }

  function deleteLine(i: number) {
    setLines((prev) => prev.filter((_, idx) => idx !== i))
  }

  function addLine() {
    setLines((prev) => [...prev, { label: '', amount: 0, type: 'post_tax', sankeyGroup: 'other_deductions', isCalculated: false }])
  }

  function handleConfirm() {
    onConfirm({
      year, month, employerName: employer, grossAmount, netAmount: income, payParts, lines, pensionEmployer,
      taxCard: updateTaxCard ? taxCard : null, useAsSalary,
    })
  }

  return (
    <Modal title={`Review payslip — ${jobName}`} onClose={onClose} size="lg">
      <div className="space-y-5">
        {/* Period & employer */}
        <div className="grid grid-cols-1 @sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="payslip-review-modal-year" className="block text-xs font-medium text-gray-400 mb-1">Year</label>
            <input id="payslip-review-modal-year" type="number" value={year} onChange={(e) => setYear(parseInt(e.target.value) || year)}
              min="2000" max="2100" className={inputClass} />
          </div>
          <div>
            <label htmlFor="payslip-review-modal-month" className="block text-xs font-medium text-gray-400 mb-1">Month</label>
            <select id="payslip-review-modal-month" value={month} onChange={(e) => setMonth(parseInt(e.target.value))} className={inputClass}>
              {MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="payslip-review-modal-employer" className="block text-xs font-medium text-gray-400 mb-1">
              Employer
              {extraction.confidence !== 'high' && (
                <span className={`ml-2 text-xs px-1.5 py-0.5 rounded ${extraction.confidence === 'medium' ? 'bg-yellow-900/50 text-yellow-300' : 'bg-red-900/50 text-red-300'}`}>
                  {extraction.confidence} confidence
                </span>
              )}
            </label>
            <input id="payslip-review-modal-employer" type="text" value={employer} onChange={(e) => setEmployer(e.target.value)} className={inputClass} />
          </div>
        </div>

        {/* Gross / net */}
        <div className="grid grid-cols-1 @sm:grid-cols-2 gap-3 items-end">
          <div>
            <label htmlFor="payslip-review-modal-gross-month" className="block text-xs font-medium text-gray-400 mb-1">Gross / month</label>
            <input id="payslip-review-modal-gross-month" type="number" value={gross} onChange={(e) => setGross(e.target.value)}
              readOnly={parts.length > 0} min="0.01" step="0.01" className={inputClass} />
          </div>
          <div>
            <label htmlFor="payslip-review-modal-net-pay-to-bank" className="block text-xs font-medium text-gray-400 mb-1">
              Net pay (to bank)
              <span className={`ml-2 text-xs ${netValid ? 'text-green-400' : 'text-amber-400'}`}>
                {netValid ? '✓ balanced' : `⚠ off by ${netDiff.toFixed(2)}`}
              </span>
            </label>
            <input id="payslip-review-modal-net-pay-to-bank" type="number" value={net} onChange={(e) => setNet(parseFloat(e.target.value) || 0)}
              min="0.01" step="0.01" className={inputClass} />
          </div>
          <div>
            <label htmlFor="payslip-review-modal-employer-pension-month" className="block text-xs font-medium text-gray-400 mb-1">Employer pension / month</label>
            <input id="payslip-review-modal-employer-pension-month" type="number" value={pensionEmployer} onChange={(e) => setPensionEmployer(parseFloat(e.target.value) || 0)}
              min="0" step="0.01" className={inputClass} />
          </div>
          <div>
            <label htmlFor="payslip-review-modal-reimbursed" className="block text-xs font-medium text-gray-400 mb-1">Mileage, travel and other reimbursements</label>
            <input id="payslip-review-modal-reimbursed" type="number" value={reimbursed} onChange={(e) => setReimbursed(parseFloat(e.target.value) || 0)}
              min="0" step="0.01" className={inputClass} />
          </div>
        </div>
        {reimbursed > 0 && <p className="text-xs text-gray-500 -mt-2">Reimbursements aren&apos;t income, so {money(income)} is saved as the net.</p>}
        <PayPartsEditor parts={parts} gross={gross} onChange={(next, sum) => { setParts(next); setGross(sum) }} />

        {/* Deduction lines */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-gray-400">Deduction lines</p>
            <button type="button" onClick={addLine} className="text-xs text-amber-400 hover:text-amber-300 transition-colors">+ Add line</button>
          </div>
          {lines.length === 0 && <p className="text-xs text-gray-500">No deduction lines.</p>}
          <div className="space-y-2">
            {lines.map((line, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto_auto] gap-2 items-center">
                <input aria-label="Deduction name" type="text" value={line.label} onChange={(e) => updateLine(i, { label: e.target.value })}
                  placeholder="Label" className={`${inputClass} text-xs`} />
                <select aria-label="Deduction type" value={line.type} onChange={(e) => updateLine(i, { type: e.target.value as PayslipLineType })}
                  className={`${inputClass} text-xs`}>
                  {(Object.keys(LINE_TYPE_LABELS) as PayslipLineType[]).map((t) => (
                    <option key={t} value={t}>{LINE_TYPE_LABELS[t]}</option>
                  ))}
                </select>
                <input aria-label="Deduction amount" type="number" value={line.amount} onChange={(e) => updateLine(i, { amount: parseFloat(e.target.value) || 0 })}
                  min="0" step="0.01" className={`${inputClass} text-xs w-24`} />
                <button type="button" onClick={() => deleteLine(i)}
                  className="text-red-400 hover:text-red-300 text-xs px-1 transition-colors">✕</button>
              </div>
            ))}
          </div>
        </div>

        {/* AI notes */}
        {(extraction.notes?.length ?? 0) > 0 && (
          <div className="bg-gray-800/50 border border-gray-700 rounded-lg px-4 py-3 text-xs text-gray-400 space-y-1">
            <p className="font-medium text-gray-300">AI notes</p>
            {extraction.notes!.map((note: string, i: number) => <p key={i}>{note}</p>)}
          </div>
        )}

        {/* What the payslip also changes */}
        <div className="border border-gray-700 rounded-lg p-4 space-y-3">
          {isDanish && (
            <label className="flex items-start gap-2 text-sm text-gray-300">
              <input type="checkbox" className="mt-1" checked={updateTaxCard} onChange={(e) => setUpdateTaxCard(e.target.checked)} />
              <span>Update the tax card from {MONTHS[month - 1]} {year}
                <span className="block text-xs text-gray-500">Salaries calculated from the tax card use these settings from this month on.</span></span>
            </label>
          )}
          {updateTaxCard && (
            <>
              <p className="text-xs text-gray-500">Filled in from the payslip. Remove deductions that were for this month only.</p>
              <TaxCardFields idPrefix="payslip-review-modal-tax-card" form={taxCard} fixedDate onChange={(next) => setTaxCardEdits((prev) => ({ ...prev, ...changedFields(taxCard, next) }))} />
              {calculatedNet === null
                ? <p className="text-xs text-amber-400">Enter the tax rate and the monthly deduction.</p>
                : Math.abs(calculatedNet - income) <= 2
                  ? <p className="text-xs text-green-400">✓ With these settings Budgeteer calculates a net of {money(calculatedNet)}, like the payslip.</p>
                  : <p className="text-xs text-amber-400">With these settings Budgeteer calculates a net of {money(calculatedNet)}, but the payslip says {money(income)}. Check which pay and benefits pension is calculated from. The difference can also be something from this month only.</p>}
            </>
          )}
          <label className="flex items-start gap-2 text-sm text-gray-300">
            <input type="checkbox" className="mt-1" checked={useAsSalary} onChange={(e) => setUseAsSalary(e.target.checked)} />
            <span>Use this pay as the salary from {MONTHS[month - 1]} {year}
              <span className="block text-xs text-gray-500">
                {updateTaxCard ? 'The net is calculated from the tax card and follows later tax cards.' : `Every month from then on gets this net. ${isDanish ? 'Update the tax card too if later tax cards should change it.' : ''}`}
                {' '}A salary that already starts this month is replaced.
              </span></span>
          </label>
        </div>

        <div className="flex gap-3 pt-1">
          <button type="button" onClick={handleConfirm} disabled={isPending || !netValid || lines.length === 0 || (updateTaxCard && calculatedNet === null)}
            className={`flex-1 ${primaryBtn}`}>
            {isPending ? 'Saving…' : 'Confirm & Save'}
          </button>
          <button type="button" onClick={onClose}
            className={`flex-1 ${secondaryBtn}`}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  )
}
