import { z } from 'zod';
import { SUPPORTED_PROVIDERS } from '../../config/constants.js';
import { modelParametersSchema } from '../conversations/conversations.schemas.js';

export const chatRequestSchema = z.object({
  conversationId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid conversation ID')
    .optional(),
  message: z.string().trim().min(1, 'Message cannot be empty').max(32000),
  provider: z.enum(SUPPORTED_PROVIDERS).optional(),
  model: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  systemPrompt: z.string().max(16000).optional(),
  enabledTools: z.array(z.string().trim().min(1).max(120)).optional(),
  useTools: z.boolean().optional().default(true),
  maxToolIterations: z.number().int().min(1).max(20).optional(),
  parameters: modelParametersSchema.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type ChatRequestInput = z.infer<typeof chatRequestSchema>;
