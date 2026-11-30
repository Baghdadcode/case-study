import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { env } from './shared/config/env.js';
import { logger as appLogger } from './shared/config/logger.js';
import { pool } from './shared/db/db.js';
import { TooManyRequestsError } from './shared/errors.js';
import { authenticate } from './auth/auth.middleware.js';
import { errorHandler, notFoundHandler } from './shared/middleware/errorHandler.js';
import { noStore } from './shared/middleware/noStore.js';
import { requestId } from './shared/middleware/requestId.js';
import { cardsRouter } from './cards/cards.routes.js';
import { transactionsRouter } from './transactions/transactions.routes.js';

// Settings a test may override. Everything else (database, repositories) is imported.
export interface AppOptions {
  logger?: Logger;
  trustProxy?: number;
  rateLimitPerMinute?: number;
}

// Builds the Express app without starting it, so tests (supertest) and a future
// Lambda adapter can use the same app as server.ts. Options default to the env config.
export function createApp(options: AppOptions = {}): Express {
  const logger = options.logger ?? appLogger;
  const trustProxy = options.trustProxy ?? env.TRUST_PROXY;
  const rateLimitPerMinute = options.rateLimitPerMinute ?? env.RATE_LIMIT_PER_MINUTE;

  const app = express();
  app.disable('x-powered-by');
  // How many proxy hops to trust for req.ip (used by the rate limiter). 0 = none.
  app.set('trust proxy', trustProxy > 0 ? trustProxy : false);

  // Order matters: the request ID comes first so every log line and error has it.
  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      // The Docker healthcheck calls /health every few seconds; don't flood the logs.
      autoLogging: { ignore: (req) => req.url === '/health' },
    }),
  );
  app.use(helmet());
  app.use(noStore);

  // Liveness + DB check for the Docker healthcheck. Outside /api/v1: no auth, no rate limit.
  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  const api = express.Router();
  // 1. Rate limit per client IP, before any DB work (auth does a lookup).
  api.use(
    rateLimit({
      windowMs: 60_000,
      limit: rateLimitPerMinute,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, _res, next) => next(new TooManyRequestsError()),
    }),
  );
  // 2. Authenticate. Unauthenticated callers get 401 for every path, even unknown ones,
  //    so they can't discover which routes exist.
  api.use(authenticate);
  // 3. Only now parse bodies, and only small JSON ones.
  api.use(express.json({ limit: '10kb' }));
  api.use('/cards/:cardId/transactions', transactionsRouter());
  api.use('/cards', cardsRouter());

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
