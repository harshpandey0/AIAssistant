import http from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './database/connection.js';
import { createApp } from './app.js';

async function bootstrap(): Promise<void> {
  await connectDatabase();

  const container = createApp();

  // Load built-in tools (calculator, weather) and any persisted HTTP tools
  await container.toolService.initializeBuiltinTools();

  // Optionally auto-connect enabled MCP servers
  if (env.MCP_AUTO_CONNECT) {
    await container.mcpService.autoConnectEnabledServers();
  }

  const server = http.createServer(container.app);
  server.requestTimeout = env.REQUEST_TIMEOUT_MS + 5000;
  server.headersTimeout = 65000;

  server.listen(env.PORT, env.HOST, () => {
    logger.info(
      {
        host: env.HOST,
        port: env.PORT,
        apiPrefix: env.API_PREFIX,
        docsUrl: `http://localhost:${env.PORT}/docs`,
      },
      'Modular AI Assistant Backend started',
    );
  });

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, 'Graceful shutdown initiated');

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, 15000);
    forceTimer.unref?.();

    try {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      await container.mcpClientManager.disconnectAll();
      await disconnectDatabase();
      logger.info('Graceful shutdown completed');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled promise rejection');
  });

  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception');
    void shutdown('uncaughtException');
  });
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
