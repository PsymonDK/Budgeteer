// Access tokens a user makes for a script or an AI agent. Only a token's SHA-256 is stored.
// A token acts as its user, but as an ordinary member (never an administrator) and only within
// its scope. See authenticate() for where they're accepted.
import crypto from 'crypto'
import type { ApiTokenScope, Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { hashToken } from './sessions'

/** Tells an access token from a session's JWT, and makes a leaked one easy to search for */
const PREFIX = 'bgt_'
const HINT_LENGTH = PREFIX.length + 4

/** How often "last used" is written, so an agent's burst of requests is one update */
const LAST_USED_INTERVAL_MS = 60_000

export interface ApiTokenIdentity {
  id: string
  userId: string
  email: string
  name: string
  scope: ApiTokenScope
}

export const isApiToken = (token: string) => token.startsWith(PREFIX)

/** A new random token (256 bits) with what is stored of it. */
export function newApiToken(): { token: string; tokenHash: string; hint: string } {
  const token = PREFIX + crypto.randomBytes(32).toString('base64url')
  return { token, tokenHash: hashToken(token), hint: token.slice(0, HINT_LENGTH) }
}

/** Whether a stored token still works. */
export function isUsable(row: { expiresAt: Date | null; revokedAt: Date | null }, now: Date): boolean {
  return !row.revokedAt && (!row.expiresAt || row.expiresAt.getTime() > now.getTime())
}

// Readable in the app, but not for a script or agent: other users, and account and
// notification settings (a webhook address can be a secret in itself)
const SESSION_ONLY_ROUTES = new Set([
  '/users',
  '/users/me',
  '/users/me/api-tokens',
  '/me/notification-settings',
  '/households/:id/notification-settings',
])

// What a WRITE token may call: a change is prepared, shown to the user, then saved or undone
const CHANGE_ROUTES = new Set([
  'POST /users/me/agent-changes',
  'POST /users/me/agent-changes/:changeId/save',
  'POST /users/me/agent-changes/:changeId/undo',
  // An address for one receipt file, which only becomes a draft
  'POST /households/:id/receipts/upload-links',
])

// Where a prepared change is saved. Closed to the token itself, so nothing skips preparing.
const APPLY_ROUTES = new Set([
  'POST /budget-years/:id/expenses',
  'PUT /budget-years/:id/expenses/:expenseId',
  'DELETE /budget-years/:id/expenses/:expenseId',
  'POST /budget-years/:id/expenses/:expenseId/price',
  'POST /budget-years/:id/savings',
  'PUT /budget-years/:id/savings/:entryId',
  'DELETE /budget-years/:id/savings/:entryId',
  'POST /jobs/:id/payslips',
  'DELETE /jobs/:id/overrides/:overrideId',
  'POST /jobs/:id/salary',
  'PUT /jobs/:id/salary/:salaryId',
  'DELETE /jobs/:id/salary/:salaryId',
  'POST /jobs/:id/bonuses',
  'PUT /jobs/:id/bonuses/:bonusId',
  'DELETE /jobs/:id/bonuses/:bonusId',
  'POST /users/:id/jobs',
  'PUT /users/:id/jobs/:jobId',
  'PUT /income/:id/allocations/:householdId',
  'PATCH /budget-years/:id/occurrences/:kind/:occurrenceId',
  'PATCH /budget-years/:id/transfers/:transferId/mark-paid',
  'PATCH /budget-years/:id/transfers/:transferId/mark-pending',
  'POST /households/:id/trash/:kind/:itemId/restore',
  'POST /users/:id/income/trash/:kind/:itemId/restore',
])

/** Sent only by routes/agentChanges.ts, on the request it makes in-process to save a change. */
export const APPLY_HEADER = 'x-budgeteer-apply'
/** Its value: new for every run of the API and never sent out, so no caller can know it. */
export const APPLY_KEY = crypto.randomBytes(32).toString('base64url')

/** Why a token can't make this request, or null when it can. */
export function apiTokenDenial(
  { method, routeUrl, scope, applyKey }: { method: string; routeUrl: string | undefined; scope: ApiTokenScope; applyKey?: unknown },
): { error: string; code: string } | null {
  const notAllowed = { error: 'Access tokens cannot be used here', code: 'API_TOKEN_NOT_ALLOWED' }
  if (method === 'GET' || method === 'HEAD') return !routeUrl || SESSION_ONLY_ROUTES.has(routeUrl) ? notAllowed : null
  if (scope !== 'WRITE') return { error: 'This access token is read-only', code: 'API_TOKEN_READ_ONLY' }

  const route = `${method} ${routeUrl}`
  if (CHANGE_ROUTES.has(route)) return null
  if (!APPLY_ROUTES.has(route)) return notAllowed
  return applyKey === APPLY_KEY ? null : { error: 'Prepare this change with POST /users/me/agent-changes first', code: 'API_TOKEN_PREPARE_FIRST' }
}

/** The token's identity, or null when it's unknown, expired or revoked, or its user can't sign in. */
export const findApiToken = (token: string, now?: Date) => findUsable({ tokenHash: hashToken(token) }, now)

/** The same for a token that was checked before, by id: it may have been revoked since. */
export const findApiTokenById = (id: string) => findUsable({ id })

async function findUsable(where: Prisma.ApiTokenWhereUniqueInput, now: Date = new Date()): Promise<ApiTokenIdentity | null> {
  const row = await prisma.apiToken.findUnique({
    where,
    include: { user: { select: { email: true, isActive: true, isProxy: true, mustChangePassword: true } } },
  })
  if (!row || !isUsable(row, now)) return null
  if (!row.user.isActive || row.user.isProxy || row.user.mustChangePassword) return null

  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > LAST_USED_INTERVAL_MS) {
    await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: now } })
  }
  return { id: row.id, userId: row.userId, email: row.user.email, name: row.name, scope: row.scope }
}
