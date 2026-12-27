import type { MessageRole, ProviderName, ToolType, UserRole } from '../../config/constants.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: string[];
}

export interface JSONSchemaObject {
  type?: string;
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean | Record<string, unknown>;
  description?: string;
  [key: string]: unknown;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  rawArguments?: string;
}

export interface ToolDefinition {
  id: string;
  name: string;
  description: string;
  inputSchema: JSONSchemaObject;
  type: ToolType;
  enabled: boolean;
  configuration?: Record<string, unknown>;
  permissions?: string[];
  mcpServerId?: string;
  sourceName?: string;
}

export interface ToolExecutionContext {
  user: AuthenticatedUser;
  conversationId?: string;
  requestId?: string;
  signal?: AbortSignal;
  timeoutMs: number;
  configuration?: Record<string, unknown>;
}

export interface ToolExecutionResult {
  toolCallId: string;
  toolName: string;
  success: boolean;
  content: string;
  data?: unknown;
  error?: string;
  durationMs: number;
}

export interface ChatMessageInput {
  role: MessageRole;
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  name?: string;
}

export interface ModelParameters {
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stopSequences?: string[];
  [key: string]: unknown;
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ProviderModelInfo {
  id: string;
  name: string;
  supportsTools: boolean;
  supportsStreaming: boolean;
  contextWindow?: number;
}

export interface ProviderDescriptor {
  id: ProviderName;
  name: string;
  defaultModel: string;
  supportsTools: boolean;
  supportsStreaming: boolean;
  models: ProviderModelInfo[];
}

export interface StreamEvent {
  type:
    | 'meta'
    | 'text_delta'
    | 'tool_call_start'
    | 'tool_call_result'
    | 'done'
    | 'error';
  data: Record<string, unknown>;
}
