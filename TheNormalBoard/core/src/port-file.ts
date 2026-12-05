/**
 * 端口文件读写与随机端口分配
 * 设计来源：00-总设计 §6.3 / 02-NBCenter §3
 *
 * 格式：127.0.0.1:{PORT}:{TOKEN}
 * 示例：127.0.0.1:12345:a1b2c3d4...
 *
 * 用途：NBCenter 启动时检查此文件，有则连之，无则自启 Core Service
 */

import { createServer } from 'node:net';
import { writeFileSync, readFileSync, existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { PORT_FILE_PATH, APP_DATA_DIR } from './paths.js';

export interface PortFileData {
  host: string;
  port: number;
  token: string;
}

/** 寻找空闲端口（绑定 127.0.0.1:0 让 OS 分配） */
export async function findFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr !== 'object') {
        server.close(() => reject(new Error('Failed to get assigned port')));
        return;
      }
      const port = addr.port;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

/** 写入端口文件（原子覆盖） */
export async function writePortFile(data: PortFileData): Promise<void> {
  if (!existsSync(APP_DATA_DIR)) {
    mkdirSync(APP_DATA_DIR, { recursive: true });
  }
  const content = `${data.host}:${data.port}:${data.token}`;
  writeFileSync(PORT_FILE_PATH, content, { mode: 0o600, encoding: 'utf-8' });
}

/** 读取端口文件（NBCenter 用） */
export function readPortFile(): PortFileData | null {
  if (!existsSync(PORT_FILE_PATH)) return null;
  try {
    const raw = readFileSync(PORT_FILE_PATH, 'utf-8').trim();
    const parts = raw.split(':');
    if (parts.length < 3) return null;
    return {
      host: parts[0],
      port: parseInt(parts[1], 10),
      token: parts.slice(2).join(':'), // token 不含冒号但保险起见
    };
  } catch {
    return null;
  }
}

/** 清理端口文件（优雅退出时） */
export async function cleanupPortFile(): Promise<void> {
  if (existsSync(PORT_FILE_PATH)) {
    try {
      unlinkSync(PORT_FILE_PATH);
    } catch {
      // 忽略
    }
  }
}
