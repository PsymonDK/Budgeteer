// Tests agent access (MCP) end to end: connects to a running Budgeteer with an access token, as an
// AI agent does, and reads, proposes, saves, checks and undoes made-up changes.
//
//   npm run test:agents
//
// It signs in as the demo user Alice, only on this computer, by default on the test copy at
// http://localhost:7373. Expenses and savings go in a simulation and income in a job of its own, so
// nobody's records are touched. All of it is removed afterwards, also when a test fails; if the run
// is killed, the next one starts by removing what was left. See CONTRIBUTING.md for the settings.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { test } from 'node:test'

const TEST_COPY = 'http://localhost:7373/api'
const BASE = (process.env.AGENT_TEST_URL || TEST_COPY).replace(/\/+$/, '')
// Never configurable: a real install has no such user, so a wrong address can't do harm
const USER = 'alice@demo.local'
const OTHER_USER = 'carol@demo.local'
let password = process.env.AGENT_TEST_PASSWORD || 'demo1234'
/** A database made for this run and thrown away after it: also tests in the active budget, and cleans up less. */
const DISPOSABLE = process.env.AGENT_TEST_DISPOSABLE === 'true'
/** The Postgres container, to remove what the app itself never deletes. */
const DB_CONTAINER = process.env.AGENT_TEST_DB_CONTAINER ?? (BASE === TEST_COPY ? 'budgeteer-test-postgres-1' : '')
/** Name of everything the test creates, which is how it is found again. Also used in SQL: no quotes. */
const MARK = 'Automatic agent test'

const READ_TOOLS = [
  'list_households', 'get_dashboard', 'list_expenses', 'list_savings', 'get_my_income',
  'get_monthly_obligations', 'list_payments', 'get_forecast', 'compare_budget_years', 'get_month_overview',
]
const CHANGE_TOOLS = [
  'list_categories_and_accounts', 'prepare_expense', 'prepare_price_change', 'prepare_savings', 'prepare_payslip', 'prepare_salary',
  'prepare_tax_card', 'prepare_bonus', 'prepare_job', 'prepare_income_share', 'prepare_payment', 'prepare_transfer', 'prepare_removal',
  'list_trash', 'prepare_restore', 'add_receipt', 'review_changes', 'save_changes', 'list_recent_changes', 'undo_change',
]

if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(BASE).hostname)) {
  console.error(`Refusing to run against ${new URL(BASE).host}: this test only runs against a copy on this computer.`)
  process.exit(1)
}

// ── Requests ──────────────────────────────────────────────────────────────────

async function send(method, path, token, body, headers = {}) {
  const response = await fetch(BASE + path, {
    method,
    redirect: 'error',
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }), ...headers },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (response.status === 429) throw new Error('Budgeteer is rate limiting: too many requests in a short time. Wait 15 minutes and run it again.')
  return { status: response.status, text, cookies: response.headers.getSetCookie() }
}

/** A request the user's browser would make. Throws unless it succeeds. */
async function app(session, method, path, body) {
  const { status, text } = await send(method, path, session, body)
  assert.ok(status < 400, `${method} ${path} answered ${status}: ${text}`)
  return text ? JSON.parse(text) : null
}

/** The status and error of a request that is expected to be refused. */
async function refusal(token, method, path, body = {}) {
  const { status, text } = await send(method, path, token, body)
  assert.ok(status >= 400, `${method} ${path} was allowed`)
  return { status, ...JSON.parse(text) }
}

async function signIn(email, withPassword) {
  const { status, text, cookies } = await send('POST', '/auth/login', null, { email, password: withPassword })
  if (status !== 200) {
    throw new Error(`Can't sign in as ${email} on ${BASE} (${status}). If the password was changed, pass it in AGENT_TEST_PASSWORD.`)
  }
  const { accessToken, user } = JSON.parse(text)
  const cookie = cookies.find((c) => c.startsWith('budgeteer_refresh='))?.split(';')[0]
  return { session: accessToken, cookie, mustChangePassword: user.mustChangePassword }
}

/** Speaks MCP with a token, as an agent's client does. */
function connect(token) {
  let id = 0
  async function rpc(method, params) {
    const { status, text } = await send('POST', '/mcp', token, { jsonrpc: '2.0', id: ++id, method, params }, { accept: 'application/json, text/event-stream' })
    assert.equal(status, 200, `${method} answered ${status}: ${text}`)
    const message = JSON.parse(text.startsWith('{') ? text : /^data: (.+)$/m.exec(text)[1])
    assert.ok(message.result, `${method}: ${JSON.stringify(message.error)}`)
    return message.result
  }
  const callTool = async (name, args = {}) => {
    const { isError, content } = await rpc('tools/call', { name, arguments: args })
    return { isError: isError === true, text: content[0].text }
  }
  return {
    rpc,
    async call(name, args) {
      const { isError, text } = await callTool(name, args)
      assert.ok(!isError, `${name} failed: ${text}`)
      return JSON.parse(text)
    },
    /** The error a tool answers with. */
    async refused(name, args) {
      const { isError, text } = await callTool(name, args)
      assert.ok(isError, `${name} was accepted: ${text}`)
      return text
    },
  }
}

// ── Cleaning up ───────────────────────────────────────────────────────────────

/** Removes, for good, the rows this test made, its sign-in included. The app keeps jobs, income and the log of agent changes. */
function removeFromDatabase(refreshToken) {
  assert.match(refreshToken, /^[\w.-]*$/)
  const jobs = `(SELECT j.id FROM "Job" j JOIN "User" u ON u.id = j."userId" WHERE j.name = '${MARK}' AND u.email = '${USER}')`
  const sql = `BEGIN;
    ${['Bonus', 'MonthlyIncomeOverride', 'SalaryRecord', 'TaxCardSettings', 'HouseholdIncomeAllocation'].map((t) => `DELETE FROM "${t}" WHERE "jobId" IN ${jobs};`).join('\n')}
    DELETE FROM "Job" WHERE id IN ${jobs};
    DELETE FROM "ApiToken" t USING "User" u WHERE u.id = t."userId" AND u.email = '${USER}' AND t.name = '${MARK}';
    DELETE FROM "RefreshToken" WHERE token = encode(sha256('${refreshToken}'), 'hex');
    COMMIT;`
  const { status, stderr, error } = spawnSync(
    'docker', ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'budgeteer', '-d', 'budgeteer', '-q', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, encoding: 'utf8' },
  )
  if (status !== 0) throw new Error(`Could not clean up in the container ${DB_CONTAINER}: ${error?.message ?? stderr}`)
}

async function cleanUp({ session, cookie }, { signOut }) {
  for (const household of await app(session, 'GET', '/households')) {
    for (const year of await app(session, 'GET', `/households/${household.id}/budget-years`)) {
      if (year.status === 'SIMULATION' && year.simulationName === MARK) await app(session, 'DELETE', `/households/${household.id}/budget-years/${year.id}`)
    }
  }
  for (const token of await app(session, 'GET', '/users/me/api-tokens')) {
    if (token.name === MARK) await app(session, 'DELETE', `/users/me/api-tokens/${token.id}`)
  }
  if (signOut && !DB_CONTAINER) await send('POST', '/auth/logout', null, undefined, { cookie })
  if (DB_CONTAINER) {
    removeFromDatabase(signOut ? decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1)) : '')
  }
}

/** Everything of the user's that the test could have changed, by where it was read. */
async function readState(session) {
  const state = {}
  const read = async (path) => (state[path] = await app(session, 'GET', path))
  const me = await app(session, 'GET', '/users/me')
  for (const { id } of await read('/households')) {
    for (const year of await read(`/households/${id}/budget-years`)) {
      for (const part of ['expenses', 'savings', 'transfers']) await read(`/budget-years/${year.id}/${part}`)
    }
    await read(`/households/${id}/summary`)
    await read(`/households/${id}/trash`)
  }
  for (const { id } of await read(`/users/${me.id}/jobs`)) {
    for (const part of ['salary', 'overrides', 'bonuses', 'taxcard']) await read(`/jobs/${id}/${part}`)
  }
  await read(`/users/${me.id}/income/trash`)
  await read('/users/me/agent-changes')
  // When a token was last used changes while the user's own agent works
  state.tokens = (await app(session, 'GET', '/users/me/api-tokens')).map(({ lastUsedAt: _lastUsedAt, ...token }) => token)
  return state
}

