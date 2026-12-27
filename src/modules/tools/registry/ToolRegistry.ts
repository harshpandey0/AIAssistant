import crypto from 'node:crypto';
import type { AuthenticatedUser, ToolDefinition } from '../../../common/types/index.js';
import type { ToolType } from '../../../config/constants.js';
import { ConflictError, NotFoundError } from '../../../common/errors/AppError.js';
import { hasPermission } from '../../../common/middleware/auth.js';
import {
  toToolDefinition,
  type RegisteredTool,
  type ToolModule,
} from '../interfaces/Tool.js';

export interface ToolAccessFilter {
  user?: AuthenticatedUser;
  enabledOnly?: boolean;
  conversationTools?: string[];
  type?: ToolType;
  mcpServerId?: string;
}

export type MCPServerEnabledChecker = (serverId: string) => boolean;

/**
 * Centralized runtime registry for all tools (builtin, custom HTTP, and MCP-discovered).
 * Completely decoupled from chat services and AI providers.
 */
export class ToolRegistry {
  private readonly toolsByName = new Map<string, RegisteredTool>();
  private readonly nameById = new Map<string, string>();
  private mcpServerEnabledChecker?: MCPServerEnabledChecker;

  public setMCPServerEnabledChecker(checker: MCPServerEnabledChecker): void {
    this.mcpServerEnabledChecker = checker;
  }

  public isMCPServerEnabled(serverId?: string): boolean {
    if (!serverId) return true;
    if (!this.mcpServerEnabledChecker) return true;
    return this.mcpServerEnabledChecker(serverId);
  }

  register(module: ToolModule, options: { id?: string; overwrite?: boolean } = {}): RegisteredTool {
    const existing = this.toolsByName.get(module.name);
    if (existing && !options.overwrite) {
      throw new ConflictError(
        `Tool "${module.name}" is already registered`,
        'DUPLICATE_TOOL',
      );
    }

    const now = new Date();
    const id = options.id ?? existing?.id ?? crypto.randomUUID();
    const record: RegisteredTool = {
      id,
      name: module.name,
      description: module.description,
      inputSchema: module.inputSchema,
      type: module.type,
      enabled: module.enabled ?? existing?.enabled ?? true,
      configuration: module.configuration ?? existing?.configuration ?? {},
      permissions: module.permissions ?? existing?.permissions ?? ['tools:use'],
      mcpServerId: module.mcpServerId,
      sourceName: module.sourceName,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      execute: module.execute,
    };

    if (existing && existing.id !== id) {
      this.nameById.delete(existing.id);
    }
    this.toolsByName.set(record.name, record);
    this.nameById.set(record.id, record.name);
    return record;
  }

  unregisterByName(name: string): boolean {
    const existing = this.toolsByName.get(name);
    if (!existing) return false;
    this.toolsByName.delete(name);
    this.nameById.delete(existing.id);
    return true;
  }

  unregisterById(id: string): boolean {
    const name = this.nameById.get(id);
    if (!name) return false;
    return this.unregisterByName(name);
  }

  unregisterByMCPServerId(serverId: string): number {
    let removed = 0;
    for (const tool of Array.from(this.toolsByName.values())) {
      if (tool.mcpServerId === serverId) {
        this.unregisterByName(tool.name);
        removed += 1;
      }
    }
    return removed;
  }

  getByName(name: string): RegisteredTool | undefined {
    return this.toolsByName.get(name);
  }

  getById(id: string): RegisteredTool | undefined {
    const name = this.nameById.get(id);
    return name ? this.toolsByName.get(name) : undefined;
  }

  has(name: string): boolean {
    return this.toolsByName.has(name);
  }

  setEnabled(identifier: string, enabled: boolean): RegisteredTool {
    const tool = this.getById(identifier) ?? this.getByName(identifier);
    if (!tool) {
      throw new NotFoundError(`Tool "${identifier}" is not registered`, 'TOOL_NOT_FOUND');
    }
    tool.enabled = enabled;
    tool.updatedAt = new Date();
    return tool;
  }

  updateMetadata(
    identifier: string,
    updates: Partial<Pick<RegisteredTool, 'description' | 'inputSchema' | 'configuration' | 'permissions' | 'enabled'>>,
  ): RegisteredTool {
    const tool = this.getById(identifier) ?? this.getByName(identifier);
    if (!tool) {
      throw new NotFoundError(`Tool "${identifier}" is not registered`, 'TOOL_NOT_FOUND');
    }
    if (updates.description !== undefined) tool.description = updates.description;
    if (updates.inputSchema !== undefined) tool.inputSchema = updates.inputSchema;
    if (updates.configuration !== undefined) tool.configuration = updates.configuration;
    if (updates.permissions !== undefined) tool.permissions = updates.permissions;
    if (updates.enabled !== undefined) tool.enabled = updates.enabled;
    tool.updatedAt = new Date();
    return tool;
  }

  list(filter: ToolAccessFilter = {}): RegisteredTool[] {
    const all = Array.from(this.toolsByName.values());
    const allowSet =
      filter.conversationTools && filter.conversationTools.length > 0
        ? new Set(filter.conversationTools)
        : undefined;

    return all
      .filter((tool) => {
        if (filter.type && tool.type !== filter.type) return false;
        if (filter.mcpServerId && tool.mcpServerId !== filter.mcpServerId) return false;
        if (filter.enabledOnly) {
          if (!tool.enabled) return false;
          if (!this.isMCPServerEnabled(tool.mcpServerId)) return false;
        }
        if (allowSet && !allowSet.has(tool.name) && !allowSet.has(tool.id)) return false;
        if (filter.user && !hasPermission(filter.user, tool.permissions)) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Returns only enabled, authorized tool definitions permitted for the given user and conversation.
   */
  getPermittedDefinitions(
    user: AuthenticatedUser,
    conversationTools?: string[],
  ): ToolDefinition[] {
    return this.list({
      user,
      enabledOnly: true,
      conversationTools,
    }).map(toToolDefinition);
  }

  clear(): void {
    this.toolsByName.clear();
    this.nameById.clear();
  }
}
