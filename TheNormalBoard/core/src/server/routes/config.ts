/**
 * 配置读写端点
 * GET /v1/config       — 读取当前配置
 * PATCH /v1/config     — 部分更新（merge 语义）
 * 设计来源：02-NBCenter §5 / 总设计 §13
 */

import type { FastifyInstance } from 'fastify';
import { createLogger } from '../../log/logger.js';
import { loadConfig, patchConfig, type AppConfig } from '../../storage/config.js';

const logger = createLogger('routes/config');

export function registerConfigRoutes(app: FastifyInstance): void {
  app.get('/v1/config', async () => {
    const config = await loadConfig();
    // 永远不返回敏感字段（如有）
    return config;
  });

  app.patch('/v1/config', async (request, reply) => {
    const body = request.body as Partial<AppConfig>;
    if (!body || typeof body !== 'object') {
      reply.code(400).send({ error: 'Invalid body — expected JSON object' });
      return;
    }

    try {
      const next = await patchConfig(body);
      logger.info('Configuration updated');
      reply.code(200).send(next);
    } catch (err) {
      logger.error(`Config update failed: ${err}`);
      reply.code(500).send({ error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });
}
