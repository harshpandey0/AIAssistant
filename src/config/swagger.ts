import { env } from './env.js';

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Modular AI Assistant Backend API',
    version: '1.0.0',
    description:
      'Production-oriented, modular Node.js/TypeScript backend supporting multi-provider AI chat (OpenAI, Google Gemini, Anthropic Claude), encrypted per-user API keys, dynamic tool registry, and Model Context Protocol (MCP) client integration.',
  },
  servers: [
    {
      url: `http://localhost:${env.PORT}${env.API_PREFIX}`,
      description: 'Local API server',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      devUserHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Dev-User-Id',
        description: 'Development-only bypass header (only active when NODE_ENV=development and DEV_AUTH_BYPASS=true)',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Invalid request body' },
              details: {},
              requestId: { type: 'string' },
            },
          },
        },
      },
      ChatRequest: {
        type: 'object',
        required: ['message'],
        properties: {
          conversationId: { type: 'string', example: '675e1c3a4b8d1c2e3f4a5b6c' },
          message: { type: 'string', example: 'What is (125 * 4) + 37?' },
          provider: { type: 'string', enum: ['openai', 'gemini', 'claude'], example: 'openai' },
          model: { type: 'string', example: 'gpt-4o-mini' },
          title: { type: 'string', example: 'Math helper' },
          systemPrompt: { type: 'string', example: 'You are a concise assistant.' },
          enabledTools: { type: 'array', items: { type: 'string' }, example: ['calculator'] },
          useTools: { type: 'boolean', default: true },
          maxToolIterations: { type: 'integer', minimum: 1, maximum: 20, example: 5 },
          parameters: {
            type: 'object',
            properties: {
              temperature: { type: 'number', minimum: 0, maximum: 2, example: 0.3 },
              maxTokens: { type: 'integer', example: 1024 },
              topP: { type: 'number', minimum: 0, maximum: 1 },
              stopSequences: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
      ConfigureProviderRequest: {
        type: 'object',
        required: ['provider', 'apiKey'],
        properties: {
          provider: { type: 'string', enum: ['openai', 'gemini', 'claude'] },
          apiKey: { type: 'string', example: 'sk-your-provider-api-key' },
          defaultModel: { type: 'string', example: 'gpt-4o-mini' },
          enabled: { type: 'boolean', default: true },
        },
      },
      RegisterToolRequest: {
        type: 'object',
        required: ['name', 'description', 'inputSchema'],
        properties: {
          name: { type: 'string', example: 'currency_converter' },
          description: { type: 'string', example: 'Converts currency using an external HTTP API.' },
          type: { type: 'string', enum: ['http', 'custom'], default: 'http' },
          inputSchema: {
            type: 'object',
            example: {
              type: 'object',
              properties: {
                from: { type: 'string' },
                to: { type: 'string' },
                amount: { type: 'number' },
              },
              required: ['from', 'to', 'amount'],
            },
          },
          enabled: { type: 'boolean', default: true },
          configuration: {
            type: 'object',
            example: {
              url: 'https://api.example.com/convert',
              method: 'POST',
            },
          },
          permissions: { type: 'array', items: { type: 'string' }, example: ['tools:use'] },
        },
      },
      RegisterMCPServerRequest: {
        type: 'object',
        required: ['name', 'transport'],
        properties: {
          name: { type: 'string', example: 'filesystem-server' },
          description: { type: 'string', example: 'External MCP tools server' },
          transport: { type: 'string', enum: ['stdio', 'streamable-http'] },
          command: { type: 'string', example: 'npx' },
          args: { type: 'array', items: { type: 'string' }, example: ['-y', '@modelcontextprotocol/server-everything'] },
          url: { type: 'string', example: 'https://mcp.example.com/mcp' },
          headers: { type: 'object', additionalProperties: { type: 'string' } },
          timeoutMs: { type: 'integer', example: 15000 },
          enabled: { type: 'boolean', default: true },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  tags: [
    { name: 'Health' },
    { name: 'Auth' },
    { name: 'Chat' },
    { name: 'Conversations' },
    { name: 'Providers' },
    { name: 'Tools' },
    { name: 'MCP' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        security: [],
        summary: 'Service health check',
        responses: {
          '200': { description: 'Service is healthy' },
        },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        security: [],
        summary: 'Register a new user',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', minLength: 8 },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'User created with JWT token' } },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        security: [],
        summary: 'Login and obtain JWT Bearer token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Authenticated with JWT token' } },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get authenticated user profile',
        responses: { '200': { description: 'Current user details' } },
      },
    },
    '/chat': {
      post: {
        tags: ['Chat'],
        summary: 'Send a chat message and receive an AI response with optional tool calling',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ChatRequest' } } },
        },
        responses: {
          '200': { description: 'Chat response and tool execution metadata' },
          '400': { description: 'Validation error or missing API key', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        },
      },
    },
    '/chat/stream': {
      post: {
        tags: ['Chat'],
        summary: 'Stream chat responses using Server-Sent Events (SSE)',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ChatRequest' } } },
        },
        responses: {
          '200': {
            description: 'SSE stream emitting meta, text_delta, tool_call_start, tool_call_result, done, or error events',
            content: { 'text/event-stream': { schema: { type: 'string' } } },
          },
        },
      },
    },
    '/conversations': {
      get: {
        tags: ['Conversations'],
        summary: 'List conversations with pagination',
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: { '200': { description: 'Paginated conversation list' } },
      },
    },
    '/conversations/{id}': {
      get: {
        tags: ['Conversations'],
        summary: 'Get conversation details',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Conversation details' }, '404': { description: 'Not found' } },
      },
      patch: {
        tags: ['Conversations'],
        summary: 'Update conversation configuration (provider, model, systemPrompt, enabledTools, etc.)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Updated conversation' } },
      },
      delete: {
        tags: ['Conversations'],
        summary: 'Delete a conversation and its messages',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Deleted confirmation' } },
      },
    },
    '/conversations/{id}/messages': {
      get: {
        tags: ['Conversations'],
        summary: 'Get conversation message history with pagination',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: { '200': { description: 'Paginated messages' } },
      },
    },
    '/providers': {
      get: {
        tags: ['Providers'],
        summary: 'List supported AI providers and available models',
        responses: { '200': { description: 'List of providers' } },
      },
    },
    '/providers/configure': {
      post: {
        tags: ['Providers'],
        summary: 'Configure and encrypt a user API key for an AI provider',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ConfigureProviderRequest' } },
          },
        },
        responses: { '200': { description: 'Provider configured without exposing credentials' } },
      },
    },
    '/providers/configurations': {
      get: {
        tags: ['Providers'],
        summary: 'List user provider configurations (masked hints only, never raw keys)',
        responses: { '200': { description: 'Configured providers' } },
      },
    },
    '/providers/{provider}': {
      delete: {
        tags: ['Providers'],
        summary: 'Remove a provider configuration',
        parameters: [
          { name: 'provider', in: 'path', required: true, schema: { type: 'string', enum: ['openai', 'gemini', 'claude'] } },
        ],
        responses: { '200': { description: 'Removed' } },
      },
    },
    '/tools': {
      get: {
        tags: ['Tools'],
        summary: 'List available tools',
        parameters: [
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['builtin', 'custom', 'http', 'mcp'] } },
          { name: 'enabled', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: { '200': { description: 'Registered tools' } },
      },
      post: {
        tags: ['Tools'],
        summary: 'Dynamically register a new tool',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/RegisterToolRequest' } } },
        },
        responses: { '201': { description: 'Tool registered' } },
      },
    },
    '/tools/{id}': {
      get: {
        tags: ['Tools'],
        summary: 'Get tool details',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Tool details' } },
      },
      patch: {
        tags: ['Tools'],
        summary: 'Update tool configuration',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Updated tool' } },
      },
      delete: {
        tags: ['Tools'],
        summary: 'Unregister a tool',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Unregistered' } },
      },
    },
    '/tools/{id}/toggle': {
      patch: {
        tags: ['Tools'],
        summary: 'Enable or disable a tool',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Updated tool status' } },
      },
    },
    '/mcp/servers': {
      get: {
        tags: ['MCP'],
        summary: 'List registered MCP servers',
        responses: { '200': { description: 'MCP servers' } },
      },
      post: {
        tags: ['MCP'],
        summary: 'Register a new MCP server (stdio or streamable-http)',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RegisterMCPServerRequest' } },
          },
        },
        responses: { '201': { description: 'MCP server registered' } },
      },
    },
    '/mcp/servers/{id}/connect': {
      post: {
        tags: ['MCP'],
        summary: 'Connect to an MCP server and discover its tools',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Connected and tools registered' } },
      },
    },
    '/mcp/servers/{id}/disconnect': {
      post: {
        tags: ['MCP'],
        summary: 'Disconnect an MCP server and unregister its tools',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Disconnected' } },
      },
    },
    '/mcp/servers/{id}/tools': {
      get: {
        tags: ['MCP'],
        summary: 'List tools discovered from an MCP server',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Discovered MCP tools' } },
      },
    },
    '/mcp/servers/{id}/toggle': {
      patch: {
        tags: ['MCP'],
        summary: 'Enable or disable an MCP server',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Updated MCP server status' } },
      },
    },
    '/mcp/servers/{id}': {
      delete: {
        tags: ['MCP'],
        summary: 'Remove an MCP server and its discovered tools',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Deleted' } },
      },
    },
  },
};
