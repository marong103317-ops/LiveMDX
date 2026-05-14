import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { compileInWorker } from './worker.js';

describe('Compiler Worker — compilation pipeline', () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'livemdx-test-'));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function dir(...segments: string[]): string {
    return path.join(tmpDir, ...segments);
  }

  function writeFile(relativePath: string, content: string): void {
    const fullPath = dir(relativePath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf-8');
  }

  describe('CP-01 — basic MDX compilation', () => {
    it('compiles # Hello to self-contained HTML with bundled JS', async () => {
      const result = await compileInWorker({ cwd: tmpDir, mdx: '# Hello', channel: 't-cp01' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      expect(result.html).toMatch(/^<!DOCTYPE html>/i);
      expect(result.html).toContain('"h1"');
      expect(result.html).toContain('"Hello"');
      expect(result.html).toContain('<script>');
      expect(typeof result.compilationId).toBe('string');
      expect(result.compilationId.length).toBeGreaterThan(0);
    });
  });

  describe('CP-02 — node_modules resolution', () => {
    beforeAll(() => {
      writeFile('node_modules/test-lib/index.js', 'module.exports = { name: "test-lib" };');
      writeFile('node_modules/test-lib/package.json', JSON.stringify({ name: 'test-lib', main: 'index.js' }));
    });

    it('resolves and bundles a dependency from node_modules', async () => {
      const mdx = `import lib from 'test-lib'\n\n# Hello\n\nexport default () => <div>{lib.name}</div>`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-cp02' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
    });
  });

  describe('CP-03 — path alias resolution', () => {
    beforeAll(() => {
      writeFile('src/components/Foo.tsx', 'export default function Foo() { return "Foo"; }');
      writeFile(
        'tsconfig.json',
        JSON.stringify({
          compilerOptions: {
            baseUrl: '.',
            paths: { '@/*': ['./src/*'] },
            jsx: 'react-jsx',
          },
        }),
      );
    });

    it('resolves @/ alias from tsconfig paths', async () => {
      const mdx = `import Foo from '@/components/Foo'\n\n# Hello\n\n<Foo />`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-cp03' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
    });
  });

  describe('CP-06 — CSS inline', () => {
    beforeAll(() => {
      writeFile('style.css', 'body { color: red; }');
    });

    it('inlines imported CSS as <style> tag', async () => {
      const mdx = `import './style.css'\n\n# Hello`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-cp06' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      expect(result.html).toContain('<style>');
      expect(result.html).toContain('body { color: red; }');
    });
  });

  describe('CP-07 — small image inline', () => {
    beforeAll(() => {
      const pixels = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
        0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
        0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
        0x00, 0x00, 0x09, 0x00, 0x01, 0x42, 0x0c, 0xda,
        0xb5, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
        0x44, 0xae, 0x42, 0x60, 0x82,
      ]);
      writeFile('icon.png', '');
      fs.writeFileSync(dir('icon.png'), pixels);
    });

    it('inlines small PNG as base64 data URI', async () => {
      const mdx = `import icon from './icon.png'\n\n# Hello\n\n<img src={icon} alt="icon" />`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-cp07' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      expect(result.html).toContain('data:image/png;base64,');
    });
  });

  describe('CP-04 — blacklisted module', () => {
    it('rejects .node module imports with BLACKLISTED_MODULE error', async () => {
      const mdx = `import addon from './native.node'\n\n# Hello`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-cp04' });
      expect(result.html).toBeUndefined();
      expect(result.error).toBeDefined();
      expect(result.errorCode).toBe('BLACKLISTED_MODULE');
    });
  });

  describe('CP-05 — path traversal', () => {
    it('rejects path traversal with PATH_TRAVERSAL error', async () => {
      const mdx = `import secret from '../../etc/passwd'\n\n# Hello`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-cp05' });
      expect(result.html).toBeUndefined();
      expect(result.error).toBeDefined();
      expect(result.errorCode).toBe('PATH_TRAVERSAL');
    });
  });

  describe('RENDER-01 — LaTeX formula rendering', () => {
    it('compiles $E=mc^2$ into HTML with katex class', async () => {
      const result = await compileInWorker({ cwd: tmpDir, mdx: '$E=mc^2$', channel: 't-render01' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      expect(result.html).toContain('katex');
    });
  });

  describe('RENDER-02 — GFM task list', () => {
    it('compiles - [x] done into task list item with checked checkbox', async () => {
      const mdx = `- [x] done\n- [ ] pending`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-render02' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      expect(result.html).toContain('task-list-item');
      expect(result.html).toContain('checked: true');
    });
  });

  describe('RENDER-03 — GFM table and strikethrough', () => {
    it('compiles table and strikethrough into HTML', async () => {
      const mdx = '| a | b |\n| --- | --- |\n| 1 | 2 |\n\n~~text~~';
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-render03' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      expect(result.html).toContain('"table"');
      expect(result.html).toContain('"del"');
    });
  });

  describe('RENDER-04 — code syntax highlighting', () => {
    it('compiles fenced code block with highlight.js classes', async () => {
      const mdx = '```ts\nconst x: number = 1\n```';
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-render04' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      expect(result.html).toContain('hljs-keyword');
    });
  });

  describe('RENDER-05 — built-in CSS injection', () => {
    it('injects three built-in <style> tags into HTML head', async () => {
      const result = await compileInWorker({ cwd: tmpDir, mdx: '# Hello', channel: 't-render05' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      // Count <style> tags — should be at least 3 (base highlight + katex + base)
      const styleMatches = result.html!.match(/<style>/g) || [];
      expect(styleMatches.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('RENDER-06 — user CSS cascading priority', () => {
    beforeAll(() => {
      writeFile('override.css', 'pre { color: rgb(255, 0, 0); }');
    });

    it('places user CSS <style> after built-in <style> tags', async () => {
      const mdx = `import './override.css'\n\n# Hello`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-render06' });
      expect(result.error).toBeUndefined();
      expect(result.html).toBeDefined();
      const html = result.html!;
      const builtinPos = html.indexOf('contains-task-list');
      const userPos = html.indexOf('rgb(255, 0, 0)');
      expect(builtinPos).toBeGreaterThan(-1);
      expect(userPos).toBeGreaterThan(-1);
      expect(userPos).toBeGreaterThan(builtinPos);
    });
  });

  describe('CP-08 — large resource exceeds limit', () => {
    beforeAll(() => {
      const size = 11 * 1024;
      const buf = Buffer.alloc(size);
      buf.writeUInt16BE(0xffd8, 0);
      for (let i = 2; i < size; i++) {
        buf[i] = Math.floor(Math.random() * 256);
      }
      writeFile('large.jpg', '');
      fs.writeFileSync(dir('large.jpg'), buf);
    });

    it('rejects >10KB resource with RESOURCE_EXCEEDS_LIMIT error', async () => {
      const mdx = `import big from './large.jpg'\n\n# Hello`;
      const result = await compileInWorker({ cwd: tmpDir, mdx, channel: 't-cp08' });
      expect(result.html).toBeUndefined();
      expect(result.error).toBeDefined();
      expect(result.errorCode).toBe('RESOURCE_EXCEEDS_LIMIT');
      expect(result.error).toBe('资源过大，请将资源置于本地并缩小体积，管道不支持外部 URL 逃逸');
    });
  });
});