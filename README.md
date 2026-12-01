# Card API

[![CI](https://github.com/Baghdadcode/case-study/actions/workflows/ci.yml/badge.svg)](https://github.com/Baghdadcode/case-study/actions/workflows/ci.yml)

## The two tasks

- **Task 1: collaboration between frontend and backend.** Slides:
  [`docs/task1-presentation.pdf`](docs/task1-presentation.pdf) · written version:
  [`docs/collaboration.md`](docs/collaboration.md)
- **Task 2: the API for the card overview screen.** The rest of this README.

Backend for the mobile **card overview** screen: a card selector labelled with the company name, the
"Invoice due" badge, *Remaining spend 5 400 / 10 000 kr*, the latest 3 transactions with
"54 more items", and the **Activate card** button.

Node 24 · TypeScript (strict) · Express 5 · PostgreSQL 16 (raw `pg`, no ORM) · Zod · Docker Compose.
The API contract is hand-written first in [`docs/openapi.yaml`](docs/openapi.yaml), and a contract
test checks the running code against it.

## Run it (3 commands)

Needs Docker. Run from the repo root:

```bash
cp .env.example .env
docker compose up -d --build
curl -H "x-user-id: aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" http://localhost:3000/api/v1/cards
```

> **Windows PowerShell:** use `curl.exe`, not `curl` (`curl` is an alias for `Invoke-WebRequest`).

The database is created and seeded on start. More demo calls are in [`requests.http`](requests.http)
(VS Code [REST Client](https://marketplace.visualstudio.com/items?itemName=humao.rest-client)
or JetBrains HTTP Client). Stop everything with `docker compose down`.

## Demo data

Authentication is **mocked** for the case study: send a seeded user's UUID in the `x-user-id`
header. (Production would verify a JWT instead; see [future work](docs/future-work.md).)

| | User A (`x-user-id`) | User B (`x-user-id`) |
|---|---|---|
| User ID | `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa` | `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb` |
| Company | Company AB | Other Company AB |
| Card | `•••• 4821` · `cad00000-0000-4000-8000-000000004821` | `•••• 1234` · `cad00000-0000-4000-8000-000000001234` |
| Status | `INACTIVE` (so it can be activated) | `ACTIVE` |
| This month | limit 10 000 kr, spent 4 600 kr, **remaining 5 400 kr** | limit 50 000 kr, spent 4 729 kr |
| Transactions | 57 (3 on the home screen + "54 more items") | 3 |
| Next invoice | 3 120 kr, due the 15th of next month | none (`null`) |

All amounts in the API are **integer minor units (öre)** with a currency: `{ "amount": 540000, "currency": "SEK" }` = 5 400 kr.

**The seed is relative to today.** Transactions are dated in the current month (Europe/Stockholm), so
the numbers above are right on any day. The database lives in memory (tmpfs): restarting the `db`
container re-seeds it, which also resets an activated card back to `INACTIVE`. If the month changes
while the stack is running, restart it: `docker compose restart db`.

## Endpoints

Base path `/api/v1`. Every endpoint needs `x-user-id`. Full contract: [`docs/openapi.yaml`](docs/openapi.yaml).

| Method | Path | Returns |
|---|---|---|
| `GET` | `/cards` | The user's cards, each with this month's spend (limit / spent / remaining) and next unpaid invoice |
| `GET` | `/cards/{cardId}/transactions?limit=3&cursor=…` | Newest first, cursor-paginated. `limit` 1–100 (default 20). `totalCount` for "N more items"; send `nextCursor` back as `cursor` for the next page |
| `POST` | `/cards/{cardId}/activate` | The card, now `ACTIVE`. Idempotent: already active → `200`. `FROZEN`/`BLOCKED` → `409` |
| `GET` | `/health` | `200` if the API can reach the database, else `503`. No auth, outside `/api/v1` |

Errors use [RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457) (`application/problem+json`)
with a `traceId` that matches the `X-Request-Id` response header and the server logs:

```json
{ "type": "/problems/not-found", "title": "Not Found", "status": 404,
  "detail": "Card not found.", "traceId": "3f1c2a9e-5b7d-4e8a-9c0f-1a2b3c4d5e6f" }
```

A card that doesn't exist and a card that belongs to someone else give the **same 404**, so the API
never reveals that another company's card exists.

## Tests

Needs Node 24 (pinned with [Volta](https://volta.sh): `volta install node` picks it up automatically; `.nvmrc` for nvm) and the database container (`docker compose up -d db`).

```bash
npm ci
npm test                  # all 129 tests, about 5 s
npm run test:unit         # 61 tests, no database needed
npm run test:integration  # 68 tests against a separate cards_test database
npm run typecheck
npm run check:openapi     # validates docs/openapi.yaml itself (refs, schemas, examples)
npm run lint              # ESLint, type-aware (no-floating-promises, no-misused-promises, ...)
npm run format:check      # Prettier (npm run format to fix)
```

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all of this on every push to
`main` and every pull request, in three parallel jobs: typecheck + lint + format + OpenAPI check +
build + `npm audit --omit=dev`; unit tests; integration tests against a Postgres 16 service
container. The audit covers production dependencies only: dev tools like Prism never ship in the image.

- **Unit:** spend period (Stockholm month, summer time, year end), cursor encoding and tampering,
  spend/remaining rules, activation rules with repository methods replaced by in-memory versions, and the HTTP layer on its own
  (auth, error format, headers, rate limit, log redaction).
- **Integration:** the real app on a real Postgres. Test setup recreates `cards_test` from
  `db/init.sql` and each file reloads `db/seed.sql`; your demo data is never touched. Covers paging
  through all 57 transactions at several page sizes, rows with identical timestamps, cross-user
  404s, activating twice and 20 times at once (exactly one audit row), and a rollback when the
  audit write fails.
- **Contract:** makes the app produce **every response documented in `openapi.yaml`** (23
  operation/status pairs) and validates status, content type, body and headers against the spec.
  A final test fails if any documented response wasn't exercised.

## Develop without Docker for the API

```bash
docker compose up -d db   # just the database, on localhost:5433
npm ci
npm run dev               # API with reload on http://localhost:3000, reads .env
```

The database uses host port **5433** (not 5432) so it doesn't clash with a locally installed
Postgres. Change `POSTGRES_HOST_PORT` and `DATABASE_URL` in `.env` to use another port.

## Mock server (frontend, before the backend exists)

```bash
npm ci
npm run mock              # Prism on http://localhost:4010, no database or Docker needed
```

The mock serves the examples from [`docs/openapi.yaml`](docs/openapi.yaml). It reads the same file
the contract test checks the real API against, so the mock can't drift from the contract.

It validates requests like the real API: a missing `x-user-id` gives `401`, and `limit=500` gives
`400`. Any `x-user-id` value is accepted, though, and the mock keeps no state: activating a card
doesn't change what `GET /cards` returns.

To build error screens, ask for a documented error with the `Prefer` header:

```bash
curl -H "x-user-id: aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" -H "Prefer: code=409" \
  -X POST http://localhost:4010/api/v1/cards/cad00000-0000-4000-8000-000000004821/activate
```

`code=404` and `code=400` work the same way.

## Demo web app

A small React app in [`demo/`](demo/) renders the card overview screen from the design with
real API data, and its **Activate card** button works. With the stack running:

```bash
cd demo
npm ci
npm run dev               # http://localhost:5173 (use npm run dev:mock against the Prism mock)
```

See [`demo/README.md`](demo/README.md).

## Project layout

```
src/
  app.ts          createApp(): middleware + routes, no listen (used by server and tests)
  server.ts       entry point everywhere (Docker, ECS, Lambda via Lambda Web Adapter): listen,
                  graceful shutdown
  preload.ts      AWS only: fills DATABASE_URL from Secrets Manager before server.ts starts
  cards/          GET /cards and POST /cards/:id/activate: routes, service, repository,
                  schemas, model, period (the Stockholm spend month)
  transactions/   GET /cards/:id/transactions: routes, service, repository, schemas, model,
                  pagination (cursor)
  audit/          append-only audit log (repository + model), used by cards
  auth/           auth middleware (mock x-user-id) + users repository
  shared/         used by every feature: config/ (env, logger), db/ (pool, withTransaction),
                  middleware/ (requestId, validate, noStore, errorHandler), errors,
                  common schemas
db/               init.sql (schema), seed.sql (demo data)
infra/            template.yaml: AWS SAM sketch (API Gateway + Lambda container image + RDS Proxy), not deployed
docs/             openapi.yaml, architecture.md, future-work.md
tests/            unit/, integration/ (incl. contract.test.ts), helpers/
requests.http     ready-made demo calls
demo/             React + Vite demo client for the overview screen (own package.json)
```

Each feature folder has the same kinds of file: `*.routes.ts` (thin: validate, call the service,
shape the response), `*.service.ts` (business rules), `*.repository.ts` (SQL only, scoped to the
user), `*.schemas.ts` (Zod request/response schemas) and `*.model.ts` (types). Features import from
`shared/`; `shared/` never imports a feature.

## More

- [`docs/architecture.md`](docs/architecture.md): how a request flows, the data model, and the
  reasoning behind the main decisions (authorization, money, pagination, activation, security),
  and [Running on AWS](docs/architecture.md#running-on-aws): one image for Docker, Fargate and Lambda, and why.
- [`docs/future-work.md`](docs/future-work.md): what's deliberately not built, and what production needs.
- [`docs/collaboration.md`](docs/collaboration.md): how frontend, backend and product can work in
  parallel with a contract-first workflow (the process this repo was built with).

## Troubleshooting

| Symptom | Fix |
|---|---|
| `ports are not available … 5433` (or 3000) | Something else uses the port. Set `POSTGRES_HOST_PORT` in `.env`, or stop the other process |
| `401` on every call | The `x-user-id` header is missing or not one of the seeded user IDs above |
| Spend numbers look like last month | The month changed since the DB started: `docker compose restart db` |
| `npm test` fails with "Cannot reach Postgres" | Start the database: `docker compose up -d db` |
| PowerShell asks for `Uri:` | Use `curl.exe` instead of `curl` |
