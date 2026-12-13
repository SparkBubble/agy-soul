#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renameSyncWithRetry } from '../core/atomic-fs.mjs';
import { getDataDir, getPaths, isSameWorkspacePath } from '../core/paths.mjs';
import {
  PLUGIN_NAME,
  RUNTIME_ENTRIES,
  UPDATE_IN_PROGRESS_MARKER,
  removeUpdateInProgressMarker,
  syncDirectoryLockSafe,
  writeUpdateInProgressMarker,
} from '../core/updater.mjs';

export { PLUGIN_NAME, RUNTIME_ENTRIES };

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

export function getDefaultPluginsDir() {
  return path.join(os.homedir(), '.gemini', 'config', 'plugins');
}

export function printHelp(log = console.log) {
  log(`agy-soul 本地插件安装与管理工具（纯拷贝安装模式）

用法:
  node scripts/install.mjs [模式] [选项]

模式 (互斥，默认纯拷贝 --copy):
  --copy                 纯拷贝运行时插件文件到 <pluginsDir>/${PLUGIN_NAME}（默认，可省略）
  --uninstall            仅卸载 <pluginsDir>/${PLUGIN_NAME}（绝不删除用户数据目录）
  --status               查看当前插件安装状态与用户数据目录状态

选项:
  --plugins-dir <path>   指定插件根目录（默认: ~/.gemini/config/plugins）
  --force, -f            允许覆盖或移除非 ${PLUGIN_NAME} 的已有目录/文件
  --help, -h             显示本帮助信息

说明:
  agy-soul 已移除 --link 符号链接模式，统一使用纯拷贝安装以确保自动更新与运行隔离。
  若目标路径存在旧版符号链接，运行纯拷贝安装将自动原子迁移为纯拷贝目录，且绝不触碰源码仓库与用户数据。

示例:
  node scripts/install.mjs
  node scripts/install.mjs --copy --plugins-dir /tmp/test-plugins
  node scripts/install.mjs --status
  node scripts/install.mjs --uninstall`);
}

export function parseArgs(argv) {
  const result = {
    action: null,
    pluginsDir: getDefaultPluginsDir(),
    force: false,
    help: false,
  };

  const setAction = (name) => {
    if (result.action && result.action !== name) {
      throw new Error(`参数冲突：不能同时指定 --${result.action} 与 --${name}`);
    }
    result.action = name;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      result.help = true;
    } else if (arg === '--link') {
      throw new Error(
        `--link 模式已移除：${PLUGIN_NAME} 现仅支持纯拷贝安装（Pure Copy Mode）。` +
          `请使用 \`node scripts/install.mjs\` 或 \`node scripts/install.mjs --copy\`。`,
      );
    } else if (arg === '--copy') {
      setAction('copy');
    } else if (arg === '--uninstall') {
      setAction('uninstall');
    } else if (arg === '--status') {
      setAction('status');
    } else if (arg === '--force' || arg === '-f') {
      result.force = true;
    } else if (arg === '--plugins-dir') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('--plugins-dir 缺少路径参数');
      }
      result.pluginsDir = path.resolve(next);
      i += 1;
    } else if (arg.startsWith('--plugins-dir=')) {
      const value = arg.slice('--plugins-dir='.length).trim();
      if (!value) {
        throw new Error('--plugins-dir 缺少路径参数');
      }
      result.pluginsDir = path.resolve(value);
    } else {
      throw new Error(`未知参数: ${arg}（使用 --help 查看用法）`);
    }
  }

  if (!result.action) {
    result.action = 'copy';
  }
  return result;
}

const INSTALL_LOCK_ERROR_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

/**
 * Remove a symlink or Windows directory junction without EVER touching its target.
 * On Windows, directory junctions reject `fs.unlinkSync` with `EPERM`/`EISDIR` and
 * require `fs.rmdirSync` instead.
 *
 * @param {string} linkPath
 */
export function removeSymlinkOrJunction(linkPath) {
  try {
    fs.unlinkSync(linkPath);
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EISDIR' || err.code === 'EACCES')) {
      fs.rmdirSync(linkPath);
      return;
    }
    throw err;
  }
}

