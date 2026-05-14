// ref: docs/design/test-cases.md CP-11
import { describe, it, expect } from 'vitest';
import { generateId } from './hash.js';

describe('generateId (CP-11)', () => {
  it('returns consistent hash for identical cwd+mdx', () => {
    const a = generateId('/project', '# Hello');
    const b = generateId('/project', '# Hello');
    expect(a).toBe(b);
  });

  it('returns different hash for different cwd', () => {
    const a = generateId('/project-a', '# Hello');
    const b = generateId('/project-b', '# Hello');
    expect(a).not.toBe(b);
  });

  it('returns different hash for different mdx', () => {
    const a = generateId('/project', '# Hello');
    const b = generateId('/project', '# World');
    expect(a).not.toBe(b);
  });

  it('returns a 64-character hex string (SHA256 output)', () => {
    const id = generateId('/project', 'test');
    expect(id).toMatch(/^[0-9a-f]{64}$/);
  });
});
