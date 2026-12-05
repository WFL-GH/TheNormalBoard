#!/usr/bin/env node
/**
 * Phase 4 文档模型 headless 单元测试
 * 覆盖：ID 格式、Undo/Redo、版本树、Store、自动保存防抖
 */

import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// rAF polyfill (Node.js)
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => {
    setTimeout(() => cb(performance.now()), 16);
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {};
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND = resolve(__dirname, '..');

let passed = 0;
let failed = 0;
function assert(cond, name, detail = '') {
  if (cond) { passed++; console.log(`  ✅ ${name}${detail ? ' — ' + detail : ''}`); }
  else      { failed++; console.log(`  ❌ ${name}${detail ? ' — ' + detail : ''}`); }
}

async function main() {
  const types = await import(`file://${resolve(FRONTEND, 'src', 'document', 'types.ts').replace(/\\/g, '/')}`);
  const idGen = await import(`file://${resolve(FRONTEND, 'src', 'document', 'id-gen.ts').replace(/\\/g, '/')}`);
  const undoRedo = await import(`file://${resolve(FRONTEND, 'src', 'document', 'undo-redo.ts').replace(/\\/g, '/')}`);
  const verTree = await import(`file://${resolve(FRONTEND, 'src', 'document', 'version-tree.ts').replace(/\\/g, '/')}`);
  const storeMod = await import(`file://${resolve(FRONTEND, 'src', 'document', 'store.ts').replace(/\\/g, '/')}`);

  // =====================================================
  console.log('1. Type exports & constants');
  // =====================================================
  assert(types.DEFAULT_PAGE_WIDTH === 1920, 'DEFAULT_PAGE_WIDTH = 1920');
  assert(types.DEFAULT_PAGE_HEIGHT === 1080, 'DEFAULT_PAGE_HEIGHT = 1080');
  assert(types.SCHEMA_VERSION === 1, 'SCHEMA_VERSION = 1');
  assert(undoRedo.MAX_UNDO_STACK === 100, 'MAX_UNDO_STACK = 100');
  assert(verTree.AUTOSAVE_DEBOUNCE_MS === 2000, 'AUTOSAVE_DEBOUNCE_MS = 2000');

  // =====================================================
  console.log('\n2. ID Generator');
  // =====================================================
  idGen.resetIdCounters();

  const docId = idGen.generateDocumentId();
  assert(/^doc-\d{8}-\d{4}$/.test(docId), `Document ID format`, docId);

  const pageId = idGen.generatePageId();
  assert(/^page-\d{3}$/.test(pageId), `Page ID format`, pageId);

  const blockId = idGen.generateBlockId();
  assert(/^obj-\d{8}-\d{4}$/.test(blockId), `Block ID format`, blockId);

  // 顺序递增
  const id2 = idGen.generateDocumentId();
  const last4Doc = docId.slice(-4);
  const last4Doc2 = id2.slice(-4);
  assert(parseInt(last4Doc2) > parseInt(last4Doc), 'Doc IDs increment', `${last4Doc} → ${last4Doc2}`);

  // reset 后重新从 1 开始
  idGen.resetIdCounters();
  const resetId = idGen.generateBlockId();
  assert(resetId.slice(-4) === '0001', `reset → counter=1`, resetId);

  // =====================================================
  console.log('\n3. UndoRedoStack');
  // =====================================================
  const stack = new undoRedo.UndoRedoStack();
  assert(stack.canUndo() === false, 'empty stack → canUndo=false');
  assert(stack.canRedo() === false, 'empty stack → canRedo=false');
  assert(stack.undoDepth() === 0, 'undoDepth = 0');

  // 压一个 operation
  const op1 = undoRedo.opInsertBlock('page-001', {
    id: 'obj-test-0001', type: 'rect', z: 1, visible: true, locked: false,
    x: 100, y: 100, width: 50, height: 50,
    fillColor: '#ff0000', strokeColor: '#000000', strokeWidth: 1,
    metadata: { createdAt: '2026-12-04T00:00:00Z', createdBy: 'test', tags: [] },
  });
  stack.push(op1);
  assert(stack.canUndo() === true, 'after push → canUndo=true');
  assert(stack.undoDepth() === 1, 'undoDepth = 1');

  // undo 返回 inverse
  const inv = stack.popUndo();
  assert(inv !== null, 'popUndo returns inverse');
  assert(inv?.type === 'delete-block', 'inverse type = delete-block');
  assert(stack.canUndo() === false, 'after undo → canUndo=false');
  assert(stack.canRedo() === true, 'after undo → canRedo=true');

  // redo 返回原 operation
  const redone = stack.popRedo();
  assert(redone !== null, 'popRedo returns original');
  assert(redone?.type === 'insert-block', 'redo type = insert-block');
  assert(stack.canUndo() === true, 'after redo → canUndo=true');

  // 新操作清空 redo
  stack.push(op1);
  assert(stack.canRedo() === false, 'new push → redo cleared');

  // FIFO 淘汰（MAX_UNDO_STACK = 100）
  for (let i = 0; i < 105; i++) {
    stack.push(undoRedo.opInsertBlock('page-001', {
      id: `obj-${i}`, type: 'rect', z: i, visible: true, locked: false,
      x: 0, y: 0, width: 10, height: 10, fillColor: '#000', strokeColor: '#000', strokeWidth: 1,
      metadata: { createdAt: '2026-12-04T00:00:00Z', createdBy: 'test', tags: [] },
    }));
  }
  assert(stack.undoDepth() === 100, 'undo capped at 100 (FIFO)');

  // =====================================================
  console.log('\n4. Operation factories');
  // =====================================================
  const rect = {
    id: 'obj-factory-0001', type: 'rect', z: 1, visible: true, locked: false,
    x: 0, y: 0, width: 100, height: 100, fillColor: '#fff', strokeColor: '#000', strokeWidth: 1,
    metadata: { createdAt: '2026-12-04T00:00:00Z', createdBy: 'test', tags: [] },
  };

  const ins = undoRedo.opInsertBlock('p1', rect);
  assert(ins.inverse?.type === 'delete-block', 'insert ↔ delete inverse');

  const del = undoRedo.opDeleteBlock('p1', rect);
  assert(del.inverse?.type === 'insert-block', 'delete ↔ insert inverse');

  const upd = undoRedo.opUpdateBlock('p1', rect.id, { x: 0 }, { x: 50 });
  assert(upd.inverse?.before?.x === 50, 'update inverse before = after');
  assert(upd.inverse?.after?.x === 0, 'update inverse after = before');

  const mv = undoRedo.opMoveBlock('p1', rect.id, 0, 0, 50, 50);
  assert(mv.inverse?.before?.x === 50, 'move inverse before = new pos');

  const re = undoRedo.opReorderBlock('p1', rect.id, 5, 10);
  assert(re.inverse?.before === 10, 'reorder inverse before = new z');

  // =====================================================
  console.log('\n5. VersionTree');
  // =====================================================
  idGen.resetIdCounters();
  const doc1 = storeMod.createDefaultDocument('测试文档');
  const vt = new verTree.VersionTree();

  assert(vt.getCurrentVersion() === 0, 'initial version = 0');
  assert(vt.getVersionCount() === 0, 'initial history = 0');

  const snap1 = vt.snapshot(doc1, 'first');
  assert(snap1.version === 1, 'snapshot version = 1');
  assert(vt.getVersionCount() === 1, 'history = 1');
  assert(vt.getCurrentVersion() === 1, 'current = 1');

  // 深冻结 — 外部修改不影响快照
  doc1.title = '已修改';
  assert(vt.getHistory()[0].snapshot.title === '测试文档', 'snapshot deep-freeze');

  // rollback
  vt.snapshot(doc1, 'second'); // version 2
  const restored = vt.rollback(1);
  assert(restored !== null, 'rollback returns Document');
  assert(restored?.title === '测试文档', 'rollback title correct');
  assert(vt.getCurrentVersion() === 1, 'after rollback current = 1');

  // 最大深度 20
  for (let i = 0; i < 25; i++) vt.snapshot({ ...doc1, version: i + 1 });
  assert(vt.getVersionCount() === 20, 'version history capped at 20');
  assert(vt.getCurrentVersion() === 26, 'currentVersion递增正确（rollback后从v1+25次=26）');

  // =====================================================
  console.log('\n6. DocumentStore — 完整流程');
  // =====================================================
  idGen.resetIdCounters();
  const store = new storeMod.DocumentStore();
  const d = store.get();
  assert(d.id.startsWith('doc-'), 'new doc id format');
  assert(d.pages.length === 1, 'default 1 page');
  assert(d.pages[0].width === 1920, 'default page width = 1920');
  assert(d.schemaVersion === 1, 'schemaVersion = 1');

  // 订阅
  let emitCount = 0;
  store.subscribe(() => { emitCount++; });

  // 插入 Block
  const block = {
    id: 'obj-demo-0001', type: 'rect', z: 1, visible: true, locked: false,
    x: 50, y: 50, width: 200, height: 100,
    fillColor: '#3498db', strokeColor: '#2980b9', strokeWidth: 2,
    metadata: { createdAt: new Date().toISOString(), createdBy: 'user', tags: [] },
  };
  store.execute(undoRedo.opInsertBlock(d.pages[0].id, block));

  assert(store.canUndo() === true, 'after insert → canUndo=true');
  assert(store.canRedo() === false, 'after insert → canRedo=false');
  assert(emitCount >= 1, 'emit triggered on insert');

  // 验证 block 已在 page.objects
  const found = store.getBlock(block.id);
  assert(found !== null, 'block found after insert');
  assert(found?.page.objects.length === 1, 'page has 1 block');

  // undo
  emitCount = 0;
  const undoOk = store.undo();
  assert(undoOk === true, 'undo returns true');
  assert(emitCount >= 1, 'emit on undo');
  assert(store.canUndo() === false, 'after undo → cannot undo more');
  assert(store.canRedo() === true, 'after undo → can redo');
  const foundAfterUndo = store.getBlock(block.id);
  assert(foundAfterUndo === null, 'block removed after undo');

  // redo
  emitCount = 0;
  const redoOk = store.redo();
  assert(redoOk === true, 'redo returns true');
  assert(emitCount >= 1, 'emit on redo');
  const foundAfterRedo = store.getBlock(block.id);
  assert(foundAfterRedo !== null, 'block back after redo');

  // 连续 undo → 栈深度正确
  for (let i = 0; i < 5; i++) {
    store.execute(undoRedo.opUpdateBlock(d.pages[0].id, block.id, { x: i * 10 }, { x: (i + 1) * 10 }));
  }
  assert(store.undoDepth() >= 5, 'undoDepth >= 5 after 5 updates');

  // =====================================================
  console.log('\n7. Autosave debounce');
  // =====================================================
  idGen.resetIdCounters();
  const store2 = new storeMod.DocumentStore();
  const vt2 = store2.getVersionTree();
  const versionCountBefore = vt2.getVersionCount();

  // 连续 3 次快速修改（每次触发 autosave）
  store2.execute(undoRedo.opInsertBlock(store2.get().pages[0].id, {
    id: 'obj-fast-1', type: 'rect', z: 1, visible: true, locked: false,
    x: 0, y: 0, width: 10, height: 10, fillColor: '#000', strokeColor: '#000', strokeWidth: 1,
    metadata: { createdAt: '2026-12-04', createdBy: 't', tags: [] },
  }));
  store2.execute(undoRedo.opInsertBlock(store2.get().pages[0].id, {
    id: 'obj-fast-2', type: 'rect', z: 2, visible: true, locked: false,
    x: 10, y: 10, width: 10, height: 10, fillColor: '#000', strokeColor: '#000', strokeWidth: 1,
    metadata: { createdAt: '2026-12-04', createdBy: 't', tags: [] },
  }));
  store2.execute(undoRedo.opInsertBlock(store2.get().pages[0].id, {
    id: 'obj-fast-3', type: 'rect', z: 3, visible: true, locked: false,
    x: 20, y: 20, width: 10, height: 10, fillColor: '#000', strokeColor: '#000', strokeWidth: 1,
    metadata: { createdAt: '2026-12-04', createdBy: 't', tags: [] },
  }));

  // 等防抖时间（3s 多一点）
  await new Promise((r) => setTimeout(r, 2500));
  const versionCountAfter = vt2.getVersionCount();
  assert(versionCountAfter === versionCountBefore + 1, `autosave debounced (3 changes → 1 snapshot)`,
    `${versionCountBefore} → ${versionCountAfter}`);

  // =====================================================
  console.log('\n8. Page operations (create/delete)');
  // =====================================================
  idGen.resetIdCounters();
  const store3 = new storeMod.DocumentStore();
  assert(store3.get().pages.length === 1, 'initial 1 page');

  const newPage = {
    id: idGen.generatePageId(),
    width: 1920, height: 1080,
    background: {
      id: idGen.generateBlockId(), type: 'background', z: 0, visible: true, locked: true,
      kind: 'solid', color: '#ffffff',
      metadata: { createdAt: new Date().toISOString(), createdBy: 'system', tags: [] },
    },
    objects: [],
  };
  store3.execute(undoRedo.opCreatePage(newPage));
  assert(store3.get().pages.length === 2, 'after create → 2 pages');

  store3.undo();
  assert(store3.get().pages.length === 1, 'page create undone → 1 page');

  // =====================================================
  console.log('\n============================================');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log('============================================\n');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('💥 Test harness crashed:', err);
  process.exit(1);
});
