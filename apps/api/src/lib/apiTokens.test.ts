import { describe, it, expect } from 'vitest'
import { apiTokenDenial, isApiToken, isUsable, newApiToken } from './apiTokens'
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
  it('allows reading budget data', () => {
    expect(apiTokenDenial('GET', '/households/:id/summary')).toBeNull()
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('refuses %s', (method) => {
    expect(apiTokenDenial(method, '/budget-years/:id/expenses')?.code).toBe('API_TOKEN_READ_ONLY')
  })

  it.each(['/users', '/users/me', '/users/me/api-tokens', '/me/notification-settings', '/households/:id/notification-settings', undefined])('refuses to read %s', (route) => {
    expect(apiTokenDenial('GET', route)?.code).toBe('API_TOKEN_NOT_ALLOWED')
  })
})
