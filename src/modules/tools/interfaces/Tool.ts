import type {
  JSONSchemaObject,
  ToolDefinition,
  ToolExecutionContext,
} from '../../../common/types/index.js';
import type { ToolType } from '../../../config/constants.js';

export interface ToolExecutionOutput {
  content: string;
  data?: unknown;
}

export type ToolExecutor = (
  args: Record<string, unknown>,
  context: ToolExecutionContext,
) => Promise<ToolExecutionOutput>;

export interface RegisteredTool {
  id: string;
  name: string;
  description: string;
  inputSchema: JSONSchemaObject;
  type: ToolType;
  enabled: boolean;
  configuration: Record<string, unknown>;
  permissions: string[];
  mcpServerId?: string;
  sourceName?: string;
  createdAt: Date;
  updatedAt: Date;
  execute: ToolExecutor;
}

export interface ToolModule {
  name: string;
  description: string;
  type: ToolType;
  inputSchema: JSONSchemaObject;
  enabled?: boolean;
  configuration?: Record<string, unknown>;
  permissions?: string[];
  mcpServerId?: string;
  sourceName?: string;
  execute: ToolExecutor;
}

export function toToolDefinition(tool: RegisteredTool): ToolDefinition {
  return {
    id: tool.id,
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    type: tool.type,
    enabled: tool.enabled,
    configuration: tool.configuration,
    permissions: tool.permissions,
    mcpServerId: tool.mcpServerId,
    sourceName: tool.sourceName,
  };
}
