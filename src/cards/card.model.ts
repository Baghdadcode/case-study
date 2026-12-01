// A card as the service layer sees it: camelCase, amounts as integer minor units (öre).
// Repositories build these from SQL rows; services turn them into API DTOs (cards.schemas.ts).

export type CardStatus = 'INACTIVE' | 'ACTIVE' | 'FROZEN' | 'BLOCKED';

export type InvoiceStatus = 'DUE' | 'OVERDUE';

export interface NextInvoice {
  amountMinor: number;
  currency: string;
  dueDate: string; // YYYY-MM-DD
  status: InvoiceStatus; // OVERDUE also when still DUE in the database but past dueDate
}

export interface Card {
  id: string;
  companyId: string;
  companyName: string;
  last4: string;
  status: CardStatus;
  spendLimitMinor: number;
  currency: string;
  spentMinor: number; // PENDING + SETTLED + REFUNDED (negative) in the period
  nextInvoice: NextInvoice | null;
}
