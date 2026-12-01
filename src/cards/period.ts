// The spend period is the calendar month in Europe/Stockholm time.
// Example: 2026-11-30T23:30:00Z is already 1 December in Stockholm (UTC+1), so it belongs to
// December's period. All values are calendar dates (YYYY-MM-DD); the SQL turns them into
// exact instants with `AT TIME ZONE 'Europe/Stockholm'`, which also handles summer time.

export const SPEND_TIME_ZONE = 'Europe/Stockholm';

export interface SpendPeriod {
  start: string; // first day of the month (inclusive)
  end: string; // last day of the month (inclusive), what the API returns as periodEnd
  nextStart: string; // first day of next month (exclusive upper bound for queries)
}

const yearMonthInStockholm = new Intl.DateTimeFormat('en-CA', {
  timeZone: SPEND_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
});

export function stockholmMonth(now: Date): SpendPeriod {
  const parts = yearMonthInStockholm.formatToParts(now);
  const year = Number(partValue(parts, 'year'));
  const month = Number(partValue(parts, 'month')); // 1-12

  // Day 0 of the next month is the last day of this month.
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const [nextYear, nextMonth] = month === 12 ? [year + 1, 1] : [year, month + 1];

  return {
    start: isoDate(year, month, 1),
    end: isoDate(year, month, lastDay),
    nextStart: isoDate(nextYear, nextMonth, 1),
  };
}

const dateInStockholm = new Intl.DateTimeFormat('en-CA', {
  timeZone: SPEND_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's calendar date in Stockholm (YYYY-MM-DD), e.g. to tell whether an invoice is overdue. */
export function stockholmDate(now: Date): string {
  const parts = dateInStockholm.formatToParts(now);
  return isoDate(Number(partValue(parts, 'year')), Number(partValue(parts, 'month')), Number(partValue(parts, 'day')));
}

function partValue(parts: Intl.DateTimeFormatPart[], type: 'year' | 'month' | 'day'): string {
  const part = parts.find((p) => p.type === type);
  if (!part) throw new Error(`Could not determine ${type} in ${SPEND_TIME_ZONE}`);
  return part.value;
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
