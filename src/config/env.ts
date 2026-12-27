import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const booleanFromEnv = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return defaultValue;
      return val.toLowerCase() === 'true' || val === '1';
    });

const intFromEnv = (defaultValue: number, min = 1) =>
  z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return defaultValue;
      const parsed = Number.parseInt(val, 10);
      return Number.isNaN(parsed) ? defaultValue : parsed;
    })
    .pipe(z.number().int().min(min));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: intFromEnv(3000, 1),
  HOST: z.string().default('0.0.0.0'),
  API_PREFIX: z.string().default('/api/v1'),
  CORS_ORIGIN: z.string().default('*'),
  REQUEST_TIMEOUT_MS: intFromEnv(60000, 1000),
  BODY_LIMIT: z.string().default('2mb'),

  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/ai_assistant'),
  MONGODB_CONNECT_TIMEOUT_MS: intFromEnv(10000, 1000),

  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be a 64-character hex string (32 bytes)')
    .optional(),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters').optional(),
  JWT_EXPIRES_IN: z.string().default('7d'),

  DEV_AUTH_BYPASS: booleanFromEnv(false),
  DEV_DEFAULT_USER_ID: z.string().default('000000000000000000000001'),
  DEV_DEFAULT_USER_EMAIL: z.string().default('dev@example.com'),

  RATE_LIMIT_WINDOW_MS: intFromEnv(900000, 1000),
  RATE_LIMIT_MAX_REQUESTS: intFromEnv(120, 1),
  CHAT_RATE_LIMIT_MAX_REQUESTS: intFromEnv(30, 1),

  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_DEFAULT_MODEL: z.string().default('gpt-4o-mini'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_DEFAULT_MODEL: z.string().default('gemini-2.5-flash'),
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  ANTHROPIC_DEFAULT_MODEL: z.string().default('claude-3-5-sonnet-latest'),
  AI_REQUEST_TIMEOUT_MS: intFromEnv(45000, 1000),
  AI_DEFAULT_MAX_TOKENS: intFromEnv(2048, 1),

  MAX_TOOL_ITERATIONS: intFromEnv(5, 1),
  TOOL_EXECUTION_TIMEOUT_MS: intFromEnv(15000, 100),

  OPENWEATHER_API_KEY: z.string().optional().default(''),
  OPENWEATHER_BASE_URL: z.string().default('https://api.openweathermap.org/data/2.5'),

  MCP_CONNECT_TIMEOUT_MS: intFromEnv(15000, 500),
  MCP_TOOL_TIMEOUT_MS: intFromEnv(20000, 500),
  MCP_MAX_RECONNECT_ATTEMPTS: intFromEnv(3, 0),
  MCP_RECONNECT_BASE_DELAY_MS: intFromEnv(1000, 100),
  MCP_ALLOWED_STDIO_COMMANDS: z
    .string()
    .default('npx,node,python3,python,uvx')
    .transform((val) =>
      val
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  MCP_ALLOW_PRIVATE_URLS: booleanFromEnv(false),
  MCP_AUTO_CONNECT: booleanFromEnv(false),
});

export type AppEnv = z.infer<typeof envSchema> & {
  ENCRYPTION_KEY: string;
  JWT_SECRET: string;
};

const DEV_FALLBACK_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const DEV_FALLBACK_JWT_SECRET = 'development-only-jwt-secret-change-in-production';

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;

  if (data.NODE_ENV === 'production') {
    if (!data.ENCRYPTION_KEY) {
      throw new Error('ENCRYPTION_KEY is mandatory in production');
    }
    if (!data.JWT_SECRET) {
      throw new Error('JWT_SECRET is mandatory in production');
    }
    if (data.DEV_AUTH_BYPASS) {
      throw new Error('DEV_AUTH_BYPASS must be false in production');
    }
  }

  return {
    ...data,
    ENCRYPTION_KEY: data.ENCRYPTION_KEY ?? DEV_FALLBACK_ENCRYPTION_KEY,
    JWT_SECRET: data.JWT_SECRET ?? DEV_FALLBACK_JWT_SECRET,
  };
}

export const env: AppEnv = loadEnv();
