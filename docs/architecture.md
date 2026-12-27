# Architecture Overview

## Layered Design

```mermaid
flowchart TD
  Client["REST / SSE Client"] --> Routes["Express 5 Routes (/api/v1)"]
  Routes --> Middleware["Auth, Rate Limit, Zod Validation, Timeout"]
  Middleware --> ChatCtrl["ChatController"]
  ChatCtrl --> ChatSvc["ChatService"]

  ChatSvc --> ProvCfg["ProviderConfigService (AES-256-GCM)"]
  ChatSvc --> ProvReg["ProviderRegistry"]
  ProvReg --> OpenAI["OpenAIProvider"]
  ProvReg --> Gemini["GeminiProvider"]
  ProvReg --> Claude["ClaudeProvider"]

  ChatSvc --> ToolMgr["ToolManager (AJV + Auth + Timeouts)"]
  ToolMgr --> ToolReg["ToolRegistry"]
  ToolReg --> Builtins["Built-in Tools (calculator, weather)"]
  ToolReg --> CustomHTTP["Dynamic HTTP Tools"]
  ToolReg --> MCPMgr["MCPClientManager"]
  MCPMgr --> MCPServers["External MCP Servers (stdio / Streamable HTTP)"]

  ChatSvc --> ConvSvc["ConversationsService"]
  ChatSvc --> MsgSvc["MessagesService"]
  ConvSvc --> Mongo["MongoDB / Mongoose"]
  MsgSvc --> Mongo
  ProvCfg --> Mongo
```

## Key Architectural Invariants

1. **Provider Isolation**: `ChatService` talks strictly to the `AIProvider` interface. Each adapter converts between internal `ChatMessageInput` / `ToolDefinition` / `ToolCall` types and the vendor SDK's native schema.
2. **Dynamic Tool Discovery**: No tools are hardcoded inside `ChatService` or provider adapters. Every request calls `ToolManager.getAvailableTools(user, conversation.enabledTools)`.
3. **Controlled Tool Execution**: The model never executes code or tools directly. Every `ToolCall` passes through `ToolManager.executeToolCall(...)` which verifies existence, global enabled flag, MCP server enabled flag, conversation allowlist, user permissions, AJV JSON Schema validation, and execution timeout.
4. **Decoupled MCP Lifecycle**: `MCPClientManager` connects via the official `@modelcontextprotocol/sdk`, discovers schemas, registers wrappers into `ToolRegistry` under `mcp_<server>__<tool>`, and registers an enabled-check callback so disabling an MCP server immediately hides and blocks all of its tools.
5. **Credential Security**: API keys and MCP authentication headers/env vars are encrypted with AES-256-GCM using `ENCRYPTION_KEY` stored outside MongoDB, excluded from default Mongoose queries (`select: false`), stripped by `toJSON` transforms, and redacted by Pino.
