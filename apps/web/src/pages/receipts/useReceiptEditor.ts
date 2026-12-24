import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { toast } from 'sonner'
import { api } from '../../api/client'
import { qk } from '../../api/queryKeys'
import { useBaseCurrency } from '../../hooks/useFmt'
import {
  EMPTY_MANUAL_LINE, confirmPayload, headerPayload, linePayload, lineToDraft, readError, receiptToHeaderDraft,
} from './helpers'
import type { LineDraft, Receipt, ReceiptLineItem, ReceiptSubcategory } from './types'

function lineDraftsFor(receipt: Receipt): Record<string, LineDraft> {
  return Object.fromEntries(receipt.lineItems.map((item) => [item.id, lineToDraft(item)]))
}

/**
 * Edit state (header, line items, manual line, new-subcategory names) and the
 * save/confirm/delete mutations of the receipt review screen. When the server copy
 * changes (e.g. after adding a line), drafts the user hasn't edited are refreshed
 * from it while edited, unsaved drafts are kept.
 */
export function useReceiptEditor(householdId: string, receipt: Receipt, onDeleted: (receiptId: string) => void) {
  const queryClient = useQueryClient()
  const baseCurrency = useBaseCurrency()
  const receiptId = receipt.id

  const [headerDraft, setHeaderDraft] = useState(() => receiptToHeaderDraft(receipt, baseCurrency))
  const [lineDrafts, setLineDrafts] = useState(() => lineDraftsFor(receipt))
  const [manualLineDraft, setManualLineDraft] = useState<LineDraft>(EMPTY_MANUAL_LINE)
  const [newSubcategoryName, setNewSubcategoryName] = useState<Record<string, string>>({})

  // Edited-but-unsaved drafts. Refs, not state: they only decide what a refetch keeps.
  const headerDirty = useRef(false)
  const dirtyLines = useRef(new Set<string>())

  useEffect(() => {
    if (!headerDirty.current) setHeaderDraft(receiptToHeaderDraft(receipt, baseCurrency))
    setLineDrafts((prev) => {
      const fresh = lineDraftsFor(receipt)
      for (const id of dirtyLines.current) {
        if (fresh[id] && prev[id]) fresh[id] = prev[id]
        else dirtyLines.current.delete(id) // line was removed on the server
      }
      return fresh
    })
  }, [receipt, baseCurrency])

  function updateHeaderDraft(patch: Partial<typeof headerDraft>) {
    headerDirty.current = true
    setHeaderDraft((prev) => ({ ...prev, ...patch }))
  }

  function updateLineDraft(itemId: string, patch: Partial<LineDraft>) {
    dirtyLines.current.add(itemId)
    // A line someone has corrected no longer needs review
    const reviewed = patch.categoryId || patch.subcategoryId || patch.amount !== undefined ? { confidence: 'HIGH' as const } : {}
    setLineDrafts((prev) => ({ ...prev, [itemId]: { ...prev[itemId], ...reviewed, ...patch } }))
  }

  function invalidateLists() {
    queryClient.invalidateQueries({ queryKey: qk.receipts(householdId) })
    queryClient.invalidateQueries({ queryKey: qk.receiptSummaryAll(householdId) })
  }

  /** Shows what the server saved; no draft is unsaved any more. */
  function acceptServerCopy(updated: Receipt) {
    headerDirty.current = false
    dirtyLines.current.clear()
    queryClient.setQueryData(qk.receipt(householdId, updated.id), updated)
    invalidateLists()
  }

  async function createLineItem() {
    const label = manualLineDraft.label.trim()
    if (!label) throw new Error('Line item name is required')
    if (!manualLineDraft.amount.trim()) throw new Error('Line amount is required')
    return (await api.post<ReceiptLineItem>(`/households/${householdId}/receipts/${receiptId}/line-items`, {
      ...linePayload(manualLineDraft),
      label,
      originalText: manualLineDraft.originalText.trim() || label,
    })).data
  }

  // The header and every edited line in one request, so nothing typed is left behind
  const saveMutation = useMutation({
    mutationFn: async () => {
      const edited = [...dirtyLines.current].filter((id) => lineDrafts[id])
      return (await api.put<Receipt>(`/households/${householdId}/receipts/${receiptId}`, {
        ...headerPayload(headerDraft, baseCurrency),
        lineItems: edited.map((id) => ({ id, ...linePayload(lineDrafts[id]) })),
      })).data
    },
    onSuccess: (updated) => {
      acceptServerCopy(updated)
      toast.success('Receipt saved')
    },
    onError: (err) => toast.error(readError(err, 'Failed to save receipt')),
  })

  const rereadMutation = useMutation({
    mutationFn: async () => (await api.post<Receipt>(`/households/${householdId}/receipts/${receiptId}/reread`)).data,
    onSuccess: (updated) => {
      acceptServerCopy(updated)
      toast.success('Receipt read again')
    },
    onError: (err) => toast.error(readError(err, 'Failed to read the receipt again')),
  })

  const createLineMutation = useMutation({
    mutationFn: createLineItem,
    onSuccess: () => {
      setManualLineDraft(EMPTY_MANUAL_LINE)
      queryClient.invalidateQueries({ queryKey: qk.receipt(householdId, receiptId) })
      invalidateLists()
      toast.success('Line item added')
    },
    onError: (err) => toast.error(readError(err, 'Failed to add line item')),
  })

  const createSubcategoryMutation = useMutation({
    mutationFn: async ({ itemId, categoryId, name }: { itemId: string; categoryId: string; name: string }) => ({
      itemId,
      subcategory: (await api.post<ReceiptSubcategory>(`/categories/${categoryId}/subcategories`, { householdId, name })).data,
    }),
    onSuccess: ({ itemId, subcategory }) => {
      queryClient.invalidateQueries({ queryKey: qk.receiptSubcategories(householdId) })
      updateLineDraft(itemId, { subcategoryId: subcategory.id })
      setNewSubcategoryName((prev) => ({ ...prev, [itemId]: '' }))
      toast.success('Subcategory added')
    },
    onError: (err) => toast.error(readError(err, 'Failed to add subcategory')),
  })

  // One request: the API saves the header and every line draft and confirms in
  // a single transaction, so a failure leaves the receipt untouched.
  const confirmMutation = useMutation({
    mutationFn: async () => (await api.post<Receipt>(
      `/households/${householdId}/receipts/${receiptId}/confirm`,
      confirmPayload(receipt, headerDraft, lineDrafts, baseCurrency),
    )).data,
    onSuccess: (confirmed) => {
      acceptServerCopy(confirmed)
      toast.success('Receipt confirmed')
    },
    onError: (err) => {
      toast.error(readError(err, 'Failed to confirm receipt'))
      // RECEIPT_ALREADY_CONFIRMED (e.g. confirmed in another tab): reload so the
      // screen shows the confirmed state and hides Confirm.
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        queryClient.invalidateQueries({ queryKey: qk.receipt(householdId, receiptId) })
        invalidateLists()
      }
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/households/${householdId}/receipts/${id}`),
    onSuccess: (_res, id) => {
      onDeleted(id)
      invalidateLists()
      toast.success('Receipt deleted')
    },
    onError: (err) => toast.error(readError(err, 'Failed to delete receipt')),
  })

  function addSubcategory(itemId: string, categoryId: string) {
    const name = (newSubcategoryName[itemId] ?? '').trim()
    if (!name) return
    createSubcategoryMutation.mutate({ itemId, categoryId, name })
  }

  return {
    headerDraft, updateHeaderDraft,
    lineDrafts, updateLineDraft,
    manualLineDraft, setManualLineDraft,
    newSubcategoryName, setNewSubcategoryName, addSubcategory,
    saveMutation, rereadMutation, createLineMutation, confirmMutation, deleteMutation,
  }
}
