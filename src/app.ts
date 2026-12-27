import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { openApiSpec } from './config/swagger.js';
import { errorHandler, notFoundHandler } from './common/middleware/errorHandler.js';
import { generalRateLimiter } from './common/middleware/rateLimiter.js';
import { requestLogger } from './common/middleware/requestLogger.js';
import { requestTimeout } from './common/middleware/timeout.js';
import { isDatabaseConnected } from './database/connection.js';
import {
  ConversationRepository,
  MCPServerRepository,
  MessageRepository,
  ProviderConfigRepository,
  ToolRepository,
  UserRepository,
} from './database/repositories/index.js';
import { AuthService } from './modules/auth/auth.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { createAuthRoutes } from './modules/auth/auth.routes.js';
import {
  createDefaultProviderRegistry,
  type ProviderRegistry,
} from './modules/providers/services/ProviderRegistry.js';
import { ProviderConfigService } from './modules/providers/services/ProviderConfigService.js';
import { ProvidersController } from './modules/providers/providers.controller.js';
import { createProvidersRoutes } from './modules/providers/providers.routes.js';
import { ToolRegistry } from './modules/tools/registry/ToolRegistry.js';
import { ToolManager } from './modules/tools/manager/ToolManager.js';
import { ToolService } from './modules/tools/services/ToolService.js';
import { ToolsController } from './modules/tools/tools.controller.js';
import { createToolsRoutes } from './modules/tools/tools.routes.js';
import { MCPClientManager } from './modules/mcp/manager/MCPClientManager.js';
import { MCPService } from './modules/mcp/services/MCPService.js';
import { MCPController } from './modules/mcp/mcp.controller.js';
import { createMCPRoutes } from './modules/mcp/mcp.routes.js';
import { MessagesService } from './modules/messages/messages.service.js';
import { ConversationsService } from './modules/conversations/conversations.service.js';
import { ConversationsController } from './modules/conversations/conversations.controller.js';
import { createConversationsRoutes } from './modules/conversations/conversations.routes.js';
import { ChatService } from './modules/chat/chat.service.js';
import { ChatController } from './modules/chat/chat.controller.js';
import { createChatRoutes } from './modules/chat/chat.routes.js';

export interface AppContainer {
  app: Express;
  providerRegistry: ProviderRegistry;
  toolRegistry: ToolRegistry;
  toolManager: ToolManager;
  toolService: ToolService;
  mcpClientManager: MCPClientManager;
  mcpService: MCPService;
  chatService: ChatService;
  conversationsService: ConversationsService;
  messagesService: MessagesService;
  providerConfigService: ProviderConfigService;
  authService: AuthService;
}

export interface CreateAppOptions {
  providerRegistry?: ProviderRegistry;
  toolRegistry?: ToolRegistry;
  mcpClientManager?: MCPClientManager;
  repositories?: {
    userRepo?: UserRepository;
    providerConfigRepo?: ProviderConfigRepository;
    conversationRepo?: ConversationRepository;
    messageRepo?: MessageRepository;
    toolRepo?: ToolRepository;
    mcpServerRepo?: MCPServerRepository;
  };
}

export function createApp(options: CreateAppOptions = {}): AppContainer {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(requestLogger);
  app.use(express.json({ limit: env.BODY_LIMIT }));
  app.use(express.urlencoded({ extended: true, limit: env.BODY_LIMIT }));
  app.use(requestTimeout(env.REQUEST_TIMEOUT_MS));
  app.use(generalRateLimiter);

  // Repositories
  const userRepo = options.repositories?.userRepo ?? new UserRepository();
  const providerConfigRepo =
    options.repositories?.providerConfigRepo ?? new ProviderConfigRepository();
  const conversationRepo =
    options.repositories?.conversationRepo ?? new ConversationRepository();
  const messageRepo = options.repositories?.messageRepo ?? new MessageRepository();
  const toolRepo = options.repositories?.toolRepo ?? new ToolRepository();
  const mcpServerRepo = options.repositories?.mcpServerRepo ?? new MCPServerRepository();

  // Core registries & managers
  const providerRegistry = options.providerRegistry ?? createDefaultProviderRegistry();
  const toolRegistry = options.toolRegistry ?? new ToolRegistry();
  const toolManager = new ToolManager(toolRegistry);
  const mcpClientManager = options.mcpClientManager ?? new MCPClientManager(toolRegistry);

  // Services
  const authService = new AuthService(userRepo);
  const providerConfigService = new ProviderConfigService(providerConfigRepo, providerRegistry);
  const toolService = new ToolService(toolRegistry, toolRepo);
  const mcpService = new MCPService(mcpServerRepo, toolRepo, mcpClientManager);
  const messagesService = new MessagesService(messageRepo);
  const conversationsService = new ConversationsService(conversationRepo, messagesService);
  const chatService = new ChatService(
    providerRegistry,
    providerConfigService,
    toolManager,
    conversationsService,
    messagesService,
  );

  // Controllers
  const authController = new AuthController(authService);
  const providersController = new ProvidersController(providerRegistry, providerConfigService);
  const toolsController = new ToolsController(toolService);
  const mcpController = new MCPController(mcpService);
  const conversationsController = new ConversationsController(conversationsService);
  const chatController = new ChatController(chatService);

  // Health endpoints
  const healthHandler = (_req: express.Request, res: express.Response) => {
    res.status(200).json({
      success: true,
      data: {
        status: 'ok',
        uptime: process.uptime(),
        database: isDatabaseConnected() ? 'connected' : 'disconnected',
        registeredTools: toolRegistry.list().length,
        connectedMCPServers: mcpClientManager
          .listConnections()
          .filter((c) => c.status === 'connected').length,
        timestamp: new Date().toISOString(),
      },
    });
  };

  app.get('/health', healthHandler);
  app.get(`${env.API_PREFIX}/health`, healthHandler);

  // Swagger / OpenAPI Documentation
  app.get('/docs/openapi.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Versioned REST API routes
  const apiPrefix = env.API_PREFIX;
  app.use(`${apiPrefix}/auth`, createAuthRoutes(authController));
  app.use(`${apiPrefix}/chat`, createChatRoutes(chatController));
  app.use(`${apiPrefix}/conversations`, createConversationsRoutes(conversationsController));
  app.use(`${apiPrefix}/providers`, createProvidersRoutes(providersController));
  app.use(`${apiPrefix}/tools`, createToolsRoutes(toolsController));
  app.use(`${apiPrefix}/mcp`, createMCPRoutes(mcpController));

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return {
    app,
    providerRegistry,
    toolRegistry,
    toolManager,
    toolService,
    mcpClientManager,
    mcpService,
    chatService,
    conversationsService,
    messagesService,
    providerConfigService,
    authService,
  };
}
