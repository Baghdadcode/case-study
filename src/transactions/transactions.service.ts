import { NotFoundError } from '../shared/errors.js';
import { encodeCursor } from './pagination.js';
import type { ListTransactionsInput, Transaction } from './transaction.model.js';
import { transactionsRepository } from './transactions.repository.js';
import type { TransactionDto, TransactionPageDto } from './transactions.schemas.js';

// GET /cards/:cardId/transactions: one page, newest first, plus the total for "N more items".
export async function listTransactions({
  userId,
  cardId,
  limit,
  cursor,
}: ListTransactionsInput): Promise<TransactionPageDto> {
  // 1. Access check + total. Unknown card and someone else's card are the same 404.
  const totalCount = await transactionsRepository.countForCard(userId, cardId);
  if (totalCount === null) throw new NotFoundError('Card not found.');

  // 2. Fetch one row more than asked for: if it exists, there is a next page.
  const rows = await transactionsRepository.listForCard(userId, cardId, limit + 1, cursor);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > limit && last ? encodeCursor({ createdAt: last.cursorCreatedAt, id: last.id }) : null;

  return { items: page.map(toTransactionDto), totalCount, nextCursor };
}

function toTransactionDto(tx: Transaction): TransactionDto {
  return {
    id: tx.id,
    date: tx.createdAt.toISOString(),
    merchant: tx.merchantName,
    amount: { amount: tx.amountMinor, currency: tx.currency },
    status: tx.status,
  };
}
