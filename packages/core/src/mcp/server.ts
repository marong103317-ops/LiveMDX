// ref: docs/design/decisions.md DC-1
// ref: docs/design/protocol.md §3 — MCP protocol spec
//
// MCP Server: creates a high-level McpServer from @modelcontextprotocol/sdk,
// registers the `live_mdx` tool, and connects via StdioServerTransport.
//
// Architecture note:
//   The tool handler logic is extracted into createLiveMdxHandler() so it can
//   be unit-tested with injectable dependencies (compile, drainPendingRuntimeErrors).
//   createMcpServer() wires the handler with real production dependencies.
//   This follows the dependency injection pattern — the handler factory receives
//   its collaborators rather than importing them directly, making tests trivial.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { LIVE_MDX_TOOL_NAME, LIVE_MDX_TOOL_DESCRIPTION, liveMdxInputSchema, validateParams } from './tools.js';
import type { LiveMdxParams } from './tools.js';
import { compile as defaultCompile } from '../compiler/dispatcher.js';
import type { CompileInput, CompileOutput } from '../compiler/dispatcher.js';
import { drainPendingRuntimeErrors as defaultGetPendingRuntimeErrors, pushRender as defaultPushRender } from '../daemon.js';
import { openBrowser } from './browser.js';
import { SERVER_NAME, SERVER_VERSION } from './constants.js';

// ──────────────────────────────────────────────
// Tool handler factory (dependency injection)
// ──────────────────────────────────────────────

/**
 * Dependencies required by the live_mdx tool handler.
 *
 * Uses structural typing so both real implementations and test mocks
 * satisfy the contract.
 */
export interface LiveMdxHandlerDeps {
  compile: (input: CompileInput) => Promise<CompileOutput>;
  drainPendingRuntimeErrors: (channelId: string) => unknown[];
  pushRender: (channelId: string, html: string, compilationId: string) => void;
  resolveDefaultCwd?: () => string;
}

/**
 * Create the live_mdx tool handler callback.
 *
 * The returned function implements the protocol.md §3 flow:
 *   1. Validate input params via validateParams() from tools.ts
 *   2. If invalid, return an error response with isError: true
 *   3. Call compile() from the dispatcher
 *   4. Drain pending runtime errors for the channel
 *   5. Return success or compile-error response in §3.2 format
 *
 * Handler errors are never thrown — all failures are encoded in the
 * CallToolResult response with isError: true.
 *
 * @param deps - Injectable dependencies (compile, getPendingRuntimeErrors)
 * @returns An async tool callback compatible with McpServer.registerTool()
 */
export function createLiveMdxHandler(deps: LiveMdxHandlerDeps) {
  return async (params: LiveMdxParams): Promise<CallToolResult> => {
    // ── Step 1: Resolve cwd ──
    const cwd = params.cwd?.trim() ? params.cwd : deps.resolveDefaultCwd?.() ?? '';

    const resolvedParams: LiveMdxParams = {
      channel: params.channel,
      cwd,
      mdx: params.mdx,
      openBrowser: params.openBrowser,
    };

    // ── Step 2: Validate input ──
    const validationErrors = validateParams(resolvedParams);
    if (validationErrors) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              status: 'error',
              compilationId: '',
              errors: validationErrors.map((e) => ({
                code: 'INVALID_PARAMS',
                message: `${e.field}: ${e.message}`,
              })),
              pendingRuntimeErrors: [],
            }),
          },
        ],
        isError: true,
      };
    }

    // ── Step 3: Compile ──
    const result = await deps.compile({
      channel: resolvedParams.channel,
      cwd: resolvedParams.cwd!,
      mdx: resolvedParams.mdx,
    });

    // ── Step 4: Drain pending runtime errors ──
    const pendingRuntimeErrors = deps.drainPendingRuntimeErrors(resolvedParams.channel);

    // ── Step 5: Push compiled HTML to the daemon's channel ──
    if (!result.error && result.html) {
      deps.pushRender(resolvedParams.channel, result.html, result.compilationId);
    }

    // ── Step 6: Open browser if requested (default: true) ──
    const shouldOpenBrowser = resolvedParams.openBrowser !== false;
    if (!result.error && shouldOpenBrowser && result.viewUrl) {
      openBrowser(result.viewUrl);
    }

    // ── Step 7: Build response per protocol.md §3.2 ──
    if (result.error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              status: 'error',
              compilationId: result.compilationId,
              errors: [
                {
                  code: result.errorCode || 'UNKNOWN',
                  message: result.error,
                },
              ],
              pendingRuntimeErrors,
            }),
          },
        ],
        isError: true,
      };
    }

    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            status: 'success',
            compilationId: result.compilationId,
            viewUrl: result.viewUrl,
            warnings: result.warnings,
            pendingRuntimeErrors,
          }),
        },
      ],
    };
  };
}

// ──────────────────────────────────────────────
// Server factory
// ──────────────────────────────────────────────

/**
 * Create and configure the LiveMDX MCP server.
 *
 * Creates an McpServer instance from @modelcontextprotocol/sdk, registers
 * the `live_mdx` tool (protocol.md §3), and wires the handler with
 * production dependencies.
 *
 * The returned server is ready to connect via StdioServerTransport:
 *
 * ```typescript
 * const server = createMcpServer();
 * const transport = new StdioServerTransport();
 * await server.connect(transport);
 * ```
 *
 * STDIO trust model: no token required — the STDIO channel is a local
 * trust boundary (ref: protocol.md §2).
 *
 * @returns A configured McpServer instance with live_mdx tool registered.
 */
export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  server.registerTool(
    LIVE_MDX_TOOL_NAME,
    {
      description: LIVE_MDX_TOOL_DESCRIPTION,
      inputSchema: liveMdxInputSchema,
    },
    createLiveMdxHandler({
      compile: defaultCompile,
      drainPendingRuntimeErrors: defaultGetPendingRuntimeErrors,
      pushRender: defaultPushRender,
    }),
  );

  return server;
}

// Re-export StdioServerTransport for convenience — callers should use this
// when connecting the server:
//
//   const transport = new StdioServerTransport();
//   await server.connect(transport);
export { StdioServerTransport };
export { SERVER_NAME, SERVER_VERSION } from './constants.js';