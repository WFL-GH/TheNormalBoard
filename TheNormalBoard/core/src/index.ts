/**
 * Core Service 入口
 * 设计来源：05-计算服务 §1 / 02-NBCenter §3-4
 *
 * 启动流程：
 *  1. 加载配置 → 2. 单实例锁 → 3. 生成令牌 → 4. 分配端口 → 5. 启动 HTTP/WS → 6. 写入端口文件 → 7. 就绪
 *
 * 进程模型：Node.js 单进程多 Worker，宿主无关，退出时清理端口文件
 */

import { createLogger } from './log/logger.js';
import { acquireSingleInstanceLock } from './process/single-instance.js';
import { generateAuthToken, writeTokenFile } from './auth.js';
import { findFreePort, writePortFile, cleanupPortFile } from './port-file.js';
import { createFastifyApp } from './server/fastify-app.js';
import { loadConfig, ensureAppDataDirs } from './storage/config.js';
import { createErrorCodeRegistry } from './errors/codes.js';
import { registerGracefulShutdown } from './lifecycle.js';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(__dirname, '../../../manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));

const logger = createLogger('bootstrap');

export interface BootResult {
  success: boolean;
  httpPort?: number;
  token?: string;
  error?: string;
}

/** 引导 Core Service 启动 */
export async function bootstrap(): Promise<BootResult> {
  const startTime = Date.now();

  logger.info('=== TheNormalBoard Core Service starting ===');
  logger.info(`Version: ${manifest.version} (build ${manifest.build?.number ?? 0})`);
  logger.info(`Node: ${process.version} on ${process.platform}-${process.arch}`);

  try {
    // Step 0: 确保目录存在
    await ensureAppDataDirs();

    // Step 1: 加载配置
    const config = await loadConfig();
    logger.debug('Configuration loaded');

    // Step 2: 单实例锁
    const lock = await acquireSingleInstanceLock();
    if (!lock.success) {
      logger.error(`Another Core Service instance is already running (PID ${lock.existingPid})`);
      logger.error('Exiting — only one instance allowed.');
      return { success: false, error: 'Instance already running' };
    }
    logger.info(`Single-instance lock acquired (our PID: ${process.pid})`);

    // Step 3: 生成令牌并写入令牌文件
    const token = generateAuthToken();
    await writeTokenFile(token);
    logger.info('Auth token generated and token file written');

    // Step 4: 寻找空闲端口
    const port = await findFreePort();
    logger.info(`Available port found: ${port}`);

    // Step 5: 创建 Fastify App（HTTP + WebSocket + CORS）
    const app = createFastifyApp({
      token,
      port,
      config,
      errorCodes: createErrorCodeRegistry(),
    });

    // Step 6: 启动 HTTP 监听
    await app.listen({ host: '127.0.0.1', port });
    logger.info(`HTTP server listening on http://127.0.0.1:${port}`);

    // Step 7: 写入端口文件（NBCenter 连接入口）
    await writePortFile({ host: '127.0.0.1', port, token });
    logger.info(`Port file written. NBCenter can now connect.`);

    // Step 8: 注册优雅退出
    registerGracefulShutdown({
      onShutdown: async () => {
        logger.info('Shutdown signal received...');
        await cleanupPortFile();
        await writeTokenFile('', true); // 删除令牌文件
        await app.close();
        await lock.release();
        logger.info('Shutdown complete. Bye.');
      },
    });

    const bootMs = Date.now() - startTime;
    logger.info(`=== Core Service ready in ${bootMs}ms ===`);
    return { success: true, httpPort: port, token };
  } catch (err) {
    logger.error('Fatal boot failure:', err instanceof Error ? err.message : String(err));
    logger.error(err instanceof Error ? err.stack ?? '' : '');

    // 尝试清理残留
    try {
      await cleanupPortFile();
    } catch {
      // 忽略清理失败
    }

    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// 直接运行时启动
if (import.meta.url === `file://${process.argv[1]}`) {
  bootstrap().then((result) => {
    if (!result.success) {
      process.exit(1);
    }
  });
}

export { manifest };
