import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import type {
  AuthenticatedUser,
  JSONSchemaObject,
  ToolCall,
  ToolDefinition,
  ToolExecutionResult,
} from '../../../common/types/index.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../../common/errors/AppError.js';
import { hasPermission } from '../../../common/middleware/auth.js';
import { withTimeout } from '../../../common/utils/timeout.js';
import { env } from '../../../config/env.js';
import { createChildLogger } from '../../../config/logger.js';
import type { ToolRegistry } from '../registry/ToolRegistry.js';

const log = createChildLogger('ToolManager');

export interface ExecuteToolOptions {
  user: AuthenticatedUser;
  conversationId?: string;
  conversationTools?: string[];
  requestId?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Controls dynamic tool access, schema validation, authorization, timeouts, and execution.
 * The AI model never invokes tools directly — every call passes through ToolManager.
 */
export class ToolManager {
  private readonly ajv: Ajv;
  private readonly validatorCache = new Map<string, { schemaKey: string; fn: ValidateFunction }>();

  constructor(private readonly registry: ToolRegistry) {
    this.ajv = new Ajv({
      allErrors: true,
      coerceTypes: false,
      strict: false,
    });
    const registerFormats = addFormats as unknown as (ajv: Ajv) => Ajv;
    registerFormats(this.ajv);
  }

  getAvailableTools(user: AuthenticatedUser, conversationTools?: string[]): ToolDefinition[] {
    return this.registry.getPermittedDefinitions(user, conversationTools);
  }

  private getValidator(toolName: string, schema: JSONSchemaObject): ValidateFunction {
    const schemaKey = JSON.stringify(schema);
    const cached = this.validatorCache.get(toolName);
    if (cached && cached.schemaKey === schemaKey) {
      return cached.fn;
    }

    const compiled = this.ajv.compile(
      schema && typeof schema === 'object' ? schema : { type: 'object', properties: {} },
    );
    this.validatorCache.set(toolName, { schemaKey, fn: compiled });
    return compiled;
  }

  public validateArguments(toolName: string, schema: JSONSchemaObject, args: unknown): void {
    const payload = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    const validator = this.getValidator(toolName, schema);
    const valid = validator(payload);

    if (!valid) {
      const details = (validator.errors ?? []).map((err) => ({
        path: err.instancePath || '/',
        message: err.message || 'Invalid value',
      }));
      throw new ValidationError(
        `Invalid arguments for tool "${toolName}": ${details.map((d) => `${d.path} ${d.message}`).join('; ')}`,
        details,
      );
    }
  }

  async executeToolCall(
    toolCall: ToolCall,
    options: ExecuteToolOptions,
  ): Promise<ToolExecutionResult> {
    const start = Date.now();
    const timeoutMs = options.timeoutMs ?? env.TOOL_EXECUTION_TIMEOUT_MS;

    try {
      const tool = this.registry.getByName(toolCall.name);
      if (!tool) {
        throw new NotFoundError(`Tool "${toolCall.name}" is not registered`, 'TOOL_NOT_FOUND');
      }

      if (!tool.enabled) {
        throw new ForbiddenError(`Tool "${toolCall.name}" is currently disabled`, 'TOOL_DISABLED');
      }

      if (!this.registry.isMCPServerEnabled(tool.mcpServerId)) {
        throw new ForbiddenError(
          `MCP server for tool "${toolCall.name}" is currently disabled`,
          'MCP_SERVER_DISABLED',
        );
      }

      if (
        options.conversationTools &&
        options.conversationTools.length > 0 &&
        !options.conversationTools.includes(tool.name) &&
        !options.conversationTools.includes(tool.id)
      ) {
        throw new ForbiddenError(
          `Tool "${toolCall.name}" is not enabled for this conversation`,
          'TOOL_NOT_ALLOWED_IN_CONVERSATION',
        );
      }

      if (!hasPermission(options.user, tool.permissions)) {
        throw new ForbiddenError(
          `User does not have permission to execute tool "${toolCall.name}"`,
          'TOOL_PERMISSION_DENIED',
        );
      }

      const args =
        toolCall.arguments && typeof toolCall.arguments === 'object' && !Array.isArray(toolCall.arguments)
          ? toolCall.arguments
          : {};

      this.validateArguments(tool.name, tool.inputSchema, args);

      const output = await withTimeout(
        (signal) =>
          tool.execute(args, {
            user: options.user,
            conversationId: options.conversationId,
            requestId: options.requestId,
            timeoutMs,
            signal,
            configuration: tool.configuration,
          }),
        timeoutMs,
        `Tool "${tool.name}"`,
        options.signal,
      );

      const durationMs = Date.now() - start;
      log.info(
        {
          toolName: tool.name,
          toolCallId: toolCall.id,
          durationMs,
          conversationId: options.conversationId,
        },
        'Tool executed successfully',
      );

      return {
        toolCallId: toolCall.id,
        toolName: tool.name,
        success: true,
        content: output.content,
        data: output.data,
        durationMs,
      };
    } catch (err) {
      const durationMs = Date.now() - start;
      const message = err instanceof Error ? err.message : 'Tool execution failed';
      log.warn(
        {
          toolName: toolCall.name,
          toolCallId: toolCall.id,
          durationMs,
          error: message,
        },
        'Tool execution failed',
      );

      return {
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        success: false,
        content: JSON.stringify({ error: message }),
        error: message,
        durationMs,
      };
    }
  }
}
