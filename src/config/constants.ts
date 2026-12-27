export const SUPPORTED_PROVIDERS = ['openai', 'gemini', 'claude'] as const;
export type ProviderName = (typeof SUPPORTED_PROVIDERS)[number];

export const MESSAGE_ROLES = ['system', 'user', 'assistant', 'tool'] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

export const TOOL_TYPES = ['builtin', 'custom', 'mcp', 'http'] as const;
export type ToolType = (typeof TOOL_TYPES)[number];

export const MCP_TRANSPORTS = ['stdio', 'streamable-http'] as const;
export type MCPTransportType = (typeof MCP_TRANSPORTS)[number];

export const MCP_CONNECTION_STATUSES = [
  'disconnected',
  'connecting',
  'connected',
  'reconnecting',
  'error',
] as const;
export type MCPConnectionStatus = (typeof MCP_CONNECTION_STATUSES)[number];

export const USER_ROLES = ['user', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const DEFAULT_PAGINATION_LIMIT = 20;
export const MAX_PAGINATION_LIMIT = 100;

export const REDACTED_FIELDS = [
  'apiKey',
  'encryptedApiKey',
  'password',
  'passwordHash',
  'authorization',
  'token',
  'secret',
  'OPENWEATHER_API_KEY',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'ANTHROPIC_API_KEY',
  'ENCRYPTION_KEY',
  'JWT_SECRET',
  'req.headers.authorization',
  'req.headers["x-api-key"]',
  'req.body.apiKey',
  'req.body.password',
  'req.body.connectionConfiguration.headers',
];
