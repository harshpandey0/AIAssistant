# Modular AI Assistant Backend

A production-oriented, modular **backend-only** AI Assistant platform built with **Node.js, TypeScript, Express 5, MongoDB/Mongoose**, supporting:

- **Multi-provider AI Chat**: OpenAI, Google Gemini, and Anthropic Claude behind a unified `AIProvider` interface (including Server-Sent Events streaming).
- **Per-user Encrypted API Keys**: AES-256-GCM authenticated encryption at rest; keys are never returned in responses or written to logs.
- **Dynamic Tool Management**: Centralized `ToolRegistry` and `ToolManager` with runtime registration, AJV JSON Schema validation, enable/disable toggles, permission checks, conversation-level allowlists, and strict execution timeouts.
- **Built-in Tool Modules**:
  - `calculator`: Safe recursive-descent arithmetic evaluator (zero `eval()`).
  - `weather`: Live OpenWeatherMap API integration (returns a clear configuration error if `OPENWEATHER_API_KEY` is missing).
- **Model Context Protocol (MCP) Client Integration**: Dynamic connection/disconnection to multiple MCP servers (`stdio` and `streamable-http` transports), automatic tool discovery, duplicate protection, reconnect backoff, SSRF/command guards, and clean shutdown.
- **Interactive OpenAPI / Swagger Docs**: Served at `/docs` (raw JSON at `/docs/openapi.json`).

---

## Architecture Overview

See [docs/architecture.md](docs/architecture.md) for the full design and [docs/extending.md](docs/extending.md) for step-by-step guides on adding new AI providers and tools.

```text
src/
  config/                # Env validation (Zod), Pino logger, constants, OpenAPI spec
  common/
    errors/              # Typed AppError hierarchy
    middleware/          # Auth (JWT + dev-only bypass), validation, rate limiting, errors, timeout
    utils/               # AES-256-GCM encryption, SSRF/stdio guards, pagination, sanitization, timeout
    types/               # Shared domain interfaces
  database/
    connection.ts        # Mongoose lifecycle manager
    models/              # User, ProviderConfiguration, Conversation, Message, Tool, MCPServer
    repositories/        # Data-access repositories isolated from services
  modules/
    auth/                # Register, login, profile (JWT)
    users/               # User service
    providers/
      interfaces/        # Common AIProvider interface
      adapters/          # OpenAIProvider, GeminiProvider, ClaudeProvider
      services/          # ProviderRegistry, ProviderConfigService
    tools/
      interfaces/        # ToolModule & RegisteredTool interfaces
      registry/          # Centralized dynamic ToolRegistry
      manager/           # ToolManager (AJV validation, auth, timeouts, execution)
      builtin/
        calculator/      # Safe expression parser + calculator tool module
        weather/         # OpenWeatherMap weather tool module
      services/          # ToolService (persistence + dynamic HTTP tools)
    mcp/
      clients/           # Official @modelcontextprotocol/sdk wrapper (stdio + Streamable HTTP)
      manager/           # MCPClientManager (discovery, reconnect, duplicate protection)
      services/          # MCPService (encrypted headers/env + MongoDB sync)
    conversations/       # Conversation CRUD + pagination
    messages/            # Persistent message history
    chat/                # Core chat & SSE streaming orchestration + bounded tool loop
  app.ts                 # Express composition root (DI-friendly)
  server.ts              # Startup & graceful shutdown
tests/                   # Vitest unit & integration test suite (fully mocked)
docs/                    # Architecture & extension guides
```

---

## Setup & Installation

### Prerequisites

- Node.js **>= 22**
- MongoDB **6+** (local or MongoDB Atlas)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

```bash
cp .env.example .env
```

Generate secure random secrets:

