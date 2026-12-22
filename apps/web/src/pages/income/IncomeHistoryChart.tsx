import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ComposedChart, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer,
} from 'recharts'
import { api } from '../../api/client'
import { qk } from '../../api/queryKeys'
import { ENTITY, axisAmount, chartChrome, legendInOrder } from '../../lib/charts'
import { toLocalISOMonth } from '../../lib/dates'
import { segmentGroupPlain, segmentBtnSolid } from '../../lib/styles'
import type { Granularity, HistoryBucket } from './types'

interface IncomeHistoryChartProps {
  targetUserId: string | null | undefined
  fmt: (v: number | string) => string
}

/** Income history section: period/granularity controls and the server-aggregated chart. */
export function IncomeHistoryChart({ targetUserId, fmt }: IncomeHistoryChartProps) {
  const [histFrom, setHistFrom] = useState(() => {
    const d = new Date(); d.setFullYear(d.getFullYear() - 1); return toLocalISOMonth(d)
  })
  const [histTo, setHistTo] = useState(() => toLocalISOMonth())
  const [granularity, setGranularity] = useState<Granularity>('monthly')
  const [showGross, setShowGross] = useState(true)

  const { data: historyData } = useQuery<{ buckets: HistoryBucket[] }>({
    queryKey: qk.incomeHistory(targetUserId, histFrom, histTo, granularity),
    queryFn: async () =>
      (await api.get(`/users/${targetUserId}/income/history`, { params: { from: histFrom, to: histTo, granularity } })).data,
    enabled: !!targetUserId,
  })

  const chartData = (historyData?.buckets ?? []).map((b) => ({
    period: b.period,
    net: parseFloat(b.net.toFixed(2)),
    gross: parseFloat(b.gross.toFixed(2)),
    bonuses: parseFloat(b.bonuses.reduce((s, x) => s + (showGross ? x.gross : x.net), 0).toFixed(2)),
  }))

  return (
    <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-base font-semibold">Income History</h2>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="income-history-chart-from" className="text-xs text-gray-400">From</label>
            <input id="income-history-chart-from" type="month" value={histFrom} onChange={(e) => setHistFrom(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-amber-400" />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="income-history-chart-to" className="text-xs text-gray-400">To</label>
            <input id="income-history-chart-to" type="month" value={histTo} onChange={(e) => setHistTo(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-amber-400" />
          </div>
          <div className={segmentGroupPlain}>
            {(['monthly', 'quarterly', 'yearly'] as Granularity[]).map((g) => (
              <button key={g} onClick={() => setGranularity(g)}
                className={segmentBtnSolid(granularity === g)}>
                {g.charAt(0).toUpperCase() + g.slice(1)}
              </button>
            ))}
          </div>
          <div className={segmentGroupPlain}>
            <button onClick={() => setShowGross(false)}
              className={segmentBtnSolid(!showGross)}>Net</button>
            <button onClick={() => setShowGross(true)}
              className={segmentBtnSolid(showGross)}>Gross</button>
          </div>
        </div>
      </div>

      {chartData.length === 0 ? (
        <div className="h-48 flex items-center justify-center text-gray-500 text-sm">No data for selected period</div>
      ) : (
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={chartData} margin={{ top: 5, right: 10, left: 10, bottom: 5 }}>
            <CartesianGrid {...chartChrome.grid} />
            <XAxis dataKey="period" tick={chartChrome.tick} />
            <YAxis tick={chartChrome.tick} tickFormatter={axisAmount} />
            <Tooltip
              contentStyle={chartChrome.tooltip.contentStyle}
              labelStyle={chartChrome.tooltip.labelStyle}
              itemStyle={chartChrome.tooltip.itemStyle}
              formatter={(value) => fmt(Number(value))}
            />
            <Legend wrapperStyle={chartChrome.legend} itemSorter={legendInOrder(['bonuses', 'gross', 'net'])} />
            <Bar isAnimationActive={false} dataKey="bonuses" name="Bonuses" fill={ENTITY.bonuses} opacity={0.7} radius={[3, 3, 0, 0]} />
            <Line isAnimationActive={false} type="monotone" dataKey={showGross ? 'gross' : 'net'} name={showGross ? 'Gross income' : 'Net income'} stroke={ENTITY.income} strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </section>
  )
}
