import type { ProviderName } from '../../../config/constants.js';
import type {
  ChatMessageInput,
  ModelParameters,
  ProviderDescriptor,
  ProviderModelInfo,
  TokenUsage,
  ToolCall,
  ToolDefinition,
} from '../../../common/types/index.js';

export interface ProviderRequest {
  apiKey: string;
  model: string;
  messages: ChatMessageInput[];
  systemPrompt?: string;
  tools?: ToolDefinition[];
  parameters?: ModelParameters;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ProviderResponse {
  content: string;
  toolCalls: ToolCall[];
  finishReason?: string;
  usage?: TokenUsage;
  model: string;
  provider: ProviderName;
  raw?: unknown;
}

export type ProviderStreamChunk =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; toolCall: ToolCall }
  | { type: 'done'; response: ProviderResponse };

export interface AIProvider {
  readonly name: ProviderName;
  readonly displayName: string;
  readonly defaultModel: string;

  supportsTools(): boolean;
  supportsStreaming(): boolean;
  getAvailableModels(): ProviderModelInfo[];
  getDescriptor(): ProviderDescriptor;

  generateResponse(request: ProviderRequest): Promise<ProviderResponse>;
  streamResponse(request: ProviderRequest): AsyncGenerator<ProviderStreamChunk, void, unknown>;
}