// ── Figures ───────────────────────────────────────────────────────────────────

const cents = (value) => Math.round(Number(value) * 100)
const assertAmount = (actual, expected, what) => assert.equal(cents(actual) / 100, cents(expected) / 100, what)
/** A value in the old and new values an agent shows the user. */
const shown = (change, label, side = 'to') => change.changes.find((row) => row.label === label)?.[side]
const warningsOf = (change) => change.warnings.join('\n')

const now = new Date()
const YEAR = now.getFullYear()
const MONTH = now.getMonth() + 1
const PERIOD = `${YEAR}-${String(MONTH).padStart(2, '0')}`

// What an agent reads from this made-up payslip:
//   Månedsløn 7.700,00   Fast tillæg 350,00   Fri telefon (værdi) 275,00   Pension 4 % -322,00
//   ATP -99,00   AM-bidrag 8 % -632,00   A-skat -1.214,00   Kantine -150,00
//   Overført til konto 5.633,00
const LINES = {
  phone: { label: 'Fri telefon (værdi)', amount: 275, type: 'benefit_in_kind' },
  pension: { label: 'Pension 4 %', amount: 322, type: 'employee_pension' },
  atp: { label: 'ATP', amount: 99, type: 'atp' },
  amBidrag: { label: 'AM-bidrag 8 %', amount: 632, type: 'am_bidrag' },
  aSkat: { label: 'A-skat', amount: 1214, type: 'a_skat' },
  canteen: { label: 'Kantine', amount: 150, type: 'net_deduction' },
}
/** The payslip, with amounts read differently where given. */
function payslip({ lines = {}, ...fields } = {}) {
  return {
    year: YEAR, month: MONTH, grossAmount: 8050, netAmount: 5633, currencyCode: 'DKK',
    lines: Object.entries(LINES).map(([key, line]) => ({ ...line, amount: lines[key] ?? line.amount })),
    ...fields,
  }
}

// ── The tests ─────────────────────────────────────────────────────────────────

test(`agent access on ${BASE}`, async (t) => {
  let login = await signIn(USER, password)
  if (login.mustChangePassword) {
    assert.ok(DISPOSABLE, `Sign in once as ${USER} on ${BASE} and choose a password, then pass it in AGENT_TEST_PASSWORD.`)
    login = await choosePassword(USER, login.session)
  }
  const { session } = login

  try {
    // What a run that was killed left behind
    await cleanUp(login, { signOut: false })
    const before = DISPOSABLE ? null : await readState(session)
    await runTests(t, session)
    await cleanUp(login, { signOut: false })
    await t.test('leaves everything as it was', { skip: DISPOSABLE && 'the database is thrown away' }, async () => {
      assert.ok(DB_CONTAINER, 'Set AGENT_TEST_DB_CONTAINER, or the test job and its income stay in the database')
      const after = await readState(session)
      for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
        assert.deepEqual(after[path], before[path], `${path} is different. Did someone else change something during the test?`)
      }
    })
  } finally {
    await cleanUp(login, { signOut: true })
  }
})

/** A fresh demo user has to choose a password first. */
async function choosePassword(email, session) {
  const newPassword = `${crypto.randomBytes(12).toString('base64url')}a1`
  await app(session, 'POST', '/users/me/change-password', { currentPassword: 'demo1234', newPassword })
  if (email === USER) password = newPassword
  return signIn(email, newPassword)
}

