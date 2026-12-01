import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/shared/db/db.js';
import { encodeCursor } from '../../src/transactions/pagination.js';
import { CARD_A, CARD_B, createTestApp, UNKNOWN_CARD, USER_A } from '../helpers/app.js';
import { resetDatabase } from '../helpers/db.js';

let app: Express;

beforeAll(async () => {
  await resetDatabase();
  app = createTestApp();
});
afterAll(async () => {
  await pool.end();
});

const url = (cardId: string, query = ''): string => `/api/v1/cards/${cardId}/transactions${query}`;

interface Tx {
  id: string;
  date: string;
  merchant: string;
}

async function pageThroughAll(limit: number): Promise<{ items: Tx[]; pages: number; totalCount: number }> {
  const items: Tx[] = [];
  let cursor: string | null = null;
  let pages = 0;
  let totalCount: number;
  do {
    const query: string = `?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`;
    const res = await request(app).get(url(CARD_A, query)).set('x-user-id', USER_A).expect(200);
    items.push(...res.body.items);
    totalCount = res.body.totalCount;
    cursor = res.body.nextCursor;
    pages++;
  } while (cursor && pages < 100);
  return { items, pages, totalCount };
}

describe('GET /api/v1/cards/:cardId/transactions', () => {
  it('home screen: limit=3 gives the 3 newest and the total for "54 more items"', async () => {
    const res = await request(app).get(url(CARD_A, '?limit=3')).set('x-user-id', USER_A).expect(200);
    expect(res.body.items.map((t: Tx) => t.merchant)).toEqual(['Clas Ohlson', 'Circle K', 'Espresso House']);
    expect(res.body.totalCount).toBe(57);
    expect(typeof res.body.nextCursor).toBe('string');
  });

  it('defaults to 20 items', async () => {
    const res = await request(app).get(url(CARD_A)).set('x-user-id', USER_A).expect(200);
    expect(res.body.items).toHaveLength(20);
  });

  it.each([1, 7, 20, 57, 100])('paging with limit=%i returns all 57 exactly once, newest first', async (limit) => {
    const { items, pages, totalCount } = await pageThroughAll(limit);
    expect(items).toHaveLength(57);
    expect(new Set(items.map((t) => t.id)).size).toBe(57);
    expect(totalCount).toBe(57);
    expect(pages).toBe(Math.ceil(57 / limit)); // no empty last page
    const dates = items.map((t) => t.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('pages correctly through rows with identical timestamps (tie-break on id)', async () => {
    // Four rows in the same microsecond, older than all seed rows. The id decides their order.
    await pool.query(`
      INSERT INTO transactions (id, card_id, amount_minor, currency, merchant_name, status, created_at)
      SELECT ('7c000000-0000-4000-8000-00000000000' || n)::uuid, '${CARD_A}', 1000, 'SEK', 'Tie ' || n,
             'SETTLED'::tx_status, '2000-01-01T00:00:00.123456Z'
      FROM generate_series(1, 4) AS n`);
    try {
      for (const limit of [1, 2, 3]) {
        const { items } = await pageThroughAll(limit);
        expect(items).toHaveLength(61);
        expect(new Set(items.map((t) => t.id)).size).toBe(61);
        expect(items.slice(-4).map((t) => t.merchant)).toEqual(['Tie 4', 'Tie 3', 'Tie 2', 'Tie 1']);
      }
    } finally {
      await pool.query(`DELETE FROM transactions WHERE id::text LIKE '7c000000-%'`);
    }
  });

  it("404 for another user's card, identical to an unknown card", async () => {
    const other = await request(app).get(url(CARD_B)).set('x-user-id', USER_A).expect(404);
    const unknown = await request(app).get(url(UNKNOWN_CARD)).set('x-user-id', USER_A).expect(404);
    const { traceId: _a, ...otherBody } = other.body;
    const { traceId: _b, ...unknownBody } = unknown.body;
    expect(otherBody).toEqual(unknownBody);
    expect(otherBody.detail).toBe('Card not found.');
  });

  it('a hand-made cursor cannot reach another card’s transactions', async () => {
    // A valid-looking cursor ("everything before year 2999")...
    const cursor = encodeCursor({
      createdAt: '2999-01-01T00:00:00.000000Z',
      id: 'ffffffff-ffff-4fff-bfff-ffffffffffff',
    });
    // ...used on user B's card is still a 404: the cursor is only a position, not a permission.
    await request(app)
      .get(url(CARD_B, `?cursor=${cursor}`))
      .set('x-user-id', USER_A)
      .expect(404);
  });

  it('401 without the x-user-id header', async () => {
    await request(app).get(url(CARD_A)).expect(401);
  });

  it.each([
    ['cardId not a UUID', url('not-a-uuid'), 'path', 'cardId'],
    ['limit too high', url(CARD_A, '?limit=1000'), 'query', 'limit'],
    ['limit zero', url(CARD_A, '?limit=0'), 'query', 'limit'],
    ['limit not a number', url(CARD_A, '?limit=abc'), 'query', 'limit'],
    ['limit empty', url(CARD_A, '?limit='), 'query', 'limit'],
    ['limit with a decimal point', url(CARD_A, '?limit=2.0'), 'query', 'limit'],
    ['limit in exponent form', url(CARD_A, '?limit=1e1'), 'query', 'limit'],
    ['limit in hex', url(CARD_A, '?limit=0x3'), 'query', 'limit'],
    ['limit with a plus sign', url(CARD_A, '?limit=%2B2'), 'query', 'limit'],
    ['limit with a space', url(CARD_A, '?limit=%202'), 'query', 'limit'],
    ['limit given twice', url(CARD_A, '?limit=1&limit=2'), 'query', 'limit'],
    ['garbage cursor', url(CARD_A, '?cursor=bm9wZQ'), 'query', 'cursor'],
    [
      'cursor with a date Postgres rejects',
      url(CARD_A, `?cursor=${encodeCursor({ createdAt: '2026-02-30T00:00:00.000000Z', id: CARD_A })}`),
      'query',
      'cursor',
    ],
    ['unknown parameter', url(CARD_A, '?sort=asc'), 'query', 'sort'],
  ])('400 for %s', async (_label, path, location, field) => {
    const res = await request(app).get(path).set('x-user-id', USER_A).expect(400);
    expect(res.body.type).toBe('/problems/validation-error');
    expect(res.body.errors).toContainEqual(expect.objectContaining({ location, path: field }));
  });
});
