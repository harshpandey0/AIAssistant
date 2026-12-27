import { env } from '../../../config/env.js';
import { createChildLogger } from '../../../config/logger.js';
import { MCPConnectionError, NotFoundError } from '../../../common/errors/AppError.js';
import type { MCPConnectionStatus } from '../../../config/constants.js';
import { sleep } from '../../../common/utils/timeout.js';
import type { ToolRegistry } from '../../tools/registry/ToolRegistry.js';
import {
  SDKMCPClientAdapter,
  type IMCPClientAdapter,
  type MCPClientFactory,
  type MCPConnectionParams,
  type MCPToolDescriptor,
} from '../clients/MCPClientWrapper.js';

const log = createChildLogger('MCPClientManager');

export interface ManagedMCPConnection {
  serverId: string;
  name: string;
  enabled: boolean;
  status: MCPConnectionStatus;
  client?: IMCPClientAdapter;
  discoveredTools: Array<MCPToolDescriptor & { registeredName: string }>;
  lastError?: string;
  lastConnectedAt?: Date;
}

/**
 * Generates a unique, provider-safe tool name compatible with OpenAI/Gemini/Claude naming rules.
 * Matches `^[a-zA-Z0-9_-]{1,64}$`.
 */
export function buildMCPToolName(serverName: string, toolName: string): string {
  const safeServer = serverName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTool = toolName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const combined = `mcp_${safeServer}__${safeTool}`;
  return combined.slice(0, 64);
}

/**
 * Manages lifecycle, dynamic tool discovery, reconnection, and clean shutdown for MCP servers.
 * Integrates discovered tools into the centralized ToolRegistry with duplicate protection.
 */
export class MCPClientManager {
  private readonly connections = new Map<string, ManagedMCPConnection>();
  private readonly clientFactory: MCPClientFactory;

  constructor(
    private readonly toolRegistry: ToolRegistry,
    clientFactory?: MCPClientFactory,
  ) {
    this.clientFactory = clientFactory ?? ((params) => new SDKMCPClientAdapter(params));

    // Dynamically enforce server-level enable/disable inside ToolRegistry
    this.toolRegistry.setMCPServerEnabledChecker((serverId) => {
      const conn = this.connections.get(serverId);
      if (!conn) return true;
      return conn.enabled && conn.status === 'connected';
    });
  }

  public setServerEnabled(serverId: string, enabled: boolean): void {
    const conn = this.connections.get(serverId);
    if (conn) {
      conn.enabled = enabled;
    }
  }

  public getConnectionState(serverId: string): ManagedMCPConnection | undefined {
    return this.connections.get(serverId);
  }

  public listConnections(): ManagedMCPConnection[] {
    return Array.from(this.connections.values());
  }

  async connect(
    params: MCPConnectionParams,
    options: {
      enabled?: boolean;
      maxRetries?: number;
      baseDelayMs?: number;
      persistTool?: (tool: MCPToolDescriptor & { registeredName: string }) => Promise<string | undefined>;
    } = {},
  ): Promise<ManagedMCPConnection> {
    const maxRetries = options.maxRetries ?? env.MCP_MAX_RECONNECT_ATTEMPTS;
    const baseDelayMs = options.baseDelayMs ?? env.MCP_RECONNECT_BASE_DELAY_MS;

    // Close existing connection cleanly before reconnecting
    if (this.connections.get(params.serverId)?.client) {
      await this.disconnect(params.serverId);
    }

    const state: ManagedMCPConnection = {
      serverId: params.serverId,
      name: params.name,
      enabled: options.enabled ?? true,
      status: 'connecting',
      discoveredTools: [],
    };
    this.connections.set(params.serverId, state);

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (attempt > 0) {
        state.status = 'reconnecting';
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        log.warn(
          { serverId: params.serverId, serverName: params.name, attempt, delayMs: delay },
          'Retrying MCP server connection',
        );
        await sleep(delay);
      }

      const client = this.clientFactory(params);
      try {
        await client.connect();
        const discovered = await client.listTools();

        state.client = client;
        state.status = 'connected';
        state.lastConnectedAt = new Date();
        state.lastError = undefined;

        // Avoid stale/duplicate registrations from previous connections
        this.toolRegistry.unregisterByMCPServerId(params.serverId);

        const registeredList: Array<MCPToolDescriptor & { registeredName: string }> = [];
        for (const tool of discovered) {
          const registeredName = buildMCPToolName(params.name, tool.name);
          const entry = { ...tool, registeredName };
          registeredList.push(entry);

          const persistedId = options.persistTool ? await options.persistTool(entry) : undefined;

          this.toolRegistry.register(
            {
              name: registeredName,
              description: tool.description || `MCP tool "${tool.name}" from server "${params.name}"`,
              type: 'mcp',
              inputSchema: tool.inputSchema ?? { type: 'object', properties: {} },
              enabled: true,
              permissions: ['tools:use'],
              mcpServerId: params.serverId,
              sourceName: params.name,
              configuration: {
                originalToolName: tool.name,
                serverName: params.name,
              },
              execute: async (args, context) => {
                const res = await this.executeTool(
                  params.serverId,
                  tool.name,
                  args,
                  context.timeoutMs,
                );
                return { content: res.content, data: res.data };
              },
            },
            { id: persistedId, overwrite: true },
          );
        }

        state.discoveredTools = registeredList;
        log.info(
          {
            serverId: params.serverId,
            serverName: params.name,
            toolCount: registeredList.length,
          },
          'Connected to MCP server and registered tools',
        );
        return state;
      } catch (err) {
        lastError = err;
        await client.close();
      }
    }

    const message = lastError instanceof Error ? lastError.message : 'Unknown MCP connection error';
    state.status = 'error';
    state.lastError = message;
    state.client = undefined;
    log.error(
      { serverId: params.serverId, serverName: params.name, error: message },
      'Failed to connect to MCP server',
    );
    throw new MCPConnectionError(
      `Failed to connect to MCP server "${params.name}": ${message}`,
      'MCP_CONNECTION_ERROR',
    );
  }

  async executeTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    timeoutMs: number = env.MCP_TOOL_TIMEOUT_MS,
  ) {
    const conn = this.connections.get(serverId);
    if (!conn || !conn.client || conn.status !== 'connected') {
      throw new MCPConnectionError(`MCP server "${serverId}" is not connected`, 'MCP_NOT_CONNECTED');
    }
    if (!conn.enabled) {
      throw new MCPConnectionError(`MCP server "${conn.name}" is disabled`, 'MCP_SERVER_DISABLED');
    }
    return conn.client.callTool(toolName, args, timeoutMs);
  }

  async disconnect(serverId: string): Promise<void> {
    const conn = this.connections.get(serverId);
    if (!conn) {
      throw new NotFoundError(`MCP server "${serverId}" has no active connection`, 'MCP_SERVER_NOT_FOUND');
    }

    if (conn.client) {
      await conn.client.close();
    }

    conn.client = undefined;
    conn.status = 'disconnected';
    this.toolRegistry.unregisterByMCPServerId(serverId);
    log.info({ serverId, serverName: conn.name }, 'Disconnected MCP server and unregistered tools');
  }

  async disconnectAll(): Promise<void> {
    const ids = Array.from(this.connections.keys());
    await Promise.allSettled(ids.map((id) => this.disconnect(id)));
    log.info({ count: ids.length }, 'Closed all MCP server connections');
  }
}
