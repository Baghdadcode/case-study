# Architecture

How the Card API is put together and why. For running it, see the [README](../README.md); for
what's deliberately left out, see [future-work.md](future-work.md). The API contract is
[`openapi.yaml`](openapi.yaml).

## Overview

```mermaid
flowchart LR
  app["Mobile app"] -- "HTTPS + x-user-id (mock auth)" --> api
  subgraph compose["Docker Compose"]
    api["API container<br/>Node 24 · Express 5<br/>non-root user"]
    db[("PostgreSQL 16<br/>schema + seed on start")]
    api -- "pg pool (max 10, 5 s statement timeout)" --> db
  end
```

One stateless API process in front of one Postgres database. Both ports are bound to `127.0.0.1`
only. The API holds no session state, so it can run as several instances or as a Lambda function
(see [Running on AWS](#running-on-aws)). `createApp()` builds the Express app
without starting it; `server.ts` starts it, and the tests use the same app through supertest.

## From screen to API

Every element of the card overview screen and where its data comes from:

| On the screen | Call | Field(s) | Notes |
|---|---|---|---|
| Company selector ("Company AB") | `GET /cards` | `name`, `companyId`, `maskedNumber` | One entry per card, labelled with its company. `maskedNumber` tells two cards of one company apart |
| "Invoice due" badge | `GET /cards` | `nextInvoice.amount`, `nextInvoice.dueDate`, `nextInvoice.status` | `null` when nothing is due, so the app hides the badge. `status: OVERDUE` lets it say "Invoice overdue" instead |
| Card image | `GET /cards` | `maskedNumber`, `status` | `•••• 4821`, ready to show. The full card number is never stored |
| "Remaining spend 5 400/10 000 kr" | `GET /cards` | `spend.remaining`, `spend.limit` | Worked out on the server: limit minus this month's spend, never below 0 |
| "based on your set limit" | `GET /cards` | `spend.periodStart`, `spend.periodEnd` | Which month the figure covers (calendar month, Stockholm time) |
| Latest transactions (3 rows) | `GET /cards/{cardId}/transactions?limit=3` | `items[].date`, `merchant`, `amount`, `status` | Newest first |
| "54 more items in transaction view" | same call | `totalCount` | 57 − 3 = 54. Counted in SQL, so the app never downloads all 57 rows |
| Transaction view (after tapping) | `GET /cards/{cardId}/transactions?limit=20&cursor=…` | `items`, `nextCursor` | The same endpoint, paged. `nextCursor: null` means the end |
| "Activate card" | `POST /cards/{cardId}/activate` | the card, same shape as in `GET /cards` | Show the button only when `status` is `INACTIVE`. The app swaps the returned card into its list, no reload |
| "Contact support", logo, menu | — | — | Static in the app; no API needed |

### Loading the screen

```mermaid
sequenceDiagram
  participant App as Mobile app
  participant API
  App->>API: GET /cards
  API-->>App: all the user's cards with spend + next invoice
  App->>API: GET /cards/{selected}/transactions?limit=3
  API-->>App: 3 newest + totalCount
  Note over App: Switching card in the selector:<br/>the summary is already loaded, only the<br/>transactions call runs again
```

### How the payload is shaped for the app

- **Display-ready, not pre-formatted.** The server does the business maths (spent, remaining, the
  month, the next invoice) so iOS, Android and web can't disagree. It does not format text:
  `5 400 kr` depends on the user's language and is the app's job.
- **Money is `{ amount, currency }` in minor units** (öre): `540000` is 5 400,00 kr. No floats, so no
  rounding errors, and the currency travels with every amount.
- **Nothing extra.** Each response is passed through a strict schema before it is sent, so the app
  gets exactly the documented fields, and an internal field can never leak.
- **Missing means `null`, not absent** (`nextInvoice`, `nextCursor`). The app can check one value
  instead of guessing whether a field was forgotten.

### Why two calls instead of one "overview" endpoint

- **They change at different speeds.** The card summary changes rarely; transactions keep arriving
  and get refreshed (pull to refresh) on their own.
- **Switching card is cheap.** `GET /cards` already holds every card's summary, so changing the
  selector only needs the transactions call.
- **One transactions endpoint serves two screens.** `limit=3` on the overview and paging in the
  transaction view use the same endpoint, the same contract and the same tests.
- **Trade-off:** the first load is two round trips in a row, because the transactions call needs
  the card ID. If that ever shows up in real latency numbers, a screen-specific
  `GET /overview` endpoint can combine both by calling the same two service functions (see
  [future work](future-work.md#features)). Building it now would mean a second contract to keep
  in sync before anyone needs it.

### Behind the payload

- `GET /cards` is **one SQL query** for all the user's cards, with spend and the next invoice
  worked out in the same query, no matter how many cards the user has.
- The transaction list reads from an index in the exact order the app shows it, so page 1 and
  page 50 are equally fast (see [keyset pagination](#transactions-keyset-cursor-pagination)).

## Request lifecycle

Middleware runs in this order ([`src/app.ts`](../src/app.ts)). The order is itself a security decision:

| # | Step | Why here |
|---|---|---|
| 1 | **requestId** | Accept the client's `X-Request-Id` if it is safe (`[A-Za-z0-9._-]{1,128}`), else generate a UUID. First, so every log line and error carries it |
| 2 | **pino-http** | One structured JSON log line per request, with `x-user-id`, `authorization` and cookies redacted. `/health` isn't logged |
| 3 | **helmet**, **no-store** | Security headers, no `x-powered-by`; `Cache-Control: no-store`, since responses hold financial data |
| — | `/health` | Outside `/api/v1`: no auth, no rate limit (used by the Docker healthcheck) |
| 4 | **rate limit** | 100 requests/min per client IP, *before* any database work |
| 5 | **authenticate** | Unknown, malformed or missing user → `401`, also for unknown routes, so routes can't be discovered |
| 6 | **express.json (10 kB)** | Bodies are only parsed for authenticated callers |
| 7 | **route** → `validate()` | Zod validates path, query and body *before* the handler runs |
| 8 | **notFound**, **errorHandler** | Everything becomes Problem Details; a 5xx never shows internals |

## Layers

The code is grouped by feature (`src/cards/`, `src/transactions/`, `src/audit/`, `src/auth/`),
with cross-cutting code in `src/shared/` (config, db, middleware, errors, common schemas). Features import
from `shared/`; `shared/` never imports a feature. The one deliberate cross-feature import is
cards → audit (activation writes an audit row). Inside each feature there are three layers:

```
*.routes.ts      thin: validate input → call the use-case function → shape output with Zod → send
*.service.ts     use cases as plain functions + business rules (spend period, remaining, activation)
*.repository.ts  SQL only; parameterized; every method takes userId; snake_case rows → camelCase
```

Each service file exports one plain function per endpoint and takes only the request's own
inputs: `listCards(userId)`, `activateCard(userId, cardId)`, `listTransactions(userId, cardId, { limit, cursor })`.
The `userId` comes from the authenticated user (`req.user`), set by the auth middleware.

Services import what they need directly. Repositories are exported objects (`cardsRepository`,
`transactionsRepository`, …) that use the process's single connection pool
([`src/shared/db/db.ts`](../src/shared/db/db.ts)). Config ([`env.ts`](../src/shared/config/env.ts)) and the logger are
also single shared instances, created on first import.

For activation, `withTransaction(async (tx) => …)` hands the service one connection (`tx`), and the
service passes it to each repository call (`cardsRepository.activateIfInactive(userId, cardId, tx)`),
so all of them run in the same transaction.

**Testing without a database:** unit tests replace single repository methods with in-memory versions
(`vi.spyOn(cardsRepository, 'findForUser')`) and freeze the clock with fake timers (`vi.setSystemTime`)
for month-boundary cases. Spies are undone after every test. Integration tests run the same code
against a real test database.

## Data model

[`db/init.sql`](../db/init.sql). All IDs are UUIDs. All amounts are `bigint` minor units (öre).

```
users ──< company_members >── companies ──< cards ──< transactions
                (role)                         │──< invoices
audit_log (user_id, action, entity_type, entity_id)   append-only
```

- **A user reaches a card only through `company_members`.** This one join is the whole
  authorization model, and every query that touches a card includes it.
- **Only `last4` is stored** (`char(4)`, checked to be 4 digits). There is no full card number
  anywhere, so none can leak (PCI DSS scope).
- **Rules in the database:**
  - Every ACTIVE card has an `activated_at`.
  - A refund is negative and every other transaction is positive (`transactions_amount_sign`).
  - Invoice amounts are positive.
  - Currencies are 3 upper-case letters.

  Bad data is rejected even if the code has a bug.
- **Indexes:**
  - `transactions (card_id, created_at DESC, id DESC)` serves the paginated list: Postgres walks the
    index in exactly the order the app shows, so there is no sort, and stops after `limit + 1` rows.
    (It is an Index Scan, not an Index Only Scan: merchant and amount are read from the table rows.)
  - A partial index on unpaid invoices serves "next invoice".
  - `company_members` already has its PK `(user_id, company_id)` for the user lookup.

## Key decisions

### Authorization lives inside the query; not found and not yours are the same 404

Repositories never fetch a card and then check ownership in code: the `company_members` join with
`user_id = $1` is part of every SQL statement. A card that isn't yours is therefore *indistinguishable*
from one that doesn't exist, and both return the same `404 Card not found.` (never `403`, which would
confirm the card exists). Forgetting the check isn't possible without visibly changing the SQL.
The integration tests and the contract test fail if it is removed. I tried this on purpose.

### Money is integer minor units

`{ "amount": 540000, "currency": "SEK" }`: never floats, and the client formats it. Postgres `bigint`
arrives from `pg` as a string. A type parser converts it to a JS number, and throws if a value is ever
beyond `Number.MAX_SAFE_INTEGER` instead of silently losing precision. `SUM(bigint)` returns `numeric`,
so sums are cast back with `::bigint`.

`transactions.amount_minor` is the amount **charged in the card's currency**, which is how card
networks bill a purchase made abroad, so spend can simply be summed per card. Showing the original
foreign amount (say 25,00 EUR) would add `original_amount_minor` and `original_currency` columns
next to it; the spend calculation stays the same.

### Spend summary: the Stockholm calendar month

- **Period:** the calendar month in `Europe/Stockholm`. [`period.ts`](../src/cards/period.ts)
  computes it as dates (`2026-11-01` … `2026-11-30`). The SQL turns those dates into exact instants
  with `date::timestamp AT TIME ZONE 'Europe/Stockholm'`, which also handles summer time.
  30 November 23:30 UTC is already December in Stockholm, and the unit tests pin that.
- **Spent** = PENDING + SETTLED + REFUNDED in the period. A refund is its own row with a negative
  amount, so it reduces spend. DECLINED rows are excluded.
- **Remaining** = `limit − spent`, computed in the service and **clamped at 0**. `spent` keeps the
  real figure, so an overspend is still visible.
- **Next invoice** = the earliest DUE or OVERDUE invoice, or `null`.
- `GET /cards` is **one query** for all of the user's cards, with two `LEFT JOIN LATERAL`s (the spend
  sum and the next invoice), so there is no N+1.

### How the spend total scales

Today `spent` is summed from the transactions on every `GET /cards`. That's deliberate: there is
no second copy of the number that can drift, and the sum is cheap. The lateral query reads only
the card's rows for the current month, through the `(card_id, created_at DESC, id DESC)` index.
A business card with a few hundred transactions a month costs a few hundred index entries per
request, well under a millisecond of work.

It stops being cheap when one user sees many busy cards. `GET /cards` sums every card the user
can access, so an admin of a company with 200 cards at 2 000 transactions a month reads 400 000
rows per request. I'd go up these steps one at a time, and only when the p95 of `GET /cards` says
so:

1. **Index-only sum.** Add the summed columns to the existing index:
   `(card_id, created_at DESC, id DESC) INCLUDE (amount_minor, status)`. Postgres can then answer
   the sum from the index alone, without visiting the table rows. It's one migration and no code
   change.
2. **A running total per card and month.** A `card_spend_monthly (card_id, period_start,
   spent_minor)` table, updated in the same database transaction that writes or changes a
   transaction (`INSERT … ON CONFLICT DO UPDATE SET spent_minor = spent_minor + $delta`). A status
   change counts too: PENDING → DECLINED subtracts the amount again. `GET /cards` then reads one
   row per card, however busy the card is. The month is the Stockholm month of `created_at`, the
   same rule as today, so the numbers don't change.
3. **Keep the live sum as the check.** A nightly job compares each running total with the `SUM`
   over the transactions and alerts on any difference. The running total is a cache; the
   transactions stay the source of truth.

I would not use a materialized view (a refresh recomputes everything and lags in between) or a
Redis cache in front of `/cards` (every transaction has to invalidate it, and a stale spend figure
on a card screen is worse than a slow one).

In a real card setup there is one more option: the card processor already keeps an
"available to spend" figure, because it needs one to approve or decline at the till. If that
system is reachable, the API should read the number from there instead of keeping its own, so
the app shows exactly what the card network will enforce.

### Invoice status: overdue from the day after the due date

`nextInvoice` is the earliest unpaid invoice, and its `status` is `OVERDUE` if billing has marked it so
**or** its due date is before today in Stockholm. Billing systems usually flip statuses in a batch;
without the date check the app would still say "Invoice due" the morning after the due date. Today's
date comes from the same clock read as the spend period, so the two can't disagree around midnight.

### Transactions: keyset (cursor) pagination

- **The cursor is the sort key of the last row shown:** `(created_at, id)`, base64url-encoded JSON.
  The next page is `WHERE (created_at, id) < (cursor) ORDER BY created_at DESC, id DESC`. Unlike
  `OFFSET`, a new transaction doesn't shift the pages, and deep pages are as fast as the first.
  `id` breaks ties between rows with the same timestamp.
- **The timestamp in the cursor is Postgres's own text, to the microsecond.** A JS `Date` only has
  milliseconds, and round-tripping through one would skip or repeat rows that differ by microseconds.
- **The cursor is decoded inside the Zod query schema**, so a broken or tampered cursor is a normal
  `400`. It is not signed. Tampering can only move the caller to another position in a list they are
  already allowed to read, because authorization is checked on every request.
- **`limit + 1` rows are fetched** to know whether there is a next page, so there is never an empty
  last page.
- **There are two fixed SQL statements (first page / later page)** instead of
  `$cursor IS NULL OR …`, so the planner always uses the index.
- **`totalCount` powers "54 more items".** Its query also serves as the access check: no row means 404.

### Activation: atomic, idempotent, audited

All three steps run in one database transaction ([`cards.service.ts`](../src/cards/cards.service.ts)):

1. `UPDATE cards … FROM company_members … WHERE id = $2 AND status = 'INACTIVE' AND user_id = $1`.
   The status check and the change are a single statement. If two requests race, the second one
   waits for the row lock, re-checks `status = 'INACTIVE'`, and updates nothing.
2. Read the card back (also user-scoped) to tell the outcomes apart:
   - not found or not yours → `404`;
   - already `ACTIVE` → `200` with no change (so a client retry after a timeout is safe);
   - `FROZEN`/`BLOCKED` → `409`.
3. Write an `audit_log` row, **only if step 1 changed the card**.

If the audit insert fails, the activation is rolled back. A card is never active without its audit
trail. Tested: 20 simultaneous activations → 20 × `200`, exactly one audit row. The route accepts no
body (only none or `{}`), so a client can't send a status of its choosing.

### Validation in, shaping out

- **Incoming:** strict Zod objects. An unknown query parameter or body field is a `400` that names the
  field, and a route that declares no query rejects any query. IDs must be UUIDs (lower-cased).
  Numbers in the query are plain digits: `?limit=2.0`, `1e1`, `0x3`, `+2` and an empty `?limit=` are
  `400`s, not silently read as 2, 10, 3, 2 and 0 the way `Number()` would.
- **Outgoing:** every response passes through a Zod schema that **strips unknown keys**. A column
  added to a query later can't leak into a response by accident. A value that breaks the contract
  (say a negative `remaining`) throws and becomes a `500` instead of reaching the client.
- The OpenAPI spec uses `additionalProperties: false` throughout, so the contract test also catches
  an extra field.

### Errors

[RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457), `application/problem+json`:
`type`, `title`, `status`, optional `detail`, `traceId` (= the `X-Request-Id`), and `errors[]` with
`{ location, path, message }` on a `400`. A `500` says nothing beyond "Internal Server Error". The
real error and its stack go only to the server log, under the same `traceId`.

### Other security measures

- **Config:** validated with Zod at startup. The process refuses to start on a bad value, and the
  error names the variable but never prints its value (the `DATABASE_URL` holds a password).
- **Logs:** pino redacts `x-user-id`, `authorization` and cookies. A test checks the real log output.
- **Request ID:** an unsafe incoming value is replaced, so it can't inject into log lines.
- **Database pool:** a 5 s `statement_timeout`, so a slow query can't hold a connection forever.
- **Rate limit:** `TRUST_PROXY` defaults to 0, so the client IP used for it can't be spoofed with
  `X-Forwarded-For`.
- **Container:** multi-stage build that ships only the compiled JS and production deps, runs as the
  non-root `node` user, and uses `init: true` so `SIGTERM` reaches Node.
- **Graceful shutdown:** stop accepting connections, finish in-flight requests, close the pool,
  force-exit after 10 s.

### Demo database on tmpfs

The database runs in memory and is re-created and re-seeded whenever its container starts. The seed
dates transactions relative to *now*, so the current-month numbers are right on any demo day. A
persistent volume would freeze them in the month the volume was created. The cost: activations reset
on restart, which suits a demo but not production.

## Running on AWS

One Docker image runs everywhere. Docker Compose, ECS Fargate and AWS Lambda all start the same
`node dist/server.js`; nothing in `src/` knows which one it is on.

On Lambda, the [Lambda Web Adapter](https://github.com/awslabs/aws-lambda-web-adapter) (LWA, an
AWS-maintained Lambda extension that the Dockerfile copies into the image) receives each API Gateway
event and forwards it to the server as an ordinary HTTP request on `localhost:8080`. Outside Lambda
nothing starts the extension, so it is an inert file. The only Lambda-specific code is
[`preload.ts`](../src/preload.ts), which fills `DATABASE_URL` from Secrets Manager before the server
starts.

```mermaid
flowchart LR
  app["Mobile app"] -- "HTTPS + JWT" --> apigw["API Gateway (HTTP API)<br/>JWT authorizer · throttling · WAF"]
  subgraph fn["Lambda (container image, Node 24, arm64)"]
    lwa["Lambda Web Adapter"] -- "HTTP :8080" --> srv["server.ts → createApp()"]
  end
  apigw --> lwa
  subgraph vpc["VPC, private subnets"]
    srv -- "1 connection per instance<br/>TLS (verify-full)" --> proxy["RDS Proxy"]
    proxy --> rds[("RDS PostgreSQL<br/>KMS-encrypted")]
  end
  srv -. "cold start: read secret (preload.ts)" .-> sm["Secrets Manager"]
```

### Why an adapter, and why this one

Express expects Node's HTTP `req`/`res`; Lambda delivers a JSON event and wants a JSON result.
Something has to translate:

| Option | Trade-off |
|---|---|
| **Lambda Web Adapter** (chosen) | No Lambda code: the server runs unchanged, and **the Fargate image is the Lambda artifact**, so "Lambda or Fargate" is a deployment choice. Maintained by AWS. Costs one loopback HTTP hop per request, and the Lambda path can't be unit-tested in-process |
| In-process library (e.g. `@codegenie/serverless-express`) | A `lambda.ts` entry calls the Express app directly from the event: no extra process, easy to unit-test. But it adds a Lambda-only entry point and a community dependency (its 5.0 release jumped to Node 24 and dropped its types) |
| Plain handlers, one per route | No HTTP framework. We would rebuild auth, validation, problem+json errors, request IDs and logging per function, and lose "the same app in Docker, tests and AWS" |

### One function, not one per route

All routes share one function. A warm instance serves every route (a user loading the screen pays
at most one cold start, not one per call), there is one connection pool, and the middleware runs once.
API Gateway still gives per-route metrics. If a route ever needs a different memory size, timeout or
permissions, the template can declare a second function from the same image for just that route.

### What changes on Lambda

| Concern | Container (Compose / Fargate) | Lambda ([`infra/template.yaml`](../infra/template.yaml)) |
|---|---|---|
| DB connections | A pool of 10 per process | `DB_POOL_MAX=1`: an instance serves one request at a time. **RDS Proxy** shares connections across instances, so a traffic spike can't exhaust Postgres. The integration suite passes with a single connection, so no code path needs two at once |
| DB password | `DATABASE_URL` from the environment (ECS can inject it from Secrets Manager natively) | `NODE_OPTIONS=--import=/app/dist/preload.js` reads the secret once per cold start and combines it with the proxy endpoint. The function's configuration holds only the secret's ARN |
| TLS to the DB | Local Docker network | `sslmode=verify-full` against the RDS CA bundle baked into the image (`NODE_EXTRA_CA_CERTS`) |
| Readiness | Docker healthcheck on `/health` | LWA waits until port 8080 accepts connections (TCP check). A `/health` check would query the database, so a database blip would fail cold starts instead of returning 503s |
| Rate limiting | The in-memory limiter works per process | It only sees one instance, so the real limit is **API Gateway throttling** (and AWS WAF). `TRUST_PROXY=1` so `req.ip` is the caller, not API Gateway |
| Shutdown | SIGTERM → finish requests, close the pool | The same: because an extension is registered, Lambda sends SIGTERM before retiring an instance, and `server.ts` closes the pool |
| Logs | JSON on stdout | Same JSON on stdout, into CloudWatch Logs (30-day retention in the template) |
| Auth | Mock `x-user-id` | A JWT authorizer (Cognito) on API Gateway; `authenticate` then reads the verified claims instead of the header |

### Lambda or Fargate

| | Lambda + API Gateway | ECS Fargate + ALB |
|---|---|---|
| Traffic | Pays per request and scales to zero. Fits a business app whose traffic follows Swedish office hours | Cheaper once traffic is high and steady around the clock |
| Latency | A new instance has a cold start (start the image, the server and the adapter, one Secrets Manager call). Provisioned concurrency removes it, at a fixed cost | No cold starts |
| Database | Needs RDS Proxy | Works with a plain pool; RDS Proxy optional |
| Operations | No servers, no autoscaling rules. The base image is ours to patch, as with Fargate (CI rebuilds it) | Patch the image, size tasks, tune autoscaling |
| Limits | Max 15 minutes per request; no work after the response | None |

This API fits Lambda well: short request/response calls (queries are capped at 5 s), no state
between requests, and traffic that follows the working day. I'd start there and move to Fargate if
cold starts show up in the p99 latency or sustained traffic makes containers cheaper. With one
image for both, that move is a change to the infrastructure, not to the code or the build.

### Deploying (sketch)

Not deployed. The template ([`infra/template.yaml`](../infra/template.yaml), AWS SAM) covers the API
stack: HTTP API with throttling, the function (container image) in private subnets, read access to
the one secret, and a log group. It expects a network/database stack to exist (VPC, RDS PostgreSQL,
RDS Proxy, the managed secret, and a Secrets Manager VPC endpoint or NAT) and takes their IDs as
parameters.

```bash
sam build --use-buildkit --template-file infra/template.yaml    # builds ../Dockerfile for arm64 (BuildKit for ADD --checksum)
sam deploy --guided                              # pushes the image to ECR and deploys
```

What has been checked without an AWS account:
- The template passes `cfn-lint`, including the SAM transform.
- The image builds with the adapter and CA bundle inside; CI builds it and asserts both on every push.
- The same image runs unchanged in Docker Compose.
- `NODE_OPTIONS=--import` runs the preload, top-level `await` included, before the entry point (Node 22 and 24). The secret parsing has unit tests.

Not checked: the adapter serving real Lambda traffic. SAM's local emulator crashes when the adapter
registers as an extension, so that needs a deploy to a dev account: `sam deploy`, then call the
`ApiUrl` output.

## Testing

129 tests, about 5 s (`npm test`):

- **Unit (61):** pure logic, the HTTP layer and the AWS secret handling, with fake dependencies and no database.
- **Integration (68):** the real app on a real Postgres database (`cards_test`, recreated per run,
  re-seeded per file).
- **Contract:** produces every documented operation/status pair (23) and validates status, content
  type, body and headers against `openapi.yaml`. The last test fails if any documented response
  wasn't exercised, so the spec and the code can't drift apart.

  It already caught one gap: `GET /cards` returned `400` for query parameters without documenting it.

I checked that the tests can fail by breaking the code on purpose. Removing the user check from the
SQL, un-clamping `remaining`, and deleting a documented response from the spec each make the right
tests fail.

## Known trade-offs

| Trade-off | Why it's acceptable here |
|---|---|
| `totalCount` and the page are two queries without a shared snapshot | A transaction arriving in between can make "N more items" off by one for one request |
| The cursor isn't signed | Tampering only moves within the caller's own list; HMAC-signing is listed in future work |
| The rate limiter is in memory | Correct for one instance; several instances need a shared store (future work) |
| `remaining` is clamped at 0 | The UI shows "remaining spend"; the real overspend is still in `spent` |
| The schema comes from `init.sql`, not migrations | Fine for a demo DB that is re-created on start; production needs migrations |
