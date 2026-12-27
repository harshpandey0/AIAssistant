import Anthropic from '@anthropic-ai/sdk';
import type {
  ContentBlockParam,
  MessageParam,
  Tool as AnthropicTool,
  ToolResultBlockParam,
} from '@anthropic-ai/sdk/resources/messages';
import type {
  AIProvider,
  ProviderRequest,
  ProviderResponse,
  ProviderStreamChunk,
} from '../interfaces/AIProvider.js';
import type {
  ChatMessageInput,
  ProviderDescriptor,
  ProviderModelInfo,
  ToolCall,
  ToolDefinition,
} from '../../../common/types/index.js';
import { ProviderError } from '../../../common/errors/AppError.js';
import { env } from '../../../config/env.js';

const CLAUDE_MODELS: ProviderModelInfo[] = [
  { id: 'claude-3-5-sonnet-latest', name: 'Claude 3.5 Sonnet', supportsTools: true, supportsStreaming: true, contextWindow: 200000 },
  { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku', supportsTools: true, supportsStreaming: true, contextWindow: 200000 },
  { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet', supportsTools: true, supportsStreaming: true, contextWindow: 200000 },
  { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', supportsTools: true, supportsStreaming: true, contextWindow: 200000 },
];

export type ClaudeClientFactory = (apiKey: string, timeoutMs: number) => Anthropic;

function safeParseJsonObject(raw: string): Record<string, unknown> {
  if (!raw || raw.trim() === '') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : { value: parsed };
  } catch {
    return { _raw: raw };
  }
}

export class ClaudeProvider implements AIProvider {
  public readonly name = 'claude' as const;
  public readonly displayName = 'Anthropic Claude';
  public readonly defaultModel: string;
  private readonly clientFactory: ClaudeClientFactory;

  constructor(
    defaultModel: string = env.ANTHROPIC_DEFAULT_MODEL,
    clientFactory?: ClaudeClientFactory,
  ) {
    this.defaultModel = defaultModel;
    this.clientFactory =
      clientFactory ??
      ((apiKey, timeoutMs) => new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 1 }));
  }

  supportsTools(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }

  getAvailableModels(): ProviderModelInfo[] {
    return CLAUDE_MODELS;
  }

  getDescriptor(): ProviderDescriptor {
    return {
      id: this.name,
      name: this.displayName,
      defaultModel: this.defaultModel,
      supportsTools: this.supportsTools(),
      supportsStreaming: this.supportsStreaming(),
      models: this.getAvailableModels(),
    };
  }

  public formatTools(tools: ToolDefinition[]): AnthropicTool[] {
    return tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: {
        type: 'object',
        properties: (tool.inputSchema.properties as Record<string, unknown>) ?? {},
        ...(tool.inputSchema.required ? { required: tool.inputSchema.required } : {}),
      },
    }));
  }

  public formatMessages(
    messages: ChatMessageInput[],
    initialSystemPrompt?: string,
  ): { messages: MessageParam[]; system?: string } {
    const systemParts: string[] = [];
    if (initialSystemPrompt?.trim()) {
      systemParts.push(initialSystemPrompt.trim());
    }

    const formatted: MessageParam[] = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        if (msg.content.trim()) systemParts.push(msg.content.trim());
        continue;
      }

      if (msg.role === 'user') {
        const last = formatted[formatted.length - 1];
        if (last && last.role === 'user' && Array.isArray(last.content)) {
          last.content.push({ type: 'text', text: msg.content });
        } else {
          formatted.push({ role: 'user', content: msg.content });
        }
        continue;
      }

      if (msg.role === 'assistant') {
        const blocks: ContentBlockParam[] = [];
        if (msg.content) {
          blocks.push({ type: 'text', text: msg.content });
        }
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          for (const tc of msg.toolCalls) {
            blocks.push({
              type: 'tool_use',
              id: tc.id,
              name: tc.name,
              input: tc.arguments ?? {},
            });
          }
        }
        if (blocks.length > 0) {
          formatted.push({ role: 'assistant', content: blocks });
        }
        continue;
      }

      if (msg.role === 'tool') {
        const toolResultBlock: ToolResultBlockParam = {
          type: 'tool_result',
          tool_use_id: msg.toolCallId ?? 'unknown',
          content: msg.content,
        };

        // Group consecutive tool results into a single `user` turn per Anthropic API requirements
        const last = formatted[formatted.length - 1];
        if (last && last.role === 'user' && Array.isArray(last.content)) {
          last.content.push(toolResultBlock);
        } else {
          formatted.push({ role: 'user', content: [toolResultBlock] });
        }
      }
    }

    return {
      messages: formatted,
      ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
    };
  }

  private mapError(err: unknown): ProviderError {
    if (err instanceof ProviderError) return err;

    const anyErr = err as { status?: number; name?: string; message?: string };
    const status = anyErr?.status;
    const msg = anyErr?.message || 'Anthropic Claude provider request failed';

    if (status === 401 || anyErr?.name === 'AuthenticationError') {
      return new ProviderError(this.name, 'Invalid Anthropic API key', 401, 'PROVIDER_AUTH_ERROR', false);
    }
    if (status === 429) {
      return new ProviderError(this.name, 'Anthropic rate limit exceeded', 429, 'PROVIDER_RATE_LIMIT', true);
    }
    if (anyErr?.name === 'APIConnectionTimeoutError' || anyErr?.name === 'AbortError' || status === 408 || status === 504) {
      return new ProviderError(this.name, 'Anthropic request timed out', 504, 'PROVIDER_TIMEOUT', true);
    }
    if (status === 400 || status === 404) {
      return new ProviderError(this.name, `Anthropic rejected the request: ${msg}`, 400, 'PROVIDER_BAD_REQUEST', false);
    }
    return new ProviderError(this.name, `Anthropic API error: ${msg}`, 502, 'PROVIDER_ERROR', status !== undefined && status >= 500);
  }

  async generateResponse(request: ProviderRequest): Promise<ProviderResponse> {
    if (!request.apiKey) {
      throw new ProviderError(this.name, 'Anthropic API key is not configured', 400, 'PROVIDER_KEY_MISSING', false);
    }

    const timeoutMs = request.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS;
    const client = this.clientFactory(request.apiKey, timeoutMs);
    const model = request.model || this.defaultModel;
    const params = request.parameters ?? {};
    const { messages, system } = this.formatMessages(request.messages, request.systemPrompt);

    try {
      const response = await client.messages.create(
        {
          model,
          max_tokens: params.maxTokens ?? env.AI_DEFAULT_MAX_TOKENS,
          ...(system ? { system } : {}),
          messages,
          ...(request.tools && request.tools.length > 0
            ? { tools: this.formatTools(request.tools) }
            : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          ...(params.topP !== undefined ? { top_p: params.topP } : {}),
          ...(params.stopSequences && params.stopSequences.length > 0
            ? { stop_sequences: params.stopSequences }
            : {}),
        },
        { signal: request.signal },
      );

      let content = '';
      const toolCalls: ToolCall[] = [];

      for (const block of response.content) {
        if (block.type === 'text') {
          content += block.text;
        } else if (block.type === 'tool_use') {
          const input =
            block.input && typeof block.input === 'object' && !Array.isArray(block.input)
              ? (block.input as Record<string, unknown>)
              : {};
          toolCalls.push({
            id: block.id,
            name: block.name,
            arguments: input,
            rawArguments: JSON.stringify(input),
          });
        }
      }

      return {
        content,
        toolCalls,
        finishReason: response.stop_reason ?? undefined,
        usage: response.usage
          ? {
              inputTokens: response.usage.input_tokens,
              outputTokens: response.usage.output_tokens,
              totalTokens: response.usage.input_tokens + response.usage.output_tokens,
            }
          : undefined,
        model: response.model || model,
        provider: this.name,
      };
    } catch (err) {
      throw this.mapError(err);
    }
  }

  async *streamResponse(
    request: ProviderRequest,
  ): AsyncGenerator<ProviderStreamChunk, void, unknown> {
    if (!request.apiKey) {
      throw new ProviderError(this.name, 'Anthropic API key is not configured', 400, 'PROVIDER_KEY_MISSING', false);
    }

    const timeoutMs = request.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS;
    const client = this.clientFactory(request.apiKey, timeoutMs);
    const model = request.model || this.defaultModel;
    const params = request.parameters ?? {};
    const { messages, system } = this.formatMessages(request.messages, request.systemPrompt);

    try {
      const stream = await client.messages.create(
        {
          model,
          max_tokens: params.maxTokens ?? env.AI_DEFAULT_MAX_TOKENS,
          ...(system ? { system } : {}),
          messages,
          ...(request.tools && request.tools.length > 0
            ? { tools: this.formatTools(request.tools) }
            : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          ...(params.topP !== undefined ? { top_p: params.topP } : {}),
          ...(params.stopSequences && params.stopSequences.length > 0
            ? { stop_sequences: params.stopSequences }
            : {}),
          stream: true,
        },
        { signal: request.signal },
      );

      let fullContent = '';
      let finishReason: string | undefined;
      let resolvedModel = model;
      let inputTokens = 0;
      let outputTokens = 0;

      const activeTools = new Map<number, { id: string; name: string; json: string }>();
      const toolCalls: ToolCall[] = [];

      for await (const event of stream) {
        if (event.type === 'message_start') {
          resolvedModel = event.message.model || resolvedModel;
          inputTokens = event.message.usage?.input_tokens ?? 0;
        } else if (event.type === 'content_block_start') {
          if (event.content_block.type === 'tool_use') {
            activeTools.set(event.index, {
              id: event.content_block.id,
              name: event.content_block.name,
              json: '',
            });
          }
        } else if (event.type === 'content_block_delta') {
          if (event.delta.type === 'text_delta') {
            fullContent += event.delta.text;
            yield { type: 'text_delta', text: event.delta.text };
          } else if (event.delta.type === 'input_json_delta') {
            const entry = activeTools.get(event.index);
            if (entry) {
              entry.json += event.delta.partial_json;
            }
          }
        } else if (event.type === 'content_block_stop') {
          const entry = activeTools.get(event.index);
          if (entry) {
            const toolCall: ToolCall = {
              id: entry.id,
              name: entry.name,
              rawArguments: entry.json,
              arguments: safeParseJsonObject(entry.json),
            };
            toolCalls.push(toolCall);
            activeTools.delete(event.index);
            yield { type: 'tool_call', toolCall };
          }
        } else if (event.type === 'message_delta') {
          if (event.delta.stop_reason) finishReason = event.delta.stop_reason;
          if (event.usage?.output_tokens !== undefined) outputTokens = event.usage.output_tokens;
        }
      }

      yield {
        type: 'done',
        response: {
          content: fullContent,
          toolCalls,
          finishReason,
          usage: {
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
          },
          model: resolvedModel,
          provider: this.name,
        },
      };
    } catch (err) {
      throw this.mapError(err);
    }
  }
}
