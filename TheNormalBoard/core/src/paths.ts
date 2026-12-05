/**
 * 路径与目录常量
 * 设计来源：00-总设计 §13 / 02-NBCenter §3
 *
 * 用户级数据（%APPDATA%）：
 *   TheNormalBoard/
 *   ├── config.json          # 用户配置
 *   ├── core.port            # 端口文件（运行时）
 *   ├── core-token           # 令牌文件（运行时）
 *   ├── floatball.json       # 悬浮球状态
 *   ├── repositories/        # Git 仓库缓存
 *   ├── logs/                # 7 天轮转日志
 *   └── cache/               # 渲染/瓦片缓存
 */

import { join } from 'node:path';
import { homedir } from 'node:os';

/** 用户数据根目录 — 设计固定到 %APPDATA%\TheNormalBoard */
export const APP_DATA_DIR = join(homedir(), 'AppData', 'Roaming', 'TheNormalBoard');

/** 配置文件路径 */
export const CONFIG_PATH = join(APP_DATA_DIR, 'config.json');

/** 端口文件：NBCenter 通过它找到 Core Service */
export const PORT_FILE_PATH = join(APP_DATA_DIR, 'core.port');

/** 令牌文件：NBCenter 通过它读取一次性鉴权令牌 */
export const TOKEN_FILE_PATH = join(APP_DATA_DIR, 'core-token');

/** 悬浮球状态持久化 */
export const FLOATBALL_STATE_PATH = join(APP_DATA_DIR, 'floatball.json');

/** 仓库缓存目录 */
export const REPOS_DIR = join(APP_DATA_DIR, 'repositories');

/** 日志目录（7 天轮转） */
export const LOGS_DIR = join(APP_DATA_DIR, 'logs');

/** 渲染瓦片 / LRU 缓存目录 */
export const CACHE_DIR = join(APP_DATA_DIR, 'cache');

/** 进程互斥锁（通过 createSingleInstanceLock 使用） */
export const SINGLE_INSTANCE_LOCK_NAME = 'TheNormalBoard.CoreService';

export const ALL_DATA_DIRS = [
  APP_DATA_DIR,
  REPOS_DIR,
  LOGS_DIR,
  CACHE_DIR,
];
