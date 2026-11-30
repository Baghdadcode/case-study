import { z } from 'zod';
import { decodeCursor } from './pagination.js';
import { MoneySchema } from '../shared/common.schemas.js';

// --- Request ---

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// The cursor is decoded here, so a malformed or tampered cursor is a normal 400 validation
// error and the service only ever sees a well-formed Cursor object.
const CursorParam = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid cursor.')
  .transform((value, ctx) => {
    const cursor = decodeCursor(value);
    if (!cursor) {
      ctx.addIssue({ code: 'custom', message: 'Invalid cursor.' });
      return z.NEVER;
    }
    return cursor;
  });

export const TransactionsQuery = z.strictObject({
  // Query values arrive as strings; coerce, then enforce an integer in range.
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: CursorParam.optional(),
});

// --- Response (mirrors docs/openapi.yaml; z.object strips unknown keys) ---

export const TransactionStatusSchema = z.enum(['PENDING', 'SETTLED', 'DECLINED', 'REFUNDED']);

export const TransactionSchema = z.object({
  id: z.uuid(),
  date: z.iso.datetime(),
  merchant: z.string(),
  amount: MoneySchema,
  status: TransactionStatusSchema,
});

export const TransactionPageSchema = z.object({
  items: z.array(TransactionSchema).max(MAX_PAGE_SIZE),
  totalCount: z.number().int().min(0),
  nextCursor: z.string().nullable(),
});

export type TransactionDto = z.infer<typeof TransactionSchema>;
export type TransactionPageDto = z.infer<typeof TransactionPageSchema>;
