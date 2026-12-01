import { loadDatabaseUrlFromSecret } from './shared/config/databaseSecret.js';

// Runs before server.ts on AWS, via NODE_OPTIONS="--import=/app/dist/preload.js" (set in
// infra/template.yaml). It fills DATABASE_URL from Secrets Manager, so the password never sits in
// the function's configuration. Node waits for this top-level await before loading server.ts,
// whose config validates process.env on import.
//
// Anywhere DATABASE_URL is already set (Docker Compose, npm run dev, tests) it does nothing: ??=
// skips the right-hand side.
process.env.DATABASE_URL ??= await loadDatabaseUrlFromSecret();
