# TheNormalBoard v0.4.0

**跨宿主电子白板 · Cross-host digital whiteboard**

版本 / Version: v0.4.0 · Phase 4 · 文档模型 / Document model

## 版本简介 / Overview

在渲染层之上加入完整的前端文档模型：17 种 Block、稳定 ID、命令式撤销/重做、版本树快照和防抖快照。文档可以被程序化创建和修改，但还没有接入白板页面与 Core 持久化；归档记录 63 项测试通过。

Adds a complete frontend document model on top of the renderer: 17 block types, stable IDs, command-based undo/redo, version-tree snapshots, and debounced snapshots. Documents can be created and modified programmatically, but the model is not yet wired into a whiteboard page or Core persistence. The archive records 63 passing tests.

## 本版本重点 / Release highlights

- **17 种 Block** — 矩形、椭圆、多边形、三角形、直线、箭头、曲线、自由笔迹、文本、图片、视频、音频、表格、公式、思维导图、导入组、背景。  
  **17 block types** — Rectangle, ellipse, polygon, triangle, line, arrow, curve, freehand, text, image, video, audio, table, formula, mind map, import group, and background.
- **DocumentStore** — 统一管理文档 CRUD、对象增删改、查询与变更通知。  
  **DocumentStore** — Centralizes document CRUD, object mutation, queries, and change notifications.
- **Undo / Redo** — 基于命令与逆操作的撤销栈，支持批量操作与重做。  
  **Undo / Redo** — Command-and-inverse undo stack with support for batched operations and redo.
- **版本树与防抖快照** — 按时间点生成内存快照链，变更后防抖写入版本树。  
  **Version tree and debounced snapshots** — Builds an in-memory snapshot chain over time and writes to the version tree after a debounce.

## 与上一版相比 / Changes since previous release

在渲染层之上增加文档数据模型，项目开始具备“内容”而不只是绘制能力。

Adds a document data model above the renderer, giving the project content as well as drawing primitives.

## 快速开始 / Quick start

```bash
npm install
npm run build
```

本版本仍无可打开的白板页面；文档模型通过单元测试验证。

There is still no openable whiteboard page; the document model is verified by unit tests.

## 已知限制 / Known limitations

- 文档模型尚未接入白板 UI、渲染循环和 Core 会话。  
  The document model is not yet connected to the whiteboard UI, render loop, or Core sessions.
- 没有导入、计算和协作能力。  
  No import, compute, or collaboration features.

## 验证 / Verification

归档记录：63 项测试通过。

Archive note: 63 tests passed.

## 许可 / License

UNLICENSED，内部项目，未经授权不得复制、分发或商用。

UNLICENSED. Internal project. Copying, distribution, or commercial use is not permitted without authorization.
