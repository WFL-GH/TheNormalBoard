/**
 * Command 模式 — 操作记录 + Undo/Redo
 * 设计来源：03-白板前端 §9.2（Immutable + 不可变快照）
 *
 * 操作类型：
 *   insert-block    新建对象
 *   delete-block    删除对象
 *   update-block    修改对象属性
 *   move-block      平移对象
 *   reorder-block   调整 z-order
 *   create-page     新建页
 *   delete-page     删除页
 */

import type { Block, Document, Page } from './types.js';

export type OperationType =
  | 'insert-block'
  | 'delete-block'
  | 'update-block'
  | 'move-block'
  | 'reorder-block'
  | 'create-page'
  | 'delete-page';

export interface Operation {
  id: string;                    // op-时间戳-随机
  type: OperationType;
  timestamp: number;
  /** 影响的 pageId */
  pageId?: string;
  /** 影响的 blockId（block 操作） */
  blockId?: string;
  /** 操作前状态快照 */
  before?: unknown;
  /** 操作后状态快照 */
  after?: unknown;
  /** 反向操作所需的数据 */
  inverse?: Operation;
}

export const MAX_UNDO_STACK = 100;

export class UndoRedoStack {
  private undoStack: Operation[] = [];
  private redoStack: Operation[] = [];

  /** 记录一个操作（新操作清空 redo 栈） */
  push(op: Operation): void {
    this.undoStack.push(op);
    if (this.undoStack.length > MAX_UNDO_STACK) {
      this.undoStack.shift(); // FIFO 淘汰最老
    }
    this.redoStack = []; // 新操作 → redo 失效
  }

  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }
  undoDepth(): number { return this.undoStack.length; }
  redoDepth(): number { return this.redoStack.length; }

  /** 撤销一个操作（返回其 inverse 给 store 应用） */
  popUndo(): Operation | null {
    const op = this.undoStack.pop();
    if (!op) return null;
    this.redoStack.push(op);
    return op.inverse ?? null;
  }

  /** 重做一个操作（返回原操作给 store 应用） */
  popRedo(): Operation | null {
    const op = this.redoStack.pop();
    if (!op) return null;
    this.undoStack.push(op);
    return op;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

// ============ 操作工厂 ============

let opCounter = 0;

function makeOpId(): string {
  opCounter++;
  return `op-${Date.now()}-${opCounter}`;
}

function makeInverse(op: Partial<Operation> & { type: OperationType }): Operation {
  return { id: makeOpId(), timestamp: Date.now(), ...op };
}

/** 生成 insert + delete 互为 inverse */
export function opInsertBlock(pageId: string, block: Block): Operation {
  const inverse = makeInverse({
    type: 'delete-block',
    pageId,
    blockId: block.id,
    before: block,
  });
  return {
    id: makeOpId(),
    type: 'insert-block',
    pageId,
    blockId: block.id,
    after: block,
    timestamp: Date.now(),
    inverse,
  };
}

export function opDeleteBlock(pageId: string, block: Block): Operation {
  const inverse = makeInverse({
    type: 'insert-block',
    pageId,
    blockId: block.id,
    after: block,
  });
  return {
    id: makeOpId(),
    type: 'delete-block',
    pageId,
    blockId: block.id,
    before: block,
    timestamp: Date.now(),
    inverse,
  };
}

export function opUpdateBlock(
  pageId: string, blockId: string,
  before: Partial<Block>, after: Partial<Block>,
): Operation {
  const inverse = makeInverse({
    type: 'update-block',
    pageId,
    blockId,
    before: after,
    after: before,
  });
  return {
    id: makeOpId(),
    type: 'update-block',
    pageId,
    blockId,
    before,
    after,
    timestamp: Date.now(),
    inverse,
  };
}

export function opMoveBlock(
  pageId: string, blockId: string,
  beforeX: number, beforeY: number,
  afterX: number, afterY: number,
): Operation {
  const inverse = makeInverse({
    type: 'move-block',
    pageId, blockId,
    before: { x: afterX, y: afterY },
    after: { x: beforeX, y: beforeY },
  });
  return {
    id: makeOpId(),
    type: 'move-block',
    pageId, blockId,
    before: { x: beforeX, y: beforeY },
    after: { x: afterX, y: afterY },
    timestamp: Date.now(),
    inverse,
  };
}

export function opReorderBlock(pageId: string, blockId: string, beforeZ: number, afterZ: number): Operation {
  const inverse = makeInverse({
    type: 'reorder-block',
    pageId, blockId,
    before: afterZ,
    after: beforeZ,
  });
  return {
    id: makeOpId(),
    type: 'reorder-block',
    pageId, blockId,
    before: beforeZ,
    after: afterZ,
    timestamp: Date.now(),
    inverse,
  };
}

export function opCreatePage(page: Page): Operation {
  const inverse = makeInverse({
    type: 'delete-page',
    pageId: page.id,
    before: page,
  });
  return {
    id: makeOpId(),
    type: 'create-page',
    pageId: page.id,
    after: page,
    timestamp: Date.now(),
    inverse,
  };
}

export function opDeletePage(page: Page): Operation {
  const inverse = makeInverse({
    type: 'create-page',
    pageId: page.id,
    after: page,
  });
  return {
    id: makeOpId(),
    type: 'delete-page',
    pageId: page.id,
    before: page,
    timestamp: Date.now(),
    inverse,
  };
}
