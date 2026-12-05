/**
 * 文档 Store — 文档 CRUD + Undo/Redo + 版本树 + 自动保存
 * 设计来源：03-白板前端 §4.1 + §9
 */

import type { Block, BackgroundBlock, Document, Page } from './types.js';
import {
  DEFAULT_PAGE_WIDTH, DEFAULT_PAGE_HEIGHT, SCHEMA_VERSION,
} from './types.js';
import {
  generateDocumentId, generatePageId, generateBlockId, resetIdCounters,
} from './id-gen.js';
import { UndoRedoStack, MAX_UNDO_STACK, type Operation } from './undo-redo.js';
import { VersionTree, AUTOSAVE_DEBOUNCE_MS } from './version-tree.js';

export type DocumentListener = (doc: Document) => void;

export class DocumentStore {
  private doc: Document;
  private undoRedo = new UndoRedoStack();
  private versionTree = new VersionTree();
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<DocumentListener>();

  constructor(doc?: Document) {
    this.doc = doc ?? createDefaultDocument();
    // 初始快照
    this.versionTree.snapshot(this.doc, 'initial');
  }

  // =============== 订阅 ===============
  subscribe(listener: DocumentListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.listeners.forEach((l) => l(this.doc));
  }

  // =============== 文档访问 ===============

  get(): Readonly<Document> { return this.doc; }

  /** 查找 Page */
  getPage(pageId: string): Page | undefined {
    return this.doc.pages.find((p) => p.id === pageId);
  }

  /** 查找 Block（所有 Page） */
  getBlock(blockId: string): { page: Page; block: Block } | null {
    for (const page of this.doc.pages) {
      const block = page.objects.find((b) => b.id === blockId);
      if (block) return { page, block };
    }
    return null;
  }

  /** 返回 Block 所在的 Page 和索引 */
  private findBlockIndex(pageId: string, blockId: string): { page: Page; index: number } | null {
    const page = this.getPage(pageId);
    if (!page) return null;
    const index = page.objects.findIndex((b) => b.id === blockId);
    if (index === -1) return null;
    return { page, index };
  }

  // =============== 操作执行（不可变更新） ===============

  /** 执行一个操作并记录到 undo 栈 */
  private apply(op: Operation): void {
    switch (op.type) {
      case 'insert-block': {
        const block = op.after as Block;
        const page = this.getPage(op.pageId!);
        if (page && block) {
          page.objects.push(block);
          this.bumpVersion();
        }
        break;
      }
      case 'delete-block': {
        const idx = this.findBlockIndex(op.pageId!, op.blockId!);
        if (idx) {
          idx.page.objects.splice(idx.index, 1);
          this.bumpVersion();
        }
        break;
      }
      case 'update-block': {
        const idx = this.findBlockIndex(op.pageId!, op.blockId!);
        if (idx && op.after) {
          Object.assign(idx.page.objects[idx.index], op.after);
          this.bumpVersion();
        }
        break;
      }
      case 'move-block': {
        const idx = this.findBlockIndex(op.pageId!, op.blockId!);
        if (idx && op.after) {
          Object.assign(idx.page.objects[idx.index], op.after);
          this.bumpVersion();
        }
        break;
      }
      case 'reorder-block': {
        const idx = this.findBlockIndex(op.pageId!, op.blockId!);
        if (idx && typeof op.after === 'number') {
          (idx.page.objects[idx.index] as Block).z = op.after;
          idx.page.objects.sort((a, b) => a.z - b.z);
          this.bumpVersion();
        }
        break;
      }
      case 'create-page': {
        const page = op.after as Page;
        if (page) {
          this.doc.pages.push(page);
          this.bumpVersion();
        }
        break;
      }
      case 'delete-page': {
        const idx = this.doc.pages.findIndex((p) => p.id === op.pageId);
        if (idx !== -1) {
          this.doc.pages.splice(idx, 1);
          this.bumpVersion();
        }
        break;
      }
    }
  }

  private bumpVersion(): void {
    this.doc.version++;
    this.doc.updatedAt = new Date().toISOString();
    this.queueAutosave();
    this.emit();
  }

  // =============== Undo / Redo 对外 API ===============

  execute(op: Operation): void {
    this.apply(op);
    this.undoRedo.push(op);
  }

  undo(): boolean {
    const inverse = this.undoRedo.popUndo();
    if (!inverse) return false;
    this.apply(inverse);
    return true;
  }

  redo(): boolean {
    const op = this.undoRedo.popRedo();
    if (!op) return false;
    this.apply(op);
    return true;
  }

  canUndo(): boolean { return this.undoRedo.canUndo(); }
  canRedo(): boolean { return this.undoRedo.canRedo(); }
  undoDepth(): number { return this.undoRedo.undoDepth(); }
  redoDepth(): number { return this.undoRedo.redoDepth(); }

  // =============== 版本树 ===============

  getVersionTree(): VersionTree { return this.versionTree; }

  rollbackTo(version: number): boolean {
    const result = this.versionTree.rollback(version);
    if (!result) return false;
    this.doc = result;
    this.undoRedo.clear();
    this.emit();
    return true;
  }

  // =============== 自动保存 ===============

  private queueAutosave(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.versionTree.snapshot(this.doc, 'autosave');
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  /** 立即保存（跳过防抖） */
  saveNow(): void {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    this.versionTree.snapshot(this.doc, 'manual-save');
  }
}

// =============== 工厂函数 ===============

export function createDefaultDocument(title = '未命名文档'): Document {
  resetIdCounters();

  const background: BackgroundBlock = {
    id: generateBlockId(),
    type: 'background',
    z: 0,
    visible: true,
    locked: true,
    kind: 'solid',
    color: '#ffffff',
    metadata: {
      createdAt: new Date().toISOString(),
      createdBy: 'system',
      tags: [],
    },
  };

  const firstPage: Page = {
    id: generatePageId(),
    width: DEFAULT_PAGE_WIDTH,
    height: DEFAULT_PAGE_HEIGHT,
    background,
    objects: [],
  };

  return {
    id: generateDocumentId(),
    title,
    version: 1,
    schemaVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    pages: [firstPage],
    assetRefs: [],
  };
}

export { MAX_UNDO_STACK };
