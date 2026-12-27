import { env } from '../../../config/env.js';
import { createChildLogger } from '../../../config/logger.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../common/errors/AppError.js';
import type { MCPTransportType } from '../../../config/constants.js';
import { decryptSecret, encryptSecret } from '../../../common/utils/encryption.js';
import { validateRemoteUrl, validateStdioCommand } from '../../../common/utils/ssrf.js';
import type { IMCPServer } from '../../../database/models/MCPServer.js';
import { MCPServerRepository } from '../../../database/repositories/MCPServerRepository.js';
import { ToolRepository } from '../../../database/repositories/ToolRepository.js';
import type { MCPClientManager } from '../manager/MCPClientManager.js';
import type { MCPConnectionParams } from '../clients/MCPClientWrapper.js';

const log = createChildLogger('MCPService');

export interface RegisterMCPServerInput {
  name: string;
  description?: string;
  transport: MCPTransportType;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  enabled?: boolean;
}

export class MCPService {
  constructor(
    private readonly serverRepo: MCPServerRepository,
    private readonly toolRepo: ToolRepository,
    private readonly manager: MCPClientManager,
  ) {}

  private buildConnectionParams(server: IMCPServer): MCPConnectionParams {
    const cfg = server.connectionConfiguration;
    let headers: Record<string, string> | undefined;
    let serverEnv: Record<string, string> | undefined;

    if (cfg.encryptedHeaders) {
      headers = JSON.parse(decryptSecret(cfg.encryptedHeaders)) as Record<string, string>;
    }
    if (cfg.encryptedEnv) {
      serverEnv = JSON.parse(decryptSecret(cfg.encryptedEnv)) as Record<string, string>;
    }

    return {
      serverId: server._id.toString(),
      name: server.name,
      transport: server.transport,
      command: cfg.command,
      args: cfg.args,
      cwd: cfg.cwd,
      env: serverEnv,
      url: cfg.url,
      headers,
      timeoutMs: cfg.timeoutMs,
    };
  }

  async registerServer(userId: string, input: RegisterMCPServerInput): Promise<IMCPServer> {
    if (await this.serverRepo.findByName(input.name)) {
      throw new ConflictError(
        `MCP server with name "${input.name}" already exists`,
        'DUPLICATE_MCP_SERVER',
      );
    }

    if (input.transport === 'stdio') {
      if (!input.command) {
        throw new BadRequestError('stdio MCP servers require a "command"', 'INVALID_MCP_CONFIG');
      }
      validateStdioCommand(input.command, input.args ?? [], env.MCP_ALLOWED_STDIO_COMMANDS);
    } else if (input.transport === 'streamable-http') {
      if (!input.url) {
        throw new BadRequestError(
          'streamable-http MCP servers require a "url"',
          'INVALID_MCP_CONFIG',
        );
      }
      await validateRemoteUrl(input.url, { allowPrivateUrls: env.MCP_ALLOW_PRIVATE_URLS });
    }

    const encryptedHeaders =
      input.headers && Object.keys(input.headers).length > 0
        ? encryptSecret(JSON.stringify(input.headers))
        : undefined;
    const encryptedEnv =
      input.env && Object.keys(input.env).length > 0
        ? encryptSecret(JSON.stringify(input.env))
        : undefined;

    return this.serverRepo.create({
      userId,
      name: input.name,
      description: input.description,
      transport: input.transport,
      enabled: input.enabled ?? true,
      connectionConfiguration: {
        command: input.command,
        args: input.args,
        cwd: input.cwd,
        encryptedEnv,
        url: input.url,
        encryptedHeaders,
        hasHeaders: Boolean(encryptedHeaders),
        timeoutMs: input.timeoutMs,
      },
    });
  }

  async listServers(): Promise<IMCPServer[]> {
    return this.serverRepo.list();
  }

