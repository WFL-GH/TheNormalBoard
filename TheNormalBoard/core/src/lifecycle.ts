/**
 * 生命周期管理 — 优雅退出、信号处理
 * 设计来源：00-总设计 §6.3
 */

import { createLogger } from './log/logger.js';

const logger = createLogger('lifecycle');

export interface ShutdownHandlers {
  onShutdown: () => Promise<void>;
}

export function registerGracefulShutdown(handlers: ShutdownHandlers): void {
  let shuttingDown = false;

  async function handleSignal(signal: string): Promise<void> {
    if (shuttingDown) {
      logger.warn(`Double signal ${signal} — forcing exit`);
      process.exit(1);
    }

    shuttingDown = true;
    logger.info(`Received ${signal}, initiating graceful shutdown...`);

    // 5 秒硬超时
    const forceTimeout = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, 5000);

    try {
      await handlers.onShutdown();
      clearTimeout(forceTimeout);
      process.exit(0);
    } catch (err) {
      logger.error(`Shutdown handler failed: ${err}`);
      clearTimeout(forceTimeout);
      process.exit(1);
    }
  }

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
  process.on('SIGHUP', () => handleSignal('SIGHUP'));

  // Windows 不支持 SIGTERM，处理 process.on('exit') 和 uncaught
  process.on('uncaughtException', (err) => {
    logger.error(`Uncaught exception: ${err.message}`);
    logger.error(err.stack ?? '');
    // 不立即退出 — 让 winston flush
  });

  process.on('unhandledRejection', (reason) => {
    logger.error(`Unhandled promise rejection: ${reason instanceof Error ? reason.message : String(reason)}`);
  });
}
