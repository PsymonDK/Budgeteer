# ☠️ Budgeteer

**Self-hosted household budget tracker.** Track recurring income and expenses across multiple households, split costs between members by income proportion, and spot patterns with visual dashboards — all on your own infrastructure.

---

## Features

- **Multi-household support** — manage budgets for separate households from one account
- **Income splitting** — costs divided between household members proportionally to their income contribution
- **Flexible expense frequencies** — weekly, fortnightly, monthly, quarterly, biannual, and annual expenses all normalised to a monthly equivalent
- **Budget years & simulations** — create future budgets or what-if simulations alongside your active year
- **Forecast** — see the coming months and years with planned raises, job changes, payslips and new prices, and open a month to see what changes and what each member transfers where
- **Savings tracking** — planned savings with per-member ownership splits and custom categories
- **Income flow diagram** — Sankey chart showing how each member's income flows into expense categories, savings, and surplus
- **Expense calendar** — yearly grid view showing exactly which months each charge hits
- **Year-over-year comparison** — side-by-side view of any two budget years or simulations
- **Multi-currency** — exchange rates synced daily from Danmarks Nationalbank; historical expenses lock their rate
- **Personal income management** — track jobs, salary history, monthly overrides, bonuses, and payslip import (CSV template or AI-assisted)
- **AI agents** — let an agent such as Claude Code read your budget over MCP and, if you allow it, enter payslips, expenses and savings you confirm in the chat
- **Admin panel** — manage users, households, currencies, and categories

---

## Self-hosting

### Requirements

- Docker and Docker Compose v2

### Install

**1. Download the deployment files**

```bash
mkdir budgeteer && cd budgeteer
curl -O https://raw.githubusercontent.com/PsymonDK/Budgeteer/main/deploy/docker-compose.yml
curl -O https://raw.githubusercontent.com/PsymonDK/Budgeteer/main/deploy/.env.example
cp .env.example .env
```

**2. Set your secrets**

Open `.env` and fill in the three required values:

```dotenv
# Generate with: openssl rand -hex 32
JWT_SECRET=

# Internal database password (never exposed outside Docker)
POSTGRES_PASSWORD=

# Your admin login password
ADMIN_PASSWORD=
```

Everything else is optional — the defaults work out of the box.

**3. Start**

```bash
docker compose up -d
```

Open **http://localhost:7272** and log in with your admin credentials.

On OpenMediaVault, use [`deploy/docker-compose.omv.yml`](deploy/docker-compose.omv.yml) instead (see the header of that file).

On first boot Budgeteer automatically sets up the database, creates your admin account, and seeds default categories and currencies. No manual setup required.

### Updating

```bash
docker compose pull && docker compose up -d
```

