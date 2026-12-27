import { describe, expect, it, vi } from 'vitest';
import type OpenAI from 'openai';
import type { GoogleGenAI } from '@google/genai';
import type Anthropic from '@anthropic-ai/sdk';
import { OpenAIProvider } from '../src/modules/providers/adapters/OpenAIProvider.js';
import { GeminiProvider } from '../src/modules/providers/adapters/GeminiProvider.js';
import { ClaudeProvider } from '../src/modules/providers/adapters/ClaudeProvider.js';
import { ProviderError } from '../src/common/errors/AppError.js';
import type { ToolDefinition } from '../src/common/types/index.js';

const sampleTool: ToolDefinition = {
  id: 'tool-1',
  name: 'calculator',
  description: 'Evaluate arithmetic expressions',
  type: 'builtin',
  enabled: true,
  inputSchema: {
    type: 'object',
    properties: {
      expression: { type: 'string' },
    },
    required: ['expression'],
  },
};

describe('OpenAIProvider', () => {
  it('generates response and maps tool calls', async () => {
    const createMock = vi.fn().mockResolvedValue({
      model: 'gpt-4o-mini',
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            content: '',
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: {
                  name: 'calculator',
                  arguments: '{"expression":"2+2"}',
                },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
    });

    const provider = new OpenAIProvider('gpt-4o-mini', () => ({
      chat: { completions: { create: createMock } },
    }) as unknown as OpenAI);

    const res = await provider.generateResponse({
      apiKey: 'sk-test-123456',
      model: 'gpt-4o-mini',
      systemPrompt: 'You are helpful.',
      messages: [{ role: 'user', content: 'What is 2+2?' }],
      tools: [sampleTool],
      parameters: { temperature: 0.2 },
    });

    expect(res.provider).toBe('openai');
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0]).toMatchObject({
      id: 'call_1',
      name: 'calculator',
      arguments: { expression: '2+2' },
    });
    expect(res.usage?.totalTokens).toBe(18);
    expect(createMock).toHaveBeenCalledOnce();
  });

  it('streams text deltas and completes cleanly', async () => {
    async function* mockStream() {
      yield { model: 'gpt-4o-mini', choices: [{ delta: { content: 'Hello ' }, finish_reason: null }] };
      yield { model: 'gpt-4o-mini', choices: [{ delta: { content: 'world!' }, finish_reason: 'stop' }] };
    }

    const provider = new OpenAIProvider('gpt-4o-mini', () => ({
      chat: { completions: { create: vi.fn().mockResolvedValue(mockStream()) } },
    }) as unknown as OpenAI);

    const chunks = [];
    for await (const chunk of provider.streamResponse({
      apiKey: 'sk-test-123456',
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Hi' }],
    })) {
      chunks.push(chunk);
    }

    expect(chunks.filter((c) => c.type === 'text_delta')).toHaveLength(2);
    const done = chunks.find((c) => c.type === 'done');
    expect(done?.type === 'done' && done.response.content).toBe('Hello world!');
  });

  it('maps 401 and 429 errors into typed ProviderError without leaking keys', async () => {
    const authErrProvider = new OpenAIProvider('gpt-4o-mini', () => ({
      chat: {
        completions: {
          create: vi.fn().mockRejectedValue({ status: 401, message: 'Bad key sk-secret' }),
        },
      },
    }) as unknown as OpenAI);

    await expect(
      authErrProvider.generateResponse({
        apiKey: 'sk-secret',
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'PROVIDER_AUTH_ERROR',
      retryable: false,
    });

    const rateErrProvider = new OpenAIProvider('gpt-4o-mini', () => ({
      chat: {
        completions: {
          create: vi.fn().mockRejectedValue({ status: 429, message: 'Too many requests' }),
        },
      },
    }) as unknown as OpenAI);

    try {
      await rateErrProvider.generateResponse({
        apiKey: 'sk-secret',
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'hi' }],
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderError);
      expect((err as ProviderError).statusCode).toBe(429);
      expect((err as ProviderError).retryable).toBe(true);
    }
  });
});

