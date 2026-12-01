import { withTransaction } from '../shared/db/db.js';
import { ConflictError, NotFoundError } from '../shared/errors.js';
import { type SpendPeriod, stockholmDate, stockholmMonth } from './period.js';
import type { Card, CardStatus } from './card.model.js';
import { auditRepository } from '../audit/audit.repository.js';
import { cardsRepository } from './cards.repository.js';
import type { CardDto } from './cards.schemas.js';

export async function listCards(userId: string): Promise<CardDto[]> {
  const now = new Date();
  const period = stockholmMonth(now);
  const cards = await cardsRepository.listForUser(userId, period, stockholmDate(now));
  return cards.map((card) => toCardDto(card, period));
}

export async function activateCard(userId: string, cardId: string): Promise<CardDto> {
  const now = new Date();
  const period = stockholmMonth(now);
  const today = stockholmDate(now);
  const card = await withTransaction(async (tx) => {
    const changed = await cardsRepository.activateIfInactive(userId, cardId, tx);
    // Read the card back to find out why nothing changed (not found, already active or blocked).
    const card = await cardsRepository.findForUser(userId, cardId, period, today, tx);
    if (!card) throw new NotFoundError('Card not found.');
    if (changed) {
      await auditRepository.record({ userId, action: 'CARD_ACTIVATED', entityType: 'card', entityId: card.id }, tx);
    } else {
      assertAlreadyActive(card.status);
    }
    return card;
  });
  return toCardDto(card, period);
}

function assertAlreadyActive(status: CardStatus): void {
  if (status !== 'ACTIVE') {
    throw new ConflictError(`Card is ${status} and cannot be activated.`);
  }
}

function remainingMinor(limitMinor: number, spentMinor: number): number {
  return Math.max(0, limitMinor - spentMinor);
}

function toCardDto(card: Card, period: SpendPeriod): CardDto {
  return {
    id: card.id,
    name: card.companyName,
    companyId: card.companyId,
    maskedNumber: `•••• ${card.last4}`,
    status: card.status,
    spend: {
      limit: { amount: card.spendLimitMinor, currency: card.currency },
      spent: { amount: card.spentMinor, currency: card.currency },
      remaining: { amount: remainingMinor(card.spendLimitMinor, card.spentMinor), currency: card.currency },
      periodStart: period.start,
      periodEnd: period.end,
    },
    nextInvoice: card.nextInvoice
      ? {
          amount: { amount: card.nextInvoice.amountMinor, currency: card.nextInvoice.currency },
          dueDate: card.nextInvoice.dueDate,
          status: card.nextInvoice.status,
        }
      : null,
  };
}
