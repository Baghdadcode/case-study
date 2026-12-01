import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

// Postgres bigint (int8, OID 20) arrives as a string by default, because it can exceed
// JavaScript's safe integer range. Our amounts are in öre and far below 2^53, so we parse
// to number, and refuse loudly rather than silently lose precision if that ever changes.
// Note: SUM(bigint) returns numeric (OID 1700), not bigint; queries cast it with ::bigint.
const INT8_OID = 20;
pg.types.setTypeParser(INT8_OID, (value: string) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError(`bigint ${value} exceeds Number.MAX_SAFE_INTEGER`);
  return n;
});

// The one connection pool for the process. Creating it doesn't connect yet; connections are
// opened on the first query. server.ts closes it on shutdown.
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 5_000, // no query may hold a connection for more than 5 s
  application_name: 'card-api',
});
// An idle client can error (e.g. the DB restarts). Without a listener Node would crash.
pool.on('error', (err) => logger.error({ err }, 'Idle database client error'));

// Anything that can run a query: the pool, or one transaction's client (see withTransaction).
// Repository methods that may run inside a transaction take one as their last argument.
export type Queryable = Pick<pg.Pool, 'query'>;

// Runs fn inside BEGIN/COMMIT on one dedicated connection, passing that connection as `tx`.
// Any error rolls back and is re-thrown. If even the ROLLBACK fails, the connection is
// destroyed instead of being returned to the pool in an unknown state.
export async function withTransaction<T>(fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let destroyClient = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      destroyClient = true;
    }
    throw err;
  } finally {
    client.release(destroyClient);
  }
}
