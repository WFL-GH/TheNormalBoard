/**
 * Core Service 路径常量（内联版）
 * 与 TheNormalBoard/core/src/paths.ts 保持一致
 */
import { join } from 'node:path';
import { homedir } from 'node:os';

export const APP_DATA_DIR = join(homedir(), 'AppData', 'Roaming', 'TheNormalBoard');
export const PORT_FILE_PATH = join(APP_DATA_DIR, 'core.port');
export const TOKEN_FILE_PATH = join(APP_DATA_DIR, 'core-token');
