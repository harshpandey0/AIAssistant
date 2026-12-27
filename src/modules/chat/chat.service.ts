import { env } from '../../config/env.js';
import { createChildLogger } from '../../config/logger.js';
import { AppError, BadRequestError } from '../../common/errors/AppError.js';
import type {
  AuthenticatedUser,
  ChatMessageInput,
  ModelParameters,
  StreamEvent,
  TokenUsage,
  ToolExecutionResult,
} from '../../common/types/index.js';
import type { ProviderName } from '../../config/constants.js';
import type { IConversation } from '../../database/models/Conversation.js';
import type { IMessage } from '../../database/models/Message.js';
import type { ConversationsService } from '../conversations/conversations.service.js';
import type { MessagesService } from '../messages/messages.service.js';
import type { ProviderRegistry } from '../providers/services/ProviderRegistry.js';
import type { ProviderConfigService } from '../providers/services/ProviderConfigService.js';
import type { ToolManager } from '../tools/manager/ToolManager.js';
import type { ChatRequestInput } from './chat.schemas.js';

const log = createChildLogger('ChatService');

export interface ChatResponseDTO {
  conversationId: string;
  messageId: string;
  provider: ProviderName;
  model: string;
  content: string;
  finishReason?: string;
  usage?: TokenUsage;
  iterations: number;
  toolExecutions: ToolExecutionResult[];
}

interface PreparedChatContext {
  conversation: IConversation;
  providerName: ProviderName;
  model: string;
  apiKey: string;
  systemPrompt: string;
  parameters: ModelParameters;
  conversationToolAllowlist?: string[];
  historyMessages: ChatMessageInput[];
  maxIterations: number;
}

function buildAutoTitle(message: string): string {
  const normalized = message.replace(/\s+/g, ' ').trim();
  return normalized.length <= 60 ? normalized : `${normalized.slice(0, 57)}...`;
}

function mergeUsage(total: TokenUsage | undefined, next: TokenUsage | undefined): TokenUsage | undefined {
  if (!next) return total;
  return {
    inputTokens: (total?.inputTokens ?? 0) + (next.inputTokens ?? 0),
    outputTokens: (total?.outputTokens ?? 0) + (next.outputTokens ?? 0),
    totalTokens: (total?.totalTokens ?? 0) + (next.totalTokens ?? 0),
  };
}

function mapStoredMessagesToInputs(messages: IMessage[]): ChatMessageInput[] {
  return messages.map((msg) => ({
    role: msg.role,
    content: msg.content,
    toolCalls: msg.toolCalls,
    toolCallId: msg.toolCallId,
    name: typeof msg.metadata?.toolName === 'string' ? msg.metadata.toolName : undefined,
  }));
}

/**
 * Core orchestration service for multi-provider AI chat with dynamic tool calling.
 * Decoupled from concrete AI SDKs, concrete tool implementations, and MCP transports.
 */
export class ChatService {
  constructor(
    private readonly providerRegistry: ProviderRegistry,
    private readonly providerConfigService: ProviderConfigService,
    private readonly toolManager: ToolManager,
    private readonly conversationsService: ConversationsService,
    private readonly messagesService: MessagesService,
  ) {}

  private async prepareContext(
    user: AuthenticatedUser,
    input: ChatRequestInput,
  ): Promise<PreparedChatContext> {
    let conversation: IConversation;

    if (input.conversationId) {
      conversation = await this.conversationsService.getById(input.conversationId, user.id);
    } else {
      const providerName: ProviderName = input.provider ?? 'openai';
      const adapter = this.providerRegistry.get(providerName);
      conversation = await this.conversationsService.create({
        userId: user.id,
        title: input.title ?? buildAutoTitle(input.message),
        provider: providerName,
        model: input.model ?? adapter.defaultModel,
        systemPrompt: input.systemPrompt ?? 'You are a helpful AI assistant.',
        enabledTools: input.enabledTools ?? [],
        modelParameters: input.parameters ?? {},
        metadata: input.metadata ?? {},
      });
    }

    const providerName = input.provider ?? conversation.provider;
    const credentials = await this.providerConfigService.resolveCredentials(
      user.id,
      providerName,
      input.model ?? (input.provider ? undefined : conversation.model),
    );

    const model = credentials.defaultModel;
    const systemPrompt = input.systemPrompt ?? conversation.systemPrompt;
    const parameters: ModelParameters = {
      ...(conversation.modelParameters ?? {}),
      ...(input.parameters ?? {}),
    };

    const effectiveToolList =
      input.enabledTools !== undefined
        ? input.enabledTools
        : conversation.enabledTools && conversation.enabledTools.length > 0
          ? conversation.enabledTools
          : undefined;

    // Fetch existing conversation history before persisting the new user message
    const recentHistory = await this.messagesService.getRecentHistory(
      conversation._id.toString(),
      user.id,
      100,
    );

    // Persist the incoming user message
    await this.messagesService.create({
      conversationId: conversation._id.toString(),
      userId: user.id,
      role: 'user',
      content: input.message,
      provider: providerName,
      model,
      metadata: input.metadata ?? {},
    });

    const historyMessages: ChatMessageInput[] = [
      ...mapStoredMessagesToInputs(recentHistory),
      { role: 'user', content: input.message },
    ];

    const maxIterations = Math.min(
      input.maxToolIterations ?? env.MAX_TOOL_ITERATIONS,
      env.MAX_TOOL_ITERATIONS,
    );

    return {
      conversation,
      providerName,
      model,
      apiKey: credentials.apiKey,
      systemPrompt,
      parameters,
      conversationToolAllowlist: effectiveToolList,
      historyMessages,
      maxIterations,
    };
  }

