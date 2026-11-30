import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/shared/db/db.js';
import { CARD_A, CARD_B, createTestApp, USER_A, USER_B } from '../helpers/app.js';
import { resetDatabase } from '../helpers/db.js';

let app: Express;

beforeAll(async () => {
  await resetDatabase();
  app = createTestApp();
});
afterAll(async () => {
  await pool.end();
});

describe('GET /api/v1/cards', () => {
  it("returns user A's card with this month's spend and the next invoice", async () => {
    const res = await request(app).get('/api/v1/cards').set('x-user-id', USER_A).expect(200);

    expect(res.body.items).toHaveLength(1);
    const [card] = res.body.items;
    expect(card).toMatchObject({
      id: CARD_A,
      name: 'Company AB',
      maskedNumber: '•••• 4821',
      status: 'INACTIVE',
      spend: {
        limit: { amount: 1_000_000, currency: 'SEK' },
        // PENDING + SETTLED in this month, minus the refund; the DECLINED row and
        // last month's rows are not counted (see db/seed.sql).
        spent: { amount: 460_000, currency: 'SEK' },
        remaining: { amount: 540_000, currency: 'SEK' },
      },
      // The PAID invoice is skipped; the next unpaid one is shown.
      nextInvoice: { amount: { amount: 312_000, currency: 'SEK' } },
    });
    expect(card.spend.periodStart).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it('only returns cards of companies the user belongs to', async () => {
    const res = await request(app).get('/api/v1/cards').set('x-user-id', USER_B).expect(200);
    expect(res.body.items.map((c: { id: string }) => c.id)).toEqual([CARD_B]);
    expect(res.body.items[0].nextInvoice).toBeNull();
  });

  it('never exposes more than the last four digits', async () => {
    const res = await request(app).get('/api/v1/cards').set('x-user-id', USER_A).expect(200);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(
      ['companyId', 'id', 'maskedNumber', 'name', 'nextInvoice', 'spend', 'status'].sort(),
    );
    expect(res.body.items[0].maskedNumber).toBe('•••• 4821');
    // No card-number-length digit run anywhere (UUIDs removed first, they are not card data).
    const withoutUuids = res.text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');
    expect(withoutUuids).not.toMatch(/\d{13,19}/);
  });

  it('401 without the x-user-id header', async () => {
    await request(app).get('/api/v1/cards').expect(401);
  });

  it('400 for an unexpected query parameter', async () => {
    const res = await request(app).get('/api/v1/cards?companyId=x').set('x-user-id', USER_A).expect(400);
    expect(res.body.errors).toEqual([{ location: 'query', path: 'companyId', message: 'Unknown field.' }]);
  });
});
