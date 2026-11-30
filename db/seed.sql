-- Demo data. Fixed UUIDs so they can be used in README.md and requests.http.
--
--   User A           aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa   (x-user-id for the demo)
--   Company AB       c0000000-0000-4000-8000-00000000000a
--   Card •••• 4821   cad00000-0000-4000-8000-000000004821   INACTIVE, limit 10 000 kr
--
--   User B           bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb
--   Other Company AB c0000000-0000-4000-8000-00000000000b
--   Card •••• 1234   cad00000-0000-4000-8000-000000001234   ACTIVE, limit 50 000 kr
--
-- Transaction dates are relative to the moment this script runs. The "current month" rows
-- are spread between the start of the month (Europe/Stockholm) and now, so they are never
-- in the future, even on the 1st. The DB is re-created on every `docker compose up`
-- (tmpfs, see docker-compose.yml), so the current month is always correct on demo day.

BEGIN;

-- One clock for the whole seed, so every row agrees on "now" and "start of month".
CREATE TEMP TABLE seed_clock ON COMMIT DROP AS
SELECT now() AS now_ts,
       date_trunc('month', now() AT TIME ZONE 'Europe/Stockholm') AT TIME ZONE 'Europe/Stockholm' AS month_start;

INSERT INTO users (id, external_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'demo-user-a'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'demo-user-b');

INSERT INTO companies (id, name, org_number) VALUES
  ('c0000000-0000-4000-8000-00000000000a', 'Company AB',       '556000-0001'),
  ('c0000000-0000-4000-8000-00000000000b', 'Other Company AB', '556000-0002');

INSERT INTO company_members (user_id, company_id, role) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c0000000-0000-4000-8000-00000000000a', 'OWNER'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'c0000000-0000-4000-8000-00000000000b', 'OWNER');

INSERT INTO cards (id, company_id, last4, status, spend_limit_minor, currency, activated_at)
-- Explicit casts: in a UNION, untyped literals would otherwise be resolved as text.
SELECT 'cad00000-0000-4000-8000-000000004821'::uuid, 'c0000000-0000-4000-8000-00000000000a'::uuid,
       '4821', 'INACTIVE'::card_status, 1000000, 'SEK', NULL::timestamptz
UNION ALL
SELECT 'cad00000-0000-4000-8000-000000001234', 'c0000000-0000-4000-8000-00000000000b', '1234', 'ACTIVE',   5000000, 'SEK', month_start - interval '90 days'
FROM seed_clock;

-- Card 4821, current month: 20 rows. Included in spend (PENDING + SETTLED + REFUNDED)
-- they sum to exactly 460 000 öre = 4 600 kr, so remaining = 5 400 kr.
-- `pos` places each row in the window [month_start, now]: 1.0 = now, 0.0 = month start.
-- Transaction ids are 7a000000-0000-4000-8000-<n> (valid v4 UUIDs, stable across runs).
INSERT INTO transactions (id, card_id, amount_minor, currency, merchant_name, status, created_at)
SELECT format('7a000000-0000-4000-8000-%s', lpad(t.n::text, 12, '0'))::uuid,
       'cad00000-0000-4000-8000-000000004821', t.amount, 'SEK', t.merchant, t.status::tx_status,
       c.month_start + (c.now_ts - c.month_start) * t.pos
FROM seed_clock c,
(VALUES
  ( 1, 'Clas Ohlson',      24900, 'PENDING',  0.99),
  ( 2, 'Circle K',         65000, 'PENDING',  0.96),
  ( 3, 'Espresso House',    8900, 'SETTLED',  0.93),
  ( 4, 'Biltema',          45000, 'DECLINED', 0.90),  -- excluded from spend
  ( 5, 'Adobe',            29900, 'SETTLED',  0.86),
  ( 6, 'SJ',               64000, 'SETTLED',  0.82),
  ( 7, 'Kjell & Company',  19900, 'SETTLED',  0.78),
  ( 8, 'Clas Ohlson',     -12900, 'REFUNDED', 0.74),  -- refund, reduces spend
  ( 9, 'ICA Maxi',         31200, 'SETTLED',  0.70),
  (10, 'Microsoft',        12500, 'SETTLED',  0.65),
  (11, 'Preem',            32000, 'SETTLED',  0.60),
  (12, 'Max Burgers',      14900, 'SETTLED',  0.55),
  (13, 'Webhallen',        39900, 'SETTLED',  0.50),
  (14, 'PostNord',          9900, 'SETTLED',  0.45),
  (15, 'Uber',             21900, 'SETTLED',  0.40),
  (16, 'Staples',          18900, 'SETTLED',  0.33),
  (17, 'Ahlsell',          34500, 'SETTLED',  0.26),
  (18, 'Espresso House',    6900, 'SETTLED',  0.19),
  (19, 'Telia',            29900, 'SETTLED',  0.12),
  (20, 'Bauhaus',           7800, 'SETTLED',  0.05)
) AS t (n, merchant, amount, status, pos);

-- Card 4821, earlier months: 37 settled rows (n = 21..57), one every 27 hours going back
-- from the start of the month. Total for the card: 20 + 37 = 57 = 3 shown + "54 more items".
INSERT INTO transactions (id, card_id, amount_minor, currency, merchant_name, status, created_at)
SELECT format('7a000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid,
       'cad00000-0000-4000-8000-000000004821',
       5000 + (n * 7919 % 900) * 100,  -- deterministic amounts between 50 and 949 kr
       'SEK',
       (ARRAY['Clas Ohlson', 'Circle K', 'Espresso House', 'ICA Maxi', 'SJ', 'Biltema',
              'Webhallen', 'Preem', 'Telia', 'Ahlsell'])[1 + n % 10],
       'SETTLED',
       c.month_start - (n - 20) * interval '27 hours'
FROM seed_clock c, generate_series(21, 57) AS n;

-- Card 1234 (User B): a few current-month transactions.
INSERT INTO transactions (id, card_id, amount_minor, currency, merchant_name, status, created_at)
SELECT format('7b000000-0000-4000-8000-%s', lpad(t.n::text, 12, '0'))::uuid,
       'cad00000-0000-4000-8000-000000001234', t.amount, 'SEK', t.merchant, t.status::tx_status,
       c.month_start + (c.now_ts - c.month_start) * t.pos
FROM seed_clock c,
(VALUES
  (1, 'Elgiganten', 129900, 'SETTLED', 0.80),
  (2, 'Scandic',     98000, 'PENDING', 0.50),
  (3, 'SAS',        245000, 'SETTLED', 0.20)
) AS t (n, merchant, amount, status, pos);

-- Card 4821 invoices: last month's is paid; this month's is due on the 15th of next month.
-- "Next invoice" = earliest DUE/OVERDUE, so only the second one shows.
-- Card 1234 has no invoice (nextInvoice = null).
INSERT INTO invoices (id, card_id, amount_minor, currency, due_date, status)
SELECT 'e1000000-0000-4000-8000-000000000001'::uuid, 'cad00000-0000-4000-8000-000000004821'::uuid, 287500, 'SEK',
       ((month_start AT TIME ZONE 'Europe/Stockholm') + interval '14 days')::date, 'PAID'::invoice_status
FROM seed_clock
UNION ALL
SELECT 'e1000000-0000-4000-8000-000000000002', 'cad00000-0000-4000-8000-000000004821', 312000, 'SEK',
       ((month_start AT TIME ZONE 'Europe/Stockholm') + interval '1 month 14 days')::date, 'DUE'
FROM seed_clock;

COMMIT;
