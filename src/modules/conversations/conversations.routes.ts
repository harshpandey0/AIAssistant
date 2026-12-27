import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import type { ConversationsController } from './conversations.controller.js';
import {
  conversationIdParamSchema,
  paginationQuerySchema,
  updateConversationSchema,
} from './conversations.schemas.js';

export function createConversationsRoutes(controller: ConversationsController): Router {
  const router = Router();
  router.use(authenticate);

  router.get('/', validate({ query: paginationQuerySchema }), controller.list);
  router.get('/:id', validate({ params: conversationIdParamSchema }), controller.getById);
  router.get(
    '/:id/messages',
    validate({ params: conversationIdParamSchema, query: paginationQuerySchema }),
    controller.getMessages,
  );
  router.patch(
    '/:id',
    validate({ params: conversationIdParamSchema, body: updateConversationSchema }),
    controller.update,
  );
  router.delete('/:id', validate({ params: conversationIdParamSchema }), controller.remove);

  return router;
}
