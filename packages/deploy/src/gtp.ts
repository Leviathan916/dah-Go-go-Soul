import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface GtpHandshakeOptions {
  executable: string;
  modelPath: string;
  configPath?: string;
  timeoutMs?: number;
  env?: Record<string, string>;
}

export interface GtpHandshakeResult {
  ok: boolean;
  version?: string;
  responses: string[];
  error?: string;
  durationMs: number;
}

/**
 * 真实进程的 GTP 握手：启动 `katago gtp`，发送 version / boardsize / clear_board，
 * 读取应答后退出。超时或非成功应答都明确失败，不伪造结果。
 */
export async function gtpHandshake(options: GtpHandshakeOptions): Promise<GtpHandshakeResult> {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? 30_000;
  const args = ['gtp', '-model', options.modelPath, ...(options.configPath ? ['-config', options.configPath] : [])];
  const child = spawn(options.executable, args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...(options.env ?? {}), NODE_OPTIONS: '' },
  });
  const responses: string[] = [];
  let stderr = '';
  child.stderr?.on('data', (chunk) => { stderr += String(chunk); });
  const rl = createInterface({ input: child.stdout! });

  const waitFor = (command: string): Promise<string> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`GTP 超时：${command}`)), timeoutMs);
    const onLine = (line: string): void => {
      const text = line.trim();
      if (text.startsWith('=') || text.startsWith('?')) {
        clearTimeout(timer);
        rl.off('line', onLine);
        if (text.startsWith('?')) reject(new Error(`GTP 错误：${command} → ${text}`));
        else resolve(text.replace(/^=\s*/, ''));
      }
    };
    rl.on('line', onLine);
    child.stdin!.write(`${command}\n`);
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('GTP 引擎启动超时')), timeoutMs);
      child.once('spawn', () => { clearTimeout(timer); resolve(); });
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
    });
    const version = await waitFor('version');
    responses.push(`version: ${version}`);
    responses.push(`boardsize: ${await waitFor('boardsize 19')}`);
    responses.push(`clear_board: ${await waitFor('clear_board')}`);
    child.stdin!.write('quit\n');
    await new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
      setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
    });
    return { ok: true, version, responses, durationMs: Date.now() - started };
  } catch (error) {
    child.kill('SIGKILL');
    return {
      ok: false,
      responses,
      error: `${error instanceof Error ? error.message : String(error)}${stderr ? `\n${stderr.slice(-500)}` : ''}`,
      durationMs: Date.now() - started,
    };
  } finally {
    rl.close();
  }
}
