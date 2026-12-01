# Future work

Deliberately not built in the case study, grouped by when it would matter. See
[architecture.md](architecture.md) for what *is* built and why.

## Before real customers use it

| Item | What and why |
|---|---|
| **Real authentication** | Replace the `x-user-id` mock with a verified token, e.g. AWS Cognito (or a BankID-backed identity provider) issuing a JWT. Verify the signature, `iss`, `aud` and expiry, and map the `sub` claim to `users.external_id`. Only [`src/auth/auth.middleware.ts`](../src/auth/auth.middleware.ts) changes; routes already read just `req.user`. |
| **Step-up authentication for activation** | Activating a card is a sensitive action. Require a fresh strong authentication (e.g. BankID within the last few minutes, checked via an `auth_time`/`acr` claim) for `POST /activate`. |
| **Least-privilege database role** | Today the API connects as the database owner. It should use a role with `SELECT` on what it reads, `UPDATE (status, activated_at)` on `cards`, and **only `INSERT`** on `audit_log`, so even a compromised API can't rewrite the audit trail. Run schema changes with a separate migration role. |
| **Database migrations** | Replace `init.sql` with versioned migrations (e.g. node-pg-migrate or plain numbered SQL files with a runner) and a persistent, backed-up database instead of tmpfs. |
| **Idempotency-Key header** | Activation is already naturally idempotent. Future state-changing endpoints (payments, limit changes) need a stored `Idempotency-Key → response`, so a retried request returns the original result. |
| **Rate limiting per user with a shared store** | The limiter is per IP and in memory, so each instance counts separately. Use a shared store (Redis/ElastiCache, or API Gateway/WAF limits), and limit per authenticated user as well as per IP (many users can share an office IP). |
| **Signed cursors** | HMAC-sign the pagination cursor so the server can reject any cursor it didn't issue. Not a security hole today (authorization is checked on every request), but it keeps the cursor format free to change. |

## Path to AWS

The code is already shaped for it: config comes only from environment variables, `createApp()` is
separate from `server.ts`, the process is stateless, and logs are JSON on stdout.

- **Compute:** API Gateway (HTTP API) → Lambda running the Express app through a small adapter (or ECS Fargate if traffic is steady).
- **Database:** RDS PostgreSQL behind **RDS Proxy**, which pools connections across many Lambda instances. Private subnets only, encrypted with **KMS**, automated backups.
- **Secrets:** the database credentials come from **Secrets Manager**, never from the image or plain environment files.
- **Edge:** a WAF on API Gateway; `TRUST_PROXY` set to the real number of proxies, so client IPs are correct.
- **Infrastructure as code:** CDK or Terraform, with separate stacks per environment.

## Features

| Item | Notes |
|---|---|
| **Freeze / unfreeze a card** | `POST /cards/{cardId}/disable` and `/enable` (ACTIVE ⇄ FROZEN). Same pattern as activate: atomic conditional update, user-scoped, audited, idempotent. Probably restricted to OWNER/ADMIN via `company_members.role`. |
| **Invoice status in the response** | Add `status: DUE \| OVERDUE` to `nextInvoice` so the app can show "Invoice overdue" differently from "Invoice due". |
| **Invoice module** | List invoices, invoice details, and payment status. |
| **Company-level transactions** | All transactions across a company's cards, for users who manage several cards. |
| **Transaction filters** | Date range, status and merchant search, added to the cursor query with suitable indexes. |
| **Role-based permissions** | Use `company_members.role` (OWNER/ADMIN/MEMBER), e.g. only OWNER/ADMIN can activate, freeze or change limits. |
| **One-call overview endpoint** | `GET /overview?cardId=` returning the cards plus the selected card's 3 latest transactions, built from the same two service functions. Only if the two-round-trip first load shows up in real latency numbers; until then it is a second contract to keep in sync. |
| **Caching `/cards`** | Short-lived per-user caching or ETags, if `/cards` becomes hot. It must stay `private` (never shared caches), and the spend changes with every transaction, so measure first. |

## Operations

| Item | Notes |
|---|---|
| **CI pipeline** | Done: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs typecheck, ESLint, Prettier, `check:openapi`, build, `npm audit --omit=dev`, unit tests and integration tests (Postgres service container). Still to add: a Docker image build (and scan), Renovate for dependency updates, and branch protection that requires the checks. |
| **Observability** | Metrics (request rate, latency, error rate per route, pool usage), tracing (OpenTelemetry → X-Ray), and alarms on 5xx rate and latency. The `traceId` is already in every log line and error response. |
| **Audit log access** | Ship `audit_log` to an append-only store (or stream it) and define retention per regulatory requirements. |
| **Consistent `totalCount`** | Run the count and the page query in one `REPEATABLE READ` transaction if "N more items" must exactly match the list under concurrent inserts. |
| **API versioning policy** | `/api/v1` is in place. Define how breaking changes are announced and how long v1 is kept alongside v2. |
