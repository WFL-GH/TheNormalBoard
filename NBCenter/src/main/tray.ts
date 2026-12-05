/**
 * Tray 托盘图标 + 菜单（Electron runtime only）
 * 纯 PNG 生成逻辑在 icon-gen.ts（无依赖，可 headless import）
 */

import { Tray, nativeImage } from 'electron';
import { createLogger } from './logger.js';
import { makeSolidPng, STATE_COLORS } from './icon-gen.js';

const logger = createLogger('nbcenter/tray');

export type TrayState = keyof typeof STATE_COLORS;

let cache: Partial<Record<TrayState, Electron.NativeImage>> = {};

function makeIcon(r: number, g: number, b: number): Electron.NativeImage {
  const png = makeSolidPng(r, g, b);
  const img = nativeImage.createFromBuffer(png);
  if (img.isEmpty()) {
    logger.warn('Generated tray icon is empty');
  }
  return img;
}

export function getIconForState(state: TrayState): Electron.NativeImage {
  if (cache[state]) return cache[state]!;
  const [r, g, b] = STATE_COLORS[state];
  cache[state] = makeIcon(r, g, b);
  return cache[state]!;
}

export function createTray(): Tray {
  const tray = new Tray(getIconForState('normal'));
  tray.setToolTip('NBCenter — TheNormalBoard');
  logger.info('Tray created');
  return tray;
}

export function updateTrayIcon(tray: Tray, state: TrayState): void {
  tray.setImage(getIconForState(state));
}
