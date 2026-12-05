/**
 * 端口文件 + 令牌文件读写（NBCenter 内联版）
 * 与 TheNormalBoard/core/src/port-file.ts / auth.ts 保持一致
 */
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { PORT_FILE_PATH, TOKEN_FILE_PATH } from './paths.js';

export interface PortFileData {
  host: string;
  port: number;
  token: string;
}

export function readPortFile(): PortFileData | null {
  if (!existsSync(PORT_FILE_PATH)) return null;
  try {
    const raw = readFileSync(PORT_FILE_PATH, 'utf-8').trim();
    const parts = raw.split(':');
    if (parts.length < 3) return null;
    return {
      host: parts[0],
      port: parseInt(parts[1], 10),
      token: parts.slice(2).join(':'),
    };
  } catch {
    return null;
  }
}

export function cleanupPortFile(): void {
  if (existsSync(PORT_FILE_PATH)) {
    try { unlinkSync(PORT_FILE_PATH); } catch { /* ignore */ }
  }
}

export function readTokenFile(): string | null {
  if (!existsSync(TOKEN_FILE_PATH)) return null;
  try {
    const content = readFileSync(TOKEN_FILE_PATH, 'utf-8').trim();
    return content || null;
  } catch {
    return null;
  }
}
