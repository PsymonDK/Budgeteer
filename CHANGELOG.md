# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [0.68.1] - 2026-12-31 — Forward-looking transfers match the cost

### Fixed
- **Forward-looking transfers match the year's cost (#354)** — the monthly transfer now counts what was already set aside. Before, an expense that starts later in the year was set aside for too much, and one that ends early for too little. The amount no longer creeps up before an expense starts: a planned change is spread evenly from the month you enter it. A yearly bill entered in the middle of the year is covered in full by the time the year ends. After updating, the remaining months make up for what earlier months set aside too much or too little. Transfers that are paid or from past months don't change, and households with another budget model see no difference.

## [0.68.0] - 2026-12-31 — Look into the coming months

### Added
- **Open a month in the forecast (#350)** — click a month on the **Forecast** page to see what changes since the month before, what each member transfers to which account, and income and expenses by category. It is for looking ahead only; nothing can be marked as paid there. A dot marks the months in which something changes.
- **Forecast for the rest of this year (#350)** — the forecast now also covers the current year, from this month on.
- **Next change on the dashboard (#350)** — the dashboard names the next month in which a salary or an expense changes, and links to it in the forecast.

### Changed
- **The forecast follows expenses that change during the year (#350)** — new prices, and expenses that start or end, are listed next to the income changes. For forward-looking households the forecast now shows what each month's transfer will be instead of the yearly average, so it matches Monthly obligations when the month comes.

## [0.67.0] - 2026-12-27 — Agents add receipts

### Added
- **Agents can add receipts (#344)** — ask an agent to add a receipt from a photo or PDF on your computer. Budgeteer reads it as usual and it becomes a draft that you review and confirm under Receipts. Agents can't change its categories or confirm it. This needs an agent that can run commands where the file is, such as Claude Code.

### Fixed
- **Receipt files over 10 MB (#344)** — a file above the limit could be stored cut off, so it was read wrong or couldn't be opened. It is now refused with a message.

## [0.66.0] - 2026-12-24 — Receipts and agent access

### Added
- **Read a receipt again (#341)** — **Read again** on a draft reads it with the current version and replaces its details and lines, so receipts added before this improvement can benefit from it. Confirmed receipts are not changed.
- **E-receipts as PDF (#341)** — a PDF that already contains its text is read directly instead of as a picture, which is quicker and makes no reading mistakes.
- **Money back on receipts (#341)** — bottle returns, refunds and discounts on the whole receipt are kept as negative lines, so the lines add up to the total. Bottle deposits have their own subcategory, **Bottle deposit**.
- **Agents can handle tax cards and the whole payslip (#338)** — an agent can add, change or remove your tax card, for example when you paste the one for the new year, and shows how the net of each salary, payslip and bonus calculated from it changes before you say yes. It can also use a payslip as the tax card and the salary from that month on, like the payslip import in the app: all of it is saved together or not at all, and one undo puts everything back.
- **Agents can handle the monthly routine (#339)** — an agent can mark the household's transfer into the budget account as paid, also with another amount than planned, and take a bill off a month's list because it was paid elsewhere or is skipped. It can also show what is in the trash and restore it, including what you removed in the app yourself. As with all other changes, you see each one before it is saved and can undo it.

### Changed
- **Products are matched by what they are (#341)** — a Danish product name says what it is in its last part, so jam made of strawberries is no longer a vegetable, apple juice is a drink and cod fillet is fish. Budgeteer knows about 1,600 product words and brands. A learned product only counts for another when the names really match, not when they share a word or most letters.
- **Unknown products are marked for review (#341)** — in a supermarket they were filed quietly under Groceries. They still are, but now say they need a look.
- **The review screen (#341)** — one **Save** saves the details and all lines, choosing a category clears the review mark, the warning says how much the lines are off by and follows your edits, and the text read from the receipt is shown under a line that was put together from several. The confidence column and the field for new subcategories on every line are gone; choose **New subcategory…** in the list instead.
- **Shops have one name (#341)** — a known chain is called the same whatever the branch, so what you teach in one is used in all.

### Fixed
- **Photos of receipts (#341)** — the photo is straightened, cropped to the paper and evenly lit before it is read. Several pages or uploads at once no longer run into the time limit.
- **Lines that were wrong or missing (#341)** — discounts under a quantity line, prices followed by a VAT letter (Lidl), item numbers in names, and quantities above or below the product. Points, savings and VAT lines after the total are no longer purchases, and "Bonus i alt" or "Rabat i alt" is no longer the total.
- **What a receipt teaches (#341)** — a renamed product is recognized next time, a category corrected after confirming is remembered, and ignoring a line no longer hides other products that share a word with it.
- **Agents dropped pay parts and the employer's pension (#338)** — when an agent replaced a payslip or entered a raise for pay that is split into parts, the parts and the employer's pension disappeared without a warning, and the net from the tax card could then be wrong. Both are now read, shown and kept. When the gross changes, the agent has to ask for the new parts.
- **A net from the tax card is checked again when saving (#338)** — if the tax card changed after an agent showed you a salary or bonus, that change is no longer saved with another net than you saw.

## [0.65.0] - 2026-12-24 — Net pay as on the payslip

### Added
- **Pay, benefits and deductions as on the payslip (#335)** — the net calculated from a Danish tax card was too high for pay with more than a plain salary. A tax card can now also have taxed benefits, such as a company car or a free phone, and fixed deductions after tax, such as canteen or staff club. A salary or one-month override can be split into parts, such as salary, supplements and fritvalg, each with whether pension is calculated from it. **Nothing changes until you fill these in.** Then the net of the salaries that use the tax card changes, and with it each member's share, planned transfers, the dashboard, Compare and the Forecast.
- **A payslip can become the tax card and the salary (#335)** — the payslip import fills in the whole tax card, shows the net Budgeteer calculates next to the net on the payslip, and can use the pay as the salary from that month on. It is saved all at once or not at all.

### Changed
- **A new tax card counts from its own date (#335)** — a salary kept the net of the tax card in effect when it started, so a new year's tax card changed nothing until you also added a salary. Saving a tax card now adds a salary record from its date with the same pay and the new net. Earlier months keep their net. A salary with a typed net is left alone. A tax card you already have does this the next time you save it.
- **New tax cards start from the latest one (#335)** — so only the rate and the deduction need typing. The deduction no longer starts at 3,875. The card marked Active is the one in effect today, not a later one.

### Fixed
- **Payslip import (#335)** — the tax rate and deduction are read from the payslip instead of having to be typed, the employer's pension is no longer lost, a payslip with mileage or travel can be saved (the net leaves them out, as they aren't income), and a tax card made from a payslip includes deductions before tax.
- **Taxed benefits in the income flow diagram (#335)** — a benefit from an imported payslip was shown as taken from the pay.

## [0.64.0] - 2026-12-24 — Price changes in one step, and a whole month at once

### Added
- **A new price from a month on, or for one month (#332)** — an expense whose price changes is still a new line in the budget, but you no longer have to split it yourself. Choose **New price** on an expense, then the price, the month, and whether it applies from then on or only that month. The old line ends, the new one starts, and months already paid stay paid. Next year's budget and the forecast use only the latest price, for the whole year, and leave out prices for one month. An agent asks which of these you mean, or whether the price is for the whole year, makes the lines as one change, and can undo it in one step. Lines you split by hand earlier are not linked, so they are copied as before.
- **An agent can handle a whole month at once (#330)** — give your agent the month's payslips and bills. It compares them with what Budgeteer expects for the month, finds what is missing or has changed, and shows one numbered list, with warnings and the new monthly totals, that you answer once. For this it can now also add or change a job, set how much of a job's income counts in a household, and mark a manual payment as paid. A new job and its payslip can be in the same list. Everything can be undone under Profile → Access; undoing a new job deletes it, once its pay and share are undone.
- **Automatic test of agent access (#328)** — `npm run test:agents` uses a running copy of Budgeteer the way an AI agent does: it reads, proposes a change, saves it, checks the figures and undoes it, and tries misread payslips and changes that must be refused. It cleans up after itself and only runs on this computer. Every pull request is tested this way with made-up data.

### Fixed
- **Wrong average for quarterly, half-yearly and yearly expenses with a first or last month (#332)** — these were averaged by the number of months instead of the payments in them, so a yearly 1,200 with October as its last month counted as 83.33 a month instead of 100. The average is now what is paid in the year divided by 12. **Existing budgets are corrected when the new version starts**: for such expenses, the monthly average, the budget totals, this month's and later unpaid transfers, and the forecast change. Yearly ones go up; quarterly and half-yearly ones can go either way, and count as nothing when no payment falls in their months (quarterly ones are paid in March, June, September and December, half-yearly ones in June and December). Expenses that run all year, retired years, and transfers that are paid or from past months don't change.
- **Part-year amounts a few øre off (#332)** — a price of 332 in December only was shown and planned as 332.04, because it was worked back from the rounded yearly average.

## [0.63.0] - 2026-12-23 — AI agents can read and update your budget

### Added
- **Access tokens for AI agents and scripts (#321)** — Profile → Access creates a token that lets an agent or a script read your budget without your password. A token is read-only unless you allow changes, acts as you in your own households, and never has administrator rights. It is shown once, can expire, and can be revoked at any time. Changing or resetting your password revokes all your tokens.
- **Connect AI agents over MCP (#322)** — agents that support the Model Context Protocol, such as Claude Code, can connect to `/api/mcp` with an access token and ask for your dashboard, expenses, savings, income, monthly obligations, payments, forecast and year comparison. Figures come from the same calculations as the app. It works on your own network, Tailscale or a VPN, with no extra port or container. Nothing is shared until you create a token, but what an agent reads is sent to its AI provider unless the model runs locally.
- **Let AI agents enter payslips, expenses and savings (#324)** — a new access token can be allowed to make changes, so you can paste a payslip or a bill in a chat and have the agent enter it. It can add, change and remove expenses, savings, and your own payslips, salaries and bonuses. Each change is prepared first: the agent gets the old and new values with warnings, is told to show them and wait for your yes in the chat, and can then only save exactly what was prepared. A payslip is refused when its deductions don't add up to the net (mileage and other reimbursements in the payment are left out, as they aren't income), and pay far from the usual, a likely misplaced decimal separator or a possible duplicate gives a warning. Profile → Access lists what agents changed and can undo it. Tokens you already have stay read-only.

## [0.62.1] - 2026-12-23 — Monthly obligations fix

### Fixed
- **Monthly obligations too low after updating to 0.60.0 or later (#318)** — when this month's transfer was already paid, every line under Monthly obligations and Transfer by account was scaled down to that transfer's amount. A transfer saved before 0.60.0 doesn't include savings, so expenses and savings were both squeezed into it. The lines now always show the full amounts of the current budget. Only "your share is" next to a paid transfer follows that transfer's amount. No saved data was affected.

## [0.62.0] - 2026-12-23 — Planned income changes in future years

### Changed
- **Future years count every planned income change (#315)** — Compare, the dashboard of a future year and History now use the average of that year's twelve months, so a raise, a job starting or ending and a one-month payslip count from the month they apply, like in the Forecast. Before, they used January's income for the whole year. This also moves each member's income share, and so the split of shared costs, for those years. A simulation of another year than the current one works the same way; before, it used today's income. The active year still uses the current month's income.

### Fixed
- **Bonuses in Compare (#315)** — a year that uses another year's income allocations, because it has none of its own, now counts its own bonuses instead of the other year's.
- **Note on closed years (#315)** — the dashboard said a closed year's income is what applied in December. It is the average of the twelve months; only the note was wrong.

## [0.61.0] - 2026-12-23 — Budget year picker on the household dashboard

### Added
- **Budget year picker on the household dashboard (#309)** — the year label at the top left of the household dashboard is now a picker. Choose a past or future year, or a simulation, to see the whole dashboard for it; the dashboard always opens on the active year. The coming five years can be picked before they have a budget (#312): the dashboard then shows the expenses and savings of the budget the Forecast page uses, with the income that applies on 1 January, and says so. No budget is created. Years other than the active one show the transfer and each member's share for an average month, and a closed year's transfers can't be marked paid from there.

### Changed
- **Planned years without income allocations (#309)** — a future year or simulation that has no income allocations of its own, such as a year copied before 0.60.0, now uses the active year's, on the dashboard and in History, like the Forecast page already did. The dashboard says so. Allocate income again once the year is active: from then on it only counts its own allocations.

### Fixed
- **Currency on the job card (#307)** — a salary in another currency, and the amounts allocated to households from it, are shown with that currency instead of the base currency. Only the label was wrong; budgets already converted the amounts.

## [0.60.0] - 2026-12-23 — Forecast, calculated bonuses and year-end fixes

### Added
- **Net amount of a bonus is calculated (#303)** — for a job with a Danish tax card, enter the gross amount and the net follows: 8% AM-bidrag, then the tax card's percentage. The personal deduction and ATP aren't used, as the month's salary already uses them. Tick "Include pension" if pension is taken from the bonus. "Enter the net amount myself" keeps an amount you type, for example from a payslip. Calculated bonuses are updated when the tax card changes. Bonuses you already have keep their net amount; edit one and untick "Enter the net amount myself" to have it calculated.
- **Missing next year's budget (#287)** — in December the household dashboard says so when there is no budget for next year yet, with a link to Budget years. After New Year it explains what's missing instead of only "No active budget year".
- **Forecast (#283)** — a new Forecast page under "Plan & look back" shows a future year month by month with the income that applies in each month. Enter a raise, a new job, a one-month payslip or a bonus with a future date on the income page, and the forecast shows from which month it changes each member's share of the household's expenses, what each member pays and has left, and the household's surplus. A budget year uses one salary for the whole year, so it couldn't show this. The forecast uses the future year's own budget once it has entries and otherwise projects the current one; any budget or simulation can be picked instead. It warns about your own jobs that aren't allocated to the household. Nothing is stored. New endpoint: `GET /households/:id/forecast`.

### Changed
- **Monthly transfer includes savings (#290)** — on Average and Forward-looking budgets the transfer now covers savings as well as expenses, like Pay/No-pay already did, so the members' shares add up to it. The transfer amount goes up by your monthly savings from the current month on.
- **Danish tax estimate without the extra top tax (#291)** — the estimate added 15% above 49,075 DKK a month (the 2024 rule) on top of the tax card's percentage, which already includes top tax, so net pay was too low for high salaries. Net pay already stored is only updated when you save the job's tax card again; compare the result with a payslip.
- **API request limit (#293)** — the default is now 1,000 requests per 15 minutes for each signed-in user, instead of 200 for everyone behind one address, and pages reuse data for half a minute instead of loading it again on every visit. If you set `API_RATE_LIMIT_MAX=200` yourself, raise it.
- **Overview (#294)** — the personal start page is called Overview, as in the menu, and leads with net income, which is what the surplus is based on; gross is listed below. Browser tabs show the page and household name.

### Fixed
- **Unpaid December payments after New Year (#287)** — payments still open when the year closes can be marked paid until 31 March. They stay in the reminders and show on the dashboard as "Still open from 2026", Mark-as-paid links keep working, and automatic transfers missed over New Year are caught up. Pay/No-pay no longer closes unpaid manual December items. Everything else in a closed year stays read-only.
- **Edits that weren't saved (#288)** — changing an expense, savings entry or bonus from a foreign currency back to the base currency now sticks, and emptying a field (notes, period, employer, job end date, tax card fields, override note) clears it instead of silently keeping the old value. A savings entry without a category can be edited again.
- **Shares and transfers that didn't match (#290)** — on Pay/No-pay budgets the members' shares no longer count payments that aren't due that month, or a month's average once a payment is ticked off. Months that have passed keep the transfer that was planned for them instead of being rewritten when the budget changes.
- **Net pay you typed yourself (#291)** — net pay entered without a tax card for that date is kept as typed when a tax card is added later. Older records that the budget already recalculated now show the same amount in the salary list once the tax card is saved, and the preview uses the tax card in effect on the chosen date, like the saved result.
- **Unexpected sign-outs (#292)** — when the reply to a session refresh gets lost (weak signal, a phone going to sleep), the app can try again for a day instead of being signed out. If a used refresh token does turn up again, only that device's session ends, not every device you're signed in on. Logging out also ends any leftover session of that device.
- **Failed loads no longer look like an empty budget (#289)** — when part of a page can't be loaded, the page says so and offers Try again, instead of showing messages such as 'No expenses yet'. A page that crashes, or can't be downloaded after an update, shows a message with a Reload button instead of a blank screen.
- **Phone layouts, charts and Compare (#294)** — History shows the surplus on phones, budget year actions sit under each year instead of off-screen, and income flow labels no longer overlap. Compare shows a minus for decreases and lists every expense when several share a name and category. The expense calendar names the currency once and marks yearly expenses without a month. Chart axes show half thousands and charts draw at once.
- **Accessibility (#295)** — form labels are connected to their fields, so clicking a label works and screen readers name the field. Secondary text and the Retire, Promote and Delete actions are easier to read in both themes, and checkboxes and small buttons are easier to hit, larger still on touch screens.
- **Time zone (#287)** — the standard Docker setup ran in UTC, so days, months and budget years changed one or two hours late. It now uses Danish time; set `TZ` for another zone.
- **Payslip upload (#299)** — payslip files up to 10 MB can be read; larger than about 750 kB failed before.
- **Exchange rates (#298)** — a rate set by an administrator updates the budgets that use it at once, and the daily update no longer removes rates for currencies it doesn't know. The hint about which way round to enter a rate was wrong, and currencies without a rate can't be picked any more.
- **Profile settings (#300)** — the budget warning switches now hide those warnings. The preferred currency and uncategorised expenses settings are gone, as they never did anything.
- **Input checks (#297)** — an entry can be edited when its account belongs to another member or its owner has left, a first month after the last month is refused, administrators can't lock themselves out, and every error carries a code.
- **Share of the transfer (#290)** — with an automatic transfer, the dashboard could show this month's transfer next to your share of another month's. Both are now for the same month.
- **Copied budget years keep their income allocations (#285)** — copying a year or creating a simulation left out the income allocations, so the copy showed no income and split shared costs evenly, also once it became the active year on 1 January. The allocations of the household's current members are now copied too. Years that were already copied are not changed.
- **Currency in the bonus list (#305)** — a bonus in another currency is shown with that currency instead of the base currency. Only the label was wrong; budgets already converted the amount.
- **Planned salaries no longer show as current (#283)** — adding a salary record with a future date made the job card on the income page show it as today's salary. The card now shows the salary that applies this month and the next planned one below it, and future records and jobs are marked "Upcoming". `GET /users/:id/jobs` returns the planned one as `upcomingSalary`.

### Security
- **Updated packages (#296)** — security updates for the packages Budgeteer uses, from 37 known problems to 6. The rest are in Prisma's command-line tool and in the file server's own dependencies, and wait for new versions of those.

## [0.59.0] - 2026-09-30 — Payment reminders, installable app and Chart & Ledger look

### Added
- **Mark as paid from a reminder (#261)** — every reminder in an email has a "Mark as paid" link that opens a small page: it shows the payment and marks it paid when you confirm, without logging in. ntfy notifications get "Paid: …" buttons that do it straight from the notification, and JSON webhooks get a `markPaidUrl` per reminder. Each link works once, for 14 days, and only for that one payment; opening a link (as email security scanners do) changes nothing until you press the button. Links follow the same rules as the app: closed budget years stay read-only and automatic payments can't be marked. Only a hash of each link is stored.
- **ntfy and webhook reminders (#259)** — reminder digests can go to an ntfy topic (shows up as a push notification on your phone; high priority when something is overdue) or to any JSON webhook (Home Assistant, n8n, Discord relays…). Each member can add their own under Profile → Payment reminders, and a household can add a shared one that gets every manual payment. ntfy topics can use an access token; JSON webhooks can be signed with a secret (HMAC-SHA256, format in docs/architecture.md). Both are stored encrypted. "Send a test" checks a URL works. For safety, webhooks can't reach private-network addresses (192.168.x.x, localhost…) unless an admin allows it in Admin → Notifications, e.g. for an ntfy server on your LAN.
- **Email reminders (#258)** — Admin → Notifications has an Email server section: SMTP host, port, security (STARTTLS, TLS or none), username, password and sender, plus a "Send test email" button that reports the server's error when something's wrong. Once email is on, each member gets a daily digest of what they pay by hand — due soon, due today and overdue — as plain text and HTML, grouped by household, with links to the to-pay list and to their reminder settings. The SMTP password is encrypted in the database and never shown again. Set the new optional `SETTINGS_ENCRYPTION_KEY` to choose the encryption key; without it, one is derived from `JWT_SECRET`, and changing that means entering the SMTP password again. Failed sends are logged and retried.
- **Notification settings (#260)** — payment reminders can be set up at three levels, and each level can only narrow the one above:
  - **Admin → Notifications:** which channels this install offers (in the app, email, ntfy and webhooks), whether webhooks may reach private-network addresses, and a log of recent deliveries with errors.
  - **Household settings → Payment reminders** (household admins): turn channels off for the household, add a shared ntfy topic or webhook, and choose how many days ahead to remind.
  - **Profile → Payment reminders:** each member picks their channels, where emails go, their own ntfy topic or webhook, how many days ahead and when the daily digest arrives.

  Email and webhooks are off until an admin turns them on. The old profile "Notifications" toggles are now labelled "Budget warnings".
- **Payment reminders (#257)** — the Dashboard link in the navigation now shows how many manual payments need attention in the household: due in the next two days, due today or overdue. It's red when something is overdue, and a dot on the icon rail and phone tab bar. The to-pay list opens with the same summary ("1 overdue · 1 due today · 1 due in the next 2 days"). Behind it is the reminder engine for the coming email and ntfy/webhook notifications: it decides who is reminded (the owner of an individual payment, everyone for shared ones), sends each member at most one digest per channel per day with each reminder once, and logs every delivery so nothing is sent twice.
- **Automatic or manual household transfer (#256)** — household settings now say how the monthly transfer into the budget account is made, Automatic (a standing order) or Manual, and on which day of the month it's due. An automatic transfer is marked paid on its due day, and the dashboard shows "Went into the budget account automatically on the 25th" instead of a Mark-as-paid button. A manual transfer joins the to-pay list with its due day, and unpaid earlier months show there until ticked off. This replaces the "Auto-mark transfer as paid" switch, which only marked last month's transfer on the 1st; households that had it on are now Automatic, the rest Manual.
- **To-pay list in every budget model (#255)** — households on Average or Forward-looking now get the "To pay by hand" list too: every manual expense and savings entry due this month, to tick off as you pay it. A bill shows up in the month it's actually charged (a quarterly bill in full in its months), and one still unpaid when its month ends stays on the list as overdue until you tick it off. Items can also be dismissed as "Paid elsewhere" or "Skipped this month", with Undo. The list and its Mark-as-paid controls only appear when the household has manual payments. Transfer amounts for Average and Forward-looking are unaffected; Pay/No-pay keeps its carry-over. The payments timeline shows ticked-off manual items in every model, and its header reads "1 of 3 manual done".
- **"Install app" in Budgeteer** — you no longer have to find the install option in the browser's menu. Where the browser can install Budgeteer (Chrome and Edge on Android and desktop), an **Install app** button appears at the bottom of the sidebar and the phone menu and opens the browser's install dialog. Phones also get a one-time hint above the page, which stays away once dismissed on that device. On iPhone and iPad, which have no install button for web apps, the hint shows the steps: Share, then Add to Home Screen. Profile → Preferences has an "App" row with the same options, or says the app is installed. The manifest now includes phone and desktop screenshots, so Android's install dialog shows what the app looks like. Once installed, all of these go away.
- **Install as an app** — Budgeteer can be installed from the browser on Android, iPhone and desktop ("Install app" / "Add to Home Screen") and then opens from the home screen in its own window, with the compass-rose icon and no address bar. When the server can't be reached, it shows an offline page instead of the browser's error. The service worker never caches `/api/` or `/uploads/`, so no budget data is stored on the device, and the login cookie works as in the browser. Installing needs HTTPS (see "Install on your phone" in the README). This is the groundwork for push notifications, planned as a reminder channel.
- **Automatic or manual payments** — every expense and savings entry now says how it's paid: Automatic (direct debit, standing order, card) or Manual (you pay it yourself). Set it in the add/edit form or for several entries at once with bulk edit. Manual entries get a "Manual" badge in the lists and a diamond instead of a dot on the dashboard's payments timeline. For Pay/No-pay households the monthly checklist becomes a reminder list, "To pay by hand": it only lists manual items, and automatic ones are marked paid when the month closes, so they no longer have to be ticked off or carry over. Existing entries start as Automatic, so a Pay/No-pay household's checklist is empty until items are set to Manual.
- **Month summary on the dashboard** — the household dashboard opens with one framed panel for the month instead of four summary cards and a separate transfer tile: the surplus, a bar showing how income splits between expenses, savings and what's left, the transfer that's due with Mark as paid (and your share of it), and a timeline of the month's payments. Each payment is a dot on the day it's due; Pay/No-pay households see which are paid and how much is still due, other households see which have gone out and which are coming up. Payments without a due day (and weekly or fortnightly ones) are listed under "No set day", and a List button shows every payment as text. Percentages and totals come from the API (`incomeSplit` on `GET /households/:id/summary`, new `GET /budget-years/:id/payments`).
- **Due day on expenses and savings** — an optional "Due day" (1–31) on the expense and savings forms, shown in the detail pane and carried over when a budget year is copied. Days past the end of a shorter month fall on its last day; weekly and fortnightly entries don't have one. Demo data has due days set.
- **Responsive app shell** — one shared frame (`AppShell`) for the household, personal and admin areas, replacing three separately built headers and navigations. Phones get a bottom tab bar (Dashboard, Expenses, Add, Receipts, More) where Add offers Add expense, Add savings and Scan receipt; tablets get an icon rail; from 1024px the sidebar is grouped into "This year's budget" and "Plan & look back" and can be collapsed to the rail. The personal area gains a sidebar listing your households, and admin navigation moves from a row of header links into the sidebar. Groundwork for layouts that use the full width from phone to 4K.
- **Light theme ("Day chart")** — a light version of the whole app: white cards on pale chart-paper grey, ink text, deeper brass for buttons and links. Profile → Preferences → Appearance lets you choose System (follows your device, the default), Day chart or Night watch; the choice is saved on the device and applied before the page draws, so there's no flash of the wrong theme. Charts, the income Sankey and toasts follow the theme, and text colours were checked for contrast in both themes.
- **Chart & Ledger look (part 2)** — buttons, inputs, toggles and status badges restyled to match: outlined secondary and destructive buttons, a visible keyboard focus ring, inset inputs, and segmented toggles and selected filter chips in neutral tones instead of brass. Budget-year badges have a shape per status (dot, ring, diamond, square), so they read without colour. Warnings (dashboard banners, the proxy-income notice, receipt warnings, "Adjusted" transfers) are orange instead of brass, and table totals and "/month" figures are plain ink — brass now only marks the primary action and money you act on. Empty lists say plainly what's missing, with the pirate line underneath and the next step ("No expenses yet — The hold's empty. Add the first expense to start the ledger.", "No expenses match these filters" with Clear filters, "No households yet"), instead of "No plunder recorded yet" and "No crews assembled yet".
- **Chart & Ledger look (part 1)** — a visual identity drawn from sea charts and ship's ledgers instead of Tailwind's default grey and amber. Night-sea neutrals with a slight blue tint replace the greys; brass replaces amber and is kept for money you act on (your transfer, the primary button) — income and expenses on the dashboards are no longer brass and red. New typefaces, self-hosted: Caslon for page titles and headline figures, Schibsted Grotesk for the interface, Plex Mono for labels and table headings. A compass-rose mark replaces the ☠️ emoji in the header, footer, login page and favicon. Every chart uses one checked colour set (distinguishable with colour-vision deficiency), and income, expenses and savings keep the same colour on every chart. The 404 and 403 pages keep their pirate headlines but say plainly what happened, and the button says "Back to dashboard".
- **Page templates** — every page now declares one of four templates (dashboard, list, analysis, form) instead of its own width. Dashboards, lists and analysis pages use the full screen width instead of stopping at 896–1,280px; forms stay at a readable 56rem. Gutters grow with the screen size.
- **Dashboard widget grid** — the household dashboard lays its tiles out in 1 to 6 columns depending on the space available (phone: 1, tablet: 2, laptop: 3, 1080p: 4, 4K: 6) instead of one long column. The transfer due and "Mark as Paid" now sit next to the summary cards at the top instead of near the bottom. The expense breakdown is split into Expenses, By category and By account tiles; the expense list scrolls within its tile and keeps its header and total visible. The personal dashboard uses the same grid: on a 4K screen your tiles, households, income flow and 12-month trend fit on one screen.
- **Tables that fit the screen** — the Expenses, Savings, Trash and admin (users, households, currencies, categories) tables show more columns as they get wider (up to a Jan–Dec "months charged" strip on 4K) and fewer on a phone, where the hidden details move under each row's label instead of making the page scroll sideways. On a phone, tapping a row opens it for editing.
- **Detail pane** — on screens 1440px and wider, clicking an expense or savings entry shows its details beside the list: amounts, active months, the months it's charged, who it belongs to, account and notes, with Edit and Move to trash. The selected row is kept in the address, so a link opens the same entry.
- **Bottom sheets on phones** — dialogs (add/edit forms, confirmations, Mark as Paid) open as sheets from the bottom of the screen on phones, using the full width with the title and close button always visible, instead of a narrow centred box. Forms with several fields per row (bonus, payslip review) stack them on phones. Dialogs now announce themselves to screen readers, move focus inside when opened and return it when closed.
- **Save button always in reach** — long forms (add/edit expense and savings, bulk edit, job, bonus, override) keep Save and Cancel pinned to the bottom of the dialog while you scroll, and the profile and new-receipt forms keep their button above the tab bar on phones. The expense and savings dialogs no longer scroll inside a second, inner scroll box.
- **Filter column on 4K** — on screens 2200px and wider, Expenses and Savings list their category and account filters in a column next to the table, with how many entries each has, instead of chips above it.
- **API healthcheck** — the API image checks `/health`, and the web container in every compose file waits for a healthy API.
- **Optional settings in the deploy compose files** — `ANTHROPIC_API_KEY`, `SCHEMA_SYNC_MODE`, `TRUST_PROXY`, the rate-limit, receipt OCR and local-AI variables are now passed to the API container; before, setting them in `.env` had no effect, so AI payslip import and local receipt AI couldn't be enabled in a Docker install.
- **Dependabot for GitHub Actions and Docker base images.**
- **Printed receipt total** — the TOTAL read from a receipt is now stored (`printedTotal`, editable) and receipts flag when their line items don't add up to it (`totalMismatch`), the quickest way to spot a missed or misread line. Previously the printed total was discarded and the header's total field was silently ignored.
- **Single-step receipt confirm** — `POST …/receipts/:id/confirm` accepts the review's header and line edits and saves them with the confirmation in one transaction.
- **Trash UI** — a household Trash page (sidebar, next to Settings) and a Trash tab on the Income page list deleted items with who deleted them and when, and restore them. Deleting shows a "Moved to trash" toast with Undo.
- **Trash for financial records** — deleting an expense, savings entry, salary record, monthly override, bonus or tax card now moves it to a trash instead of erasing it (the project rule is never to hard-delete financial data). New endpoints list and restore trashed items per household (`/households/:id/trash`) and per user (`/users/:id/income/trash`). Trashed items are excluded from all totals, transfers and income until restored.
- **Server-side session revocation** — password changes, admin password resets, role changes, deactivation and conversion to a proxy user now end all of the user's sessions immediately (refresh tokens deleted, older access tokens rejected). Changing your own password returns fresh tokens so the current tab stays signed in.
- **Refresh token theft detection** — refresh tokens are stored hashed, rotated tokens are kept as revoked, and presenting a rotated token again revokes every session of that user. Expired tokens are purged daily.
- **`TRUST_PROXY`** and optional **`EXTRA_CA_FILE`** build secret (see README).
- **Pay/No-pay item checklist** — households on the Pay/No-pay model get an "Items this month" panel on the dashboard: mark each expense and savings item paid on its own or all at once, browse other months, and see what will carry over. New endpoints `GET /budget-years/:id/occurrences`, `PATCH /budget-years/:id/occurrences/:kind/:occurrenceId`, `POST /budget-years/:id/occurrences/mark-all-paid`. Previously nothing could mark an item paid, so every item carried over every month and transfers grew without bound (1000, 2000, 3000 …).
- **Automatic budget-year lifecycle** — FUTURE years become ACTIVE when their year arrives and past years retire, at startup, daily, and before the monthly automation. Previously statuses only changed on create/copy/promote, so last year stayed ACTIVE after New Year.
- **CI workflow** (`.github/workflows/ci.yml`) — pull requests, and every push to `main`/version tag before images are published, now run `npm ci`, migrations against a fresh Postgres plus a schema drift check, typecheck (both apps, including API tests), ESLint, Vitest, and full API/web/seed builds. Previously CI only built and pushed images.
- **ESLint** — root flat config (`eslint.config.mjs`) covering API, web, and seed code with TypeScript and React Hooks rules. The web `lint` script referenced ESLint without it being installed. Root scripts `npm run lint`, `npm run typecheck`, and `npm run test`.
- **Global API error handler** — Prisma not-found/unique/foreign-key errors now return 404/409 in the `{ error, code }` shape, and unexpected errors return a generic 500 instead of leaking Prisma queries and file paths.
- **`.dockerignore`** — host `node_modules`, build output, and `.env` files no longer leak into image build contexts.
- **`.gitattributes`** — shell scripts are always checked out with LF so `docker/entrypoint.sh` works in images built on Windows.

### Changed
- **Income flow in the month summary** — the income Sankey now fills the bottom of the dashboard's month panel, in place of the payments timeline, and no longer has its own tile further down the page. When most payments go out automatically around the same day (for example right after the transfer to the budget account), the timeline showed little more than two stacks of dots at either end of an empty line. The Sankey shows where each member's income goes (categories, savings, surplus) whatever the payment days are. The panel's frame label now shows the budget year ("BUDGET 2026") instead of the month. The per-item paid checklist is unchanged.
- **`.claude/launch.json` is git-ignored** — the local dev-server config used by Claude Code's browser pane is per machine (ports, commands), so it no longer shows up as an untracked file.
- **React Router 6 → 7** — `react-router-dom` 7.18 (it re-exports `react-router`, so imports are unchanged). The app uses `<BrowserRouter>` with `<Routes>` and none of the APIs v7 removed; the only splat route is the top-level 404, so v7's changed relative-path rule for splat routes doesn't apply. Navigation state updates now run in `startTransition`.
- **Vitest 1 → 5 and `@types/node` 20 → 22** — the API test runner is on Vitest 5 (config unchanged; needs Node 22.12+, which CI and the images use). Node's type definitions now match the Node 22 runtime instead of Node 20, and Dependabot no longer proposes `@types/node` majors ahead of the runtime (it had proposed 26).
- **Zod 3 → 4** — request validation runs on Zod 4. Zod 4 applies `.default()` values inside `.partial()` schemas, so the expense, savings and job update schemas are now built from base schemas without defaults (only the create schemas default `ownership` to SHARED and `country` to DK); otherwise editing an INDIVIDUAL expense without resending `ownership` would have switched it to SHARED. New tests pin this down. Deprecated calls were replaced (`z.flattenError()`, `z.email()`, `z.cuid()`, `.extend(shape)`, literal issue codes); the `details` of a 400 keep their `{ formErrors, fieldErrors }` shape, but the messages use Zod 4's wording (e.g. "Too small: expected string to have >=1 characters").
- **Fastify plugins: `@fastify/static` 10, `@fastify/rate-limit` 11, `@fastify/multipart` 10** — none of their breaking changes apply here (static changed `setHeaders`, which we don't use; rate-limit removed deprecated types; multipart changed `saveRequestFiles`, which we don't use). Checked against a running API: avatar upload and serving, file-type rejection, and the login rate limit (429 after 10 attempts).
- **React 18.3 → 19.3** — `react`, `react-dom`, `react-is` and their type packages move together. No code changes were needed (the app used none of the APIs React 19 removed). The lockfile now resolves a single React 19 at the root; a plain version bump would have left React 18 there, as a peer of Prisma Studio, with React 19 nested under `apps/web`, so libraries like React Router and TanStack Query would have loaded a second React. Dependabot proposes React majors again, as one grouped PR for all five packages.
- **Recharts 2.15 → 3.10** — the charts (dashboard sparklines and income trend, History, income history) run on Recharts 3. Legends keep the order the series are drawn in (Recharts 3 sorts them alphabetically by default), tooltip formatters accept Recharts 3's value types, and the income-trend dots no longer spread a `key` prop into JSX (a React warning in the console). `react-is`, now a Recharts peer dependency, is listed explicitly and pinned to React's major in the Dependabot config. Dependabot proposes Recharts majors again.
- **lucide-react 0.330 → 1.48** — icons now use their current names (`TriangleAlert`, `House`, `Trash` instead of the legacy `AlertTriangle`, `Home`, `Trash2`, which 1.x keeps only as aliases). Stored category icons keep working: every seeded icon and every icon name from 0.330 still resolves, except 17 brand logos lucide removed in 1.0 plus `mouse-pointer-square` and `rail-symbol`, which now show the default Tag icon. Dependabot proposes lucide-react majors again.
- **TypeScript 5.9 → 6.0** in both apps. TypeScript 6 resolves imports bundler-style when `moduleResolution` isn't set, which doesn't match how Node loads the compiled API and seed, so their configs now use `"module": "node20"` (Node's resolution rules, still CommonJS output) and name `"types": ["node"]` instead of getting Node's types only through a dependency's reference. No code changes; the emitted JavaScript is unchanged in format. Dependabot now proposes TypeScript majors again.
- **Fewer, grouped Dependabot PRs** — npm minor and patch updates arrive as one weekly PR, Prisma packages as one PR (they must share a version), and GitHub Actions and Docker base images as one PR each. Majors of Tailwind and Node are ignored and upgraded deliberately, since each needs migration work.
- **Prisma 7.5 → 7.10** — `prisma`, `@prisma/client` and `@prisma/adapter-pg` are bumped together (they must stay on the same version; Dependabot proposed them as separate PRs). No schema or query changes.
- **Refresh token moved to an httpOnly cookie** — the refresh token is now set as an `httpOnly`, `SameSite=Strict` cookie (`budgeteer_refresh`, `Secure` over HTTPS) instead of being returned in the response body and kept in `localStorage`, and the access token lives only in memory. A script injected into the page can no longer read either token. Login, refresh and change-password no longer return `refreshToken` in the body. Existing sessions are migrated on the next page load: the old `localStorage` token is exchanged for a cookie once and removed, so nobody is logged out. nginx now forwards `X-Forwarded-Proto` so the API can tell when to set `Secure`.
- **One product version** — the repo-root `package.json` version (0.58.1) is the single source; `/health` and the web footer read it (they reported 0.14.1 and a hard-coded value). All workspace package versions are aligned.
- **Empty environment variables count as unset** in the API, so compose files can pass optional settings through without `""` overriding defaults.
- **OpenMediaVault compose file** requires its three secrets and no longer seeds demo users (password `demo1234`) by default.
- **Trivy scans the image the workflow just built** (by digest) instead of `:latest`, which isn't rebuilt on version-tag pushes; the action is pinned to a release instead of `@master`.
- **Documentation** — CONTRIBUTING rewritten (it described a root compose file, ports, Swagger and a `packages/shared` package that don't exist); architecture, README, deploy notes, CLAUDE.md and AGENTS.md reconciled with the code (public routes, admin routes, error shape, reverse-proxy variable name, migration switch-over).
- Removed the unused `packages/` placeholder and the obsolete `version` key in `docker-compose.dev.yml`.
- **Receipts screens restructured** — the 1,500-line receipts page is split into `pages/receipts/` and uses the shared query keys, hooks and types. Review edits are confirmed in one request; a "Printed total" field and a soft warning show when line items don't add up to the receipt's total.
- **Receipt amounts are labelled in the receipt's own currency** (they were shown with the base currency label).
- **Frontend structure** — shared API types (`api/types.ts`), a query-key factory and shared query hooks (`api/queryKeys.ts`, `api/queries.ts`), shared components (ConfirmDialog, FormError, StatusBadge, BudgetYearSelector, AccountSelect, OwnershipFields, entry table pieces) and style constants replace code duplicated across pages. The large pages are split into folders (`pages/income`, `expenses`, `savings`, `dashboard`, `household`, `profile`, `budget-years`, `user-dashboard`). `calcDanishDeductions` moved to `lib/danishTaxPreview.ts`.
- **Route-level code splitting** — the first page load drops from one ~1.1 MB bundle to ~300 kB.
- **Calculations moved to the API** — the expense calendar's month schedule (`monthSchedule` on expenses), the dashboard savings rate and the per-member income-flow split (`savingsRate`, `incomeFlow` on the household summary) are now server-computed.
- **One ownership-split implementation** shared by the dashboard, profile and transfer breakdown.
- Removed dead code (the unrouted `HouseholdsPage`, unused `selectClass`, unused `clsx` dependency).
- **Login no longer reveals which accounts exist** — unknown, inactive and proxy accounts all answer "Invalid credentials" with the same timing as a wrong password.
- **Roles are read from the database on every request**, so demoting an admin takes effect immediately instead of after the access token expires.
- **Docker images no longer disable TLS verification** — the API image had `strict-ssl=false`, `NODE_TLS_REJECT_UNAUTHORIZED=0` and `apk --no-check-certificate` baked into its build. Builds behind TLS-intercepting proxies now pass the proxy's root CA as a BuildKit secret instead, and the API image downloads Prisma's schema engine at build time so containers start without network access.
- **Prisma migrations squashed into a baseline** — the old migration chain started with `ALTER TABLE` on tables no migration created, so `npm run db:migrate` and `SCHEMA_SYNC_MODE=migrate` failed on a fresh database. `prisma/migrations` is now a single baseline generated from the current schema and is shipped in the API image. Existing `push`-managed databases are unaffected; see `docs/architecture.md` to switch them to `migrate`.
- **Local development loads `.env`** — the API, Prisma CLI, and seed script now read the repo-root `.env` (existing environment variables win), and the Vite dev proxy strips `/api` like nginx does, so `npm run dev` works without Docker. `VITE_API_URL` was removed from `.env.example` because Vite never read it from the root.
- **Web image** — Node 22 (matching the API) and `npm ci` for reproducible builds.
- **Image publishing** is gated on the CI workflow passing.

### Fixed
- **Surplus tile on the personal dashboard had no card in the light theme (#273)** — its faint green (or red, for a deficit) tint turned almost white in Day chart, so the tile had no visible background or border next to the Income, Expenses and Savings cards. It now uses the same card as the other tiles; the green or red amount still shows surplus or deficit.
- **API wouldn't start after upgrading to the automatic/manual transfer release (#271)** — Docker installs sync the database with `prisma db push` (the default `SCHEMA_SYNC_MODE=push`), which doesn't run the migration SQL. The "Auto-mark transfer as paid" column was replaced by `transferPaymentMethod`, and push refused to drop the old column while a household still had a value in it, so the API stopped at startup and the app showed nothing. Before pushing, the entrypoint now runs `docker/db-push-prepare.sql`, which repeats that migration's data step (households that had the switch on become Automatic) and drops the old column itself. The script is safe to run on every start and does nothing once the database is up to date. If a push still fails, the log now says the push made no changes and warns that `force-push` drops data.
- **Income flow diagram disagreed with the dashboard cards** — the personal dashboard's Sankey showed a different expenses, savings and surplus than the cards above it (e.g. surplus 6,837 vs 7,572). The diagram charged you your income share of *every* expense and savings entry in the household, including other members' personal items and ignoring custom splits, and left averaged bonuses out of net pay. It now uses the same figures as the cards (new `lib/userBudgetShare.ts`, shared by both): your own items in full, your custom splits, your income share of shared items, and bonuses spread over the year (their tax shown under A-skat). With no unallocated income, the diagram's surplus now equals the card's. A job without payslip lines no longer points at a missing A-skat node when no other job has one.
- **Delete confirmations said "This cannot be undone"** for expenses, savings entries, bonuses and monthly overrides, which go to the trash and can be restored. They now say "Move to trash" and where to restore from. Warnings for things that really are deleted permanently (budget years, households, categories, accounts) are unchanged.
- **Pages kept their old scroll position** when you moved to another page in a household; each page now opens at the top.
- **Phones zoomed out on some pages** (e.g. Expenses) because hidden table headers widened the page to about 650px; the page now stays at the screen width.
- **Pages scrolled sideways on phones** — Savings, Expenses, Household settings and Household income were wider than the screen (hidden table headers, a toolbar and stat cards that didn't wrap), and the Receipts header cut off "Add receipt". Every page now fits a 375px screen.
- **Category icons with digits showed the Tag icon** — names like `Trash2`, `BarChart2` or `ArrowDown01` were turned back into lucide keys by splitting on capitals (`trash2`), which matched no icon, so 157 of the picker's icons fell back to Tag once saved. Stored names are now resolved through a lookup built from lucide's own keys; the picker and `CategoryIcon` share the helpers in `apps/web/src/lib/lucideIcons.ts`. Existing rows keep working. Icons removed from lucide 1.x (brand icons, `MousePointerSquare`, `RailSymbol`) still show Tag.
- **The seed printed the admin password to the logs** on first boot; it ran the receipt training import twice when demo data was enabled.
- **Currency rates were stored again on every restart** — the daily sync now keeps one row per currency per day.
- **Saving one receipt line discarded unsaved edits on the others** — edited drafts are now kept when the receipt refreshes.
- **Account edits didn't refresh the receipts screens** (they cached accounts under different keys); inactive accounts are no longer offered for new receipts.
- **Failed uploads never appeared in the receipt list**, and opening a deleted receipt's link showed a spinner forever.
- **Deleting a receipt, classifier term or learned mapping happened without confirmation.**
- **Receipt amounts with thousands separators were misread** ("1.234,50" became 4.50, "TOTAL 1 234,50" 234.50), and amounts could start inside longer numbers.
- **Receipt keywords matched inside words** — "Coffee" was read as a fee, "Taxi" as tax and "Sumatra" as the sum.
- **Danish "å" broke receipt labels and category rules** — "Blåbær" became "bla bær", so rules and mappings containing å never matched; other accents split words the same way. Stored keys are re-keyed on upgrade.
- **Learned noise words could make real products disappear** — renaming a line (e.g. "KYLLINGEBRYST" → "Chicken breast") taught the classifier that the product name was noise, and confirming the same receipt repeatedly counted it again. Noise is now learned only from trimmed labels and a receipt can be confirmed once (409 `RECEIPT_ALREADY_CONFIRMED`).
- **Household receipt mappings were cut off** once system and household mappings together passed 2,000; imported and admin-entered mapping keys weren't normalized (so they never matched), and seeded merchant keys used a different normalization than lookups.
- **Short category terms matched unrelated words** — "sko" (shoes) matched "skovbær", "bog" (book) "boghvede", "te" (tea) almost anything. Three-letter terms now match compound endings ("hytteost", "rødvin"), two-letter terms whole words.
- **Impossible receipt dates rolled over** (31.02 → 2 March); ISO dates weren't recognised; an invalid date from a local AI model caused a 500 and an orphaned upload.
- **A local AI reply without line items wiped the detected lines.**
- **Receipt consumption used today's exchange rate for past purchases** and float sums; it now uses the rate on the purchase date and exact decimals.
- **Receipt uploads trusted the declared file type** — content is now verified (PDF/PNG/JPEG), OCR has an overall time budget per receipt, and oversized images are refused instead of exhausting memory.
- **Seeding reverted admin edits to shipped receipt mappings on every boot.**
- A line-item subcategory could be kept after clearing its category; the local-AI host check rejected `[::1]`; multi-word noise tokens never matched.
- **Household admins couldn't add members** — the member picker filtered on fields `GET /users` doesn't return to non-admins, so the list was always empty.
- **"Proxy" badge and "Manage income" link never showed for proxy members** — the member list now includes `isProxy`.
- **Editing an expense or savings entry without touching ownership wiped its custom split.**
- **Items whose owner was removed vanished from dashboard/profile totals** — they now count as shared, as the transfer breakdown already did.
- **Rate limits applied to the whole instance behind nginx** — the API saw every request as coming from nginx, so ten failed logins by anyone locked everyone out for 15 minutes and normal use could hit the global limit. nginx now forwards the client address and the API trusts it from private-network proxies (`TRUST_PROXY`).
- **Deactivated households stayed fully usable** through direct API calls — members can no longer read or write them (system admins and the reactivate action excepted).
- **`mustChangePassword` was only enforced by the frontend** — the API now blocks everything except loading the profile and changing the password until a temporary password is replaced.
- **Expenses and savings could use another household's category** (or a savings category on an expense, or an inactive one) — categories are now checked for household, type and active status; savings categories were not validated at all.
- **Deleting a category with a replacement rewrote retired budget years** and accepted a replacement from another household or of another type — only editable years are reassigned, a category still used by retired years is deactivated instead of deleted, and the replacement must match.
- **Income could be allocated to a household the job's owner isn't in** (e.g. by a bookkeeper managing a proxy user).
- **Scanned-PDF conversion had no timeout**, and OCR/upload failures stored raw error text (command lines, absolute server paths) on the receipt where users could see it.
- **Bonuses never reached budget income** — budget-included bonuses now count toward household income (amount ÷ 12 in budget-year figures); income history spreads SPREAD_ANNUALLY bonuses ÷ 12 instead of treating them like one-offs.
- **Income history, trends and sparklines ignored exchange rates** — foreign-currency salaries and bonuses are converted with their stored rate everywhere, via one shared monthly-income implementation (replacing five diverging copies and their N+1 queries).
- **Ended jobs kept counting as income** after their end date; quarterly/yearly history buckets held only their first month instead of the period total.
- **Over-allocation double-counted across years** (100% in 2026 + 100% in 2027 = "200%") — it is now checked per job per year; the summary lists the over-allocated jobs.
- **Removing an allocation erased it from retired years** — it now only affects the household's current (default) budget year, the same year edits save to.
- **Salary deductions used today's tax card** instead of the one in effect on the salary's date.
- **Allocating income could silently create a budget year** — it now returns 409 `NO_BUDGET_YEAR` asking the user to create one.
- **Member splits lost money to rounding** (three equal earners → 99.9%) and gave everyone 0 when nobody had income; the dashboard and transfer breakdown now share one unrounded split with an equal fallback, over current members only.
- **Income summary picked the FUTURE year before the ACTIVE one** (enum sort order).
- **Transfer breakdown ignored paid Pay/No-pay items** — it now matches the month's transfer amount.
- **Month rollover wiped carry-overs when re-run** — rollover now derives carry from the closed month's rows, so a manual trigger or second API replica gives the same result instead of resetting all carries to 0. A PAID item that receives new carry is reopened.
- **New Year rollover used the wrong year** — the automation now closes December and auto-marks the December transfer in the budget year that owns it (last year's), instead of looking for December under the new year.
- **Editing a Pay/No-pay expense didn't change its upcoming months** — pending occurrences now follow the expense's current schedule.
- **Daily FX sync corrupted partial-year and retired entries** — it skipped the partial-year average (a June–August expense became ~4× too large after the first sync), rewrote RETIRED years, used float math, and never recalculated transfers. It now shares the save-time calculation, leaves retired years alone, and recalculates affected transfers.
- **Past FX rates were locked at the wrong rate** — entries are now locked at the stored rate on or before their payment period, before today's re-pricing runs (previously the lock captured whatever the latest rate was on the first sync after the period).
- **Changing currency on a locked entry reused the old currency's rate** — switching currency now unlocks and uses the new currency's latest rate.
- **Copying a budget year dropped currency, account and period fields** — copied EUR entries turned into DKK on their next edit; copies now keep currency/account/period and are re-priced at today's rate. Copying into the current year now calculates its transfers.
- **Promoting a future-year simulation retired the live current year** — a simulation now replaces the regular year for its own calendar year (a 2027 simulation becomes the FUTURE 2027 year). Past-year simulations can no longer be promoted.
- **Budget model change recalculated the wrong year** — the `FUTURE`-before-`ACTIVE` enum sort picked the future year; it now recalculates the ACTIVE year.
- **`DELETE /households/:id` always failed** on foreign keys with a raw 500; it now deletes budget years, members, automations and unreferenced custom categories in one transaction.
- **Transfer recalculation raced the response** — writes now wait for the recalculation (failures are still logged, not returned), and concurrent recalculations no longer collide creating occurrence rows.
- **Retired budget years' transfers could be marked paid/pending** — now rejected as read-only.
- **Seeded demo households had no monthly automation** — the seed now ensures every household has one.
 the previous household's page state** — household pages are now remounted on switch. Previously an open rename form could rename the newly selected household to the old name, Expenses offered to create a duplicate budget year, and bulk-edit selections from one household could be sent to another.
- **Logout left the previous user's data cached** — logout now clears the query cache and the remembered active household, so the next user in the same tab never sees it.
- **Transient API errors logged users out** — only a 401/403 from `/users/me` ends the session; network errors and API restarts no longer wipe it. Failed logins are no longer routed through the token-refresh flow.
- **Profile preferred-currency dropdown was empty** — it read `currencyCode` while the API returns `code`.
- **Header name/avatar stayed stale after profile edits**, and pinning a default household didn't refresh the profile page (and vice versa).
- **Income allocations** — saving now sends one job's edits sequentially and only clears that job's pending edits (it used to discard every job's unsaved edits after the first response). The over-allocation check counts saved allocations too, and is a soft warning again instead of blocking Save.
- **Deduction overrides of 0 were ignored** — an explicit 0 (e.g. no pension or ATP) is now kept instead of falling back to the calculated amount.
- **Income history chart didn't update** after salary, override, bonus, or tax card changes on the same page.
- **Doubled currency labels** such as "1,000.00 DKK DKK" and "100.00 DKK EUR" on Savings, Expenses, and salary history.
- **Savings totals row** had one cell too many in edit mode, pushing the total under the Actions column.
- **Date defaults off by one day in Denmark** — form defaults and dashboard/receipt period filters used UTC dates; they now use the local calendar date.
- **Silent failures** — deletes, role changes, member removal, budget-year retire/promote/delete, job close, transfer mark-paid/revert, and admin automation actions now show the API error instead of doing nothing.
- **Ended expenses were dimmed based on today's month even when viewing another budget year.**
- **Stale default household** after leaving every household is now cleared.
- **Lint findings** — removed unused imports/variables, replaced statement-position ternaries, and added the missing `height` dependency so the Sankey chart re-lays out when its height prop changes.

---

## [0.58.1] - 2026-05-24 — Receipt parser and API Docker rebuild fix

### Changed
- **Footer version** bumped to `0.58.1`.
- **API package version** bumped to `0.14.1` for the rebuilt backend image.

### Fixed
- **Dashboard budget-year selection** — household and user dashboards now prefer the active budget year when future budget years exist, falling back to the earliest future year only when no active year is available.
- **Retired current/future budget-year recovery** — household admins can now restore mistakenly retired current/future regular budget years back to their date-derived status or delete them entirely; past retired years remain protected read-only history.
- **Receipt line extraction** — Danish supermarket receipt parsing now folds unit-price and discount continuation lines into the preceding product, ignores `AT BETALE`/payment/footer metadata as purchases, handles OCR-spaced decimals such as `31 .95`, and extracts tax amounts from parenthesized `MOMS` lines.
- **API Docker rebuilds** — moved the API image to the Node 22 Alpine base, kept dependency installation scoped to the API workspace for Prisma generation/startup, disabled npm audit/funding side calls during image installs, and scoped local certificate workarounds to build-time package and Prisma client generation steps.

---

## [0.58.0] - 2026-05-19 — Receipt entry and consumption dashboard

### Added
- **Global Add receipt action** — added a shared header action on the personal dashboard and household pages that opens receipt intake for the default household from the front page and the current household from household pages.
- **Global receipt mappings** — receipt training seed mappings now ship as system defaults that every household can use before adding household-specific overrides through confirmation, import, or admin training.
- **Dedicated receipt intake route** — added `/households/:id/receipts/new` for upload/OCR intake, returning to the receipt review list with the new draft selected after parsing.
- **Receipt consumption Sankey** — added a household dashboard diagram for confirmed receipt spending flowing from total spent to high-level categories and receipt subcategories, with current month, previous month, current year, and custom date range filters.
- **Receipt page consumption visualization** — added a confirmed-receipt category/subcategory breakdown to the Receipts review page with stacked bars, amounts, total percentages, parent-category percentages, warnings, and rich period presets.
- **Manual receipt lines** — receipt drafts now support manually adding line items when OCR finds no usable text or misses purchases.
- **Receipt mapping training workflow** — added Receipts page actions to export an LLM-ready CSV kit with category catalog/current mappings and import validated mapping CSVs through preview and explicit confirmation.
- **Receipt classifier terms** — added database-backed noise tokens, low-value receipt words, and OCR spelling aliases, including system defaults, household overrides, CSV import/export support, and learned observations from confirmed receipt reviews.
- **Anonymized receipt training seed** — added a portable receipt training CSV derived from anonymized receipt labels and metadata terms, and wired seeding to apply those mappings to existing/demo households on install or upgrade.
- **Admin receipt training maintenance** — added a system-admin-only Receipt training screen for maintaining classifier terms, learned receipt mappings, and receipt subcategories without editing the database directly.

### Changed
- **API Docker image** — converted the API Dockerfile to a multi-stage build with a production-only runtime layer, precompiled seed script, copied Prisma client artifacts, and only the OCR/PDF packages needed at runtime.
- **Receipt mapping ownership** — receipt category mappings now use the same system/household scope model as classifier terms and subcategories; household mappings override global defaults, and seed startup deduplicates old household copies that exactly match global defaults.
- **Receipt summaries** — receipt consumption totals now support period filtering, including all time, month, quarter, year, last 12 months, and custom ranges, and convert non-base receipt line amounts into the configured base currency using latest enabled exchange rates.
- **Receipt page layout** — the main Receipts page now focuses on receipt history and review; new receipt intake lives behind the Add receipt action.
- **Receipt review workstation** — receipt review now uses a full-width workstation layout with a collapsible history rail, sticky receipt preview, compact metadata form, and responsive line editing without page-level horizontal scrolling.
- **Receipt totals** — receipt totals are now calculated from the sum of non-ignored line items instead of being edited as a separate free-form number.
- **Receipt line matching** — strengthened label normalization and fuzzy scoring so confirmed mappings generalize better across OCR noise, package sizes, receipt codes, trailing prices, and merchant variants.
- **Receipt mapping CSV format** — extended the import/export kit with classifier term rows so external/local LLM workflows can suggest reusable parsing vocabulary as well as category mappings.
- **OCR-aware parsing and categorization** — receipt parsing now applies active `OCR_ALIAS` corrections to a temporary OCR text copy before extraction, keeps raw OCR labels visible for review, and scores common OCR spelling confusions such as `totlet`/`toilet`, `mi1k`/`milk`, and Danish character variants.
- **Portable receipt mapping imports** — import preview now accepts category/subcategory names as a fallback when IDs are blank, while still treating supplied IDs as authoritative.
- **Receipt OCR preprocessing** — receipt photo OCR now applies camera orientation, grayscale, and contrast preprocessing before Tesseract, then keeps the best receipt-like segmentation result so sideways phone metadata no longer produces empty line extraction.
- **Danish receipt OCR** — the API Docker image now includes Danish Tesseract data and OCR prefers `dan+eng`, improving Danish characters such as `Ø/ø` and `Å/å` while retaining an English fallback.
- **Danish receipt vocabulary** — expanded receipt training seed data with Danish supermarket/product vocabulary, common OCR variants, and selected brand/package noise terms so fuzzy matching has useful baseline mappings before household-specific learning.
- **Expanded receipt subcategories** — added receipt-focused default subcategories for household supplies, personal care, clothing, children/baby, pets, leisure/gifts, dairy, bakery, fish, condiments, frozen food, snacks, drinks, and related grocery groupings.
- **Shared household receipt category** — day-to-day receipt shopping seed mappings now use a new `Shared Household Spending` high-level category, keeping grocery, household supplies, personal care, baby, pets, pharmacy, clothing, and gift distinctions as lower-level receipt subcategories.
- **Receipt training ownership** — receipt classifier vocabulary and learned matching data now have dedicated `/admin/receipt-training` APIs and UI, keeping bulk tuning under system administrator control.

### Fixed
- **Receipt OCR timeout** — server-side image OCR now has a bounded execution timeout so difficult uploads return to a reviewable draft instead of leaving the intake button spinning indefinitely.
- **Local API rate limiting** — made the global API rate limit configurable and disabled it by default in the Docker dev stack so normal local web usage no longer exhausts the shared request bucket.
- **Container startup safety** — removed the unconditional Prisma `--accept-data-loss` startup path; destructive schema push now requires explicitly setting `SCHEMA_SYNC_MODE=force-push`.
- **Docker web caching** — changed nginx caching so the SPA shell is not cached while hashed assets remain cacheable, preventing old frontend bundles from lingering after local image rebuilds.
- **Receipt file route hardening** — added route-level throttles for receipt upload/download and rebuilt local receipt file paths from validated storage identifiers instead of request-derived path fragments.

---

## [0.57.2] - 2026-05-19 — Docker API build fix

### Fixed
- **Local Docker image builds** — added OCR/PDF dependencies to the API image build while keeping package manager and Prisma downloads on normal TLS verification.
- **Receipt import upload flow** — made the selected-file action explicit by changing the submit state to “Upload and parse receipt,” removed invalid nested label markup around the file picker, cleared the JSON content type inherited by the shared API client before sending receipt `FormData`, and surfaced upload errors with a toast as well as inline text.
- **Receipt photo upload size** — raised nginx's request body limit to 10 MB to match the API multipart limit, allowing normal phone photos of receipts to reach the upload endpoint.
- **Receipt currency handling** — receipt parsing now prefers the currency detected from receipt text and only falls back to the configured household/base currency when none is present; the receipt review form now uses the existing enabled currency list instead of a free-text currency field.

---

## [0.57.1] - 2026-05-18 — Smarter receipt line classification

### Added
- **Hybrid receipt classifier** — receipt line categories now use exact household mappings, cross-merchant exact matches, fuzzy historical matching, deterministic rules, and optional local-only AI categorization for remaining unclassified lines.
- **Receipt review filter** — added a focused review toggle that shows only receipt lines missing a category or marked low confidence.

### Changed
- **Receipt AI categorization is explicitly opt-in** — `RECEIPT_AI_CATEGORIZE=true` is required before a configured local model may suggest line categories; suggestions are validated against active household-visible expense categories and subcategories.

---

## [0.57.0] - 2026-05-18 — Receipt consumption imports

### Added
- **Receipt OCR and line-item consumption categorization** — added household receipt imports with image/PDF or pasted OCR text parsing, review/edit workflow, category suggestions, learned household mappings, confirmed consumption summaries, and a dedicated Receipts household page.
- **Receipt data model and API** — added separate receipt, receipt line item, and receipt category mapping tables plus authenticated household receipt endpoints; confirmed receipts remain actual consumption records and do not create planned `Expense` entries or recalculate budget transfers.
- **Receipt subcategories** — added lower-level receipt classifications under existing expense categories, with seeded defaults such as Food & Groceries → Food, Alcohol, Beer, Wine, Vegetables, Meat, Candy, and Toys; households can add their own subcategories while reviewing receipts.
- **Local receipt file storage and review** — receipt uploads are stored on the API server under `UPLOAD_DIR/receipts/` and served through authenticated household endpoints so the original receipt can be viewed beside extracted line items.
- **Server-side receipt OCR** — added local API-side OCR using Tesseract for images and Poppler for scanned PDFs, with persisted upload volumes in Docker deployments.
- **Local-only receipt AI support** — optional AI enhancement is limited to locally configured model endpoints (`LOCAL_AI_BASE_URL` + `LOCAL_AI_MODEL`); deterministic parsing and rule-based categorization remain available without AI.
- **Repository agent guidance** — added `AGENTS.md` so forked repos include Codex/agent project conventions alongside `CLAUDE.md`.

---

## [0.56.0] - 2026-04-23 — Budget years UX improvements

### Added
- **"New simulation" button** restored in the Simulations section of Budget Years — opens a dedicated modal to pick a source year and name the simulation, without having to go through the Copy flow
- **Savings links in Budget Years** — "Savings" link added alongside "Expenses" for every budget year and simulation row, deep-linking directly to the savings page filtered to that year

### Changed
- **Simulation actions visible to all household members** — create, rename, promote, delete, and navigate to expenses/savings for simulations no longer require admin role; regular budget year admin actions (copy, retire) remain admin-only
- **Docker dev docs** — README now documents how to spin up and build the full stack locally using `docker-compose.dev.yml`, including env overrides and teardown
- **README corrections** — fixed `APP_URL` → `PUBLIC_URL` in reverse proxy docs; added payslip import to the Personal income management feature description

---

## [0.55.2] - 2026-04-13 — Fix household Sankey net pay

### Fixed
- **Household dashboard Sankey node values now show correct net pay** — outgoing link values were previously split using gross-based `sharePct`, so members with different effective tax rates showed inflated or deflated node widths/labels; replaced with a net-based share (`monthlyAllocatedNet / totalMonthlyNet`) so each member node's D3 value exactly equals their actual allocated net income

---

## [0.55.1] - 2026-04-12 — README overhaul

### Changed
- **Rewrote `README.md`** — added payslip import and Danish tax calculation to the features list; added a full configuration reference table for all env vars; added an "AI payslip parsing" section explaining the `ANTHROPIC_API_KEY` optional feature and its privacy model; fixed incorrect `APP_URL` reference in the reverse proxy section (correct var is `PUBLIC_URL`); expanded the stack table to include all frontend and backend libraries; updated development section to mention `ANTHROPIC_API_KEY`

---

## [0.55.0] - 2026-04-12 — Codebase cleanup & docs overhaul

### Changed
- **Removed `packages/shared` orphaned workspace** — had no `package.json`, was never imported by either app; types it defined are already present locally in `apps/web/src/lib/parsePayslipCsv.ts` and `apps/api/src/lib/taxCalcDK.ts`; removed `"packages/*"` from root workspace definition
- **Consolidated frontend constants** — `AccountType`, `ACCOUNT_TYPE_LABELS`, and `calcMonthly` were each defined identically in 4 separate page files; extracted to `apps/web/src/lib/constants.ts`
- **Removed duplicate `QueryClient`** in `apps/web/src/main.tsx` — `App.tsx` already creates its own `QueryClientProvider`; the outer one in `main.tsx` was never reached by any query
- **Removed unused `requireBookkeeperOrAdmin` export** from `apps/api/src/plugins/authenticate.ts` — exported but never imported in any route
- **Added `ANTHROPIC_API_KEY` to env templates** — `.env.example` and `deploy/.env.example` now document this optional key for AI payslip parsing
- **Fully updated `docs/architecture.md`** — added Account, BudgetTransfer, ExpenseOccurrence, SavingsOccurrence, Automation/AutomationRun, TaxCardSettings entities; updated salary_records and monthly_income_overrides with payslipLines/deductionsSource fields; complete accurate API endpoint list reflecting all implemented routes
- **Updated `CLAUDE.md`** — removed stale `packages/shared` reference; updated calculation helpers pointers; added tax card and payslip model notes; added rules to always update CHANGELOG and architecture docs on commits

---

## [0.54.0] - 2026-04-12 — Payslip import & manual entry (PAY-001)

### Added
- **"Import payslip" button per job in the Monthly Overrides tab** — opens a three-tab import dialog for each job
- **CSV template import** (primary, privacy-preserving) — download a pre-filled template, enter your payslip numbers, upload; parsed entirely in the browser with no data sent externally; supports all Danish payslip formats via a `row_type` / `key_or_type` / `label` / `value_or_amount` structure
- **Manual entry** — wizard-style form: year/month, employer, gross, net, employer pension, plus a line-by-line deduction builder with a friendly type picker (no need to know AM-bidrag taxonomy)
- **AI-assisted parsing** (opt-in only) — explicit privacy consent checkbox required before any data leaves the system; accepts PDF, PNG, JPEG, or pasted text; requires `ANTHROPIC_API_KEY` on the server; returns 503 `AI_NOT_CONFIGURED` if not set; uses Claude Haiku for extraction
- **Payslip review modal** — all three import paths end in a shared review step: edit employer, period, gross, net, add/remove/reclassify individual deduction lines, balance indicator (✓/⚠ ±1 DKK), reimbursements panel (km-penge, rejseafregning — info only), and AI notes callout; confirm writes a `MonthlyIncomeOverride` with `deductionsSource: PAYSLIP_IMPORT`
- **`PAYSLIP_IMPORT` deductions source** — new value alongside `MANUAL` and `CALCULATED`; shown as a distinct green "Payslip imported" badge in the overrides table (vs. blue "Payslip entered" for manual)
- **`PayslipExtraction` shared type** — added to `packages/shared/src/index.ts`; represents the structured output of any import path before confirmation
- **`POST /jobs/:id/payslips/parse` API endpoint** — AI parse route; validates job ownership; returns `PayslipExtraction` JSON; no database writes (parse-and-return only)

### Taxonomy (payslip line classification)
Items correctly handled across all four analysed payslip formats (Lime/Lessor 2021, Cepheo Oct 2023, Cepheo Sep 2025, CGI Dec 2025):
- `benefit_in_kind` — Fri telefon / Fritelefon value
- `pre_am` — pension employee %, ATP, sundhedssikring brutto, brutto salary-sacrifice (phones/devices)
- `am_bidrag` — AM-bidrag (8%)
- `a_skat` — A-skat
- `post_tax` — sundhedssikring netto, kantine, personaleforening, social club
- Excluded from income/deductions: km-penge, rejseafregning (→ reimbursements), B-indkomst, feriepenge section, pension firmaandel (→ `pensionEmployerMonthly`)

---

## [0.53.0] - 2026-04-11 — Payslip data structure rework + Danish tax calculation fix

### Changed
- **`payslipLines` replaces seven individual deduction columns** — `SalaryRecord` and `MonthlyIncomeOverride` now store deductions as a typed JSON array of `PayslipLine` objects (`{ label, amount, type, sankeyGroup, isCalculated }`) instead of seven separate `Decimal?` columns (`amBidragAmount`, `aSkattAmount`, `pensionEmployeeAmount`, `pensionEmployerAmount`, `atpAmount`, `bruttoDeductionAmount`, `otherDeductions`); supports arbitrary payslip structures, benefit-in-kind lines, and future line types without schema changes
- **`pensionEmployerMonthly` is now a dedicated field** — employer pension was previously stored alongside employee deductions; separated to make clear it is an employer cost not deducted from net pay
- **Sankey endpoint aggregates from `payslipLines.sankeyGroup`** — deduction node values are computed by summing lines that share the same `sankeyGroup`, making it trivial to add new line types without touching the Sankey logic

### Fixed
- **Critical: pension employee and ATP are pre-AM deductions** — both were incorrectly calculated on full gross after AM-bidrag; they now reduce the AM-indkomst base *before* AM-bidrag is applied, matching real Danish payroll (SKAT rules); this affected all auto-calculated records
- **AM-bidrag and A-skat now truncate to whole DKK** — real Danish payroll systems floor (not round) both tax amounts; switched `Math.round` → `Math.floor` for these two lines
- **Calculated net always overwrites manually entered net** — when a tax card is present, the auto-calculated `net` value is stored unconditionally; a stale manually entered net from before a tax card was added can no longer persist after a re-save
- **Tax card records are now editable in the frontend** — an Edit button on each tax card row pre-fills the form and calls `PUT /jobs/:id/taxcard/:settingsId`; previously only create was exposed in the UI

### Migration
- Drops old seven deduction columns, adds `payslipLines JSONB` and `pensionEmployerMonthly DECIMAL(10,2)`; resets `deductionsSource = NULL` on all existing rows so they are recalculated (with the corrected formula) on the next save

---

## [0.52.0] - 2026-04-11 — Payslip deduction UI (Sprint 27)

### Added
- **Country selector on job create/edit form** (#176) — jobs now show a country dropdown (DK default); selecting DK enables tax-card and deduction features; other countries hide the DK-specific sections
- **Tax card settings form per job** (#177) — collapsible section on each DK job card; add/view tax card records (effective-dated); shows active badge on the current card; fields: trækprocent, personfradrag/month, municipality label, employee/employer pension %, ATP override, and a dynamic bruttolønsordning item list
- **Enhanced salary record form with deduction breakdown** (#178) — DK jobs show a `DeductionPanel` below the gross amount field; panel displays auto-calculated lines (AM-bidrag, A-skat, ATP, pension employee) with a ✏ override button per line; override resets with ↺; net pay shown live; no tax card shows a prompt to add one
- **Monthly override with deduction section** (#179) — the add-override modal gains a collapsible deduction section mirroring the salary form panel; overrides are per-field and cleared on close
- **3-column Sankey visualisation** (#180) — when any active salary record has deduction data the Sankey switches to a 3-column layout: Jobs → deduction nodes (AM-bidrag, A-skat, Pension employee, ATP, Brutto benefits, Other) + Net Pay → Expenses / Savings / Surplus / Unallocated; employer pension info row shown below the chart when present; layout falls back to 2-column when no deduction data exists

---

## [0.51.0] - 2026-04-11 — Danish tax engine & auto-calculation on save (Sprint 26)

### Added
- **Danish payroll tax calculation engine** (`taxCalcDK.ts`) (#173) — server-side calculation of AM-bidrag, A-skat (with top-skat), ATP, employee/employer pension, and net pay from a gross salary and active `TaxCardSettings` record; 2024 constants (top-skat threshold 49,075 DKK/month, top-skat rate 15%, AM-bidrag 8%, default ATP 99 DKK)
- **Auto-calculate deductions on salary record save** (#174) — `POST /jobs/:id/salary` and `PUT /jobs/:id/salary/:salaryId` call `resolveDeductions()` which: (1) uses explicit client-supplied deduction fields if present (MANUAL), (2) auto-calculates from the active tax card if the job is DK and a card exists (CALCULATED), or (3) stores no deductions (fallback); same logic applies to `POST /jobs/:id/overrides`
- **Granular Sankey endpoint** (#175) — `GET /users/me/income/sankey` detects whether any active salary/override record has `deductionsSource != null` and switches between a 3-column granular layout (Jobs → AM-bidrag, A-skat, Pension, ATP, Brutto, Other Deductions, Net Pay → right side) and the previous 2-column fallback; returns `employerPensionMonthly` metadata when employer pension is set
- **`calcDanishDeductions` in shared package** — mirrors the API engine for frontend live-preview use; exported from `packages/shared` along with `TaxCalcInput` and `TaxCalcResult` types

---

## [0.50.0] - 2026-04-11 — Payslip income breakdown: data foundation (Sprint 25)

### Added
- **`Job.country` field** — each job now carries a country code (default `"DK"`); drives country-specific payslip UI and tax calculation in later sprints
- **`TaxCardSettings` model** — per-job, effective-dated tax card configuration for Danish payroll: trækprocent, personfradrag (monthly), municipality label, employee/employer pension percentages, ATP override, and a `bruttoItems` JSON list for pre-tax salary-sacrifice deductions (bruttolønsordning)
- **Payslip deduction breakdown on `SalaryRecord`** — optional fields `amBidragAmount`, `aSkattAmount`, `pensionEmployeeAmount`, `pensionEmployerAmount`, `atpAmount`, `bruttoDeductionAmount`, `otherDeductions` (JSON), and `deductionsSource` (`"MANUAL"` | `"CALCULATED"`); Zod validates net ≈ gross − deductions (±1 DKK tolerance) when deductions are provided
- **Same deduction fields on `MonthlyIncomeOverride`** — mirrors the salary-record breakdown so per-month payslip data can be recorded for unusual months (overtime, tax changes, etc.)
- **Tax card settings API** — `GET/POST/PUT/DELETE /jobs/:id/taxcard` for managing `TaxCardSettings` records; follows same effective-date versioning pattern as salary records
- **Shared payslip types** — `BruttoItem`, `OtherDeductionItem`, `DeductionFields`, and `TaxCardSettingsData` interfaces exported from `packages/shared`

---

## [0.49.0] - 2026-04-11 — Mobile & responsive design fixes

### Added
- **Household name as dashboard link** — the household name in the top header is now a clickable link back to the household dashboard, making it easy to return to the overview from any page on small screens; multi-household users retain the chevron dropdown for switching

### Fixed
- **Table horizontal scrolling** — all data tables (expenses, savings, income, dashboard, household settings, categories, budget years, compare, and all admin pages) now scroll horizontally on narrow screens instead of being clipped/invisible inside their `overflow-hidden` card containers; minimum widths set per table based on column count
- **Sidebar visible on foldable and landscape phones** — the persistent sidebar now appears at ≥ 640 px (was ≥ 768 px), so foldable phones (~673 px wide) and phones in landscape mode (~667 px wide) get the static sidebar layout
- **Admin navigation overflow** — the admin panel header navigation no longer clips on narrow screens; the header scrolls horizontally when its content exceeds the viewport width
- **Modal padding on small screens** — modal dialogs use reduced inner padding (`p-4`) on phones, giving form content adequate room; padding restores to `p-6` at ≥ 640 px

---

## [0.48.0] - 2026-04-06 — Security: Fastify v5 migration (Sprint 24)

### Security
- **Fastify v4 → v5** — resolves three high-severity CVEs: host/protocol spoofing via `X-Forwarded-Proto`/`Host` (GHSA-444r-cwp2-x5xf), content-type tab-character body-validation bypass (GHSA-jx2c-rxcm-jvmq), and unbounded memory allocation in `sendWebStream` (GHSA-mrq3-vjjr-p77c)
- **`@fastify/jwt` v8 → v10** — removes dependence on vulnerable `fast-jwt` versions; aligns with Fastify v5 peer requirements

### Changed
- `@fastify/cors` upgraded v9 → v11 (Fastify v5 peer)
- `@fastify/multipart` upgraded v8 → v9 (Fastify v5 peer)
- `@fastify/static` upgraded v6 → v9 (Fastify v5 peer)
- Removed unused `@fastify/swagger` and `@fastify/swagger-ui` dependencies

---

## [0.47.0] - 2026-04-05 — Budget-model dashboard UI, security hardening & CI

### Added
- **Budget-model-aware dashboard** — obligation tiles use model-specific amounts (`AVERAGE → monthlyEquivalent`, `FORWARD_LOOKING → forwardMonthlyEquivalent`, `PAY_NO_PAY → occurrence rows`); income-share splits applied for SHARED expenses
- **Per-model transfer breakdown** — `transfers/breakdown` and household summary use model-aware amounts; switching budget model triggers `recalculateTransfer` and seeds all remaining PAY_NO_PAY months
- **Dashboard layout** — Sankey moved directly below the 4-tile grid; monthly obligations follow; next-pending transfer shown instead of current calendar month
- **Dependabot config, CodeQL workflow, Trivy image scanning** and `npm audit` gate added to CI (#102)

### Fixed
- **Cascade-delete simulation dependencies** before deleting a budget year — prevents stale FK violations when a simulation is removed (#152)
- **Expense calendar 999.99 precision bug** — API now returns `amountInBase` as a Decimal-precise field; QUARTERLY/BIANNUAL/ANNUAL calendar cells use it directly instead of reconstructing from rounded `monthlyEquivalent`
- **Float precision** — expense and savings creation routes use Decimal arithmetic (`Prisma.Decimal`) for `amount × rate` instead of JS floating-point multiplication

### Security
- Rate limiting registered globally (200 req / 15 min); `/auth/login` tightened to 10 req / 15 min (#109)
- HTTP security headers via `@fastify/helmet` (#112)
- `JWT_SECRET` required at startup — server refuses to boot without it; hardcoded fallback removed (#108)
- `GET /users` scoped by role — regular users receive only `{id, name}` of active non-admin peers (#110)
- `allocationPct` capped at 100% in `AllocationSchema` (#113)
- Custom splits filtered to current household membership when copying budget years (#116)
- `isProxy` removed from member includes to prevent internal architecture disclosure (#115)
- Query params validated with Zod in jobs, households, and dashboard routes (#114)

---

## [0.46.0] - 2026-04-04 — Budget models (PAY_FULL_AMOUNT / PAY_NO_PAY / SPLIT_EVENLY)

### Added
- **Flexible budgeting models** — `BudgetModel` enum (`PAY_FULL_AMOUNT`, `PAY_NO_PAY`, `SPLIT_EVENLY`) added to `Household`; controls how the transfer amount is calculated and how shared expenses are split
- **PAY_NO_PAY occurrence rollover** — `recalculateTransfer` branches on budget model; PAY_NO_PAY creates `ExpenseOccurrence` / `SavingsOccurrence` records so each month's actual payment can be tracked independently
- **Budget model setting in household UI** — `budgetModel` exposed via `PUT /households/:id` and editable in Household Settings

### Fixed
- **Transfer calculation: no deficit carry-over** — forward monthly transfer now uses remaining-expense need only; deficits from under-paying past months are not compounded into future months (#83)
- `calcForwardMonthlyNeed` unit tests updated to match revised 2-argument signature

---

## [0.45.0] - 2026-04-03 — Transfer breakdown, obligation tiles & monthly cost fixes

### Added
- **Auto-mark transfer paid** — `autoMarkTransferPaid` setting on `Household`; when enabled, the monthly automation marks the previous month's PENDING transfer as PAID at the planned amount; toggle in Household Settings
- **Per-account transfer breakdown** — `GET /budget-years/:id/transfers/breakdown` aggregates expenses and savings by account; returns `monthlyAmount` per account and per-member per-account breakdown (ownership rules applied)
- **Obligation tiles show per-account rows** — each member sees which account to transfer to and how much; generic Shared/Personal split replaced by account-level rows

### Fixed
- **Transfer forecast divergence** — `calcForwardMonthlyNeed` is now called once for the current month and its result applied to all pending months, preventing the diverging series that inflated December amounts
- **Stale transfer amounts after marking paid** — marking a transfer PAID or reverting to PENDING now triggers `recalculateTransfer` so future months reflect the updated paid total
- **Income/trend timezone gap** — `refDate` now uses UTC-based date construction to avoid off-by-one month errors at local midnight boundaries
- **Expenses page monthly cost** — shows actual per-period cash amount rather than the stored `monthlyEquivalent` average; QUARTERLY/BIANNUAL/ANNUAL expenses display correctly
- Dev entrypoint: `prisma db push` uses `--accept-data-loss` flag to prevent blocking on destructive schema drift in development

---

## [0.44.0] - 2026-04-03 — Bug fixes: calendar view, automations backfill, transfer history

### Fixed
- **Calendar view respects startMonth/endMonth** — `getMonthValues` was filling all 12 months with the annual-average `monthlyEquivalent`; it now shows the true per-period cash amount only in the months the expense is active; QUARTERLY/BIANNUAL/ANNUAL payment placement is also clipped to the active range
- **Automations backfill for existing households** — households created before the BudgetTransfer system was introduced had no `monthly_transfer_snapshot` Automation record; a migration now inserts the missing rows so the monthly cron and manual triggers work for all households
- **Transfer history shows all 12 months** — `recalculateTransfer` was only writing a single record for the current month; past months were blank and the current month amount was inflated (`annualNeed / remainingMonths` instead of `annualNeed / 12`); the function now loops all 12 months: past months get the equal-split plan amount, current and future months use the forward-looking formula; PAID/ADJUSTED months are never overwritten
- **Transfer grid seeded on budget year creation/promotion** — creating an ACTIVE budget year or promoting a simulation now immediately fires `recalculateTransfer` so the full 12-month transfer grid exists from the start

---

## [0.43.0] - 2026-04-03 — Forward-looking monthly budget calculation (Sprint 23)

### Added
- **BudgetTransfer system (#133–140)** — expense and savings changes no longer affect past months; a `BudgetTransfer` record per month stores the recommended transfer amount using the formula `max(0, (annualNeed − alreadyPaid) / remainingMonths)`
- **Automation runner + monthly cron (#136)** — `Automation` and `AutomationRun` models; `runAutomation()` / `runAllEnabledAutomations()`; cron fires on the 1st of each month (`0 0 1 * *`); `monthly_transfer_snapshot` automation seeded on household creation
- **Budget transfers REST API (#137)** — `GET /budget-years/:id/transfers`; `PATCH .../mark-paid`; `PATCH .../mark-pending`
- **Admin automations REST API (#138)** — list, toggle, trigger, trigger-all, run history; all routes require `SYSTEM_ADMIN`
- **Transfer tile on dashboard (#139–140)** — transfer amount tile with mark-as-paid modal and collapsible month history table

### Changed
- `calcForwardMonthlyNeed()` added to `calculations.ts` with 8 unit tests (Jan/Jul/Dec, paid transfers, edge cases)
- `recalculateTransfer()` wired fire-and-forget into expenses and savings `POST`/`PUT`/`DELETE` routes

---

## [0.42.0] - 2026-04-02 — Accounts

### Added
- **#107 Account tracking** — `Account` model (`BANK`, `CREDIT_CARD`, `MOBILE_PAY`) with personal accounts per user and household-level shared accounts; expenses and savings entries gain an optional account tag
- **Account CRUD API** — `GET/POST/PATCH/DELETE /users/me/accounts` (personal) and `/households/:id/accounts` (household); combined dropdown endpoint at `/budget-years/:id/accounts`; 409 safeguard blocks deletion of accounts still in use
- **Account UI** — Accounts tab on Profile page (personal); Accounts section on Household page (admin write, member read); account dropdown in expense and savings forms grouped by personal/household; account badge on list rows; account filter pills; by-account breakdown on household dashboard

---

## [0.41.0] - 2026-04-01 — Header navigation consolidation

### Changed
- **Consolidated header nav into dropdowns** — removed loose links (Dashboard, Personal Income, Admin) from the header bar; reorganised into `HeaderSettingsMenu` (gear icon: Household Settings, Admin Panel) and `HeaderUserMenu` (avatar: Personal Income, Profile, Change Password, Sign out)

---

## [0.40.0] - 2026-04-01 — Personal dashboard refocus (#127)

### Added
- **New `/users/me/dashboard` endpoint** — income, expenses, savings, and surplus all scoped to the requesting user; household cards retain full household totals
- **4-tile layout with monthly/annual toggle** — Income, Expenses, Savings, Surplus tiles; the toggle scales all monetary values across tiles and household cards simultaneously
- **Sparkline charts on dashboard tiles** — optional per-tile sparklines controlled by a new `showDashboardSparklines` user preference (default: on)
- **Surplus as a full tile** — promoted from a banner to a first-class tile alongside Income, Expenses, Savings

### Fixed
- **Household card income and surplus** use full household totals (not the viewing user's share)
- **Sankey nodes show formatted amounts** below each node name; removed unused `DeltaBadge` component

### Changed
- **`+ New household` button** restricted to `SYSTEM_ADMIN` users
- Footer version bumped to `0.40.0`

---

## [0.39.0] - 2026-03-31 — Compare dashboard income fallback

### Fixed
- **Compare dashboard income tiles show 0** — when comparing budget years that have no `HouseholdIncomeAllocation` records (e.g. older/retired years), the compare endpoint now falls back to the most recent budget year in the same household that does have allocations; the salary reference date remains tied to the actual compared year so salary snapshots stay correct

---

## [0.38.0] - 2026-03-28 — Personal income on user dashboard

### Fixed
- **User dashboard income tile shows personal income** — the `/me/summary` endpoint was using total household income instead of the current user's allocated share; now filters `calcIncomeForYear` results to the requesting user's `memberIncome` entry for both the active and previous budget year

---

## [0.37.0] - 2026-03-27 — Currency markers throughout; expense date ranges

### Added
- **#124 Currency code next to all monetary amounts** — a shared `useFmt()` hook (and `useBaseCurrency()`) fetches the base currency from `/config` once (stale-time: Infinity) and formats every monetary value as `1,234.56 DKK`; replaces bare number formatting across all pages (Expenses, Savings, Dashboard, User Dashboard, Compare, Income, History, Household Income)
- **#106 Expense date ranges (partial)** — expenses can now have an optional start month and end month; the `monthlyEquivalent` stored in the database is adjusted to the annual average for partial-year expenses (e.g. a quarterly €900 expense active only May–Aug counts as €225/mo averaged over 12 months); the expense form has month picker dropdowns; the expense list shows a `May–Aug` badge on partial-year rows and dims rows whose `endMonth` has already passed in the current year
- **Month range validation** — API rejects payloads where `startMonth > endMonth`; `copyBudgetYear` copies `startMonth`/`endMonth` to new years and simulations

### Changed
- **`SankeyChart`** now accepts a `currency` prop instead of capturing the base currency itself; callers pass `useBaseCurrency()` so the chart stays a pure presentational component
- **`ComparePage`** period-aware formatter refactored to a `makeFmt(currency)` factory so the period-multiplier logic stays local while currency comes from the shared hook
- Footer version bumped to `0.37.0`

---

## [0.36.0] - 2026-03-27 — Gross/net toggle on income charts; bonus history fix

### Added
- **Gross/Net toggle on 12-month income trend** — personal dashboard now has a Gross/Net segmented control above the trend chart; defaults to Gross; per-job lines and totals switch accordingly
- **Gross/Net toggle on income history chart** — the Income History chart on the Personal Income page now defaults to Gross (was Net); toggle behaviour unchanged

### Fixed
- **Income history bonus spikes** — `SPREAD_ANNUALLY` bonuses now show their full amount in the payment month on the history chart instead of being divided by 12 and spread across every month; matches `ONE_OFF` behaviour

### Changed
- **Income trend API** (`/users/me/income/trend`) now returns `monthlyNet[]` alongside `monthly[]` per job, `totalNet[]` alongside `total[]`, and `amountNet` on each bonus entry so the frontend can toggle between gross and net without a second request

---

## [0.35.0] - 2026-03-27 — Gross income splits, Sankey fix, navigation, refactoring

### Added
- **My Income link always visible** (#117) — "My Income" link added to the main header navigation (visible on all pages); user avatar dropdown now also includes My Income and Change Password entries for quick access without going through the household page

### Fixed
- **#105 Personal Sankey proportional share** — the personal dashboard Sankey now shows each user's proportional share of household expenses and savings (based on gross income share) rather than the full household totals; a surplus node appears when the user's allocated income exceeds their share of spending
- **Gross income as split basis** (#104) — member share percentages across all dashboards and income summaries are now calculated from gross income rather than net; displayed income figures remain net; the income trend chart and Sankey source values switched to gross

### Changed
- **Household income summary** (`/households/:id/income-summary`) now returns `monthlyAllocatedGross` per member alongside the existing net figure, plus `sharePct` derived from gross
- **Household dashboard** member income cards show gross income with share % and net income below it
- **Personal income trend** endpoint switched to gross amounts for salary records, overrides, and bonuses
- Footer version bumped to `0.35.0`

### Refactored (internal, no behaviour change)
- **#119 `toNum()` helper** — `apps/api/src/lib/decimal.ts` centralises all Prisma Decimal-to-number conversions; replaced 50+ `parseFloat(x.toString())` calls across routes and `incomeCalc.ts`
- **#120 `partitionByOwnership()`** — shared utility in `lib/ownership.ts` replaces duplicated SHARED/INDIVIDUAL/CUSTOM split blocks in `dashboard.ts`
- **#121 `assertHouseholdAccess()`** — shared auth guard in `lib/ownership.ts` replaces inline `prisma.householdMember.findUnique` checks across `dashboard.ts`, `compare.ts`, `jobs.ts`, `budgetYears.ts`
- **#122 `copyBudgetYearContent()`** — helper in `budgetYears.ts` removes ~60 lines of duplicated expense/savings copy logic between the copy-to-year and copy-to-simulation branches
- **#123 Frontend constants** — `apps/web/src/lib/constants.ts` exports `FREQ_LABELS` and `FREQUENCIES`; removed local definitions from `DashboardPage`, `HouseholdIncomePage`, `ComparePage`, `ExpensesPage`, `SavingsPage`

---

## [0.33.0] - 2026-03-27 — Bug fixes, security hardening, household lifecycle

### Added
- **Household deactivate / reactivate** (#101) — household admins can deactivate a household from the Settings page; deactivated households are hidden from the dashboard; system admins can hard-delete a household (blocked if an active budget year exists)
- **System admin household list** now shows inactive households (dimmed) and includes a Delete button with confirmation

### Fixed
- **#96 Display name** — user data is now refreshed from `/users/me` on every app load so the header always shows the current name from the database rather than a stale localStorage value
- **#97 Currency dropdown empty** — the `/currencies` endpoint now returns all enabled currencies from the Currency table even when no rate records exist yet (e.g. before the first Nationalbank sync); rates are `null` until the sync completes
- **#98 Session persists after data wipe** — all three auth guards (`authenticate`, `requireAdmin`, `requireBookkeeperOrAdmin`) now verify the user still exists and is active in the database after validating the JWT signature; deleted users are rejected with 401

### Changed
- **#100 ENV variable naming** — `APP_URL` renamed to `PUBLIC_URL` across all compose files and the API; old name still accepted as a fallback; `VITE_API_URL` removed from the deploy `.env.example` (it is a build-time variable that always defaults to `/api` in Docker and does not need to be set); inline comments added to compose files explaining every variable
- **#103 Docker Compose** — `docker-compose.yml` renamed to `docker-compose.dev.yml` to clearly separate the contributor build-from-source setup from the end-user `deploy/docker-compose.yml`
- Footer version bumped to `0.33.0`

---

## [0.32.0] - 2026-03-27 — Wider layouts for larger screens

### Changed
- **Dashboards** (`DashboardPage`, `UserDashboardPage`) expanded from `max-w-5xl` to `max-w-7xl` to make better use of wider screens
- **Compare page** expanded from `max-w-6xl` to `max-w-7xl`
- **Tables & lists** (`ExpensesPage`, `HistoryPage`, `IncomePage`, `HouseholdIncomePage`) expanded from `max-w-4xl/5xl` to `max-w-6xl`
- **Admin pages** (`UsersPage`, `HouseholdsAdminPage`, `CurrenciesAdminPage`, `CategoriesAdminPage`) expanded from `max-w-4xl/5xl` to `max-w-6xl`
- **Expense calendar view** uses full available width (`w-full`) with no cap, since the 13-column grid benefits from every available pixel
- Settings and form pages remain at `max-w-4xl` (no change)
- Footer version bumped to `0.32.0`

---

## [0.31.0] - 2026-03-27 — Monthly expense calendar (EXP-005)

### Added
- **Calendar view** on the Expenses page — toggle between "List" and "Calendar" using the new view switcher in the controls bar
- **Yearly expense grid**: one row per expense, 12 month columns (Jan–Dec) + row total, with a footer row showing monthly totals and a grand total
- **Heatmap colouring**: cells are tinted amber proportionally to the column's maximum value, making high-spend months immediately visible
- **Frequency-aware month logic**: MONTHLY/WEEKLY/FORTNIGHTLY expenses show the monthly equivalent in every column; QUARTERLY fills Mar/Jun/Sep/Dec with the actual charge; BIANNUAL fills Jun/Dec; ANNUAL fills Dec only — empty months show "—"
- **Recurring indicator**: a `↻` glyph marks monthly/weekly/fortnightly expenses so periodic ones stand out

### Changed
- Footer version bumped to `0.31.0`

---

## [0.30.0] - 2026-03-27 — Per-member expense breakdown (HH-005)

### Changed
- **Member expense splits section** redesigned from a dense table into per-member cards, each showing shared expenses, personal expenses, and a prominent "Amount to transfer / mo" total; the current user's card is highlighted in amber
- Footer version bumped to `0.30.0`

---

## [0.29.0] - 2026-03-27 — Household income flow diagram (VIZ-001)

### Added
- **Income flow Sankey diagram** on the household dashboard — shows each income member's contribution flowing proportionally into expense categories, savings, and surplus; member nodes are colour-coded on the left, target nodes on the right
- **Shared `SankeyChart` component** (`components/SankeyChart.tsx`) extracted from personal dashboard so both the household and personal dashboards use the same rendering logic

### Changed
- `UserDashboardPage` now imports `SankeyChart` from the shared component instead of defining it inline
- Footer version bumped to `0.29.0`

---

## [0.28.0] - 2026-03-27 — Personal dashboard income overview (DASH-004)

### Added
- **Income overview on personal dashboard** — the dashboard at `/` now shows personal income summary cards (monthly total, allocated, unallocated, allocation %), an income flow (Sankey) diagram, and a 12-month income trend chart, placed below the household cards
- **"Manage jobs & salary →" link** on the dashboard for quick access to income management

### Changed
- **Footer version** updated to `0.28.0`
- **Profile page** Income tab removed — the income overview is now on the dashboard; the Profile page retains Profile and Households tabs

### Fixed
- **Double footer bug** — `AppFooter` was rendered inside both `UserDashboardPage` and `GlobalLayout`, causing a duplicate footer; removed the redundant render from the page component

---

## [0.27.0] - 2026-03-27 — Admin panel: currency & category management (ADMIN-005)

### Added
- **Currency management page** (`/admin/currencies`) — admin can view all managed currencies showing code, name, conversion rate, last-updated date, and enabled/disabled status; add new currencies with code, name, and initial rate; edit name or rate; enable/disable (base currency cannot be disabled); "Sync rates" button triggers a manual pull from Danmarks Nationalbank
- **`Currency` model** — new table stores admin-managed currency catalog (`code`, `name`, `isEnabled`); `GET /currencies` now filters out disabled currencies via a LEFT JOIN; backward-compatible (currencies with no catalog row continue to appear)
- **`GET /admin/currencies`** — lists all currencies in the catalog joined with their latest rate and last-updated date
- **`POST /admin/currencies`** — creates a currency catalog entry and an initial `CurrencyRate` row
- **`PATCH /admin/currencies/:code`** — updates name, isEnabled, or inserts a new rate row; base currency cannot be disabled
- **Category management overhaul** (`/admin/categories`) — admin can now view all system-wide categories (name, type, active status, usage count), add new system-wide categories, rename existing categories, and toggle active/inactive; custom household categories are shown in a separate tab with the existing promote action
- **`isActive` field on `Category`** — soft-deactivation; inactive categories are hidden from new entries but remain on historical records; `GET /categories` filters to `isActive: true` for non-admin users
- **`POST /admin/categories`** — creates a system-wide category (name, type, optional icon)
- **`PATCH /admin/categories/:id`** — renames a category or toggles `isActive`
- **Forbidden page** (`/403`) — pirate-themed 403 page shown when a non-admin navigates to any `/admin/*` route
- **"Admin" navigation link** — visible only to system admin users in the household sidebar header and global layout header
- **15 default currencies seeded** — DKK, EUR, USD, GBP, SEK, NOK, CHF, JPY, CAD, AUD, PLN, CZK, HUF, RON, BGN pre-populated on first seed

### Changed
- Admin sub-navigation now includes a **Currencies** tab alongside Users, Households, and Categories
- Non-admin access to `/admin/*` routes now redirects to `/403` instead of `/`
- "Users" shortcut link in the household header renamed to "Admin"

---

## [0.26.0] - 2026-03-26 — User dashboard overview (DASH-004)

### Added
- **User dashboard** — new landing page at `/` replaces the plain household list; shows four summary cards (Monthly Income, Monthly Expenses, Monthly Savings, Household count) with ↑/↓ % delta vs the previous budget year
- **`GET /me/summary` API** — aggregates income, expenses and savings across all of the user's active household budget years; includes `previousTotals` for period comparison and a per-household breakdown
- **Household overview cards** — each household is shown as a rich card with role badge (Admin/Member), budget year status badge, a mini stats grid (income/expenses/savings/surplus), warning indicators (expenses exceed income, no savings) and member count

### Changed
- Default landing page after login is now the user dashboard instead of the plain households list; the "New household" button and create modal are embedded in the dashboard

---

## [0.25.0] - 2026-03-26 — Savings ownership, custom splits & savings categories

### Added
- **Custom percentage split for expenses** — expenses now support a third ownership mode ("Custom split") where each household member is assigned an explicit percentage; the split inputs show a live sum indicator that turns green when the total reaches 100 %
- **Custom percentage split for savings** — savings entries have the same three ownership modes: Shared (income-% pool), Individual (single member), and Custom split (per-member %)
- **Savings ownership** — savings entries now carry an `ownership` field (`SHARED` / `INDIVIDUAL` / `CUSTOM`) with the same semantics as expenses; individual savings show the owner's name as a blue chip in the table
- **Savings categories** — savings entries can be assigned an optional category (Vacation, Renovation, Rainy Day Fund, General) displayed as an icon + name badge in the table
- **Unified Category model** — `ExpenseCategory` is generalised into a single `Category` table with a `categoryType` discriminator (`EXPENSE` | `SAVINGS`); new category types can be added in future without a new table
- **Default savings categories** — four system-wide savings categories seeded on first boot: Vacation (Plane), Renovation (Hammer), Rainy Day Fund (Umbrella), General (PiggyBank)
- **CategoriesPage split by type** — the household categories page now renders two sections (Expense categories / Savings categories); the "New category" button in each section defaults to the correct type
- **Dashboard savings splits** — `memberSplits` in the summary API now includes `monthlySavingsSharedOwed`, `monthlySavingsIndividualOwed`, `monthlySavingsCustomOwed`, and `monthlySavingsTotalOwed`
- **"Custom split" badge on expense and savings rows** — purple pill shown in the table for entries using custom % split

### Changed
- `Expense` schema: added `ownership ExpenseOwnership @default(SHARED)` and `customSplits ExpenseCustomSplit[]`
- `SavingsEntry` schema: added `ownership`, `ownedByUserId`, `categoryId`, and `customSplits SavingsCustomSplit[]`
- Dashboard `memberSplits`: added `monthlyCustomOwed` for expenses alongside existing `monthlySharedOwed` / `monthlyIndividualOwed` / `monthlyTotalOwed`
- Budget-year copy preserves custom splits for both expense and savings entries
- Categories API: `GET /categories` accepts optional `?type=EXPENSE|SAVINGS` query parameter; `_count` now covers both `expenses` and `savingsEntries`

---

## [0.24.0] - 2026-03-26 — Individual expenses

### Added
- **Individual expense ownership** — expenses can now be assigned to a specific household member via an optional "Assigned to" dropdown in the add/edit form; unassigned expenses remain shared (split by income %)
- **Owner badge on expense rows** — individual expenses display the owner's name as a blue chip in the expenses table
- **Per-member split breakdown on dashboard** — the member expense splits table now shows three columns: Shared owed (proportional split of shared pool), Individual (expenses assigned solely to that member), and Total owed

### Changed
- `Expense` schema: added `ownedByUserId String?` with a `SetNull` foreign key to `User`; all existing expenses default to `null` (shared)
- Dashboard API `memberSplits` response shape: replaced `monthlyExpensesOwed` with `monthlySharedOwed`, `monthlyIndividualOwed`, and `monthlyTotalOwed`
- Expense API (`POST`/`PUT`) validates that `ownedByUserId`, when provided, is an actual member of the household; returns 400 otherwise

---

## [0.23.0] - 2026-03-26 — Currency selection for expenses, salary & bonuses

### Added
- **Currency selector for salary records** — salary form now has a currency dropdown; gross/net amounts are stored in the chosen currency alongside the exchange rate; `getJobMonthlyIncome` converts to base currency for all income calculations
- **Currency selector for bonuses** — bonus form has the same currency dropdown with a live base-currency preview
- **Auto-sync currencies on first boot** — API syncs 31 currencies from Danmarks Nationalbank on startup if the `CurrencyRate` table is empty, so the expense/savings/income currency dropdowns have options without requiring a manual admin trigger
- **Edit & delete salary records** — each salary record in the history modal now has Edit and Delete buttons; editing pre-fills the form inline with a Cancel action

### Changed
- `SalaryRecord` schema: added `currencyCode String?` and `rateUsed Decimal?(18,6)`
- `Bonus` schema: added `currencyCode String?` and `rateUsed Decimal?(18,6)`
- Salary history table shows a Currency column
- Both salary and bonus forms show a "≈ X {base} " live preview when a foreign currency is selected

---

## [0.22.0] - 2026-03-26 — Sprint 22: Visual Identity & Polish

### Added
- **Design tokens in `tailwind.config.js`** — registered semantic color tokens (`brand.primary`, `brand.primary-hover`, `surface.base`, `surface.raised`, `surface.overlay`) with inline comments; existing Tailwind class names remain valid, tokens can be adopted incrementally (UX-018)
- **Favicon** — SVG skull-and-crossbones favicon at `apps/web/public/favicon.svg` displayed in the browser tab (UX-019)
- **Open Graph meta tags** — `og:title` and `og:description` added to `index.html` for link previews (UX-019)

### Changed
- **Browser tab title** — changed from "Personal Budgeteer" to "Budgeteer" in `index.html` (UX-019)
- **On-brand empty state copy** — replaced generic placeholder text across 10+ locations with pirate-flavored alternatives (UX-020):
  - "No households yet" → "No crews assembled yet"
  - "No savings entries yet" → "No gold stashed yet"
  - "No budget years yet" → "Your treasure chest is empty — no budget years yet"
  - "No simulations." → "No simulations charted."
  - "No custom categories yet" → "Uncharted territory — no custom categories yet" (CategoriesPage & CategoriesAdminPage)
  - "No expenses yet." → "No plunder recorded yet." (ExpensesPage & DashboardPage)
  - "No expenses match the filter" → "No plunder matches the filter" (ExpensesPage & ComparePage)
  - "No budget years recorded yet" → "No voyages logged yet" (HistoryPage)
  - "No jobs yet" → "No work on the horizon yet" (IncomePage)
  - "No households yet." → "No crews on the seas yet." (HouseholdsAdminPage)

---

## [0.21.0] - 2026-03-26 — Sprint 21: Consistency Pass

### Added
- **`CategoryFilter` component** — reusable pill-based multi-select for category filtering (`apps/web/src/components/CategoryFilter.tsx`); replaces the single `<select>` dropdown on ExpensesPage and extracts the inline pill filter from ComparePage (UX-017)
- **`PageHeader` in-page title component** — repurposed from nav bar to a title section with `title`, `subtitle`, and `action` slot; applied to all feature pages: Expenses, Categories, Budget Years, Savings, Household Income, Compare, History, Personal Income, Profile, and Households (UX-014)

### Changed
- **`Modal` size prop** — replaced freeform `maxWidth` string with typed `size` enum (`sm | md | lg`); confirmation dialogs use `sm`, standard forms use `md`, complex forms use `lg`; all modal usages across 7 pages updated (UX-016)
- **`inputClass` consolidated** — added `text-sm` to shared definition in `lib/styles.ts`; removed local redeclarations from LoginPage, ProfilePage, ChangePasswordPage, IncomePage, UsersPage (UX-015)
- `HouseholdsPage` (root `/`) now wrapped in `GlobalLayout` for a consistent header with logo and user menu
- ExpensesPage category filter upgraded from single-select dropdown to multi-select `CategoryFilter` pills

---

## [0.20.0] - 2026-03-26 — Sprint 20: Navigation Clarity & Routing

### Added
- **`GlobalLayout`** — shared header (logo + "← Back to household" link using `HouseholdContext` + user menu) wrapping `/`, `/income`, `/profile`, `/change-password`; replaces per-page `<PageHeader />` nav bars (UX-011)
- **`AdminLayout`** — shared admin header (logo + nav: Users / Households / Categories with active states) wrapping all 3 admin pages; consolidates the 3 different inline headers that existed before (UX-012)
- **`NotFoundPage`** — pirate-themed 404 page replacing the silent `<Navigate to="/" replace />` catch-all; includes a link back to home (UX-013)

### Changed
- Sidebar nav label: `Income` → `Household Income`; header link: `My income` → `Personal Income` to distinguish the two income pages (UX-010)
- Admin pages (`UsersPage`, `HouseholdsAdminPage`, `CategoriesAdminPage`) — inline headers removed; now rendered by `AdminLayout`
- Standalone personal pages — `<PageHeader />` nav bar removed from `IncomePage`, `ProfilePage`, `ChangePasswordPage`; header provided by `GlobalLayout`

---

## [0.19.0] - 2026-03-26 — Sprint 19: UX/UI Polish & Consistency

### Added
- **Shared style primitives** — `lib/styles.ts` exports `inputClass`, `selectClass`, `primaryBtn`, `secondaryBtn`, `dangerBtn` for consistent form and button styling across pages (UX-002)
- **`LoadingSpinner` / `PageLoader`** — shared spinner component; replaces all inline "Loading…" text across the app (UX-004)
- **`Modal` portal component** — shared `<Modal>` with Escape-to-close and click-outside-to-close; all inline modals replaced (UX-003)
- **`PageHeader` component** (later evolved in Sprint 21) — initial extraction for standalone pages (UX-006)
- **Sonner toast notifications** — `<Toaster>` wired in `App.tsx`; `toast.success` added to all create/update/delete mutations (UX-002)
- **Mobile sidebar hamburger** — `HouseholdLayout` gains a `<Menu>` button and overlay drawer on small screens (UX-008)

### Changed
- All destructive actions in HouseholdPage and IncomePage (close job, delete bonus/override, remove member) now show a confirmation dialog before proceeding (UX-001)
- Hover-only action buttons (ExpensesPage, SavingsPage) fixed to use `opacity-0 md:group-hover:opacity-100` (UX-005)
- Sort icons in HistoryPage and ExpensesPage replaced from `▲▼` characters to Lucide `ChevronUp`/`ChevronDown` (UX-007)
- Allocation dirty-state tracking, Save button, and 100% cap validation added to IncomePage allocation grid (UX-009)

---

## [0.17.0] - 2026-03-25 — Avatar, Bookkeeper Role & Household Switcher

### Added
- **User avatar** — circular avatar in all headers; initials fallback with deterministic colour (8-colour palette, name-hashed); BOOKKEEPER and SYSTEM_ADMIN users show an amber ring (AVT-001)
- **Avatar upload** — profile page lets users upload a JPG/PNG/WebP (max 2 MB); stored server-side via `POST /users/me/avatar`; served as static files from `UPLOAD_DIR/avatars/`; `DELETE /users/me/avatar` reverts to initials (AVT-002)
- **Header user dropdown** — clicking the avatar opens a menu with name, email, Profile link, and Sign out; replaces the plain user-name link and separate sign-out button (AVT-003)
- **`@fastify/multipart`** and **`@fastify/static`** registered in the API for file upload handling and avatar serving; `UPLOAD_DIR` env var (default `./uploads`) controls storage location
- **`BOOKKEEPER` role** — added to `Role` enum between `SYSTEM_ADMIN` and `USER`; `requireBookkeeperOrAdmin` middleware exported from authenticate plugin; admin user management page shows role selector and Bookkeeper option (BK-001)
- **Proxy users** — `isProxy Boolean` field on `User`; proxy users cannot log in (403 on `/auth/login`); admin can create proxy users without a password; proxy users cannot be given elevated roles (BK-003)
- **Bookkeeper proxy income entry** — BOOKKEEPER and SYSTEM_ADMIN can manage income for proxy users via `GET /users/:id/jobs` (extended permission check); "Manage income →" link shown next to proxy members in household settings; `/income?proxyUserId=` opens IncomePage with a banner "Entering income on behalf of [name]" (BK-002)
- **Household switcher** — header dropdown listing all user households with fast switching; selecting a household navigates to the same sub-page in the new household; single-household users see a static label (HH-010)
- **`HouseholdContext`** — React context provider wrapping the app; `useHousehold()` hook; active household persisted to `localStorage` key `budgeteer_active_household`; validated against current membership on app load; falls back to `defaultHouseholdId` → first household (HH-010)
- **Default household pin** — pin icon in household switcher dropdown sets `defaultHouseholdId` in `UserPreferences`; current default shown with filled pin icon (HH-011)

### Changed
- `GET /users/me` now returns `avatarUrl` and `isProxy` fields
- `POST /users` accepts optional `isProxy` flag; proxy users skip password requirement
- `PUT /users/:id` accepts `role` and `isProxy` updates (admin only)
- Job ownership checks now allow BOOKKEEPER access to proxy users' jobs across all job/salary/bonus/override endpoints

---

## [0.16.0] - 2026-03-25 — Sprint 16: Category Icons

### Added
- **Icon field on expense categories** — optional `icon String?` added to `ExpenseCategory` schema; stores a Lucide icon name (e.g. `"Home"`, `"Zap"`); defaults to `"Tag"` at render time if unset (CAT-010)
- **Icon picker** — scrollable, searchable grid of all 1,400+ Lucide icons in the create-category modal; uses `lucide-react/dynamicIconImports` for the full index without upfront bundle cost; icons loaded lazily on demand (CAT-011)
- **`CategoryIcon` component** — shared `apps/web/src/components/CategoryIcon.tsx` renders a Lucide icon by name via dynamic import with `Tag` as static fallback; zero bundle cost for icons not assigned to any category (CAT-012)
- **Icon rendering throughout UI** — category icons appear in expense table rows, compare view category chips and table, dashboard by-category section, and category management tables (CAT-012)
- **Default system category icons in seed** — Housing→Home, Transport→Car, Utilities→Zap, Food & Groceries→ShoppingCart, Insurance→Shield, Subscriptions→RefreshCw, Healthcare→Heart, Savings→PiggyBank, Other→Tag; seed is idempotent (CAT-013)

---

## [0.15.0] - 2026-03-25 — Sprint 15: User Profile

### Added
- **`UserPreferences` model** — `preferredCurrency`, `defaultHouseholdId`, four notification toggles (`notifyOverAllocation`, `notifyExpensesExceedIncome`, `notifyNoSavings`, `notifyUncategorised`); created automatically with defaults when a new user is created (USR-003)
- **Profile API** — `GET /users/me` (profile + preferences), `PUT /users/me` (name/email; email change requires current password), `PUT /users/me/preferences` (partial update with upsert) (USR-001, USR-003)
- **Income summary API** — `GET /users/me/income/summary` returns totalMonthly, totalAllocated, totalUnallocated, allocationPct, overAllocated across all active jobs and their household allocations (USR-004)
- **Income trend API** — `GET /users/me/income/trend` resolves salary history server-side for each of the past 12 months; returns per-job monthly arrays, combined total, and bonus markers (USR-005)
- **Income Sankey API** — `GET /users/me/income/sankey` returns d3-sankey-shaped `{ nodes, links }` showing job → income total → household → expenses/savings/surplus flow; unallocated node omitted when fully allocated (USR-006)
- **Profile page** (`/profile`) — three-tab layout: Profile | Income | Households (USR-002)
  - *Profile tab*: editable name/email (email change requires inline password confirmation), Change Password button, preferred currency select (from `/currencies`), default household select, four notification preference toggles with auto-save (USR-003)
  - *Income tab*: summary bar (4 stat cards with over-allocation badge), 12-month recharts line chart with per-job coloured lines + dashed total + bonus dot markers, d3-sankey SVG flow diagram, link to full job management at `/income` (USR-004, USR-005, USR-006, USR-007)
  - *Households tab*: list of user's households with role badge, budget year status, and quick links to open each household; over-allocation warning banner (USR-008)
- **Profile navigation** — user's name in the household top-bar header links to `/profile` (USR-001)

---

## [0.14.1] - 2026-03-25 — Auth improvements + sidebar navigation

### Added
- **Admin password reset** — system admins can reset any user's password via a modal on the Users page; sets `mustChangePassword=true` so the user must choose a new password on next login
- **User self-service password change** — `POST /users/me/change-password` verifies current password and clears the `mustChangePassword` flag; accessible from a "Change password" link in the header nav
- **Mandatory change-password flow** — `ProtectedRoute` redirects to `/change-password` when `mustChangePassword` is set, blocking access to all other pages until complete; the page switches to an optional flow (with cancel) for voluntary changes
- **Household left sidebar navigation** — all household sub-pages now share a `HouseholdLayout` wrapper rendered via React Router v6 nested routes; a fixed `w-56` sidebar (lucide-react icons, active highlight via `useLocation`) replaces the bottom "Manage" button grid on the dashboard; top header shows household name and right-side links (My income, Users for admins, Change password, Sign out)

### Changed
- `App.tsx` — 9 flat `/households/:id/*` routes replaced by a single nested route under `HouseholdLayout`; `DashboardPage` no longer renders the "Manage" section
- Admin `UsersPage` brand link changed from plain text to a `<Link>` so users can navigate back from the admin area

---

## [0.14.0] - 2026-03-25 — Sprint 14: Enhanced Income Tracking

### Added
- **Job-centric income model** — replaces the flat `IncomeEntry` with `Job`, `SalaryRecord`, `MonthlyIncomeOverride`, and `Bonus` models; `HouseholdIncomeAllocation` now references `jobId`
- **Salary history resolution** — `lib/incomeCalc.ts` helpers (`getJobMonthlyIncome`, `calcIncomeForYear`) resolve the active salary for any month using the most recent `SalaryRecord` where `effectiveFrom <= month`; monthly overrides take precedence
- **Bonuses** — `includeInBudget` toggle + budget mode (`ONE_OFF` or `SPREAD_ANNUALLY`) controls whether a bonus is factored into the annual income calculation
- **Jobs API** (`routes/jobs.ts`) — full CRUD for jobs, salary records, monthly overrides, bonuses, allocations, and `GET /jobs/history` income history endpoint
- **Income page rewrite** — three-tab UI: Jobs & Salary / Monthly Overrides / Bonuses; allocation grid per household; recharts history chart of monthly income over time

### Changed
- Dashboard, compare, and savings-history endpoints updated to use `incomeCalc` helpers
- Demo seed data updated to use `Job` / `SalaryRecord` / `Bonus` records instead of `IncomeEntry`

---

## [0.13.0] - 2026-03-25 — Sprint 13: Currency Support

### Added
- **Base currency configuration** — `BASE_CURRENCY` env var (default `DKK`); `GET /config` returns `baseCurrency` to the frontend (CUR-001)
- **Exchange rate sync** — fetches and parses Danmarks Nationalbank XML feed via `fast-xml-parser`; rates stored in new `CurrencyRate` table (CUR-002)
- **Daily rate sync job** — `node-cron` job runs at 06:00; recalculates monthly equivalents for all unlocked foreign-currency expenses and savings entries (CUR-003)
- **Manual rate refresh** — `POST /admin/currencies/refresh` (admin only) triggers an immediate rate sync (CUR-004)
- **Foreign-currency expenses and savings** — `currencyCode`, `originalAmount`, `rateUsed`, `rateDate` fields on `Expense` and `SavingsEntry`; UI shows currency selector, original amount, and applied rate in add/edit forms and table rows (CUR-005)
- **Rate snapshot on payment** — nightly job locks `rateUsed` / `rateDate` for expenses and savings entries once their `frequencyPeriod` date has passed (CUR-006)
- **Currency API** — `GET /currencies` (latest rates), `GET /currencies/:code/history` (CUR-007)
- `SavingsEntry` gains `frequencyPeriod` field to support payment-date rate locking

---

## [0.12.1] - 2026-03-24 — Infrastructure: Docker fixes + Prisma v7 upgrade

### Changed
- **Prisma v5 → v7** — added `prisma.config.ts` with `@prisma/adapter-pg` migrate adapter; `PrismaClient` now uses the PrismaPg driver adapter; `--schema` flags removed from npm scripts (handled by config file); `Dockerfile.api` copies `prisma.config.ts`
- Removed deprecated `url` field from the `datasource` block in `schema.prisma`
- Decimal imports updated from `runtime/library` → `runtime/client`

### Fixed
- `SEED_DEMO_DATA` env var now correctly passed into the API container via `docker-compose.yml`
- TypeScript build errors in `Dockerfile.web` that prevented the Docker web image from building
- Removed `pg Pool` import from `seed.ts` (no `@types/pg` in scope); PrismaPg adapter initialised correctly for seed context

---

## [0.12.0] - 2026-03-24 — Sprint 11 & 12: History + Open Source

### Added
- **Trends API** — `GET /households/:id/trends` returns income, expenses, savings, surplus and per-category expense breakdown for every non-simulation budget year, ordered by year (HIST-002)
- **Dashboard summary `?budgetYearId=`** — optional query param lets any budget year (including retired ones) be loaded as a read-only summary (HIST-001)
- **History page** (`/households/:id/history`) — year-over-year grouped bar chart (recharts) with an expense category filter; collapsible timeline showing each year's totals and category breakdown with a link to its expenses (HIST-001, HIST-002)
- **Test suite** — Vitest set up for API; unit tests for `calcMonthlyEquivalent` (all 6 frequencies) and `deriveBudgetStatus` (`npm test` in `apps/api/`) (OSS-002)
- **Demo seed data** (`SEED_DEMO_DATA=true`) — 4 users, 2 households, 3 budget years (retired, active, simulation), sample expenses, savings, and income allocations (OSS-003)
- **API versioning** — version read from `npm_package_version` at runtime; returned in `GET /health`; displayed in app footer (OSS-004)
- **`CONTRIBUTING.md`** — setup guide (Docker + bare metal), architecture decisions table, branching & PR guidelines, endpoint authoring conventions, environment variable reference (OSS-001)
- History link added to dashboard manage section; `AppFooter` component added to dashboard

---

## [0.10.0] - 2026-03-24 — Sprint 10: Savings

### Added
- **Savings API** — full CRUD on `/budget-years/:id/savings`; monthly equivalent calculated on every save; read-only enforcement on RETIRED years (SAV-001)
- **Savings history API** — `GET /households/:id/savings-history` returns savings rate per non-simulation budget year (SAV-002)
- **Savings page** (`/households/:id/savings`) — add/edit/delete savings entries with label, amount, frequency, optional notes; budget year selector; running total footer; read-only view for retired years (SAV-001)
- **Savings rate on dashboard** — savings card shows percentage of income; historical savings rate bar chart appears when multiple years have data (SAV-002)
- **Affordability calculator on dashboard** — slider to model "what if I saved X more?"; shows adjusted remaining surplus and projected total savings rate; resets to zero on dismiss (SAV-003)
- Savings link added to household dashboard manage section

---

## [0.9.0] - 2026-03-24 — Sprint 9: Budget Comparison

### Added
- **Comparison API** — `GET /households/:id/compare?a=yearIdA&b=yearIdB` returns summary totals (income, expenses, savings, surplus) with deltas, and a merged expense list with change status (new/removed/changed/unchanged) for both years (COMP-001, COMP-002, COMP-003)
- **Compare page** (`/households/:id/compare`) — select any two budget years or simulations for side-by-side analysis:
  - Summary cards showing A vs B totals with signed deltas (green/red) (COMP-003)
  - Expense table with colour-coded rows: green = new, red = removed, amber = changed, neutral = unchanged (COMP-002)
  - Category multi-select filter chips (COMP-004)
  - Frequency filter chips (COMP-005)
  - Monthly / quarterly / annual time period toggle — all amounts scale accordingly (COMP-006)
  - Filtered totals footer with aggregate delta
- Compare link added to dashboard manage section and Budget Years page

---

## [0.8.0] - 2026-03-24 — Sprint 8: Budget Years

### Added
- **Budget year lifecycle API** — full CRUD on `/households/:id/budget-years`:
  - `POST /:yearId/copy` — copies all expenses and savings to a new calendar year or a named simulation (income allocations not copied) (BY-002)
  - `PATCH /:yearId` — rename a simulation (BY-003)
  - `PATCH /:yearId/retire` — manually retire an active or future budget year; sets to read-only (BY-005)
  - `PATCH /:yearId/promote` — promote a simulation to active; current active year is automatically retired (BY-004)
  - `DELETE /:yearId` — delete a simulation (BY-003)
- `GET /households/:id/budget-years` now includes simulations with `simulationName` field
- **Budget Years page** (`/households/:id/budget-years`) — lists regular years and simulations in separate sections; create, copy, rename, retire, promote, and delete actions with confirmation dialogs (BY-001 – BY-005)
- **Budget year selector** on Expenses page — dropdown to switch between all years and simulations; respects `?budgetYearId=` query param for direct linking from Budget Years page (BY-003)
- Budget Years link added to household dashboard manage section

---

## [0.7.0] - 2026-03-24 — Sprint 7: Dashboard & Summary

### Added
- **Dashboard API** — `GET /households/:id/summary` returns a single-request payload: income totals and per-member breakdown, expense totals with full item list and by-category rollup, savings totals, surplus, member expense splits (proportional to income share), and warning flags (DASH-001, DASH-003)
- **Dashboard page** (`/households/:id`) — replaces household detail as the default landing page; shows income/expenses/savings/surplus summary cards, member split table with share % bars, expenses table, and by-category bar chart (DASH-001)
- **Monthly / actual charge toggle** on the expenses table — switch between monthly equivalent and the raw entered amount + frequency label (DASH-002)
- **Dismissible warning banners** — `expensesExceedIncome`, `noSavings`, `unnamedSimulations` each show an amber banner that can be individually dismissed (DASH-003)

### Changed
- `/households/:id` — now routes to `DashboardPage`; member management moved to `/households/:id/settings` (`HouseholdPage`)
- `HouseholdPage` breadcrumb updated to reflect settings route; "Manage" links replaced with "← Back to dashboard"

---

## [0.6.0] - 2026-03-24 — Sprint 6: Income

### Added
- **Income API** — `GET/POST/PUT/DELETE /income` for current user's income entries; monthly equivalent calculated on every save (INC-001)
- **Allocation API** — `PUT /income/:id/allocations/:householdId` sets allocation % using the household's active budget year (auto-created if absent); `DELETE` removes it; `GET /income` response includes `totalAllocatedPct` and `overAllocated` flag per entry (INC-002)
- **Income summary API** — `GET /households/:id/income-summary` returns per-member monthly allocated income, share %, and individual entry breakdown for the active budget year (INC-003)
- **Income page** (`/income`) — user manages income entries + sets allocation % per household inline; over-allocation warning banner if any entry exceeds 100% across households; pending changes workflow with Save/Discard (INC-001, INC-002, INC-004)
- **Household income page** (`/households/:id/income`) — per-member summary cards with share % progress bar and income entry breakdown; links to `/income` for self-management (INC-003)
- Over-allocation warning on `/income` page; note in architecture for dashboard (Sprint 7) (INC-004)
- Income link added to household detail page

---

## [0.5.0] - 2026-03-24 — Sprint 5: Expenses

### Added
- **Calculations utility** (`lib/calculations.ts`) — `calcMonthlyEquivalent` for all 6 frequencies; `deriveBudgetStatus` from year (EXP-001)
- **Budget years API** (minimal) — `GET /households/:id/budget-years`, `POST /households/:id/budget-years`; status auto-derived from year; prevents duplicate non-simulation years per household
- **Expenses API** — `GET/POST /budget-years/:id/expenses`, `PUT/DELETE /budget-years/:id/expenses/:expenseId`; monthly equivalent calculated and stored on every create/update (EXP-001, EXP-002, EXP-003)
- **Expenses page** (`/households/:id/expenses`) — sortable by label, category, frequency, amount, monthly equivalent; filterable by category; shows entered amount + frequency alongside monthly equivalent; running total in table footer (EXP-004)
- Auto-selects active budget year; prompts to create current year if none exists
- Real-time monthly equivalent preview in the add/edit form
- Delete confirmation dialog (EXP-003)
- Notes indicator (📝) shown inline on expense rows
- Expenses link added to household detail page

---

## [0.4.0] - 2026-03-24 — Sprint 4: Expense Categories

### Added
- **Categories API** — `GET /categories?householdId=`, `POST /categories`, `POST /categories/:id/promote`, `DELETE /categories/:id` with optional `{ replacementId }` body (CAT-001 – CAT-004)
- **Default system categories** seeded on first boot: Housing, Transport, Utilities, Food & Groceries, Insurance, Subscriptions, Healthcare, Savings, Other (CAT-001)
- **Custom category creation** — scoped to household; enforces name uniqueness within household; returns a warning if name duplicates a system-wide category (CAT-002)
- **Promote to system-wide** — system admin only; sets `isSystemWide: true`, clears `householdId`; all existing expenses on the category are unaffected as the FK stays the same (CAT-003)
- **Delete with reassignment** — returns 409 with expense count if category is in use; accepts `replacementId` to atomically reassign all expenses then delete (CAT-004)
- **Categories page** (`/households/:id/categories`) — lists system-wide and custom categories; household admins can create/delete; system admins can promote and delete system-wide (CAT-001 – CAT-004)
- **Admin categories page** (`/admin/categories`) — shows all custom categories across all households with promote action (CAT-003)
- Categories link added to household detail page

---

## [0.3.0] - 2026-03-24 — Sprint 3: Households

### Added
- **Household API** — `GET/POST /households`, `GET/PUT /households/:id`, member endpoints (`POST/PUT/DELETE /households/:id/members`) (HH-001 – HH-004)
- **Households page** (`/`) — lists all user households with member count and role badge; create household modal navigates directly into the new household (HH-001, HH-004)
- **Household detail page** (`/households/:id`) — inline name editing (admin), members table with role toggle and remove actions; last-admin guard enforced on both frontend and API (HH-002, HH-003)
- **Admin households page** (`/admin/households`) — system admin view of all households with member count and admin names (ADMIN-004)
- `GET /users` now accessible to all authenticated users so household admins can select members from the full user list (HH-002)
- Income allocations are preserved on member removal — they live on `IncomeEntry`, not `HouseholdMember` (HH-003)

### Changed
- `App.tsx` — placeholder Dashboard replaced by `HouseholdsPage`; added `/households/:id` and `/admin/households` routes

---

## [0.2.0] - 2026-03-24 — Sprint 2: Auth & User Management

### Added
- **Auth** — JWT login (15 min access token + 7 day refresh token), token rotation on refresh, refresh token invalidation on logout (AUTH-001, AUTH-002, AUTH-003)
- **Account lockout** — 10 consecutive failed login attempts locks the account for 15 minutes (AUTH-001)
- **First-run seed** — admin user created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` env vars on first boot; `mustChangePassword` flag set (ADMIN-001)
- **User management API** — `GET /users`, `POST /users`, `PUT /users/:id`; password never returned; email uniqueness enforced (ADMIN-002, ADMIN-003)
- **User management UI** — admin-only Users page with create and edit/deactivate modals (ADMIN-002, ADMIN-003)
- **Protected routes** — `ProtectedRoute` component redirects unauthenticated users to `/login`; `requireAdmin` guard returns 403 for non-admins
- **Silent token refresh** — Axios response interceptor transparently refreshes access token on 401 and queues concurrent requests (AUTH-002)
- **Login page** — email/password form with error display
- **Prisma schema extensions** — `failedLoginAttempts`, `lockedUntil` fields added to `User`

### Changed
- `docker-compose.yml` moved to repo root; postgres healthcheck added so API waits for DB before starting
- `docker/entrypoint.sh` — switched from `prisma migrate deploy` to `prisma db push` (no migration files required at this stage)
- `Dockerfile.api` — added `openssl` via `apk` to fix Prisma engine binary on Alpine
- `Dockerfile.web` — added `vite-env.d.ts` reference to fix `import.meta.env` TypeScript error
- CORS origin now reads from `CORS_ORIGIN` env var (was hardcoded to Vite dev URL)
- `docker-compose.yml` exposes postgres on port 5432 to allow local `prisma migrate dev`

---

## [0.1.0] - 2026-03-01 — Sprint 1: Project Scaffolding & Docker

### Added
- Monorepo structure: `apps/web` (React + Vite + TypeScript + Tailwind), `apps/api` (Fastify + TypeScript + Prisma), `packages/shared` (DEV-001)
- `docker-compose.yml` with web, api, and postgres services; named volume for data persistence (DEV-002)
- `.env.example` documenting all required environment variables (DEV-002)
- Prisma schema — full data model: `User`, `Household`, `HouseholdMember`, `BudgetYear`, `IncomeEntry`, `HouseholdIncomeAllocation`, `ExpenseCategory`, `Expense`, `SavingsEntry`, `RefreshToken`
- API health endpoint `GET /health`
- React frontend skeleton with Tailwind CSS
