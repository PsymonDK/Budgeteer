import crypto from 'crypto'
import { prisma } from './prisma'

export const ACCESS_TOKEN_TTL = '15m'
export const REFRESH_TOKEN_EXPIRY_DAYS = 7

// Two tabs can refresh with the same token at the same moment, or a client can retry right
// away. Within this window a just-rotated token still gets a new pair.
export const REUSE_GRACE_MS = 30_000

// A reply to a refresh can get lost (weak signal, a phone going to sleep), leaving the client
// with the old token. For this long it can be used again, as long as its replacement wasn't.
export const LOST_REPLY_MS = 24 * 60 * 60 * 1000

type SignAccessToken = (payload: { sub: string; email: string; role: 'SYSTEM_ADMIN' | 'BOOKKEEPER' | 'USER' }) => string

/** Refresh tokens are stored as SHA-256 hashes so a database leak doesn't leak sessions. */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

/**
 * True when an access token was issued before the user's sessions were revoked.
 * JWT `iat` has second precision, so revocation is stored rounded down to the second.
 */
export function issuedBeforeRevocation(iatSeconds: number | undefined, sessionsValidAfter: Date | null): boolean {
  if (!sessionsValidAfter) return false
  if (iatSeconds === undefined) return true
  return iatSeconds * 1000 < sessionsValidAfter.getTime()
}

export async function issueSession(
  user: { id: string; email: string; role: 'SYSTEM_ADMIN' | 'BOOKKEEPER' | 'USER' },
  sign: SignAccessToken,
  replaces?: { id: string; familyId: string | null },
): Promise<{ accessToken: string; refreshToken: string }> {
  const refreshToken = crypto.randomBytes(40).toString('hex')
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_EXPIRY_DAYS)
  await prisma.refreshToken.create({ data: {
    token: hashToken(refreshToken), userId: user.id, expiresAt,
    ...(replaces && { parentId: replaces.id, familyId: replaces.familyId ?? replaces.id }),
  } })
  return { accessToken: sign({ sub: user.id, email: user.email, role: user.role }), refreshToken }
}

export type RotateResult =
  | { ok: true; accessToken: string; refreshToken: string }
  | { ok: false; reason: 'invalid' | 'reused' | 'inactive' }

/**
 * What presenting an already-rotated token means:
 * - `race`: rotated moments ago, by another tab or a retry
 * - `lost-reply`: its replacement was never used, so the client most likely never got it
 * - `reused`: the replacement was used, so two parties hold tokens of the same session
 */
export function classifyRotatedToken(
  revokedAt: Date,
  replacements: { revokedAt: Date | null }[],
  now: Date,
): 'race' | 'lost-reply' | 'reused' {
  const age = now.getTime() - revokedAt.getTime()
  if (age <= REUSE_GRACE_MS) return 'race'
  if (age <= LOST_REPLY_MS && replacements.length > 0 && replacements.every((r) => r.revokedAt === null)) return 'lost-reply'
  return 'reused'
}

/**
 * Exchanges a refresh token for a new pair. The old token is marked revoked rather
 * than deleted, so presenting it again later can reveal a stolen token: the session it
 * belongs to (one device) is then ended. See classifyRotatedToken for the exceptions.
 */
export async function rotateRefreshToken(rawToken: string, sign: SignAccessToken, now: Date = new Date()): Promise<RotateResult> {
  const stored =
    (await prisma.refreshToken.findUnique({ where: { token: hashToken(rawToken) } })) ??
    // Tokens issued before hashing was introduced are stored raw
    (await prisma.refreshToken.findUnique({ where: { token: rawToken } }))
  if (!stored || stored.expiresAt < now) return { ok: false, reason: 'invalid' }

  if (stored.revokedAt) {
    const replacements = await prisma.refreshToken.findMany({ where: { parentId: stored.id }, select: { revokedAt: true } })
    const kind = classifyRotatedToken(stored.revokedAt, replacements, now)
    if (kind === 'reused') {
      await endSession(stored.familyId ?? stored.id)
      return { ok: false, reason: 'reused' }
    }
    // The unused replacement stops working. If someone does hold it, using it counts as reuse:
    // it's dated before the grace window, and unlinked so another lost reply can be retried too
    if (kind === 'lost-reply') {
      await prisma.refreshToken.updateMany({
        where: { parentId: stored.id, revokedAt: null },
        data: { revokedAt: new Date(now.getTime() - LOST_REPLY_MS), parentId: null },
      })
    }
  }

  const user = await prisma.user.findUnique({ where: { id: stored.userId } })
  if (!user || !user.isActive || user.isProxy) return { ok: false, reason: 'inactive' }

  // A concurrent request may have rotated it first; both then get a pair, like a race above
  await prisma.refreshToken.updateMany({ where: { id: stored.id, revokedAt: null }, data: { revokedAt: now } })

  const session = await issueSession(user, sign, stored)
  return { ok: true, ...session }
}

/** Ends one sign-in (device): all refresh tokens of its family. Its access token runs out within 15 minutes. */
export async function endSession(familyId: string): Promise<void> {
  await prisma.refreshToken.deleteMany({ where: { OR: [{ familyId }, { id: familyId }] } })
}

/**
 * Ends every session of a user: refresh tokens are deleted, access tokens issued before
 * now stop being accepted, and the tokens made for scripts and agents are revoked. Used on password change/reset and role changes.
 */
export async function revokeAllSessions(userId: string, now: Date = new Date()): Promise<void> {
  const validAfter = new Date(Math.floor(now.getTime() / 1000) * 1000)
  await prisma.$transaction([
    prisma.refreshToken.deleteMany({ where: { userId } }),
    prisma.apiToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
    prisma.user.update({ where: { id: userId }, data: { sessionsValidAfter: validAfter } }),
  ])
}

/** Removes expired tokens and rotated ones past the reuse-detection horizon. */
export async function purgeRefreshTokens(now: Date = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() - REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
  const { count } = await prisma.refreshToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: horizon } }] },
  })
  return count
}

// ── Refresh-token cookie ─────────────────────────────────────────────────────
// The refresh token lives in an httpOnly cookie so page scripts (an XSS bug, a
// compromised dependency, an extension) can't read it and use it elsewhere.
// SameSite=Strict keeps browsers from sending it on cross-site requests (CSRF).

export const REFRESH_COOKIE = 'budgeteer_refresh'

export function refreshCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'strict' as const,
    // Secure whenever the browser reached us over HTTPS (behind a TLS-terminating
    // proxy too, via X-Forwarded-Proto); plain-HTTP LAN installs still work
    secure,
    // "/" because the browser sees the API under /api (nginx/Vite strip it)
    path: '/',
    maxAge: REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60,
  }
}
