import type { AccountInfo, Category, CustomSplitInput, Ownership, PaymentMethod } from '../../api/types'
import type { Frequency } from '../../lib/constants'
import { dueDayPayload } from '../../components/entries/DueDayField'

/** GET /budget-years/:id/savings */
export interface SavingsEntry {
  id: string
  label: string
  amount: string
  frequency: Frequency
  monthlyEquivalent: string
  /** Day of the month it's paid (1–31); null = no set day */
  dueDay: number | null
  paymentMethod: PaymentMethod
  notes: string | null
  currencyCode: string | null
  originalAmount: string | null
  rateUsed: string | null
  ownership: Ownership
  ownedByUserId: string | null
  ownedBy: { id: string; name: string } | null
  categoryId: string | null
  category: Pick<Category, 'id' | 'name' | 'icon' | 'isSystemWide' | 'categoryType'> | null
  customSplits: { userId: string; user: { id: string; name: string }; pct: string }[]
  accountId: string | null
  account: AccountInfo | null
}

export interface EntryForm {
  label: string
  amount: string
  frequency: Frequency
  /** '' = no set day */
  dueDay: string
  paymentMethod: PaymentMethod
  notes: string
  currencyCode: string
  ownership: Ownership
  ownedByUserId: string | null
  categoryId: string
  customSplits: CustomSplitInput[]
  accountId: string | null
}

export const emptyForm = (baseCurrency: string): EntryForm => ({
  label: '', amount: '', frequency: 'MONTHLY', dueDay: '', paymentMethod: 'AUTOMATIC', notes: '', currencyCode: baseCurrency,
  ownership: 'SHARED', ownedByUserId: null, categoryId: '', customSplits: [], accountId: null,
})

/**
 * Request body for creating or updating a savings entry. Emptied fields are sent as null and the
 * currency is always sent: the API leaves a field that is missing from an update unchanged.
 */
export function savingsPayload(form: EntryForm) {
  return {
    ...form,
    amount: parseFloat(form.amount),
    dueDay: dueDayPayload(form.dueDay, form.frequency),
    notes: form.notes || null,
    ownedByUserId: form.ownership === 'INDIVIDUAL' ? form.ownedByUserId : undefined,
    categoryId: form.categoryId || null,
    customSplits: form.ownership === 'CUSTOM'
      ? form.customSplits.map((s) => ({ userId: s.userId, pct: parseFloat(s.pct) }))
      : undefined,
    accountId: form.accountId || null,
  }
}
