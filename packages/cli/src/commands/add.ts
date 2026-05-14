import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface AddDeps {
  execSync: (command: string, options: { cwd: string }) => unknown;
  resolveComponentsDir: () => string;
}

function defaultResolveComponentsDir(): string {
  try {
    const pkgPath = require.resolve('@livemdx/components/package.json');
    return path.dirname(pkgPath);
  } catch {
    return path.resolve(__dirname, '../../../components');
  }
}

export async function handleAdd(
  packages: string[],
  options?: { componentsDir?: string },
  deps?: Partial<AddDeps>,
): Promise<void> {
  const exec = deps?.execSync ?? execSync;
  const resolveDir = deps?.resolveComponentsDir ?? defaultResolveComponentsDir;
  const componentsDir = options?.componentsDir ?? resolveDir();

  try {
    exec(`npm install ${packages.join(' ')}`, { cwd: componentsDir });
    console.log(`Installed: ${packages.join(', ')}`);
  } catch (err) {
    console.error(
      `Failed to install packages: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }
}
