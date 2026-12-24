// Changes by an AI agent to a tax card, or a payslip that also becomes the tax card or the salary.
// One such change touches several records, so what it does is found by doing it in a transaction
// that is rolled back. Saving does the same thing again, and only keeps it when nothing differs.
import { Prisma, type AgentChangeAction } from '@prisma/client'
import { createHash } from 'crypto'
import { prisma, type PrismaTx } from '../lib/prisma'
import { payDifference, snapshot, type PayRecord, type PayRecordKind, type Snapshot } from '../lib/agentChanges'
import { createTaxCard, CreateTaxCardSchema, recalculateSalaryDeductions, restoreTaxCard, trashTaxCard, updateTaxCard, UpdateTaxCardSchema } from './jobs'
import { savePayslip, SavePayslipSchema } from './payslips'

interface PayJob { id: string; country: string; startDate: Date; endDate: Date | null }

export interface PayChange {
  kind: 'TAX_CARD' | 'PAY_SETUP'
  action: AgentChangeAction
  recordId: string | null
  /** The request body of the app's own route */
  body: unknown
}

export interface PayResult { recordId: string; before: PayRecord[]; after: PayRecord[]; state: string }

/** Everything a job pays, trashed records left out. */
async function payState(tx: PrismaTx, jobId: string): Promise<PayRecord[]> {
  const where = { where: { jobId }, orderBy: { id: 'asc' } } as const
  const rows: [PayRecordKind, { id: string }[]][] = [
    ['PAYSLIP', await tx.monthlyIncomeOverride.findMany(where)],
    ['TAX_CARD', await tx.taxCardSettings.findMany(where)],
    ['SALARY', await tx.salaryRecord.findMany(where)],
    ['BONUS', await tx.bonus.findMany(where)],
  ]
  return rows.flatMap(([kind, records]) => records.map((r) => ({ kind, id: r.id, values: snapshot(kind, { ...r }) })))
}

const fingerprint = (state: PayRecord[]) => createHash('sha256').update(JSON.stringify(state)).digest('hex')

/** Makes the change, and tells which records it changed. */
export async function applyPayChange(tx: PrismaTx, job: PayJob, { kind, action, recordId, body }: PayChange, userId: string): Promise<PayResult> {
  const start = await payState(tx, job.id)
  let id = recordId
  if (kind === 'PAY_SETUP') id = (await savePayslip(tx, job, SavePayslipSchema.parse(body))).id
  else if (action === 'ADD') id = (await createTaxCard(tx, job, CreateTaxCardSchema.parse(body))).id
  else if (action === 'UPDATE') await updateTaxCard(tx, job, id!, UpdateTaxCardSchema.parse(body))
  else if (action === 'RESTORE') await restoreTaxCard(tx, job, id!)
  else await trashTaxCard(tx, job, id!, userId)
  const end = await payState(tx, job.id)
  return { recordId: id!, ...payDifference(start, end), state: fingerprint(end) }
}

class RolledBack extends Error {
  constructor(readonly result: PayResult) { super('Rolled back') }
}

/** What the change would do. Nothing is kept. `newJob` is a job that isn't saved yet. */
export async function previewPayChange(job: PayJob, newJob: Prisma.JobUncheckedCreateInput | null, change: PayChange, userId: string): Promise<PayResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      if (newJob) await tx.job.create({ data: newJob })
      const result = await applyPayChange(tx, job, change, userId)
      const existed = (id: string | null) => result.before.some((r) => r.id === id)
      throw new RolledBack({ ...result, after: result.after.map((r) => (existed(r.id) ? r : { ...r, id: null })) })
    })
  } catch (err) {
    if (err instanceof RolledBack) return err.result
    throw err
  }
}

type Restore = (tx: PrismaTx, kind: PayRecordKind, id: string, values: Snapshot) => Promise<void>
type Write = (tx: PrismaTx, kind: PayRecordKind, id: string, data: Record<string, unknown>) => Promise<unknown>

/** Puts back every record the change touched. */
export async function undoPayChange(
  tx: PrismaTx, job: PayJob, change: { before: PayRecord[]; after: PayRecord[]; state: string }, userId: string, { restore, write }: { restore: Restore; write: Write },
): Promise<void> {
  const sinceThen = fingerprint(await payState(tx, job.id)) !== change.state
  for (const { kind, id } of change.after) {
    if (!change.before.some((r) => r.id === id)) await write(tx, kind, id!, { deletedAt: new Date(), deletedByUserId: userId })
  }
  for (const { kind, id, values } of change.before) {
    await restore(tx, kind, id!, values)
    await write(tx, kind, id!, { deletedAt: null, deletedByUserId: null })
  }
  // Pay that was added or changed since may be calculated from the tax card that is gone now
  if (sinceThen) await recalculateSalaryDeductions(job.id, job.country, tx)
}
