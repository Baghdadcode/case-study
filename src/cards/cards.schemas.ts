import { z } from 'zod';
import { IsoDate, MoneySchema } from '../shared/common.schemas.js';

// Outgoing response shapes, mirroring docs/openapi.yaml. Every response is passed through
// these before it is sent: z.object() *strips* unknown keys, so a field added by mistake
// further down (say a full card number) can never reach the client. A value that breaks
// the contract (e.g. negative remaining) throws, and the client gets a 500, not bad data.

export const CardStatusSchema = z.enum(['INACTIVE', 'ACTIVE', 'FROZEN', 'BLOCKED']);

export const SpendSummarySchema = z.object({
  limit: MoneySchema,
  spent: MoneySchema,
  remaining: MoneySchema.extend({ amount: z.number().int().min(0) }),
  periodStart: IsoDate,
  periodEnd: IsoDate,
});

export const InvoiceStatusSchema = z.enum(['DUE', 'OVERDUE']);

export const InvoiceSchema = z.object({
  amount: MoneySchema,
  dueDate: IsoDate,
  status: InvoiceStatusSchema,
});

export const CardSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  companyId: z.uuid(),
  maskedNumber: z.string().regex(/^•••• [0-9]{4}$/),
  status: CardStatusSchema,
  spend: SpendSummarySchema,
  nextInvoice: InvoiceSchema.nullable(),
});

export const CardListSchema = z.object({
  items: z.array(CardSchema),
});

export type CardDto = z.infer<typeof CardSchema>;
export type CardListDto = z.infer<typeof CardListSchema>;
