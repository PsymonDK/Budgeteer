import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { reminderPreferenceFields } from '../lib/notificationSchemas'
import { checkWebhookUrl } from '../lib/safeHttp'
import { encryptSecret } from '../lib/secretBox'
import { loadSystemSettings } from '../lib/notificationSettings'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { prisma } from '../lib/prisma'
import { hashPassword, verifyPassword } from '../lib/password'
import { authenticate, requireAdmin } from '../plugins/authenticate'
import { ACCESS_TOKEN_TTL, REFRESH_COOKIE, issueSession, refreshCookieOptions, revokeAllSessions } from '../lib/sessions'

const UpdateMeSchema = z
  .object({
    name: z.string().min(1),
    email: z.email(),
    currentPassword: z.string(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { message: 'At least one field is required' })

export const UpdatePreferencesSchema = z
  .object({
    defaultHouseholdId: z.string().nullable(),
    preferredCurrency: z.string().min(1).max(10),
    notifyOverAllocation: z.boolean(),
    notifyExpensesExceedIncome: z.boolean(),
    notifyNoSavings: z.boolean(),
    notifyUncategorised: z.boolean(),
    showDashboardSparklines: z.boolean(),
    ...reminderPreferenceFields,
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { message: 'At least one field is required' })

const CreateUserSchema = z.object({
  email: z.email(),
  name: z.string().min(1),
  password: z.string().min(8).optional(),
  isProxy: z.boolean().optional(),
})

const UpdateUserSchema = z
  .object({
    name: z.string().min(1),
    email: z.email(),
    isActive: z.boolean(),
    isProxy: z.boolean(),
    role: z.enum(['SYSTEM_ADMIN', 'BOOKKEEPER', 'USER']),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { message: 'At least one field is required' })

// Fields we expose on user objects — never return passwordHash
const userSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  isProxy: true,
  avatarUrl: true,
  mustChangePassword: true,
  createdAt: true,
} as const

export async function userRoutes(fastify: FastifyInstance) {
  // GET /users — scoped by role:
  //   SYSTEM_ADMIN / BOOKKEEPER → full user list (needed for admin management)
  //   Regular user / household admin → minimal list of active non-admin users (for member-invite picker)
  fastify.get('/users', { preHandler: authenticate }, async (request, reply) => {
    const { role } = request.user
    if (role === 'SYSTEM_ADMIN' || role === 'BOOKKEEPER') {
      const users = await prisma.user.findMany({
        select: userSelect,
        orderBy: { createdAt: 'asc' },
      })
      return reply.send(users)
    }
    const users = await prisma.user.findMany({
      where: { isActive: true, role: 'USER', isProxy: false },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    })
    return reply.send(users)
  })

  // POST /users — create a new user (admin only)
  fastify.post('/users', { preHandler: requireAdmin }, async (request, reply) => {
    const result = CreateUserSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }
    const { email, name, password, isProxy } = result.data

    if (!isProxy && !password) {
      return reply.status(400).send({ error: 'Password is required for non-proxy users' })
    }

    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      return reply.status(409).send({ error: 'Email already in use' })
    }

    const passwordHash = isProxy
      ? await hashPassword(crypto.randomUUID())
      : await hashPassword(password!)
    const newUser = await prisma.user.create({
      data: { email, name, passwordHash, mustChangePassword: !isProxy, isProxy: isProxy ?? false },
      select: userSelect,
    })
    await prisma.userPreferences.create({ data: { userId: newUser.id } })

    return reply.status(201).send(newUser)
  })

  // PUT /users/:id — edit name/email or deactivate (admin only)
  fastify.put('/users/:id', { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateUserSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const existing = await prisma.user.findUnique({ where: { id } })
    if (!existing) {
      return reply.status(404).send({ error: 'User not found' })
    }

    // An admin can't lock themselves out; another admin has to do it, so one always remains
    if (id === request.user.sub) {
      const { role, isActive, isProxy } = result.data
      if ((role !== undefined && role !== existing.role) || isActive === false || isProxy === true) {
        return reply.status(400).send({ error: "You can't change your own role or deactivate your own account. Ask another administrator.", code: 'SELF_LOCKOUT' })
      }
    }

    // Check email uniqueness if changing it
    if (result.data.email && result.data.email !== existing.email) {
      const taken = await prisma.user.findUnique({ where: { email: result.data.email } })
      if (taken) {
        return reply.status(409).send({ error: 'Email already in use' })
      }
    }

    // Guard: proxy users cannot be assigned elevated roles
    if (result.data.role && result.data.role !== 'USER') {
      const target = await prisma.user.findUnique({ where: { id } })
      if (target?.isProxy) return reply.status(400).send({ error: 'Proxy users cannot be assigned elevated roles' })
    }

    const user = await prisma.user.update({
      where: { id },
      data: result.data,
      select: userSelect,
    })

    // A role change, deactivation, or conversion to a (login-less) proxy must take
    // effect now, not when the user's tokens expire
    const roleChanged = result.data.role !== undefined && result.data.role !== existing.role
    const deactivated = result.data.isActive === false && existing.isActive
    const madeProxy = result.data.isProxy === true && !existing.isProxy
    if (roleChanged || deactivated || madeProxy) await revokeAllSessions(id)

    return reply.send(user)
  })

  // POST /users/:id/reset-password — admin only, sets new password + mustChangePassword
  fastify.post('/users/:id/reset-password', { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = z.object({ password: z.string().min(8) }).safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const existing = await prisma.user.findUnique({ where: { id } })
    if (!existing) return reply.status(404).send({ error: 'User not found' })

    const passwordHash = await hashPassword(result.data.password)
    const user = await prisma.user.update({
      where: { id },
      data: { passwordHash, mustChangePassword: true },
      select: userSelect,
    })
    // Sign the user out everywhere: a reset usually means the old password leaked
    await revokeAllSessions(id)
    return reply.send(user)
  })

  // GET /users/me — returns current user + preferences
  fastify.get('/users/me', { preHandler: authenticate }, async (request, reply) => {
    const { sub: userId } = request.user
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...userSelect,
        preferences: {
          select: {
            preferredCurrency: true,
            defaultHouseholdId: true,
            notifyOverAllocation: true,
            notifyExpensesExceedIncome: true,
            notifyNoSavings: true,
            notifyUncategorised: true,
            showDashboardSparklines: true,
            reminderInApp: true,
            reminderEmail: true,
            reminderEmailAddress: true,
            reminderWebhook: true,
            reminderWebhookUrl: true,
            reminderLeadDays: true,
            reminderDigestTime: true,
          },
        },
      },
    })
    if (!user) return reply.status(404).send({ error: 'User not found' })
    return reply.send(user)
  })

  // PUT /users/me — update name and/or email (email change requires currentPassword)
  fastify.put('/users/me', { preHandler: authenticate }, async (request, reply) => {
    const { sub: userId } = request.user
    const result = UpdateMeSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const user = await prisma.user.findUnique({ where: { id: userId } })
    if (!user) return reply.status(404).send({ error: 'User not found' })

    const { name, email, currentPassword } = result.data

    // Email change requires password verification
    if (email && email !== user.email) {
      if (!currentPassword) {
        return reply.status(400).send({ error: 'currentPassword is required to change email' })
      }
      const valid = await verifyPassword(currentPassword, user.passwordHash)
      if (!valid) return reply.status(400).send({ error: 'Current password is incorrect' })

      const taken = await prisma.user.findUnique({ where: { email } })
      if (taken) return reply.status(409).send({ error: 'Email already in use' })
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name !== undefined && { name }),
        ...(email !== undefined && { email }),
      },
      select: userSelect,
    })
    return reply.send(updated)
  })

  // PUT /users/me/preferences — update preferences (partial)
  fastify.put('/users/me/preferences', { preHandler: authenticate }, async (request, reply) => {
    const { sub: userId } = request.user
    const result = UpdatePreferencesSchema.safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const { reminderWebhookSecret, ...fields } = result.data
    // A webhook URL must be allowed to reach where it points
    if (fields.reminderWebhookUrl) {
      const problem = checkWebhookUrl(fields.reminderWebhookUrl, (await loadSystemSettings()).webhookAllowPrivateNetwork)
      if (problem) return reply.status(400).send({ error: problem, code: 'WEBHOOK_URL_NOT_ALLOWED' })
    }
    const data = {
      ...fields,
      ...(reminderWebhookSecret !== undefined && { reminderWebhookSecretEncrypted: reminderWebhookSecret === null ? null : encryptSecret(reminderWebhookSecret) }),
    }

    const { reminderWebhookSecretEncrypted, ...prefs } = await prisma.userPreferences.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    })
    // Secrets are never returned, only whether one is set
    return reply.send({ ...prefs, reminderWebhookSecretSet: !!reminderWebhookSecretEncrypted })
  })

  // POST /users/me/change-password — authenticated user changes their own password
  fastify.post('/users/me/change-password', { preHandler: authenticate }, async (request, reply) => {
    const result = z.object({
      currentPassword: z.string(),
      newPassword: z.string().min(8),
    }).safeParse(request.body)
    if (!result.success) {
      return reply.status(400).send({ error: 'Invalid request body', details: z.flattenError(result.error) })
    }

    const { sub: userId } = request.user
    const user = await prisma.user.findUnique({ where: { id: userId } })
    if (!user) return reply.status(404).send({ error: 'User not found' })

    const valid = await verifyPassword(result.data.currentPassword, user.passwordHash)
    if (!valid) return reply.status(400).send({ error: 'Current password is incorrect' })

    const passwordHash = await hashPassword(result.data.newPassword)
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: false },
      select: userSelect,
    })

    // End every other session (a stolen token stops working) and hand this client a
    // fresh pair so it stays signed in.
    await revokeAllSessions(userId)
    const session = await issueSession(user, (payload) => fastify.jwt.sign(payload, { expiresIn: ACCESS_TOKEN_TTL }))
    reply.setCookie(REFRESH_COOKIE, session.refreshToken, refreshCookieOptions(request.protocol === 'https'))
    return reply.send({ ...updated, accessToken: session.accessToken })
  })

  // POST /users/me/avatar — upload avatar image
  fastify.post('/users/me/avatar', { preHandler: authenticate }, async (request, reply) => {
    const { sub: userId } = request.user
    const UPLOAD_DIR = process.env.UPLOAD_DIR ?? './uploads'

    const data = await request.file()
    if (!data) return reply.status(400).send({ error: 'No file uploaded' })

    const allowed = ['image/jpeg', 'image/png', 'image/webp']
    if (!allowed.includes(data.mimetype)) {
      return reply.status(400).send({ error: 'Invalid file type. Use JPG, PNG, or WebP.' })
    }

    const ext = data.mimetype === 'image/png' ? 'png' : data.mimetype === 'image/webp' ? 'webp' : 'jpg'
    const avatarDir = path.resolve(UPLOAD_DIR, 'avatars')
    fs.mkdirSync(avatarDir, { recursive: true })

    // Delete any existing avatar for this user
    for (const existing of ['jpg', 'png', 'webp']) {
      const fp = path.join(avatarDir, `${userId}.${existing}`)
      if (fs.existsSync(fp)) fs.unlinkSync(fp)
    }

    const filePath = path.join(avatarDir, `${userId}.${ext}`)
    const buffer = await data.toBuffer()
    fs.writeFileSync(filePath, buffer)

    const avatarUrl = `/uploads/avatars/${userId}.${ext}`
    const user = await prisma.user.update({
      where: { id: userId },
      data: { avatarUrl },
      select: userSelect,
    })
    return reply.send({ avatarUrl: user.avatarUrl })
  })

  // DELETE /users/me/avatar — remove avatar
  fastify.delete('/users/me/avatar', { preHandler: authenticate }, async (request, reply) => {
    const { sub: userId } = request.user
    const UPLOAD_DIR = process.env.UPLOAD_DIR ?? './uploads'
    const avatarDir = path.resolve(UPLOAD_DIR, 'avatars')

    for (const ext of ['jpg', 'png', 'webp']) {
      const fp = path.join(avatarDir, `${userId}.${ext}`)
      if (fs.existsSync(fp)) fs.unlinkSync(fp)
    }

    await prisma.user.update({ where: { id: userId }, data: { avatarUrl: null } })
    return reply.send({ avatarUrl: null })
  })
}
