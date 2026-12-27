import pino from 'pino';
import { env } from './env.js';
import { REDACTED_FIELDS } from './constants.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: REDACTED_FIELDS,
    censor: '[REDACTED]',
  },
  ...(env.NODE_ENV === 'development'
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        },
      }
    : {}),
  base: {
    service: 'modular-ai-assistant-backend',
    env: env.NODE_ENV,
  },
});

export function createChildLogger(moduleName: string) {
  return logger.child({ module: moduleName });
}
