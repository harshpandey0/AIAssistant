# Extending the Platform

## Adding a New AI Provider

Adding a provider (for example, Mistral or Cohere) requires **no changes** to `ChatService`, `ChatController`, or existing adapters:

1. Add the provider identifier to `SUPPORTED_PROVIDERS` in `src/config/constants.ts`.
2. Create `src/modules/providers/adapters/MyProvider.ts` implementing `AIProvider`:
   - `generateResponse(request)`
   - `streamResponse(request)`
   - `supportsTools()` / `supportsStreaming()`
   - `getAvailableModels()` / `getDescriptor()`
3. Map internal `ToolDefinition` and `ChatMessageInput` (including `toolCalls` and `tool` messages) into the provider's native format, and normalize errors into `ProviderError`.
4. Register the new adapter inside `createDefaultProviderRegistry()` in `src/modules/providers/services/ProviderRegistry.ts`:
   ```ts
   registry.register(new MyProvider());
   ```
5. Add optional env fallback handling in `ProviderConfigService.getEnvFallbackKey()`.

---

## Adding a New Built-in Tool Module

1. Create a folder under `src/modules/tools/builtin/<tool-name>/`.
2. Export a `ToolModule` object:
   ```ts
   import type { ToolModule } from '../../interfaces/Tool.js';

   export const myTool: ToolModule = {
     name: 'my_tool',
     description: 'Clear description used by AI models to decide when to call this tool.',
     type: 'builtin',
     enabled: true,
     permissions: ['tools:use'],
     inputSchema: {
       type: 'object',
       properties: {
         input: { type: 'string', description: 'Input value' },
       },
       required: ['input'],
       additionalProperties: false,
     },
     async execute(args, context) {
       const value = String(args.input);
       const data = { echo: value };
       return { content: JSON.stringify(data), data };
     },
   };
   ```
3. Add `myTool` to `BUILTIN_TOOLS` in `src/modules/tools/builtin/index.ts`.

On the next startup, `ToolService.initializeBuiltinTools()` automatically persists it in MongoDB and registers it in `ToolRegistry`.

---

## Registering a Tool Dynamically at Runtime

Send `POST /api/v1/tools` with `type: "http"` and a valid HTTPS `configuration.url`. The tool is persisted, validated against SSRF rules, loaded into `ToolRegistry` immediately, and available to subsequent chat requests without restarting the server.

## Connecting External MCP Servers

1. Register via `POST /api/v1/mcp/servers` with `transport: "stdio"` (must be in `MCP_ALLOWED_STDIO_COMMANDS`) or `transport: "streamable-http"` (must pass SSRF checks).
2. Connect via `POST /api/v1/mcp/servers/:id/connect`.
3. All discovered tools are registered as `mcp_<serverName>__<toolName>` in `ToolRegistry` and can be toggled globally, per server, or restricted per conversation via `enabledTools`.
