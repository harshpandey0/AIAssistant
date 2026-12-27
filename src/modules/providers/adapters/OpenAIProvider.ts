import OpenAI from 'openai';
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';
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

const OPENAI_MODELS: ProviderModelInfo[] = [
  { id: 'gpt-4o', name: 'GPT-4o', supportsTools: true, supportsStreaming: true, contextWindow: 128000 },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini', supportsTools: true, supportsStreaming: true, contextWindow: 128000 },
  { id: 'gpt-4.1', name: 'GPT-4.1', supportsTools: true, supportsStreaming: true, contextWindow: 1047576 },
  { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini', supportsTools: true, supportsStreaming: true, contextWindow: 1047576 },
  { id: 'o3-mini', name: 'o3-mini', supportsTools: true, supportsStreaming: true, contextWindow: 200000 },
];

export type OpenAIClientFactory = (apiKey: string, timeoutMs: number) => OpenAI;

function safeParseArguments(raw: string): Record<string, unknown> {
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

export class OpenAIProvider implements AIProvider {
  public readonly name = 'openai' as const;
  public readonly displayName = 'OpenAI';
  public readonly defaultModel: string;
  private readonly clientFactory: OpenAIClientFactory;

  constructor(
    defaultModel: string = env.OPENAI_DEFAULT_MODEL,
    clientFactory?: OpenAIClientFactory,
  ) {
    this.defaultModel = defaultModel;
    this.clientFactory =
      clientFactory ?? ((apiKey, timeoutMs) => new OpenAI({ apiKey, timeout: timeoutMs, maxRetries: 1 }));
  }

  supportsTools(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }

  getAvailableModels(): ProviderModelInfo[] {
    return OPENAI_MODELS;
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

  public formatTools(tools: ToolDefinition[]): ChatCompletionTool[] {
    return tools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: {
          type: 'object',
          properties: {},
          ...tool.inputSchema,
        },
      },
    }));
  }

  public formatMessages(
    messages: ChatMessageInput[],
    systemPrompt?: string,
  ): ChatCompletionMessageParam[] {
    const formatted: ChatCompletionMessageParam[] = [];

    if (systemPrompt && systemPrompt.trim()) {
      formatted.push({ role: 'system', content: systemPrompt });
    }

    for (const msg of messages) {
      if (msg.role === 'system') {
        formatted.push({ role: 'system', content: msg.content });
      } else if (msg.role === 'user') {
        formatted.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant') {
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          formatted.push({
            role: 'assistant',
            content: msg.content || null,
            tool_calls: msg.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: {
                name: tc.name,
                arguments: tc.rawArguments ?? JSON.stringify(tc.arguments ?? {}),
              },
            })),
          });
        } else {
          formatted.push({ role: 'assistant', content: msg.content });
        }
      } else if (msg.role === 'tool') {
        formatted.push({
          role: 'tool',
          tool_call_id: msg.toolCallId ?? 'unknown',
          content: msg.content,
        });
      }
    }

    return formatted;
  }

  private mapError(err: unknown): ProviderError {
    if (err instanceof ProviderError) return err;

    const anyErr = err as { status?: number; code?: string; name?: string; message?: string };
    const status = anyErr?.status;
    const msg = anyErr?.message || 'OpenAI provider request failed';

    if (status === 401 || anyErr?.name === 'AuthenticationError') {
      return new ProviderError(this.name, 'Invalid OpenAI API key', 401, 'PROVIDER_AUTH_ERROR', false);
    }
    if (status === 429) {
      return new ProviderError(this.name, 'OpenAI rate limit exceeded', 429, 'PROVIDER_RATE_LIMIT', true);
    }
    if (anyErr?.name === 'APIConnectionTimeoutError' || anyErr?.name === 'AbortError' || status === 408 || status === 504) {
      return new ProviderError(this.name, 'OpenAI request timed out', 504, 'PROVIDER_TIMEOUT', true);
    }
    if (status === 400 || status === 404) {
      return new ProviderError(this.name, `OpenAI rejected the request: ${msg}`, 400, 'PROVIDER_BAD_REQUEST', false);
    }
    return new ProviderError(this.name, `OpenAI API error: ${msg}`, 502, 'PROVIDER_ERROR', status !== undefined && status >= 500);
  }

  async generateResponse(request: ProviderRequest): Promise<ProviderResponse> {
    if (!request.apiKey) {
      throw new ProviderError(this.name, 'OpenAI API key is not configured', 400, 'PROVIDER_KEY_MISSING', false);
    }

    const timeoutMs = request.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS;
    const client = this.clientFactory(request.apiKey, timeoutMs);
    const model = request.model || this.defaultModel;
    const params = request.parameters ?? {};

    try {
      const response = await client.chat.completions.create(
        {
          model,
          messages: this.formatMessages(request.messages, request.systemPrompt),
          ...(request.tools && request.tools.length > 0
            ? { tools: this.formatTools(request.tools), tool_choice: 'auto' as const }
            : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          ...(params.maxTokens !== undefined ? { max_tokens: params.maxTokens } : { max_tokens: env.AI_DEFAULT_MAX_TOKENS }),
          ...(params.topP !== undefined ? { top_p: params.topP } : {}),
          ...(params.stopSequences && params.stopSequences.length > 0 ? { stop: params.stopSequences } : {}),
        },
        { signal: request.signal },
      );

      const choice = response.choices[0];
      const message = choice?.message;
      const toolCalls: ToolCall[] = [];

      if (message?.tool_calls) {
        for (const tc of message.tool_calls) {
          if (tc.type === 'function') {
            toolCalls.push({
              id: tc.id,
              name: tc.function.name,
              rawArguments: tc.function.arguments,
              arguments: safeParseArguments(tc.function.arguments),
            });
          }
        }
      }

      return {
        content: message?.content ?? '',
        toolCalls,
        finishReason: choice?.finish_reason ?? undefined,
        usage: response.usage
          ? {
              inputTokens: response.usage.prompt_tokens,
              outputTokens: response.usage.completion_tokens,
              totalTokens: response.usage.total_tokens,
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
      throw new ProviderError(this.name, 'OpenAI API key is not configured', 400, 'PROVIDER_KEY_MISSING', false);
    }

    const timeoutMs = request.timeoutMs ?? env.AI_REQUEST_TIMEOUT_MS;
    const client = this.clientFactory(request.apiKey, timeoutMs);
    const model = request.model || this.defaultModel;
    const params = request.parameters ?? {};

    try {
      const stream = await client.chat.completions.create(
        {
          model,
          messages: this.formatMessages(request.messages, request.systemPrompt),
          ...(request.tools && request.tools.length > 0
            ? { tools: this.formatTools(request.tools), tool_choice: 'auto' as const }
            : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          ...(params.maxTokens !== undefined ? { max_tokens: params.maxTokens } : { max_tokens: env.AI_DEFAULT_MAX_TOKENS }),
          ...(params.topP !== undefined ? { top_p: params.topP } : {}),
          ...(params.stopSequences && params.stopSequences.length > 0 ? { stop: params.stopSequences } : {}),
          stream: true,
          stream_options: { include_usage: true },
        },
        { signal: request.signal },
      );

      let fullContent = '';
      let finishReason: string | undefined;
      let resolvedModel = model;
      let usage: ProviderResponse['usage'];

      const toolCallMap = new Map<number, { id: string; name: string; args: string }>();

      for await (const chunk of stream) {
        if (chunk.model) resolvedModel = chunk.model;
        if (chunk.usage) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens,
            outputTokens: chunk.usage.completion_tokens,
            totalTokens: chunk.usage.total_tokens,
          };
        }

        const choice = chunk.choices[0];
        if (!choice) continue;

        if (choice.finish_reason) {
          finishReason = choice.finish_reason;
        }

        const delta = choice.delta;
        if (delta?.content) {
          fullContent += delta.content;
          yield { type: 'text_delta', text: delta.content };
        }

        if (delta?.tool_calls) {
          for (const tcDelta of delta.tool_calls) {
            const idx = tcDelta.index;
            const current = toolCallMap.get(idx) ?? { id: '', name: '', args: '' };
            if (tcDelta.id) current.id = tcDelta.id;
            if (tcDelta.function?.name) current.name += tcDelta.function.name;
            if (tcDelta.function?.arguments) current.args += tcDelta.function.arguments;
            toolCallMap.set(idx, current);
          }
        }
      }

      const toolCalls: ToolCall[] = [];
      for (const entry of toolCallMap.values()) {
        if (!entry.name) continue;
        const toolCall: ToolCall = {
          id: entry.id || `call_${Date.now()}_${toolCalls.length}`,
          name: entry.name,
          rawArguments: entry.args,
          arguments: safeParseArguments(entry.args),
        };
        toolCalls.push(toolCall);
        yield { type: 'tool_call', toolCall };
      }

      yield {
        type: 'done',
        response: {
          content: fullContent,
          toolCalls,
          finishReason,
          usage,
          model: resolvedModel,
          provider: this.name,
        },
      };
    } catch (err) {
      throw this.mapError(err);
    }
  }
}