```bash
# 32-byte hex ENCRYPTION_KEY (required in production)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Strong JWT_SECRET (required in production)
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### 3. MongoDB Setup

Start MongoDB locally with Docker:

```bash
docker run -d --name ai-assistant-mongo -p 27017:27017 mongo:7
```

Or point `MONGODB_URI` in `.env` to your local/Atlas cluster.

### 4. Run the Server

```bash
# Development (with hot reload)
npm run dev

# Production build & start
npm run build
npm start
```

Swagger UI is available at `http://localhost:3000/docs`.

### 5. Run Tests & Typecheck

```bash
npm run typecheck
npm test
```

No real API keys or live MongoDB instance are required to run the automated test suite.

---

## Key Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`development`, `test`, `production`) |
| `PORT` | `3000` | HTTP server port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/ai_assistant` | MongoDB connection string |
| `ENCRYPTION_KEY` | *(required in prod)* | 64-hex-char (32-byte) AES-256-GCM master key |
| `JWT_SECRET` | *(required in prod)* | JWT signing secret |
| `DEV_AUTH_BYPASS` | `false` | Dev-only bypass using `X-Dev-User-Id` (blocked in prod) |
| `OPENAI_API_KEY` | `""` | Optional fallback OpenAI key |
| `GEMINI_API_KEY` | `""` | Optional fallback Google Gemini key |
| `ANTHROPIC_API_KEY` | `""` | Optional fallback Anthropic Claude key |
| `OPENWEATHER_API_KEY` | `""` | API key for the built-in `weather` tool |
| `MAX_TOOL_ITERATIONS` | `5` | Max AI↔tool execution loops per chat request |
| `TOOL_EXECUTION_TIMEOUT_MS` | `15000` | Per-tool execution timeout |
| `MCP_ALLOWED_STDIO_COMMANDS` | `npx,node,python3,python,uvx` | Allowlist for stdio MCP executables |
| `MCP_ALLOW_PRIVATE_URLS` | `false` | Keep `false` to block SSRF to private/metadata IPs |
| `MCP_AUTO_CONNECT` | `false` | Auto-connect enabled MCP servers on boot |

---

## REST API Overview (`/api/v1`)

| Domain | Method & Path | Description |
| --- | --- | --- |
| Health | `GET /health`, `GET /api/v1/health` | Service status, DB state, loaded tool/MCP counts |
| Auth | `POST /api/v1/auth/register` | Create user account and return JWT |
| Auth | `POST /api/v1/auth/login` | Authenticate and return JWT |
| Auth | `GET /api/v1/auth/me` | Current user profile |
| Chat | `POST /api/v1/chat` | Send chat message with dynamic tool calling |
| Chat | `POST /api/v1/chat/stream` | SSE streaming chat (`meta`, `text_delta`, `tool_call_start`, `tool_call_result`, `done`, `error`) |
| Conversations | `GET /api/v1/conversations` | Paginated conversation list |
| Conversations | `GET /api/v1/conversations/:id` | Get conversation details |
| Conversations | `GET /api/v1/conversations/:id/messages` | Paginated message history |
| Conversations | `PATCH /api/v1/conversations/:id` | Update provider, model, systemPrompt, enabledTools, modelParameters |
| Conversations | `DELETE /api/v1/conversations/:id` | Delete conversation and messages |
| Providers | `GET /api/v1/providers` | List supported providers & models |
| Providers | `POST /api/v1/providers/configure` | Save AES-256-GCM encrypted API key |
| Providers | `GET /api/v1/providers/configurations` | List configured providers (masked hints only) |
| Providers | `DELETE /api/v1/providers/:provider` | Remove provider config |
| Tools | `GET /api/v1/tools` | List registered tools (`?type=&enabled=`) |
| Tools | `GET /api/v1/tools/:id` | Get tool details |
| Tools | `POST /api/v1/tools` | Dynamically register a new HTTP/custom tool |
| Tools | `PATCH /api/v1/tools/:id` | Update tool metadata/config |
| Tools | `PATCH /api/v1/tools/:id/toggle` | Enable/disable tool globally |
| Tools | `DELETE /api/v1/tools/:id` | Unregister tool |
| MCP | `GET /api/v1/mcp/servers` | List registered MCP servers |
| MCP | `POST /api/v1/mcp/servers` | Register `stdio` or `streamable-http` MCP server |
| MCP | `POST /api/v1/mcp/servers/:id/connect` | Connect & discover tools into `ToolRegistry` |
| MCP | `POST /api/v1/mcp/servers/:id/disconnect` | Disconnect & unregister server tools |
| MCP | `GET /api/v1/mcp/servers/:id/tools` | List tools discovered from a server |
| MCP | `PATCH /api/v1/mcp/servers/:id/toggle` | Enable/disable MCP server |
| MCP | `DELETE /api/v1/mcp/servers/:id` | Remove MCP server and discovered tools |

---

## Example API Requests

### 1. Register & Configure Provider Key

```bash
curl -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Alice","email":"alice@example.com","password":"StrongPassword123!"}'

