/**
 * NBCenter Electron 主进程入口
 * 设计来源：02-NBCenter §2-4
 *
 * 流程：
 *  1. 单实例锁（app.requestSingleInstanceLock）
 *  2. 读端口文件 + 令牌文件 → 连接 Core Service（未运行则拉起）
 *  3. 创建 Tray（托盘图标 + 菜单）
 *  4. Core 事件订阅（WS）→ 驱动托盘图标状态机
 *  5. 按需创建主窗口（托盘菜单唤起白板）
 *  6. 优雅退出（托盘菜单"退出"→停 Core + destroy app）
 */

import { app, Tray, Menu, BrowserWindow, nativeImage, ipcMain } from 'electron';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';
import { createLogger } from './logger.js';
import { readPortFile, cleanupPortFile, readTokenFile } from './core-files.js';
import { createCoreConnector } from './core-connector.js';
import { createTray } from './tray.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../../..');
const CORE_INDEX = resolve(PROJECT_ROOT, 'TheNormalBoard', 'core', 'src', 'index.ts');

const logger = createLogger('nbcenter/main');

// 打包模式标记
const IS_PACKAGED = app.isPackaged;

// ========= 应用状态 =========
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let coreProcess: ReturnType<typeof fork> | null = null;
let coreConnector: Awaited<ReturnType<typeof createCoreConnector>> | null = null;
let shuttingDown = false;
let isQuitting = false;

// ========= 单实例锁 =========
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  logger.warn('Another NBCenter instance is running — exiting');
  app.quit();
  process.exit(0);
}

app.on('second-instance', (_event, commandLine, _workingDir) => {
  logger.info(`Second instance commandLine: ${commandLine.join(' ')}`);
  // 激活已有窗口
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.show();
  }
  // 同时确保 Core Service 连接
  ensureCoreService();
});

// ========= Core Service 守护 =========
async function ensureCoreService(): Promise<{ host: string; port: number; token: string } | null> {
  // 打包模式：MVP 阶段跳过 Core 守护（Core 尚未独立打包）
  // 未来：Core 独立 EXE，NBCenter spawn 它
  if (IS_PACKAGED) {
    logger.info('Packaged mode — Core Service skip (Phase 5+ will ship Core binary)');
    return null;
  }

  // 1. 尝试读取端口文件
  const portInfo = readPortFile();
  const token = readTokenFile();

  if (portInfo && token) {
    logger.info(`Core Service found in port file: ${portInfo.host}:${portInfo.port}`);
    // 验证是否存活
    coreConnector = await createCoreConnector(portInfo.host, portInfo.port, token);
    try {
      const ok = await coreConnector.healthCheck();
      if (ok) {
        logger.info('Core Service health OK — connected');
        return portInfo;
      }
    } catch {
      logger.warn('Core Service health check failed — will restart');
      coreConnector.close();
    }
  }

  // 2. 拉起 Core Service
  logger.info('Starting Core Service...');
  await startCoreProcess();

  // 3. 等待端口文件出现（最多 15s）
  const result = await waitForPortFile(15000);
  if (!result) {
    logger.error('Core Service failed to start within timeout');
    return null;
  }

  const newToken = readTokenFile();
  if (!newToken) {
    logger.error('Token file missing after Core start');
    return null;
  }

  coreConnector = await createCoreConnector(result.host, result.port, newToken);
  logger.info(`Core Service ready on ${result.host}:${result.port}`);
  return result;
}

async function startCoreProcess(): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      coreProcess = fork(process.execPath, ['--import', 'tsx', CORE_INDEX], {
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        env: {
          ...process.env,
          TNB_DEV: 'true',
        },
        windowsHide: true,
      });

      coreProcess.stdout?.on('data', (buf) => {
        logger.debug(`[CORE] ${buf.toString().trim()}`);
      });
      coreProcess.stderr?.on('data', (buf) => {
        logger.warn(`[CORE-ERR] ${buf.toString().trim()}`);
      });

      coreProcess.on('exit', (code, signal) => {
        if (!shuttingDown) {
          logger.error(`Core Process exited unexpectedly: code=${code} signal=${signal}`);
          // 下次 ensureCoreService 会重新拉起
        }
      });

      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

function waitForPortFile(timeoutMs: number): Promise<{ host: string; port: number; token: string } | null> {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      const info = readPortFile();
      const token = readTokenFile();
      if (info && token) {
        resolve({ ...info, token });
        return;
      }
      if (Date.now() - start > timeoutMs) {
        resolve(null);
        return;
      }
      setTimeout(check, 200);
    };
    check();
  });
}

// ========= 托盘图标状态 =========
type TrayState = 'normal' | 'core-error' | 'syncing' | 'update-available';
let currentTrayState: TrayState = 'normal';

function setTrayState(state: TrayState) {
  currentTrayState = state;
  if (tray) {
    tray.setToolTip(`NBCenter — ${stateToLabel(state)}`);
    updateMenu();
  }
}

function stateToLabel(s: TrayState): string {
  return ({
    normal: '运行中',
    'core-error': 'Core Service 异常',
    syncing: '同步中',
    'update-available': '有更新可用',
  } as Record<TrayState, string>)[s];
}

