import type { Cursor } from './pagination.js';

export type TransactionStatus = 'PENDING' | 'SETTLED' | 'DECLINED' | 'REFUNDED';

// A transaction as the service layer sees it (camelCase, integer minor units).
export interface Transaction {
  id: string;
  createdAt: Date;
  cursorCreatedAt: string; // exact Postgres timestamp text (microseconds), for the next cursor
  merchantName: string;
  amountMinor: number; // negative for REFUNDED
  currency: string;
  status: TransactionStatus;
}

// Input to listTransactions (transactions.service.ts), already validated by the route.
export interface ListTransactionsInput {
  userId: string;
  cardId: string;
  limit: number;
  cursor?: Cursor | undefined;
}
