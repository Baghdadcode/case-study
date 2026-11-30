import { readFileSync } from 'node:fs';
import { pool } from '../../src/shared/db/db.js';

const SEED_SQL = readFileSync('db/seed.sql', 'utf8');

// Empties every table and loads db/seed.sql again, so a test file starts from the known
// demo data. The seed's dates are relative to now(), like in the dev database.
export async function resetDatabase(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(
      'TRUNCATE audit_log, invoices, transactions, cards, company_members, companies, users CASCADE',
    );
    await client.query(SEED_SQL);
  } finally {
    client.release();
  }
}
