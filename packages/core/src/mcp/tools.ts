// ref: docs/design/decisions.md DC-1
// TODO: DC-1 — define `live_mdx` tool interface & schema

import * as z from 'zod/v4';

export const LIVE_MDX_TOOL_NAME = 'live_mdx';

export const LIVE_MDX_TOOL_DESCRIPTION = '编译 MDX 内容并返回视图 URL。触发编译后将结果推送到对应频道的所有 WebSocket 连接。';

export const liveMdxInputSchema = {
  channel: z.string().describe('频道 ID，用于隔离不同的会话/视图'),
  cwd: z.string().optional().describe('项目的绝对根路径，省略时使用默认组件 workspace'),
  mdx: z.string().describe('待编译的 MDX 文本内容'),
  openBrowser: z.boolean().optional().default(true).describe('是否自动在系统默认浏览器中打开视图 URL，默认为 true'),
};

export interface LiveMdxParams {
  channel: string;
  cwd?: string;
  mdx: string;
  openBrowser?: boolean;
  [key: string]: unknown;
}

export interface ValidationError {
  field: string;
  message: string;
}

export function validateParams(params: Record<string, unknown>): ValidationError[] | null {
  const errors: ValidationError[] = [];

  if (!params.channel || typeof params.channel !== 'string' || params.channel.trim() === '') {
    errors.push({ field: 'channel', message: 'channel is required and must be a non-empty string' });
  }
  if (!params.cwd || typeof params.cwd !== 'string' || params.cwd.trim() === '') {
    errors.push({ field: 'cwd', message: 'cwd is required and must be a non-empty string' });
  }
  if (!params.mdx || typeof params.mdx !== 'string' || params.mdx.trim() === '') {
    errors.push({ field: 'mdx', message: 'mdx is required and must be a non-empty string' });
  }
  if (params.openBrowser !== undefined && typeof params.openBrowser !== 'boolean') {
    errors.push({ field: 'openBrowser', message: 'openBrowser must be a boolean' });
  }

  return errors.length > 0 ? errors : null;
}
