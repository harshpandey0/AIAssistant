import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/common/middleware/auth.js';
import { ProviderRegistry } from '../src/modules/providers/services/ProviderRegistry.js';
import { ToolRegistry } from '../src/modules/tools/registry/ToolRegistry.js';
import { calculatorTool } from '../src/modules/tools/builtin/calculator/calculatorTool.js';
import type { AIProvider, ProviderRequest, ProviderResponse } from '../src/modules/providers/interfaces/AIProvider.js';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { encryptSecret } from '../src/common/utils/encryption.js';

function createInMemoryRepos() {
  const conversations = new Map<string, any>();
  const messages: any[] = [];
  const providerConfigs = new Map<string, any>();
  const tools = new Map<string, any>();

  return {
    conversationRepo: {
      create: vi.fn(async (input: any) => {
        const id = new mongoose.Types.ObjectId();
        const doc = {
          _id: id,
          id: id.toString(),
          ...input,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        conversations.set(doc.id, doc);
        return doc;
      }),
      findByIdAndUser: vi.fn(async (id: string, userId: string) => {
        const doc = conversations.get(id);
        return doc && doc.userId === userId ? doc : null;
      }),
      listByUser: vi.fn(async (userId: string, page: number, limit: number) => {
        const items = Array.from(conversations.values()).filter((c) => c.userId === userId);
        return { items, total: items.length, page, limit, totalPages: 1 };
      }),
      updateByIdAndUser: vi.fn(async (id: string, userId: string, updates: any) => {
        const doc = conversations.get(id);
        if (!doc || doc.userId !== userId) return null;
        Object.assign(doc, updates, { updatedAt: new Date() });
        return doc;
      }),
      touch: vi.fn(async () => {}),
      deleteByIdAndUser: vi.fn(async (id: string, userId: string) => {
        const doc = conversations.get(id);
        if (!doc || doc.userId !== userId) return false;
        return conversations.delete(id);
      }),
    },
    messageRepo: {
      create: vi.fn(async (input: any) => {
        const id = new mongoose.Types.ObjectId();
        const doc = { _id: id, id: id.toString(), ...input, createdAt: new Date(), updatedAt: new Date() };
        messages.push(doc);
        return doc;
      }),
      findAllByConversation: vi.fn(async (conversationId: string, userId: string) =>
        messages.filter((m) => m.conversationId === conversationId && m.userId === userId),
      ),
      listByConversation: vi.fn(async (conversationId: string, userId: string, page: number, limit: number) => {
        const items = messages.filter((m) => m.conversationId === conversationId && m.userId === userId);
        return { items, total: items.length, page, limit, totalPages: 1 };
      }),
      deleteByConversation: vi.fn(async () => 0),
    },
    providerConfigRepo: {
      findByUserAndProvider: vi.fn(async (userId: string, provider: string) =>
        providerConfigs.get(`${userId}:${provider}`) ?? null,
      ),
      listByUser: vi.fn(async (userId: string) =>
        Array.from(providerConfigs.values()).filter((c) => c.userId === userId),
      ),
      upsert: vi.fn(async (data: any) => {
        const id = new mongoose.Types.ObjectId();
        const doc = { _id: id, ...data, createdAt: new Date(), updatedAt: new Date() };
        providerConfigs.set(`${data.userId}:${data.provider}`, doc);
        return doc;
      }),
      deleteByUserAndProvider: vi.fn(async (userId: string, provider: string) =>
        providerConfigs.delete(`${userId}:${provider}`),
      ),
    },
    toolRepo: {
      findById: vi.fn(async (id: string) => tools.get(id) ?? null),
      findByName: vi.fn(async (name: string) =>
        Array.from(tools.values()).find((t) => t.name === name) ?? null,
      ),
      create: vi.fn(async (input: any) => {
        const id = new mongoose.Types.ObjectId();
        const doc = { _id: id, ...input, createdAt: new Date(), updatedAt: new Date() };
        tools.set(id.toString(), doc);
        return doc;
      }),
      updateById: vi.fn(async (id: string, updates: any) => {
        const existing = tools.get(id);
        if (!existing) return null;
        Object.assign(existing, updates, { updatedAt: new Date() });
        return existing;
      }),
      deleteById: vi.fn(async (id: string) => tools.delete(id) ?? null),
      deleteByMCPServerId: vi.fn(async () => 0),
    },
  };
}

describe('Chat Workflow & REST API Integration', () => {
  const user: AuthenticatedUser = {
    id: new mongoose.Types.ObjectId().toString(),
    email: 'tester@example.com',
    name: 'Tester',
    role: 'user',
    permissions: ['tools:use'],
  };
  const token = signAccessToken(user);

  function buildTestApp(generateImpl: (req: ProviderRequest) => Promise<ProviderResponse>) {
    const providerRegistry = new ProviderRegistry();
    const mockProvider: AIProvider = {
      name: 'openai',
      displayName: 'Mock OpenAI',
      defaultModel: 'gpt-4o-mini',
      supportsTools: () => true,
      supportsStreaming: () => true,
      getAvailableModels: () => [],
      getDescriptor: () => ({
        id: 'openai',
        name: 'Mock OpenAI',
        defaultModel: 'gpt-4o-mini',
        supportsTools: true,
        supportsStreaming: true,
        models: [],
      }),
      generateResponse: vi.fn(generateImpl),
      async *streamResponse(req) {
        const res = await generateImpl(req);
        if (res.content) yield { type: 'text_delta', text: res.content };
        yield { type: 'done', response: res };
      },
    };
    providerRegistry.register(mockProvider);

    const toolRegistry = new ToolRegistry();
    toolRegistry.register(calculatorTool, { id: new mongoose.Types.ObjectId().toString() });

    const repos = createInMemoryRepos();
    const container = createApp({
      providerRegistry,
      toolRegistry,
      repositories: repos as any,
    });

    return { container, repos, mockProvider };
  }

  it('requires authentication on protected routes and exposes /health publicly', async () => {
    const { container } = buildTestApp(async () => ({
      content: 'ok',
      toolCalls: [],
      model: 'gpt-4o-mini',
      provider: 'openai',
    }));

    const health = await request(container.app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.data.status).toBe('ok');

    const unauth = await request(container.app).post('/api/v1/chat').send({ message: 'hi' });
    expect(unauth.status).toBe(401);
  });

  it('configures provider API key without ever returning the raw key', async () => {
    const { container } = buildTestApp(async () => ({
      content: 'ok',
      toolCalls: [],
      model: 'gpt-4o-mini',
      provider: 'openai',
    }));

    const rawKey = 'sk-super-secret-value-123456';
    const configureRes = await request(container.app)
      .post('/api/v1/providers/configure')
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'openai', apiKey: rawKey });

    expect(configureRes.status).toBe(200);
    expect(JSON.stringify(configureRes.body)).not.toContain(rawKey);
    expect(configureRes.body.data.keyHint).toBe('****3456');

    const listRes = await request(container.app)
      .get('/api/v1/providers/configurations')
      .set('Authorization', `Bearer ${token}`);

    expect(listRes.status).toBe(200);
    expect(JSON.stringify(listRes.body)).not.toContain(rawKey);
    expect(listRes.body.data[0]).not.toHaveProperty('encryptedApiKey');
  });

  it('executes full AI -> tool call -> tool result -> final AI response loop and persists messages', async () => {
    let callCount = 0;
    const { container, repos } = buildTestApp(async (req) => {
      callCount += 1;
      if (callCount === 1) {
        expect(req.tools?.map((t) => t.name)).toContain('calculator');
        return {
          content: '',
          toolCalls: [
            { id: 'call_calc_1', name: 'calculator', arguments: { expression: '(12 + 8) * 3' } },
          ],
          finishReason: 'tool_calls',
          model: 'gpt-4o-mini',
          provider: 'openai',
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        };
      }

      const toolMsg = req.messages.find((m) => m.role === 'tool');
      expect(toolMsg?.content).toContain('60');
      return {
        content: 'The result is 60.',
        toolCalls: [],
        finishReason: 'stop',
        model: 'gpt-4o-mini',
        provider: 'openai',
        usage: { inputTokens: 20, outputTokens: 6, totalTokens: 26 },
      };
    });

    await repos.providerConfigRepo.upsert({
      userId: user.id,
      provider: 'openai',
      encryptedApiKey: encryptSecret('sk-test-1234567890'),
      keyHint: '****7890',
      defaultModel: 'gpt-4o-mini',
      enabled: true,
    });

    const res = await request(container.app)
      .post('/api/v1/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Compute (12 + 8) * 3', provider: 'openai' });

    expect(res.status).toBe(200);
    expect(res.body.data.content).toBe('The result is 60.');
    expect(res.body.data.iterations).toBe(2);
    expect(res.body.data.toolExecutions).toHaveLength(1);
    expect(res.body.data.toolExecutions[0].success).toBe(true);
    expect(res.body.data.usage.totalTokens).toBe(41);

    // Conversation persisted: user + assistant(tool_call) + tool + assistant(final) = 4 messages
    const convId = res.body.data.conversationId;
    const msgsRes = await request(container.app)
      .get(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${token}`);

    expect(msgsRes.status).toBe(200);
    expect(msgsRes.body.data.items).toHaveLength(4);
    expect(msgsRes.body.data.items.map((m: any) => m.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
    ]);
  });

  it('streams SSE events on POST /api/v1/chat/stream', async () => {
    const { container, repos } = buildTestApp(async () => ({
      content: 'Hello from SSE!',
      toolCalls: [],
      model: 'gpt-4o-mini',
      provider: 'openai',
    }));

    await repos.providerConfigRepo.upsert({
      userId: user.id,
      provider: 'openai',
      encryptedApiKey: encryptSecret('sk-test-1234567890'),
      keyHint: '****7890',
      defaultModel: 'gpt-4o-mini',
      enabled: true,
    });

    const res = await request(container.app)
      .post('/api/v1/chat/stream')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Stream test' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: meta');
    expect(res.text).toContain('event: text_delta');
    expect(res.text).toContain('Hello from SSE!');
    expect(res.text).toContain('event: done');
  });
});
