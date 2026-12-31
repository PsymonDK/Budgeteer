import './env'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import fastifyMultipart from '@fastify/multipart'
import fs from 'fs'
import path from 'path'
import cron from 'node-cron'
import { authRoutes } from './routes/auth'
import { userRoutes } from './routes/users'
import { householdRoutes } from './routes/households'
import { categoryRoutes } from './routes/categories'
import { budgetYearRoutes } from './routes/budgetYears'
import { expenseRoutes } from './routes/expenses'
import { jobRoutes } from './routes/jobs'
import { dashboardRoutes } from './routes/dashboard'
import { compareRoutes } from './routes/compare'
import { forecastRoutes } from './routes/forecast'
import { savingsRoutes } from './routes/savings'
import { currencyRoutes } from './routes/currencies'
import { profileRoutes } from './routes/profile'
import { accountRoutes } from './routes/accounts'
import { budgetTransferRoutes } from './routes/budgetTransfers'
import { automationRoutes } from './routes/automations'
import { payslipRoutes } from './routes/payslips'
import { receiptRoutes } from './routes/receipts'
import { receiptTrainingRoutes } from './routes/receiptTraining'
import { occurrenceRoutes } from './routes/occurrences'
import { reminderRoutes } from './routes/reminders'
import { notificationSettingsRoutes } from './routes/notificationSettings'
import { reminderActionRoutes } from './routes/reminderActions'
import { purgeActionTokens } from './lib/reminderActions'
import { purgeNotificationDeliveries, runReminderDigests } from './lib/reminderDigests'
import { apiTokenRoutes } from './routes/apiTokens'
import { agentChangeRoutes, purgePreparedChanges } from './routes/agentChanges'
import { mcpRoutes } from './routes/mcp'
import { trashRoutes } from './routes/trash'
import { syncRates, BASE_CURRENCY } from './lib/currency'
import { runAllEnabledAutomations } from './lib/automations'
import { runBudgetYearLifecycle } from './lib/budgetYearLifecycle'
import { purgeRefreshTokens } from './lib/sessions'
import { correctStoredAverages } from './lib/priceLines'
import { startSetAsideHistory } from './lib/budgetTransfer'
import { runTransferAutoPay } from './lib/transferAutoPay'
import { prisma } from './lib/prisma'
import { toErrorResponse, withErrorCode } from './lib/errors'

// The product version lives in the repo-root package.json (copied into the image)
const VERSION = readProductVersion()

function readProductVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8')) as { version?: string }
    return pkg.version ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

// The API normally sits behind nginx. Trust X-Forwarded-For only from loopback and
// private networks (the Docker network) so request.ip — and with it rate limiting —
// is the real client, while a directly exposed API can't have its IP spoofed.
const trustProxy = process.env.TRUST_PROXY ?? 'loopback,uniquelocal'
const app = Fastify({ logger: true, trustProxy: trustProxy === 'false' ? false : trustProxy })

app.setErrorHandler((error, request, reply) => {
  const { statusCode, body } = toErrorResponse(error)
  if (statusCode >= 500) request.log.error({ err: error }, 'Unhandled error')
  return reply.status(statusCode).send(body)
})

app.addHook('preSerialization', async (_request, reply, payload) => withErrorCode(reply.statusCode, payload))

const rateLimitEnabled = process.env.API_RATE_LIMIT_ENABLED !== 'false'
const DEFAULT_RATE_LIMIT_MAX = 1000
const rateLimitMax = Number(process.env.API_RATE_LIMIT_MAX || DEFAULT_RATE_LIMIT_MAX)
const rateLimitWindow = process.env.API_RATE_LIMIT_WINDOW || '15 minutes'

// Plugins
app.register(cors, {
  origin: process.env.PUBLIC_URL ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173',
})

const jwtSecret = process.env.JWT_SECRET
if (!jwtSecret) throw new Error('JWT_SECRET environment variable is required')

app.register(jwt, { secret: jwtSecret })
// Carries the refresh token (httpOnly, see lib/sessions.ts)
app.register(cookie)

// Security headers
app.register(helmet)

// Rate limiting. Local Docker dev can disable this because the web UI can
// produce many same-origin API calls through one local/proxy address.
if (rateLimitEnabled) {
  app.register(rateLimit, {
    max: Number.isFinite(rateLimitMax) && rateLimitMax > 0 ? rateLimitMax : DEFAULT_RATE_LIMIT_MAX,
    timeWindow: rateLimitWindow,
    // Per signed-in user, so a household behind one address doesn't share a limit.
    // Requests without a valid session count per address (login and refresh always do), and so
    // do scripts and agents with an access token.
    keyGenerator: (request) => {
      const token = request.headers.authorization?.replace(/^Bearer /, '')
      if (!token) return request.ip
      try {
        return `user:${app.jwt.verify<{ sub: string }>(token).sub}`
      } catch {
        return request.ip
      }
    },
  })
} else {
  app.log.warn('API rate limiting disabled by API_RATE_LIMIT_ENABLED=false')
}

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? './uploads'
fs.mkdirSync(path.resolve(UPLOAD_DIR, 'avatars'), { recursive: true })
fs.mkdirSync(path.resolve(UPLOAD_DIR, 'receipts'), { recursive: true })

app.register(fastifyMultipart, { limits: { fileSize: 10 * 1024 * 1024 } })
app.register(fastifyStatic, {
  root: path.resolve(UPLOAD_DIR, 'avatars'),
  prefix: '/uploads/avatars/',
  decorateReply: false,
})

