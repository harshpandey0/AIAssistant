import { z } from 'zod';
import { MCP_TRANSPORTS } from '../../config/constants.js';

export const mcpServerIdParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid MCP server ID'),
});

export const registerMCPServerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/, 'Server name must contain only letters, numbers, underscores, or hyphens'),
    description: z.string().trim().max(500).optional(),
    transport: z.enum(MCP_TRANSPORTS),
    command: z.string().trim().min(1).max(300).optional(),
    args: z.array(z.string().max(500)).max(50).optional(),
    cwd: z.string().trim().max(500).optional(),
    env: z.record(z.string(), z.string()).optional(),
    url: z.string().url().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    timeoutMs: z.number().int().min(500).max(120000).optional(),
    enabled: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.transport === 'stdio' && !data.command) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['command'],
        message: 'stdio transport requires "command"',
      });
    }
    if (data.transport === 'streamable-http' && !data.url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['url'],
        message: 'streamable-http transport requires "url"',
      });
    }
  });

export const toggleMCPServerSchema = z.object({
  enabled: z.boolean().optional(),
});