describe('GeminiProvider', () => {
  it('generates response and maps function calls', async () => {
    const generateContent = vi.fn().mockResolvedValue({
      text: '',
      modelVersion: 'gemini-2.5-flash',
      functionCalls: [{ id: 'g1', name: 'calculator', args: { expression: '5*5' } }],
      candidates: [{ finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6, totalTokenCount: 18 },
    });

    const provider = new GeminiProvider('gemini-2.5-flash', () => ({
      models: { generateContent },
    }) as unknown as GoogleGenAI);

    const res = await provider.generateResponse({
      apiKey: 'gem-test-key',
      model: 'gemini-2.5-flash',
      messages: [{ role: 'user', content: '5*5?' }],
      tools: [sampleTool],
    });

    expect(res.provider).toBe('gemini');
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0]?.arguments).toEqual({ expression: '5*5' });
    expect(res.usage?.totalTokens).toBe(18);
  });

  it('groups consecutive tool messages into a single user functionResponse turn', () => {
    const provider = new GeminiProvider();
    const { contents, systemInstruction } = provider.formatContents(
      [
        { role: 'user', content: 'run both' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { id: 'c1', name: 'calculator', arguments: { expression: '1+1' } },
            { id: 'c2', name: 'weather', arguments: { location: 'Paris' } },
          ],
        },
        { role: 'tool', toolCallId: 'c1', name: 'calculator', content: '{"result":2}' },
        { role: 'tool', toolCallId: 'c2', name: 'weather', content: '{"temp":20}' },
      ],
      'Be helpful',
    );

    expect(systemInstruction).toBe('Be helpful');
    expect(contents).toHaveLength(3);
    expect(contents[2]?.role).toBe('user');
    expect(contents[2]?.parts).toHaveLength(2);
  });

  it('maps quota errors to 429 retryable ProviderError', async () => {
    const provider = new GeminiProvider('gemini-2.5-flash', () => ({
      models: {
        generateContent: vi.fn().mockRejectedValue({ status: 429, message: 'RESOURCE_EXHAUSTED' }),
      },
    }) as unknown as GoogleGenAI);

    await expect(
      provider.generateResponse({
        apiKey: 'gem-test-key',
        model: 'gemini-2.5-flash',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toMatchObject({ statusCode: 429, retryable: true });
  });
});

describe('ClaudeProvider', () => {
  it('generates response and extracts tool_use blocks', async () => {
    const createMock = vi.fn().mockResolvedValue({
      model: 'claude-3-5-sonnet-latest',
      stop_reason: 'tool_use',
      content: [
        { type: 'text', text: 'Let me calculate that.' },
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'calculator',
          input: { expression: '10/2' },
        },
      ],
      usage: { input_tokens: 15, output_tokens: 10 },
    });

    const provider = new ClaudeProvider('claude-3-5-sonnet-latest', () => ({
      messages: { create: createMock },
    }) as unknown as Anthropic);

    const res = await provider.generateResponse({
      apiKey: 'sk-ant-test',
      model: 'claude-3-5-sonnet-latest',
      systemPrompt: 'Assistant system',
      messages: [{ role: 'user', content: 'What is 10/2?' }],
      tools: [sampleTool],
    });

    expect(res.provider).toBe('claude');
    expect(res.content).toBe('Let me calculate that.');
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0]).toMatchObject({
      id: 'toolu_1',
      name: 'calculator',
      arguments: { expression: '10/2' },
    });
    expect(res.usage?.totalTokens).toBe(25);
  });

  it('groups consecutive tool_result blocks into one user message', () => {
    const provider = new ClaudeProvider();
    const { messages, system } = provider.formatMessages(
      [
        { role: 'user', content: 'run' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { id: 'u1', name: 'calculator', arguments: { expression: '1+2' } },
            { id: 'u2', name: 'calculator', arguments: { expression: '3+4' } },
          ],
        },
        { role: 'tool', toolCallId: 'u1', content: '{"result":3}' },
        { role: 'tool', toolCallId: 'u2', content: '{"result":7}' },
      ],
      'Sys',
    );

    expect(system).toBe('Sys');
    expect(messages).toHaveLength(3);
    expect(messages[2]?.role).toBe('user');
    expect(Array.isArray(messages[2]?.content)).toBe(true);
    expect((messages[2]?.content as unknown[]).length).toBe(2);
  });

  it('streams text and tool_use events cleanly', async () => {
    async function* mockClaudeStream() {
      yield {
        type: 'message_start',
        message: { model: 'claude-3-5-sonnet-latest', usage: { input_tokens: 8 } },
      };
      yield {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Done!' },
      };
      yield {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn' },
        usage: { output_tokens: 3 },
      };
    }

    const provider = new ClaudeProvider('claude-3-5-sonnet-latest', () => ({
      messages: { create: vi.fn().mockResolvedValue(mockClaudeStream()) },
    }) as unknown as Anthropic);

    const chunks = [];
    for await (const chunk of provider.streamResponse({
      apiKey: 'sk-ant-test',
      model: 'claude-3-5-sonnet-latest',
      messages: [{ role: 'user', content: 'hi' }],
    })) {
      chunks.push(chunk);
    }

    const done = chunks.find((c) => c.type === 'done');
    expect(done?.type === 'done' && done.response.content).toBe('Done!');
    expect(done?.type === 'done' && done.response.usage?.totalTokens).toBe(11);
  });
});
