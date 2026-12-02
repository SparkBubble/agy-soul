import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Synchronously ensure a directory exists (mkdir -p).
 *
 * @param {string} dir
 * @returns {string}
 */
export function ensureDirSync(dir) {
  const resolved = path.resolve(dir);
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

/**
 * Verify that targetPath resolves inside (or equal to) rootDir.
 * Blocks path traversal such as `../` or prefix tricks like `/root-other`.
 *
 * @param {string} rootDir
 * @param {string} targetPath
 * @returns {string} The resolved targetPath
 */
export function assertPathInside(rootDir, targetPath) {
  if (typeof rootDir !== 'string' || !rootDir || typeof targetPath !== 'string' || !targetPath) {
    throw new Error('assertPathInside requires non-empty rootDir and targetPath');
  }
  if (targetPath.includes('\0')) {
    throw new Error('Path contains null byte');
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    const err = new Error(`Path escapes root directory: ${resolvedTarget} is outside ${resolvedRoot}`);
    err.code = 'EACCES';
    throw err;
  }
  return resolvedTarget;
}

const WINDOWS_TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRY_DELAYS_MS = [10, 20, 40, 80];
const SLEEP_BUFFER = typeof SharedArrayBuffer === 'function' ? new Int32Array(new SharedArrayBuffer(4)) : null;

function sleepSyncMs(ms) {
  if (SLEEP_BUFFER && typeof Atomics?.wait === 'function') {
    try {
      Atomics.wait(SLEEP_BUFFER, 0, 0, ms);
      return;
    } catch {
      // Fallback below
    }
  }
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Bounded short fallback spin
  }
}

/**
 * Rename `srcPath` -> `dstPath` with bounded synchronous retry on transient
 * Windows file-lock errors (`EPERM` / `EBUSY` / `EACCES`).
 *
 * @param {string} srcPath
 * @param {string} dstPath
 */
export function renameSyncWithRetry(srcPath, dstPath) {
  let lastErr = null;
  for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      fs.renameSync(srcPath, dstPath);
      return;
    } catch (err) {
      lastErr = err;
      const retryable = Boolean(err && WINDOWS_TRANSIENT_RENAME_CODES.has(err.code));
      if (!retryable || attempt === RENAME_RETRY_DELAYS_MS.length) {
        throw err;
      }
      sleepSyncMs(RENAME_RETRY_DELAYS_MS[attempt]);
    }
  }
  if (lastErr) throw lastErr;
}

/**
 * Atomically write a file by writing to a unique same-directory temp file
 * and renaming it into place. Cleans up the temp file on failure.
 *
 * @param {string} filePath
 * @param {string | Buffer | Uint8Array} content
 */
export function atomicWriteFileSync(filePath, content) {
  const target = path.resolve(filePath);
  const dir = path.dirname(target);
  ensureDirSync(dir);

  const unique = `${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, `.${path.basename(target)}.${unique}.tmp`);

  try {
    if (typeof content === 'string') {
      fs.writeFileSync(tmpPath, content, 'utf8');
    } else {
      fs.writeFileSync(tmpPath, content);
    }
    renameSyncWithRetry(tmpPath, target);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup errors so the original error propagates cleanly.
    }
    throw err;
  }
}

/**
 * Atomically serialize and write a JSON file with trailing newline.
 *
 * @param {string} filePath
 * @param {unknown} obj
 */
export function atomicWriteJsonSync(filePath, obj) {
  const content = `${JSON.stringify(obj, null, 2)}\n`;
  atomicWriteFileSync(filePath, content);
}

/**
 * Atomically serialize, fsync, and rename a JSON file for crash-recovery journals.
 *
 * @param {string} filePath
 * @param {unknown} obj
 */
export function atomicWriteJsonFsyncSync(filePath, obj) {
  const target = path.resolve(filePath);
  const dir = path.dirname(target);
  ensureDirSync(dir);

  const unique = `${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, `.${path.basename(target)}.${unique}.tmp`);
  const content = `${JSON.stringify(obj, null, 2)}\n`;

  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'w');
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    renameSyncWithRetry(tmpPath, target);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors
      }
    }
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup errors so the original error propagates cleanly.
    }
    throw err;
  }
}

/**
 * Fail-open UTF-8 file read. Returns fallback on ENOENT or any read error.
 *
 * @template T
 * @param {string} filePath
 * @param {T} [fallback=null]
 * @returns {string | T}
 */
export function safeReadTextSync(filePath, fallback = null) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return fallback;
  }
}

/**
 * Fail-open JSON file read. Returns fallback on ENOENT, empty file, or malformed JSON.
 *
 * @template T
 * @param {string} filePath
 * @param {T} [fallback=null]
 * @returns {any | T}
 */
export function safeReadJsonSync(filePath, fallback = null) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw || !raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
