import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../src/shared/db/db.js';
import { CARD_A, CARD_B, createTestApp, UNKNOWN_CARD, USER_A, USER_B } from '../helpers/app.js';
import { resetDatabase } from '../helpers/db.js';

let app: Express;

beforeAll(async () => {
  app = createTestApp();
});
// Activation changes data, so every test starts from a fresh seed.
beforeEach(async () => {
  await resetDatabase();
});
afterAll(async () => {
  await pool.end();
});

const activate = (cardId: string, userId: string) =>
  request(app).post(`/api/v1/cards/${cardId}/activate`).set('x-user-id', userId);

async function cardRow(cardId: string): Promise<{ status: string; activated_at: Date | null }> {
  const { rows } = await pool.query('SELECT status, activated_at FROM cards WHERE id = $1', [cardId]);
  return rows[0];
}
async function auditRows(cardId: string): Promise<{ user_id: string; action: string; entity_type: string }[]> {
  const { rows } = await pool.query(
    'SELECT user_id, action, entity_type FROM audit_log WHERE entity_id = $1 ORDER BY created_at',
    [cardId],
  );
  return rows;
}

describe('POST /api/v1/cards/:cardId/activate', () => {
  it('activates an INACTIVE card and returns it in the /cards shape', async () => {
    const res = await activate(CARD_A, USER_A).expect(200);
    expect(res.body).toMatchObject({ id: CARD_A, status: 'ACTIVE', maskedNumber: '•••• 4821' });
    expect(res.body.spend.remaining.amount).toBe(540_000);

    const row = await cardRow(CARD_A);
    expect(row.status).toBe('ACTIVE');
    expect(row.activated_at).toBeInstanceOf(Date);
    expect(await auditRows(CARD_A)).toEqual([{ user_id: USER_A, action: 'CARD_ACTIVATED', entity_type: 'card' }]);
  });

  it('activate twice: both 200, one audit row, activated_at unchanged', async () => {
    await activate(CARD_A, USER_A).expect(200);
    const first = await cardRow(CARD_A);
    const res = await activate(CARD_A, USER_A).send({}).expect(200);
    expect(res.body.status).toBe('ACTIVE');
    expect((await cardRow(CARD_A)).activated_at).toEqual(first.activated_at);
    expect(await auditRows(CARD_A)).toHaveLength(1);
  });

  it('20 simultaneous activations: all 200, exactly one audit row', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => activate(CARD_A, USER_A)));
    expect(results.map((r) => r.status)).toEqual(Array(20).fill(200));
    expect(await auditRows(CARD_A)).toHaveLength(1);
  });

  it.each(['FROZEN', 'BLOCKED'])('409 for a %s card, nothing changed or audited', async (status) => {
    await pool.query(`UPDATE cards SET status = $1::card_status WHERE id = $2`, [status, CARD_B]);
    const res = await activate(CARD_B, USER_B).expect(409);
    expect(res.body).toMatchObject({
      type: '/problems/conflict',
      detail: `Card is ${status} and cannot be activated.`,
    });
    expect((await cardRow(CARD_B)).status).toBe(status);
    expect(await auditRows(CARD_B)).toHaveLength(0);
  });

  it("404 for another user's card, and the card is not touched", async () => {
    const res = await activate(CARD_A, USER_B).expect(404);
    expect(res.body.detail).toBe('Card not found.');
    expect((await cardRow(CARD_A)).status).toBe('INACTIVE');
    expect(await auditRows(CARD_A)).toHaveLength(0);
  });

  it('404 for a card that does not exist', async () => {
    await activate(UNKNOWN_CARD, USER_A).expect(404);
  });

  it('rolls the activation back if the audit row cannot be written', async () => {
    // Make every new audit_log insert fail (NOT VALID: existing rows aren't checked).
    await pool.query('ALTER TABLE audit_log ADD CONSTRAINT test_reject_inserts CHECK (false) NOT VALID');
    try {
      await activate(CARD_A, USER_A).expect(500);
      expect((await cardRow(CARD_A)).status).toBe('INACTIVE');
    } finally {
      await pool.query('ALTER TABLE audit_log DROP CONSTRAINT test_reject_inserts');
    }
    // Once the problem is gone, a retry works.
    await activate(CARD_A, USER_A).expect(200);
  });

  it('401 without the x-user-id header', async () => {
    await request(app).post(`/api/v1/cards/${CARD_A}/activate`).expect(401);
  });

  it.each([
    ['a body field', { status: 'ACTIVE' }, 'body', 'status'],
    ['a JSON array body', [], 'body', ''],
  ])('400 for %s', async (_label, body, location, path) => {
    const res = await activate(CARD_A, USER_A).send(body).expect(400);
    expect(res.body.errors).toContainEqual(expect.objectContaining({ location, path }));
    expect((await cardRow(CARD_A)).status).toBe('INACTIVE');
  });

  it('400 for a cardId that is not a UUID', async () => {
    const res = await activate('4821', USER_A).expect(400);
    expect(res.body.errors).toEqual([expect.objectContaining({ location: 'path', path: 'cardId' })]);
  });
});
