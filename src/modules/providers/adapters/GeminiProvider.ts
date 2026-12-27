import crypto from 'node:crypto';
import { GoogleGenAI, type Content, type FunctionDeclaration, type Part } from '@google/genai';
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

const GEMINI_MODELS: ProviderModelInfo[] = [
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', supportsTools: true, supportsStreaming: true, contextWindow: 1048576 },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', supportsTools: true, supportsStreaming: true, contextWindow: 1048576 },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', supportsTools: true, supportsStreaming: true, contextWindow: 1048576 },
];

export type GeminiClientFactory = (apiKey: string) => GoogleGenAI;

function parseToolResultPayload(content: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { result: parsed };
  } catch {
    return { result: content };
  }
}

export class GeminiProvider implements AIProvider {
  public readonly name = 'gemini' as const;
  public readonly displayName = 'Google Gemini';
  public readonly defaultModel: string;
  private readonly clientFactory: GeminiClientFactory;

  constructor(
    defaultModel: string = env.GEMINI_DEFAULT_MODEL,
    clientFactory?: GeminiClientFactory,
  ) {
    this.defaultModel = defaultModel;
    this.clientFactory = clientFactory ?? ((apiKey) => new GoogleGenAI({ apiKey }));
  }

  supportsTools(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }

  getAvailableModels(): ProviderModelInfo[] {
    return GEMINI_MODELS;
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

  public formatTools(tools: ToolDefinition[]): FunctionDeclaration[] {
    return tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parametersJsonSchema: {
        type: 'object',
        properties: {},
        ...tool.inputSchema,
      },
    }));
  }

  public formatContents(
    messages: ChatMessageInput[],
    initialSystemPrompt?: string,
  ): { contents: Content[]; systemInstruction?: string } {
    const systemParts: string[] = [];
    if (initialSystemPrompt?.trim()) {
      systemParts.push(initialSystemPrompt.trim());
    }

    const contents: Content[] = [];
    const toolCallIdToName = new Map<string, string>();

    for (const msg of messages) {
      if (msg.role === 'system') {
        if (msg.content.trim()) systemParts.push(msg.content.trim());
        continue;
      }

      if (msg.role === 'user') {
        contents.push({
          role: 'user',
          parts: [{ text: msg.content }],
        });
        continue;
      }

      if (msg.role === 'assistant') {
        const parts: Part[] = [];
        if (msg.content) {
          parts.push({ text: msg.content });
        }
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          for (const tc of msg.toolCalls) {
            toolCallIdToName.set(tc.id, tc.name);
            parts.push({
              functionCall: {
                id: tc.id,
                name: tc.name,
                args: tc.arguments ?? {},
              },
            });
          }
        }
        if (parts.length > 0) {
          contents.push({ role: 'model', parts });
        }
        continue;
      }

      if (msg.role === 'tool') {
        const toolName =
          msg.name ?? (msg.toolCallId ? toolCallIdToName.get(msg.toolCallId) : undefined) ?? 'unknown_tool';
        const responsePart: Part = {
          functionResponse: {
            ...(msg.toolCallId ? { id: msg.toolCallId } : {}),
            name: toolName,
            response: parseToolResultPayload(msg.content),
          },
        };

        // Group consecutive tool responses into a single `user` turn as required by Gemini
        const last = contents[contents.length - 1];
        if (last && last.role === 'user' && last.parts?.every((p) => 'functionResponse' in p)) {
          last.parts.push(responsePart);
        } else {
          contents.push({ role: 'user', parts: [responsePart] });
        }
      }
    }

    return {
      contents,
      ...(systemParts.length > 0 ? { systemInstruction: systemParts.join('\n\n') } : {}),
    };
  }

  private mapError(err: unknown): ProviderError {
    if (err instanceof ProviderError) return err;

    const anyErr = err as { status?: number; code?: string | number; name?: string; message?: string };
    const status = typeof anyErr?.status === 'number' ? anyErr.status : undefined;
    const msg = anyErr?.message || 'Gemini provider request failed';

    if (status === 401 || status === 403 || /api[_ ]?key/i.test(msg)) {
      return new ProviderError(this.name, 'Invalid Google Gemini API key or insufficient permissions', 401, 'PROVIDER_AUTH_ERROR', false);
    }
    if (status === 429 || /quota|rate.?limit|resource_exhausted/i.test(msg)) {
      return new ProviderError(this.name, 'Google Gemini rate limit exceeded', 429, 'PROVIDER_RATE_LIMIT', true);
    }
    if (anyErr?.name === 'AbortError' || /timeout|aborted|deadline/i.test(msg)) {
      return new ProviderError(this.name, 'Google Gemini request timed out', 504, 'PROVIDER_TIMEOUT', true);
    }
    if (status === 400 || status === 404) {
      return new ProviderError(this.name, `Google Gemini rejected the request: ${msg}`, 400, 'PROVIDER_BAD_REQUEST', false);
    }
    return new ProviderError(this.name, `Google Gemini API error: ${msg}`, 502, 'PROVIDER_ERROR', status !== undefined && status >= 500);
  }

  async generateResponse(request: ProviderRequest): Promise<ProviderResponse> {
    if (!request.apiKey) {
      throw new ProviderError(this.name, 'Google Gemini API key is not configured', 400, 'PROVIDER_KEY_MISSING', false);
    }

    const client = this.clientFactory(request.apiKey);
    const model = request.model || this.defaultModel;
    const params = request.parameters ?? {};
    const { contents, systemInstruction } = this.formatContents(
      request.messages,
      request.systemPrompt,
    );

    try {
      const response = await client.models.generateContent({
        model,
        contents,
        config: {
          ...(systemInstruction ? { systemInstruction } : {}),
          ...(request.tools && request.tools.length > 0
            ? { tools: [{ functionDeclarations: this.formatTools(request.tools) }] }
            : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          ...(params.maxTokens !== undefined
            ? { maxOutputTokens: params.maxTokens }
            : { maxOutputTokens: env.AI_DEFAULT_MAX_TOKENS }),
          ...(params.topP !== undefined ? { topP: params.topP } : {}),
          ...(params.stopSequences && params.stopSequences.length > 0
            ? { stopSequences: params.stopSequences }
            : {}),
          abortSignal: request.signal,
        },
      });

      const toolCalls: ToolCall[] = (response.functionCalls ?? []).map((fc) => {
        const args = (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<string, unknown>;
        return {
          id: fc.id ?? `gemini_call_${crypto.randomUUID()}`,
          name: fc.name ?? 'unknown_tool',
          arguments: args,
          rawArguments: JSON.stringify(args),
        };
      });

      const usageMeta = response.usageMetadata;
      return {
        content: response.text ?? '',
        toolCalls,
        finishReason: response.candidates?.[0]?.finishReason ?? undefined,
        usage: usageMeta
          ? {
              inputTokens: usageMeta.promptTokenCount,
              outputTokens: usageMeta.candidatesTokenCount,
              totalTokens: usageMeta.totalTokenCount,
            }
          : undefined,
        model: response.modelVersion || model,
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
      throw new ProviderError(this.name, 'Google Gemini API key is not configured', 400, 'PROVIDER_KEY_MISSING', false);
    }

    const client = this.clientFactory(request.apiKey);
    const model = request.model || this.defaultModel;
    const params = request.parameters ?? {};
    const { contents, systemInstruction } = this.formatContents(
      request.messages,
      request.systemPrompt,
    );

    try {
      const stream = await client.models.generateContentStream({
        model,
        contents,
        config: {
          ...(systemInstruction ? { systemInstruction } : {}),
          ...(request.tools && request.tools.length > 0
            ? { tools: [{ functionDeclarations: this.formatTools(request.tools) }] }
            : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          ...(params.maxTokens !== undefined
            ? { maxOutputTokens: params.maxTokens }
            : { maxOutputTokens: env.AI_DEFAULT_MAX_TOKENS }),
          ...(params.topP !== undefined ? { topP: params.topP } : {}),
          ...(params.stopSequences && params.stopSequences.length > 0
            ? { stopSequences: params.stopSequences }
            : {}),
          abortSignal: request.signal,
        },
      });

      let fullContent = '';
      let finishReason: string | undefined;
      let resolvedModel = model;
      let usage: ProviderResponse['usage'];
      const toolCalls: ToolCall[] = [];

      for await (const chunk of stream) {
        if (chunk.modelVersion) resolvedModel = chunk.modelVersion;
        if (chunk.candidates?.[0]?.finishReason) {
          finishReason = chunk.candidates[0].finishReason;
        }
        if (chunk.usageMetadata) {
          usage = {
            inputTokens: chunk.usageMetadata.promptTokenCount,
            outputTokens: chunk.usageMetadata.candidatesTokenCount,
            totalTokens: chunk.usageMetadata.totalTokenCount,
          };
        }

        if (chunk.text) {
          fullContent += chunk.text;
          yield { type: 'text_delta', text: chunk.text };
        }

        if (chunk.functionCalls && chunk.functionCalls.length > 0) {
          for (const fc of chunk.functionCalls) {
            const args = (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<string, unknown>;
            const toolCall: ToolCall = {
              id: fc.id ?? `gemini_call_${crypto.randomUUID()}`,
              name: fc.name ?? 'unknown_tool',
              arguments: args,
              rawArguments: JSON.stringify(args),
            };
            toolCalls.push(toolCall);
            yield { type: 'tool_call', toolCall };
          }
        }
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
