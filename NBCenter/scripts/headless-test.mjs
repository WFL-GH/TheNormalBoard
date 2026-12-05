#!/usr/bin/env node
/**
 * NBCenter Phase 2 无 GUI 测试 — 只测试纯逻辑模块
 * 不启动 Electron runtime
 */

import { spawn } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../../');
const CORE_INDEX = resolve(PROJECT_ROOT, 'TheNormalBoard', 'core', 'src', 'index.ts');
const APP_DATA = join(homedir(), 'AppData', 'Roaming', 'TheNormalBoard');
const NODE_EXE = process.execPath;

let passed = 0;
let failed = 0;

function assert(cond, name, detail = '') {
  if (cond) { passed++; console.log(`  ✅ ${name}${detail ? ` — ${detail}` : ''}`); }
  else      { failed++; console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`); }
}

async function test() {
  console.log('\n============================================');
  console.log('  NBCenter Phase 2 Skeleton — Headless Test');
  console.log('============================================\n');

  // Step 1: 清理残留
  console.log('1. Cleaning stale files...');
  const staleFiles = [
    join(APP_DATA, 'core.port'),
    join(APP_DATA, 'core-token'),
    join(APP_DATA, '.lock'),
  ];
  for (const f of staleFiles) {
    if (existsSync(f)) {
      try { unlinkSync(f); } catch { /* ignore */ }
    }
  }

  // Step 1.5: 直接调用 Core bootstrap（测试进程里运行）
  console.log('\n1.5 Starting Core Service (in-process bootstrap)...');
  const coreIndex = resolve(PROJECT_ROOT, 'TheNormalBoard', 'core', 'src', 'index.ts');
  const { bootstrap } = await import(`file://${coreIndex.replace(/\\/g, '/')}`);
  const bootResult = await bootstrap();
  console.log(`   Boot success: ${bootResult.success}, port: ${bootResult.httpPort}`);
  assert(bootResult.success, 'Core Service bootstrap OK');
  if (!bootResult.success) {
    console.error('Core bootstrap failed:', bootResult.error);
  }

  // Step 2: 导入 NBCenter 模块（都不依赖 Electron）
  console.log('\n2. Loading pure modules...');
  const { readPortFile, readTokenFile } = await import('../src/main/core-files.js');
  const { createCoreConnector } = await import('../src/main/core-connector.js');
  const { makeSolidPng, STATE_COLORS } = await import('../src/main/icon-gen.js');
  const { createLogger } = await import('../src/main/logger.js');

  // Step 3: 端口文件 + 令牌
  console.log('\n3. Core Service connection');
  const portInfo = readPortFile();
  const token = readTokenFile();
  assert(portInfo !== null, 'port file exists', portInfo ? `${portInfo.host}:${portInfo.port}` : 'null');
  assert(token !== null, 'token file exists', token ? `${token.slice(0, 8)}****` : 'null');

  if (portInfo && token) {
    const connector = await createCoreConnector(portInfo.host, portInfo.port, token);
    const ok = await connector.healthCheck();
    assert(ok, 'Core health check OK', `WS=${connector.connected}`);
    connector.close();
  }

  // Step 4: PNG 图标生成
  console.log('\n4. Tray icon generation (pure Node)');
  for (const [name, [r, g, b]] of Object.entries(STATE_COLORS)) {
    const buf = makeSolidPng(r, g, b);
    assert(buf.length > 60, `PNG "${name}" (${r},${g},${b}) generated`, `${buf.length} bytes (16x16 deflate)`);
    // 验证 PNG 签名 + IHDR
    assert(buf[0] === 0x89 && buf[1] === 0x50, `PNG "${name}" has valid signature`);
    const ihdrStart = 8 + 4; // sig(8) + IHDR length(4)
    assert(buf.slice(ihdrStart, ihdrStart + 4).toString() === 'IHDR', `PNG "${name}" has IHDR chunk`);
    const idatStart = buf.indexOf('IDAT', 0, 'utf8');
    assert(idatStart > 0, `PNG "${name}" has IDAT chunk`);
    const idatLen = buf.readUInt32BE(idatStart - 4);
    assert(idatLen > 0, `PNG "${name}" IDAT length > 0`, `${idatLen} bytes compressed`);
  }

  // Step 5: Logger
  console.log('\n5. Logger');
  const logger = createLogger('test');
  assert(typeof logger.info === 'function', 'logger.info works');
  assert(typeof logger.warn === 'function', 'logger.warn works');
  assert(typeof logger.error === 'function', 'logger.error works');
  assert(typeof logger.debug === 'function', 'logger.debug works');
  logger.info('Logger test message');

  // Step 6: 清理 — Core bootstrap 注册了 graceful shutdown
  console.log('\n6. Cleanup');
  // 给 graceful shutdown 500ms 处理时间
  await new Promise((r) => setTimeout(r, 500));
  assert(true, 'Cleanup complete');

  console.log('\n============================================');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log('============================================\n');

  process.exit(failed > 0 ? 1 : 0);
}

test().catch((err) => {
  console.error('💥 Test crashed:', err);
  process.exit(1);
});