curl -X POST http://localhost:3000/api/v1/providers/configure \
  -H "Authorization: Bearer <JWT_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"provider":"openai","apiKey":"sk-...","defaultModel":"gpt-4o-mini"}'
```

### 2. Send a Chat Request (with Dynamic Tool Calling)

```bash
curl -X POST http://localhost:3000/api/v1/chat \
  -H "Authorization: Bearer <JWT_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "provider": "openai",
    "model": "gpt-4o-mini",
    "message": "Calculate (125 * 4) + 37",
    "systemPrompt": "You are a concise math assistant.",
    "enabledTools": ["calculator"],
    "parameters": { "temperature": 0.2 }
  }'
```

### 3. Dynamically Register a New HTTP Tool

```bash
curl -X POST http://localhost:3000/api/v1/tools \
  -H "Authorization: Bearer <JWT_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "exchange_rate",
    "description": "Looks up currency exchange rates via an external HTTPS endpoint.",
    "type": "http",
    "inputSchema": {
      "type": "object",
      "properties": {
        "base": { "type": "string" },
        "target": { "type": "string" }
      },
      "required": ["base", "target"],
      "additionalProperties": false
    },
    "configuration": {
      "url": "https://api.example.com/rates",
      "method": "GET"
    },
    "permissions": ["tools:use"]
  }'
```

### 4. Register & Connect an MCP Server

```bash
# Streamable HTTP MCP server
curl -X POST http://localhost:3000/api/v1/mcp/servers \
  -H "Authorization: Bearer <JWT_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "docs",
    "transport": "streamable-http",
    "url": "https://mcp.example.com/mcp",
    "headers": { "Authorization": "Bearer mcp-token" }
  }'

# Connect and discover tools
curl -X POST http://localhost:3000/api/v1/mcp/servers/<SERVER_ID>/connect \
  -H "Authorization: Bearer <JWT_TOKEN>"
```

Discovered tools are registered in `ToolRegistry` as `mcp_<serverName>__<toolName>` so they conform to OpenAI, Gemini, and Claude tool naming rules and never collide.

---

## Security Notes

- In production (`NODE_ENV=production`), `ENCRYPTION_KEY`, `JWT_SECRET`, and mandatory JWT auth are strictly enforced (`DEV_AUTH_BYPASS=true` is rejected on startup).
- API keys and MCP auth headers/env are encrypted with **AES-256-GCM** and marked `select: false` in Mongoose.
- Pino logger redacts sensitive keys (`apiKey`, `authorization`, `encryptedApiKey`, `password`, etc.).
- Remote URLs for both MCP `streamable-http` and custom `http` tools pass SSRF checks blocking loopback, RFC1918 private subnets, link-local metadata (`169.254.169.254`), and non-HTTP(S) schemes.
- `stdio` MCP commands are restricted to `MCP_ALLOWED_STDIO_COMMANDS` and block inline eval flags (`-e`, `--eval`, `-c`).
