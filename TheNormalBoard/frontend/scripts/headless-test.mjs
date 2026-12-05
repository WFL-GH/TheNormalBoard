#!/usr/bin/env node
/**
 * Phase 3 RAL headless 单元测试
 * 测试调度器、工厂、笔迹算法、后端契约
 */

import { readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND = resolve(__dirname, '..');
const CORE = resolve(__dirname, '../../core');
const APP_DATA = join(homedir(), 'AppData', 'Roaming', 'TheNormalBoard');

let passed = 0;
let failed = 0;

// Polyfill requestAnimationFrame for Node.js
if (typeof globalThis.requestAnimationFrame !== 'function') {
  let counter = 0;
  globalThis.requestAnimationFrame = (cb) => {
    const id = ++counter;
    setTimeout(() => cb(performance.now()), 16);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    // best-effort: we can't cancel setTimeout with its 1ms id here
  };
}

function assert(cond, name, detail = '') {
  if (cond) { passed++; console.log(`  ✅ ${name}${detail ? ` — ${detail}` : ''}`); }
  else      { failed++; console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`); }
}

// 先跑 Core bootstrap（RAL 工厂需要进程在）
const coreProc = spawn(process.execPath, ['--import', 'tsx', join(CORE, 'src', 'index.ts')], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, TNB_DEV: 'true' },
  windowsHide: true,
});

// 等端口文件
console.log('Waiting for Core...');
let waited = 0;
while (waited < 10000) {
  if (existsSync(join(APP_DATA, 'core.port'))) break;
  await new Promise((r) => setTimeout(r, 200));
  waited += 200;
}

try {
  // 导入 RAL 纯 Node 模块
  console.log('\n============================================');
  console.log('  Phase 3 RAL Headless Unit Tests');
  console.log('============================================\n');

  const types = await import(`file://${join(FRONTEND, 'src', 'renderer', 'ral', 'types.ts').replace(/\\/g, '/')}`);
  const factory = await import(`file://${join(FRONTEND, 'src', 'renderer', 'ral', 'factory.ts').replace(/\\/g, '/')}`);
  const schedulerMod = await import(`file://${join(FRONTEND, 'src', 'renderer', 'scheduler.ts').replace(/\\/g, '/')}`);
  const webgl2 = await import(`file://${join(FRONTEND, 'src', 'renderer', 'ral', 'webgl2', 'renderer.ts').replace(/\\/g, '/')}`);
  const canvas2d = await import(`file://${join(FRONTEND, 'src', 'renderer', 'ral', 'canvas2d', 'renderer.ts').replace(/\\/g, '/')}`);

  // ===== 1. types =====
  console.log('1. Type exports');
  assert(typeof types.TILE_SIZE === 'number', 'TILE_SIZE constant', `${types.TILE_SIZE}px`);
  assert(types.TILE_SIZE === 256, 'TILE_SIZE = 256 (design)', String(types.TILE_SIZE));

  // ===== 2. Factory =====
  console.log('\n2. RAL Factory');
  const fact = factory.createRalFactory();
  const caps = await fact.listCapabilities();
  assert(caps.length === 3, '3 backends reported', caps.map((c) => c.name).join(', '));

  const webgpuCap = caps.find((c) => c.name === 'webgpu');
  assert(webgpuCap !== undefined, 'webgpu capability exists');

  const webgl2Cap = caps.find((c) => c.name === 'webgl2');
  assert(webgl2Cap !== undefined, 'webgl2 capability exists');
  // Node.js 里 OffscreenCanvas/WebGL2 可能不可用
  console.log(`   webgl2: available=${webgl2Cap?.available}, reason=${webgl2Cap?.reason ?? 'ok'}`);

  const canvas2dCap = caps.find((c) => c.name === 'canvas2d');
  assert(canvas2dCap?.available === true, 'canvas2d always available (fallback)');
  assert((canvas2dCap?.quality ?? 0) === 55, 'canvas2d quality = 55');

  const best = await fact.detectBest();
  console.log(`   Best backend: ${best.name} (quality ${best.quality})`);
  // Node 环境下 webgpu/webgl2 可能不可用 → 最佳应该是 canvas2d
  assert(best.available === true, 'best backend available');

  // ===== 3. Scheduler =====
  console.log('\n3. Level Scheduler (R0-R4)');
  const sched = new schedulerMod.RenderScheduler();
  assert(typeof sched.register === 'function', 'scheduler.register');
  assert(typeof sched.start === 'function', 'scheduler.start');
  assert(typeof sched.stop === 'function', 'scheduler.stop');

  // 预算表
  const budgets = schedulerMod.LEVEL_BUDGETS;
  assert(budgets.R0.maxMsPerFrame === 8, 'R0 budget = 8ms');
  assert(budgets.R1.maxMsPerFrame === 16, 'R1 budget = 16ms');
  assert(budgets.R2.everyNFrames === 4, 'R2 every 4 frames');
  assert(budgets.R0.yieldBehavior === 'skip', 'R0 yield = skip');
  assert(budgets.R4.yieldBehavior === 'skip', 'R4 yield = skip');

  // 注册 handler（纯计数）
  let r0Ticks = 0, r1Ticks = 0, r4Ticks = 0;
  sched.register({
    level: 'R0', tick: () => { r0Ticks++; return 0.5; },
  });
  sched.register({
    level: 'R1', tick: () => { r1Ticks++; return 0.3; },
  });
  sched.register({
    level: 'R4',
    tick: () => { r4Ticks++; return 0.1; },
    isDirty: () => true,
  });

  sched.setInteractiveActive(true); // 必须在 start 前设（start 立即同步跑首帧）
  sched.start();
  await new Promise((r) => setTimeout(r, 200)); // 等几帧
  sched.stop();

  assert(r0Ticks > 0, `R0 ticked ${r0Ticks} times`);
  assert(r1Ticks > 0, `R1 ticked ${r1Ticks} times`);
  assert(r4Ticks === 0, `R4 yielded when R0 active (${r4Ticks} ticks)`);

  // 交互层不活跃时 R4 应跑
  r0Ticks = r1Ticks = r4Ticks = 0;
  sched.start();
  sched.setInteractiveActive(false);
  await new Promise((r) => setTimeout(r, 200));
  sched.stop();
  assert(r4Ticks > 0, `R4 runs when no R0 (${r4Ticks} ticks)`);

  // ===== 4. WebGL2 笔迹算法 =====
  console.log('\n4. WebGL2 stroke algorithm');
  const wgl2 = new webgl2.WebGL2Renderer();
  const points = [
    { x: 100, y: 100, timestamp: 0, pressure: 0.3 },
    { x: 120, y: 110, timestamp: 16, pressure: 0.7 },
    { x: 140, y: 140, timestamp: 32, pressure: 1.0 },
    { x: 150, y: 170, timestamp: 48, pressure: 0.5 },
  ];
  const smooth = wgl2.smoothStroke(points);
  assert(smooth.length > points.length, 'smoothed points > raw points', `${smooth.length} > ${points.length}`);
  assert(smooth[0].width >= 1, 'point width has pressure');
  assert(smooth[smooth.length - 1].x > 100, 'stroke progressed');

  const handle = await wgl2.createStrokeHandle(points);
  assert(handle.id.startsWith('stroke_'), 'handle id format', handle.id);
  assert(handle.pointCount > 0, 'handle has points');
  assert(handle.boundingBox.w > 0 && handle.boundingBox.h > 0, 'bounding box valid');

  // ===== 5. Canvas2D =====
  console.log('\n5. Canvas2D renderer contract');
  const c2d = new canvas2d.Canvas2DRenderer();
  assert(c2d.name === 'canvas2d', 'name = canvas2d');
  assert(c2d.isSupported === true, 'canvas2d always supported');

  const handle2 = await c2d.createStrokeHandle(points);
  assert(handle2.id.startsWith('stroke_'), 'canvas2d handle id');
  assert(handle2.pointCount > 0, 'canvas2d handle points');

  c2d.release();
  wgl2.release();

  // ===== 汇总 =====
  console.log('\n============================================');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log('============================================\n');
  process.exit(failed > 0 ? 1 : 0);
} catch (err) {
  console.error('💥 Test harness crashed:', err);
  process.exit(1);
} finally {
  coreProc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
}
