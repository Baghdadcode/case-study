import type { RequestHandler } from 'express';

// Financial data must never be stored by the app, a browser or a proxy cache.
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};
