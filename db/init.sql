-- Schema for the Card API.
-- Run once by the Postgres image (docker-entrypoint-initdb.d) on an empty data directory,
-- in file-name order: init.sql, then seed.sql.

BEGIN;

-- gen_random_uuid() is built into Postgres 13+, no extension needed.

CREATE TYPE card_status    AS ENUM ('INACTIVE', 'ACTIVE', 'FROZEN', 'BLOCKED');
CREATE TYPE tx_status      AS ENUM ('PENDING', 'SETTLED', 'DECLINED', 'REFUNDED');
CREATE TYPE invoice_status AS ENUM ('DUE', 'PAID', 'OVERDUE');

-- A person who can log in. external_id is the identity provider's subject
-- (e.g. a Cognito "sub" later); our own id never leaves the backend's trust boundary.
CREATE TABLE users (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id text        NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE companies (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text        NOT NULL,
  org_number text        NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Who may see which company's cards. Every user-facing query joins through this table.
CREATE TABLE company_members (
  user_id    uuid NOT NULL REFERENCES users (id)     ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'MEMBER')),
  PRIMARY KEY (user_id, company_id)
);

-- PCI DSS: only the last 4 digits are stored, never the full card number (PAN).
CREATE TABLE cards (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid        NOT NULL REFERENCES companies (id),
  last4             char(4)     NOT NULL CHECK (last4 ~ '^[0-9]{4}$'),
  status            card_status NOT NULL DEFAULT 'INACTIVE',
  spend_limit_minor bigint      NOT NULL CHECK (spend_limit_minor >= 0),
  currency          char(3)     NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  activated_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  -- An ACTIVE card must record when it was activated.
  CONSTRAINT cards_active_has_activated_at CHECK (status <> 'ACTIVE' OR activated_at IS NOT NULL)
);

-- Amounts are integer minor units (öre). A refund is its own row with a negative amount;
-- every other status is positive. Zero-amount rows are not allowed.
CREATE TABLE transactions (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id       uuid        NOT NULL REFERENCES cards (id),
  amount_minor  bigint      NOT NULL,
  currency      char(3)     NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  merchant_name text        NOT NULL,
  status        tx_status   NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT transactions_amount_sign CHECK (
    amount_minor <> 0 AND (status = 'REFUNDED') = (amount_minor < 0)
  )
);

CREATE TABLE invoices (
  id           uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id      uuid           NOT NULL REFERENCES cards (id),
  amount_minor bigint         NOT NULL CHECK (amount_minor > 0),
  currency     char(3)        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  due_date     date           NOT NULL,
  status       invoice_status NOT NULL,
  created_at   timestamptz    NOT NULL DEFAULT now()
);

-- Append-only record of state changes made through the API (e.g. card activation).
CREATE TABLE audit_log (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES users (id),
  action      text        NOT NULL,
  entity_type text        NOT NULL,
  entity_id   uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Transactions list + cursor pagination: WHERE card_id = $1 AND (created_at, id) < (...)
-- ORDER BY created_at DESC, id DESC is served straight from this index.
CREATE INDEX transactions_card_created_idx ON transactions (card_id, created_at DESC, id DESC);

-- "Which companies is this user in?" is served by the company_members primary key
-- (user_id is its first column), so no separate index on user_id is needed.
-- This one covers the reverse lookup and the foreign key.
CREATE INDEX company_members_company_idx ON company_members (company_id);

CREATE INDEX cards_company_idx ON cards (company_id);

-- Next invoice lookup only ever looks at unpaid invoices.
CREATE INDEX invoices_card_unpaid_idx ON invoices (card_id, due_date) WHERE status IN ('DUE', 'OVERDUE');

CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id);

COMMIT;
