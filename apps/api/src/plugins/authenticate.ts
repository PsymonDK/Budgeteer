import { FastifyRequest, FastifyReply } from 'fastify'
import { prisma } from '../lib/prisma'
import { issuedBeforeRevocation } from '../lib/sessions'
import { APPLY_HEADER, apiTokenDenial, findApiToken, isApiToken, type ApiTokenIdentity } from '../lib/apiTokens'

// Augment @fastify/jwt so request.user is typed throughout the API
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: {
      sub: string
      email: string
      role: 'SYSTEM_ADMIN' | 'BOOKKEEPER' | 'USER'
    }
    user: {
      sub: string
      email: string
      role: 'SYSTEM_ADMIN' | 'BOOKKEEPER' | 'USER'
      iat?: number
    }
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set when the caller used an access token (a script or AI agent) instead of a session */
    apiToken?: ApiTokenIdentity
  }
}

// Routes a user with a temporary (admin-set) password may still call: enough to load
// their profile and choose a new password.
const PASSWORD_CHANGE_ALLOWED = new Set(['GET /users/me', 'POST /users/me/change-password'])

/**
 * Checks the token's user against the database on every request: the account must be
 * active, the token must post-date any session revocation, and a pending mandatory
 * password change blocks everything else. The role is taken from the database so a
 * demotion applies immediately instead of when the access token expires.
 */
async function verifyUserExists(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: request.user.sub },
    select: { id: true, isActive: true, role: true, mustChangePassword: true, sessionsValidAfter: true },
  })
  if (!user || !user.isActive || issuedBeforeRevocation(request.user.iat, user.sessionsValidAfter)) {
    reply.status(401).send({ error: 'Unauthorized' })
    return false
  }
  request.user.role = user.role

  if (user.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.has(`${request.method} ${request.routeOptions.url}`)) {
    reply.status(403).send({ error: 'You must change your password before continuing', code: 'PASSWORD_CHANGE_REQUIRED' })
    return false
  }
  return true
}

function bearerToken(request: FastifyRequest): string | undefined {
  return /^Bearer (.+)$/i.exec(request.headers.authorization ?? '')?.[1]
}

/**
 * Signs the request in with an access token. The token acts as its user but always as an
 * ordinary member, so one made by an administrator doesn't open other households.
 */
async function acceptApiToken(request: FastifyRequest, reply: FastifyReply, token: string): Promise<boolean> {
  const found = await findApiToken(token)
  if (!found) {
    reply.status(401).send({ error: 'This access token is not valid. It may have expired or been revoked.', code: 'INVALID_API_TOKEN' })
    return false
  }
  request.user = { sub: found.userId, email: found.email, role: 'USER' }
  request.apiToken = found
  return true
}

/** Accepts a signed-in user, or an access token on the routes its scope covers. */
export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const token = bearerToken(request)
  if (token && isApiToken(token)) {
    if (!(await acceptApiToken(request, reply, token))) return
    const denial = apiTokenDenial({
      method: request.method,
      routeUrl: request.routeOptions.url,
      scope: request.apiToken!.scope,
      applyKey: request.headers[APPLY_HEADER],
    })
    if (denial) return reply.status(403).send(denial)
    return
  }
  try {
    await request.jwtVerify()
  } catch (_err) {
    return reply.status(401).send({ error: 'Unauthorized' })
  }
  await verifyUserExists(request, reply)
}

/** Accepts only an access token, for the MCP endpoint. Each tool's own requests are then checked by `authenticate`. */
export async function requireApiToken(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const token = bearerToken(request)
  if (!token || !isApiToken(token)) {
    return reply.status(401).send({ error: 'Send an access token from your profile page as "Authorization: Bearer …"', code: 'API_TOKEN_REQUIRED' })
  }
  await acceptApiToken(request, reply, token)
}

export async function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  // An access token isn't a JWT, so it's refused here: admin routes need a session
  try {
    await request.jwtVerify()
  } catch (_err) {
    return reply.status(401).send({ error: 'Unauthorized' })
  }
  if (!(await verifyUserExists(request, reply))) return
  if (request.user.role !== 'SYSTEM_ADMIN') {
    return reply.status(403).send({ error: 'Forbidden' })
  }
}

