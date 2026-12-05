/**
 * 配置读写模块 — JSON Schema 校验 + 用户级落盘
 * 设计来源：00-总设计 §13.1 / 02-NBCenter §3
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { cpus } from 'node:os';
import { CONFIG_PATH, APP_DATA_DIR, ALL_DATA_DIRS } from '../paths.js';
import { createLogger } from '../log/logger.js';

const logger = createLogger('config');

export interface AppConfig {
  host: 'electron' | 'edge-webview2' | 'chrome-app' | 'edge-app' | 'firefox-app';
  renderer: 'auto' | 'webgpu' | 'webgl2' | 'canvas2d';
  computationConcurrency: number;
  theme: 'light' | 'dark' | 'auto';
  floatBall: {
    enabled: boolean;
    size: 32 | 40 | 48 | 64;
    opacity: number;
    clickThrough: boolean;
    position: { x: number; y: number; displayId: string } | null;
  };
  autoStart: boolean;
  autoUpdate: false | 'stable' | 'beta' | 'nightly';
  network: {
    proxy: string | null;
  };
  pluginSecurity: {
    safeMode: boolean;
  };
}

/** 默认配置 */
export function getDefaultConfig(): AppConfig {
  return {
    host: 'electron',
    renderer: 'auto',
    computationConcurrency: Math.max(1, cpus().length - 1),
    theme: 'auto',
    floatBall: {
      enabled: true,
      size: 48,
      opacity: 0.8,
      clickThrough: false,
      position: null,
    },
    autoStart: false,
    autoUpdate: 'stable',
    network: {
      proxy: null,
    },
    pluginSecurity: {
      safeMode: false,
    },
  };
}

/** 确保所有应用数据目录存在 */
export async function ensureAppDataDirs(): Promise<void> {
  for (const dir of ALL_DATA_DIRS) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
      logger.debug(`Created directory: ${dir}`);
    }
  }
}

/** 合并配置 — 只接受已知字段的覆盖 */
function mergeConfig(current: Record<string, unknown>, defaults: AppConfig): AppConfig {
  const result: Record<string, unknown> = {};

  for (const key of Object.keys(defaults) as (keyof AppConfig)[]) {
    const defVal = defaults[key];
    const curVal = current[key];

    if (curVal !== undefined && curVal !== null) {
      // 如果都是 plain object，递归合并
      if (
        typeof curVal === 'object' &&
        typeof defVal === 'object' &&
        !Array.isArray(curVal) &&
        !Array.isArray(defVal)
      ) {
        result[key as string] = mergeConfig(
          curVal as Record<string, unknown>,
          defVal as unknown as AppConfig,
        );
      } else {
        result[key as string] = curVal;
      }
    } else {
      result[key as string] = defVal;
    }
  }

  return result as unknown as AppConfig;
}

/** 加载配置（文件不存在则返回默认并落盘） */
export async function loadConfig(): Promise<AppConfig> {
  await ensureAppDataDirs();

  if (!existsSync(CONFIG_PATH)) {
    logger.info('No config file found, writing defaults');
    const defaults = getDefaultConfig();
    await saveConfig(defaults);
    return defaults;
  }

  try {
    const raw = readFileSync(CONFIG_PATH, 'utf-8');
    const data = JSON.parse(raw);
    const merged = mergeConfig(data, getDefaultConfig());
    logger.debug('Configuration loaded and merged with defaults');
    return merged;
  } catch (err) {
    logger.error(`Failed to parse config.json: ${err instanceof Error ? err.message : String(err)}`);
    logger.warn('Falling back to defaults');
    return getDefaultConfig();
  }
}

/** 保存配置（全量覆盖） */
export async function saveConfig(config: AppConfig): Promise<void> {
  await ensureAppDataDirs();
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', {
    mode: 0o600,
    encoding: 'utf-8',
  });
  logger.debug('Configuration saved');
}

/** 部分更新配置（patch 语义） */
export async function patchConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const current = await loadConfig();
  const next = mergeConfig(patch as Record<string, unknown>, current);
  await saveConfig(next);
  return next;
}

/** 仅获取应用数据目录根 */
export function getAppDataDir(): string {
  return APP_DATA_DIR;
}
