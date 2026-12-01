import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from '../../src/transactions/pagination.js';

const cursor = { createdAt: '2026-11-28T14:02:00.123456Z', id: '7a000000-0000-4000-8000-000000000003' };
const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

describe('cursor encode/decode', () => {
  it('round-trips, keeping microsecond precision', () => {
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('only uses URL-safe characters', () => {
    expect(encodeCursor(cursor)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ['not base64 JSON', 'hello'],
    ['empty', ''],
    ['JSON but not an object', b64('x')],
    ['missing id', b64({ createdAt: cursor.createdAt })],
    ['extra field', b64({ ...cursor, userId: 'someone-else' })],
    ['id not a UUID', b64({ ...cursor, id: '1; DROP TABLE cards' })],
    ['millisecond timestamp', b64({ ...cursor, createdAt: '2026-11-28T14:02:00.123Z' })],
    ['timestamp without zone', b64({ ...cursor, createdAt: '2026-11-28T14:02:00.123456' })],
    ['impossible date', b64({ ...cursor, createdAt: '2026-13-45T14:02:00.123456Z' })],
    // Date.parse accepts these, Postgres doesn't (was a 500).
    ['30 February', b64({ ...cursor, createdAt: '2026-02-30T00:00:00.000000Z' })],
    ['31 November', b64({ ...cursor, createdAt: '2026-11-31T00:00:00.000000Z' })],
    ['hour 24', b64({ ...cursor, createdAt: '2026-11-01T24:00:00.000000Z' })],
    ['year 0', b64({ ...cursor, createdAt: '0000-01-01T00:00:00.000000Z' })],
  ])('rejects %s', (_label, value) => {
    expect(decodeCursor(value)).toBeNull();
  });
});
