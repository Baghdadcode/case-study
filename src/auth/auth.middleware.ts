import type { Request, RequestHandler } from 'express';
import { UnauthorizedError } from '../shared/errors.js';
import { usersRepository } from './users.repository.js';
import { Uuid } from '../shared/common.schemas.js';

export interface AuthUser {
  id: string;
}

// Adds `user` to Express's Request type (Express's documented extension point).
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the augmentation Express documents
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// MOCK authentication for the case study: the x-user-id header holds a user's UUID.
// Only this function knows that. In production it would verify a JWT (e.g. Cognito)
// and resolve the user from its subject claim; routes only ever see req.user.
// Missing, malformed and unknown users all get the same 401 with no explanation.
export const authenticate: RequestHandler = async (req, _res, next) => {
  const parsed = Uuid.safeParse(req.get('x-user-id'));
  if (!parsed.success) throw new UnauthorizedError();
  if (!(await usersRepository.exists(parsed.data))) throw new UnauthorizedError();
  req.user = { id: parsed.data };
  next();
};

// For route handlers: the authenticated user, or 401 if authenticate() somehow didn't run.
export function requireUser(req: Request): AuthUser {
  if (!req.user) throw new UnauthorizedError();
  return req.user;
}
