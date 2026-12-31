import { useState, useMemo } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '../../api/client'
import { qk } from '../../api/queryKeys'
import { useBudgetYears, useUserMe, useHouseholdDetail, useReceiptSummary } from '../../api/queries'
import { useAuth } from '../../contexts/AuthContext'
import { PageLoader } from '../../components/LoadingSpinner'
import { MonthItemsPanel } from '../../components/MonthItemsPanel'
import { useFmt, useBaseCurrency } from '../../hooks/useFmt'
import { useTransfers, type BudgetTransfer } from '../../hooks/useTransfers'
import { useTransferBreakdown } from '../../hooks/useTransferBreakdown'
import { YEARS_AHEAD } from '../../lib/budgetYear'
import { getApiError } from '../../lib/apiError'
import { toLocalISODate, startOfLocalMonthISO } from '../../lib/dates'
import { buildIncomeSankey, buildReceiptSankey } from './sankey'
import { MonthHero } from './MonthHero'
import { ReceiptFlowSection } from './ReceiptFlowSection'
import { MemberObligations } from './MemberObligations'
import { AffordabilityCalculator, SavingsRateHistory } from './SavingsSections'
import { AccountBreakdown, CategoryBreakdown, ExpenseList } from './ExpenseBreakdown'
import { MarkPaidDialog, TransferByAccount, TransferHistory } from './Transfers'
import type { DashboardSummary, SavingsHistoryRow } from './types'
import type { ReceiptSummaryPeriod } from '../../api/types'
import { Page } from '../../components/Page'
import { Widget, WidgetGrid } from '../../components/WidgetGrid'
import { NextChangeLink } from './NextChangeLink'
import { YearNote, YearPicker, type YearPick } from './YearPicker'
import { CalendarPlus, TriangleAlert, X } from 'lucide-react'

interface ReceiptRange { period: ReceiptSummaryPeriod; start: string; end: string }

