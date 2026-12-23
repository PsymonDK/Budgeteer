import { describe, it, expect } from 'vitest'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { compact, createBudgeteerMcpServer, type ApiGet } from './mcpServer'

/** Calls one tool over the protocol, with the API's answers given per path. */
async function call(name: string, args: Record<string, unknown>, answers: Record<string, unknown>) {
  const requested: string[] = []
  const get: ApiGet = async (path) => {
    requested.push(path)
    return path in answers ? { status: 200, body: answers[path] } : { status: 403, body: { error: 'Forbidden' } }
  }
  const handler = createMcpHandler(() => createBudgeteerMcpServer({ get, userId: 'me', version: '1' }))
  const res = await handler.fetch(new Request('http://x/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }))
  const text = await res.text()
  const message = JSON.parse(text.startsWith('{') ? text : /^data: (.+)$/m.exec(text)![1])
  return { requested, isError: message.result.isError === true, text: message.result.content[0].text as string }
}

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
