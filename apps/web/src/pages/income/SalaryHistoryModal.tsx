import { selectableCurrencies } from '../../lib/currencies'
import type { Currency } from '../../api/types'
import { Modal } from '../../components/Modal'
import { FormError } from '../../components/FormError'
import { inputClass } from '../../lib/styles'
import { DeductionPanel } from './DeductionPanel'
import { fmtDate, isUpcoming, payPartForms, grossOfParts } from './helpers'
import { PayPartsEditor } from './PayPartsEditor'
import type { Job } from './types'
import type { SalaryEditor } from './useIncomeEditors'

interface SalaryHistoryModalProps {
  editor: SalaryEditor
  jobs: Job[]
  currencies: Currency[]
  baseCurrency: string
  fmt: (v: number | string, suffix?: string) => string
}

/** Salary records for one job, with an add/edit form and the DK deduction preview. */
export function SalaryHistoryModal({ editor, jobs, currencies, baseCurrency, fmt }: SalaryHistoryModalProps) {
  const {
    salaryJobId, salaryForm, setSalaryForm, salaryError, editingSalary,
    salaryDeductionOverrides, setSalaryDeductionOverrides, salaryRecords,
    addSalaryMutation, updateSalaryMutation, deleteSalaryMutation,
    salaryJob, activeTaxCard, salaryLiveCalc,
    closeSalary, startEditSalary, cancelEditSalary, handleSalarySubmit,
  } = editor
  return (
    <Modal title={`Salary history — ${jobs.find((j) => j.id === salaryJobId)?.name}`} onClose={closeSalary} size="lg">
      {/* Existing records */}
      {salaryRecords.length > 0 && (
        <div className="overflow-x-auto mb-6">
        <table className="w-full text-sm min-w-[480px]">
          <thead>
            <tr className="text-left text-xs text-gray-500 uppercase tracking-wide border-b border-gray-800">
              <th className="pb-2 pr-4">Effective from</th>
              <th className="pb-2 pr-4">Gross / month</th>
              <th className="pb-2 pr-4">Net / month</th>
              <th className="pb-2 pr-4">Currency</th>
              <th className="pb-2" />
            </tr>
          </thead>
          <tbody>
            {salaryRecords.map((r) => (
              <tr key={r.id} className="border-b border-gray-800/50 last:border-0">
                <td className="py-2 pr-4 text-gray-300 whitespace-nowrap">
                  {fmtDate(r.effectiveFrom)}
                  {isUpcoming(r.effectiveFrom) && <span className="ml-2 text-xs bg-gray-800 text-gray-300 border border-gray-700 px-1.5 py-0.5 rounded">Upcoming</span>}
                </td>
                <td className="py-2 pr-4 text-gray-300 tabular-nums">{fmt(r.grossAmount, '')}</td>
                <td className="py-2 pr-4 text-gray-100 tabular-nums">{fmt(r.netAmount, '')}</td>
                <td className="py-2 pr-4 text-gray-500 text-xs">{r.currencyCode ?? baseCurrency}</td>
                <td className="py-2 pl-4 text-right whitespace-nowrap">
                  <button
                    onClick={() => startEditSalary(r)}
                    className="text-xs text-gray-400 hover:text-white transition-colors mr-3"
                  >Edit</button>
                  <button
                    onClick={() => deleteSalaryMutation.mutate(r.id)}
                    disabled={deleteSalaryMutation.isPending}
                    className="text-xs text-red-400 hover:text-red-300 transition-colors"
                  >Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      {/* Add / Edit record */}
      <h3 className="text-sm font-medium text-gray-400 mb-3">{editingSalary ? 'Edit salary record' : 'Add salary record'}</h3>
      <p className="text-xs text-gray-500 -mt-2 mb-3">Use a future date to plan a raise. It counts from that month, and the household's Forecast page includes it.</p>
      <form onSubmit={handleSalarySubmit} className="space-y-3">
        <div className={`grid gap-3 ${salaryJob?.country === 'DK' ? 'grid-cols-3' : 'grid-cols-4'}`}>
          <div>
            <label htmlFor="salary-history-modal-effective-from" className="block text-xs font-medium text-gray-400 mb-1">Effective from</label>
            <input id="salary-history-modal-effective-from" type="date" value={salaryForm.effectiveFrom} onChange={(e) => setSalaryForm({ ...salaryForm, effectiveFrom: e.target.value })}
              required className={inputClass} />
          </div>
          <div>
            <label htmlFor="salary-history-modal-gross-month" className="block text-xs font-medium text-gray-400 mb-1">Gross / month</label>
            <input id="salary-history-modal-gross-month" type="number" value={salaryForm.grossAmount} onChange={(e) => setSalaryForm({ ...salaryForm, grossAmount: e.target.value })}
              readOnly={salaryForm.payParts.length > 0} required min="0.01" step="0.01" placeholder="0.00" className={inputClass} />
          </div>
          {salaryJob?.country !== 'DK' && (
            <div>
              <label htmlFor="salary-history-modal-net-month" className="block text-xs font-medium text-gray-400 mb-1">Net / month</label>
              <input id="salary-history-modal-net-month" type="number" value={salaryForm.netAmount} onChange={(e) => setSalaryForm({ ...salaryForm, netAmount: e.target.value })}
                required min="0.01" step="0.01" placeholder="0.00" className={inputClass} />
            </div>
          )}
          <div>
            <label htmlFor="salary-history-modal-currency" className="block text-xs font-medium text-gray-400 mb-1">Currency</label>
            <select id="salary-history-modal-currency" value={salaryForm.currencyCode} onChange={(e) => setSalaryForm({ ...salaryForm, currencyCode: e.target.value })}
              className={inputClass}>
              <option value={baseCurrency}>{baseCurrency}</option>
              {selectableCurrencies(currencies, baseCurrency, salaryForm.currencyCode).map((c) => (
                <option key={c.code} value={c.code}>{c.code}</option>
              ))}
            </select>
          </div>
        </div>
        {salaryForm.currencyCode && salaryForm.currencyCode !== baseCurrency && salaryForm.netAmount && (
          <p className="text-xs text-gray-500">
            ≈ {(parseFloat(salaryForm.netAmount) * (currencies.find((c) => c.code === salaryForm.currencyCode)?.rate ?? 1)).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {baseCurrency} / month net
          </p>
        )}

        {salaryJob?.country === 'DK' && (
          <div className="space-y-2">
            <PayPartsEditor parts={salaryForm.payParts} gross={salaryForm.grossAmount} onChange={(payParts, grossAmount) => setSalaryForm({ ...salaryForm, payParts, grossAmount })} />
            {!editingSalary && salaryForm.payParts.length === 0 && !!salaryJob.latestSalary?.payParts?.length && (
              <button type="button" className="block text-xs text-amber-400 hover:text-amber-300 transition-colors"
                onClick={() => { const payParts = payPartForms(salaryJob.latestSalary?.payParts); setSalaryForm({ ...salaryForm, payParts, grossAmount: grossOfParts(payParts) }) }}>
                Start from the current salary&apos;s parts
              </button>
            )}
          </div>
        )}

        {/* DK deduction breakdown panel */}
        {salaryJob?.country === 'DK' && (
          <DeductionPanel
            gross={parseFloat(salaryForm.grossAmount) || 0}
            liveCalc={salaryLiveCalc}
            overrides={salaryDeductionOverrides}
            onOverrideChange={(field, val) => setSalaryDeductionOverrides((prev) => ({ ...prev, [field]: val }))}
            hasTaxCard={!!activeTaxCard}
            baseCurrency={baseCurrency}
          />
        )}

        <FormError message={salaryError} />
        <div className="flex items-center gap-3">
          <button type="submit" disabled={addSalaryMutation.isPending || updateSalaryMutation.isPending}
            className="bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-gray-950 font-semibold text-sm px-4 py-2 rounded-lg transition-colors">
            {addSalaryMutation.isPending || updateSalaryMutation.isPending ? 'Saving…' : editingSalary ? 'Save changes' : 'Add record'}
          </button>
          {editingSalary && (
            <button type="button" onClick={cancelEditSalary}
              className="text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
          )}
        </div>
      </form>
    </Modal>
  )
}
