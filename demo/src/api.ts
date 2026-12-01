// Types and calls for the Card API. The types come from ../docs/openapi.yaml via
// src/api-types.gen.ts (npm run generate:api), so they can't drift from the contract.

import type { components } from './api-types.gen';

type Schemas = components['schemas'];

export type Money = Schemas['Money'];
export type CardStatus = Schemas['CardStatus'];
export type InvoiceStatus = Schemas['InvoiceStatus'];
export type Card = Schemas['Card'];
export type CardList = Schemas['CardList'];
export type TransactionStatus = Schemas['TransactionStatus'];
export type Transaction = Schemas['Transaction'];
export type TransactionPage = Schemas['TransactionPage'];

/** An RFC 9457 problem response, or a network failure. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly traceId?: string,
  ) {
    super(message);
  }
}

async function call<T>(userId: string, path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { ...init, headers: { 'x-user-id': userId } });
  } catch {
    throw new ApiError('Could not reach the API. Is it running?');
  }
  if (res.ok) return (await res.json()) as T;

  const problem = (await res.json().catch(() => null)) as
    | { title?: string; detail?: string; traceId?: string }
    | null;
  const traceId = problem?.traceId ?? res.headers.get('x-request-id') ?? undefined;
  // The Vite proxy answers 500/502/504 with no problem body when the backend is down.
  const message = problem?.detail ?? problem?.title ?? `Request failed (${res.status}). Is the API running?`;
  throw new ApiError(message, res.status, traceId);
}

export const api = {
  listCards: (userId: string) => call<CardList>(userId, '/cards'),

  listTransactions: (userId: string, cardId: string, limit: number, cursor?: string) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (cursor) q.set('cursor', cursor);
    return call<TransactionPage>(userId, `/cards/${cardId}/transactions?${q}`);
  },

  activateCard: (userId: string, cardId: string) =>
    call<Card>(userId, `/cards/${cardId}/activate`, { method: 'POST' }),
};
