import { Command } from 'commander';
import {
  checkNodeVersion,
  startDaemonBackground,
  stopDaemonBackground,
  getDaemonStatus,
} from './start.js';
import { handleInit } from './commands/init.js';
import { handleAdd } from './commands/add.js';
import { handleLs } from './commands/ls.js';

declare const VERSION: string;

// ──────────────────────────────────────────────
// Foreground MCP mode (dependency-injected)
// ──────────────────────────────────────────────

export interface ForegroundDeps<
  TDaemon = unknown,
  TTransport = unknown,
> {
  startDaemon: () => Promise<TDaemon>;
  stopDaemon: (daemon: TDaemon) => Promise<void>;
  createMcpServer: () => { connect: (transport: TTransport) => Promise<void>; close: () => Promise<void> };
  StdioServerTransport: new () => TTransport;
}

export async function runForeground<
  TDaemon = unknown,
  TTransport = unknown,
>(deps: ForegroundDeps<TDaemon, TTransport>): Promise<void> {
  const daemon = await deps.startDaemon();
  const server = deps.createMcpServer();
  const transport = new deps.StdioServerTransport();
  await server.connect(transport);

  const shutdown = async () => {
    await server.close();
    await deps.stopDaemon(daemon);
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

// ──────────────────────────────────────────────
// Daemon mode
// ──────────────────────────────────────────────
// When LIVEMDX_DAEMON=1 is set, the process acts as the daemon itself —
// it calls startDaemon() from @livemdx/core and keeps the event loop alive
// via the Fastify HTTP server. This is used by `livemdx start` to spawn
// the background daemon process.
// ref: docs/design/decisions.md DC-1

if (process.env.LIVEMDX_DAEMON === '1') {
  const { startDaemon } = await import('@livemdx/core');
  const portEnv = process.env.LIVEMDX_DAEMON_PORT;
  const port = portEnv ? parseInt(portEnv, 10) : undefined;
  await startDaemon(port);
  // Fastify keeps the event loop alive — the process stays running until
  // it receives SIGTERM/SIGINT (handled by startDaemon's signal handlers).
} else {
  const program = new Command();

  program
    .name('livemdx')
    .description('LiveMDX — local MDX compile & push daemon')
    .version(VERSION)
    .action(async () => {
      const { startDaemon, stopDaemon, createMcpServer, StdioServerTransport } =
        await import('@livemdx/core');
      await runForeground({ startDaemon, stopDaemon, createMcpServer, StdioServerTransport });
    });

  // ── `start` command ──
  program
    .command('start')
    .description('Start the LiveMDX daemon in background')
    .option('-p, --port <number>', 'Port to bind to (default: 4737-4747 range)', parseInt)
    .action(handleStart);

  // ── `stop` command ──
  program
    .command('stop')
    .description('Stop the running LiveMDX daemon')
    .action(handleStop);

  // ── `status` command ──
  program
    .command('status')
    .description('Show LiveMDX daemon status')
    .action(handleStatus);

  // ── `init` command ──
  program
    .command('init')
    .description('Initialize MCP configuration for AI assistants')
    .option('-t, --target <target>', 'Target AI assistant (claude or cursor)', 'claude')
    .action(handleInit);

  // ── `add` command ──
  program
    .command('add <packages...>')
    .description('Install component packages to the default workspace')
    .action(handleAdd);

  // ── `ls` command ──
  program
    .command('ls')
    .description('List installed component packages')
    .action(handleLs);

  program.parse(process.argv);
}

// ──────────────────────────────────────────────
// Command handlers (exported for testing)
// ──────────────────────────────────────────────

/**
 * Handler for the `livemdx start` command.
 *
 * Checks Node version, then spawns the daemon in background mode.
 * If the daemon is already running, prints an error and exits.
 * On success, prints the port number.
 *
 * @param options - Commander parsed options (may contain `port`).
 *
 * Exposed as a separate function to allow unit testing.
 */
export async function handleStart(options?: { port?: number }): Promise<void> {
  try {
    const versionErr = checkNodeVersion();
    if (versionErr) {
      console.error(versionErr);
      process.exit(1);
    }

    const port = await startDaemonBackground(options?.port);
    console.log(`LiveMDX daemon started on port ${port}`);
    console.log(`View URL: http://127.0.0.1:${port}/v/<channel>?token=<token>`);
  } catch (err) {
    console.error(`Failed to start daemon: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

/**
 * Handler for the `livemdx stop` command.
 *
 * Reads the lock file, kills the daemon process, and cleans up state files.
 * On success, prints a confirmation message.
 * On failure (no lock, stale lock, error during kill), prints the error and exits.
 *
 * Exposed as a separate function to allow unit testing.
 */
export async function handleStop(): Promise<void> {
  try {
    await stopDaemonBackground();
    console.log('LiveMDX daemon stopped.');
  } catch (err) {
    console.error(`Failed to stop daemon: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

/**
 * Handler for the `livemdx status` command.
 *
 * Reads the state files and process liveness to report the current daemon status.
 * Prints a human-readable summary to stdout.
 *
 * Exposed as a separate function to allow unit testing.
 */
export async function handleStatus(): Promise<void> {
  const status = await getDaemonStatus();

  if (!status.running) {
    console.log('LiveMDX daemon is not running.');
    return;
  }

  console.log('LiveMDX daemon is running.');
  console.log(`  Port:    ${status.port ?? 'unknown'}`);
  console.log(`  PID:     ${status.pid ?? 'unknown'}`);
  console.log(`  Version: ${status.version ?? 'unknown'}`);
}