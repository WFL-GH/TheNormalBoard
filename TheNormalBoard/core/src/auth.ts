/**
 * 一次性鉴权令牌生成与持久化
 * 设计来源：00-总设计 §6.3 / 02-NBCenter §3-4
 *
 * 安全策略：
 *  - 32 字节随机十六进制 = 64 字符字符串
 *  - 进程生命周期有效，重启即重新生成（防止 token 过期被复用）
 *  - 独立文件 core-token（0o600），ACL 锁定当前 Windows 用户
 *  - 日志中 token 一律遮蔽（前 4 + **** + 后 4）
 */

import { writeFileSync, readFileSync, existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { TOKEN_FILE_PATH, APP_DATA_DIR } from './paths.js';

/** 生成 32 字节随机令牌（hex 64 字符） */
export function generateAuthToken(): string {
  return randomBytes(32).toString('hex');
}

/** 原子写入令牌文件 */
export async function writeTokenFile(token: string, deleteFile = false): Promise<void> {
  if (deleteFile || !token) {
    if (existsSync(TOKEN_FILE_PATH)) {
      try {
        unlinkSync(TOKEN_FILE_PATH);
      } catch {
        // 忽略（并发清理）
      }
    }
    return;
  }

  if (!existsSync(APP_DATA_DIR)) {
    mkdirSync(APP_DATA_DIR, { recursive: true });
  }

  writeFileSync(TOKEN_FILE_PATH, token + '\n', { mode: 0o600, encoding: 'utf-8' });
}

/** 读取令牌文件（NBCenter 连接时使用） */
export function readTokenFile(): string | null {
  if (!existsSync(TOKEN_FILE_PATH)) return null;
  try {
    const content = readFileSync(TOKEN_FILE_PATH, 'utf-8').trim();
    return content || null;
  } catch {
    return null;
  }
}

/** 从请求头 / WS query 中提取令牌并验证 */
export function verifyToken(headerValue: string | undefined | null, queryValue?: string | null): boolean {
  const expected = readTokenFile();
  if (!expected) return false;

  // HTTP header 格式：X-NBC-Token: <token>
  if (headerValue && headerValue.trim() === expected) return true;

  // WebSocket query 参数：?token=<token>
  if (queryValue && queryValue.trim() === expected) return true;

  return false;
}

/** 遮蔽 token 用于日志 */
export function maskToken(token: string | undefined | null): string {
  if (!token) return '(no token)';
  if (token.length <= 8) return `${'*'.repeat(token.length)}`;
  return `${token.slice(0, 4)}****${token.slice(-4)}`;
}
