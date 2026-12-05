# TheNormalBoard v0.1.0

**跨宿主电子白板 · Cross-host digital whiteboard**

版本 / Version: v0.1.0 · Phase 0–1 · Core Service 骨架 / Core service skeleton

## 版本简介 / Overview

项目首个归档版本，完成 npm workspaces 脚手架和 Core Service 最小闭环。Core 以本地 HTTP/WebSocket 服务运行，具备一次性令牌鉴权、单实例锁、随机端口与端口文件、配置读写和能力查询；白板界面、托盘端与渲染层尚未实现。

The first archived release establishes the npm-workspaces scaffold and a minimal Core Service. The Core runs as a local HTTP/WebSocket service with one-time token authentication, a single-instance lock, random port allocation and a port file, plus configuration and capability endpoints. The whiteboard UI, tray app, and renderer are not implemented yet.

## 本版本重点 / Release highlights

- **Monorepo 脚手架** — 四个 workspace（NBCenter / core / frontend / native），统一 TypeScript、ESLint、Prettier 与构建脚本。  
  **Monorepo scaffold** — Four workspaces (NBCenter / core / frontend / native) with shared TypeScript, ESLint, Prettier, and build scripts.
- **Core Service 启动链** — Fastify HTTP、WebSocket、JSON-RPC、生命周期管理与优雅退出。  
  **Core service bootstrap** — Fastify HTTP, WebSocket, JSON-RPC, lifecycle management, and graceful shutdown.
- **鉴权与端口协商** — 启动时生成一次性 UUID 令牌并写入令牌文件；随机空闲端口写入 core.port（host:port:token）。  
  **Auth and port negotiation** — Generates a one-time UUID token and token file at startup; writes a random free port to core.port (host:port:token).
- **基础端点与日志脱敏** — 提供 /v1/health、/v1/capabilities、/v1/config；日志对 Authorization、token、API key 等字段做掩码。  
  **Baseline endpoints and log masking** — Exposes /v1/health, /v1/capabilities, and /v1/config; logs mask Authorization, tokens, API keys, and similar fields.

## 与上一版相比 / Changes since previous release

首个版本，没有上一版可比。

Initial release; there is no previous version to compare.

## 快速开始 / Quick start

```bash
npm install
npm run build
npm run dev:service
```

Core 启动后，从 %APPDATA%\TheNormalBoard\core.port 读取端口与令牌，再携带 X-NBC-Token 访问端点。

After the Core starts, read the port and token from %APPDATA%\TheNormalBoard\core.port and call endpoints with X-NBC-Token.

## 已知限制 / Known limitations

- 没有白板页面、托盘端和渲染器；frontend、NBCenter、native 仅为目录骨架。  
  No whiteboard page, tray app, or renderer; frontend, NBCenter, and native are directory skeletons only.
- 没有文档导入和计算任务接口。  
  No document import or compute-task API.

## 验证 / Verification

归档说明：Phase 0 脚手架与 Phase 1 Core Service 骨架完成。

Archive note: Phase 0 scaffold and Phase 1 Core Service skeleton completed.

## 许可 / License

UNLICENSED，内部项目，未经授权不得复制、分发或商用。

UNLICENSED. Internal project. Copying, distribution, or commercial use is not permitted without authorization.
