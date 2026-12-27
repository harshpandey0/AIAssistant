import { describe, expect, it, vi } from 'vitest';
import { ToolRegistry } from '../src/modules/tools/registry/ToolRegistry.js';
import { ToolManager } from '../src/modules/tools/manager/ToolManager.js';
import {
  MCPClientManager,
  buildMCPToolName,
} from '../src/modules/mcp/manager/MCPClientManager.js';
import type { IMCPClientAdapter } from '../src/modules/mcp/clients/MCPClientWrapper.js';
import type { AuthenticatedUser } from '../src/common/types/index.js';

const testUser: AuthenticatedUser = {
  id: '507f1f77bcf86cd799439011',
  email: 'dev@example.com',
  name: 'Dev',
  role: 'user',
  permissions: ['tools:use'],
};

function createMockMCPClient(overrides: Partial<IMCPClientAdapter> = {}): IMCPClientAdapter {
  return {
    connect: vi.fn().mockResolvedValue(undefined),
    listTools: vi.fn().mockResolvedValue([
      {
        name: 'search_docs',
        description: 'Search documentation',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      },
    ]),
    callTool: vi.fn().mockResolvedValue({
      content: 'Matched doc: Getting Started',
      data: [{ title: 'Getting Started' }],
    }),
    close: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('MCPClientManager', () => {
  it('connects, discovers tools, avoids duplicates on reconnect, and executes MCP tools', async () => {
    const registry = new ToolRegistry();
    const toolManager = new ToolManager(registry);
    const mockClient = createMockMCPClient();
    const manager = new MCPClientManager(registry, () => mockClient);

    const state = await manager.connect(
      { serverId: 'srv-1', name: 'docs-server', transport: 'streamable-http', url: 'https://mcp.example.com' },
      { maxRetries: 0 },
    );

    const expectedToolName = buildMCPToolName('docs-server', 'search_docs');
    expect(state.status).toBe('connected');
    expect(state.discoveredTools).toHaveLength(1);
    expect(registry.has(expectedToolName)).toBe(true);

    // Reconnect should not duplicate tools
    await manager.connect(
      { serverId: 'srv-1', name: 'docs-server', transport: 'streamable-http', url: 'https://mcp.example.com' },
      { maxRetries: 0 },
    );
    expect(registry.list({ mcpServerId: 'srv-1' })).toHaveLength(1);

    // Execute via ToolManager
    const execResult = await toolManager.executeToolCall(
      { id: 'call_mcp_1', name: expectedToolName, arguments: { query: 'auth' } },
      { user: testUser },
    );
    expect(execResult.success).toBe(true);
    expect(execResult.content).toContain('Getting Started');
    expect(mockClient.callTool).toHaveBeenCalledWith('search_docs', { query: 'auth' }, expect.any(Number));

    // Server-level disable blocks exposure and execution
    manager.setServerEnabled('srv-1', false);
    expect(toolManager.getAvailableTools(testUser)).toHaveLength(0);
    const blocked = await toolManager.executeToolCall(
      { id: 'call_mcp_2', name: expectedToolName, arguments: { query: 'auth' } },
      { user: testUser },
    );
    expect(blocked.success).toBe(false);
    expect(blocked.error).toMatch(/disabled/i);

    // Disconnect cleanly removes discovered tools
    await manager.disconnect('srv-1');
    expect(registry.has(expectedToolName)).toBe(false);
    expect(mockClient.close).toHaveBeenCalled();
  });

  it('retries failed connections before surfacing MCPConnectionError', async () => {
    const registry = new ToolRegistry();
    const connectMock = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const manager = new MCPClientManager(registry, () =>
      createMockMCPClient({ connect: connectMock }),
    );

    await expect(
      manager.connect(
        { serverId: 'srv-fail', name: 'bad-server', transport: 'streamable-http', url: 'https://bad.example.com' },
        { maxRetries: 2, baseDelayMs: 10 },
      ),
    ).rejects.toThrow(/Failed to connect/i);

    expect(connectMock).toHaveBeenCalledTimes(3);
    expect(manager.getConnectionState('srv-fail')?.status).toBe('error');
  });

  it('cleanly disconnects all servers during shutdown', async () => {
    const registry = new ToolRegistry();
    const c1 = createMockMCPClient();
    const c2 = createMockMCPClient();
    let idx = 0;
    const manager = new MCPClientManager(registry, () => (idx++ === 0 ? c1 : c2));

    await manager.connect({ serverId: 's1', name: 'one', transport: 'stdio', command: 'node' }, { maxRetries: 0 });
    await manager.connect({ serverId: 's2', name: 'two', transport: 'stdio', command: 'node' }, { maxRetries: 0 });
    await manager.disconnectAll();

    expect(c1.close).toHaveBeenCalled();
    expect(c2.close).toHaveBeenCalled();
    expect(registry.list()).toHaveLength(0);
  });
});
