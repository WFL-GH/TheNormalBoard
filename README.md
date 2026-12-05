# TheNormalBoard v0.3.0

**跨宿主电子白板 · Cross-host digital whiteboard**

版本 / Version: v0.3.0 · Phase 3 · 渲染引擎基础 / Rendering engine foundation

## 版本简介 / Overview

首个前端渲染版本，建立渲染抽象层（RAL）与三级后端回退：WebGPU 优先、WebGL2 次之、Canvas2D 兜底。同时加入 R0–R4 五级帧预算调度器，为后续笔迹与对象渲染打底；本版本仍是库级实现，没有可打开的白板页面。

The first frontend rendering release. It introduces a Rendering Abstraction Layer (RAL) with a three-tier backend fallback: WebGPU first, WebGL2 second, Canvas2D as the guaranteed fallback. It also adds an R0–R4 frame-budget scheduler for later ink and object rendering. This release is still a library-level implementation with no openable whiteboard page.

## 本版本重点 / Release highlights

- **RAL 统一接口** — 用同一套绘制接口封装 WebGPU、WebGL2 与 Canvas2D，业务层不感知后端差异。  
  **Unified RAL interface** — One drawing interface over WebGPU, WebGL2, and Canvas2D, so callers do not depend on a specific backend.
- **三级后端回退** — 启动时探测能力，按 WebGPU → WebGL2 → Canvas2D 顺序选择，Canvas2D 永不失败。  
  **Three-tier backend fallback** — Probes capabilities at startup and selects WebGPU → WebGL2 → Canvas2D, with Canvas2D as the never-fail path.
- **R0–R4 五级调度** — 交互层、活动内容、瓦片缓存、静态背景、后台同步分别设定帧预算与让路策略。  
  **R0–R4 scheduling** — Interaction, active content, tile cache, static background, and background sync each get frame budgets and yield policies.
- **30 项渲染测试** — 覆盖后端选择、调度预算与基础绘制路径。  
  **30 rendering tests** — Cover backend selection, scheduling budgets, and baseline draw paths.

## 与上一版相比 / Changes since previous release

首次引入前端渲染层，项目从纯服务端骨架进入渲染引擎阶段。

Introduces the frontend rendering layer for the first time, moving the project from a server-only skeleton to a rendering-engine stage.

## 快速开始 / Quick start

```bash
npm install
npm run build
```

本版本没有 index.html 或可交互界面，构建后以测试和模块方式验证渲染器。

This release has no index.html or interactive UI; the renderer is verified through tests and modules after building.

## 已知限制 / Known limitations

- 没有白板页面、工具栏和输入交互。  
  No whiteboard page, toolbar, or input interaction.
- 没有文档模型，渲染器尚未与托盘端或 Core 会话联动。  
  No document model; the renderer is not yet connected to the tray app or Core sessions.

## 验证 / Verification

归档记录：30 项测试通过。

Archive note: 30 tests passed.

## 许可 / License

UNLICENSED，内部项目，未经授权不得复制、分发或商用。

UNLICENSED. Internal project. Copying, distribution, or commercial use is not permitted without authorization.
