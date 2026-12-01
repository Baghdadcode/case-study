import type { Money } from './api';

// Amounts arrive as integer minor units (öre). Show whole kronor when there are no öre.
function number(m: Money): string {
  const major = m.amount / 100;
  return new Intl.NumberFormat('sv-SE', {
    minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
}

const unit = (currency: string) => (currency === 'SEK' ? 'kr' : currency);

/** 540000 SEK -> "5 400 kr" */
export const money = (m: Money) => `${number(m)} ${unit(m.currency)}`;

/** remaining / limit -> "5 400/10 000 kr" (as in the design) */
export const moneyOf = (part: Money, whole: Money) => `${number(part)}/${number(whole)} ${unit(whole.currency)}`;

/** "2026-12-15" -> "15 dec" */
export const shortDate = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Stockholm' }).format(
    new Date(date.length === 10 ? `${date}T12:00:00Z` : date),
  );
