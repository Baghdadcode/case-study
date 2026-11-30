import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../../src/shared/db/db.js';
import { cardsRepository } from '../../src/cards/cards.repository.js';
import { transactionsRepository } from '../../src/transactions/transactions.repository.js';
import { CARD_A, CARD_B, createTestApp, USER_A, USER_B } from '../helpers/app.js';
import { resetDatabase } from '../helpers/db.js';
import { assertMatchesSpec, coveredResponses, documentedResponses } from '../helpers/openapi.js';

// Contract test: real responses from the real app (real Postgres) are validated against
// docs/openapi.yaml. Every response the spec documents must be produced and checked at least
// once; the last test fails if one was missed, so the spec and the code can't drift apart.

let app: Express;

beforeAll(async () => {
  await resetDatabase();
  app = createTestApp();
});
afterAll(async () => {
  await pool.end();
});

const CARDS = '/api/v1/cards';
const TRANSACTIONS = '/api/v1/cards/{cardId}/transactions';
const ACTIVATE = '/api/v1/cards/{cardId}/activate';
const HEALTH = '/health';

const tx = (cardId: string, query = ''): string => `/api/v1/cards/${cardId}/transactions${query}`;
const act = (cardId: string): string => `/api/v1/cards/${cardId}/activate`;

// For the documented 500s: make one repository method fail (auth still works). The spy is
// undone after each test (restoreMocks in vitest.config.ts).
const failing = new Error('simulated failure');
// A fresh app with a limit of 1 request per minute, for the documented 429s.
const limitedApp = (): Express => createTestApp({ rateLimitPerMinute: 1 });

describe('GET /api/v1/cards', () => {
  it('200', async () => {
    assertMatchesSpec('get', CARDS, await request(app).get(CARDS).set('x-user-id', USER_A).expect(200));
  });
  it('400', async () => {
    assertMatchesSpec('get', CARDS, await request(app).get(`${CARDS}?x=1`).set('x-user-id', USER_A).expect(400));
  });
  it('401', async () => {
    assertMatchesSpec('get', CARDS, await request(app).get(CARDS).expect(401));
  });
  it('429', async () => {
    const limited = limitedApp();
    await request(limited).get(CARDS).set('x-user-id', USER_A).expect(200);
    assertMatchesSpec('get', CARDS, await request(limited).get(CARDS).set('x-user-id', USER_A).expect(429));
  });
  it('500', async () => {
    vi.spyOn(cardsRepository, 'listForUser').mockRejectedValue(failing);
    assertMatchesSpec('get', CARDS, await request(app).get(CARDS).set('x-user-id', USER_A).expect(500));
  });
});

describe('GET /api/v1/cards/{cardId}/transactions', () => {
  it('200 (first page and a later page)', async () => {
    const first = await request(app).get(tx(CARD_A, '?limit=3')).set('x-user-id', USER_A).expect(200);
    assertMatchesSpec('get', TRANSACTIONS, first);
    const next = await request(app)
      .get(tx(CARD_A, `?limit=100&cursor=${first.body.nextCursor}`))
      .set('x-user-id', USER_A)
      .expect(200);
    assertMatchesSpec('get', TRANSACTIONS, next);
    expect(next.body.nextCursor).toBeNull();
  });
  it('400', async () => {
    const res = await request(app).get(tx(CARD_A, '?limit=0')).set('x-user-id', USER_A).expect(400);
    assertMatchesSpec('get', TRANSACTIONS, res);
  });
  it('401', async () => {
    assertMatchesSpec('get', TRANSACTIONS, await request(app).get(tx(CARD_A)).expect(401));
  });
  it('404', async () => {
    assertMatchesSpec('get', TRANSACTIONS, await request(app).get(tx(CARD_B)).set('x-user-id', USER_A).expect(404));
  });
  it('429', async () => {
    const limited = limitedApp();
    await request(limited).get(tx(CARD_A)).set('x-user-id', USER_A).expect(200);
    assertMatchesSpec('get', TRANSACTIONS, await request(limited).get(tx(CARD_A)).set('x-user-id', USER_A).expect(429));
  });
  it('500', async () => {
    vi.spyOn(transactionsRepository, 'countForCard').mockRejectedValue(failing);
    const res = await request(app).get(tx(CARD_A)).set('x-user-id', USER_A).expect(500);
    assertMatchesSpec('get', TRANSACTIONS, res);
  });
});

describe('POST /api/v1/cards/{cardId}/activate', () => {
  it('200', async () => {
    assertMatchesSpec('post', ACTIVATE, await request(app).post(act(CARD_A)).set('x-user-id', USER_A).expect(200));
  });
  it('400', async () => {
    const res = await request(app).post(act(CARD_A)).set('x-user-id', USER_A).send({ force: true }).expect(400);
    assertMatchesSpec('post', ACTIVATE, res);
  });
  it('401', async () => {
    assertMatchesSpec('post', ACTIVATE, await request(app).post(act(CARD_A)).expect(401));
  });
  it('404', async () => {
    assertMatchesSpec('post', ACTIVATE, await request(app).post(act(CARD_B)).set('x-user-id', USER_A).expect(404));
  });
  it('409', async () => {
    await pool.query(`UPDATE cards SET status = 'FROZEN' WHERE id = $1`, [CARD_B]);
    try {
      assertMatchesSpec('post', ACTIVATE, await request(app).post(act(CARD_B)).set('x-user-id', USER_B).expect(409));
    } finally {
      await pool.query(`UPDATE cards SET status = 'ACTIVE' WHERE id = $1`, [CARD_B]);
    }
  });
  it('413', async () => {
    const res = await request(app)
      .post(act(CARD_A))
      .set('x-user-id', USER_A)
      .set('content-type', 'application/json')
      .send(JSON.stringify({ pad: 'x'.repeat(11 * 1024) }))
      .expect(413);
    assertMatchesSpec('post', ACTIVATE, res);
  });
  it('429', async () => {
    const limited = limitedApp();
    await request(limited).post(act(CARD_A)).set('x-user-id', USER_A).expect(200);
    assertMatchesSpec('post', ACTIVATE, await request(limited).post(act(CARD_A)).set('x-user-id', USER_A).expect(429));
  });
  it('500', async () => {
    vi.spyOn(cardsRepository, 'activateIfInactive').mockRejectedValue(failing);
    const res = await request(app).post(act(CARD_A)).set('x-user-id', USER_A).expect(500);
    assertMatchesSpec('post', ACTIVATE, res);
  });
});

describe('GET /health', () => {
  it('200', async () => {
    assertMatchesSpec('get', HEALTH, await request(app).get(HEALTH).expect(200));
  });
  it('503', async () => {
    vi.spyOn(pool, 'query').mockRejectedValue(new Error('down') as never);
    assertMatchesSpec('get', HEALTH, await request(app).get(HEALTH).expect(503));
  });
});

describe('coverage', () => {
  it('every response documented in openapi.yaml was checked above', () => {
    const missing = documentedResponses().filter((r) => !coveredResponses().includes(r));
    expect(missing).toEqual([]);
  });
});
