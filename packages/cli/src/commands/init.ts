import path from 'node:path';
import fs from 'node:fs/promises';

const MCP_CONFIG = {
  mcpServers: {
    livemdx: {
      command: 'npx',
      args: ['@livemdx/mcp'],
    },
  },
} as const;

type InitTarget = 'claude' | 'cursor';

function resolveConfigPath(target: InitTarget, cwd: string): string {
  if (target === 'cursor') {
    return path.join(cwd, '.cursor', 'mcp.json');
  }
  return path.join(cwd, '.mcp.json');
}

export async function handleInit(options?: { target?: string; cwd?: string }): Promise<void> {
  const targetInput = options?.target;
  let target: InitTarget;

  if (targetInput === undefined) {
    target = 'claude';
  } else if (targetInput === 'claude' || targetInput === 'cursor') {
    target = targetInput;
  } else {
    console.error(`Invalid target: ${targetInput}. Must be 'claude' or 'cursor'.`);
    process.exit(1);
    return;
  }

  const cwd = options?.cwd || process.cwd();
  const configPath = resolveConfigPath(target, cwd);

  const exists = await fs.access(configPath).then(() => true).catch(() => false);
  if (exists) {
    console.error(`Config file already exists: ${configPath}. Remove it first or choose a different target.`);
    process.exit(1);
    return;
  }

  if (target === 'cursor') {
    const dir = path.dirname(configPath);
    await fs.mkdir(dir, { recursive: true });
  }

  await fs.writeFile(configPath, JSON.stringify(MCP_CONFIG, null, 2) + '\n');
  console.log(`Created ${configPath}`);
}
