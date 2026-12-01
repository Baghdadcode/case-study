import type { ErrorRequestHandler, RequestHandler } from 'express';
import {
  AppError,
  type FieldError,
  InternalServerError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.js';

// RFC 9457 Problem Details, exactly the shape of the Problem schema in docs/openapi.yaml.
interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  traceId: string;
  errors?: FieldError[];
}

// Any request that matched no route.
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new NotFoundError('Route not found.'));
};

// The single place errors become HTTP responses. Known AppErrors are returned as-is;
// anything else (a bug, a DB error) becomes a bare 500 so no stack trace, SQL or
// internal message ever reaches the client. The full error is logged server-side.
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const appError = toAppError(err);
  if (appError.status >= 500) {
    // pino-http includes res.err (with stack) in its request-completed log line.
    res.err = err instanceof Error ? err : new Error(String(err));
  }

  const problem: Problem = {
    type: `/problems/${appError.type}`,
    title: appError.title,
    status: appError.status,
    // Always a string: set by the requestId middleware (pino-http types it more loosely).
    traceId: req.id as string,
  };
  if (appError.detail !== undefined) problem.detail = appError.detail;
  if (appError instanceof ValidationError) problem.errors = appError.errors;

  res.status(appError.status).type('application/problem+json').json(problem);
};

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  // Errors from express.json() (body-parser) carry a `type` and a 4xx `status`.
  if (isBodyParserError(err)) {
    if (err.type === 'entity.too.large') return new PayloadTooLargeError();
    return new ValidationError([{ location: 'body', path: '', message: 'Body is not valid JSON.' }]);
  }
  return new InternalServerError();
}

function isBodyParserError(err: unknown): err is { type: string; status: number } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    typeof err.type === 'string' &&
    'status' in err &&
    typeof err.status === 'number' &&
    err.status >= 400 &&
    err.status < 500
  );
}
