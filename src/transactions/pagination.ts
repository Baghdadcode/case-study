import { z } from 'zod';

// Keyset ("cursor") pagination. The cursor marks the last row of the previous page by its
// sort key (createdAt, id); the next page is every row strictly "before" that key.
// Unlike OFFSET, rows inserted meanwhile don't shift pages, and it stays fast deep down.
//
// createdAt is kept as the exact text Postgres produced, to the MICROSECOND. A JS Date only
// holds milliseconds, so round-tripping through Date could skip or repeat rows.
//
// The cursor is base64url(JSON). It is opaque to clients but NOT secret or signed: a
// tampered cursor can only move the caller to another position in a list they may already
// read, because authorization is checked separately on every request.

export interface Cursor {
  createdAt: string; // e.g. 2026-11-28T14:02:00.123456Z (UTC, 6 fractional digits)
  id: string;
}

const CursorPayload = z.strictObject({
  createdAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/),
  id: z.uuid(),
});

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify({ createdAt: cursor.createdAt, id: cursor.id }), 'utf8').toString('base64url');
}

// Returns null for anything that isn't a cursor this API issued (the caller turns that into a 400).
export function decodeCursor(value: string): Cursor | null {
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = CursorPayload.safeParse(json);
  if (!parsed.success || Number.isNaN(Date.parse(parsed.data.createdAt))) return null;
  return parsed.data;
}
