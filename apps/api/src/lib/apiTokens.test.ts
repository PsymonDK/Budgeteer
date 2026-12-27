import { describe, it, expect } from 'vitest'
import { APPLY_KEY, apiTokenDenial, isApiToken, isUsable, newApiToken } from './apiTokens'
import { hashToken } from './sessions'

describe('newApiToken', () => {
  it('returns a recognisable random token, and only its hash and first characters to store', () => {
    const a = newApiToken()
    expect(isApiToken(a.token)).toBe(true)
    expect(a.token.length).toBeGreaterThan(40)
    expect(a.tokenHash).toBe(hashToken(a.token))
    expect(a.hint).toBe(a.token.slice(0, 8))
    expect(newApiToken().token).not.toBe(a.token)
  })

  it('is told apart from a session JWT', () => {
    expect(isApiToken('eyJhbGciOiJIUzI1NiJ9.e30.x')).toBe(false)
  })
})

describe('isUsable', () => {
  const now = new Date('2026-12-23T12:00:00Z')
  const earlier = new Date('2026-12-23T11:59:59Z')
  const later = new Date('2026-12-23T12:00:01Z')

  it('works until it expires or is revoked', () => {
    expect(isUsable({ expiresAt: null, revokedAt: null }, now)).toBe(true)
    expect(isUsable({ expiresAt: later, revokedAt: null }, now)).toBe(true)
    expect(isUsable({ expiresAt: now, revokedAt: null }, now)).toBe(false)
    expect(isUsable({ expiresAt: later, revokedAt: earlier }, now)).toBe(false)
  })
})

describe('apiTokenDenial', () => {
  const denial = (method: string, routeUrl: string | undefined, scope: 'READ' | 'WRITE' = 'READ', applyKey?: string) =>
    apiTokenDenial({ method, routeUrl, scope, applyKey })?.code ?? null

  it('allows reading budget data', () => {
    expect(denial('GET', '/households/:id/summary')).toBeNull()
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('refuses %s', (method) => {
    expect(denial(method, '/budget-years/:id/expenses')).toBe('API_TOKEN_READ_ONLY')
    expect(denial(method, '/users/me/agent-changes', 'READ', APPLY_KEY)).toBe('API_TOKEN_READ_ONLY')
  })

  it.each(['/users', '/users/me', '/users/me/api-tokens', '/me/notification-settings', '/households/:id/notification-settings', undefined])('refuses to read %s', (route) => {
    expect(denial('GET', route)).toBe('API_TOKEN_NOT_ALLOWED')
    expect(denial('GET', route, 'WRITE')).toBe('API_TOKEN_NOT_ALLOWED')
  })

  it('lets a token that may make changes prepare, save and undo', () => {
    for (const route of ['/users/me/agent-changes', '/users/me/agent-changes/:changeId/save', '/users/me/agent-changes/:changeId/undo', '/households/:id/receipts/upload-links']) {
      expect(denial('POST', route, 'WRITE')).toBeNull()
    }
  })

  it("saves only while a prepared change is being saved, so preparing can't be skipped", () => {
    expect(denial('PUT', '/budget-years/:id/expenses/:expenseId', 'WRITE')).toBe('API_TOKEN_PREPARE_FIRST')
    expect(denial('PUT', '/budget-years/:id/expenses/:expenseId', 'WRITE', 'guess')).toBe('API_TOKEN_PREPARE_FIRST')
    expect(denial('PUT', '/budget-years/:id/expenses/:expenseId', 'WRITE', APPLY_KEY)).toBeNull()
  })

  it.each([
    ['POST', '/users/me/api-tokens'], ['POST', '/users/me/change-password'], ['PATCH', '/budget-years/:id/expenses/bulk'],
    ['POST', '/jobs/:id/taxcard'], ['DELETE', '/income/:id/allocations/:householdId'], ['DELETE', '/users/:id/jobs/:jobId'],
  ])('never allows %s %s', (method, route) => {
    expect(denial(method, route, 'WRITE', APPLY_KEY)).toBe('API_TOKEN_NOT_ALLOWED')
  })
})