  async chat(
    user: AuthenticatedUser,
    input: ChatRequestInput,
    options: { requestId?: string; signal?: AbortSignal } = {},
  ): Promise<ChatResponseDTO> {
    const ctx = await this.prepareContext(user, input);
    const provider = this.providerRegistry.get(ctx.providerName);
    const conversationId = ctx.conversation._id.toString();

    // Dynamically fetch currently permitted tools on every request
    const availableTools =
      input.useTools !== false && provider.supportsTools()
        ? this.toolManager.getAvailableTools(user, ctx.conversationToolAllowlist)
        : [];

    const workingMessages: ChatMessageInput[] = [...ctx.historyMessages];
    const allToolExecutions: ToolExecutionResult[] = [];
    let totalUsage: TokenUsage | undefined;
    let finalContent = '';
    let finalModel = ctx.model;
    let finishReason: string | undefined;
    let iterations = 0;

    while (iterations < ctx.maxIterations) {
      iterations += 1;

      const response = await provider.generateResponse({
        apiKey: ctx.apiKey,
        model: ctx.model,
        messages: workingMessages,
        systemPrompt: ctx.systemPrompt,
        tools: availableTools.length > 0 ? availableTools : undefined,
        parameters: ctx.parameters,
        timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
        signal: options.signal,
      });

      finalModel = response.model || ctx.model;
      finishReason = response.finishReason;
      totalUsage = mergeUsage(totalUsage, response.usage);

      // No tool calls requested — persist final assistant response and exit
      if (!response.toolCalls || response.toolCalls.length === 0) {
        finalContent = response.content;
        const savedAssistant = await this.messagesService.create({
          conversationId,
          userId: user.id,
          role: 'assistant',
          content: finalContent,
          provider: ctx.providerName,
          model: finalModel,
          metadata: {
            finishReason,
            usage: totalUsage,
            iterations,
            toolExecutionCount: allToolExecutions.length,
          },
        });
        await this.conversationsService.touch(conversationId);

        return {
          conversationId,
          messageId: savedAssistant._id.toString(),
          provider: ctx.providerName,
          model: finalModel,
          content: finalContent,
          finishReason,
          usage: totalUsage,
          iterations,
          toolExecutions: allToolExecutions,
        };
      }

      // Persist assistant turn requesting tool calls
      await this.messagesService.create({
        conversationId,
        userId: user.id,
        role: 'assistant',
        content: response.content || '',
        provider: ctx.providerName,
        model: finalModel,
        toolCalls: response.toolCalls,
        metadata: { finishReason, iteration: iterations },
      });

      workingMessages.push({
        role: 'assistant',
        content: response.content || '',
        toolCalls: response.toolCalls,
      });

      // Execute each requested tool through the controlled ToolManager
      for (const toolCall of response.toolCalls) {
        const result = await this.toolManager.executeToolCall(toolCall, {
          user,
          conversationId,
          conversationTools: ctx.conversationToolAllowlist,
          requestId: options.requestId,
          signal: options.signal,
        });
        allToolExecutions.push(result);

        await this.messagesService.create({
          conversationId,
          userId: user.id,
          role: 'tool',
          content: result.content,
          toolCallId: result.toolCallId,
          provider: ctx.providerName,
          model: finalModel,
          metadata: {
            toolName: result.toolName,
            success: result.success,
            durationMs: result.durationMs,
            ...(result.error ? { error: result.error } : {}),
          },
        });

        workingMessages.push({
          role: 'tool',
          content: result.content,
          toolCallId: result.toolCallId,
          name: result.toolName,
        });
      }
    }

    // Reached max tool iterations safety limit
    log.warn(
      { conversationId, iterations, provider: ctx.providerName },
      'Maximum tool-call iterations reached',
    );
    throw new BadRequestError(
      `Maximum tool-call iterations (${ctx.maxIterations}) reached without a final response.`,
      'MAX_TOOL_ITERATIONS_EXCEEDED',
      { iterations, toolExecutions: allToolExecutions },
    );
  }

