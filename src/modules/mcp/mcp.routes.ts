import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import type { MCPController } from './mcp.controller.js';
import {
  mcpServerIdParamSchema,
  registerMCPServerSchema,
  toggleMCPServerSchema,
} from './mcp.schemas.js';

export function createMCPRoutes(controller: MCPController): Router {
  const router = Router();
  router.use(authenticate);

  router.get('/servers', controller.listServers);
  router.post('/servers', validate({ body: registerMCPServerSchema }), controller.registerServer);
  router.post('/servers/:id/connect', validate({ params: mcpServerIdParamSchema }), controller.connectServer);
  router.post('/servers/:id/disconnect', validate({ params: mcpServerIdParamSchema }), controller.disconnectServer);
  router.get('/servers/:id/tools', validate({ params: mcpServerIdParamSchema }), controller.getServerTools);
  router.patch('/servers/:id/toggle', validate({ params: mcpServerIdParamSchema, body: toggleMCPServerSchema }), controller.toggleServer);
  router.delete('/servers/:id', validate({ params: mcpServerIdParamSchema }), controller.deleteServer);

  return router;
}
