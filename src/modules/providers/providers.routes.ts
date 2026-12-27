import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import type { ProvidersController } from './providers.controller.js';
import { configureProviderSchema, providerParamSchema } from './providers.schemas.js';

export function createProvidersRoutes(controller: ProvidersController): Router {
  const router = Router();
  router.use(authenticate);

  router.get('/', controller.listProviders);
  router.post('/configure', validate({ body: configureProviderSchema }), controller.configure);
  router.get('/configurations', controller.listConfigurations);
  router.delete('/:provider', validate({ params: providerParamSchema }), controller.removeConfiguration);

  return router;
}
