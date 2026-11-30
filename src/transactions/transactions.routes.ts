import { Router } from 'express';
import { requireUser } from '../auth/auth.middleware.js';
import { validate } from '../shared/middleware/validate.js';
import { CardIdParams } from '../shared/common.schemas.js';
import { TransactionPageSchema, TransactionsQuery } from './transactions.schemas.js';
import { listTransactions } from './transactions.service.js';

// Mounted at /api/v1/cards/:cardId/transactions. mergeParams exposes :cardId from the mount path.
export function transactionsRouter(): Router {
  const router = Router({ mergeParams: true });

  // GET /api/v1/cards/:cardId/transactions?limit=20&cursor=...
  router.get(
    '/',
    validate({ params: CardIdParams, query: TransactionsQuery }, async ({ params, query }, req, res) => {
      const user = requireUser(req);
      const page = await listTransactions({
        userId: user.id,
        cardId: params.cardId,
        limit: query.limit,
        cursor: query.cursor,
      });
      res.json(TransactionPageSchema.parse(page));
    }),
  );

  return router;
}
