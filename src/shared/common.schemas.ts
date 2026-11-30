import { z } from 'zod';

// A UUID (RFC 9562), normalised to lower case so the same ID always compares equal in JS.
export const Uuid = z.uuid().transform((value) => value.toLowerCase());

// Path params for /cards/:cardId/... routes. Not a UUID -> 400 (before any DB access).
export const CardIdParams = z.strictObject({ cardId: Uuid });

// --- Response building blocks (mirror components/schemas in docs/openapi.yaml) ---

// An integer amount in minor units (öre for SEK), never a float, plus an ISO 4217 code.
// .int() also rejects numbers beyond the safe integer range.
export const MoneySchema = z.object({
  amount: z.number().int(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

export const IsoDate = z.iso.date(); // YYYY-MM-DD
