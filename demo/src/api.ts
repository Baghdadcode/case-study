// Types and calls for the Card API. Source of truth: ../docs/openapi.yaml

export type Money = { amount: number; currency: string };
export type CardStatus = 'INACTIVE' | 'ACTIVE' | 'FROZEN' | 'BLOCKED';

export type Card = {
  id: string;
  name: string;
  companyId: string;
  maskedNumber: string;
  status: CardStatus;
  spend: { limit: Money; spent: Money; remaining: Money; periodStart: string; periodEnd: string };
  nextInvoice: { amount: Money; dueDate: string; status: 'DUE' | 'OVERDUE' } | null;
};

export type Transaction = {
  id: string;
  date: string;
  merchant: string;
  amount: Money;
  status: 'PENDING' | 'SETTLED' | 'DECLINED' | 'REFUNDED';
};

export type TransactionPage = { items: Transaction[]; totalCount: number; nextCursor: string | null };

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
  listCards: (userId: string) => call<{ items: Card[] }>(userId, '/cards'),

  listTransactions: (userId: string, cardId: string, limit: number, cursor?: string) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (cursor) q.set('cursor', cursor);
    return call<TransactionPage>(userId, `/cards/${cardId}/transactions?${q}`);
  },

  activateCard: (userId: string, cardId: string) =>
    call<Card>(userId, `/cards/${cardId}/activate`, { method: 'POST' }),
};
