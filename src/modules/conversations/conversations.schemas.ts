import { z } from 'zod';
import { SUPPORTED_PROVIDERS } from '../../config/constants.js';

export const conversationIdParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid conversation ID'),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const modelParametersSchema = z
  .object({
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().min(1).max(128000).optional(),
    topP: z.number().min(0).max(1).optional(),
    stopSequences: z.array(z.string().max(100)).max(10).optional(),
  })
  .passthrough();

export const updateConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    provider: z.enum(SUPPORTED_PROVIDERS).optional(),
    model: z.string().trim().min(1).max(120).optional(),
    systemPrompt: z.string().max(16000).optional(),
    enabledTools: z.array(z.string().trim().min(1).max(120)).optional(),
    modelParameters: modelParametersSchema.optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update the conversation',
  });
