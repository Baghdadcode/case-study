import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, NotFoundError } from '../../src/shared/errors.js';
import type { SpendPeriod } from '../../src/cards/period.js';
import type { AuditEntry } from '../../src/audit/audit.model.js';
import type { Card, CardStatus } from '../../src/cards/card.model.js';
import { auditRepository } from '../../src/audit/audit.repository.js';
import { cardsRepository } from '../../src/cards/cards.repository.js';
import { activateCard, listCards } from '../../src/cards/cards.service.js';

// The service's two use cases, tested through their public functions. Repository methods
// are replaced with in-memory versions (vi.spyOn), the clock is frozen with fake timers, and
// withTransaction just runs the callback, so no database is involved.
vi.mock(import('../../src/shared/db/db.js'), async (importOriginal) => ({
  ...(await importOriginal()),
  withTransaction: async (fn) => fn({} as never),
}));

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_USER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CARD = 'cad00000-0000-4000-8000-000000004821';
const MID_NOVEMBER = new Date('2026-11-15T12:00:00Z');

function card(overrides: Partial<Card> = {}): Card {
  return {
    id: CARD,
    companyId: 'c0000000-0000-4000-8000-00000000000a',
    companyName: 'Company AB',
    last4: '4821',
    status: 'INACTIVE',
    spendLimitMinor: 1_000_000,
    currency: 'SEK',
    spentMinor: 460_000,
    nextInvoice: { amountMinor: 312_000, currency: 'SEK', dueDate: '2026-12-15', status: 'DUE' },
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MID_NOVEMBER);
});
afterEach(() => {
  vi.useRealTimers();
});

// listCards with the repository returning the given card. Also returns the period the
// repository was asked for.
async function listOne(record: Card) {
  const listForUser = vi.spyOn(cardsRepository, 'listForUser').mockResolvedValue([record]);
  const [dto] = await listCards(USER);
  if (!dto) throw new Error('expected one card');
  const period = listForUser.mock.calls[0]?.[1] as SpendPeriod;
  return { dto, period };
}

describe('listCards', () => {
  it('maps a card to the API shape', async () => {
    const { dto } = await listOne(card());
    expect(dto).toEqual({
      id: CARD,
      name: 'Company AB',
      companyId: 'c0000000-0000-4000-8000-00000000000a',
      maskedNumber: '•••• 4821',
      status: 'INACTIVE',
      spend: {
        limit: { amount: 1_000_000, currency: 'SEK' },
        spent: { amount: 460_000, currency: 'SEK' },
        remaining: { amount: 540_000, currency: 'SEK' },
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
      },
      nextInvoice: { amount: { amount: 312_000, currency: 'SEK' }, dueDate: '2026-12-15', status: 'DUE' },
    });
  });

  it('remaining is the whole limit when nothing is spent', async () => {
    const { dto } = await listOne(card({ spentMinor: 0 }));
    expect(dto.spend.remaining.amount).toBe(1_000_000);
  });

  it('keeps the real overspend in spent but never lets remaining go below 0', async () => {
    const { dto } = await listOne(card({ spentMinor: 1_250_000 }));
    expect(dto.spend.spent.amount).toBe(1_250_000);
    expect(dto.spend.remaining.amount).toBe(0);
  });

  it('returns nextInvoice null when nothing is due', async () => {
    const { dto } = await listOne(card({ nextInvoice: null }));
    expect(dto.nextInvoice).toBeNull();
  });

  it('passes the invoice status through', async () => {
    const overdue = { amountMinor: 312_000, currency: 'SEK', dueDate: '2026-11-10', status: 'OVERDUE' as const };
    const { dto } = await listOne(card({ nextInvoice: overdue }));
    expect(dto.nextInvoice?.status).toBe('OVERDUE');
  });

  it("asks the repository with today's Stockholm date, from the same clock read as the period", async () => {
    vi.setSystemTime(new Date('2026-11-30T23:30:00Z')); // already 1 December in Stockholm
    const listForUser = vi.spyOn(cardsRepository, 'listForUser').mockResolvedValue([card()]);
    await listCards(USER);
    expect(listForUser.mock.calls[0]?.[2]).toBe('2026-12-01');
  });

  it('uses the current Stockholm month', async () => {
    // 23:30 UTC on 30 November is already December in Stockholm.
    vi.setSystemTime(new Date('2026-11-30T23:30:00Z'));
    const { dto, period } = await listOne(card());
    expect(period).toEqual({ start: '2026-12-01', end: '2026-12-31', nextStart: '2027-01-01' });
    expect(dto.spend.periodStart).toBe('2026-12-01');
  });
});

describe('activateCard', () => {
  // In-memory stand-ins for the repository methods: one card, owned by USER.
  let status: CardStatus;
  let audit: AuditEntry[];

  beforeEach(() => {
    status = 'INACTIVE';
    audit = [];
    const owns = (userId: string, cardId: string): boolean => userId === USER && cardId === CARD;
    vi.spyOn(cardsRepository, 'activateIfInactive').mockImplementation(async (userId, cardId) => {
      if (!owns(userId, cardId) || status !== 'INACTIVE') return false;
      status = 'ACTIVE';
      return true;
    });
    vi.spyOn(cardsRepository, 'findForUser').mockImplementation(async (userId, cardId) =>
      owns(userId, cardId) ? card({ status }) : null,
    );
    vi.spyOn(auditRepository, 'record').mockImplementation(async (entry) => {
      audit.push(entry);
    });
  });

  it('activates an INACTIVE card and writes one audit entry', async () => {
    const dto = await activateCard(USER, CARD);
    expect(dto.status).toBe('ACTIVE');
    expect(audit).toEqual([{ userId: USER, action: 'CARD_ACTIVATED', entityType: 'card', entityId: CARD }]);
  });

  it('is idempotent: an already ACTIVE card returns 200 data and writes no new audit entry', async () => {
    await activateCard(USER, CARD);
    const again = await activateCard(USER, CARD);
    expect(again.status).toBe('ACTIVE');
    expect(audit).toHaveLength(1);
  });

  it.each(['FROZEN', 'BLOCKED'] as const)('refuses a %s card with a 409 and writes nothing', async (blocked) => {
    status = blocked;
    const error = await activateCard(USER, CARD).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ status: 409, detail: `Card is ${blocked} and cannot be activated.` });
    expect(status).toBe(blocked);
    expect(audit).toHaveLength(0);
  });

  it('gives 404 for a card that does not exist', async () => {
    await expect(activateCard(USER, 'cad00000-0000-4000-8000-000000009999')).rejects.toBeInstanceOf(NotFoundError);
  });

  it("gives the same 404 for someone else's card and leaves it untouched", async () => {
    await expect(activateCard(OTHER_USER, CARD)).rejects.toBeInstanceOf(NotFoundError);
    expect(status).toBe('INACTIVE');
    expect(audit).toHaveLength(0);
  });
});
