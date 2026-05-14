// ref: docs/design/protocol.md §5.3 — ErrorCode enum
import { describe, it, expect } from 'vitest';
import { ERROR_CODES } from './errors.js';

describe('Protocol error codes (§5.3)', () => {
  it('defines all 7 error codes from the protocol spec', () => {
    expect(ERROR_CODES).toHaveLength(7);
  });

  it('includes COMPILE_TIMEOUT', () => {
    expect(ERROR_CODES).toContain('COMPILE_TIMEOUT');
  });

  it('includes MEMORY_LIMIT', () => {
    expect(ERROR_CODES).toContain('MEMORY_LIMIT');
  });

  it('includes RESOURCE_EXCEEDS_LIMIT', () => {
    expect(ERROR_CODES).toContain('RESOURCE_EXCEEDS_LIMIT');
  });

  it('includes BLACKLISTED_MODULE', () => {
    expect(ERROR_CODES).toContain('BLACKLISTED_MODULE');
  });

  it('includes PATH_TRAVERSAL', () => {
    expect(ERROR_CODES).toContain('PATH_TRAVERSAL');
  });

  it('includes MODULE_NOT_FOUND', () => {
    expect(ERROR_CODES).toContain('MODULE_NOT_FOUND');
  });

  it('includes SYNTAX_ERROR', () => {
    expect(ERROR_CODES).toContain('SYNTAX_ERROR');
  });
});
