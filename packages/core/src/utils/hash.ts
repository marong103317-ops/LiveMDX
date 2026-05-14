// ref: docs/design/decisions.md DC-2
// TODO: DC-2 — SHA256(cwd+mdx) fingerprint

import { createHash } from 'crypto';

export function generateId(cwd: string, mdx: string): string {
  return createHash('sha256').update(cwd + mdx).digest('hex');
}
