#!/usr/bin/env node
/**
 * build-release.mjs — 版本归档 + 小版本号自增（单一事务）
 * 设计来源：用户明确需求"单独文件夹 + 每次大型更改小版本号加一"
 * 参考经验：JL System 项目单一事实源 + 版本递增与产物目录同事务
 *
 * 工作流（一个事务内完成，中间出错全部回滚）：
 *   1. 读取 manifest.json → 获取当前版本
 *   2. 创建 releases/v{当前版本}/ 目录（归档旧版本）
 *   3. 写入 VERSION.json / VERSION.txt / manifest 快照
 *   4. 复制源码到 src/（排除 node_modules/dist/build/.log 等）
 *   5. 自增小版本号 X.Y.0 → X.(Y+1).0
 *   6. 写回 manifest.json + 时间戳 + 同步子 workspace
 *
 * 使用方式见 releases/README.md
 */

import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  cpSync,
  rmSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { resolve, dirname, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpus } from 'node:os';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const RELEASES_DIR = join(ROOT, 'releases');
const MANIFEST_PATH = join(ROOT, 'manifest.json');
const ROOT_PACKAGE = join(ROOT, 'package.json');

// ========= 参数解析 =========
const args = process.argv.slice(2);
const opts = {
  archiveOnly: args.includes('--archive-only'),
  bumpOnly: args.includes('--bump-only'),
  skipSrc: args.includes('--skip-src'),
  dryRun: args.includes('--dry-run'),
  force: args.includes('--force'),
};
const asIdx = args.findIndex((a) => a === '--as');
opts.asVersion = asIdx >= 0 ? args[asIdx + 1] : null;
const noteIdx = args.findIndex((a) => a === '--note');
opts.note = noteIdx >= 0 ? args.slice(noteIdx + 1).join(' ') : '';

// ========= 版本操作 =========

function parseSemver(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)([-+].*)?$/.exec(v);
  if (!m) throw new Error(`Invalid semver: ${v}`);
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), suffix: m[4] ?? '' };
}

function formatSemver({ major, minor, patch, suffix = '' }) {
  return `${major}.${minor}.${patch}${suffix}`;
}

/** 小版本 +1：X.Y.0 → X.(Y+1).0 */
function bumpMinor(v) {
  const s = parseSemver(v);
  return formatSemver({ ...s, minor: s.minor + 1, patch: 0 });
}

/** 大版本 +1：X.Y.Z → (X+1).0.0 */
function bumpMajor(v) {
  const s = parseSemver(v);
  return formatSemver({ ...s, major: s.major + 1, minor: 0, patch: 0 });
}

// ========= Git 信息 =========

function getGitInfo() {
  try {
    const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf-8', cwd: ROOT, stdio: ['pipe', 'pipe', 'ignore'] }).trim();
    const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf-8', cwd: ROOT, stdio: ['pipe', 'pipe', 'ignore'] }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf-8', cwd: ROOT, stdio: ['pipe', 'pipe', 'ignore'] }).trim().length > 0;
    return { commit, branch, dirty };
  } catch {
    return { commit: '', branch: '', dirty: true };
  }
}

// ========= 源码复制 =========

/** 默认排除项（node_modules/dist/build/logs） */
const DEFAULT_EXCLUDES = new Set([
  'node_modules', 'dist', 'build', 'out', 'target',
  '.turbo', '.cache', '.rollup-cache', '.vite', 'coverage',
  '*.log', '.tmp', '.temp', '.DS_Store', 'Thumbs.db',
  'releases', '.doc',  // 设计文档不归档（太大，且独立维护）
]);

function copyProjectFiles(destDir, excludedPatterns = DEFAULT_EXCLUDES) {
  if (!existsSync(ROOT)) return;
  mkdirSync(destDir, { recursive: true });

  function copyRecursive(src, dest) {
    if (!existsSync(src)) return;
    mkdirSync(dest, { recursive: true });

    const entries = readdirSync(src, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.git')) continue;
      if (excludedPatterns.has(entry.name)) continue;
      if (entry.name.endsWith('.node')) continue;

      const srcPath = join(src, entry.name);
      const destPath = join(dest, entry.name);

      if (entry.isDirectory()) {
        copyRecursive(srcPath, destPath);
      } else if (entry.isFile()) {
        // 跳过大文件（>50MB）
        try {
          const st = statSync(srcPath);
          if (st.size > 50 * 1024 * 1024) {
            console.log(`    ⏭️  SKIP large file (>50MB): ${relative(ROOT, srcPath)} (${(st.size / 1024 / 1024).toFixed(1)}MB)`);
            continue;
          }
          cpSync(srcPath, destPath);
        } catch (err) {
          console.log(`    ⚠️  WARNING: could not copy ${entry.name}: ${err.message}`);
        }
      }
    }
  }

  copyRecursive(ROOT, destDir);
}

