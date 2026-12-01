import { type Queryable, pool } from '../shared/db/db.js';
import { SPEND_TIME_ZONE, type SpendPeriod } from './period.js';
import type { Card, CardStatus, InvoiceStatus } from './card.model.js';

interface CardRow {
  id: string;
  company_id: string;
  company_name: string;
  last4: string;
  status: CardStatus;
  spend_limit_minor: number;
  currency: string;
  spent_minor: number;
  invoice_amount_minor: number | null;
  invoice_currency: string | null;
  invoice_due_date: string | null;
  invoice_status: InvoiceStatus | null;
}

// One round trip for all of the user's cards (no N+1 queries).
//  - Authorization is part of the query: the JOIN on company_members with $1 = userId means
//    a card the user can't access is simply not in the result.
//  - Period bounds arrive as Stockholm calendar dates and become instants via
//    `date::timestamp AT TIME ZONE 'Europe/Stockholm'` (correct across summer time).
//  - SUM(bigint) returns numeric, so it is cast back to bigint for the int8 type parser.
//  - due_date is selected as text: node-postgres would otherwise turn a `date` into a JS
//    Date at local midnight, which can shift the day depending on the server's time zone.
//  - The WHERE clause is passed in as a fixed string (never user input), so the list and
//    single-card queries share one SELECT and can't drift apart.
const cardSelectSql = (where: string): string => `
  SELECT c.id,
         c.company_id,
         co.name                          AS company_name,
         c.last4,
         c.status,
         c.spend_limit_minor,
         c.currency,
         COALESCE(spend.spent_minor, 0)   AS spent_minor,
         inv.amount_minor                 AS invoice_amount_minor,
         inv.currency                     AS invoice_currency,
         inv.due_date::text               AS invoice_due_date,
         inv.status                       AS invoice_status
  FROM cards c
  JOIN company_members m ON m.company_id = c.company_id AND m.user_id = $1
  JOIN companies co      ON co.id = c.company_id
  LEFT JOIN LATERAL (
    SELECT SUM(t.amount_minor)::bigint AS spent_minor
    FROM transactions t
    WHERE t.card_id = c.id
      AND t.status IN ('PENDING', 'SETTLED', 'REFUNDED')
      AND t.created_at >= ($2::date::timestamp AT TIME ZONE '${SPEND_TIME_ZONE}')
      AND t.created_at <  ($3::date::timestamp AT TIME ZONE '${SPEND_TIME_ZONE}')
  ) spend ON true
  LEFT JOIN LATERAL (
    -- $4 is today in Stockholm: past its due date is OVERDUE even before billing marks it.
    SELECT i.amount_minor, i.currency, i.due_date,
           CASE WHEN i.status = 'OVERDUE' OR i.due_date < $4::date THEN 'OVERDUE' ELSE 'DUE' END AS status
    FROM invoices i
    WHERE i.card_id = c.id AND i.status IN ('DUE', 'OVERDUE')
    ORDER BY i.due_date, i.id
    LIMIT 1
  ) inv ON true
  ${where}
`;

const LIST_FOR_USER_SQL = cardSelectSql('ORDER BY co.name, c.last4, c.id');
const FIND_FOR_USER_SQL = cardSelectSql('WHERE c.id = $5');

// Atomic and user-scoped: the status check and the update are one statement, so two
// concurrent activations can't both "win" (the second waits for the row lock, re-checks
// status = 'INACTIVE', finds ACTIVE and updates 0 rows). The company_members join means a
// card the user can't access is never touched.
const ACTIVATE_SQL = `
  UPDATE cards c
  SET status = 'ACTIVE', activated_at = now()
  FROM company_members m
  WHERE c.id = $2
    AND c.status = 'INACTIVE'
    AND m.company_id = c.company_id
    AND m.user_id = $1
  RETURNING c.id
`;

// Every method is scoped to the user. `db` defaults to the pool; pass a transaction's
// client (withTransaction) to run the query inside that transaction.
export const cardsRepository = {
  // today: Stockholm calendar date (YYYY-MM-DD), for the invoice status.
  async listForUser(userId: string, period: SpendPeriod, today: string, db: Queryable = pool): Promise<Card[]> {
    const result = await db.query<CardRow>(LIST_FOR_USER_SQL, [userId, period.start, period.nextStart, today]);
    return result.rows.map(toCard);
  },

  // One card, or null if it doesn't exist OR the user can't access it (same answer on purpose).
  async findForUser(
    userId: string,
    cardId: string,
    period: SpendPeriod,
    today: string,
    db: Queryable = pool,
  ): Promise<Card | null> {
    const result = await db.query<CardRow>(FIND_FOR_USER_SQL, [userId, period.start, period.nextStart, today, cardId]);
    const row = result.rows[0];
    return row ? toCard(row) : null;
  },

  // INACTIVE -> ACTIVE if the user can access the card. True only if this call changed it.
  async activateIfInactive(userId: string, cardId: string, db: Queryable = pool): Promise<boolean> {
    const result = await db.query(ACTIVATE_SQL, [userId, cardId]);
    return result.rowCount === 1;
  },
};

function toCard(row: CardRow): Card {
  return {
    id: row.id,
    companyId: row.company_id,
    companyName: row.company_name,
    last4: row.last4,
    status: row.status,
    spendLimitMinor: row.spend_limit_minor,
    currency: row.currency,
    spentMinor: row.spent_minor,
    nextInvoice:
      row.invoice_amount_minor !== null &&
      row.invoice_currency !== null &&
      row.invoice_due_date !== null &&
      row.invoice_status !== null
        ? {
            amountMinor: row.invoice_amount_minor,
            currency: row.invoice_currency,
            dueDate: row.invoice_due_date,
            status: row.invoice_status,
          }
        : null,
  };
}
