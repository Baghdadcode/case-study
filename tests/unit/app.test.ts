import { Writable } from 'node:stream';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/shared/config/logger.js';
import { pool } from '../../src/shared/db/db.js';
import { cardsRepository } from '../../src/cards/cards.repository.js';
import { usersRepository } from '../../src/auth/users.repository.js';
import { createTestApp, USER_A } from '../helpers/app.js';

// The HTTP layer on its own: middleware order, auth, error format, headers, logging.
// The repository methods and the pool's query are replaced (vi.spyOn), so no database is
// needed. The spies are undone after each test (restoreMocks in vitest.config.ts).

const CARD = 'cad00000-0000-4000-8000-000000004821';

let exists: ReturnType<typeof spyOnUsers>;
let listForUser: ReturnType<typeof spyOnCards>;
const spyOnUsers = () => vi.spyOn(usersRepository, 'exists').mockImplementation(async (id) => id === USER_A);
const spyOnCards = () => vi.spyOn(cardsRepository, 'listForUser').mockResolvedValue([]);

beforeEach(() => {
  exists = spyOnUsers();
  listForUser = spyOnCards();
  vi.spyOn(pool, 'query').mockResolvedValue({ rows: [], rowCount: 1 } as never); // /health
});

describe('authentication', () => {
  it('401 without x-user-id', async () => {
    const res = await request(createTestApp()).get('/api/v1/cards');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ type: '/problems/unauthorized', status: 401 });
  });

  it('401 for a malformed x-user-id, without touching the database', async () => {
    const res = await request(createTestApp()).get('/api/v1/cards').set('x-user-id', "' OR 1=1 --");
    expect(res.status).toBe(401);
    expect(exists).not.toHaveBeenCalled();
  });

  it('401 for a well-formed but unknown user', async () => {
    const res = await request(createTestApp())
      .get('/api/v1/cards')
      .set('x-user-id', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
    expect(res.status).toBe(401);
  });

  it('401 (not 404) for unknown routes when unauthenticated, so routes cannot be discovered', async () => {
    const res = await request(createTestApp()).get('/api/v1/admin');
    expect(res.status).toBe(401);
  });

  it('404 Problem for an unknown route once authenticated', async () => {
    const res = await request(createTestApp()).get('/api/v1/admin').set('x-user-id', USER_A);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ type: '/problems/not-found', detail: 'Route not found.' });
  });

  it('accepts an upper-case UUID (normalised to lower case)', async () => {
    const res = await request(createTestApp()).get('/api/v1/cards').set('x-user-id', USER_A.toUpperCase());
    expect(res.status).toBe(200);
    expect(listForUser).toHaveBeenCalledWith(USER_A, expect.anything(), expect.anything());
  });
});

describe('request bodies', () => {
  it('does not parse a body before authentication (big unauthenticated body: 401, not 413)', async () => {
    const res = await request(createTestApp())
      .post(`/api/v1/cards/${CARD}/activate`)
      .set('content-type', 'application/json')
      .send(JSON.stringify({ pad: 'x'.repeat(20_000) }));
    expect(res.status).toBe(401);
  });

  it('413 for a body over 10 kB', async () => {
    const res = await request(createTestApp())
      .post(`/api/v1/cards/${CARD}/activate`)
      .set('x-user-id', USER_A)
      .set('content-type', 'application/json')
      .send(JSON.stringify({ pad: 'x'.repeat(11 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.body.type).toBe('/problems/payload-too-large');
  });

  it('400 for malformed JSON', async () => {
    const res = await request(createTestApp())
      .post(`/api/v1/cards/${CARD}/activate`)
      .set('x-user-id', USER_A)
      .set('content-type', 'application/json')
      .send('{"oops":');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      type: '/problems/validation-error',
      errors: [{ location: 'body', path: '', message: 'Body is not valid JSON.' }],
    });
  });
});

describe('errors', () => {
  it('500 hides the internal error from the client', async () => {
    listForUser.mockRejectedValue(new Error('connection to 10.0.3.7 failed: password authentication'));
    const res = await request(createTestApp()).get('/api/v1/cards').set('x-user-id', USER_A);
    expect(res.status).toBe(500);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toEqual({
      type: '/problems/internal-error',
      title: 'Internal Server Error',
      status: 500,
      traceId: res.headers['x-request-id'],
    });
    expect(res.text).not.toMatch(/10\.0\.3\.7|password|stack/i);
  });

  it('429 with Retry-After once the per-minute limit is used up', async () => {
    const app = createTestApp({ rateLimitPerMinute: 2 });
    for (let i = 0; i < 2; i++) await request(app).get('/api/v1/cards').set('x-user-id', USER_A).expect(200);
    const res = await request(app).get('/api/v1/cards').set('x-user-id', USER_A);
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBeDefined();
    expect(res.body.type).toBe('/problems/rate-limited');
  });
});

describe('response headers', () => {
  it('sets no-store, security headers and no x-powered-by', async () => {
    const res = await request(createTestApp()).get('/api/v1/cards').set('x-user-id', USER_A);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('echoes a valid incoming x-request-id and uses it as traceId', async () => {
    const res = await request(createTestApp()).get('/api/v1/cards').set('x-request-id', 'mobile-abc.123');
    expect(res.headers['x-request-id']).toBe('mobile-abc.123');
    expect(res.body.traceId).toBe('mobile-abc.123');
  });

  it('replaces an unsafe x-request-id with a fresh UUID (no log injection)', async () => {
    const res = await request(createTestApp()).get('/api/v1/cards').set('x-request-id', 'evil value\twith tab');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('/health', () => {
  it('200 when the database answers, without authentication', async () => {
    const res = await request(createTestApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('503 when the database is down', async () => {
    vi.spyOn(pool, 'query').mockRejectedValue(new Error('ECONNREFUSED'));
    const res = await request(createTestApp()).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unavailable' });
  });
});

describe('logging', () => {
  it('redacts the x-user-id header in request logs', async () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    });
    const logger = createLogger({ LOG_LEVEL: 'info' }, sink);

    await request(createTestApp({ logger })).get('/api/v1/cards').set('x-user-id', USER_A).expect(200);
    await new Promise((resolve) => setImmediate(resolve));

    const log = lines.join('');
    expect(log).toContain('"x-user-id":"[REDACTED]"');
    expect(log).not.toContain(USER_A);
  });
});
