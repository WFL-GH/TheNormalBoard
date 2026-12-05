/**
 * 版本树（快照链）
 * 设计来源：03-白板前端 §9.3（自动保存防抖 2s + 崩溃恢复）
 *
 * MVP 实现：线性快照链（不做完整 CRDT）
 * - 每次保存生成一个不可变快照
 * - 自动保存防抖 2s（由 DocumentStore 触发）
 * - 崩溃恢复：启动时从本地快照恢复
 * - 最大历史深度 20（防内存泄漏）
 */

import type { Document } from './types.js';

export const MAX_VERSION_HISTORY = 20;
export const AUTOSAVE_DEBOUNCE_MS = 2000;

export interface VersionSnapshot {
  version: number;            // 递增
  timestamp: string;          // ISO 8601
  snapshot: Readonly<Document>;
  label?: string;             // 可选标注（如 "启动自动保存"）
}

export class VersionTree {
  private history: VersionSnapshot[] = [];
  private currentVersion = 0;

  getHistory(): ReadonlyArray<VersionSnapshot> {
    return this.history;
  }

  getCurrentVersion(): number {
    return this.currentVersion;
  }

  getVersionCount(): number {
    return this.history.length;
  }

  /** 拍快照 — 深拷贝，生成不可变引用 */
  snapshot(doc: Document, label?: string): VersionSnapshot {
    const snap: VersionSnapshot = {
      version: this.currentVersion + 1,
      timestamp: new Date().toISOString(),
      snapshot: deepFreeze(doc),
      ...(label !== undefined ? { label } : {}),
    };
    this.history.push(snap);
    if (this.history.length > MAX_VERSION_HISTORY) {
      this.history.shift();
    }
    this.currentVersion = snap.version;
    return snap;
  }

  /** 回滚到指定版本（返回该快照的 Document） */
  rollback(version: number): Document | null {
    const snap = this.history.find((h) => h.version === version);
    if (!snap) return null;
    this.currentVersion = version;
    return JSON.parse(JSON.stringify(snap.snapshot)) as Document;
  }

  /** 回退到上一个版本 */
  rollbackOne(): Document | null {
    if (this.history.length <= 1) return null;
    const prev = this.history[this.history.length - 2];
    this.currentVersion = prev.version;
    return JSON.parse(JSON.stringify(prev.snapshot)) as Document;
  }

  clear(): void {
    this.history = [];
    this.currentVersion = 0;
  }
}

/** 深冻结（简易版，MVP 够用） */
function deepFreeze<T>(obj: T): T {
  const result = JSON.parse(JSON.stringify(obj)) as T;
  Object.freeze(result);
  if (result && typeof result === 'object') {
    for (const key of Object.keys(result)) {
      const val = (result as Record<string, unknown>)[key];
      if (val && typeof val === 'object') {
        Object.freeze(val);
      }
    }
  }
  return result;
}
