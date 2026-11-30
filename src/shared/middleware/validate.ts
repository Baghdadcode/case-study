import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { type FieldError, ValidationError } from '../errors.js';

// Wraps a route handler: validates path params, query and body with Zod *before* the
// handler runs, and passes the parsed, typed values in. Any invalid part gives one 400
// listing every problem. (Express 5 makes req.query read-only, so instead of overwriting
// req.* the parsed values are handed to the handler.)
//
// Strict by default: a route that declares no query schema rejects any query parameter,
// and one that declares no body schema rejects any body other than none or `{}`.

const NoParams = z.object({});
const NoQuery = z.strictObject({});
const NoBody = z.union([z.undefined(), z.strictObject({})]);

interface Schemas<P, Q, B> {
  params?: z.ZodType<P>;
  query?: z.ZodType<Q>;
  body?: z.ZodType<B>;
}

interface Input<P, Q, B> {
  params: P;
  query: Q;
  body: B;
}

type Handler<P, Q, B> = (input: Input<P, Q, B>, req: Request, res: Response) => Promise<void> | void;

export function validate<P = Record<string, never>, Q = Record<string, never>, B = undefined>(
  schemas: Schemas<P, Q, B>,
  handler: Handler<P, Q, B>,
): RequestHandler {
  return async (req, res) => {
    const errors: FieldError[] = [];
    const params = parsePart(schemas.params ?? NoParams, req.params, 'path', errors);
    const query = parsePart(schemas.query ?? NoQuery, req.query, 'query', errors);
    const body = parsePart(schemas.body ?? NoBody, req.body, 'body', errors);
    if (errors.length > 0) throw new ValidationError(errors);
    await handler({ params, query, body } as Input<P, Q, B>, req, res);
  };
}

function parsePart(
  schema: z.ZodType,
  value: unknown,
  location: FieldError['location'],
  errors: FieldError[],
): unknown {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    const base = issue.path.map(String);
    if (issue.code === 'unrecognized_keys') {
      // One entry per unexpected key, so the client sees exactly which field to remove.
      for (const key of issue.keys) {
        errors.push({ location, path: [...base, key].join('.'), message: 'Unknown field.' });
      }
    } else {
      errors.push({ location, path: base.join('.'), message: issue.message });
    }
  }
  return undefined;
}
