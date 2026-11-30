// Errors the application throws on purpose. Each maps to one RFC 9457 Problem Details
// response (see shared/middleware/errorHandler.ts and the Problem schema in docs/openapi.yaml).
// Their `detail` is written for the client, so it must never contain internal information.

export type ProblemType =
  | 'validation-error'
  | 'unauthorized'
  | 'not-found'
  | 'conflict'
  | 'payload-too-large'
  | 'rate-limited'
  | 'internal-error';

export interface FieldError {
  location: 'path' | 'query' | 'body' | 'header';
  path: string;
  message: string;
}

export class AppError extends Error {
  readonly status: number;
  readonly type: ProblemType;
  readonly title: string;
  readonly detail: string | undefined;

  constructor(status: number, type: ProblemType, title: string, detail?: string) {
    super(detail ?? title);
    this.name = new.target.name;
    this.status = status;
    this.type = type;
    this.title = title;
    this.detail = detail;
  }
}

export class ValidationError extends AppError {
  readonly errors: FieldError[];

  constructor(errors: FieldError[], detail = 'The request is invalid.') {
    super(400, 'validation-error', 'Bad Request', detail);
    this.errors = errors;
  }
}

// Deliberately no detail: don't tell a caller *why* their credentials were rejected.
export class UnauthorizedError extends AppError {
  constructor() {
    super(401, 'unauthorized', 'Unauthorized');
  }
}

// Used both for "doesn't exist" and "not yours", so the two can't be told apart.
export class NotFoundError extends AppError {
  constructor(detail = 'Resource not found.') {
    super(404, 'not-found', 'Not Found', detail);
  }
}

export class ConflictError extends AppError {
  constructor(detail: string) {
    super(409, 'conflict', 'Conflict', detail);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor() {
    super(413, 'payload-too-large', 'Payload Too Large', 'The request body is too large.');
  }
}

export class TooManyRequestsError extends AppError {
  constructor() {
    super(429, 'rate-limited', 'Too Many Requests', 'Too many requests. Try again later.');
  }
}

export class InternalServerError extends AppError {
  constructor() {
    super(500, 'internal-error', 'Internal Server Error');
  }
}
