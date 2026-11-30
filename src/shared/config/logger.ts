import { type DestinationStream, pino, type Logger } from 'pino';
import { type Env, env } from './env.js';

// Structured JSON logs (one line per event), ready for CloudWatch or any log shipper.
// Redaction runs inside pino, so these values never reach stdout, whatever logs them.
export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers["x-user-id"]', // the mock auth header is a credential: treat it like a token
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

// destination defaults to stdout; tests pass a stream to check what actually gets written.
export function createLogger(env: Pick<Env, 'LOG_LEVEL'>, destination?: DestinationStream): Logger {
  const options = {
    level: env.LOG_LEVEL,
    base: { service: 'card-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
  };
  return destination ? pino(options, destination) : pino(options);
}

// The app's logger. createLogger stays exported so a test can capture output in a stream.
export const logger: Logger = createLogger(env);
