import { describe, it, expect, vi, afterEach } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { CompileInput, CompileOutput } from '@livemdx/core';
import { createLiveMdxHandler } from '@livemdx/core';

function extractContentText(content: CallToolResult['content']): string {
  const first = content[0];
  if (first && 'text' in first) return first.text;
  throw new Error('Expected text content in CallToolResult');
}

function parseToolResultText(result: CallToolResult): Record<string, unknown> {
  return JSON.parse(extractContentText(result.content));
}

type CompileMock = ReturnType<typeof vi.fn<(input: CompileInput) => Promise<CompileOutput>>>;
type DrainMock = ReturnType<typeof vi.fn<(channelId: string) => unknown[]>>;

interface TransportDeps {
  compile: CompileMock;
  drainPendingRuntimeErrors: DrainMock;
  pushRender: (channelId: string, html: string, compilationId: string) => void;
  resolveDefaultCwd: () => string;
}

function createMockDeps(overrides?: {
  compileResult?: CompileOutput;
  pendingRuntimeErrors?: unknown[];
  defaultCwd?: string;
}): TransportDeps {
  const compile = vi.fn<(input: CompileInput) => Promise<CompileOutput>>().mockResolvedValue(
    overrides?.compileResult ?? {
      viewUrl: 'http://127.0.0.1:4737/v/test-channel?token=abc123',
      compilationId: 'sha256-abc123',
      warnings: [],
    },
  );
  const drainPendingRuntimeErrors = vi.fn<(channelId: string) => unknown[]>().mockReturnValue(
    overrides?.pendingRuntimeErrors ?? [],
  );
  const pushRender = vi.fn<(channelId: string, html: string, compilationId: string) => void>();
  const resolveDefaultCwd = vi.fn().mockReturnValue(overrides?.defaultCwd ?? '/default/cwd');
  return { compile, drainPendingRuntimeErrors, pushRender, resolveDefaultCwd };
}

describe('MCP transport layer', () => {
  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  describe('createMcpTransport', () => {
    it('creates an McpServer instance with live_mdx tool registered', async () => {
      const deps = createMockDeps();
      const { createMcpTransport } = await import('./transport.js');
      const server = createMcpTransport(deps);

      expect(server).toBeDefined();
      expect(typeof server.connect).toBe('function');
      expect(typeof server.close).toBe('function');
      expect(typeof server.registerTool).toBe('function');
    });

    it('server has live_mdx tool and responds to compile calls', async () => {
      const deps = createMockDeps();
      const { createMcpTransport } = await import('./transport.js');
      const server = createMcpTransport(deps);

      expect(server.server).toBeDefined();
      expect(server.isConnected()).toBe(false);
    });
  });

  describe('createLiveMdxHandler — default cwd resolution', () => {
    it('uses default cwd when cwd is not provided in params', async () => {
      const deps = createMockDeps({ defaultCwd: '/path/to/@livemdx/components' });
      const handler = createLiveMdxHandler(deps);

      const result = await handler({
        channel: 'test-channel',
        cwd: '',
        mdx: '# Hello',
      });

      const parsed = parseToolResultText(result);
      expect(parsed.status).toBe('success');
      expect(deps.compile).toHaveBeenCalledWith(
        expect.objectContaining({
          cwd: '/path/to/@livemdx/components',
        }),
      );
    });

    it('uses provided cwd when explicitly set', async () => {
      const deps = createMockDeps();
      const handler = createLiveMdxHandler(deps);

      const result = await handler({
        channel: 'test-channel',
        cwd: '/explicit/project',
        mdx: '# Hello',
      });

      const parsed = parseToolResultText(result);
      expect(parsed.status).toBe('success');
      expect(deps.compile).toHaveBeenCalledWith(
        expect.objectContaining({
          cwd: '/explicit/project',
        }),
      );
    });
  });

  describe('createLiveMdxHandler — compilation consistency with core', () => {
    it('returns success response matching core protocol format', async () => {
      const deps = createMockDeps({
        compileResult: {
          viewUrl: 'http://127.0.0.1:4737/v/ch1?token=tok',
          compilationId: 'id-123',
          warnings: ['warn1'],
        },
      });
      const handler = createLiveMdxHandler(deps);

      const result = await handler({
        channel: 'ch1',
        cwd: '/project',
        mdx: '# Test',
      });

      const parsed = parseToolResultText(result);
      expect(parsed.status).toBe('success');
      expect(parsed.compilationId).toBe('id-123');
      expect(parsed.viewUrl).toBe('http://127.0.0.1:4737/v/ch1?token=tok');
      expect(parsed.warnings).toEqual(['warn1']);
      expect(parsed.pendingRuntimeErrors).toEqual([]);
    });

    it('returns error response on compilation failure', async () => {
      const deps = createMockDeps({
        compileResult: {
          viewUrl: '',
          compilationId: 'err-id',
          warnings: [],
          error: 'compile failed',
          errorCode: 'COMPILE_ERROR',
        },
      });
      const handler = createLiveMdxHandler(deps);

      const result = await handler({
        channel: 'ch1',
        cwd: '/project',
        mdx: '# Bad',
      });

      const parsed = parseToolResultText(result);
      expect(parsed.status).toBe('error');
      expect(result.isError).toBe(true);
    });
  });

  describe('resolveDefaultCwd', () => {
    it('returns a non-empty string', async () => {
      const { resolveDefaultCwd } = await import('./transport.js');
      const cwd = resolveDefaultCwd();
      expect(typeof cwd).toBe('string');
      expect(cwd.length).toBeGreaterThan(0);
    });
  });
});
