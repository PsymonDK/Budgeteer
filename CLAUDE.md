# Personal Budgeteer

Self-hosted open-source household budget tracker. Pirate-themed (☠️).

> Full architecture, data model, and API reference: `@docs/architecture.md`

## Commands
```
npm install              # install all workspaces
npm run dev              # run api + web concurrently
npm run db:migrate       # run prisma migrations
npm run db:generate      # regenerate prisma client
npm run db:studio        # open prisma studio
npm run db:seed          # seed development data
npm run typecheck        # typecheck both apps (incl. API tests)
npm run lint             # ESLint, whole repo
npm run test             # API unit tests
npm run test:agents      # agent access end to end, against a running local copy (see CONTRIBUTING.md)
```

## Calculation rules
- ALL business logic calculations are done server-side, never in React components
- `monthlyEquivalent` is always calculated on save and stored in the database — never recalculated at render time
- Currency conversion is calculated server-side using stored rates
- The helpers in `apps/web/src/lib/constants.ts` (`calcMonthly`) and `apps/web/src/lib/danishTaxPreview.ts` (`calcDanishDeductions`, `calcDanishBonus`) may be used on the frontend ONLY for live previews in forms before submission
- Dashboard totals come from pre-aggregated API responses, not client-side math
- Income history chart data is aggregated server-side — the endpoint returns ready-to-display time series data

## Currency
- Base currency is set via env var `BASE_CURRENCY` (default: DKK)
- Past expenses lock their rate at payment date — never retroactively updated
- Future expenses use the latest available rate and recalculate when rates update
- All `monthlyEquivalent` values are always stored in base currency

## Income model
- Income is modelled as Jobs → SalaryRecords (history) + MonthlyOverrides + Bonuses
- Active salary for any month = most recent SalaryRecord where effectiveFrom <= that month
- Monthly override takes precedence over default salary for that specific month
- Bonuses are user-classified: excluded from budget, one-off, or spread annually (÷12)
- Income allocation to households is a % per job per budget year

## Data conventions
- All IDs use `cuid()`
- All monetary amounts stored as `Decimal(10,2)`
- Allocation percentages stored as `Decimal(5,2)`
- Docker installs sync the schema with `prisma db push`, which skips migration SQL: a migration that moves data out of a column before dropping or changing it must repeat that data step, guarded, in `docker/db-push-prepare.sql`
- Soft deletes via `isActive`, `endDate`, or `deletedAt` (trash, restorable) — never hard delete user or financial data
- Expenses, savings, salary records, overrides, bonuses and tax cards use `deletedAt`: the Prisma client in `apps/api/src/lib/prisma.ts` hides trashed rows from reads automatically, but nested includes, `_count` and relation filters must add `notDeleted` explicitly
- A changed expense price is a new line, by design: the old line ends and the new one starts, linked by `priceGroupId` (`apps/api/src/lib/priceLines.ts`). Code that carries expenses to a later year must use `linesForLaterYear`
- Retired budget years are read-only — never modify historical data

## API conventions
- REST, JSON
- Auth: JWT access token (15 min, kept in memory by the web client) + refresh token (7 days, httpOnly `budgeteer_refresh` cookie only, never in a body or `localStorage`), rotated on use
- All routes require authentication except `/auth/login`, `/auth/refresh`, `/auth/logout`, `/health`, `/config`, avatar images (`/uploads/avatars/`), reminder Mark-as-paid links (`/reminder-actions/:token`) and an agent's receipt upload (`/receipt-uploads/:token`); in the last two the token is the permission
- Access tokens (`bgt_…`, `lib/apiTokens.ts`) let scripts and AI agents call `GET` routes as an ordinary member. A new `GET` route that returns secrets or account settings must be added to `SESSION_ONLY_ROUTES`. MCP tools (`lib/mcpServer.ts`) go through the API's own routes, never the database. Tokens with the scope `WRITE` change data only by preparing and then saving an `AgentChange` (`routes/agentChanges.ts`); never open a write route to tokens directly. A new or changed MCP tool gets a test in `scripts/test-agents.mjs`
- System admin routes are prefixed `/admin/`; user management (`/users`) and `DELETE /households/:id` are also admin-only via `requireAdmin`
- Errors return `{ error: string, code?: string }` — add a machine-readable `code` when the client needs to react to the error (e.g. `BUDGET_YEAR_READ_ONLY`); unexpected errors are mapped by the global error handler
- Successful creates return the created object with 201
- Validation via Zod on all request bodies

## Frontend conventions
- Never put business logic or calculations in React components
- Server state managed with TanStack Query — no manual fetch calls
- Forms use controlled components with live preview via helpers in `apps/web/src/lib/constants.ts`
- All amounts displayed in base currency unless viewing a foreign currency expense detail
- Warnings (over-allocation, expenses > income, no savings) are soft — never block user actions

## Workflow
- Each feature maps to a GitHub issue
- Reference issues in commits: `feat: user login (#12)`
- Branch naming: `feature/AUTH-001-user-login`, `fix/EXP-003-delete-expense`
- Sprints tracked as GitHub Milestones
- Always update `CHANGELOG.md` when committing — add an entry under the current version describing what changed and why
- Always update `docs/architecture.md` when making architectural changes — new entities, new/removed API endpoints, schema changes, or stack changes
- When adding or removing directories from the project structure, always update `docker/Dockerfile.api` and `docker/Dockerfile.web` — both Dockerfiles copy source explicitly and must stay in sync with the repo layout

## Docs
- Architecture & data model: docs/architecture.md
