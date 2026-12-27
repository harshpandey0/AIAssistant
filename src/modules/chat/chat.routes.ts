import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth.js';
import { chatRateLimiter } from '../../common/middleware/rateLimiter.js';
import { validate } from '../../common/middleware/validate.js';
import type { ChatController } from './chat.controller.js';
import { chatRequestSchema } from './chat.schemas.js';

export function createChatRoutes(controller: ChatController): Router {
  const router = Router();
  router.use(authenticate, chatRateLimiter);

  router.post('/', validate({ body: chatRequestSchema }), controller.chat);
  router.post('/stream', validate({ body: chatRequestSchema }), controller.stream);

  return router;
}
