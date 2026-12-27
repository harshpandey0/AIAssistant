import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import type { ToolsController } from './tools.controller.js';
import {
  listToolsQuerySchema,
  registerToolSchema,
  toggleToolSchema,
  toolIdParamSchema,
  updateToolSchema,
} from './tools.schemas.js';

export function createToolsRoutes(controller: ToolsController): Router {
  const router = Router();
  router.use(authenticate);

  router.get('/', validate({ query: listToolsQuerySchema }), controller.list);
  router.get('/:id', validate({ params: toolIdParamSchema }), controller.getById);
  router.post('/', validate({ body: registerToolSchema }), controller.register);
  router.patch('/:id', validate({ params: toolIdParamSchema, body: updateToolSchema }), controller.update);
  router.patch('/:id/toggle', validate({ params: toolIdParamSchema, body: toggleToolSchema }), controller.toggle);
  router.delete('/:id', validate({ params: toolIdParamSchema }), controller.unregister);

  return router;
}
