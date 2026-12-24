import { useState, type FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { FormError } from '../../components/FormError'
import { StickyActions } from '../../components/StickyActions'
import { inputClass, primaryBtn, secondaryBtn } from '../../lib/styles'
import { MONTH_OPTIONS } from './helpers'
import type { Expense } from './types'

interface PriceChangeModalProps {
  expense: Expense
  /** Year of the viewed budget */
  year: number
  baseCurrency: string
  error: string
  pending: boolean
  onSubmit: (data: { amount: number; month: number; oneMonth: boolean }) => void
  onClose: () => void
}

/** A new price from a month on, or for one month. The API makes the lines. */
export function PriceChangeModal({ expense, year, baseCurrency, error, pending, onSubmit, onClose }: PriceChangeModalProps) {
  const paidIn = MONTH_OPTIONS.filter((_, i) => expense.monthSchedule[i] !== null)
  const now = new Date()
  const next = year === now.getFullYear() ? paidIn.find((m) => Number(m.value) >= now.getMonth() + 1) : undefined

  const [amount, setAmount] = useState(expense.originalAmount ?? expense.amount)
  const [month, setMonth] = useState((next ?? paidIn[0])?.value ?? '')
  const [oneMonth, setOneMonth] = useState(false)
  const monthLabel = MONTH_OPTIONS.find((m) => m.value === month)?.label

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    onSubmit({ amount: parseFloat(amount), month: parseInt(month, 10), oneMonth })
  }

  return (
    <Modal title={`New price for ${expense.label}`} onClose={onClose} size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="price-change-amount" className="block text-xs font-medium text-gray-400 mb-1">
              New price ({expense.currencyCode ?? baseCurrency})
            </label>
            <input id="price-change-amount"
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              autoFocus
              min="0.01"
              step="0.01"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="price-change-month" className="block text-xs font-medium text-gray-400 mb-1">Month</label>
            <select id="price-change-month" value={month} onChange={(e) => setMonth(e.target.value)} required className={inputClass}>
              {paidIn.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
        </div>
        <fieldset className="space-y-2 text-sm text-gray-300">
          <legend className="block text-xs font-medium text-gray-400 mb-1">Applies</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="price-change-applies" checked={!oneMonth} onChange={() => setOneMonth(false)} className="accent-amber-400" />
            From {monthLabel} on
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="price-change-applies" checked={oneMonth} onChange={() => setOneMonth(true)} className="accent-amber-400" />
            Only in {monthLabel}
          </label>
        </fieldset>
        <p className="text-xs text-gray-500">
          The new price gets its own line, and other months keep the old one. Months already paid stay as they are.{' '}
          {oneMonth ? "Next year's budget leaves this price out." : "Next year's budget uses the new price."}
        </p>
        <FormError message={error} />
        <StickyActions>
          <button type="submit" disabled={pending} className={`flex-1 ${primaryBtn}`}>{pending ? 'Saving…' : 'Save new price'}</button>
          <button type="button" onClick={onClose} className={`flex-1 ${secondaryBtn}`}>Cancel</button>
        </StickyActions>
      </form>
    </Modal>
  )
}
