import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface LsDeps {
  resolveComponentsDir: () => string;
  readPackageJson: (dir: string) => Promise<Record<string, unknown>>;
}

function defaultResolveComponentsDir(): string {
  try {
    const pkgPath = require.resolve('@livemdx/components/package.json');
    return path.dirname(pkgPath);
  } catch {
    return path.resolve(__dirname, '../../../components');
  }
}

async function defaultReadPackageJson(dir: string): Promise<Record<string, unknown>> {
  const content = await fs.readFile(path.join(dir, 'package.json'), 'utf-8');
  return JSON.parse(content);
}

export async function handleLs(
  options?: { componentsDir?: string },
  deps?: Partial<LsDeps>,
): Promise<void> {
  const resolveDir = deps?.resolveComponentsDir ?? defaultResolveComponentsDir;
  const readPkg = deps?.readPackageJson ?? defaultReadPackageJson;
  const componentsDir = options?.componentsDir ?? resolveDir();
  const pkg = await readPkg(componentsDir);
  const dependencies = pkg.dependencies as Record<string, string> | undefined;

  if (!dependencies || Object.keys(dependencies).length === 0) {
    console.log('No components installed');
    return;
  }

  for (const [name, version] of Object.entries(dependencies)) {
    console.log(`${name}@${version}`);
  }
}
