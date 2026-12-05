/**
 * 宿主能力声明端点（占位）
 * GET /v1/capabilities — 前端探测能力时查询
 * 设计来源：00-总设计 §7.4 / 08-兼容性 §2
 *
 * Phase 8 完善后将包含：
 *   { host, hostVersion, tray, nativeMenu, globalHotkey, autoLaunch, fileSystem, nativeModule, autoUpdate, ... }
 *
 * 当前仅返回 Core Service 自身声明的可用宿主
 */

import type { FastifyInstance } from 'fastify';
import { createLogger } from '../../log/logger.js';

const logger = createLogger('routes/capabilities');

export interface CapabilitiesResponse {
  // Core Service 自身信息
  core: {
    version: string;
    host: string;
    supportedHosts: string[];
    currentHost: 'electron' | 'edge-webview2' | 'chrome-app' | 'edge-app' | 'firefox-app';
  };

  // Phase 8 填充的宿主能力
  hostCapabilities?: {
    tray: boolean;
    nativeMenu: boolean;
    globalHotkey: boolean;
    autoLaunch: boolean;
    fileSystemAccess: boolean;
    nativeModuleBridge: boolean;
    autoUpdate: boolean;
    alwaysOnTop: boolean;
    transparentWindow: boolean;
    webgpu: boolean;
  };
}

export function registerCapabilitiesRoutes(app: FastifyInstance): void {
  app.get('/v1/capabilities', async () => {
    logger.debug('Capabilities queried');
    return {
      core: {
        version: '0.1.0',
        host: `${process.platform}-${process.arch}`,
        supportedHosts: [
          'electron',
          'edge-webview2',
          'chrome-app',
          'edge-app',
          'firefox-app',
        ],
        currentHost: 'electron', // 默认，Phase 8 改为动态探测
      },
      // hostCapabilities 由宿主在启动时上报后填充
    } satisfies CapabilitiesResponse;
  });
}