// ========= 菜单 =========
function updateMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'TheNormalBoard 白板', enabled: false },
    { type: 'separator' },
    {
      label: '启动白板',
      click: () => launchWhiteboard(),
      enabled: currentTrayState !== 'core-error',
    },
    { type: 'separator' },
    { label: 'Core Service', enabled: false },
    {
      label: '  状态',
      enabled: false,
      submenu: [
        { label: stateToLabel(currentTrayState), enabled: false },
        { label: `  PID: ${coreProcess?.pid ?? 'n/a'}`, enabled: false },
      ],
    },
    {
      label: '  重启 Core',
      click: () => {
        if (coreProcess) {
          coreProcess.kill('SIGTERM');
          coreProcess = null;
        }
        ensureCoreService();
      },
    },
    { type: 'separator' },
    {
      label: '设置中心',
      click: () => openSettingsWindow(),
    },
    {
      label: '切换宿主',
      submenu: [
        { label: 'Electron (默认)', checked: true, type: 'radio' },
        { label: 'Edge WebView2', type: 'radio' },
        { label: 'Chrome 应用窗口', type: 'radio' },
        { label: 'Edge 应用窗口', type: 'radio' },
        { label: 'Firefox 应用窗口', type: 'radio' },
      ],
    },
    { type: 'separator' },
    { label: '诊断信息', click: () => showDiagnostics() },
    { label: '退出全部', click: () => quitAll() },
  ]);
  tray.setContextMenu(menu);
}

// ========= 主窗口 =========
function openSettingsWindow() {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  mainWindow = new BrowserWindow({
    frame: true,
    title: 'NBCenter — 设置中心',
    width: 960,
    height: 640,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#ffffff',
    show: false,
    webPreferences: {
      preload: resolve(__dirname, '../preload/bridge.ts'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // 临时空页面 — Phase 2 只需要窗口框架
  mainWindow.loadURL('data:text/html,<h1>NBCenter 设置中心</h1><p>Phase 2 骨架 — 后续填充 6 个 Tab</p>');

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function launchWhiteboard() {
  if (!coreConnector) {
    await ensureCoreService();
  }
  // Phase 2 简化：调用 Core Service /v1/launch
  // Phase 8 完善：宿主切换 + 宿主启动器
  logger.info('Launching whiteboard via Core Service /v1/launch');
}

async function showDiagnostics(): Promise<void> {
  const info = [
    `TheNormalBoard — NBCenter Diagnostic`,
    ``,
    `OS        : ${process.platform} ${process.arch}`,
    `Node.js   : ${process.version}`,
    `Electron  : ${process.versions.electron}`,
    `Chromium  : ${process.versions.chrome}`,
    ``,
    `Core PID  : ${coreProcess?.pid ?? 'n/a'}`,
    `Core State: ${currentTrayState}`,
    ``,
    `AppData   : ${app.getPath('userData')}`,
    `AppLog    : ${app.getPath('logs')}`,
    ``,
    `Note: 完整诊断包导出功能 Phase 10 实现`,
  ].join('\n');

  const { dialog } = await import('electron');
  dialog.showMessageBox({
    type: 'info',
    title: 'NBCenter — 诊断信息',
    message: info,
    buttons: ['OK'],
  });
}

async function quitAll() {
  logger.info('User requested quit-all');
  isQuitting = true;
  shuttingDown = true;

  // 1. 关闭主窗口
  if (mainWindow) mainWindow.close();

  // 2. 通知 Core Service 优雅关闭
  if (coreConnector) {
    try {
      await coreConnector.shutdown();
      coreConnector.close();
    } catch {
      // 忽略
    }
  }
  await cleanupPortFile();

  // 3. kill Core 进程
  if (coreProcess) {
    coreProcess.kill('SIGTERM');
    coreProcess = null;
  }

  // 4. 销毁托盘 + 退出 app
  if (tray) {
    tray.destroy();
    tray = null;
  }
  app.quit();
}

// ========= app 生命周期 =========
app.whenReady().then(async () => {
  logger.info('NBCenter ready — initializing...');

  // 1. 连接 / 拉起 Core Service
  await ensureCoreService();

  // 2. 创建托盘
  tray = createTray();
  tray.on('double-click', () => openSettingsWindow());
  tray.on('click', () => openSettingsWindow());
  tray.on('right-click', () => updateMenu());
  updateMenu();
  setTrayState('normal');

  // 3. 订阅 Core Service 事件
  if (coreConnector) {
    coreConnector.on('core.status', (data: { status: string }) => {
      logger.info(`Core status: ${data.status}`);
      if (data.status === 'down') setTrayState('core-error');
      else if (data.status === 'ok') setTrayState('normal');
      else if (data.status === 'syncing') setTrayState('syncing');
    });
    coreConnector.on('task.progress', (data: { taskId: string; progress: number }) => {
      logger.debug(`Task ${data.taskId} progress: ${(data.progress * 100).toFixed(1)}%`);
    });
  }

  logger.info('NBCenter initialized — tray ready');

  // 4. 开发模式自动打开设置窗口
  if (process.argv.includes('--enable-logging')) {
    openSettingsWindow();
  }
});

app.on('window-all-closed', () => {
  // 托盘应用：不要退出，保持托盘
  if (!isQuitting) return;
});

app.on('before-quit', () => {
  shuttingDown = true;
});

app.on('will-quit', () => {
  // 确保 Core 进程被清理
  if (coreProcess) {
    try { coreProcess.kill('SIGKILL'); } catch { /* ignore */ }
  }
  cleanupPortFile();
});

// IPC preload 测试
ipcMain.handle('diagnosics.get-info', async () => {
  return {
    electron: process.versions.electron,
    node: process.version,
    coreConnected: coreConnector?.connected ?? false,
  };
});
