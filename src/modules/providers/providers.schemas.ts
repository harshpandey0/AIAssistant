import { z } from 'zod';
import { SUPPORTED_PROVIDERS } from '../../config/constants.js';

export const providerParamSchema = z.object({
  provider: z.enum(SUPPORTED_PROVIDERS),
});

export const configureProviderSchema = z.object({
  provider: z.enum(SUPPORTED_PROVIDERS),
  apiKey: z.string().trim().min(8, 'API key is too short').max(500),
  defaultModel: z.string().trim().min(1).max(120).optional(),
  enabled: z.boolean().optional().default(true),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
