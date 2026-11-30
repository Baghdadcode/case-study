import type { Express } from 'express';
import { pino } from 'pino';
import { type AppOptions, createApp } from '../../src/app.js';

export const silentLogger = pino({ level: 'silent' });

// Seeded demo data (db/seed.sql).
export const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const CARD_A = 'cad00000-0000-4000-8000-000000004821'; // Company AB, INACTIVE, 57 tx
export const CARD_B = 'cad00000-0000-4000-8000-000000001234'; // Other Company AB, ACTIVE, 3 tx
export const UNKNOWN_CARD = 'cad00000-0000-4000-8000-000000009999';
export const UNKNOWN_USER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

// The real app. The rate limit is raised so that tests paging through data don't trip it;
// tests for 429 pass their own low limit.
export function createTestApp(options: AppOptions = {}): Express {
  return createApp({ logger: silentLogger, rateLimitPerMinute: 10_000, ...options });
}
