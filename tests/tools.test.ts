import { describe, expect, it, vi } from 'vitest';
import { evaluateSafeMath } from '../src/modules/tools/builtin/calculator/safeMathEvaluator.js';
import { calculatorTool } from '../src/modules/tools/builtin/calculator/calculatorTool.js';
import { createWeatherTool } from '../src/modules/tools/builtin/weather/weatherTool.js';
import { ToolRegistry } from '../src/modules/tools/registry/ToolRegistry.js';
import { ToolManager } from '../src/modules/tools/manager/ToolManager.js';
import type { AuthenticatedUser } from '../src/common/types/index.js';

const standardUser: AuthenticatedUser = {
  id: '507f1f77bcf86cd799439011',
  email: 'user@example.com',
  name: 'Test User',
  role: 'user',
  permissions: ['tools:use'],
};

const restrictedUser: AuthenticatedUser = {
  id: '507f1f77bcf86cd799439012',
  email: 'limited@example.com',
  name: 'Limited User',
  role: 'user',
  permissions: [],
};

describe('Safe Calculator Evaluator', () => {
  it('supports basic arithmetic, precedence, parentheses, unary ops, and decimals', () => {
    expect(evaluateSafeMath('2 + 3 * 4')).toBe(14);
    expect(evaluateSafeMath('(2 + 3) * 4')).toBe(20);
    expect(evaluateSafeMath('10 / 4')).toBe(2.5);
    expect(evaluateSafeMath('0.1 + 0.2')).toBe(0.3);
    expect(evaluateSafeMath('2 ^ 3 ^ 2')).toBe(512);
    expect(evaluateSafeMath('-5 + +8')).toBe(3);
    expect(evaluateSafeMath('17 % 5')).toBe(2);
  });

  it('rejects division by zero and unsafe/non-math code', () => {
    expect(() => evaluateSafeMath('10 / 0')).toThrow('Division by zero');
    expect(() => evaluateSafeMath('process.exit(1)')).toThrow();
    expect(() => evaluateSafeMath('eval("1+1")')).toThrow();
    expect(() => evaluateSafeMath('require("fs")')).toThrow();
  });
});

describe('Weather Tool', () => {
  it('returns clear configuration error when OPENWEATHER_API_KEY is missing', async () => {
    const tool = createWeatherTool({ apiKey: '' });
    await expect(
      tool.execute(
        { location: 'London' },
        { user: standardUser, timeoutMs: 5000 },
      ),
    ).rejects.toThrow(/OPENWEATHER_API_KEY/i);
  });

  it('fetches and formats weather data from mocked external API', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        name: 'London',
        sys: { country: 'GB' },
        main: { temp: 16.5, feels_like: 15.8, humidity: 72, pressure: 1012 },
        weather: [{ main: 'Clouds', description: 'scattered clouds' }],
        wind: { speed: 4.1 },
      }),
    });

    const tool = createWeatherTool({
      apiKey: 'owm-test-key',
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    const result = await tool.execute(
      { location: 'London', units: 'metric' },
      { user: standardUser, timeoutMs: 5000 },
    );

    expect(mockFetch).toHaveBeenCalledOnce();
    const parsed = JSON.parse(result.content);
    expect(parsed).toMatchObject({
      location: 'London',
      country: 'GB',
      temperature: 16.5,
      unit: '°C',
      condition: 'Clouds',
    });
  });

  it('surfaces upstream weather API errors clearly', async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    const tool = createWeatherTool({
      apiKey: 'owm-test-key',
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    await expect(
      tool.execute(
        { location: 'Atlantis' },
        { user: standardUser, timeoutMs: 5000 },
      ),
    ).rejects.toThrow(/not found/i);
  });
});

describe('ToolRegistry & ToolManager', () => {
  it('registers, prevents duplicates, executes calculator, and toggles enable/disable', async () => {
    const registry = new ToolRegistry();
    const manager = new ToolManager(registry);

    registry.register(calculatorTool);
    expect(() => registry.register(calculatorTool)).toThrow(/already registered/i);

    const okResult = await manager.executeToolCall(
      { id: 'tc1', name: 'calculator', arguments: { expression: '(15 + 5) * 3' } },
      { user: standardUser },
    );
    expect(okResult.success).toBe(true);
    expect(JSON.parse(okResult.content).result).toBe(60);

    registry.setEnabled('calculator', false);
    expect(manager.getAvailableTools(standardUser)).toHaveLength(0);

    const disabledResult = await manager.executeToolCall(
      { id: 'tc2', name: 'calculator', arguments: { expression: '1+1' } },
      { user: standardUser },
    );
    expect(disabledResult.success).toBe(false);
    expect(disabledResult.error).toMatch(/disabled/i);
  });

  it('enforces schema validation, conversation allowlists, user permissions, and timeouts', async () => {
    const registry = new ToolRegistry();
    const manager = new ToolManager(registry);
    registry.register(calculatorTool);
    registry.register({
      name: 'admin_only',
      description: 'Privileged tool',
      type: 'custom',
      enabled: true,
      permissions: ['tools:admin'],
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({ content: 'secret' }),
    });
    registry.register({
      name: 'slow_tool',
      description: 'Hangs past timeout',
      type: 'custom',
      enabled: true,
      permissions: ['tools:use'],
      inputSchema: { type: 'object', properties: {} },
      execute: async () =>
        new Promise((resolve) => setTimeout(() => resolve({ content: 'late' }), 500)),
    });

    // Invalid schema input
    const badSchema = await manager.executeToolCall(
      { id: 't1', name: 'calculator', arguments: { expression: 123 } },
      { user: standardUser },
    );
    expect(badSchema.success).toBe(false);
    expect(badSchema.error).toMatch(/Invalid arguments/i);

    // Conversation-level restriction
    const allowedInConv = manager.getAvailableTools(standardUser, ['calculator']);
    expect(allowedInConv.map((t) => t.name)).toEqual(['calculator']);
    const blockedInConv = await manager.executeToolCall(
      { id: 't2', name: 'slow_tool', arguments: {} },
      { user: standardUser, conversationTools: ['calculator'] },
    );
    expect(blockedInConv.success).toBe(false);
    expect(blockedInConv.error).toMatch(/not enabled for this conversation/i);

    // User permission check
    const noPerm = await manager.executeToolCall(
      { id: 't3', name: 'calculator', arguments: { expression: '1+1' } },
      { user: restrictedUser },
    );
    expect(noPerm.success).toBe(false);
    expect(noPerm.error).toMatch(/permission/i);

    // Timeout enforcement
    const timedOut = await manager.executeToolCall(
      { id: 't4', name: 'slow_tool', arguments: {} },
      { user: standardUser, timeoutMs: 50 },
    );
    expect(timedOut.success).toBe(false);
    expect(timedOut.error).toMatch(/timed out/i);
  });
});
