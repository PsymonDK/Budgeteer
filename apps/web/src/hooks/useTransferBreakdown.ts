import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { qk } from '../api/queryKeys'

export interface AccountBreakdown {
  accountId: string | null
  accountName: string
  accountType: string | null
  monthlyAmount: number
}

export interface MemberBreakdown {
  userId: string
  name: string
  monthlyTotal: number
  byAccount: Omit<AccountBreakdown, 'accountType'>[]
}

export interface TransferBreakdown {
  /** The whole monthly transfer */
  monthlyTotal: number
  byAccount: AccountBreakdown[]
  byMember: MemberBreakdown[]
}

/** `forYear` projects the budget onto a future year that has none of its own. */
export function useTransferBreakdown(budgetYearId: string | undefined, forYear?: number) {
  return useQuery<TransferBreakdown>({
    queryKey: qk.transferBreakdown(budgetYearId, forYear),
    queryFn: async () => (await api.get<TransferBreakdown>(`/budget-years/${budgetYearId}/transfers/breakdown`, { params: { forYear } })).data,
    enabled: !!budgetYearId,
  })
}
