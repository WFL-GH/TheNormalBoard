#!/usr/bin/env node
/**
 * write-version.mjs — 从 manifest.json 读取单一版本号，同步到所有 workspace 的 package.json
 * 设计来源：09-构建与发布 §2
 *
 * 使用方式：
 *   npm run version:write         # 读取 manifest.json，覆盖所有 workspace 的 version 字段
 *   node scripts/write-version.mjs --verify   # 仅验证，不写
 *   node scripts/write-version.mjs --set 1.5.0  # 设置新版本
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

// 解析命令行参数
const args = process.argv.slice(2);
const verifyOnly = args.includes('--verify');
const setVersionIdx = args.findIndex((a) => a === '--set');
const newVersion = setVersionIdx >= 0 ? args[setVersionIdx + 1] : null;

// 读取 manifest.json
const manifestPath = join(ROOT, 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error('❌ manifest.json not found at:', manifestPath);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
let version = manifest.version;

if (newVersion) {
  // 语义化版本校验
  const semver = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?(\+[a-zA-Z0-9.-]+)?$/;
  if (!semver.test(newVersion)) {
    console.error(`❌ Invalid semver: ${newVersion}`);
    process.exit(1);
  }
  version = newVersion;
  manifest.version = newVersion;
  manifest.build = manifest.build || {};
  manifest.build.timestamp = new Date().toISOString();
  console.log(`📌 Setting version to ${newVersion} in manifest.json`);
  if (!verifyOnly) {
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  }
}

if (!version) {
  console.error('❌ No version found in manifest.json');
  process.exit(1);
}

console.log(`📋 Target version: ${version}`);
console.log(`   manifest.json: ${manifestPath}`);
console.log();

// 扫描所有 workspace package.json
const workspaceDirs = [
  join(ROOT, 'NBCenter'),
  join(ROOT, 'TheNormalBoard', 'core'),
  join(ROOT, 'TheNormalBoard', 'frontend'),
  join(ROOT, 'TheNormalBoard', 'native'),
];

let updated = 0;
let skipped = 0;
let errors = 0;

for (const dir of workspaceDirs) {
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) {
    console.log(`   ⏭️  SKIP (no package.json): ${dir.replace(ROOT, '.')}`);
    skipped++;
    continue;
  }

  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    const relPath = pkgPath.replace(ROOT, '.');

    if (pkg.version === version) {
      console.log(`   ⏭️  ${relPath} — already ${version}`);
      skipped++;
      continue;
    }

    console.log(
      `   ${verifyOnly ? '🔍' : '✏️'}  ${relPath}: ${pkg.version ?? '(none)'} → ${version}`,
    );

    if (!verifyOnly) {
      pkg.version = version;
      writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
    }
    updated++;
  } catch (err) {
    console.error(`   ❌ Error processing ${pkgPath}: ${err.message}`);
    errors++;
  }
}

// 输出汇总
console.log();
if (verifyOnly) {
  console.log(`🔍 Verification complete: ${updated} need update, ${skipped} OK, ${errors} errors`);
  if (updated > 0) {
    console.log('   Run "npm run version:write" to apply changes.');
    process.exit(1);
  }
} else {
  console.log(`✅ Done: ${updated} updated, ${skipped} skipped, ${errors} errors`);
  if (updated > 0) {
    console.log('   Next: run "npm install" to refresh workspace locks.');
  }
}

process.exit(errors > 0 ? 1 : 0);
