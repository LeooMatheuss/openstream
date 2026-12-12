import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export class FfmpegError extends Error {}

/**
 * Executa ffmpeg/ffprobe sem shell (argumentos em lista: nada é interpretado), com tempo limite.
 * `onLine` recebe cada linha da saída padrão (usada pelo `-progress pipe:1`).
 */
export function runTool(
  bin: string,
  args: string[],
  options: { onLine?: (line: string) => void; timeoutMs?: number } = {},
): Promise<{ stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = options.timeoutMs
      ? setTimeout(() => child.kill('SIGKILL'), options.timeoutMs)
      : undefined;

    createInterface({ input: child.stdout }).on('line', (line) => {
      if (options.onLine) options.onLine(line);
      else stdout += `${line}\n`;
    });
    child.stderr.on('data', (chunk: Buffer) => {
      // Guarda só o final: é onde o FFmpeg explica o erro.
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new FfmpegError(`Não foi possível executar ${bin}: ${error.message}`));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) return resolve({ stdout });
      const detail = stderr.trim().split('\n').slice(-5).join(' | ');
      reject(new FfmpegError(`${bin} terminou com ${signal ?? `código ${code}`}: ${detail}`));
    });
  });
}
