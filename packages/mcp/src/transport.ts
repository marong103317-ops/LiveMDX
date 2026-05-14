import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  compile as defaultCompile,
  drainPendingRuntimeErrors as defaultDrainPendingRuntimeErrors,
  pushRender as defaultPushRender,
  LIVE_MDX_TOOL_NAME,
  LIVE_MDX_TOOL_DESCRIPTION,
  liveMdxInputSchema,
  SERVER_NAME,
  SERVER_VERSION,
  createLiveMdxHandler,
} from '@livemdx/core';
import type { LiveMdxHandlerDeps } from '@livemdx/core';
import path from 'node:path';

export { SERVER_NAME, SERVER_VERSION } from '@livemdx/core';
export { StdioServerTransport };

export function resolveDefaultCwd(): string {
  try {
    const componentsPackagePath = require.resolve('@livemdx/components/package.json');
    return path.dirname(componentsPackagePath);
  } catch {
    return process.cwd();
  }
}

export interface TransportDeps extends LiveMdxHandlerDeps {
  resolveDefaultCwd: () => string;
}

const defaultTransportDeps: TransportDeps = {
  compile: defaultCompile,
  drainPendingRuntimeErrors: defaultDrainPendingRuntimeErrors,
  pushRender: defaultPushRender,
  resolveDefaultCwd,
};

export function createMcpTransport(deps: TransportDeps = defaultTransportDeps): McpServer {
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
    createLiveMdxHandler(deps),
  );

  return server;
}
