# TheNormalBoard v0.2.0

**跨宿主电子白板 · Cross-host digital whiteboard**

版本 / Version: v0.2.0 · Phase 2 · Electron 托盘端 / Electron tray app

## 版本简介 / Overview

在 Core 之上加入 NBCenter Electron 托盘端。托盘进程读取端口文件连接 Core，展示连接状态与托盘菜单，并通过 WebSocket 订阅 Core 事件；归档记录 29 项 headless 测试通过。

Adds the NBCenter Electron tray app on top of the Core. The tray process reads the port file, connects to the Core, shows connection state and a tray menu, and subscribes to Core events over WebSocket. The archive records 29 passing headless tests.

## 本版本重点 / Release highlights

- **托盘常驻进程** — Electron 主进程创建托盘图标，用颜色区分 Core 正常、断开、同步等状态。  
  **Resident tray process** — The Electron main process creates a tray icon whose color reflects Core states such as normal, disconnected, and syncing.
- **Core 连接器** — 读取端口与令牌，执行健康检查，建立 WebSocket 事件通道，带 30 秒心跳和指数退避重连。  
  **Core connector** — Reads the port and token, performs health checks, opens a WebSocket event channel, and reconnects with a 30-second heartbeat and exponential backoff.
- **托盘菜单与骨架入口** — 菜单包含启动白板、Core 状态/重启、设置中心、切换宿主、诊断信息与退出；其中白板、设置和宿主切换在本版本只是占位。  
  **Tray menu and skeleton entries** — The menu includes launch whiteboard, Core status/restart, settings, host switch, diagnostics, and quit; whiteboard, settings, and host switching are placeholders in this release.
- **29 项 headless 测试** — 覆盖端口文件解析、连接器状态、图标生成和托盘逻辑。  
  **29 headless tests** — Cover port-file parsing, connector states, icon generation, and tray logic.

## 与上一版相比 / Changes since previous release

新增 NBCenter 托盘端与 Core 连接器；Core 协议本身未变。

Adds the NBCenter tray app and Core connector; the Core protocol itself is unchanged.

## 快速开始 / Quick start

```bash
npm install
npm run build
npm run dev:nbcenter
```

启动后托盘出现图标；设置中心只有占位窗口，白板窗口与宿主切换尚未实现。

A tray icon appears after launch. The settings center is only a placeholder window, and the whiteboard window and host switching are not implemented yet.

## 已知限制 / Known limitations

- 设置中心只有占位窗口，没有真实设置页；白板窗口与宿主切换也尚未实现。  
  The settings center is only a placeholder window with no real settings page; the whiteboard window and host switching are not implemented either.
- 前端仍为空骨架，没有渲染器与文档模型。  
  The frontend is still an empty skeleton with no renderer or document model.

## 验证 / Verification

归档记录：29 项 headless 测试通过。

Archive note: 29 headless tests passed.

## 许可 / License

UNLICENSED，内部项目，未经授权不得复制、分发或商用。

UNLICENSED. Internal project. Copying, distribution, or commercial use is not permitted without authorization.
