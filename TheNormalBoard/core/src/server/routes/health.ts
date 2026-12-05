/**
 * 健康检查端点
 * GET /v1/healthz — 进程守护 / 监控使用
 * 设计来源：02-NBCenter §3 / 08-兼容性 §2.2
 */

import type { FastifyInstance } from 'fastify';
import { createLogger } from '../../log/logger.js';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(__dirname, '../../../../../manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));

const logger = createLogger('routes/health');

export interface HealthResponse {
  status: 'ok' | 'degraded' | 'down';
  version: string;
  buildNumber: number;
  uptime: number;
  pid: number;
  host: NodeJS.Platform;
  arch: NodeJS.Architecture;
  nodeVersion: string;
  memory: {
    rss: number;
    heapTotal: number;
    heapUsed: number;
  };
  services: {
    [key: string]: 'ok' | 'degraded' | 'down';
  };
}

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get('/v1/healthz', async () => {
    const mem = process.memoryUsage();
    const uptime = process.uptime();

    const response: HealthResponse = {
      status: 'ok',
      version: manifest.version,
      buildNumber: manifest.build?.number ?? 0,
      uptime: Math.round(uptime * 1000),
      pid: process.pid,
      host: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      memory: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      },
      services: {
        web: 'ok',
        // worker/java/python 在 Phase 5 注册自己的健康状态
      },
    };

    logger.debug(`Health check — uptime ${Math.round(uptime)}s, heap ${response.memory.heapUsed}MB`);
    return response;
  });

  // 简化版（用于托盘快速检查，更轻量）
  app.get('/v1/health', async () => {
    return { ok: true };
  });
}
