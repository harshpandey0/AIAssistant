import { z } from 'zod';
import { TOOL_TYPES } from '../../config/constants.js';

export const toolIdParamSchema = z.object({
  id: z.string().trim().min(1).max(120),
});

export const listToolsQuerySchema = z.object({
  type: z.enum(TOOL_TYPES).optional(),
  enabled: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export const registerToolSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/, 'Tool name must contain only letters, numbers, underscores, or hyphens'),
  description: z.string().trim().min(1).max(2000),
  type: z.enum(['custom', 'http']).default('http'),
  inputSchema: z
    .object({
      type: z.string().optional().default('object'),
      properties: z.record(z.string(), z.unknown()).optional().default({}),
      required: z.array(z.string()).optional(),
      additionalProperties: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    })
    .passthrough(),
  enabled: z.boolean().optional().default(true),
  configuration: z.record(z.string(), z.unknown()).optional().default({}),
  permissions: z.array(z.string().trim().min(1)).optional().default(['tools:use']),
});

export const updateToolSchema = z
  .object({
    description: z.string().trim().min(1).max(2000).optional(),
    inputSchema: z.record(z.string(), z.unknown()).optional(),
    enabled: z.boolean().optional(),
    configuration: z.record(z.string(), z.unknown()).optional(),
    permissions: z.array(z.string().trim().min(1)).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const toggleToolSchema = z.object({
  enabled: z.boolean().optional(),
});
