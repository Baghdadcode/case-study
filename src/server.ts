import { createApp } from './app.js';
import { env } from './shared/config/env.js';
import { logger } from './shared/config/logger.js';
import { pool } from './shared/db/db.js';

// Importing config/env.js validates the environment (the process exits on a bad value),
// so by now config, logger and the database pool are ready.
const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API listening');
});

// Graceful shutdown: stop accepting connections, let in-flight requests finish,
// then close the DB pool. Force-exit if it takes too long.
let shuttingDown = false;
function shutdown(reason: string, exitCode: number): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ reason }, 'Shutting down');

  const forceExit = setTimeout(() => {
    logger.error('Shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close((closeErr) => {
    pool
      .end()
      .catch((poolErr: unknown) => logger.error({ err: poolErr }, 'Error closing DB pool'))
      .finally(() => process.exit(closeErr ? 1 : exitCode));
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM', 0));
process.on('SIGINT', () => shutdown('SIGINT', 0));

// A bug outside a request (Express 5 already catches errors inside handlers).
// The process state is unknown, so log it and shut down; the orchestrator restarts us.
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});
