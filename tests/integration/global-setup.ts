import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

// Runs once before the integration tests: (re)creates a separate test database next to the
// dev database and applies db/init.sql. Each test file then loads the seed itself
// (tests/helpers/db.ts), so files never depend on each other's leftovers.
//
// The test DB URL comes from TEST_DATABASE_URL, or else from DATABASE_URL in .env with the
// database name suffixed by "_test" (cards -> cards_test). The dev data is never touched.

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
  }
}

export default async function setup(project: TestProject): Promise<void> {
  const testUrl = resolveTestDatabaseUrl();
  const dbName = new URL(testUrl).pathname.slice(1);
  // We are about to DROP this database. Refuse anything that doesn't look like a test DB.
  if (!/^[a-z0-9_]+_test$/.test(dbName)) {
    throw new Error(`Refusing to reset "${dbName}": the test database name must end in _test.`);
  }

  // Connect to the server's default "postgres" database to drop and create the test DB.
  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `Cannot reach Postgres for the integration tests (${(err as Error).message}). ` +
        'Start it with: docker compose up -d db',
      { cause: err },
    );
  }
  try {
    // dbName is validated above; identifiers can't be query parameters.
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${dbName}`);
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: testUrl });
  await client.connect();
  try {
    await client.query(readFileSync('db/init.sql', 'utf8'));
  } finally {
    await client.end();
  }

  project.provide('testDatabaseUrl', testUrl);
}

function resolveTestDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('Set TEST_DATABASE_URL, or DATABASE_URL in .env (see .env.example).');
  const url = new URL(base);
  url.pathname = `${url.pathname.slice(1)}_test`;
  return url.toString();
}
