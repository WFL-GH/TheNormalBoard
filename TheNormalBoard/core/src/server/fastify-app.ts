/**
 * Fastify HTTP/WS 服务器 — Core Service 通信中枢
 * 设计来源：05-计算服务 §3 / 02-NBCenter §4
 */

import fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import type WebSocket from 'ws';
import type { RawData } from 'ws';
import { createLogger } from '../log/logger.js';
import { maskToken } from '../auth.js';
import type { AppConfig } from '../storage/config.js';
import type { ErrorCodeRegistry } from '../errors/codes.js';
import { JsonRpcServer, mountJsonRpc } from './json-rpc.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerCapabilitiesRoutes } from './routes/capabilities.js';
import { registerConfigRoutes } from './routes/config.js';

const logger = createLogger('fastify');

export interface CreateFastifyAppOptions {
  token: string;
  port: number;
  config: AppConfig;
  errorCodes: ErrorCodeRegistry;
}

export function createFastifyApp(opts: CreateFastifyAppOptions): FastifyInstance {
  const serverOpts: FastifyServerOptions = {
    logger: false,
    trustProxy: false,
    maxParamLength: 512,
    bodyLimit: 10 * 1024 * 1024,
  };

  const app = fastify(serverOpts);

  // ===== CORS — 仅允许 localhost =====
  const ALLOWED_ORIGINS = [
    'http://127.0.0.1',
    'http://localhost',
    'http://[::1]',
    'file://',
  ];
  app.register(cors, {
    origin: ALLOWED_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // ===== WebSocket =====
  app.register(websocket, {
    options: { maxPayload: 10 * 1024 * 1024 },
  });

  // ===== 全局鉴权 Hook =====
  app.addHook('onRequest', async (request, reply) => {
    const url = request.url;

    if (url.startsWith('/v1/health')) return;

    const headerToken = request.headers['x-nbc-token'] as string | undefined;
    let wsQuery: string | null = null;
    try {
      const parsed = new URL(url, 'http://127.0.0.1');
      wsQuery = parsed.searchParams.get('token');
    } catch {
      // 忽略
    }

    const provided = headerToken ?? wsQuery;
    if (!provided || provided.trim() !== opts.token) {
      logger.warn(`Auth failed for ${url} — got ${maskToken(provided ?? '')}`);
      reply.code(403).send({ error: { code: -32001, message: 'Invalid or missing auth token' } });
      return;
    }

    (request as unknown as { authPassed: boolean }).authPassed = true;
  });

  // ===== JSON-RPC Server =====
  const rpc = new JsonRpcServer({ errorCodes: opts.errorCodes });

  // ===== 路由注册 =====
  registerHealthRoutes(app);
  registerCapabilitiesRoutes(app);
  registerConfigRoutes(app);
  mountJsonRpc(app, rpc, { requireAuth: true });

  // ===== WebSocket 事件推送通道 =====
  app.register(async (wsApp) => {
    wsApp.get('/ws/events', { websocket: true }, (socket: WebSocket, req) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const queryToken = url.searchParams.get('token');

      if (!queryToken || queryToken !== opts.token) {
        logger.warn('WS /ws/events auth rejected');
        socket.close(4003, 'Forbidden');
        return;
      }

      logger.info('WebSocket client connected');

      socket.on('message', (data: RawData) => {
        try {
          const text = typeof data === 'string' ? data : data.toString();
          rpc.handle(text).then((result) => {
            if (result) socket.send(JSON.stringify(result));
          });
        } catch {
          // 忽略非 JSON-RPC
        }
      });

      socket.on('close', () => logger.debug('WebSocket client disconnected'));
      socket.on('error', (err: Error) => logger.error(`WebSocket error: ${err.message}`));
    });
  });

  // ===== 根路由 =====
  app.get('/', (_req, reply) => {
    reply.send({
      name: 'TheNormalBoard Core Service',
      version: '0.1.0',
      uptime: process.uptime(),
      token: `${opts.token.slice(0, 4)}****`,
    });
  });

  // ===== 优雅关闭端点 =====
  app.post('/v1/shutdown', async (_req, reply) => {
    logger.info('Received /v1/shutdown request');
    reply.code(202).send({ ok: true, shuttingDown: true });
    setTimeout(() => process.exit(0), 100);
  });

  // ===== 全局错误处理 =====
  app.setErrorHandler((err, _req, reply) => {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(`Fastify error: ${msg}`);
    reply.code(500).send({ error: { code: -32603, message: msg } });
  });

  return app;
}
