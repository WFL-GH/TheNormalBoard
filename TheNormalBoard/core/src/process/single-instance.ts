/**
 * 单实例锁（基于文件锁 + 进程互斥）
 * 设计来源：00-总设计 §6.3 / 02-NBCenter §3
 *
 * 双重保障：
 *  1. 尝试写入 %APPDATA%\TheNormalBoard\.lock — 若已存在且对应进程存活 → 退出
 *  2. 新进程竞争锁失败 → 发 IPC 唤醒已有实例后退出
 */

import { writeFileSync, existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { SINGLE_INSTANCE_LOCK_NAME, APP_DATA_DIR } from '../paths.js';

interface LockInfo {
  pid: number;
  startAt: number;
  token: string;
}

export interface AcquireResult {
  success: boolean;
  existingPid?: number;
  existingStartAt?: number;
  release: () => void;
}

const LOCK_FILE = join(APP_DATA_DIR, '.lock');

/** 检查进程是否存活（Windows 兼容） */
function isProcessAlive(pid: number): boolean {
  try {
    // Windows: 对不存在的 PID 发信号会抛 ESRCH
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') return false; // 进程不存在
    if (code === 'EPERM') return true; // 进程存在但无权限
    return false;
  }
}

/** 获取我们的锁描述 */
function buildOurLock(): LockInfo {
  return {
    pid: process.pid,
    startAt: Date.now(),
    token: createHash('sha256')
      .update(`${process.pid}-${Date.now()}-${Math.random()}`)
      .digest('hex'),
  };
}

/** 尝试获取单实例锁 */
export async function acquireSingleInstanceLock(): Promise<AcquireResult> {
  // 如果锁文件已存在
  if (existsSync(LOCK_FILE)) {
    try {
      const raw = readFileSync(LOCK_FILE, 'utf-8');
      const existing: LockInfo = JSON.parse(raw);

      // 如果持有锁的进程还活着 → 我们必须退出
      if (isProcessAlive(existing.pid)) {
        return {
          success: false,
          existingPid: existing.pid,
          existingStartAt: existing.startAt,
          release: () => {},
        };
      }

      // 僵尸锁 → 清理后重建
      const { createLogger } = await import('../log/logger.js');
      const logger = createLogger('lock');
      logger.warn(`Found stale lock (PID ${existing.pid} not alive), cleaning up`);
      try {
        unlinkSync(LOCK_FILE);
      } catch {
        // 忽略（可能刚被别人清理）
      }
    } catch {
      // 文件损坏 — 安全删除
      try {
        unlinkSync(LOCK_FILE);
      } catch {
        // 忽略
      }
    }
  }

  // 写入我们的锁
  const ourLock = buildOurLock();
  try {
    writeFileSync(LOCK_FILE, JSON.stringify(ourLock, null, 0) + '\n', { mode: 0o600 });
  } catch (err) {
    // 极端竞态：刚被别人写了
    if (existsSync(LOCK_FILE)) {
      try {
        const raw = readFileSync(LOCK_FILE, 'utf-8');
        const concurrent: LockInfo = JSON.parse(raw);
        if (concurrent.pid !== process.pid && isProcessAlive(concurrent.pid)) {
          return {
            success: false,
            existingPid: concurrent.pid,
            release: () => {},
          };
        }
      } catch {
        // 忽略
      }
    }
    throw err;
  }

  let released = false;
  return {
    success: true,
    release: () => {
      if (released) return;
      released = true;
      try {
        const current = readFileSync(LOCK_FILE, 'utf-8');
        const info: LockInfo = JSON.parse(current);
        if (info.pid === process.pid) {
          unlinkSync(LOCK_FILE);
        }
      } catch {
        // 忽略
      }
    },
  };
}
