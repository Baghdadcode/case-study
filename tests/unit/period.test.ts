import { describe, expect, it } from 'vitest';
import { stockholmDate, stockholmMonth } from '../../src/cards/period.js';

describe('stockholmMonth', () => {
  it('returns the calendar month with an inclusive end and an exclusive next start', () => {
    expect(stockholmMonth(new Date('2026-11-15T12:00:00Z'))).toEqual({
      start: '2026-11-01',
      end: '2026-11-30',
      nextStart: '2026-12-01',
    });
  });

  it('uses Stockholm time, not UTC, at the month boundary (winter, UTC+1)', () => {
    // 22:59:59 UTC = 23:59:59 in Stockholm: still November.
    expect(stockholmMonth(new Date('2026-11-30T22:59:59Z')).start).toBe('2026-11-01');
    // 23:00 UTC = midnight in Stockholm: already December, though UTC still says 30 November.
    expect(stockholmMonth(new Date('2026-11-30T23:00:00Z'))).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
      nextStart: '2027-01-01',
    });
  });

  it('handles summer time (UTC+2)', () => {
    expect(stockholmMonth(new Date('2026-06-30T21:59:59Z')).start).toBe('2026-06-01');
    expect(stockholmMonth(new Date('2026-06-30T22:00:00Z')).start).toBe('2026-07-01');
  });

  it('rolls over the year', () => {
    expect(stockholmMonth(new Date('2026-12-31T23:00:00Z'))).toEqual({
      start: '2027-01-01',
      end: '2027-01-31',
      nextStart: '2027-02-01',
    });
  });

  it('knows February in leap and non-leap years', () => {
    expect(stockholmMonth(new Date('2028-02-10T12:00:00Z')).end).toBe('2028-02-29');
    expect(stockholmMonth(new Date('2027-02-10T12:00:00Z')).end).toBe('2027-02-28');
  });
});

describe('stockholmDate', () => {
  it('turns over at midnight Stockholm time, not UTC', () => {
    expect(stockholmDate(new Date('2026-12-14T22:59:59Z'))).toBe('2026-12-14'); // 23:59:59 in Stockholm
    expect(stockholmDate(new Date('2026-12-14T23:00:00Z'))).toBe('2026-12-15');
  });

  it('follows summer time (UTC+2)', () => {
    expect(stockholmDate(new Date('2026-07-14T21:59:59Z'))).toBe('2026-07-14');
    expect(stockholmDate(new Date('2026-07-14T22:00:00Z'))).toBe('2026-07-15');
  });
});
