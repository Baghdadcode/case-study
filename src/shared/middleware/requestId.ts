import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

// Accept the caller's X-Request-Id only if it is short and plain (no spaces, quotes or
// newlines that could forge log lines); otherwise generate one. The ID is echoed in the
// response header, attached to every log line, and returned as `traceId` in errors.
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  const id = incoming !== undefined && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
};
