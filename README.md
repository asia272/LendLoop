# LendLoop

> Borrow what you need. Lend what you don't.

A neighborhood tool-lending board. Neighbors list tools, request to borrow them for a date range, and get automated notifications and overdue reminders handled by **n8n**. Built with **Next.js (App Router)**, **Clerk**, **Convex** and **TypeScript**.

- **Public page:** read-only list of available tools (name and category only), plus a "Sign in to lend or borrow" button.
- **Signed-in users:** list, edit and delete their own tools; request to borrow; approve or decline requests on their own tools; mark loans as returned; browse with category filter and availability status; "My listings", "My requests" and "Incoming requests" views.
- **Admins:** remove any listing, see all loans, mark a lender as a "Trusted Lender".
- **Automation:** a signed webhook notifies people when a request is created or changes; a daily workflow reminds borrowers of overdue loans; both are idempotent, retried, and failures are visible.

---

## Contents

1. [Architecture](#architecture)
2. [Local setup](#local-setup)
3. [Environment variables](#environment-variables)
4. [Role-based access control](#role-based-access-control)
5. [n8n workflows](#n8n-workflows)
6. [Security decisions](#security-decisions)
7. [Data-minimization decisions](#data-minimization-decisions)
8. [Reliability and error handling](#reliability-and-error-handling)
9. [Tests](#tests)
10. [What I would change for production](#what-i-would-change-for-production)
11. [Known limitations](#known-limitations)

---

## Architecture

```
                    ┌────────────────────────────┐
   Browser  ───────▶│  Next.js (App Router)      │  Clerk middleware protects /dashboard
                    │  Clerk sign-in             │
                    └───────────┬────────────────┘
                                │ Clerk JWT (ConvexProviderWithClerk)
                                ▼
                    ┌────────────────────────────┐
                    │  Convex                    │  ALL authorization is enforced here
                    │  queries / mutations       │  (requireUser / requireAdmin / ownership checks)
                    │  scheduler + actions       │
                    │  HTTP actions (/api/*)     │
                    └──────┬──────────────▲──────┘
      (1) signed POST      │              │  (3) signed GET + POST
      request notification │              │  overdue list / reminder status
                           ▼              │
                    ┌────────────────────────────┐
                    │  n8n (Docker)              │
                    │  • Request notification    │  Webhook, verifies HMAC
                    │  • Overdue reminders       │  Daily schedule, signs requests
                    │  • Error handler           │  Runs when either workflow fails
                    └────────────────────────────┘
```

**Why this shape**

- Convex holds the data and the rules. The browser is untrusted; the UI hides things for convenience, but every rule is re-checked in Convex functions.
- A mutation never calls n8n directly. It schedules an internal action after the database change commits (`ctx.scheduler.runAfter`), so a slow or broken n8n can never block or roll back a user action.
- The two integration directions use **different secrets**, so leaking one does not expose the other.

### Project layout

```
convex/
  schema.ts            tables and indexes
  auth.config.ts       trusts Clerk JWTs
  users.ts             sign-in sync, admin user list, Trusted Lender, internal setRole
  tools.ts             public list, signed-in list, create/update/remove
  loans.ts             request / respond / markReturned, my/incoming/admin queries,
                       internal queries used by automation
  automation.ts        outbound signed webhook with retries; idempotent event log
  http.ts              inbound signed endpoints for n8n
  lib/                 auth guards, validation, HMAC, constants (+ unit tests)
src/
  app/                 public page and dashboard pages
  components/          UI building blocks
n8n/workflows/         exported workflow JSON (no secrets inside)
docker-compose.yml     n8n (+ optional tunnel)
```

---

## Local setup

**Requirements:** Node 20+, Docker, a free [Clerk](https://clerk.com) account and a free [Convex](https://convex.dev) account.

### 1. Install

```bash
npm install
cp .env.example .env.local
```

### 2. Clerk

1. Create a Clerk application (email or Google sign-in).
2. Copy the **Publishable key** and **Secret key** into `.env.local`.
3. In Clerk go to **JWT templates → New template → Convex**. Keep the name `convex`. Copy the **Issuer** URL.

### 3. Convex

```bash
npx convex dev          # creates a deployment, writes NEXT_PUBLIC_CONVEX_URL to .env.local, keeps running
```

In a second terminal, set the Convex environment variables (generate secrets with `openssl rand -hex 32`):

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://your-app.clerk.accounts.dev"
npx convex env set N8N_WEBHOOK_SECRET   "<secret A>"
npx convex env set CONVEX_INBOUND_SECRET "<secret B>"
# set N8N_WEBHOOK_URL after step 4 (it needs your n8n public URL)
```

### 4. n8n

```bash
cp .env.n8n.example .env.n8n
```

Fill in `.env.n8n`:

- `N8N_ENCRYPTION_KEY`: any long random string.
- `LENDLOOP_WEBHOOK_SECRET`: the same value as **secret A**.
- `CONVEX_INBOUND_SECRET`: the same value as **secret B**.
- `CONVEX_SITE_URL`: your Convex **HTTP actions** URL. It ends in `.convex.site`, not `.convex.cloud`. It is shown in the Convex dashboard under Settings → URL & Deploy Key.

Start n8n and a public tunnel so Convex (in the cloud) can reach your local webhook:

```bash
docker compose --profile tunnel up -d
docker compose logs tunnel | grep trycloudflare      # the public https URL
```

Open http://localhost:5678, create the owner account, then import the workflows:

```bash
docker compose exec n8n n8n import:workflow --separate --input=/workflows
```

In the n8n editor:

1. Open **LendLoop - Error handler**. Save it.
2. Open **LendLoop - Request notification**, go to **⋯ → Settings → Error Workflow**, choose *LendLoop - Error handler*, save. Do the same for **LendLoop - Overdue reminders**.
3. **Activate** both the *Request notification* and *Overdue reminders* workflows. (Webhooks only receive production calls when the workflow is active.)

Now point Convex at the webhook:

```bash
npx convex env set N8N_WEBHOOK_URL "https://<your-tunnel-host>/webhook/lendloop-request"
```

### 5. Run the app

```bash
npm run dev          # http://localhost:3000
```

### 6. Make yourself an admin

Sign in once so your user row exists, find your Clerk user id (Clerk dashboard → Users), then:

```bash
npx convex run users:setRole '{"clerkId":"user_xxx","role":"admin"}'
```

Roles can only be changed through this **internal** function. There is no endpoint a browser can call to become admin.

### Try the full flow

1. Sign in as user A, list a tool. Sign in as user B (another browser), request it.
2. n8n's *Request notification* execution appears in the n8n Executions tab; the log shows the message.
3. As user A, approve the request, then mark it returned.
4. To test overdue reminders without waiting: create a loan whose end date has passed (edit the date in the Convex dashboard data view), then click **Execute workflow** on *Overdue reminders*. The loan shows "Reminder sent just now".

---

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex deployment URL for the browser client |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk public key |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server key (never sent to the browser) |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Lets Convex verify Clerk tokens |
| `N8N_WEBHOOK_URL` | Convex env | Where Convex sends signed notification events |
| `N8N_WEBHOOK_SECRET` | Convex env | Signs Convex → n8n requests (**secret A**) |
| `CONVEX_INBOUND_SECRET` | Convex env | Verifies n8n → Convex requests (**secret B**) |
| `N8N_ENCRYPTION_KEY` | `.env.n8n` | Encrypts credentials stored in n8n |
| `LENDLOOP_WEBHOOK_SECRET` | `.env.n8n` | Same value as secret A; n8n verifies Convex with it |
| `CONVEX_INBOUND_SECRET` | `.env.n8n` | Same value as secret B; n8n signs requests with it |
| `CONVEX_SITE_URL` | `.env.n8n` | Convex HTTP actions base URL (`*.convex.site`) |
| `ALERT_WEBHOOK_URL` | `.env.n8n` (optional) | Slack/Discord URL for failure alerts |

`.env.local` and `.env.n8n` are git-ignored. Only the `*.example` files are committed. No secret appears in code or in the exported workflow JSON; the workflows read them with `$env`.

---

## Role-based access control

Enforced in Convex functions (`convex/lib/auth.ts` plus per-function ownership checks), not only in the UI.

| Action | Guest | User | Admin |
| --- | --- | --- | --- |
| See available tools (name and category only) | ✅ | ✅ | ✅ |
| See full tool details, availability, owner name | ❌ | ✅ | ✅ |
| Create a listing | ❌ | ✅ | ✅ |
| Edit a listing | ❌ | own only | own only |
| Delete a listing | ❌ | own only (not while on loan) | any |
| Request to borrow | ❌ | others' tools | others' tools |
| Approve / decline a request | ❌ | only on own tools | only on own tools |
| Mark a loan returned | ❌ | only the lender | only the lender |
| See "my requests" / "incoming" | ❌ | own only | own only |
| View all loans | ❌ | ❌ | ✅ |
| Mark / unmark Trusted Lender | ❌ | ❌ | ✅ |
| Change anyone's role | ❌ | ❌ | CLI only (internal function) |

Design notes:

- The role is read from the database on every call. It is never taken from the client or from a token claim the user could influence.
- New accounts are always `user`. `users.store` accepts no role argument.
- Ownership is checked against `loan.ownerId` / `tool.ownerId`, so guessing another record's id gives "Only the tool owner can answer this request."
- Admin power is deliberately limited: admins can remove listings but cannot edit someone else's listing or answer requests on someone else's behalf.

---

## n8n workflows

Exported to `n8n/workflows/`. They contain no secrets and no credential ids.

### 1. Request notification (`request-notification.json`)

`Webhook (raw body) → Verify signature → Signature valid? → Compose message → Notify (mock) → Send Email (optional, disabled) → Respond 200`  
Invalid signatures go to `Respond 401`.

- Triggered by Convex when a request is **created, approved, declined**, or a loan is **returned**.
- Verifies HMAC-SHA256 over `timestamp.rawBody` with a 5-minute tolerance (replay protection) using a constant-time comparison.
- Notifies the owner for new requests and the borrower for every other event.
- **Notification channel:** a logged mock notification (allowed by the brief). To send real email, enable the *Send Email (optional)* node and attach an SMTP credential in n8n. The credential lives in n8n's encrypted store, never in the workflow JSON.

### 2. Overdue reminders (`overdue-reminders.json`)

`Every day 08:00 → Sign GET → Fetch overdue loans → Split → Compose reminder → Send reminder (mock) → Send Email (optional) → Sign status report → Write status back to Convex`

- Fetches overdue loans from `GET /api/overdue-loans` (signed). Overdue means approved, not returned, end date before today (UTC).
- Convex already excludes loans that got a reminder today, so re-running the workflow the same day sends nothing twice.
- Writes each result to `POST /api/reminder-status` (signed). The app then shows "Reminder sent 2 days ago" on the loan.

### 3. Error handler (`error-handler.json`)

Runs when either workflow fails (set as the *Error Workflow*). It logs the workflow, failed node and error message. Enable the optional alert node and set `ALERT_WEBHOOK_URL` to also post to Slack or Discord. Failed runs are also always visible in n8n's Executions list (`EXECUTIONS_DATA_SAVE_ON_ERROR=all`).

---

## Security decisions

| Risk | Decision |
| --- | --- |
| Client-side-only authorization | Every private query and mutation calls `requireUser` / `requireAdmin` and checks ownership server-side. The UI hiding a button is cosmetic. |
| Privilege escalation | Roles are stored server-side; the only way to change one is the internal `users:setRole`, runnable from the CLI by the deployment owner. |
| Forged webhooks (Convex → n8n) | HMAC-SHA256 signature on every payload with a shared secret. n8n verifies before reading the payload. |
| Forged callbacks (n8n → Convex) | Same scheme, with a **separate** secret. Unsigned or wrongly signed requests get a generic `401`; a missing secret returns `500` so misconfiguration is not mistaken for an attack. |
| Replay attacks | The timestamp is part of the signed message; requests older or newer than 5 minutes are rejected. |
| Timing attacks | Signatures are compared in constant time (`timingSafeEqual`). |
| Tampering | n8n verifies the **raw bytes** Convex signed (Webhook node "Raw Body" is on), so re-serialization cannot change the result. |
| Secrets in code | Secrets live in Convex env variables, `.env.n8n` and `$env`. `.gitignore` excludes real env files. Workflow JSON is exported without credentials. |
| Input abuse | Server-side validation: allowed categories and conditions, text length caps, control characters stripped, valid calendar dates, no past dates, loans capped at 30 days. |
| Spam | Cap of 20 open requests per user; duplicate overlapping requests are blocked; a tool cannot be double-booked over an approved range. |
| Response payloads | Webhook callbacks have a size limit (4 KB) and strict field validation; the idempotency key format is checked against a regex and must match the loan id. |
| Exposure of the n8n editor | Bound to `127.0.0.1` only. Only the webhook path is reached through the tunnel. |
| Browser hardening | `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `X-Powered-By` removed. |
| Error leakage | The UI shows only deliberate `ConvexError` messages; unexpected errors become a generic message. |

---

## Data-minimization decisions

- **Public page:** returns only `name` and `category` of tools that are currently available. No owner, no description, no ids of people.
- **Signed-in views:** show the owner's display name, never their email.
- **Emails** are stored only to address notifications. They are never returned by any query the browser can call (`users.me`, `users.adminList` and every loan view omit them).
- **Webhook payload to n8n** contains only what is needed to write one message: recipient name and email, the other party's name, tool name, dates, status and an event id. No user ids, no descriptions, no history.
- **Overdue endpoint** returns only borrower name and email, tool name, end date and a computed day count and idempotency key.
- **n8n execution history** is pruned after 7 days (`EXECUTIONS_DATA_MAX_AGE=168`). Note that execution logs contain the recipient email while they exist.
- **Logs** record outcomes and reasons ("bad_signature"), never secrets or full payloads.

---

## Reliability and error handling

**Convex → n8n (notifications)**

- The mutation commits first, then schedules `automation.sendLoanEvent`.
- On failure (network error, timeout of 10 s, non-2xx) it retries with exponential backoff: 5 s, 10 s, 20 s, 40 s, up to 5 attempts.
- Every attempt is stored in `automationEvents` (`sent` or `failed` with a reason), so nothing fails silently. After the last attempt the record stays `failed` with "Gave up after 5 attempts".
- The event id (`request_created:<loanId>`) is sent in the payload and a header. n8n remembers processed ids (workflow static data, last 500) and answers `200 duplicate: true` instead of notifying twice. The id is saved only **after** the notification step succeeded, so a failure is not mistaken for a success on retry.

**n8n → Convex (reminders)**

- HTTP nodes retry 3 times, 5 s apart.
- Convex computes the idempotency key (`overdue_reminder:<loanId>:<YYYY-MM-DD>`). `recordEvent` keeps **one row per key**: a repeated "sent" is a no-op (`duplicate: true`), a repeated "failed" is updated in place. Retries and re-runs cannot create duplicate reminders or records.
- If a run still fails, the **Error handler** workflow fires and the execution stays in n8n's list.

**Business rules**

- Approving a request re-checks for overlapping approved loans, so two requests for the same dates cannot both be approved.
- Deleting a tool cancels its open requests; non-admin owners cannot delete a tool that is on loan.

---

## Tests

```bash
npm test          # vitest: HMAC signing and verification, validation, date logic
npm run typecheck
```

Covered by unit tests: HMAC test vector, valid signature, tampered body, wrong secret, stale timestamp, missing headers, constant-time compare, date validation, range overlap, tool input validation.

---

## What I would change for production

1. **Pin versions.** Use an exact n8n image tag (not `latest`), pin npm dependencies, commit the lockfile, and run `npm audit` in CI.
2. **Run n8n properly.** Host it behind a reverse proxy with TLS, put it on Postgres instead of SQLite, enable queue mode if volume grows, restrict inbound traffic so **only** `/webhook/lendloop-request` is public, and keep the editor behind SSO or a VPN.
3. **Secrets management.** Move secrets to a secret manager, rotate them on a schedule, and support two active secrets during rotation so no webhook is dropped.
4. **Real notification channel.** Replace the mock with a transactional email provider (SPF, DKIM, DMARC), with per-user notification preferences and an unsubscribe link.
5. **Stricter HTTP security.** Add a Content-Security-Policy allow-listing Clerk and Convex, plus HSTS.
6. **Rate limiting.** Add per-user and per-IP limits on mutations and on the HTTP endpoints (for example with the Convex rate-limiter component).
7. **Observability.** Send logs and errors to Sentry or Datadog, alert on repeated `failed` automation events and on n8n error-workflow runs, and add uptime checks for the webhook.
8. **Durable idempotency in n8n.** Replace workflow static data with a database or Redis key store so deduplication survives restarts and scales across workers. (Convex already deduplicates reminder write-backs durably.)
9. **Data lifecycle.** Add account deletion, a retention policy for old loans and automation events, and encrypt or redact emails in n8n execution logs.
10. **Time zones.** "Overdue" is computed in UTC. Store a neighborhood time zone so due dates roll over at local midnight.
11. **Admin audit log.** Record who removed which listing and who granted Trusted Lender, with timestamps.
12. **Tests and CI.** Add Convex function tests (`convex-test`), Playwright end-to-end tests for the main flows, and a CI pipeline for typecheck, tests and lint.
13. **Pagination.** Lists currently load the 100 to 200 most recent records; add cursor pagination.

---

## Known limitations

- Convex generates `convex/_generated/` on the first `npx convex dev`; it is not committed.
- Availability is computed from approved loans. An approved loan blocks the tool until it is marked returned (it does not auto-expire).
- The n8n workflows use `$env` and the `crypto` built-in in Code nodes, so `docker-compose.yml` sets `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` and `NODE_FUNCTION_ALLOW_BUILTIN=crypto`. On a different n8n setup (for example external task runners) these must be allowed there as well.
- Request notifications and reminders are logged (mock) by default; email sending is provided but disabled.