  async *streamChat(
    user: AuthenticatedUser,
    input: ChatRequestInput,
    options: { requestId?: string; signal?: AbortSignal } = {},
  ): AsyncGenerator<StreamEvent, void, unknown> {
    try {
      const ctx = await this.prepareContext(user, input);
      const provider = this.providerRegistry.get(ctx.providerName);
      const conversationId = ctx.conversation._id.toString();

      const availableTools =
        input.useTools !== false && provider.supportsTools()
          ? this.toolManager.getAvailableTools(user, ctx.conversationToolAllowlist)
          : [];

      yield {
        type: 'meta',
        data: {
          conversationId,
          provider: ctx.providerName,
          model: ctx.model,
          availableTools: availableTools.map((t) => t.name),
        },
      };

      const workingMessages: ChatMessageInput[] = [...ctx.historyMessages];
      const allToolExecutions: ToolExecutionResult[] = [];
      let totalUsage: TokenUsage | undefined;
      let finalModel = ctx.model;
      let finishReason: string | undefined;
      let iterations = 0;

      while (iterations < ctx.maxIterations) {
        iterations += 1;

        let turnResponse = {
          content: '',
          toolCalls: [] as NonNullable<ChatMessageInput['toolCalls']>,
          finishReason: undefined as string | undefined,
          usage: undefined as TokenUsage | undefined,
          model: ctx.model,
        };

        for await (const chunk of provider.streamResponse({
          apiKey: ctx.apiKey,
          model: ctx.model,
          messages: workingMessages,
          systemPrompt: ctx.systemPrompt,
          tools: availableTools.length > 0 ? availableTools : undefined,
          parameters: ctx.parameters,
          timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
          signal: options.signal,
        })) {
          if (chunk.type === 'text_delta') {
            yield { type: 'text_delta', data: { delta: chunk.text } };
          } else if (chunk.type === 'done') {
            turnResponse = {
              content: chunk.response.content,
              toolCalls: chunk.response.toolCalls,
              finishReason: chunk.response.finishReason,
              usage: chunk.response.usage,
              model: chunk.response.model,
            };
          }
        }

        finalModel = turnResponse.model || ctx.model;
        finishReason = turnResponse.finishReason;
        totalUsage = mergeUsage(totalUsage, turnResponse.usage);

        if (turnResponse.toolCalls.length === 0) {
          const savedAssistant = await this.messagesService.create({
            conversationId,
            userId: user.id,
            role: 'assistant',
            content: turnResponse.content,
            provider: ctx.providerName,
            model: finalModel,
            metadata: {
              finishReason,
              usage: totalUsage,
              iterations,
              toolExecutionCount: allToolExecutions.length,
              streamed: true,
            },
          });
          await this.conversationsService.touch(conversationId);

          yield {
            type: 'done',
            data: {
              conversationId,
              messageId: savedAssistant._id.toString(),
              provider: ctx.providerName,
              model: finalModel,
              content: turnResponse.content,
              finishReason,
              usage: totalUsage,
              iterations,
              toolExecutions: allToolExecutions,
            },
          };
          return;
        }

        await this.messagesService.create({
          conversationId,
          userId: user.id,
          role: 'assistant',
          content: turnResponse.content || '',
          provider: ctx.providerName,
          model: finalModel,
          toolCalls: turnResponse.toolCalls,
          metadata: { finishReason, iteration: iterations, streamed: true },
        });

        workingMessages.push({
          role: 'assistant',
          content: turnResponse.content || '',
          toolCalls: turnResponse.toolCalls,
        });

        for (const toolCall of turnResponse.toolCalls) {
          yield {
            type: 'tool_call_start',
            data: { id: toolCall.id, name: toolCall.name, arguments: toolCall.arguments },
          };

          const result = await this.toolManager.executeToolCall(toolCall, {
            user,
            conversationId,
            conversationTools: ctx.conversationToolAllowlist,
            requestId: options.requestId,
            signal: options.signal,
          });
          allToolExecutions.push(result);

          await this.messagesService.create({
            conversationId,
            userId: user.id,
            role: 'tool',
            content: result.content,
            toolCallId: result.toolCallId,
            provider: ctx.providerName,
            model: finalModel,
            metadata: {
              toolName: result.toolName,
              success: result.success,
              durationMs: result.durationMs,
              ...(result.error ? { error: result.error } : {}),
            },
          });

          workingMessages.push({
            role: 'tool',
            content: result.content,
            toolCallId: result.toolCallId,
            name: result.toolName,
          });

          yield {
            type: 'tool_call_result',
            data: {
              id: result.toolCallId,
              name: result.toolName,
              success: result.success,
              content: result.content,
              durationMs: result.durationMs,
              ...(result.error ? { error: result.error } : {}),
            },
          };
        }
      }

      yield {
        type: 'error',
        data: {
          code: 'MAX_TOOL_ITERATIONS_EXCEEDED',
          message: `Maximum tool-call iterations (${ctx.maxIterations}) reached without a final response.`,
        },
      };
    } catch (err) {
      if (err instanceof AppError) {
        yield {
          type: 'error',
          data: { code: err.code, message: err.message },
        };
        return;
      }
      log.error({ err }, 'Unexpected error during chat stream');
      yield {
        type: 'error',
        data: {
          code: 'STREAM_ERROR',
          message: err instanceof Error ? err.message : 'Streaming failed',
        },
      };
    }
  }
}