export function DashboardPage() {
  const { id: householdId } = useParams<{ id: string }>()
  const { user: me } = useAuth()
  const { data: profile } = useUserMe()
  const fmt = useFmt()
  const baseCurrency = useBaseCurrency()

  // The shown budget year: the active one unless another is picked (kept in the URL, so opening
  // the dashboard from the menu always starts at the active year)
  const [searchParams, setSearchParams] = useSearchParams()
  const { data: budgetYears = [] } = useBudgetYears(householdId)
  const pickedYearId = searchParams.get('budgetYearId')
  const thisYear = new Date().getFullYear()
  // A future year without a budget is picked by number, and projected from the current budget
  const yearParam = Number(searchParams.get('year'))
  const projectedYear = !pickedYearId && Number.isInteger(yearParam) && yearParam > thisYear && yearParam <= thisYear + YEARS_AHEAD ? yearParam : null

  // DASH-002: monthly vs actual charge toggle
  const [expenseView, setExpenseView] = useState<'monthly' | 'actual'>('monthly')

  // DASH-003: dismissed warning keys
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  // SAV-003: affordability slider (extra monthly savings)
  const [extraSavings, setExtraSavings] = useState(0)
  const [receiptRange, setReceiptRange] = useState<ReceiptRange | null>(null)

  // Budget transfer state
  const [markPaidTransfer, setMarkPaidTransfer] = useState<BudgetTransfer | null>(null)
  const [markPaidAmount, setMarkPaidAmount] = useState('')
  const [markPaidLoading, setMarkPaidLoading] = useState(false)
  const [historyCollapsed, setHistoryCollapsed] = useState(false)

  const { data: household } = useHouseholdDetail(householdId)

  const { data: savingsHistory = [] } = useQuery<SavingsHistoryRow[]>({
    queryKey: qk.savingsHistory(householdId),
    queryFn: async () => (await api.get<SavingsHistoryRow[]>(`/households/${householdId}/savings-history`)).data,
    enabled: !!householdId,
  })

  const { data: summary, isLoading, isLoadingError } = useQuery<DashboardSummary>({
    queryKey: pickedYearId ? qk.dashboardForYear(householdId, pickedYearId)
      : projectedYear ? qk.dashboardProjected(householdId, projectedYear)
      : qk.dashboard(householdId),
    queryFn: async () =>
      (await api.get<DashboardSummary>(`/households/${householdId}/summary`, {
        params: { budgetYearId: pickedYearId ?? undefined, year: projectedYear ?? undefined },
      })).data,
    enabled: !!householdId,
  })

  const shownYear = budgetYears.find((y) => y.id === (pickedYearId ?? summary?.budgetYear?.id))
  const basedOn = summary?.basedOn ?? null
  // The running budget has a transfer due and payments to tick off; other years show average months
  const isRunning = summary?.budgetYear?.status === 'ACTIVE'
  const isPlan = summary?.budgetYear?.status === 'FUTURE' || summary?.budgetYear?.status === 'SIMULATION'

  // Receipts follow the shown year: this month, or the whole of a past year
  const { period: receiptPeriod, start: receiptStartDate, end: receiptEndDate } = receiptRange ?? (
    shownYear && shownYear.year < thisYear
      ? { period: 'custom' as const, start: `${shownYear.year}-01-01`, end: `${shownYear.year}-12-31` }
      : { period: 'currentMonth' as const, start: startOfLocalMonthISO(), end: toLocalISODate() }
  )
  const updateReceiptRange = (change: Partial<ReceiptRange>) =>
    setReceiptRange({ period: receiptPeriod, start: receiptStartDate, end: receiptEndDate, ...change })

  function pickYear(pick: YearPick) {
    setSearchParams(pick === null ? {} : 'year' in pick ? { year: String(pick.year) } : { budgetYearId: pick.budgetYearId })
    setReceiptRange(null)
    setExtraSavings(0)
    setDismissed(new Set())
  }

  const receiptCustomRangeValid = receiptPeriod !== 'custom' || Boolean(receiptStartDate && receiptEndDate && receiptStartDate <= receiptEndDate)

  const { data: receiptSummary } = useReceiptSummary(householdId, receiptPeriod, receiptStartDate, receiptEndDate, { enabled: receiptCustomRangeValid })

  const queryClient = useQueryClient()
  const { data: transfers = [] } = useTransfers(summary?.budgetYear?.id ?? undefined)
  const { data: transferBreakdown } = useTransferBreakdown(
    basedOn?.id ?? summary?.budgetYear?.id ?? undefined,
    basedOn ? summary?.budgetYear?.year : undefined,
  )

  const memberBreakdownMap = useMemo(
    () => new Map(transferBreakdown?.byMember.map((m) => [m.userId, m]) ?? []),
    [transferBreakdown],
  )

  // Next pending transfer — the earliest PENDING entry, which may be this month or a future month.
  const nextPending = [...transfers]
    .filter((t) => t.status === 'PENDING')
    .sort((a, b) => a.year !== b.year ? a.year - b.year : a.month - b.month)[0] ?? null

  // This calendar month's transfer, shown when the transfer is automatic (a standing order)
  const today = new Date()
  const currentTransfer = transfers.find((t) => t.year === today.getFullYear() && t.month === today.getMonth() + 1) ?? nextPending

  function openMarkPaid(transfer: BudgetTransfer) {
    setMarkPaidTransfer(transfer)
    setMarkPaidAmount(transfer.calculatedAmount)
  }

  async function handleMarkPaid() {
    if (!markPaidTransfer || !summary?.budgetYear) return
    setMarkPaidLoading(true)
    try {
      await api.patch(
        `/budget-years/${summary.budgetYear.id}/transfers/${markPaidTransfer.id}/mark-paid`,
        { actualAmount: parseFloat(markPaidAmount) },
      )
      queryClient.invalidateQueries({ queryKey: qk.transfers(summary.budgetYear.id) })
      queryClient.invalidateQueries({ queryKey: qk.reminders() })
      setMarkPaidTransfer(null)
    } catch (err) {
      toast.error(getApiError(err, 'Failed to mark transfer as paid'))
    } finally {
      setMarkPaidLoading(false)
    }
  }

  async function handleRevert(transfer: BudgetTransfer) {
    if (!summary?.budgetYear) return
    try {
      await api.patch(
        `/budget-years/${summary.budgetYear.id}/transfers/${transfer.id}/mark-pending`,
      )
      queryClient.invalidateQueries({ queryKey: qk.transfers(summary.budgetYear.id) })
      queryClient.invalidateQueries({ queryKey: qk.reminders() })
    } catch (err) {
      toast.error(getApiError(err, 'Failed to revert transfer'))
    }
  }

  function dismiss(key: string) {
    setDismissed((prev) => new Set([...prev, key]))
  }

  // ── Derived values ─────────────────────────────────────────────────────────

  const income = parseFloat(summary?.income.totalMonthly ?? '0')
  const expenses = parseFloat(summary?.expenses.totalMonthly ?? '0')
  const savings = parseFloat(summary?.savings.totalMonthly ?? '0')
  const surplus = parseFloat(summary?.surplus ?? '0')

  // SAV-003: adjusted surplus after extra savings slider
  const adjustedSurplus = useMemo(() => surplus - extraSavings, [surplus, extraSavings])
  const sliderMax = useMemo(() => Math.max(Math.ceil(surplus / 100) * 100, 500), [surplus])

  // VIZ-001: income flow Sankey data
  const sankeyData = useMemo(() => buildIncomeSankey(summary), [summary])

  const receiptSankeyData = useMemo(
    () => buildReceiptSankey(receiptSummary, receiptCustomRangeValid),
    [receiptCustomRangeValid, receiptSummary],
  )

  const warnings = summary?.warnings
  const activeWarnings: { key: string; message: string }[] = []
  // Profile → Budget warnings
  const wants = profile?.preferences
  if (warnings?.expensesExceedIncome && (wants?.notifyExpensesExceedIncome ?? true)) activeWarnings.push({ key: 'expensesExceedIncome', message: 'Expenses exceed income — review your budget.' })
  if (warnings?.noSavings && (wants?.notifyNoSavings ?? true)) activeWarnings.push({ key: 'noSavings', message: 'No savings entries for this budget year.' })
  if (warnings?.unnamedSimulations) activeWarnings.push({ key: 'unnamedSimulations', message: 'You have unnamed budget simulations.' })

  const missingYear = summary?.missingBudgetYear ?? null
  const createYearLink = (
    <Link to={`/households/${householdId}/budget-years`} className="text-amber-400 hover:text-amber-300 text-sm underline underline-offset-2">
      Go to Budget years
    </Link>
  )

  // January to March: what's left to mark paid from last year's budget
  const previousYearPanel = summary?.previousYearOpen && (
    <MonthItemsPanel
      budgetYearId={summary.previousYearOpen.id}
      title={`Still open from ${summary.previousYearOpen.year}`}
      fmt={fmt}
    />
  )

  const visibleWarnings = activeWarnings.filter((w) => !dismissed.has(w.key))

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <Page template="dashboard">

      <YearPicker years={budgetYears} shown={shownYear} projectedYear={shownYear ? null : projectedYear} onPick={pickYear} />

      <h1 className="font-display text-3xl leading-tight mb-1">{household?.name ?? '…'}</h1>
      <p className="text-gray-400 text-sm mb-6">Dashboard</p>

      {summary?.budgetYear && <YearNote householdId={householdId} year={summary.budgetYear} basedOn={basedOn} allocationsFrom={summary.allocationsFrom} />}
      {isRunning && <NextChangeLink householdId={householdId} />}

      {/* DASH-003: Warning banners */}
      {visibleWarnings.length > 0 && (
        <div className="space-y-2 mb-6">
          {visibleWarnings.map((w) => (
            <div
              key={w.key}
              className="flex items-center justify-between gap-3 bg-orange-950/60 border border-orange-800/60 text-orange-200 px-4 py-3 rounded-md text-sm"
            >
              <span className="flex items-center gap-2"><TriangleAlert size={16} className="shrink-0 text-orange-400" aria-hidden="true" />{w.message}</span>
              <button
                onClick={() => dismiss(w.key)}
                aria-label="Dismiss"
                className="p-1 -m-1 text-orange-400 hover:text-orange-200 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Next year's budget doesn't exist yet (December) */}
      {summary?.budgetYear && missingYear && !dismissed.has('missingYear') && (
        <div className="flex items-center justify-between gap-3 bg-gray-900 border border-gray-800 px-4 py-3 rounded-md text-sm text-gray-200 mb-6">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <CalendarPlus size={16} className="shrink-0 text-amber-400" aria-hidden="true" />
            There is no budget for {missingYear} yet. Copy this year's to keep the dashboard going after New Year.
            {createYearLink}
          </span>
          <button onClick={() => dismiss('missingYear')} aria-label="Dismiss" className="p-1 -m-1 text-gray-400 hover:text-gray-200 transition-colors">
            <X size={16} />
          </button>
        </div>
      )}

      {isLoadingError ? null : isLoading ? (
        <PageLoader />
      ) : !summary?.budgetYear ? (
        <>
          <div className="text-center py-20 text-gray-400">
            {missingYear ? (
              <>
                <p className="mb-2">There is no budget for {missingYear} yet. Copy last year's or start a new one.</p>
                {createYearLink}
              </>
            ) : (
              <>
                <p className="mb-2">No active budget year for this household.</p>
                <Link to={`/households/${householdId}/expenses`} className="text-amber-400 hover:text-amber-300 text-sm">
                  Set up expenses to create a budget year →
                </Link>
              </>
            )}
          </div>
          {previousYearPanel}
        </>
      ) : (
        <>
          {/* Spans per column count (2 / 3 / 4 / 6). Order matters: the grid fills gaps with later, smaller tiles. */}
          <WidgetGrid>
            {/* The month: surplus and income split, the transfer due, and the income flow */}
            <Widget span={{ 2: 2, 3: 3, 4: 4, 6: 4 }}>
              <MonthHero
                year={summary.budgetYear.year}
                income={income}
                expenses={expenses}
                savings={savings}
                surplus={surplus}
                incomeSplit={summary.incomeSplit}
                incomeFlow={sankeyData}
                nextPending={nextPending}
                transferPaymentMethod={household?.transferPaymentMethod ?? 'MANUAL'}
                transferDueDay={household?.transferDueDay ?? 1}
                currentTransfer={currentTransfer}
                isRunning={isRunning}
                averageTransfer={transferBreakdown?.monthlyTotal}
                myShare={me ? memberBreakdownMap.get(me.id)?.transferShare ?? null : null}
                onMarkPaid={openMarkPaid}
                baseCurrency={baseCurrency}
                fmt={fmt}
              />
            </Widget>

            {/* HH-005: Member expense splits */}
            {summary.memberSplits.length > 0 && (
              <Widget span={{ 2: 2, 3: 3, 4: 2, 6: 3 }}>
                <MemberObligations
                  memberSplits={summary.memberSplits}
                  meId={me?.id}
                  memberBreakdownMap={memberBreakdownMap}
                  fmt={fmt}
                />
              </Widget>
            )}

            {previousYearPanel && <Widget span={{ 2: 2, 3: 3, 4: 2, 6: 3 }}>{previousYearPanel}</Widget>}

            {/* Pay/No-pay: per-item paid checklist for the month */}
            {!isPlan && summary.budgetYear.id && (
              <Widget span={{ 2: 2, 3: 3, 4: 2, 6: 3 }}>
                <MonthItemsPanel key={summary.budgetYear.id} budgetYearId={summary.budgetYear.id} title={isRunning ? undefined : 'Paid by hand'} fmt={fmt} />
              </Widget>
            )}

            <Widget span={{ 2: 2, 3: 2, 4: 2, 6: 3 }}>
              <ExpenseList
                summary={summary}
                expenses={expenses}
                expenseView={expenseView}
                setExpenseView={setExpenseView}
                expensesPath={`/households/${householdId}/expenses?budgetYearId=${basedOn?.id ?? summary.budgetYear.id}`}
                fmt={fmt}
              />
            </Widget>
            <Widget span={{ 2: 1, 3: 1, 4: 1, 6: 2 }}>
              <CategoryBreakdown summary={summary} expenses={expenses} fmt={fmt} />
            </Widget>
            <Widget span={{ 2: 1, 3: 1, 4: 1, 6: 1 }}>
              <AccountBreakdown summary={summary} expenses={expenses} fmt={fmt} />
            </Widget>

            {/* SAV-002: Savings rate history */}
            <Widget span={{ 2: 1, 3: 1, 4: 2, 6: 2 }}>
              <SavingsRateHistory savingsHistory={savingsHistory} />
            </Widget>

            {/* SAV-003: Affordability calculator */}
            {surplus > 0 && (
              <Widget span={{ 2: 1, 3: 1, 4: 2, 6: 2 }}>
                <AffordabilityCalculator
                  extraSavings={extraSavings}
                  setExtraSavings={setExtraSavings}
                  sliderMax={sliderMax}
                  adjustedSurplus={adjustedSurplus}
                  savings={savings}
                  income={income}
                  fmt={fmt}
                />
              </Widget>
            )}

            {summary.budgetYear.status !== 'FUTURE' && (
              <Widget span={{ 2: 2, 3: 3, 4: 2, 6: 3 }}>
                <ReceiptFlowSection
                  receiptSummary={receiptSummary}
                  receiptSankeyData={receiptSankeyData}
                  receiptPeriod={receiptPeriod}
                  setReceiptPeriod={(period) => updateReceiptRange({ period })}
                  receiptStartDate={receiptStartDate}
                  setReceiptStartDate={(start) => updateReceiptRange({ start })}
                  receiptEndDate={receiptEndDate}
                  setReceiptEndDate={(end) => updateReceiptRange({ end })}
                  receiptCustomRangeValid={receiptCustomRangeValid}
                  baseCurrency={baseCurrency}
                  fmt={fmt}
                />
              </Widget>
            )}

            {/* Transfer history */}
            {!(isPlan && transfers.length === 0) && (
              <Widget span={{ 2: 2, 3: 2, 4: 2, 6: 2 }}>
                <TransferHistory
                  transfers={transfers}
                  readOnly={!summary.budgetYear.paymentsOpen}
                  collapsed={historyCollapsed}
                  onToggleCollapsed={() => setHistoryCollapsed((c) => !c)}
                  onMarkPaid={openMarkPaid}
                  onRevert={handleRevert}
                  fmt={fmt}
                />
              </Widget>
            )}

            {/* Transfer breakdown by account */}
            <Widget span={{ 2: 2, 3: 1, 4: 2, 6: 1 }}>
              <TransferByAccount breakdown={transferBreakdown} fmt={fmt} />
            </Widget>
          </WidgetGrid>

          {/* Mark as Paid modal */}
          {markPaidTransfer && (
            <MarkPaidDialog
              transfer={markPaidTransfer}
              amount={markPaidAmount}
              setAmount={setMarkPaidAmount}
              loading={markPaidLoading}
              onConfirm={handleMarkPaid}
              onClose={() => setMarkPaidTransfer(null)}
            />
          )}

        </>
      )}
    </Page>
  )
}