function moveInstallEntrySafe(srcPath, dstPath, { isSymlink = false } = {}) {
  try {
    renameSyncWithRetry(srcPath, dstPath);
  } catch (err) {
    if (!isSymlink && err && (err.code === 'EXDEV' || INSTALL_LOCK_ERROR_CODES.has(err.code))) {
      fs.cpSync(srcPath, dstPath, { recursive: true, force: true, dereference: true });
      fs.rmSync(srcPath, { recursive: true, force: true });
      return;
    }
    throw err;
  }
}

function safeLstat(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function readPluginManifest(dirPath) {
  try {
    const manifestPath = path.join(dirPath, 'plugin.json');
    if (!fs.existsSync(manifestPath)) return null;
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function isAgySoulPluginDir(dirPath) {
  const parsed = readPluginManifest(dirPath);
  return Boolean(parsed && parsed.name === PLUGIN_NAME);
}

export function inspectInstall(targetPath, { repoRoot = REPO_ROOT } = {}) {
  const resolvedRepoRoot = path.resolve(repoRoot);
  const st = safeLstat(targetPath);
  if (!st) {
    return {
      state: 'not-installed',
      targetPath,
      version: null,
      linkTarget: null,
      resolvedTarget: null,
      pointsToRepo: false,
      isGitRepo: false,
    };
  }
  if (st.isSymbolicLink()) {
    const linkTarget = fs.readlinkSync(targetPath);
    const resolvedTarget = path.resolve(path.dirname(targetPath), linkTarget);
    const exists = fs.existsSync(targetPath);
    let pointsToRepo = isSameWorkspacePath(resolvedTarget, resolvedRepoRoot);
    if (!pointsToRepo && exists) {
      try {
        pointsToRepo = isSameWorkspacePath(fs.realpathSync(targetPath), fs.realpathSync(resolvedRepoRoot));
      } catch {
        pointsToRepo = false;
      }
    }
    const manifest = exists ? readPluginManifest(targetPath) : null;
    return {
      state: exists ? 'symlink' : 'broken-symlink',
      targetPath,
      version: manifest?.version || null,
      linkTarget,
      resolvedTarget,
      pointsToRepo,
      isGitRepo: false,
    };
  }
  if (st.isDirectory()) {
    const manifest = readPluginManifest(targetPath);
    const isPlugin = Boolean(manifest && manifest.name === PLUGIN_NAME);
    return {
      state: isPlugin ? 'copy' : 'unrelated-dir',
      targetPath,
      version: isPlugin ? manifest?.version || null : null,
      linkTarget: null,
      resolvedTarget: targetPath,
      pointsToRepo: false,
      isGitRepo: fs.existsSync(path.join(targetPath, '.git')),
    };
  }
  return {
    state: 'unrelated-file',
    targetPath,
    version: null,
    linkTarget: null,
    resolvedTarget: targetPath,
    pointsToRepo: false,
    isGitRepo: false,
  };
}

function countMarkdownFiles(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) return 0;
    return fs.readdirSync(dirPath).filter((name) => name.endsWith('.md')).length;
  } catch {
    return 0;
  }
}

function assertSafeTargetPath(targetPath, { sourceDir = REPO_ROOT, dataDir = getDataDir() } = {}) {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedSource = path.resolve(sourceDir);
  if (isSameWorkspacePath(resolvedTarget, resolvedSource)) {
    throw new Error(`安全保护：目标路径与插件源码仓库相同（${resolvedSource}），拒绝修改。`);
  }
  const resolvedData = path.resolve(dataDir);
  if (isSameWorkspacePath(resolvedTarget, resolvedData)) {
    throw new Error(`安全保护：目标路径与用户数据目录相同（${resolvedData}），拒绝修改。`);
  }
  const relFromData = path.relative(resolvedData, resolvedTarget);
  if (relFromData && !relFromData.startsWith('..') && !path.isAbsolute(relFromData)) {
    throw new Error(`安全保护：目标路径位于用户数据目录内（${resolvedData}），拒绝修改。`);
  }
}

/**
 * Pure-copy installer helper using atomic staging & swap (with backup/rollback).
 * Cleanly migrates legacy symlinks without modifying their targets and NEVER touches user data.
 *
 * @param {object} [options]
 */
export function installCopy({
  sourceDir = REPO_ROOT,
  pluginsDir = getDefaultPluginsDir(),
  targetPath = '',
  force = false,
  entries = RUNTIME_ENTRIES,
  dataDir = undefined,
  env = process.env,
  logger = console.log,
} = {}) {
  const resolvedSource = path.resolve(sourceDir);
  const resolvedTarget = targetPath ? path.resolve(targetPath) : path.join(path.resolve(pluginsDir), PLUGIN_NAME);
  const resolvedDataDir = getDataDir({ dataDir, env });

  assertSafeTargetPath(resolvedTarget, { sourceDir: resolvedSource, dataDir: resolvedDataDir });

  const manifestSrc = path.join(resolvedSource, 'plugin.json');
  if (!fs.existsSync(manifestSrc)) {
    throw new Error(`插件源码缺少 plugin.json: ${manifestSrc}`);
  }
  const srcManifest = readPluginManifest(resolvedSource);
  if (!srcManifest || srcManifest.name !== PLUGIN_NAME) {
    throw new Error(`插件源码 plugin.json 无效（期望 name="${PLUGIN_NAME}"）: ${manifestSrc}`);
  }

  const targetParentDir = path.dirname(resolvedTarget);
  fs.mkdirSync(targetParentDir, { recursive: true });

  const info = inspectInstall(resolvedTarget, { repoRoot: resolvedSource });
  if (info.state === 'unrelated-dir' || info.state === 'unrelated-file') {
    if (!force) {
      throw new Error(
        `目标路径已存在非 ${PLUGIN_NAME} 条目 (${info.state}): ${resolvedTarget}\n` +
          `为防止误删无关内容，已取消操作；如确认覆盖请追加 --force。`,
      );
    }
  }
  if (info.state === 'copy' && info.isGitRepo && !force) {
    throw new Error(
      `安全保护：目标路径包含 .git 仓库（${resolvedTarget}），拒绝覆盖开发目录；如确需覆盖请追加 --force。`,
    );
  }

  const unique = `${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const copied = [];
  const skipped = [];
  const migratedFromSymlink = info.state === 'symlink' || info.state === 'broken-symlink';
  const useInPlaceDirSync = info.state === 'copy' || info.state === 'unrelated-dir';
  const updatesDir = path.join(resolvedDataDir, 'updates');

  if (useInPlaceDirSync) {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `${PLUGIN_NAME}-install-`));
    const stageDir = path.join(workDir, 'stage');
    const backupDir = path.join(workDir, 'backup');
    let syncStarted = false;
    let markerWritten = false;
    let rollbackFailed = false;

    try {
      fs.mkdirSync(stageDir, { recursive: true });
      fs.mkdirSync(backupDir, { recursive: true });
      for (const rel of entries) {
        const src = path.join(resolvedSource, rel);
        if (!fs.existsSync(src)) {
          skipped.push(rel);
          continue;
        }
        const dest = path.join(stageDir, rel);
        fs.cpSync(src, dest, { recursive: true, dereference: true });
        copied.push(rel);
      }

      if (!isAgySoulPluginDir(stageDir)) {
        throw new Error(`暂存目录校验失败：缺少有效的 ${PLUGIN_NAME} plugin.json`);
      }

      fs.cpSync(resolvedTarget, backupDir, {
        recursive: true,
        dereference: true,
        filter: (srcPath) => {
          const base = path.basename(srcPath);
          return base !== UPDATE_IN_PROGRESS_MARKER && !/\.old\.\d{10,}(?:\.\d+)?$/.test(base);
        },
      });
      markerWritten = writeUpdateInProgressMarker(resolvedTarget, {
        source: 'install.mjs',
        version: srcManifest.version || null,
      });
      syncStarted = true;
      syncDirectoryLockSafe({
        sourceDir: stageDir,
        targetDir: resolvedTarget,
        updatesDir,
      });
    } catch (err) {
      if (syncStarted && fs.existsSync(backupDir)) {
        try {
          syncDirectoryLockSafe({
            sourceDir: backupDir,
            targetDir: resolvedTarget,
            updatesDir,
          });
        } catch {
          rollbackFailed = true;
          /* preserve original error */
        }
      }
      throw err;
    } finally {
      if (markerWritten && !rollbackFailed) {
        removeUpdateInProgressMarker(resolvedTarget);
      }
      try {
        fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch {
        /* ignore */
      }
    }
  } else {
    const stageDir = path.join(targetParentDir, `.${PLUGIN_NAME}.staging-${unique}`);
    const backupPath = path.join(targetParentDir, `.${PLUGIN_NAME}.backup-${unique}`);
    let movedExistingToBackup = false;

    try {
      fs.mkdirSync(stageDir, { recursive: true });
      for (const rel of entries) {
        const src = path.join(resolvedSource, rel);
        if (!fs.existsSync(src)) {
          skipped.push(rel);
          continue;
        }
        const dest = path.join(stageDir, rel);
        fs.cpSync(src, dest, { recursive: true, dereference: true });
        copied.push(rel);
      }

      if (!isAgySoulPluginDir(stageDir)) {
        throw new Error(`暂存目录校验失败：缺少有效的 ${PLUGIN_NAME} plugin.json`);
      }

      if (info.state !== 'not-installed') {
        moveInstallEntrySafe(resolvedTarget, backupPath, { isSymlink: migratedFromSymlink });
        movedExistingToBackup = true;
      }

      moveInstallEntrySafe(stageDir, resolvedTarget);
    } catch (err) {
      if (movedExistingToBackup && safeLstat(backupPath) && !safeLstat(resolvedTarget)) {
        try {
          moveInstallEntrySafe(backupPath, resolvedTarget, { isSymlink: migratedFromSymlink });
        } catch {
          /* preserve original error */
        }
      }
      try {
        fs.rmSync(stageDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch {
        /* ignore */
      }
      throw err;
    }

    // Clean up previous installation backup after atomic swap succeeded
    if (movedExistingToBackup) {
      try {
        if (migratedFromSymlink) {
          // Explicitly remove the moved symlink/junction entry so its target is NEVER touched
          removeSymlinkOrJunction(backupPath);
        } else {
          fs.rmSync(backupPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        }
      } catch {
        /* non-fatal cleanup warning */
      }
    }
  }

  const result = {
    ok: true,
    action: 'copy',
    targetPath: resolvedTarget,
    sourceDir: resolvedSource,
    version: srcManifest.version || null,
    copied,
    skipped,
    previousState: info.state,
    migratedFromSymlink,
    dataDir: resolvedDataDir,
  };

  if (typeof logger === 'function') {
    if (migratedFromSymlink) {
      logger(`[agy-soul] 已从旧版符号链接原子迁移为纯拷贝安装（源码仓库与用户数据未受影响）:`);
    } else {
      logger(`[agy-soul] 已完成纯拷贝安装:`);
    }
    logger(`  安装路径: ${resolvedTarget}`);
    if (result.version) {
      logger(`  插件版本: v${result.version}`);
    }
    logger(`  已拷贝项: ${copied.join(', ')}`);
    if (skipped.length > 0) {
      logger(`  跳过未就绪项: ${skipped.join(', ')}`);
    }
    logger(`  用户数据: ${resolvedDataDir}`);
    logger(`  校验命令: agy plugin validate "${resolvedTarget}" --strict --json`);
  }

  return result;
}

export function uninstallPlugin({
  pluginsDir = getDefaultPluginsDir(),
  targetPath = '',
  force = false,
  sourceDir = REPO_ROOT,
  dataDir = undefined,
  env = process.env,
  logger = console.log,
} = {}) {
  const resolvedTarget = targetPath ? path.resolve(targetPath) : path.join(path.resolve(pluginsDir), PLUGIN_NAME);
  const resolvedDataDir = getDataDir({ dataDir, env });
  assertSafeTargetPath(resolvedTarget, { sourceDir, dataDir: resolvedDataDir });

  const info = inspectInstall(resolvedTarget, { repoRoot: sourceDir });
  if (info.state === 'not-installed') {
    if (typeof logger === 'function') {
      logger(`[agy-soul] 未在 ${resolvedTarget} 检测到已安装的插件，无需卸载。`);
      logger(`[agy-soul] 用户数据目录保持原样、绝未触碰: ${resolvedDataDir}`);
    }
    return { ok: true, removed: false, previousState: info.state, targetPath: resolvedTarget, dataDir: resolvedDataDir };
  }

  if (info.state === 'symlink' || info.state === 'broken-symlink') {
    removeSymlinkOrJunction(resolvedTarget);
    if (typeof logger === 'function') {
      logger(`[agy-soul] 已移除旧版插件符号链接: ${resolvedTarget}`);
    }
  } else if (info.state === 'copy' || force) {
    fs.rmSync(resolvedTarget, { recursive: true, force: true });
    if (typeof logger === 'function') {
      logger(`[agy-soul] 已移除插件目录: ${resolvedTarget}`);
    }
  } else {
    throw new Error(
      `目标路径不是已识别的 ${PLUGIN_NAME} 插件目录 (${info.state}): ${resolvedTarget}\n` +
        `为防止误删无关内容，已拒绝删除；如确认移除请追加 --force。`,
    );
  }

  if (typeof logger === 'function') {
    logger(`[agy-soul] 你的个人数据（角色卡、用户卡、关系备注与记忆）完整保留，未被删除: ${resolvedDataDir}`);
  }
  return { ok: true, removed: true, previousState: info.state, targetPath: resolvedTarget, dataDir: resolvedDataDir };
}

export function getInstallStatus({
  pluginsDir = getDefaultPluginsDir(),
  targetPath = '',
  sourceDir = REPO_ROOT,
  dataDir = undefined,
  env = process.env,
} = {}) {
  const resolvedTarget = targetPath ? path.resolve(targetPath) : path.join(path.resolve(pluginsDir), PLUGIN_NAME);
  const info = inspectInstall(resolvedTarget, { repoRoot: sourceDir });
  const paths = getPaths({ dataDir, env });
  const dataExists = fs.existsSync(paths.dataDir);
  const envOverride = Boolean(env?.AGY_SOUL_DATA_DIR && String(env.AGY_SOUL_DATA_DIR).trim());

  return {
    sourceDir: path.resolve(sourceDir),
    install: info,
    dataDir: paths.dataDir,
    dataExists,
    envOverride,
    counts: dataExists
      ? {
          characters: countMarkdownFiles(paths.charactersDir),
          users: countMarkdownFiles(paths.usersDir),
          pairs: countMarkdownFiles(paths.pairsDir),
        }
      : { characters: 0, users: 0, pairs: 0 },
  };
}

export function runStatus(targetPath, { logger = console.log, env = process.env, dataDir = undefined } = {}) {
  const status = getInstallStatus({ targetPath, env, dataDir });
  const { install: info } = status;

  if (typeof logger === 'function') {
    logger(`[agy-soul] 安装状态报告`);
    logger(`  源码目录: ${status.sourceDir}`);
    logger(`  安装路径: ${info.targetPath}`);
    logger(`  安装状态: ${info.state}${info.version ? ` (v${info.version})` : ''}`);
    if (info.linkTarget !== null) {
      logger(
        `  链接目标: ${info.linkTarget} -> ${info.resolvedTarget}${info.pointsToRepo ? ' (当前仓库)' : ''}`,
      );
      logger(`  迁移提示: 检测到旧版符号链接安装，建议运行 \`node scripts/install.mjs\` 迁移为纯拷贝安装以启用自动更新。`);
    }
    logger(`  用户数据目录: ${status.dataDir}${status.envOverride ? ' (来自 AGY_SOUL_DATA_DIR)' : ''}`);
    if (status.dataExists) {
      logger(
        `  数据目录状态: 已存在（角色卡 ${status.counts.characters} 张，用户卡 ${status.counts.users} 张，关系备注 ${status.counts.pairs} 份）`,
      );
    } else {
      logger(`  数据目录状态: 尚未初始化（首次打开 Soul Studio 或触发 Hook 时自动创建干净的零预置空库，可在 Soul Market 领养或新建卡片）`);
    }
    const validateTarget = info.state === 'symlink' || info.state === 'copy' ? info.targetPath : status.sourceDir;
    logger(`  校验建议: agy plugin validate "${validateTarget}" --strict --json`);
  }

  return status;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    printHelp();
    return { action: 'help' };
  }

  const targetPath = path.join(opts.pluginsDir, PLUGIN_NAME);
  if (opts.action === 'copy') {
    return installCopy({ targetPath, force: opts.force });
  }
  if (opts.action === 'uninstall') {
    return uninstallPlugin({ targetPath, force: opts.force });
  }
  if (opts.action === 'status') {
    return runStatus(targetPath);
  }
  throw new Error(`未知操作模式: ${opts.action}`);
}

const isDirectExecution = (() => {
  if (!process.argv[1]) return false;
  try {
    return isSameWorkspacePath(fs.realpathSync(path.resolve(process.argv[1])), fs.realpathSync(fileURLToPath(import.meta.url)));
  } catch {
    return isSameWorkspacePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url));
  }
})();

if (isDirectExecution) {
  try {
    main();
  } catch (err) {
    console.error(`[agy-soul] 错误: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