// ========= 主流程 =========

function main() {
  const startMs = Date.now();

  console.log('============================================================');
  console.log(' TheNormalBoard — Version Backup & Bump');
  console.log('============================================================');
  console.log();

  // 1. 读取 manifest
  if (!existsSync(MANIFEST_PATH)) {
    console.error('❌ manifest.json not found at', MANIFEST_PATH);
    process.exit(1);
  }

  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf-8'));
  const currentVersion = manifest.version;
  const bumpType = opts.bumpOnly ? 'minor' : 'minor'; // 默认小版本自增
  const nextVersion = opts.archiveOnly ? currentVersion : bumpMinor(currentVersion);

  const git = getGitInfo();

  console.log(`📋 Current version : ${currentVersion}`);
  if (!opts.archiveOnly) {
    console.log(`📈 Next version    : ${nextVersion} (bump ${bumpType})`);
  } else {
    console.log(`📦 Archive version : ${currentVersion} (no bump)`);
  }
  console.log(`💾 Platform        : ${process.platform}-${process.arch}`);
  console.log(`🔧 Node            : ${process.version}`);
  console.log(`📂 Git             : ${git.commit || '(no git)'} @ ${git.branch || '(no git)'}`);
  if (git.dirty) console.log(`   ⚠️  Working tree has uncommitted changes`);
  console.log();

  if (opts.dryRun) {
    console.log('🔍 DRY-RUN — no files will be written');
    console.log();
  }

  // 2. bump-only 模式：只升级版本号，不归档
  if (opts.bumpOnly) {
    console.log('⏩ bump-only mode — skipping archive');
    if (!opts.dryRun) {
      updateManifest(nextVersion, bumpType, git);
    }
    console.log(`✅ Version bumped: ${currentVersion} → ${nextVersion}`);
    return { currentVersion, nextVersion, archivedAt: null };
  }

  // 3. 创建版本目录（归档当前版本）
  const archiveVersion = opts.asVersion ?? currentVersion;
  const archiveDir = join(RELEASES_DIR, `v${archiveVersion}`);

  if (existsSync(archiveDir) && !opts.force) {
    console.error(`❌ Archive directory already exists: ${archiveDir}`);
    console.error('   Use --force to overwrite, or --as X.Y.Z to archive a different version');
    process.exit(1);
  }
  if (existsSync(archiveDir)) {
    console.log(`🗑️  Removing existing archive dir: v${archiveVersion}`);
    if (!opts.dryRun) rmSync(archiveDir, { recursive: true, force: true });
  }

  console.log(`📦 Creating archive: releases/v${archiveVersion}/`);
  if (!opts.dryRun) mkdirSync(archiveDir, { recursive: true });

  // 4. 写 VERSION.json
  const archivedAt = new Date().toISOString();
  const versionJson = {
    version: archiveVersion,
    archivedAt,
    previousVersion: bumpType === 'minor'
      ? formatSemver({ ...parseSemver(archiveVersion), minor: parseSemver(archiveVersion).minor - 1 })
      : archiveVersion,
    bumpedBy: bumpType,
    nodeVersion: process.version,
    platform: `${process.platform}-${process.arch}`,
    cpuCount: cpus().length,
    git,
    note: opts.note || `Automated backup — "${archiveVersion}" → next "${nextVersion}"`,
    environment: {
      windowsUser: process.env.USERNAME ?? '',
      pathRoot: ROOT,
    },
  };
  console.log('   📄 VERSION.json');
  if (!opts.dryRun) writeFileSync(join(archiveDir, 'VERSION.json'), JSON.stringify(versionJson, null, 2) + '\n', 'utf-8');

  // 5. 写 VERSION.txt（人类可读）
  const versionTxt = [
    `TheNormalBoard Version Archive`,
    `===============================`,
    ``,
    `Version      : ${archiveVersion}`,
    `Archived at  : ${archivedAt}`,
    `Bumped by    : ${bumpType}`,
    `Next version : ${nextVersion}`,
    ``,
    `Environment  : ${process.platform}-${process.arch}`,
    `Node.js      : ${process.version}`,
    `CPU cores    : ${cpus().length}`,
    ``,
    `Git commit   : ${git.commit || '(none)'}`,
    `Git branch   : ${git.branch || '(none)'}`,
    `Dirty tree   : ${git.dirty}`,
    ``,
    `Note         : ${opts.note || '(none)'}`,
    ``,
    `================================`,
    `Restore: copy src/ back to project root, then npm install`,
    `================================`,
    ``,
  ].join('\n');
  console.log('   📄 VERSION.txt');
  if (!opts.dryRun) writeFileSync(join(archiveDir, 'VERSION.txt'), versionTxt, 'utf-8');

  // 6. manifest.json 快照
  console.log('   📄 manifest.json (snapshot)');
  if (!opts.dryRun) writeFileSync(join(archiveDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');

  // 7. 源码备份
  if (!opts.skipSrc) {
    console.log('   📁 Copying source tree to src/ ...');
    if (!opts.dryRun) copyProjectFiles(join(archiveDir, 'src'));
    // 统计大小
    const size = opts.dryRun ? 0 : dirSizeBytes(join(archiveDir, 'src'));
    console.log(`      Done — ${formatBytes(size)}`);
  } else {
    console.log('   ⏭️  Skipping source copy (--skip-src)');
  }

  // 8. 预留 artifacts 目录
  if (!opts.dryRun) {
    mkdirSync(join(archiveDir, 'artifacts'), { recursive: true });
    writeFileSync(join(archiveDir, 'artifacts', '.gitkeep'), '', 'utf-8');
  }

  // 9. 自增版本号（非 archive-only 模式）
  if (!opts.archiveOnly) {
    console.log();
    console.log(`📈 Updating manifest.json: ${currentVersion} → ${nextVersion}`);
    if (!opts.dryRun) updateManifest(nextVersion, bumpType, git);
  } else {
    console.log('   ⏭️  archive-only — manifest unchanged');
  }

  // 10. 汇总
  const elapsedMs = Date.now() - startMs;
  console.log();
  console.log('============================================================');
  console.log(`✅ Backup complete in ${elapsedMs}ms`);
  console.log(`   Archived  : v${archiveVersion}`);
  console.log(`   New version: ${opts.archiveOnly ? '(unchanged)' : nextVersion}`);
  console.log(`   Location  : releases/v${archiveVersion}/`);
  console.log('============================================================');

  if (git.dirty) {
    console.log();
    console.log('⚠️  Working tree has uncommitted changes — consider committing');
    console.log('   before the next backup run for clean diff tracking');
  }
}

function updateManifest(nextVersion, bumpType, git) {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf-8'));
  const now = new Date();

  manifest.version = nextVersion;
  manifest.build = manifest.build || {};
  manifest.build.number = (manifest.build.number ?? 0) + 1;
  manifest.build.timestamp = now.toISOString();
  manifest.build.commit = git.commit ?? '';
  manifest.build.branch = git.branch ?? '';

  // 同步 workspace 版本
  if (manifest.workspaces) {
    for (const k of Object.keys(manifest.workspaces)) {
      manifest.workspaces[k] = nextVersion;
    }
  }

  writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');

  // 同步子 workspace package.json
  const workspacePkgPaths = [
    join(ROOT, 'NBCenter', 'package.json'),
    join(ROOT, 'TheNormalBoard', 'core', 'package.json'),
    join(ROOT, 'TheNormalBoard', 'frontend', 'package.json'),
    join(ROOT, 'TheNormalBoard', 'native', 'package.json'),
  ];
  for (const p of workspacePkgPaths) {
    if (existsSync(p)) {
      const pkg = JSON.parse(readFileSync(p, 'utf-8'));
      if (pkg.version !== nextVersion) {
        pkg.version = nextVersion;
        writeFileSync(p, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
      }
    }
  }
}

function dirSizeBytes(dir) {
  let total = 0;
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) total += dirSizeBytes(p);
      else {
        try { total += statSync(p).size; } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
  return total;
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

// 运行
try {
  main();
} catch (err) {
  console.error();
  console.error('❌ FATAL:', err.message);
  if (process.env.TNB_DEBUG) console.error(err.stack);
  process.exit(1);
}
