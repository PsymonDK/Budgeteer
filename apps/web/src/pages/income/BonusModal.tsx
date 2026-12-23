import { selectableCurrencies } from '../../lib/currencies'
import type { Currency } from '../../api/types'
import { Modal } from '../../components/Modal'
import { FormError } from '../../components/FormError'
import { inputClass, primaryBtn, secondaryBtn } from '../../lib/styles'
import { fmtDate } from './helpers'
import type { BudgetMode, Job } from './types'
import type { BonusEditor } from './useIncomeEditors'
import { StickyActions } from '../../components/StickyActions'

interface BonusModalProps {
  editor: BonusEditor
  jobs: Job[]
  currencies: Currency[]
  baseCurrency: string
}

/** Add / edit bonus dialog. */
export function BonusModal({ editor, jobs, currencies, baseCurrency }: BonusModalProps) {
  const {
    bonusJobId, editingBonus, bonusForm, setBonusForm, bonusError,
    createBonusMutation, updateBonusMutation, closeBonus, handleBonusSubmit,
    bonusJob, bonusTaxCard, netIsCalculated, bonusLiveCalc, setTypeNet,
  } = editor
  const net = netIsCalculated ? (bonusLiveCalc ? String(bonusLiveCalc.net) : '') : bonusForm.netAmount
  const pensionPct = bonusTaxCard?.pensionEmployeePct ? parseFloat(bonusTaxCard.pensionEmployeePct) : 0
  const amount = (v: number) => v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (
    <Modal title={editingBonus ? 'Edit bonus' : `Add bonus — ${jobs.find((j) => j.id === bonusJobId)?.name}`} onClose={closeBonus}>
      <form onSubmit={handleBonusSubmit} className="space-y-4">
        <div>
          <label htmlFor="bonus-modal-label" className="block text-xs font-medium text-gray-400 mb-1">Label</label>
          <input id="bonus-modal-label" type="text" value={bonusForm.label} onChange={(e) => setBonusForm({ ...bonusForm, label: e.target.value })}
            required autoFocus placeholder="e.g. Annual bonus" className={inputClass} />
        </div>
        <div className="grid grid-cols-2 @xl:grid-cols-4 gap-3">
          <div>
            <label htmlFor="bonus-modal-payment-date" className="block text-xs font-medium text-gray-400 mb-1">Payment date</label>
            <input id="bonus-modal-payment-date" type="date" value={bonusForm.paymentDate} onChange={(e) => setBonusForm({ ...bonusForm, paymentDate: e.target.value })}
              required className={inputClass} />
          </div>
          <div>
            <label htmlFor="bonus-modal-gross-amount" className="block text-xs font-medium text-gray-400 mb-1">Gross amount</label>
            <input id="bonus-modal-gross-amount" type="number" value={bonusForm.grossAmount} onChange={(e) => setBonusForm({ ...bonusForm, grossAmount: e.target.value })}
              required min="0.01" step="0.01" placeholder="0.00" className={inputClass} />
          </div>
          <div>
            <label htmlFor="bonus-modal-net-amount" className="block text-xs font-medium text-gray-400 mb-1">Net amount{netIsCalculated && ' (calculated)'}</label>
            <input id="bonus-modal-net-amount" type="number" value={net} onChange={(e) => setBonusForm({ ...bonusForm, netAmount: e.target.value })}
              readOnly={netIsCalculated} required={!netIsCalculated} min={netIsCalculated ? undefined : '0.01'} step="0.01" placeholder="0.00"
              className={`${inputClass}${netIsCalculated ? ' opacity-70' : ''}`} />
          </div>
          <div>
            <label htmlFor="bonus-modal-currency" className="block text-xs font-medium text-gray-400 mb-1">Currency</label>
            <select id="bonus-modal-currency" value={bonusForm.currencyCode} onChange={(e) => setBonusForm({ ...bonusForm, currencyCode: e.target.value })}
              className={inputClass}>
              <option value={baseCurrency}>{baseCurrency}</option>
              {selectableCurrencies(currencies, baseCurrency, bonusForm.currencyCode).map((c) => (
                <option key={c.code} value={c.code}>{c.code}</option>
              ))}
            </select>
          </div>
        </div>
        {bonusForm.currencyCode && bonusForm.currencyCode !== baseCurrency && net && (
          <p className="text-xs text-gray-500">
            ≈ {amount(parseFloat(net) * (currencies.find((c) => c.code === bonusForm.currencyCode)?.rate ?? 1))} {baseCurrency} net
          </p>
        )}
        {bonusTaxCard && (
          <div className="space-y-2">
            {netIsCalculated && bonusLiveCalc && (
              <p className="text-xs text-gray-500">
                {bonusLiveCalc.pension > 0 && `Pension ${amount(bonusLiveCalc.pension)} · `}
                AM-bidrag {amount(bonusLiveCalc.amBidrag)} · A-skat {amount(bonusLiveCalc.aSkat)}, from the tax card of {fmtDate(bonusTaxCard.effectiveFrom)}.
              </p>
            )}
            {netIsCalculated && (
              <label className={`flex items-center gap-2 ${pensionPct ? 'cursor-pointer' : ''}`}>
                <input type="checkbox" disabled={!pensionPct} checked={bonusForm.includePension && pensionPct > 0}
                  onChange={(e) => setBonusForm({ ...bonusForm, includePension: e.target.checked })}
                  className="rounded border-gray-600" />
                <span className={`text-sm ${pensionPct ? 'text-gray-300' : 'text-gray-500'}`}>
                  Include pension ({pensionPct ? `${pensionPct}%` : 'the tax card has no pension percentage'})
                </span>
              </label>
            )}
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={bonusForm.typeNet} onChange={(e) => setTypeNet(e.target.checked)}
                className="rounded border-gray-600" />
              <span className="text-sm text-gray-300">Enter the net amount myself</span>
            </label>
          </div>
        )}
        {bonusJob?.country === 'DK' && !bonusTaxCard && (
          <p className="text-xs text-gray-500">No tax card is in effect on this date. Add one to the job and the net amount is calculated for you.</p>
        )}
        <div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={bonusForm.includeInBudget} onChange={(e) => setBonusForm({ ...bonusForm, includeInBudget: e.target.checked })}
              className="rounded border-gray-600" />
            <span className="text-sm text-gray-300">Include in budget calculations</span>
          </label>
        </div>
        {bonusForm.includeInBudget && (
          <div>
            <label htmlFor="bonus-modal-budget-mode" className="block text-xs font-medium text-gray-400 mb-2">Budget mode</label>
            <div className="flex gap-3">
              {(['ONE_OFF', 'SPREAD_ANNUALLY'] as BudgetMode[]).map((val) => {
                const label = val === 'ONE_OFF' ? 'One-off (appears in payment month)' : 'Spread annually (÷12 per month)'
                return (
                <label key={val} className="flex items-center gap-2 cursor-pointer">
                  <input id="bonus-modal-budget-mode" type="radio" value={val} checked={bonusForm.budgetMode === val} onChange={() => setBonusForm({ ...bonusForm, budgetMode: val })}
                    className="border-gray-600" />
                  <span className="text-sm text-gray-300">{label}</span>
                </label>
                )
              })}
            </div>
          </div>
        )}
        <FormError message={bonusError} />
        <StickyActions>
          <button type="submit" disabled={createBonusMutation.isPending || updateBonusMutation.isPending}
            className={`flex-1 ${primaryBtn}`}>
            {createBonusMutation.isPending || updateBonusMutation.isPending ? 'Saving…' : editingBonus ? 'Save changes' : 'Add bonus'}
          </button>
          <button type="button" onClick={closeBonus}
            className={`flex-1 ${secondaryBtn}`}>Cancel</button>
        </StickyActions>
      </form>
    </Modal>
  )
}
