import { NotFoundError } from '../shared/errors.js';
import { type PageRequest, toPage } from './pagination.js';
import type { Transaction } from './transaction.model.js';
import { transactionsRepository } from './transactions.repository.js';
import type { TransactionDto, TransactionPageDto } from './transactions.schemas.js';

export async function listTransactions(userId: string, cardId: string, page: PageRequest): Promise<TransactionPageDto> {
  // Unknown card and someone else's card get the same 404.
  const totalCount = await transactionsRepository.countForCard(userId, cardId);
  if (totalCount === null) throw new NotFoundError('Card not found.');

  const rows = await transactionsRepository.listForCard(userId, cardId, page.limit + 1, page.cursor);
  const { items, nextCursor } = toPage(rows, page.limit);
  
  return { items: items.map(toTransactionDto), totalCount, nextCursor };
}

function toTransactionDto(transaction: Transaction): TransactionDto {
  return {
    id: transaction.id,
    date: transaction.createdAt.toISOString(),
    merchant: transaction.merchantName,
    amount: { amount: transaction.amountMinor, currency: transaction.currency },
    status: transaction.status,
  };
}