Schema changes are applied automatically on startup. See [deploy/README.md](deploy/README.md#updating) to switch an existing install to versioned migrations.

### Configuration

All configuration is via environment variables in `.env`. Required variables will prevent startup if missing.

| Variable | Required | Default | Description |
|---|---|---|---|
| `JWT_SECRET` | Yes | — | Auth signing key. Generate with `openssl rand -hex 32` |
| `POSTGRES_PASSWORD` | Yes | — | Internal database password |
| `ADMIN_PASSWORD` | Yes | — | Password for the initial admin account |
| `ADMIN_EMAIL` | No | `admin@budgeteer.local` | Email for the initial admin account |
| `ADMIN_NAME` | No | `Admin` | Display name for the initial admin account |
| `APP_PORT` | No | `7272` | Host port the web UI is served on |
| `PUBLIC_URL` | No | `http://localhost:7272` | The URL your browser uses to reach the app. Change this when accessing via a hostname, IP, or reverse proxy (e.g. `https://budget.yourdomain.com`). Used as the allowed CORS origin (`CORS_ORIGIN` is a fallback when it is unset) |
| `SETTINGS_ENCRYPTION_KEY` | No | derived from `JWT_SECRET` | Encrypts secrets stored in the database, such as the SMTP password for email reminders (Admin → Notifications). Generate with `openssl rand -hex 32`. Without it, changing `JWT_SECRET` means entering the SMTP password again |
| `BASE_CURRENCY` | No | `DKK` | Base currency for all calculations and display. Must be a currency Danmarks Nationalbank publishes rates for |
| `TZ` | No | `Europe/Copenhagen` | Time zone that decides when a day, month and budget year begin, and when reminders go out |
| `SEED_DEMO_DATA` | No | `false` | Set to `true` to populate demo households on first boot |
| `API_RATE_LIMIT_ENABLED` | No | `true` | Enables global API rate limiting. Local dev compose defaults this to `false` to avoid locking out the web UI during testing |
| `API_RATE_LIMIT_MAX` | No | `1000` | Maximum requests per rate-limit window for each signed-in user, or per address when signed out |
| `API_RATE_LIMIT_WINDOW` | No | `15 minutes` | Rate-limit window when rate limiting is enabled |
| `TRUST_PROXY` | No | `loopback,uniquelocal` | Proxies whose `X-Forwarded-For` the API trusts for the client IP (rate limiting). Default trusts loopback and private networks (the bundled nginx and LAN reverse proxies). Set to a specific address or `false` to tighten |
| `SCHEMA_SYNC_MODE` | No | `push` | Container startup schema sync mode: `push`, `migrate`, `skip`, or explicit `force-push` for Prisma `--accept-data-loss` |
| `UPLOAD_DIR` | No | `./uploads` | Local API storage for avatars and receipt originals. Docker deployments mount `/app/uploads` as a persistent volume |
| `RECEIPT_OCR_LANG` | No | `eng` | Tesseract language code for server-side receipt OCR. Install the matching language data in custom images |
| `RECEIPT_OCR_MAX_PDF_PAGES` | No | `3` | Maximum scanned PDF pages rendered and OCR'd per receipt upload |
| `RECEIPT_OCR_PDF_DPI` | No | `200` | DPI used when rendering scanned PDF receipts before OCR |
| `RECEIPT_OCR_PSM` | No | `6` | Tesseract page segmentation mode for receipt image OCR |
| `RECEIPT_OCR_TIMEOUT_MS` | No | `45000` | Time limit for a single OCR tool run (tesseract, PDF rendering) |
| `RECEIPT_OCR_TOTAL_TIMEOUT_MS` | No | `120000` | Time budget for all OCR attempts on one receipt; the best result so far is used when it runs out |
| `RECEIPT_OCR_MAX_PIXELS` | No | `60000000` | Images larger than this (width × height) are not OCR'd, guarding against decompression bombs |
| `RECEIPT_OCR_PREPROCESS` / `RECEIPT_OCR_PYTHON` | No | on / `python3` | Set `RECEIPT_OCR_PREPROCESS=false` to skip the Pillow preprocessing step; `RECEIPT_OCR_PYTHON` picks the interpreter |
| `LOCAL_AI_BASE_URL` | No | — | Optional local/self-hosted model endpoint for receipt cleanup/classification. Hosted AI endpoints are rejected for receipts |
| `LOCAL_AI_MODEL` | No | — | Optional local model name used with `LOCAL_AI_BASE_URL` for receipt enhancement |
| `RECEIPT_AI_CATEGORIZE` | No | `false` | Set to `true` to let the configured local model suggest categories for otherwise unclassified receipt lines |
| `ANTHROPIC_API_KEY` | No | — | Enables AI-assisted payslip parsing. See [AI payslip parsing](#ai-payslip-parsing) below |

### Reverse proxy

If you're running behind Nginx Proxy Manager, Traefik, or similar, set `PUBLIC_URL` in your `.env` to the public URL (e.g. `https://budget.yourdomain.com`) and point your reverse proxy to port `7272`.

### Install on your phone

Budgeteer can be installed as an app, so it opens from the home screen in its own window without the browser's address bar. It needs HTTPS, so serve it through a reverse proxy with a certificate (see above); on plain HTTP it only works in a browser tab.

Where the browser supports it, Budgeteer offers the install itself: an **Install app** button in the menu, a one-time hint on phones, and Profile → Preferences → App. Otherwise use the browser:

- **Android (Chrome)**: open Budgeteer, then menu (⋮) → **Install app** (or **Add to home screen** → **Install**).
- **iPhone / iPad (Safari)**: Share → **Add to Home Screen**.
- **Desktop (Chrome / Edge)**: the install icon at the right of the address bar.

The installed app is the same web app: it updates with every deploy and needs a connection to your server. Without one it shows an offline page; no budget data is stored on the device.

See [deploy/README.md](deploy/README.md) for backup/restore instructions.

### AI agents and scripts

An AI agent can read your budget, and make changes if you allow it, through the Model Context Protocol (MCP). Under **Profile → Access**, create a token; the app then shows the command for Claude Code and the address for other agents:

```bash
claude mcp add --scope user --transport http budgeteer http://192.168.1.10:7272/api/mcp --header "Authorization: Bearer bgt_..."
```

- Tokens act as the user who made them, in that user's households only. They never have administrator rights.
- A token is read-only unless you choose **Read and make changes** when creating it. The agent can then add, change and remove expenses, savings and your own payslips, salaries, tax cards and bonuses, use a payslip as the tax card and the salary from then on, add or change a job and its share to a household, mark manual payments and the household's transfer as paid, take a payment off the month's list, and restore what was removed. Marking only records a payment; no money is moved. It is told to show you each change with old and new values, and to save only after you say yes in the chat. Budgeteer can't see the chat, so check the figures before you answer, and keep your agent's own approval prompt on for the `save_changes` tool.
- **Profile → Access** lists what agents changed and can undo each change.
- The agent has to reach your server. On your own devices that works over the home network, Tailscale or a VPN. Cloud chats connect from their provider's servers and would need a public HTTPS address; opening Budgeteer to the internet for that isn't recommended.
- The agent can add receipts: "Add the receipts in my Downloads folder". Each photo or PDF (JPEG, PNG or PDF, up to 10 MB) becomes a draft that you review under **Receipts**. This works with agents that can run commands on the computer that has the files, such as Claude Code. A picture you only paste into a chat can't be sent on.
- What an agent reads is sent to its AI provider, unless the model runs on your own hardware.
- On plain HTTP the token travels unencrypted, so use HTTPS, Tailscale or a VPN outside your home network.
- Changing your password revokes all your tokens.

Example: "Here is my December payslip, please enter it" followed by the text or the file. The agent answers with the values it would save and anything that looks odd.

Or do a whole month at once: "Here are my payslips and bills for December, what is missing in Budgeteer?" The agent compares them with what the month expects and shows one numbered list, so you can answer "yes" or "all but 3". For a bill with a new price, it asks whether that price is for one month, from that month on, or for the whole year.

Scripts can use the same token on the API's `GET` routes, for example `curl -H "Authorization: Bearer bgt_..." http://192.168.1.10:7272/api/me/summary`. The routes are listed in [docs/architecture.md](docs/architecture.md#api-structure).

### AI payslip parsing

Budgeteer can use Claude to extract salary and deduction data from a payslip image, PDF, or pasted text. This is entirely opt-in — users must explicitly consent before any payslip data leaves the system.

To enable it, add your Anthropic API key to `.env`:

```dotenv
ANTHROPIC_API_KEY=sk-ant-...
```

If the key is not set, the AI import tab is hidden and the endpoint returns `503 AI_NOT_CONFIGURED`. The CSV template and manual entry import paths always work without it.

---

## Development

### Requirements

- Node.js 22+
- PostgreSQL (or use the Docker Compose dev setup: `docker-compose.dev.yml`)

### Setup

```bash
git clone https://github.com/PsymonDK/Budgeteer.git
cd Budgeteer
cp .env.example .env   # edit DATABASE_URL and other vars as needed
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

To spin up a local Postgres instance instead of installing it bare-metal:

```bash
docker compose -f docker-compose.dev.yml up postgres -d
```

The API runs on `http://localhost:3001` and the web app on `http://localhost:5173`.

### Docker dev environment (full stack in containers)

`docker-compose.dev.yml` builds and runs the entire stack — Postgres, API, and web — from source, without needing Node.js installed locally.

**1. Build and start**

```bash
docker compose -f docker-compose.dev.yml up --build
```

The app is available at **http://localhost:7272**. Default credentials: `admin@budgeteer.local` / `changeme123`.

**2. Override settings (optional)**

The dev compose file reads from a `.env` file in the project root. The defaults work out of the box, but you can override any of these:

```dotenv
JWT_SECRET=dev-secret-change-in-production
ADMIN_EMAIL=admin@budgeteer.local
ADMIN_PASSWORD=changeme123
ADMIN_NAME=Admin
SEED_DEMO_DATA=false
BASE_CURRENCY=DKK
APP_PORT=7272
```

**Behind a TLS-intercepting proxy** (e.g. a corporate gateway): point `EXTRA_CA_FILE` at the proxy's root CA (PEM) in `.env`. It is used only while building the images and never ends up in them; certificate checks stay on.

```dotenv
EXTRA_CA_FILE=/path/to/corporate-root-ca.pem
```

**3. Rebuild after code changes**

```bash
docker compose -f docker-compose.dev.yml up --build
```

**4. Stop and clean up**

```bash
docker compose -f docker-compose.dev.yml down        # stop, keep data
docker compose -f docker-compose.dev.yml down -v     # stop and delete database volume
```
To enable AI payslip parsing locally, add `ANTHROPIC_API_KEY` to your `.env`. It is optional — all other features work without it.

### Commands

| Command | Description |
|---|---|
| `npm run dev` | Start API + web concurrently |
| `npm run build` | Build both apps |
| `npm run db:migrate` | Run Prisma migrations |
| `npm run db:generate` | Regenerate Prisma client |
| `npm run db:seed` | Seed admin account, categories, and currencies |
| `npm run db:studio` | Open Prisma Studio |

See [docs/architecture.md](docs/architecture.md) for the full data model and API reference.

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router v7, Recharts, D3/Sankey, Lucide React, Sonner |
| Backend | Node.js, TypeScript, Fastify, Prisma ORM, Zod, node-cron, @anthropic-ai/sdk |
| Database | PostgreSQL 16 |
| Auth | JWT + refresh tokens |
| Infrastructure | Docker, nginx |

---

## License

MIT