  async getServerById(id: string): Promise<IMCPServer> {
    const server = await this.serverRepo.findById(id);
    if (!server) {
      throw new NotFoundError(`MCP server "${id}" not found`, 'MCP_SERVER_NOT_FOUND');
    }
    return server;
  }

  async connectServer(id: string): Promise<IMCPServer> {
    const server = await this.serverRepo.findById(id, true);
    if (!server) {
      throw new NotFoundError(`MCP server "${id}" not found`, 'MCP_SERVER_NOT_FOUND');
    }
    if (!server.enabled) {
      throw new BadRequestError(
        `MCP server "${server.name}" is disabled. Enable it before connecting.`,
        'MCP_SERVER_DISABLED',
      );
    }

    await this.serverRepo.updateStatus(id, 'connecting');

    try {
      const params = this.buildConnectionParams(server);
      const state = await this.manager.connect(params, {
        enabled: server.enabled,
        persistTool: async (tool) => {
          const doc = await this.toolRepo.upsertByName({
            name: tool.registeredName,
            description: tool.description || `MCP tool "${tool.name}" from "${server.name}"`,
            type: 'mcp',
            inputSchema: tool.inputSchema ?? { type: 'object', properties: {} },
            enabled: true,
            configuration: {
              originalToolName: tool.name,
              serverName: server.name,
            },
            permissions: ['tools:use'],
            mcpServerId: server._id.toString(),
            sourceName: server.name,
          });
          return doc._id.toString();
        },
      });

      const updated = await this.serverRepo.updateStatus(id, 'connected', {
        lastConnectedAt: state.lastConnectedAt,
        lastError: '',
        discoveredTools: state.discoveredTools.map((t) => ({
          name: t.name,
          registeredName: t.registeredName,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      });

      return updated ?? server;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to connect';
      await this.serverRepo.updateStatus(id, 'error', { lastError: message });
      throw err;
    }
  }

  async disconnectServer(id: string): Promise<IMCPServer> {
    const server = await this.serverRepo.findById(id);
    if (!server) {
      throw new NotFoundError(`MCP server "${id}" not found`, 'MCP_SERVER_NOT_FOUND');
    }

    if (this.manager.getConnectionState(id)) {
      await this.manager.disconnect(id);
    }

    const updated = await this.serverRepo.updateStatus(id, 'disconnected');
    return updated ?? server;
  }

  async getServerTools(id: string) {
    const server = await this.getServerById(id);
    return {
      serverId: server._id.toString(),
      serverName: server.name,
      enabled: server.enabled,
      connectionStatus: server.connectionStatus,
      tools: server.discoveredTools,
    };
  }

  async toggleServer(id: string, enabled?: boolean): Promise<IMCPServer> {
    const server = await this.getServerById(id);
    const nextEnabled = typeof enabled === 'boolean' ? enabled : !server.enabled;
    const updated = await this.serverRepo.setEnabled(id, nextEnabled);
    this.manager.setServerEnabled(id, nextEnabled);

    if (!nextEnabled && this.manager.getConnectionState(id)?.status === 'connected') {
      await this.disconnectServer(id);
      return (await this.getServerById(id));
    }

    return updated ?? server;
  }

  async deleteServer(id: string): Promise<void> {
    const server = await this.getServerById(id);

    if (this.manager.getConnectionState(id)) {
      await this.manager.disconnect(id);
    }

    await this.toolRepo.deleteByMCPServerId(id);
    await this.serverRepo.deleteById(id);
    log.info({ serverId: id, serverName: server.name }, 'Deleted MCP server and its tools');
  }

  async autoConnectEnabledServers(): Promise<void> {
    const servers = await this.serverRepo.list({ enabled: true });
    for (const server of servers) {
      try {
        await this.connectServer(server._id.toString());
      } catch (err) {
        log.warn(
          { serverName: server.name, error: err instanceof Error ? err.message : String(err) },
          'Auto-connect failed for MCP server',
        );
      }
    }
  }
}