// Routes
app.register(authRoutes)
app.register(userRoutes)
app.register(householdRoutes)
app.register(categoryRoutes)
app.register(accountRoutes)
app.register(budgetYearRoutes)
app.register(expenseRoutes)
app.register(jobRoutes)
app.register(dashboardRoutes)
app.register(compareRoutes)
app.register(forecastRoutes)
app.register(savingsRoutes)
app.register(currencyRoutes)
app.register(profileRoutes)
app.register(budgetTransferRoutes)
app.register(occurrenceRoutes)
app.register(reminderRoutes)
app.register(notificationSettingsRoutes)
app.register(reminderActionRoutes)
app.register(trashRoutes)
app.register(automationRoutes)
app.register(payslipRoutes)
app.register(receiptRoutes)
app.register(receiptTrainingRoutes)
app.register(apiTokenRoutes)
app.register(agentChangeRoutes)
app.register(mcpRoutes, { version: VERSION })

// Health check
app.get('/health', async () => {
  return { status: 'ok', version: VERSION }
})

// App config (public, no auth required)
app.get('/config', async () => {
  return { baseCurrency: BASE_CURRENCY }
})

// Start
const start = async () => {
  try {
    const port = Number(process.env.API_PORT) || 3001
    await app.listen({ port, host: '0.0.0.0' })
    console.log(`API v${VERSION} running on port ${port}`)

    // Seed currency rates on first boot if table is empty
    const rateCount = await prisma.currencyRate.count()
    if (rateCount === 0) {
      try {
        const count = await syncRates()
        app.log.info(`Initial currency rate sync: ${count} currencies loaded`)
      } catch (err) {
        app.log.warn({ err }, 'Initial currency sync failed — rates will load on next daily sync')
      }
    }

    const corrected = await correctStoredAverages().catch((err) => app.log.error({ err }, 'Correcting stored averages failed'))
    if (corrected) app.log.info(`Corrected the monthly average of ${corrected} expense(s) with a first or last month`)

    // Budget-year statuses follow the calendar (FUTURE → ACTIVE → RETIRED). Run now in
    // case the server was down over New Year, and daily after midnight.
    const runLifecycle = () =>
      runBudgetYearLifecycle()
        .then((n) => { if (n > 0) app.log.info(`Budget-year lifecycle: ${n} year(s) activated`) })
        .catch((err) => app.log.error({ err }, 'Budget-year lifecycle failed'))
    await runLifecycle()
    cron.schedule('5 0 * * *', runLifecycle)

    // Expired refresh tokens are never used again; keep the table small
    const purgeTokens = () =>
      purgeRefreshTokens()
        .then((n) => { if (n > 0) app.log.info(`Purged ${n} expired refresh token(s)`) })
        .catch((err) => app.log.error({ err }, 'Refresh token purge failed'))
    await purgeTokens()
    cron.schedule('10 0 * * *', purgeTokens)

    // Automatic (standing-order) transfers are marked paid on their due day. Run now to
    // catch up after downtime, and daily after midnight.
    const autoPayTransfers = () =>
      runTransferAutoPay()
        .then((n) => { if (n > 0) app.log.info(`Marked ${n} automatic transfer(s) paid`) })
        .catch((err) => app.log.error({ err }, 'Automatic transfer marking failed'))
    await autoPayTransfers()
    cron.schedule('15 0 * * *', autoPayTransfers)

    // After that, so transfers that are already due keep the amount they were made with
    await startSetAsideHistory()
      .then((n) => { if (n > 0) app.log.info(`Worked out what was set aside so far for ${n} budget(s)`) })
      .catch((err) => app.log.error({ err }, 'Working out what was set aside failed'))

    // Reminder digests for manual payments: each member's goes out once their digest time has
    // come, at most once per channel per day. Checked every 15 minutes; old log rows go daily.
    cron.schedule('*/15 * * * *', () => {
      runReminderDigests()
        .then((n) => { if (n > 0) app.log.info(`Sent ${n} reminder digest(s)`) })
        .catch((err) => app.log.error({ err }, 'Reminder digests failed'))
    })
    cron.schedule('20 0 * * *', () => {
      purgeNotificationDeliveries()
        .then((n) => { if (n > 0) app.log.info(`Purged ${n} old notification deliveries`) })
        .catch((err) => app.log.error({ err }, 'Notification delivery purge failed'))
      purgeActionTokens()
        .then((n) => { if (n > 0) app.log.info(`Purged ${n} expired Mark-as-paid links`) })
        .catch((err) => app.log.error({ err }, 'Mark-as-paid link purge failed'))
    })

    // Changes an agent prepared but nobody saved
    cron.schedule('25 * * * *', () => {
      purgePreparedChanges()
        .then((n) => { if (n > 0) app.log.info(`Purged ${n} unsaved agent change(s)`) })
        .catch((err) => app.log.error({ err }, 'Agent change purge failed'))
    })

    // Monthly budget transfer snapshot on the 1st of each month at 00:00
    cron.schedule('0 0 1 * *', () => {
      runAllEnabledAutomations('SCHEDULE').catch((err) =>
        app.log.error({ err }, 'monthly_transfer_snapshot automation failed'),
      )
    })

    // Daily currency rate sync at 06:00
    cron.schedule('0 6 * * *', async () => {
      try {
        const count = await syncRates()
        app.log.info(`Currency rates synced: ${count} currencies updated`)
      } catch (err) {
        app.log.error({ err }, 'Failed to sync currency rates')
      }
    })
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}

start()
