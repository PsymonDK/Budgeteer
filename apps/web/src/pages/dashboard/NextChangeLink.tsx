import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock } from 'lucide-react'
import { api } from '../../api/client'
import { qk } from '../../api/queryKeys'
import { useFmt } from '../../hooks/useFmt'
import { changeLines, MONTH_NAMES } from '../forecast/changes'
import type { NextChange } from '../forecast/types'

/** The next month in which income or an expense changes, with a link to it in the forecast. Renders nothing when none is planned. */
export function NextChangeLink({ householdId }: { householdId: string | undefined }) {
  const fmt = useFmt()
  const { data: next } = useQuery({
    queryKey: qk.nextChange(householdId),
    queryFn: async () => (await api.get<{ nextChange: NextChange | null }>(`/households/${householdId}/next-change`)).data.nextChange,
    enabled: !!householdId,
    meta: { optional: true }, // the dashboard is complete without it
  })
  if (!next) return null

  const lines = changeLines(next, next.month, fmt)
  const isOtherYear = next.year !== new Date().getFullYear()
  return (
    <p className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-400">
      <CalendarClock size={16} className="shrink-0 text-gray-500" aria-hidden="true" />
      <Link to={`/households/${householdId}/forecast?year=${next.year}&month=${next.month}`} className="text-amber-400 hover:text-amber-300">
        Next change: {MONTH_NAMES[next.month - 1]}{isOtherYear && ` ${next.year}`}
      </Link>
      <span>{lines[0].title}{lines.length > 1 && ` and ${lines.length - 1} more`}</span>
    </p>
  )
}
