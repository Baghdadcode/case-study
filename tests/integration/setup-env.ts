import { inject } from 'vitest';

// Runs before each integration test file is imported: points the app's database pool
// (src/shared/db/db.ts reads DATABASE_URL when first imported) at the test database.
process.env.DATABASE_URL = inject('testDatabaseUrl');