async function runTests(t, session) {
  const newToken = async (scope) =>
    (await app(session, 'POST', '/users/me/api-tokens', { name: MARK, scope, expiresInDays: 1, currentPassword: password })).token
  const token = await newToken('WRITE')
  const readOnlyToken = await newToken('READ')
  const agent = connect(token)
  const readOnlyAgent = connect(readOnlyToken)

  const me = await app(session, 'GET', '/users/me')
  const [household] = await agent.call('list_households')
  const active = household.budgetYears.find((y) => y.status === 'ACTIVE')
  assert.ok(active, 'The demo household has no active budget year')
  const { id: simulation } = await app(session, 'POST', `/households/${household.id}/budget-years/${active.id}/copy`, { simulationName: MARK })
  const { id: jobId } = await app(session, 'POST', `/users/${me.id}/jobs`, { name: MARK, employer: 'Made up', country: 'DK', startDate: `${YEAR - 1}-01-01` })

  // The figures the app shows, read as the browser does: a run stays well within the rate limit for agents
  const totals = async () => {
    const { expenses, savings, surplus } = await app(session, 'GET', `/households/${household.id}/summary?budgetYearId=${simulation}`)
    return { expenses: expenses.totalMonthly, savings: savings.totalMonthly, surplus }
  }
  const pay = async (period = PERIOD) => {
    const { buckets: [month] } = await app(session, 'GET', `/users/${me.id}/income/history?from=${period}&to=${period}`)
    return {
      ...month.perJob.find((j) => j.jobId === jobId),
      bonus: month.bonuses.find((b) => b.jobId === jobId)?.net ?? 0,
    }
  }

  /** Saves a prepared change, and checks that it is what the user was shown. */
  async function save(prepared) {
    const [saved] = await agent.call('save_changes', { changeIds: [prepared.id] })
    assert.ok(saved.saved, `not saved: ${saved.error}`)
    assert.deepEqual(saved.changes, prepared.changes, 'what was saved is not what was shown')
    return saved
  }
  /** Prepares, saves and undoes a change. `figures` must only differ in between, where `check` looks at them. */
  async function roundTrip(tool, args, figures, check) {
    const start = await figures()
    const prepared = await agent.call(tool, args)
    assert.equal(prepared.saved, false)
    assert.deepEqual(await figures(), start, 'preparing changed the budget')
    const saved = await save(prepared)
    await check(await figures(), start, prepared)
    await agent.call('undo_change', { changeId: saved.id })
    assert.deepEqual(await figures(), start, 'the undo did not restore the budget')
    return prepared
  }

  await t.test('connects, and is told to ask before saving', async () => {
    const start = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'budgeteer-test', version: '1' } }
    const names = async (client) => (await client.rpc('tools/list', {})).tools.map((tool) => tool.name).sort()
    assert.match((await agent.rpc('initialize', start)).instructions, /save_changes only after the user said yes/)
    assert.doesNotMatch((await readOnlyAgent.rpc('initialize', start)).instructions, /save_changes/)
    // A new tool belongs in these lists and in a test below
    assert.deepEqual(await names(agent), [...READ_TOOLS, ...CHANGE_TOOLS].sort())
    assert.deepEqual(await names(readOnlyAgent), [...READ_TOOLS].sort())
  })

  await t.test('reads the same figures as the app', async () => {
    const dashboard = await readOnlyAgent.call('get_dashboard')
    const summary = await app(session, 'GET', `/households/${household.id}/summary`)
    assert.equal(dashboard.budgetYear.id, active.id)
    for (const part of ['income', 'expenses', 'savings']) assert.equal(dashboard[part].totalMonthly, summary[part].totalMonthly)
    assert.equal(dashboard.surplus, summary.surplus)
    assert.equal((await readOnlyAgent.call('list_expenses')).length, active.expenses)
    assert.equal((await readOnlyAgent.call('list_savings')).length, active.savings)
    const obligations = await readOnlyAgent.call('get_monthly_obligations')
    assertAmount(obligations.monthlyTotal, obligations.byMember.reduce((sum, m) => sum + m.monthlyTotal, 0))
    await readOnlyAgent.call('list_payments', { month: 1 })
    await readOnlyAgent.call('get_forecast', { year: YEAR + 1 })
    await readOnlyAgent.call('compare_budget_years', { a: active.id, b: simulation })
  })

  const { expenseCategories } = await agent.call('list_categories_and_accounts')
  const categoryId = expenseCategories[0].id
  const newExpense = { budgetYearId: simulation, label: 'Made-up insurance', amount: 1234.56, frequency: 'ANNUAL', categoryId }

  await t.test('adds an expense, and undoes it', async () => {
    const prepared = await roundTrip('prepare_expense', newExpense, totals, (after, start) => {
      assertAmount(after.expenses, Number(start.expenses) + 102.88)
      assertAmount(after.surplus, Number(start.surplus) - 102.88)
    })
    assert.equal(shown(prepared, 'Amount'), '1234.56')
    assert.equal(shown(prepared, 'Monthly average'), '102.88')
  })

  await t.test('changes and removes an expense, and undoes both', async () => {
    const { recordId } = await saveNew('prepare_expense', { ...newExpense, amount: 100, frequency: 'MONTHLY' })
    const customSplits = household.members.slice(0, 2).map((m, i) => ({ userId: m.userId, pct: i === 0 ? 60 : 40 }))
    const change = await roundTrip('prepare_expense', { id: recordId, amount: 150, ownership: 'CUSTOM', customSplits }, totals, (after, start) =>
      assertAmount(after.expenses, Number(start.expenses) + 50))
    assert.equal(shown(change, 'Amount', 'from'), '100.00')
    assert.equal(shown(change, 'Amount'), '150.00')
    await roundTrip('prepare_removal', { record: 'EXPENSE', id: recordId }, totals, (after, start) =>
      assertAmount(after.expenses, Number(start.expenses) - 100))
    assert.match(warningsOf(await agent.call('prepare_expense', { id: recordId, amount: 1000 })), /decimal separator/)
    assert.match(warningsOf(await agent.call('prepare_expense', newExpense)), /already an entry called/)
  })

  await t.test('changes a price from a month on or for one month, and undoes it', async () => {
    const label = 'Made-up electricity'
    const { recordId: id } = await saveNew('prepare_expense', { ...newExpense, label, amount: 270, frequency: 'MONTHLY' })
    const lines = async () => (await agent.call('list_expenses', { budgetYearId: simulation })).filter((e) => e.label === label)
    const perMonth = (all) => Array.from({ length: 12 }, (_, i) => all.reduce((sum, e) => sum + Number(e.monthSchedule[i] ?? 0), 0))
    const figures = async () => { const all = await lines(); return { ...await totals(), lines: all.length, perMonth: perMonth(all) } }
    const year = (price, ...changed) => Array.from({ length: 12 }, (_, i) => (changed.includes(i + 1) ? price : 270))

    const lasting = await roundTrip('prepare_price_change', { id, amount: 332, month: 11, appliesTo: 'FROM_THIS_MONTH_ON' }, figures, (after, start) => {
      assertAmount(after.expenses, Number(start.expenses) + (2 * 62) / 12)
      assert.deepEqual(after.perMonth, year(332, 11, 12))
      assert.equal(after.lines, 2)
    })
    assert.equal(shown(lasting, 'Price', 'from'), '270.00 DKK all year')
    assert.equal(shown(lasting, 'Price'), '270.00 DKK January to October, then 332.00 DKK November to December')
    await roundTrip('prepare_price_change', { id, amount: 332, month: 6, appliesTo: 'THIS_MONTH_ONLY' }, figures, (after) => {
      assert.deepEqual(after.perMonth, year(332, 6))
      assert.equal(after.lines, 3)
    })

    // A copy to a later year gets the lasting price, and not the one for June
    await save(await agent.call('prepare_price_change', { id, amount: 300, month: 6, appliesTo: 'THIS_MONTH_ONLY' }))
    const last = (await lines()).find((e) => e.endMonth == null)
    await save(await agent.call('prepare_price_change', { id: last.id, amount: 332, month: 12, appliesTo: 'FROM_THIS_MONTH_ON' }))
    const later = await app(session, 'POST', `/households/${household.id}/budget-years/${simulation}/copy`, { simulationName: MARK })
    assert.equal((await app(session, 'GET', `/budget-years/${later.id}/expenses`)).filter((e) => e.label === label).length, 4, 'a simulation keeps every line')
    if (DISPOSABLE) {
      const next = await app(session, 'POST', `/households/${household.id}/budget-years/${simulation}/copy`, { year: YEAR + 5 })
      const copied = (await app(session, 'GET', `/budget-years/${next.id}/expenses`)).filter((e) => e.label === label)
      assert.deepEqual(copied.map((e) => [Number(e.amount), e.startMonth, e.endMonth, Number(e.monthlyEquivalent)]), [[332, null, null, 332]])
    }

    assert.match(await agent.refused('prepare_price_change', { id, amount: 400, month: 12, appliesTo: 'THIS_MONTH_ONLY' }), /only counts from January to May/)
    assert.match(warningsOf(await agent.call('prepare_expense', { id, amount: 280 })), /use prepare_price_change/)
  })

  await t.test('adds, changes and removes savings, and undoes it', async () => {
    const entry = { budgetYearId: simulation, label: 'Made-up holiday fund', amount: 300, frequency: 'QUARTERLY' }
    const bySavings = (difference) => (after, start) => assertAmount(after.savings, Number(start.savings) + difference)
    await roundTrip('prepare_savings', entry, totals, bySavings(100))
    const { recordId } = await saveNew('prepare_savings', entry)
    await roundTrip('prepare_savings', { id: recordId, amount: 600 }, totals, bySavings(100))
    await roundTrip('prepare_removal', { record: 'SAVINGS', id: recordId }, totals, bySavings(-100))
  })

  /** Saves a new record that stays, and returns its id as an agent finds it. */
  async function saveNew(tool, args) {
    const saved = await save(await agent.call(tool, args))
    const list = tool === 'prepare_expense' ? 'list_expenses' : 'list_savings'
    const record = (await agent.call(list, { budgetYearId: simulation })).find((r) => r.label === args.label)
    assert.ok(record, `${args.label} is not in ${list}`)
    return { ...saved, recordId: record.id }
  }

  await t.test('asks which job when there are more', async () => {
    assert.match(await agent.refused('prepare_payslip', payslip()), /Pass jobId/)
  })

  await t.test('enters a salary', async () => {
    const effectiveFrom = `${YEAR - 1}-01-01`
    assert.match(await agent.refused('prepare_salary', { jobId, effectiveFrom, grossAmount: 7700, currencyCode: 'DKK' }), /Pass netAmount/)
    await save(await agent.call('prepare_salary', { jobId, effectiveFrom, grossAmount: 7700, netAmount: 5500, currencyCode: 'DKK' }))
    assertAmount((await pay()).net, 5500)
    await roundTrip('prepare_salary', { jobId, effectiveFrom: `${PERIOD}-01`, grossAmount: 8000, netAmount: 5700, currencyCode: 'DKK' }, pay, (after) =>
      assertAmount(after.net, 5700))
  })

  await t.test('enters, replaces and removes a payslip, and undoes it', async () => {
    const isPayslip = (after) => {
      assertAmount(after.gross, 8050)
      assertAmount(after.net, 5633)
    }
    const clean = await roundTrip('prepare_payslip', { jobId, ...payslip() }, pay, isPayslip)
    assert.deepEqual(clean.warnings, [])
    await save(await agent.call('prepare_payslip', { jobId, ...payslip({ grossAmount: 8150, netAmount: 5733 }) }))
    const replaced = await roundTrip('prepare_payslip', { jobId, ...payslip() }, pay, isPayslip)
    assert.match(warningsOf(replaced), /will be replaced/)
    const { months, jobs } = await agent.call('get_my_income')
    assertAmount(months[MONTH - 1].perJob.find((j) => j.jobId === jobId).net, 5733)
    const [override] = jobs.find((j) => j.id === jobId).overrides
    await roundTrip('prepare_removal', { record: 'PAYSLIP', id: override.id }, pay, (after) => assertAmount(after.net, 5500))
  })

  await t.test('leaves mileage on a payslip out of the income', async () => {
    const paidOut = payslip({ netAmount: 5857 })
    assert.match(await agent.refused('prepare_payslip', { jobId, ...paidOut }), /224\.00 apart/)
    const prepared = await agent.call('prepare_payslip', { jobId, ...paidOut, reimbursements: 224 })
    assert.equal(shown(prepared, 'Net'), '5633.00')
    assert.match(warningsOf(prepared), /reimbursements/)
  })

  const yearToDate = { grossAmount: 96600, netAmount: 67596, lines: { phone: 3300, pension: 3864, atp: 1188, amBidrag: 7584, aSkat: 14568, canteen: 1800 } }
  const tenTimesTooLow = { grossAmount: 805, netAmount: 563.3, lines: { phone: 27.5, pension: 32.2, atp: 9.9, amBidrag: 63.2, aSkat: 121.4, canteen: 15 } }
  const misread = [
    ['two digits of the net swapped', { netAmount: 5363 }, null],
    ['1.214 read as 1.214 kroner', { lines: { aSkat: 1.214 } }, null],
    ['the gross 8.050 read as 8.05', { grossAmount: 8.05 }, null],
    ['the canteen left out', { lines: { canteen: 0 } }, null],
    ['the year-to-date column', yearToDate, /Check the decimal separator/],
    ['every amount ten times too low', tenTimesTooLow, /Check the decimal separator/],
    ['AM-bidrag and tax mixed up', { lines: { amBidrag: 1214, aSkat: 632 } }, /AM-bidrag is/],
    ['another year', { year: YEAR - 3 }, /Check that the period was read correctly/],
  ]
  for (const [what, figures, warning] of misread) {
    await t.test(`misread payslip: ${what} is ${warning ? 'warned about' : 'refused'}`, async () => {
      const args = { jobId, ...payslip(figures) }
      if (warning) assert.match(warningsOf(await agent.call('prepare_payslip', args)), warning)
      else assert.match(await agent.refused('prepare_payslip', args), /apart/)
    })
  }

  await t.test('adds, changes and removes a bonus, and undoes it', async () => {
    const bonus = { jobId, label: 'Made-up bonus', grossAmount: 3000, netAmount: 1700, paymentDate: `${PERIOD}-01` }
    assert.match(await agent.refused('prepare_bonus', bonus), /includeInBudget/)
    const inBudget = { ...bonus, includeInBudget: true, budgetMode: 'ONE_OFF' }
    const isBonus = (net) => (after) => assertAmount(after.bonus, net)
    await roundTrip('prepare_bonus', inBudget, pay, isBonus(1700))
    await save(await agent.call('prepare_bonus', inBudget))
    const { jobs } = await agent.call('get_my_income')
    const [{ id }] = jobs.find((j) => j.id === jobId).bonuses
    await roundTrip('prepare_bonus', { id, netAmount: 1800 }, pay, isBonus(1800))
    await roundTrip('prepare_removal', { record: 'BONUS', id }, pay, isBonus(0))
    assert.match(warningsOf(await agent.call('prepare_bonus', inBudget)), /already a bonus/)
  })

  await t.test('a month: finds what is missing, and saves it as one list', async () => {
    const overview = async () => {
      const month = await agent.call('get_month_overview', { year: YEAR, month: MONTH })
      return { ...month, job: month.income.find((job) => job.jobId === jobId) }
    }
    const { payslipId } = (await overview()).job
    await save(await agent.call('prepare_removal', { record: 'PAYSLIP', id: payslipId }))
    const missing = await overview()
    assert.equal(missing.job.hasPayslip, false)
    assertAmount(missing.job.net, 5500)
    assert.ok(missing.payments.length > 0)

    const start = await totals()
    const prepared = [
      await agent.call('prepare_payslip', { jobId, ...payslip() }),
      await agent.call('prepare_expense', { ...newExpense, label: 'Made-up water bill', amount: 900, frequency: 'QUARTERLY' }),
      await agent.call('prepare_expense', { ...newExpense, label: 'Made-up phone bill', amount: 120, frequency: 'MONTHLY' }),
    ]
    const changeIds = prepared.map((change) => change.id)
    const list = await agent.call('review_changes', { changeIds })
    assert.deepEqual(list.changes.map((change) => [change.number, change.id]), changeIds.map((id, i) => [i + 1, id]))
    assert.deepEqual(list.conflicts, [])
    assertAmount(list.budgets[0].expensesPerMonth.from, start.expenses)
    assertAmount(list.budgets[0].expensesPerMonth.to, Number(start.expenses) + 420)
    assert.deepEqual(await totals(), start, 'reviewing changed the budget')

    const saved = await agent.call('save_changes', { changeIds })
    assert.ok(saved.every((change) => change.saved), JSON.stringify(saved))
    assertAmount((await totals()).expenses, list.budgets[0].expensesPerMonth.to)
    assert.equal((await overview()).job.hasPayslip, true)
    assertAmount((await pay()).net, 5633)
    assert.match(await agent.refused('review_changes', { changeIds }), /already saved/)
    for (const { id } of saved) await agent.call('undo_change', { changeId: id })
    assert.deepEqual(await totals(), start)
  })

  await t.test('warns when a list has two changes for the same thing', async () => {
    const changes = [await agent.call('prepare_payslip', { jobId, ...payslip() }), await agent.call('prepare_payslip', { jobId, ...payslip() })]
    const list = await agent.call('review_changes', { changeIds: changes.map((change) => change.id) })
    assert.match(list.conflicts.join(), /Changes 1 and 2/)
  })

  await t.test('a new job with its salary and payslip in one list, and undoes it', async () => {
    const job = await agent.call('prepare_job', { name: MARK, employer: 'Made up too', startDate: `${PERIOD}-01` })
    assert.match(warningsOf(job), /already a job/)
    const salary = await agent.call('prepare_salary', { jobId: job.id, effectiveFrom: `${PERIOD}-01`, grossAmount: 8000, netAmount: 5600, currencyCode: 'DKK' })
    const slip = await agent.call('prepare_payslip', { jobId: job.id, ...payslip() })
    const [early] = await agent.call('save_changes', { changeIds: [slip.id] })
    assert.match(early.error, /Save the new job/)
    const jobIds = async () => (await app(session, 'GET', `/users/${me.id}/jobs`)).map((j) => j.id)
    const start = await jobIds()

    const list = await agent.call('review_changes', { changeIds: [slip.id, salary.id, job.id] })
    assert.equal(list.changes[0].kind, 'JOB')
    assert.match(warningsOf(list.changes[0]), /counts in no household yet/)
    const saved = await agent.call('save_changes', { changeIds: [slip.id, salary.id, job.id] })
    assert.ok(saved.length === 3 && saved.every((change) => change.saved), JSON.stringify(saved))
    const [added] = (await jobIds()).filter((id) => !start.includes(id))
    const { income } = await agent.call('get_month_overview', { year: YEAR, month: MONTH })
    assertAmount(income.find((j) => j.jobId === added).net, 5633)

    await roundTrip('prepare_job', { id: added, endDate: `${YEAR}-12-31` }, async () => (await app(session, 'GET', `/users/${me.id}/jobs`)).map((j) => j.endDate), (after) =>
      assert.ok(after.some((date) => date?.startsWith(`${YEAR}-12-31`))))
    assert.match(await agent.refused('undo_change', { changeId: job.id }), /Undo those changes first/)
    for (const { id } of [slip, salary, job]) await agent.call('undo_change', { changeId: id })
    assert.deepEqual(await jobIds(), start)
  })

  await t.test('calculates the net from the tax card', async () => {
    await app(session, 'POST', `/jobs/${jobId}/taxcard`, { effectiveFrom: `${YEAR}-01-01`, traekprocent: 38, personfradragMonthly: 4000 })
    const prepared = await agent.call('prepare_salary', { jobId, effectiveFrom: `${YEAR + 1}-01-01`, grossAmount: 10000, currencyCode: 'DKK' })
    const net = Number(shown(prepared, 'Net'))
    assert.ok(net > 6000 && net < 9000, `net ${net}`)
    await save(prepared)
    assertAmount((await pay(`${YEAR + 1}-01`)).net, net)
  })

  await t.test('a payslip saved in the app becomes the tax card and the salary, and the next card continues it', async () => {
    const line = (label, amount, type, sankeyGroup) => ({ label, amount, type, sankeyGroup, isCalculated: false })
    const taxCard = {
      traekprocent: 40, personfradragMonthly: 5000, pensionEmployeePct: 5, pensionEmployerPct: 10, atpAmount: 99,
      bruttoItems: [{ label: 'Car scheme', monthlyAmount: 2000 }],
      benefitItems: [{ label: 'Company car', monthlyAmount: 4000, pensionable: false }, { label: 'Free phone', monthlyAmount: 300, pensionable: true }],
      netItems: [{ label: 'Canteen', monthlyAmount: 450 }],
    }
    const payslip = {
      year: YEAR + 2, month: 6, grossAmount: 53000, netAmount: 26334,
      payParts: [{ label: 'Salary', amount: 50000, pensionable: true }, { label: 'Supplement', amount: 3000, pensionable: false }],
      payslipLines: [
        line('Car scheme', 2000, 'pre_am', 'brutto_benefits'), line('Pension', 2515, 'pre_am', 'pension_employee'), line('ATP', 99, 'pre_am', 'atp'),
        line('Company car', 4000, 'benefit_in_kind', 'brutto_benefits'), line('AM-bidrag', 4214, 'am_bidrag', 'am_bidrag'), line('A-skat', 17388, 'a_skat', 'a_skat'),
        line('Canteen', 450, 'post_tax', 'other_deductions'),
      ],
    }
    const url = `/jobs/${jobId}/payslips`
    const body = { payslip, pensionEmployerMonthly: 5030, taxCard, useAsSalary: true }
    const before = await app(session, 'GET', `/jobs/${jobId}/taxcard`)
    assert.equal((await refusal(session, 'POST', url, { ...body, payslip: { ...payslip, netAmount: 27000 } })).status, 400)
    assert.equal((await refusal(token, 'POST', url, body)).status, 403)
    assert.deepEqual(await app(session, 'GET', `/jobs/${jobId}/taxcard`), before)

    const saved = await app(session, 'POST', url, body)
    assertAmount(saved.pensionEmployerMonthly, 5030)
    // The month itself is the payslip; the next one is calculated and gives the same net
    assertAmount((await pay(`${YEAR + 2}-06`)).net, 26334)
    assertAmount((await pay(`${YEAR + 2}-07`)).net, 26334)

    await app(session, 'POST', `/jobs/${jobId}/taxcard`, { ...taxCard, effectiveFrom: `${YEAR + 3}-01-01`, traekprocent: 39 })
    assertAmount((await pay(`${YEAR + 2}-12`)).net, 26334)
    assertAmount((await pay(`${YEAR + 3}-01`)).net, 26768)
  })

  // Everything the test job pays, as stored
  const jobPay = async () => Object.fromEntries(await Promise.all(['taxcard', 'salary', 'overrides', 'bonuses'].map(async (part) => [part, await app(session, 'GET', `/jobs/${jobId}/${part}`)])))
  const netIn = async (period) => (await pay(period)).net

  await t.test('adds, changes and removes a tax card, and undoes it', async () => {
    const next = { jobId, effectiveFrom: `${YEAR + 4}-01-01`, taxRate: 41, monthlyDeduction: 5200 }
    assert.match(await agent.refused('prepare_tax_card', { ...next, taxRate: undefined }), /taxRate/)
    const prepared = await roundTrip('prepare_tax_card', next, jobPay, async (after, start) => {
      assert.equal(after.taxcard.length, start.taxcard.length + 1)
      assert.equal(after.salary.length, start.salary.length + 1)
      assertAmount(await netIn(`${YEAR + 4}-01`), 25981)
      assertAmount(await netIn(`${YEAR + 3}-12`), 26768)
    })
    assert.equal(shown(prepared, 'Own pension'), '5%')
    assert.equal(shown(prepared, `Net, salary from ${YEAR + 4}-01-01`, 'from'), '26768.00')
    assert.equal(shown(prepared, `Net, salary from ${YEAR + 4}-01-01`), '25981.00')
    assert.match(warningsOf(prepared), /copied from the tax card of/)
    assert.match(warningsOf(await agent.call('prepare_tax_card', { ...next, monthlyDeduction: 62400 })), /not the yearly one/)

    const { jobs } = await agent.call('get_my_income')
    const [latest] = jobs.find((j) => j.id === jobId).taxCards
    assert.equal(Number(latest.taxRate), 39)
    await roundTrip('prepare_tax_card', { id: latest.id, taxRate: 40 }, jobPay, async () => assertAmount(await netIn(`${YEAR + 3}-01`), 26334))
    await roundTrip('prepare_removal', { record: 'TAX_CARD', id: latest.id }, jobPay, async (after, start) => {
      assert.equal(after.taxcard.length, start.taxcard.length - 1)
      assertAmount(await netIn(`${YEAR + 3}-01`), 26334)
    })
  })

  // The same payslip as in the app's import above, as an agent reads it
  const fullPayslip = {
    jobId, year: YEAR + 5, month: 6, grossAmount: 53000, netAmount: 26334, currencyCode: 'DKK', pensionEmployer: 5030,
    payParts: [{ label: 'Salary', amount: 50000, pensionable: true }, { label: 'Supplement', amount: 3000, pensionable: false }],
    lines: [
      { label: 'Car scheme', amount: 2000, type: 'gross_deduction' }, { label: 'Pension', amount: 2515, type: 'employee_pension' }, { label: 'ATP', amount: 99, type: 'atp' },
      { label: 'Company car', amount: 4000, type: 'benefit_in_kind' }, { label: 'Free phone', amount: 300, type: 'benefit_in_kind', pensionable: true },
      { label: 'AM-bidrag', amount: 4214, type: 'am_bidrag' }, { label: 'A-skat', amount: 17388, type: 'a_skat' }, { label: 'Canteen', amount: 450, type: 'net_deduction' },
    ],
  }
  const asTaxCard = { taxCard: { taxRate: 40, monthlyDeduction: 5000 }, useAsSalary: true }

  await t.test('a payslip becomes the tax card and the salary in one change, and undoes it', async () => {
    const prepared = await roundTrip('prepare_payslip', { ...fullPayslip, ...asTaxCard }, jobPay, async (after, start) => {
      for (const part of ['taxcard', 'salary', 'overrides']) assert.equal(after[part].length, start[part].length + 1, part)
      assertAmount(await netIn(`${YEAR + 5}-06`), 26334)
      assertAmount(await netIn(`${YEAR + 5}-07`), 26334)
      assert.equal(after.salary[0].deductionsSource, 'CALCULATED')
      const [card] = after.taxcard
      assert.deepEqual([card.pensionEmployeePct, card.pensionEmployerPct, card.atpAmount].map(Number), [5, 10, 99])
    })
    assert.equal(shown(prepared, 'Pay parts'), 'Salary 50000.00; Supplement 3000.00 (without pension)')
    assert.equal(shown(prepared, 'Employer pension'), '5030.00')
    assert.equal(shown(prepared, 'Tax card: tax rate'), '40%')
    assert.doesNotMatch(warningsOf(prepared), /Budgeteer calculates|unusual percentage/)

    // A misread tax rate shows in the net it gives, and pension from the wrong amount in its percentage
    const misreadCard = await agent.call('prepare_payslip', { ...fullPayslip, ...asTaxCard, taxCard: { taxRate: 30, monthlyDeduction: 5000 } })
    assert.match(warningsOf(misreadCard), /Budgeteer calculates/)
    const allWithPension = fullPayslip.payParts.map((part) => ({ ...part, pensionable: true }))
    assert.match(warningsOf(await agent.call('prepare_payslip', { ...fullPayslip, ...asTaxCard, payParts: allWithPension })), /unusual percentage/)
  })

  await t.test('never drops pay parts or employer pension by itself', async () => {
    const raise = { jobId, effectiveFrom: `${YEAR + 5}-01-01`, grossAmount: 54000, currencyCode: 'DKK' }
    assert.match(await agent.refused('prepare_salary', raise), /split into Salary 50000\.00, Supplement 3000\.00 \(without pension\)/)
    const parts = (salary) => [{ label: 'Salary', amount: salary, pensionable: true }, { label: 'Supplement', amount: 3000, pensionable: false }]
    assert.match(await agent.refused('prepare_salary', { ...raise, payParts: parts(50000) }), /add up to 53000\.00/)
    await roundTrip('prepare_salary', { ...raise, payParts: parts(51000) }, jobPay, (after) => assert.equal(after.salary[0].payParts[0].amount, 51000))

    const { id } = await agent.call('prepare_payslip', fullPayslip)
    const [saved] = await agent.call('save_changes', { changeIds: [id] })
    assert.ok(saved.saved, saved.error)
    const { payParts: _parts, pensionEmployer: _pension, ...without } = fullPayslip
    const replaced = await agent.call('prepare_payslip', { ...without, lines: without.lines.map((line) => (line.type === 'net_deduction' ? { ...line, amount: 440 } : line)), netAmount: 26344 })
    assert.deepEqual(replaced.changes.map((row) => row.label), ['Net', 'Deductions'])
    assert.match(await agent.refused('prepare_payslip', { ...without, grossAmount: 53100, netAmount: 26434 }), /split into/)
    await agent.call('undo_change', { changeId: id })
  })

  await t.test('does not save a net that a new tax card has changed', async () => {
    const card = await agent.call('prepare_tax_card', { jobId, effectiveFrom: `${YEAR + 5}-01-01`, taxRate: 42, monthlyDeduction: 5000 })
    const salary = await agent.call('prepare_salary', { jobId, effectiveFrom: `${YEAR + 5}-03-01`, grossAmount: 53000, currencyCode: 'DKK' })
    const list = await agent.call('review_changes', { changeIds: [card.id, salary.id] })
    assert.match(list.conflicts.join(), /Save change 1 first, then prepare 2 again/)
    const [savedCard, savedSalary] = await agent.call('save_changes', { changeIds: [card.id, salary.id] })
    assert.ok(savedCard.saved, savedCard.error)
    assert.match(savedSalary.error, /changed in Budgeteer after/)

    // Pay entered after the card is calculated again when the card is undone
    const later = await save(await agent.call('prepare_salary', { jobId, effectiveFrom: `${YEAR + 5}-03-01`, grossAmount: 53000, currencyCode: 'DKK' }))
    await agent.call('undo_change', { changeId: card.id })
    assertAmount(await netIn(`${YEAR + 5}-03`), 26768)
    await agent.call('undo_change', { changeId: later.id })
  })

  await t.test('a new job with its whole payslip in one list, and undoes it', async () => {
    const jobIds = async () => (await app(session, 'GET', `/users/${me.id}/jobs`)).map((j) => j.id)
    const start = await jobIds()
    const job = await agent.call('prepare_job', { name: MARK, employer: 'Made up new', startDate: `${PERIOD}-01` })
    const slip = await agent.call('prepare_payslip', { ...fullPayslip, ...asTaxCard, jobId: job.id, year: YEAR, month: MONTH })
    assert.deepEqual(await jobIds(), start, 'preparing added the job')
    const saved = await agent.call('save_changes', { changeIds: [slip.id, job.id] })
    assert.ok(saved.every((change) => change.saved), JSON.stringify(saved))
    const [added] = (await jobIds()).filter((id) => !start.includes(id))
    assert.equal((await app(session, 'GET', `/jobs/${added}/taxcard`)).length, 1)
    for (const { id } of [slip, job]) await agent.call('undo_change', { changeId: id })
    assert.deepEqual(await jobIds(), start)
  })

  await t.test('restores from the trash, also what was removed in the app, and undoes it', async () => {
    const trashed = async (record, matches) => (await agent.call('list_trash')).find((item) => item.record === record && matches(item))

    const { recordId } = await saveNew('prepare_expense', { ...newExpense, label: 'Made-up removed', amount: 90, frequency: 'MONTHLY' })
    assert.match(await agent.refused('prepare_restore', { record: 'EXPENSE', id: recordId }), /Not found in the trash/)
    await app(session, 'DELETE', `/budget-years/${simulation}/expenses/${recordId}`)
    const expense = await trashed('EXPENSE', (item) => item.id === recordId)
    assert.equal(expense.label, 'Made-up removed')
    assert.equal(expense.removedBy, me.name)
    const { recordId: twin } = await saveNew('prepare_expense', { ...newExpense, label: 'made-up removed', amount: 90, frequency: 'MONTHLY' })
    const prepared = await roundTrip('prepare_restore', { record: 'EXPENSE', id: recordId }, totals, (after, start) =>
      assertAmount(after.expenses, Number(start.expenses) + 90))
    assert.equal(prepared.action, 'RESTORE')
    assert.equal(shown(prepared, 'Amount'), '90.00')
    assert.match(warningsOf(prepared), /count twice/)
    await app(session, 'DELETE', `/budget-years/${simulation}/expenses/${twin}`)

    // Restored in the app meanwhile: there is nothing left to restore
    const late = await agent.call('prepare_restore', { record: 'EXPENSE', id: recordId })
    await app(session, 'POST', `/households/${household.id}/trash/expense/${recordId}/restore`)
    assert.match((await agent.call('save_changes', { changeIds: [late.id] }))[0].error, /changed in Budgeteer after/)
    await app(session, 'DELETE', `/budget-years/${simulation}/expenses/${recordId}`)

    const { taxcard: [card], bonuses: [bonus], salary: [salary] } = await jobPay()
    for (const [record, part, item] of [['TAX_CARD', 'taxcard', card], ['BONUS', 'bonuses', bonus], ['SALARY', 'salary', salary]]) {
      if (!item) continue
      await app(session, 'DELETE', `/jobs/${jobId}/${part}/${item.id}`)
      assert.ok(await trashed(record, ({ id }) => id === item.id), `${record} is not in the trash`)
      await roundTrip('prepare_restore', { record, id: item.id }, jobPay, (after, start) => assert.equal(after[part].length, start[part].length + 1))
      await save(await agent.call('prepare_restore', { record, id: item.id }))
    }
  })

  await t.test('refuses a change that was not prepared and shown', async () => {
    const direct = await refusal(token, 'POST', `/budget-years/${simulation}/expenses`, newExpense)
    assert.equal(direct.code, 'API_TOKEN_PREPARE_FIRST')
    assert.equal((await refusal(readOnlyToken, 'POST', '/users/me/agent-changes', { kind: 'EXPENSE', ...newExpense })).code, 'API_TOKEN_READ_ONLY')
    assert.equal((await refusal(token, 'POST', '/users/me/api-tokens')).code, 'API_TOKEN_NOT_ALLOWED')
    assert.equal((await refusal(token, 'DELETE', `/households/${household.id}/budget-years/${simulation}`)).code, 'API_TOKEN_NOT_ALLOWED')
    assert.equal((await refusal(session, 'POST', '/users/me/agent-changes', { kind: 'EXPENSE', ...newExpense })).status, 403)
    const [unknown] = await agent.call('save_changes', { changeIds: ['no-such-change'] })
    assert.equal(unknown.saved, false)
  })

  await t.test('saves a change once, and not when the record changed meanwhile', async () => {
    const { id } = await agent.call('prepare_expense', { ...newExpense, label: 'Made-up saved once' })
    const results = await Promise.all([1, 2, 3].map(() => agent.call('save_changes', { changeIds: [id] })))
    assert.equal(results.filter(([result]) => result.saved).length, 1)
    const expenses = (await agent.call('list_expenses', { budgetYearId: simulation })).filter((e) => e.label === 'Made-up saved once')
    assert.equal(expenses.length, 1)

    const [expense] = expenses
    const editInApp = (body) => app(session, 'PUT', `/budget-years/${simulation}/expenses/${expense.id}`, body)
    const stale = await agent.call('prepare_expense', { id: expense.id, amount: 1300 })
    await editInApp({ notes: 'edited in the app' })
    const [refused] = await agent.call('save_changes', { changeIds: [stale.id] })
    assert.match(refused.error, /changed in Budgeteer after/)

    const saved = await save(await agent.call('prepare_expense', { id: expense.id, amount: 1300 }))
    assert.match(await agent.refused('prepare_expense', { id: expense.id, amount: 1300 }), /Nothing would change/)
    await editInApp({ amount: 1400 })
    assert.match(await agent.refused('undo_change', { changeId: saved.id }), /changed again afterwards/)
  })

  await t.test('refuses what does not exist or is closed', async () => {
    assert.match(await agent.refused('prepare_expense', { ...newExpense, categoryId: 'nope' }), /Category not found/)
    assert.match(await agent.refused('prepare_expense', { ...newExpense, budgetYearId: 'nope' }), /not found/)
    assert.match(await agent.refused('prepare_payslip', { jobId, ...payslip({ currencyCode: 'EUR' }) }), /only be saved in/)
    const closed = household.budgetYears.find((y) => y.status === 'RETIRED')
    if (closed) assert.match(await agent.refused('prepare_expense', { ...newExpense, budgetYearId: closed.id }), /read-only/)
  })

  await t.test('uses the active budget when none is given, and lists what was saved', async () => {
    const { budgetYearId: _simulation, ...anywhere } = newExpense
    const prepared = await agent.call('prepare_expense', anywhere)
    assert.ok(prepared.context.endsWith(`, ${active.year}`), prepared.context)
    const recent = await agent.call('list_recent_changes')
    assert.ok(recent.some((c) => c.status === 'UNDONE') && recent.some((c) => c.status === 'SAVED'))
    assert.ok(!recent.some((c) => c.id === prepared.id), 'a change that was not saved is listed')
  })

  await t.test('a revoked token stops working', async () => {
    const extra = await newToken('READ')
    const { id } = (await app(session, 'GET', '/users/me/api-tokens')).find((row) => extra.startsWith(row.hint))
    await app(session, 'DELETE', `/users/me/api-tokens/${id}`)
    assert.equal((await refusal(extra, 'POST', '/mcp')).status, 401)
  })

  // These touch the active budget and another user, so never in a copy someone uses
  const onlyDisposable = { skip: !DISPOSABLE && 'only with a database made for the test' }

  await t.test('a payslip and an expense count in the active budget', onlyDisposable, async () => {
    const dashboard = async () => {
      const { income, expenses, surplus } = await agent.call('get_dashboard')
      const { monthlyTotal } = await agent.call('get_monthly_obligations')
      return { income: income.totalMonthly, expenses: expenses.totalMonthly, surplus, monthlyTotal }
    }
    const share = await agent.call('prepare_income_share', { jobId, pct: 50 })
    assert.equal(shown(share, 'Share of the income'), '50%')
    let half = 0
    await roundTrip('prepare_income_share', { jobId, pct: 50 }, dashboard, (after, start) => {
      half = Number(after.income) - Number(start.income)
      assert.ok(half >= 5500 / 2, `half of the job's income is ${half}`)
    })
    await save(share)
    await roundTrip('prepare_income_share', { jobId, pct: 100 }, dashboard, (after, start) => assertAmount(after.income, Number(start.income) + half))
    // The month has no payslip, so it pays the usual 5500
    await roundTrip('prepare_payslip', { jobId, ...payslip() }, dashboard, (after, start) => assertAmount(after.income, Number(start.income) + (5633 - 5500) / 2))
    const { budgetYearId: _simulation, ...anywhere } = newExpense
    await roundTrip('prepare_expense', { ...anywhere, amount: 80, frequency: 'MONTHLY' }, dashboard, (after, start) => {
      assertAmount(after.expenses, Number(start.expenses) + 80)
      assertAmount(after.monthlyTotal, start.monthlyTotal + 80)
    })
  })

  await t.test('marks a bill as paid, and undoes it', onlyDisposable, async () => {
    const { budgetYearId: _simulation, ...anywhere } = newExpense
    await save(await agent.call('prepare_expense', { ...anywhere, label: 'Made-up manual bill', amount: 250, frequency: 'MONTHLY', paymentMethod: 'MANUAL' }))
    const payment = async () => (await agent.call('get_month_overview')).payments.find((p) => p.label === 'Made-up manual bill')
    const { paymentId } = await payment()
    assert.ok(paymentId, 'the payment has no id')
    const status = async () => (await payment()).status
    const prepared = await roundTrip('prepare_payment', { paymentId, status: 'PAID' }, status, (after) => assert.equal(after, 'PAID'))
    assert.equal(shown(prepared, 'Status', 'from'), 'Not paid')
    assert.match(await agent.refused('prepare_payment', { paymentId, status: 'PENDING' }), /Nothing would change/)

    // A month that is paid stays paid when its price changes, and when that is undone
    await save(await agent.call('prepare_payment', { paymentId, status: 'PAID' }))
    const bill = (await agent.call('list_expenses')).find((e) => e.label === 'Made-up manual bill')
    const paid = async () => (await agent.call('get_month_overview')).payments.filter((p) => p.label === 'Made-up manual bill').map((p) => [p.status, p.paymentId])
    const month = new Date().getMonth() + 1
    await roundTrip('prepare_price_change', { id: bill.id, amount: 275, month, appliesTo: 'FROM_THIS_MONTH_ON' }, paid, (after) => assert.deepEqual(after, [['PAID', paymentId]]))
  })

  await t.test('uploads a receipt, which becomes a draft', onlyDisposable, async () => {
    const upload = async (address, bytes, name, type) => {
      assert.ok(address.startsWith(`${BASE}/receipt-uploads/`), address)
      const form = new FormData()
      form.append('file', new Blob([bytes], { type }), name)
      const response = await fetch(address, { method: 'POST', body: form })
      return { status: response.status, body: await response.json() }
    }
    const newAddress = async () => (await agent.call('add_receipt')).address
    const receipts = () => app(session, 'GET', `/households/${household.id}/receipts`)
    const before = await receipts()
    const consumption = () => app(session, 'GET', `/households/${household.id}/receipts/summary?period=allTime`)
    const spent = await consumption()
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

    const address = await newAddress()
    const { status, body } = await upload(address, png, 'made-up receipt.png', 'image/png')
    assert.equal(status, 201, JSON.stringify(body))
    assert.equal(body.status, 'DRAFT')
    const [added, ...rest] = (await receipts()).filter((r) => !before.some((b) => b.id === r.id))
    assert.equal(rest.length, 0)
    assert.equal(added.id, body.id)
    assert.equal(added.uploadedBy.id, me.id)
    assert.deepEqual(await consumption(), spent, 'a draft counted')

    // One file per address, and only what the app accepts
    assert.equal((await upload(address, png, 'again.png', 'image/png')).status, 410)
    assert.equal((await upload(`${BASE}/receipt-uploads/guess`, png, 'a.png', 'image/png')).status, 410)
    assert.equal((await upload(await newAddress(), Buffer.from('not a picture'), 'a.jpg', 'image/jpeg')).status, 400)
    assert.equal((await upload(await newAddress(), png, 'a.heic', 'image/heic')).status, 400)
    assert.equal((await upload(await newAddress(), Buffer.concat([png, Buffer.alloc(11 * 1024 * 1024)]), 'big.png', 'image/png')).status, 413)
    assert.equal((await receipts()).length, before.length + 1)

    // Nothing around it, and nothing further with it
    assert.equal((await refusal(token, 'POST', `/households/${household.id}/receipts/upload`)).status, 403)
    assert.equal((await refusal(token, 'POST', `/households/${household.id}/receipts/${added.id}/confirm`)).status, 403)
    assert.equal((await refusal(token, 'PUT', `/households/${household.id}/receipts/${added.id}`)).status, 403)
    assert.equal((await refusal(readOnlyToken, 'POST', `/households/${household.id}/receipts/upload-links`)).status, 403)

    // An address stops working with the token that asked for it
    const short = await app(session, 'POST', '/users/me/api-tokens', { name: MARK, scope: 'WRITE', expiresInDays: 1, currentPassword: password })
    const { address: orphan } = await connect(short.token).call('add_receipt')
    const { id: shortId } = (await app(session, 'GET', '/users/me/api-tokens')).find((x) => short.token.startsWith(x.hint))
    await app(session, 'DELETE', `/users/me/api-tokens/${shortId}`)
    assert.equal((await upload(orphan, png, 'a.png', 'image/png')).status, 410)
  })

  await t.test('takes a payment off the list, and undoes it', onlyDisposable, async () => {
    const payment = async () => (await agent.call('get_month_overview')).payments.find((p) => p.label === 'Made-up manual bill')
    const { paymentId, status } = await payment()
    assert.equal(status, 'PAID')
    assert.match(await agent.refused('prepare_payment', { paymentId, status: 'DISMISSED' }), /Pass a reason/)
    assert.match(await agent.refused('prepare_payment', { paymentId, status: 'PENDING', reason: 'SKIPPED' }), /Pass a reason/)
    const prepared = await roundTrip('prepare_payment', { paymentId, status: 'DISMISSED', reason: 'SKIPPED' }, async () => (await payment())?.status, (after) => assert.equal(after, 'DISMISSED'))
    assert.equal(shown(prepared, 'Status'), 'Taken off the list (skipped this month)')
    // Also from a payment that isn't paid, and with the other reason
    await save(await agent.call('prepare_payment', { paymentId, status: 'PENDING' }))
    await roundTrip('prepare_payment', { paymentId, status: 'DISMISSED', reason: 'PAID_ELSEWHERE' }, async () => (await payment())?.status, (after) => assert.equal(after, 'DISMISSED'))
  })

  await t.test('marks the household transfer as paid, and undoes it', onlyDisposable, async () => {
    const stored = async () => (await app(session, 'GET', `/budget-years/${active.id}/transfers`))
      .map(({ month, calculatedAmount, actualAmount, status, paidAt }) => ({ month, calculatedAmount, actualAmount, status, paidAt })).sort((a, b) => a.month - b.month)
    const inMonth = async () => (await agent.call('get_month_overview')).transfer
    const { transferId, plannedAmount, isPaid } = await inMonth()
    if (isPaid) await save(await agent.call('prepare_transfer', { transferId, status: 'PENDING' }))
    const planned = Number(plannedAmount)

    const asPlanned = await roundTrip('prepare_transfer', { transferId, status: 'PAID' }, stored, async () => assert.equal((await inMonth()).isPaid, true))
    assert.equal(shown(asPlanned, 'Status', 'from'), 'Not paid')
    assertAmount(shown(asPlanned, 'Transferred amount'), planned)
    const other = await roundTrip('prepare_transfer', { transferId, status: 'PAID', amount: planned + 100 }, stored, (after) => {
      const row = after.find((r) => r.month === MONTH)
      assert.equal(row.status, 'ADJUSTED')
      assertAmount(row.actualAmount, planned + 100)
    })
    assert.match(warningsOf(other), /The planned amount is/)
    assert.match(await agent.refused('prepare_transfer', { transferId, status: 'PENDING' }), /Nothing would change/)
    assert.match(await agent.refused('prepare_transfer', { transferId, status: 'PENDING', amount: 5 }), /only with PAID/)

    // Marked in the app meanwhile
    const late = await agent.call('prepare_transfer', { transferId, status: 'PAID' })
    await app(session, 'PATCH', `/budget-years/${active.id}/transfers/${transferId}/mark-paid`, { actualAmount: planned + 1 })
    assert.match((await agent.call('save_changes', { changeIds: [late.id] }))[0].error, /changed in Budgeteer after/)
    assert.equal((await refusal(token, 'PATCH', `/budget-years/${active.id}/transfers/${transferId}/mark-pending`)).status, 403)
    // Paid with another amount: marking it as paid again keeps that amount
    assert.match(await agent.refused('prepare_transfer', { transferId, status: 'PAID' }), /Nothing would change/)
    await roundTrip('prepare_transfer', { transferId, status: 'PENDING' }, stored, async () => assert.equal((await inMonth()).isPaid, false))
  })

  await t.test("can't reach another household or user", onlyDisposable, async () => {
    const first = await signIn(OTHER_USER, 'demo1234')
    const { session: other } = first.mustChangePassword ? await choosePassword(OTHER_USER, first.session) : first
    const { id: otherId } = await app(other, 'GET', '/users/me')
    const [theirs] = await app(other, 'GET', '/households')
    const year = (await app(other, 'GET', `/households/${theirs.id}/budget-years`)).find((y) => y.status === 'ACTIVE')
    const [expense] = await app(other, 'GET', `/budget-years/${year.id}/expenses`)
    const [job] = await app(other, 'GET', `/users/${otherId}/jobs`)
    await agent.refused('get_dashboard', { householdId: theirs.id })
    await agent.refused('list_expenses', { budgetYearId: year.id })
    await agent.refused('prepare_expense', { id: expense.id, amount: 1 })
    await agent.refused('prepare_expense', { ...newExpense, budgetYearId: year.id })
    await agent.refused('prepare_removal', { record: 'EXPENSE', id: expense.id })
    assert.match(await agent.refused('prepare_payslip', { jobId: job.id, ...payslip() }), /Job not found/)
    assert.match(await agent.refused('prepare_job', { id: job.id, name: 'Mine now' }), /Job not found/)
    assert.match(await agent.refused('prepare_tax_card', { jobId: job.id, effectiveFrom: `${YEAR}-01-01`, taxRate: 38, monthlyDeduction: 4000 }), /Job not found/)
    await agent.refused('prepare_income_share', { jobId, householdId: theirs.id, pct: 10 })
    const [theirPayment] = (await app(other, 'GET', `/budget-years/${year.id}/occurrences`)).items
    if (theirPayment) assert.match(await agent.refused('prepare_payment', { paymentId: theirPayment.id, status: 'PAID' }), /Payment not found/)
    const [theirTransfer] = await app(other, 'GET', `/budget-years/${year.id}/transfers`)
    if (theirTransfer) assert.match(await agent.refused('prepare_transfer', { transferId: theirTransfer.id, status: 'PAID' }), /Transfer not found/)
    await agent.refused('list_trash', { householdId: theirs.id })
    await agent.refused('add_receipt', { householdId: theirs.id })
    await app(other, 'DELETE', `/budget-years/${year.id}/expenses/${expense.id}`)
    await agent.refused('prepare_restore', { record: 'EXPENSE', id: expense.id })
    const [theirSalary] = await app(other, 'GET', `/jobs/${job.id}/salary`)
    if (theirSalary) {
      await app(other, 'DELETE', `/jobs/${job.id}/salary/${theirSalary.id}`)
      assert.match(await agent.refused('prepare_restore', { record: 'SALARY', id: theirSalary.id }), /Job not found/)
    }
    const mine = await agent.call('prepare_expense', newExpense)
    assert.equal((await refusal(other, 'POST', `/users/me/agent-changes/${mine.id}/undo`)).status, 404)
    assert.equal((await send('GET', `/users/me/agent-changes/prepared?ids=${mine.id}`, other)).status, 404)
  })
}
