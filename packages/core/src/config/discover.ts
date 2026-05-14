import path from 'path';
import fs from 'fs';

export interface LiveMDXConfig {
  workspace?: string;
  workspaceValid?: boolean;
  defaultComponents?: string[];
}

/**
 * Discover LiveMDX configuration from a directory's package.json.
 *
 * Reads the top-level `livemdx` field and extracts known keys.
 * Returns null when the field is absent, the file is missing,
 * or the file contains invalid JSON.
 *
 * @param dir - Absolute path to the directory containing package.json
 * @returns Parsed config, or null if not discoverable
 */
export function discoverConfig(dir: string): LiveMDXConfig | null {
  const pkgPath = path.join(dir, 'package.json');

  let raw: string;
  try {
    raw = fs.readFileSync(pkgPath, 'utf-8');
  } catch {
    return null;
  }

  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }

  const livemdx = pkg.livemdx;
  if (livemdx == null) return null;
  if (typeof livemdx !== 'object' || Array.isArray(livemdx)) return null;

  const src = livemdx as Record<string, unknown>;
  const config: LiveMDXConfig = {};

  if (typeof src.workspace === 'string') {
    config.workspace = src.workspace;
    config.workspaceValid = fs.existsSync(src.workspace);
  }

  if (
    Array.isArray(src.defaultComponents) &&
    src.defaultComponents.every((v): v is string => typeof v === 'string')
  ) {
    config.defaultComponents = src.defaultComponents;
  }

  return config;
}
