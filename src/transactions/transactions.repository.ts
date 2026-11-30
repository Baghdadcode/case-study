import { pool } from '../shared/db/db.js';
import type { Cursor } from './pagination.js';
import type { Transaction, TransactionStatus } from './transaction.model.js';

interface TransactionRow {
  id: string;
  created_at: Date;
  cursor_created_at: string;
  merchant_name: string;
  amount_minor: number;
  currency: string;
  status: TransactionStatus;
}

// Access check and total in one: zero rows means "no card you can see" (-> 404).
const COUNT_SQL = `
  SELECT (SELECT count(*) FROM transactions t WHERE t.card_id = c.id) AS total_count
  FROM cards c
  JOIN company_members m ON m.company_id = c.company_id AND m.user_id = $1
  WHERE c.id = $2
`;

// The page query is user-scoped as well (defence in depth): even if a caller skipped the
// count check, it could never return another company's transactions.
// The UTC text with 6 fractional digits is what goes into the cursor (see pagination.ts).
const PAGE_SELECT = `
  SELECT t.id,
         t.created_at,
         to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
         t.merchant_name,
         t.amount_minor,
         t.currency,
         t.status
  FROM transactions t
  JOIN cards c           ON c.id = t.card_id
  JOIN company_members m ON m.company_id = c.company_id AND m.user_id = $1
  WHERE t.card_id = $2
`;
// Two fixed statements instead of one with "$3 IS NULL OR ...", so the planner can always
// use the (card_id, created_at DESC, id DESC) index. Neither is built from user input.
const FIRST_PAGE_SQL = `${PAGE_SELECT}
  ORDER BY t.created_at DESC, t.id DESC
  LIMIT $3`;
const NEXT_PAGE_SQL = `${PAGE_SELECT}
    AND (t.created_at, t.id) < ($4::timestamptz, $5::uuid)
  ORDER BY t.created_at DESC, t.id DESC
  LIMIT $3`;

// Every method is scoped to the user.
export const transactionsRepository = {
  // The card's transaction count, or null if the card doesn't exist or the user can't
  // access it (the caller can't tell which).
  async countForCard(userId: string, cardId: string): Promise<number | null> {
    const result = await pool.query<{ total_count: number }>(COUNT_SQL, [userId, cardId]);
    const row = result.rows[0];
    return row ? row.total_count : null;
  },

  // Up to `limit` rows, newest first, strictly older than `after` (when given).
  async listForCard(userId: string, cardId: string, limit: number, after?: Cursor): Promise<Transaction[]> {
    const result = after
      ? await pool.query<TransactionRow>(NEXT_PAGE_SQL, [userId, cardId, limit, after.createdAt, after.id])
      : await pool.query<TransactionRow>(FIRST_PAGE_SQL, [userId, cardId, limit]);
    return result.rows.map(toTransaction);
  },
};

function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    createdAt: row.created_at,
    cursorCreatedAt: row.cursor_created_at,
    merchantName: row.merchant_name,
    amountMinor: row.amount_minor,
    currency: row.currency,
    status: row.status,
  };
}
