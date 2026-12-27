import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { JSONSchemaObject } from '../../../common/types/index.js';
import type { MCPTransportType } from '../../../config/constants.js';
import { env } from '../../../config/env.js';
import { validateRemoteUrl, validateStdioCommand } from '../../../common/utils/ssrf.js';
import { withTimeout } from '../../../common/utils/timeout.js';

export interface MCPConnectionParams {
  serverId: string;
  name: string;
  transport: MCPTransportType;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface MCPToolDescriptor {
  name: string;
  description: string;
  inputSchema: JSONSchemaObject;
}

export interface MCPCallToolResult {
  content: string;
  data: unknown;
  isError?: boolean;
}

export interface IMCPClientAdapter {
  connect(): Promise<void>;
  listTools(): Promise<MCPToolDescriptor[]>;
  callTool(name: string, args: Record<string, unknown>, timeoutMs?: number): Promise<MCPCallToolResult>;
  close(): Promise<void>;
}

function formatMCPContent(result: { content?: unknown[]; structuredContent?: unknown; isError?: boolean }): string {
  if (result.structuredContent !== undefined) {
    return JSON.stringify(result.structuredContent);
  }
  if (!Array.isArray(result.content) || result.content.length === 0) {
    return '';
  }
  const parts: string[] = [];
  for (const item of result.content) {
    if (typeof item === 'string') {
      parts.push(item);
    } else if (item && typeof item === 'object') {
      const typed = item as { type?: string; text?: string };
      if (typed.type === 'text' && typeof typed.text === 'string') {
        parts.push(typed.text);
      } else {
        parts.push(JSON.stringify(item));
      }
    }
  }
  return parts.join('\n');
}

export class SDKMCPClientAdapter implements IMCPClientAdapter {
  private client?: Client;
  private transport?: Transport;

  constructor(private readonly params: MCPConnectionParams) {}

  async connect(): Promise<void> {
    const timeoutMs = this.params.timeoutMs ?? env.MCP_CONNECT_TIMEOUT_MS;

    if (this.params.transport === 'stdio') {
      const validated = validateStdioCommand(
        this.params.command ?? '',
        this.params.args ?? [],
        env.MCP_ALLOWED_STDIO_COMMANDS,
      );

      this.transport = new StdioClientTransport({
        command: validated.command,
        args: validated.args,
        cwd: this.params.cwd,
        env: this.params.env
          ? { ...(process.env as Record<string, string>), ...this.params.env }
          : undefined,
      });
    } else {
      const url = await validateRemoteUrl(this.params.url ?? '', {
        allowPrivateUrls: env.MCP_ALLOW_PRIVATE_URLS,
      });

      this.transport = new StreamableHTTPClientTransport(url, {
        requestInit: this.params.headers ? { headers: this.params.headers } : undefined,
      });
    }

    this.client = new Client(
      {
        name: 'modular-ai-assistant-backend',
        version: '1.0.0',
      },
      {
        capabilities: {},
      },
    );

    await withTimeout(
      () => this.client!.connect(this.transport!),
      timeoutMs,
      `MCP connect (${this.params.name})`,
    );
  }

  async listTools(): Promise<MCPToolDescriptor[]> {
    if (!this.client) {
      throw new Error(`MCP client "${this.params.name}" is not connected`);
    }

    const timeoutMs = this.params.timeoutMs ?? env.MCP_CONNECT_TIMEOUT_MS;
    const result = await withTimeout(
      () => this.client!.listTools(),
      timeoutMs,
      `MCP listTools (${this.params.name})`,
    );

    return (result.tools ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description ?? '',
      inputSchema:
        (tool.inputSchema as JSONSchemaObject) ?? { type: 'object', properties: {} },
    }));
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs: number = env.MCP_TOOL_TIMEOUT_MS,
  ): Promise<MCPCallToolResult> {
    if (!this.client) {
      throw new Error(`MCP client "${this.params.name}" is not connected`);
    }

    const result = (await withTimeout(
      () =>
        this.client!.callTool({
          name,
          arguments: args,
        }),
      timeoutMs,
      `MCP callTool ${this.params.name}/${name}`,
    )) as { content?: unknown[]; structuredContent?: unknown; isError?: boolean };

    const content = formatMCPContent(result);
    if (result.isError) {
      throw new Error(content || `MCP tool "${name}" reported an error`);
    }

    return {
      content,
      data: result.structuredContent ?? result.content ?? content,
      isError: result.isError,
    };
  }

  async close(): Promise<void> {
    try {
      await this.client?.close();
    } catch {
      // Ignore close errors during cleanup
    }
    try {
      await this.transport?.close();
    } catch {
      // Ignore transport close errors during cleanup
    }
    this.client = undefined;
    this.transport = undefined;
  }
}

export type MCPClientFactory = (params: MCPConnectionParams) => IMCPClientAdapter;
