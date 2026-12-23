import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { authenticate } from '../plugins/authenticate'
import { newApiToken } from '../lib/apiTokens'
import { verifyPassword } from '../lib/password'

const MAX_TOKENS = 20
const DAY_MS = 24 * 60 * 60 * 1000

const CreateApiTokenSchema = z.object({
  name: z.string().trim().min(1).max(100),
  scope: z.enum(['READ', 'WRITE']).default('READ'),
  // Null: works until it's revoked
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
  currentPassword: z.string().min(1),
})

const tokenSelect = { id: true, name: true, hint: true, scope: true, expiresAt: true, lastUsedAt: true, createdAt: true } as const

export async function apiTokenRoutes(fastify: FastifyInstance) {
  // GET /users/me/api-tokens — the user's tokens that aren't revoked, expired ones included
  fastify.get('/users/me/api-tokens', { preHandler: authenticate }, async (request, reply) => {
    const tokens = await prisma.apiToken.findMany({
      where: { userId: request.user.sub, revokedAt: null },
      select: tokenSelect,
      orderBy: { createdAt: 'desc' },
    })
    const now = new Date()
    return reply.send(tokens.map((t) => ({ ...t, isExpired: t.expiresAt !== null && t.expiresAt <= now })))
  })

  // POST /users/me/api-tokens — the only response that contains the token itself. Needs the
  // password, so an unattended browser or a stolen session can't make lasting access.
  fastify.post('/users/me/api-tokens', {
    preHandler: authenticate,
    config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const result = CreateApiTokenSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }
    const { name, scope, expiresInDays, currentPassword } = result.data
    const userId = request.user.sub

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } })
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return reply.status(400).send({ error: 'Current password is incorrect', code: 'WRONG_PASSWORD' })
    }
    if ((await prisma.apiToken.count({ where: { userId, revokedAt: null } })) >= MAX_TOKENS) {
      return reply.status(409).send({ error: `You can have ${MAX_TOKENS} tokens. Revoke one you no longer use first.`, code: 'TOO_MANY_API_TOKENS' })
    }

    const { token, tokenHash, hint } = newApiToken()
    const created = await prisma.apiToken.create({
      data: { userId, name, scope, tokenHash, hint, expiresAt: expiresInDays === null ? null : new Date(Date.now() + expiresInDays * DAY_MS) },
      select: tokenSelect,
    })
    return reply.status(201).send({ ...created, isExpired: false, token })
  })

  // DELETE /users/me/api-tokens/:tokenId — stops working right away
  fastify.delete('/users/me/api-tokens/:tokenId', { preHandler: authenticate }, async (request, reply) => {
    const { tokenId } = request.params as { tokenId: string }
    const { count } = await prisma.apiToken.updateMany({
      where: { id: tokenId, userId: request.user.sub, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    if (count === 0) return reply.status(404).send({ error: 'Token not found' })
    return reply.status(204).send()
  })
}
