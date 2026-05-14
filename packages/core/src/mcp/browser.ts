import { spawn } from 'child_process';
import { platform } from 'os';

export function openBrowser(url: string): void {
  const currentPlatform = platform();

  try {
    if (currentPlatform === 'win32') {
      spawn('cmd', ['/c', 'start', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (currentPlatform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // 静默失败，不影响编译结果
  }
}
