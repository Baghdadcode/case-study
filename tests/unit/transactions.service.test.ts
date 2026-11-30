import { describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../src/shared/errors.js';
import { decodeCursor } from '../../src/transactions/pagination.js';
import type { Transaction } from '../../src/transactions/transaction.model.js';
import { transactionsRepository } from '../../src/transactions/transactions.repository.js';
import { listTransactions } from '../../src/transactions/transactions.service.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CARD = 'cad00000-0000-4000-8000-000000004821';

// Newest first, like the repository returns them.
function rows(count: number): Transaction[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `7a000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    createdAt: new Date(Date.UTC(2026, 10, 28, 12, 0, 0) - i * 60_000),
    cursorCreatedAt: `2026-11-28T11:${String(59 - i).padStart(2, '0')}:00.000001Z`, // µs text from Postgres
    merchantName: `Merchant ${i + 1}`,
    amountMinor: 1000 + i,
    currency: 'SEK',
    status: 'SETTLED' as const,
  }));
}

// Replace the repository methods with in-memory versions over the given rows.
function repositoryWith(totalCount: number | null, available: Transaction[]) {
  return {
    countForCard: vi.spyOn(transactionsRepository, 'countForCard').mockResolvedValue(totalCount),
    listForCard: vi
      .spyOn(transactionsRepository, 'listForCard')
      .mockImplementation(async (_u, _c, limit) => available.slice(0, limit)),
  };
}

describe('listTransactions', () => {
  it('fetches limit + 1 rows and returns a cursor pointing at the last item shown', async () => {
    const data = rows(5);
    const repo = repositoryWith(5, data);

    const page = await listTransactions({ userId: USER, cardId: CARD, limit: 3 });

    expect(repo.listForCard).toHaveBeenCalledWith(USER, CARD, 4, undefined);
    expect(page.items.map((t) => t.merchant)).toEqual(['Merchant 1', 'Merchant 2', 'Merchant 3']);
    expect(page.totalCount).toBe(5);
    expect(decodeCursor(page.nextCursor ?? '')).toEqual({ createdAt: data[2]?.cursorCreatedAt, id: data[2]?.id });
  });

  it('returns nextCursor null on the last page', async () => {
    repositoryWith(3, rows(3));
    const page = await listTransactions({ userId: USER, cardId: CARD, limit: 3 });
    expect(page.items).toHaveLength(3);
    expect(page.nextCursor).toBeNull();
  });

  it('maps rows to the API shape', async () => {
    repositoryWith(1, rows(1));
    const page = await listTransactions({ userId: USER, cardId: CARD, limit: 20 });
    expect(page.items[0]).toEqual({
      id: '7a000000-0000-4000-8000-000000000001',
      date: '2026-11-28T12:00:00.000Z',
      merchant: 'Merchant 1',
      amount: { amount: 1000, currency: 'SEK' },
      status: 'SETTLED',
    });
  });

  it('gives 404 when the card is unknown or not the user’s, without reading transactions', async () => {
    const repo = repositoryWith(null, rows(3));
    await expect(listTransactions({ userId: USER, cardId: CARD, limit: 3 })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(repo.listForCard).not.toHaveBeenCalled();
  });
});
