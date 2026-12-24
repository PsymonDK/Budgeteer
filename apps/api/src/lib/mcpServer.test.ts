import { describe, it, expect } from 'vitest'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { compact, createBudgeteerMcpServer, type ApiCall } from './mcpServer'

async function send(method: string, params: object, api: ApiCall, canWrite: boolean) {
  const handler = createMcpHandler(() => createBudgeteerMcpServer({ api, userId: 'me', version: '1', address: 'http://box:7272/api', canWrite }))
  const res = await handler.fetch(new Request('http://x/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }))
  const text = await res.text()
  return JSON.parse(text.startsWith('{') ? text : /^data: (.+)$/m.exec(text)![1]).result
}

/** Calls one tool over the protocol, with the API's answers given per path. */
async function call(name: string, args: Record<string, unknown>, answers: Record<string, unknown>, canWrite = false) {
  const requested: string[] = []
  const sent: unknown[] = []
  const api: ApiCall = async (_method, path, body) => {
    requested.push(path)
    if (body) sent.push(body)
    return path in answers ? { status: 200, body: answers[path] } : { status: 403, body: { error: 'Forbidden' } }
  }
  const result = await send('tools/call', { name, arguments: args }, api, canWrite)
  return { requested, sent, isError: result.isError === true, text: result.content[0].text as string }
}

const toolNames = async (canWrite: boolean) =>
  ((await send('tools/list', {}, async () => ({ status: 200, body: null }), canWrite)).tools as { name: string }[]).map((t) => t.name)

const home = { id: 'h1', name: 'Home', members: [] }
const years = [{ id: 'y27', year: 2027, status: 'FUTURE' }, { id: 'y26', year: 2026, status: 'ACTIVE' }]

describe('compact', () => {
  it('drops nulls, email addresses and display details at any depth, and keeps zero and false', () => {
    expect(compact([{ id: 'a', email: 'x@example.com', note: null, category: { name: 'Food', icon: 'pizza' }, amount: 0, ok: false }]))
      .toEqual([{ id: 'a', category: { name: 'Food' }, amount: 0, ok: false }])
  })
})

describe('MCP tools', () => {
  it('uses the only household and its active budget year by default', async () => {
    const r = await call('list_expenses', {}, {
      '/households': [home],
      '/households/h1/budget-years': years,
      '/budget-years/y26/expenses': [{ label: 'Rent' }],
    })
    expect(r.isError).toBe(false)
    expect(JSON.parse(r.text)).toEqual([{ label: 'Rent' }])
  })

  it('asks which household when there are several', async () => {
    const r = await call('get_dashboard', {}, { '/households': [home, { ...home, id: 'h2', name: 'Cabin' }] })
    expect(r.isError).toBe(true)
    expect(r.text).toContain('Cabin (h2)')
  })

  it("passes on the API's refusal", async () => {
    const r = await call('list_savings', { budgetYearId: 'other' }, {})
    expect(r).toMatchObject({ isError: true, text: 'Forbidden' })
  })

  it('keeps ids inside their path segment', async () => {
    const r = await call('list_savings', { budgetYearId: '../users/me?x=' }, {})
    expect(r.requested).toEqual(['/budget-years/..%2Fusers%2Fme%3Fx%3D/savings'])
  })

  it('leaves single expenses out of the dashboard', async () => {
    const r = await call('get_dashboard', { householdId: 'h1', year: 2027 }, {
      '/households/h1/summary?year=2027': { surplus: '10.00', expenses: { totalMonthly: '5.00', items: [{ label: 'Rent' }] } },
    })
    expect(JSON.parse(r.text)).toEqual({ surplus: '10.00', expenses: { totalMonthly: '5.00' } })
  })
})

describe('MCP tools that make changes', () => {
  it('are only there for a token that may make changes', async () => {
    const readOnly = await toolNames(false)
    expect(readOnly.filter((n) => /^(prepare|save|undo)/.test(n))).toEqual([])
    expect(await toolNames(true)).toEqual(expect.arrayContaining([...readOnly, 'prepare_payslip', 'save_changes', 'undo_change']))
  })

  it('prepares a new expense in the active budget year without saving it', async () => {
    const r = await call('prepare_expense', { label: 'Internet', amount: 299, frequency: 'MONTHLY', categoryId: 'c1' }, {
      '/households': [home],
      '/households/h1/budget-years': years,
      '/users/me/agent-changes': { id: 'x1', warnings: [] },
    }, true)
    expect(r.sent).toEqual([{ kind: 'EXPENSE', label: 'Internet', amount: 299, frequency: 'MONTHLY', categoryId: 'c1', budgetYearId: 'y26' }])
    expect(JSON.parse(r.text)).toMatchObject({ id: 'x1', saved: false })
  })

  it('leaves an existing expense in its own budget year', async () => {
    const r = await call('prepare_expense', { id: 'e1', amount: 349 }, { '/users/me/agent-changes': { id: 'x1' } }, true)
    expect(r.sent).toEqual([{ kind: 'EXPENSE', id: 'e1', amount: 349 }])
  })

  it('reports each change it saves, also when another fails', async () => {
    const r = await call('save_changes', { changeIds: ['x1', 'x2'] }, { '/users/me/agent-changes/x2/save': { id: 'x2', title: 'Internet' } }, true)
    expect(JSON.parse(r.text)).toEqual([{ saved: false, id: 'x1', error: 'Forbidden' }, { saved: true, id: 'x2', title: 'Internet' }])
  })

  it("saves a new job before its income, whatever the order", async () => {
    const saved: string[] = []
    const api: ApiCall = async (_method, path) => {
      const id = path.split('/')[4]
      if (id === 'payslip' && !saved.includes('job')) return { status: 409, body: { error: 'Save the new job first', code: 'JOB_NOT_SAVED' } }
      saved.push(id)
      return { status: 200, body: { id } }
    }
    const result = await send('tools/call', { name: 'save_changes', arguments: { changeIds: ['payslip', 'job'] } }, api, true)
    expect(JSON.parse(result.content[0].text)).toEqual([{ saved: true, id: 'job' }, { saved: true, id: 'payslip' }])
  })
})

describe('add_receipt', () => {
  it('gives an address the agent can reach for one file', async () => {
    const path = '/households/h1/receipts/upload-links'
    const r = await call('add_receipt', {}, { '/households': [home], [path]: { path: '/receipt-uploads/secret', expiresInMinutes: 10 } }, true)
    expect(JSON.parse(r.text)).toMatchObject({ address: 'http://box:7272/api/receipt-uploads/secret', expiresInMinutes: 10 })
    expect(r.requested).toContain(path)
    expect(await toolNames(false)).not.toContain('add_receipt')
  })
})

describe('get_month_overview', () => {
  it('tells whether the payslip is entered and which payments can be marked', async () => {
    const r = await call('get_month_overview', { year: 2026, month: 5 }, {
      '/households': [home],
      '/households/h1/budget-years': [{ id: 's26', year: 2026, status: 'SIMULATION' }, ...years],
      '/users/me/jobs': [{ id: 'j1', name: 'Nurse', employer: 'Clinic' }],
      '/users/me/income/history?from=2026-05&to=2026-05': { buckets: [{ perJob: [{ jobId: 'j1', gross: 100, net: 60 }] }] },
      '/jobs/j1/overrides?year=2026': [{ id: 'o4', month: 4 }],
      '/jobs/j1/bonuses': [{ label: 'May', paymentDate: '2026-05-31T00:00:00.000Z' }, { label: 'June', paymentDate: '2026-06-01T00:00:00.000Z' }],
      '/budget-years/y26/payments?month=5': { items: [{ kind: 'expense', entryId: 'e1', label: 'Rent' }, { kind: 'savings', entryId: 'e1', label: 'Buffer' }], totals: { due: '10.00' } },
      '/budget-years/y26/occurrences?month=5': { items: [{ id: 'p1', kind: 'expense', entryId: 'e1' }], overdue: [{ id: 'p0', kind: 'expense', label: 'Rent', month: 4, dueAmount: '5.00' }], transferPaymentMethod: 'MANUAL' },
      '/budget-years/y26/transfers': [
        { id: 't6', year: 2026, month: 6, calculatedAmount: '100', actualAmount: null, status: 'PENDING' },
        { id: 't5', year: 2026, month: 5, calculatedAmount: '100', actualAmount: '110', status: 'ADJUSTED' },
        { id: 't4', year: 2026, month: 4, calculatedAmount: '90', actualAmount: null, status: 'PENDING' },
        { id: 't3', year: 2026, month: 3, calculatedAmount: '90', actualAmount: '90', status: 'PAID' },
      ],
    })
    expect(JSON.parse(r.text)).toMatchObject({
      period: '2026-05',
      budgetYearId: 'y26',
      income: [{ jobId: 'j1', name: 'Nurse', net: 60, hasPayslip: false, monthsWithPayslip: [4], bonuses: [{ label: 'May' }] }],
      payments: [{ label: 'Rent', paymentId: 'p1' }, { label: 'Buffer' }],
      unpaidFromEarlierMonths: [{ paymentId: 'p0', label: 'Rent', month: 4, amount: '5.00' }],
      transfer: { transferId: 't5', plannedAmount: '100', transferredAmount: '110', isPaid: true, paymentMethod: 'MANUAL' },
      unpaidTransfersFromEarlierMonths: [{ transferId: 't4', month: 4, plannedAmount: '90', isPaid: false }],
    })
    expect(JSON.parse(r.text).payments[1].paymentId).toBeUndefined()
  })
})
