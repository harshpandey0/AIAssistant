import { env } from '../../../config/env.js';
import { createChildLogger } from '../../../config/logger.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../common/errors/AppError.js';
import type {
  AuthenticatedUser,
  JSONSchemaObject,
  ToolDefinition,
} from '../../../common/types/index.js';
import type { ToolType } from '../../../config/constants.js';
import { validateRemoteUrl } from '../../../common/utils/ssrf.js';
import { ToolRepository } from '../../../database/repositories/ToolRepository.js';
import { BUILTIN_TOOLS } from '../builtin/index.js';
import { toToolDefinition, type RegisteredTool, type ToolExecutor } from '../interfaces/Tool.js';
import type { ToolRegistry } from '../registry/ToolRegistry.js';

const log = createChildLogger('ToolService');

export interface RegisterToolInput {
  name: string;
  description: string;
  type: ToolType;
  inputSchema: JSONSchemaObject;
  enabled?: boolean;
  configuration?: Record<string, unknown>;
  permissions?: string[];
}

export interface UpdateToolInput {
  description?: string;
  inputSchema?: JSONSchemaObject;
  enabled?: boolean;
  configuration?: Record<string, unknown>;
  permissions?: string[];
}

function buildCustomHttpExecutor(
  toolName: string,
  configuration: Record<string, unknown>,
): ToolExecutor {
  return async (args, context) => {
    const rawUrl = String(context.configuration?.url ?? configuration.url ?? '').trim();
    if (!rawUrl) {
      throw new Error(`HTTP tool "${toolName}" requires configuration.url`);
    }

    const validatedUrl = await validateRemoteUrl(rawUrl, {
      allowPrivateUrls: env.MCP_ALLOW_PRIVATE_URLS,
    });

    const method = String(context.configuration?.method ?? configuration.method ?? 'POST').toUpperCase();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const customHeaders = (context.configuration?.headers ?? configuration.headers) as
      | Record<string, unknown>
      | undefined;
    if (customHeaders && typeof customHeaders === 'object') {
      for (const [key, value] of Object.entries(customHeaders)) {
        if (typeof value === 'string') headers[key] = value;
      }
    }

    const fetchUrl = new URL(validatedUrl.toString());
    let body: string | undefined;

    if (method === 'GET' || method === 'DELETE') {
      for (const [key, value] of Object.entries(args)) {
        fetchUrl.searchParams.set(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
    } else {
      body = JSON.stringify(args);
    }

    const response = await fetch(fetchUrl.toString(), {
      method,
      headers,
      body,
      signal: context.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP tool "${toolName}" returned status ${response.status}: ${text.slice(0, 300)}`);
    }

    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      // Keep plain text payload
    }

    return {
      content: typeof data === 'string' ? data : JSON.stringify(data),
      data,
    };
  };
}

function createPlaceholderCustomExecutor(toolName: string): ToolExecutor {
  return async () => {
    throw new Error(
      `Tool "${toolName}" is registered as metadata only and has no runtime executor bound.`,
    );
  };
}

export class ToolService {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly repo: ToolRepository,
  ) {}

  /**
   * Loads built-in tool modules into the registry and syncs persisted enabled/config state from MongoDB.
   */
  async initializeBuiltinTools(): Promise<void> {
    for (const toolModule of BUILTIN_TOOLS) {
      const persisted = await this.repo.upsertByName({
        name: toolModule.name,
        description: toolModule.description,
        type: toolModule.type,
        inputSchema: toolModule.inputSchema,
        enabled: toolModule.enabled ?? true,
        configuration: toolModule.configuration ?? {},
        permissions: toolModule.permissions ?? ['tools:use'],
        sourceName: 'builtin',
      });

      this.registry.register(
        {
          ...toolModule,
          enabled: persisted.enabled,
          configuration:
            persisted.configuration && Object.keys(persisted.configuration).length > 0
              ? persisted.configuration
              : toolModule.configuration,
          permissions: persisted.permissions ?? toolModule.permissions,
        },
        { id: persisted._id.toString(), overwrite: true },
      );
    }

    // Rehydrate persisted custom/http tools
    const customTools = await this.repo.list({ type: 'http' });
    for (const doc of customTools) {
      this.registry.register(
        {
          name: doc.name,
          description: doc.description,
          type: doc.type,
          inputSchema: doc.inputSchema,
          enabled: doc.enabled,
          configuration: doc.configuration ?? {},
          permissions: doc.permissions ?? ['tools:use'],
          sourceName: doc.sourceName ?? 'http',
          execute: buildCustomHttpExecutor(doc.name, doc.configuration ?? {}),
        },
        { id: doc._id.toString(), overwrite: true },
      );
    }

    log.info({ count: this.registry.list().length }, 'Initialized tools in ToolRegistry');
  }

  async listTools(
    user?: AuthenticatedUser,
    filter: { type?: ToolType; enabled?: boolean } = {},
  ): Promise<Array<ToolDefinition & { createdAt: Date; updatedAt: Date }>> {
    const tools = this.registry.list({
      user,
      type: filter.type,
      enabledOnly: filter.enabled === true ? true : undefined,
    });

    const filtered =
      filter.enabled === false ? tools.filter((tool) => !tool.enabled) : tools;

    return filtered.map((t) => ({
      ...toToolDefinition(t),
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));
  }

  async getToolById(id: string): Promise<RegisteredTool> {
    const runtime = this.registry.getById(id);
    if (runtime) return runtime;

    const doc = await this.repo.findById(id);
    if (!doc) {
      throw new NotFoundError(`Tool "${id}" not found`, 'TOOL_NOT_FOUND');
    }

    throw new NotFoundError(`Tool "${doc.name}" is persisted but not loaded at runtime`, 'TOOL_NOT_LOADED');
  }

  async registerTool(
    userId: string,
    input: RegisterToolInput,
  ): Promise<ToolDefinition & { createdAt: Date; updatedAt: Date }> {
    if (this.registry.has(input.name) || (await this.repo.findByName(input.name))) {
      throw new ConflictError(`Tool "${input.name}" already exists`, 'DUPLICATE_TOOL');
    }

    if (input.type === 'mcp') {
      throw new BadRequestError(
        'MCP tools are discovered and registered automatically via /api/v1/mcp/servers',
        'INVALID_TOOL_TYPE',
      );
    }

    if (input.type === 'http') {
      const url = input.configuration?.url;
      if (typeof url !== 'string' || !url.trim()) {
        throw new BadRequestError(
          'HTTP tools require configuration.url',
          'INVALID_TOOL_CONFIG',
        );
      }
      await validateRemoteUrl(url, { allowPrivateUrls: env.MCP_ALLOW_PRIVATE_URLS });
    }

    const executor =
      input.type === 'http'
        ? buildCustomHttpExecutor(input.name, input.configuration ?? {})
        : createPlaceholderCustomExecutor(input.name);

    const saved = await this.repo.create({
      name: input.name,
      description: input.description,
      type: input.type,
      inputSchema: input.inputSchema,
      enabled: input.enabled ?? true,
      configuration: input.configuration ?? {},
      permissions: input.permissions ?? ['tools:use'],
      sourceName: input.type,
      ownerId: userId,
    });

    const registered = this.registry.register(
      {
        name: saved.name,
        description: saved.description,
        type: saved.type,
        inputSchema: saved.inputSchema,
        enabled: saved.enabled,
        configuration: saved.configuration,
        permissions: saved.permissions,
        sourceName: saved.sourceName,
        execute: executor,
      },
      { id: saved._id.toString(), overwrite: true },
    );

    return {
      ...toToolDefinition(registered),
      createdAt: registered.createdAt,
      updatedAt: registered.updatedAt,
    };
  }

  async updateTool(
    id: string,
    updates: UpdateToolInput,
  ): Promise<ToolDefinition & { createdAt: Date; updatedAt: Date }> {
    const existing = this.registry.getById(id);
    const dbDoc = await this.repo.findById(id);

    if (!existing && !dbDoc) {
      throw new NotFoundError(`Tool "${id}" not found`, 'TOOL_NOT_FOUND');
    }

    const effectiveType = existing?.type ?? dbDoc?.type;
    if (effectiveType === 'http' && updates.configuration?.url) {
      await validateRemoteUrl(String(updates.configuration.url), {
        allowPrivateUrls: env.MCP_ALLOW_PRIVATE_URLS,
      });
    }

    const updatedDoc = dbDoc ? await this.repo.updateById(id, updates) : null;
    const updatedRuntime = existing
      ? this.registry.updateMetadata(id, {
          description: updates.description,
          inputSchema: updates.inputSchema,
          configuration: updates.configuration,
          permissions: updates.permissions,
          enabled: updates.enabled,
        })
      : undefined;

    if (!updatedRuntime && updatedDoc) {
      return {
        id: updatedDoc._id.toString(),
        name: updatedDoc.name,
        description: updatedDoc.description,
        inputSchema: updatedDoc.inputSchema,
        type: updatedDoc.type,
        enabled: updatedDoc.enabled,
        configuration: updatedDoc.configuration,
        permissions: updatedDoc.permissions,
        mcpServerId: updatedDoc.mcpServerId?.toString(),
        sourceName: updatedDoc.sourceName,
        createdAt: updatedDoc.createdAt,
        updatedAt: updatedDoc.updatedAt,
      };
    }

    return {
      ...toToolDefinition(updatedRuntime!),
      createdAt: updatedRuntime!.createdAt,
      updatedAt: updatedRuntime!.updatedAt,
    };
  }

  async toggleTool(
    id: string,
    enabled?: boolean,
  ): Promise<ToolDefinition & { createdAt: Date; updatedAt: Date }> {
    const existing = this.registry.getById(id) ?? (await this.repo.findById(id));
    if (!existing) {
      throw new NotFoundError(`Tool "${id}" not found`, 'TOOL_NOT_FOUND');
    }
    const nextEnabled = typeof enabled === 'boolean' ? enabled : !existing.enabled;
    return this.updateTool(id, { enabled: nextEnabled });
  }

  async unregisterTool(id: string): Promise<void> {
    const runtime = this.registry.getById(id);
    const dbDoc = await this.repo.findById(id);

    if (!runtime && !dbDoc) {
      throw new NotFoundError(`Tool "${id}" not found`, 'TOOL_NOT_FOUND');
    }

    if (runtime) {
      this.registry.unregisterById(id);
    }
    if (dbDoc) {
      await this.repo.deleteById(id);
    }
  }
}
