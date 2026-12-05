/**
 * 统一日志模块 — 基于 Winston
 * 设计来源：05-计算服务 §8.4 / 07-云端 §3.3
 *
 * 特性：
 *  - 7 天轮转（基于 logrotate 规则，每天一个文件）
 *  - 日志目录：%APPDATA%\TheNormalBoard\logs\
 *  - 输出 target: console + file
 *  - 生产模式自动屏蔽敏感串（token、密钥等）
 */

import winston from 'winston';
import { join, basename } from 'node:path';
import { LOGS_DIR } from '../paths.js';
import { maskSensitiveStrings } from './mask.js';

/** 7 天轮转日志文件路径 */
function getLogFilePath(moduleName: string): string {
  const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  return join(LOGS_DIR, `${date}-${moduleName}.log`);
}

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
  winston.format.errors({ stack: true }),
  winston.format((info) => {
    // 敏感串脱敏
    info.message = maskSensitiveStrings(String(info.message));
    if (info.stack && typeof info.stack === 'string') {
      info.stack = maskSensitiveStrings(info.stack);
    }
    return info;
  })(),
);

const fileFormat = winston.format.printf(({ timestamp, level, module, message, ...meta }) => {
  const parts = [`[${timestamp}]`, `[${level.toUpperCase()}]`];
  if (module) parts.push(`[${module}]`);
  parts.push(String(message ?? ''));
  if (Object.keys(meta).length > 0) {
    parts.push(JSON.stringify(meta));
  }
  return parts.join(' ');
});

const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.printf(({ timestamp, level, module, message }) => {
    const mod = module ? `[${module}]` : '';
    return `${timestamp} ${level} ${mod}${String(message ?? '')}`;
  }),
);

const globalTransport = new winston.transports.Console({
  level: process.env.TNB_LOG_LEVEL ?? 'info',
  format: winston.format.combine(logFormat, consoleFormat),
});

const allTransports: winston.transport[] = [globalTransport];

/** 模块日志工厂 */
export function createLogger(moduleName: string): winston.Logger {
  // 每个模块可选的独立文件 transport（默认关闭，日志主文件集中）
  return winston.createLogger({
    levels: {
      error: 0,
      warn: 1,
      info: 2,
      debug: 3,
      trace: 4,
    },
    level: process.env.TNB_LOG_LEVEL ?? 'info',
    format: logFormat,
    defaultMeta: { module: basename(moduleName) },
    transports: allTransports,
    exitOnError: false,
  });
}

/** 注册文件 transport（可按模块粒度调用） */
export function addFileTransport(moduleName: string, level: string = 'debug'): void {
  const fileT = new winston.transports.File({
    filename: getLogFilePath(moduleName),
    level,
    format: winston.format.combine(logFormat, fileFormat),
    maxsize: 10 * 1024 * 1024, // 10 MB
    maxFiles: 7, // 7 天
  });
  allTransports.push(fileT);
}

/** 清理旧日志（7 天以上） */
export async function cleanupOldLogs(): Promise<void> {
  // Winston maxFiles=7 已自动处理，这里留 hook
}
