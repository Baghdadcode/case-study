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

Done: the Docker image runs on Lambda through the Lambda Web Adapter (no Lambda-specific entry point),
an AWS SAM template for the API stack ([`infra/template.yaml`](../infra/template.yaml)), and the reasoning in
[Running on AWS](architecture.md#running-on-aws). Still to do before a real deploy:

- **Network and database stack:** VPC with private subnets, RDS PostgreSQL (encrypted with **KMS**, automated backups), **RDS Proxy**, the managed secret with rotation, and a Secrets Manager VPC endpoint.
- **Schema migrations** instead of `init.sql`, run as a deploy step.
- **Real auth:** a Cognito JWT authorizer on API Gateway; `authenticate` reads the verified claims.
- **Edge:** AWS WAF on the API, and alarms on throttling and 5xx.
- **Environments:** one stack per environment (dev, staging, prod), deployed from CI.
- **First deploy to a dev account** to check the Lambda Web Adapter path end to end (SAM local can't emulate it) and to measure real cold starts.

## Features

| Item | Notes |
|---|---|
| **Freeze / unfreeze a card** | `POST /cards/{cardId}/disable` and `/enable` (ACTIVE ⇄ FROZEN). Same pattern as activate: atomic conditional update, user-scoped, audited, idempotent. Probably restricted to OWNER/ADMIN via `company_members.role`. |
| **Invoice module** | List invoices, invoice details, and payment status. |
| **Company-level transactions** | All transactions across a company's cards, for users who manage several cards. |
| **Transaction filters** | Date range, status and merchant search, added to the cursor query with suitable indexes. |
| **Role-based permissions** | Use `company_members.role` (OWNER/ADMIN/MEMBER), e.g. only OWNER/ADMIN can activate, freeze or change limits. |
| **One-call overview endpoint** | `GET /overview?cardId=` returning the cards plus the selected card's 3 latest transactions, built from the same two service functions. Only if the two-round-trip first load shows up in real latency numbers; until then it is a second contract to keep in sync. |
| **Caching `/cards`** | Short-lived per-user caching or ETags, if `/cards` becomes hot. It must stay `private` (never shared caches), and the spend changes with every transaction, so measure first. |

## Operations

| Item | Notes |
|---|---|
| **CI pipeline** | Done: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs typecheck, ESLint, Prettier, `check:openapi`, build, `npm audit --omit=dev`, unit tests, integration tests (Postgres service container) a Docker image build and the demo build. Third-party actions are pinned to commit SHAs, base images to digests and the RDS CA bundle to a checksum. Dependency updates are done: [`.github/dependabot.yml`](../.github/dependabot.yml) bumps npm (root and `demo/`), Docker and GitHub Actions weekly. Still to add: an image vulnerability scan, branch protection that requires the checks, and Renovate if the `COPY --from` and `# syntax` digests and the CA bundle checksum in the Dockerfile should be bumped automatically too (Dependabot only updates `FROM` lines). |
| **Observability** | Metrics (request rate, latency, error rate per route, pool usage), tracing (OpenTelemetry → X-Ray), and alarms on 5xx rate and latency. The `traceId` is already in every log line and error response. |
| **Audit log access** | Ship `audit_log` to an append-only store (or stream it) and define retention per regulatory requirements. |
| **Spend running total** | When `GET /cards` gets slow for users with many busy cards: first an index-only sum, then a per-card monthly total kept in the same transaction as each write, checked nightly against the live sum. See [How the spend total scales](architecture.md#how-the-spend-total-scales). |
| **Consistent `totalCount`** | Run the count and the page query in one `REPEATABLE READ` transaction if "N more items" must exactly match the list under concurrent inserts. |
| **API versioning policy** | `/api/v1` is in place. Define how breaking changes are announced and how long v1 is kept alongside v2. |
