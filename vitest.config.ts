import { defineConfig } from 'vitest/config';

// Two projects:
//  - unit:        pure logic and the HTTP layer; repository methods are replaced with
//                 vi.spyOn, so no database is needed. DATABASE_URL is a placeholder that is
//                 never connected to (the pool only connects on its first query).
//  - integration: the real app against a real Postgres test database (cards_test), which
//                 global-setup.ts creates from db/init.sql; setup-env.ts points the app's
//                 pool at it. Files run one at a time because they share that database.
export default defineConfig({
  test: {
    restoreMocks: true, // every vi.spyOn is undone after each test
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
          env: {
            DATABASE_URL: 'postgres://unit:unit@127.0.0.1:1/not_used_by_unit_tests',
            LOG_LEVEL: 'silent',
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          env: { LOG_LEVEL: 'silent' },
          globalSetup: ['tests/integration/global-setup.ts'],
          setupFiles: ['tests/integration/setup-env.ts'],
          fileParallelism: false,
          testTimeout: 15_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
