// Use inline compilation to avoid worker thread path resolution issues
// when @livemdx/core is loaded through a symlink.
process.env.LIVEMDX_INLINE_COMPILE = '1';

import { startDaemon, stopDaemon } from '@livemdx/core';
import { createMcpTransport, StdioServerTransport } from './transport.js';

export async function startMcpServer(): Promise<void> {
  const daemon = await startDaemon();

  const server = createMcpTransport();
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const shutdown = async () => {
    try {
      await server.close();
    } catch {
      // already closed
    }
    await stopDaemon(daemon);
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startMcpServer().catch(err => {
  console.error('Failed to start MCP server:', err);
  process.exit(1);
});
export { createMcpTransport, StdioServerTransport };
