import { Router } from 'express';
import { requireUser } from '../auth/auth.middleware.js';
import { validate } from '../shared/middleware/validate.js';
import { CardListSchema, CardSchema } from './cards.schemas.js';
import { CardIdParams } from '../shared/common.schemas.js';
import { activateCard, listCards } from './cards.service.js';

// Thin routes: validate input, call the service, shape and send the response.
export function cardsRouter(): Router {
  const router = Router();

  // GET /api/v1/cards (no params, no query: any query parameter is a 400)
  router.get(
    '/',
    validate({}, async (_input, req, res) => {
      const user = requireUser(req);
      const items = await listCards(user.id);
      res.json(CardListSchema.parse({ items }));
    }),
  );

  // POST /api/v1/cards/:cardId/activate (no body: only none or {} is accepted)
  router.post(
    '/:cardId/activate',
    validate({ params: CardIdParams }, async ({ params }, req, res) => {
      const user = requireUser(req);
      const card = await activateCard(user.id, params.cardId);
      res.status(200).json(CardSchema.parse(card));
    }),
  );

  return router;
}
