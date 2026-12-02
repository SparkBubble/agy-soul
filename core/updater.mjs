/**
 * Zero-dependency upstream update checker & atomic auto-updater for agy-soul.
 *
 * Security & reliability invariants:
 * - Zero npm dependencies (Node.js built-ins only).
 * - Never touches user data (~/.gemini/config/agy-soul).
 * - Refuses to overwrite a Git development working tree (.git -> ERR_DEV_GIT_REPO)
 *   or legacy symlink install (ERR_SYMLINK_INSTALL).
 * - Never accepts client-supplied download URLs; strictly validates HTTPS +
 *   GitHub host allowlist on initial request and every manual redirect hop.
 * - Enforces request/download timeouts, download size cap, gzip magic bytes,
 *   optional SHA-256 verification, and no-shell `tar` archive inspection & extraction.
 * - Stages & validates plugin.json (name === 'agy-soul') and REQUIRED_RUNTIME_ENTRIES
 *   before backing up and performing Windows lock-safe in-place sync of runtime entries
 *   (never renaming/deleting live directories like `sidecars/soul_studio`), with full
 *   lock-safe rollback, crash-recovery journal, and retired `.old.<ts>` boot sweep.
 */

import { execFile as execFileCallback } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  atomicWriteJsonFsyncSync,
  atomicWriteJsonSync,
  renameSyncWithRetry,
  safeReadJsonSync,
} from './atomic-fs.mjs';

const defaultExecFileAsync = promisify(execFileCallback);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PLUGIN_ROOT = path.resolve(__dirname, '..');

export const PLUGIN_NAME = 'agy-soul';
export const DEFAULT_REPO = 'SparkBubble/agy-soul';
export const DEFAULT_REPO_URL = `https://github.com/${DEFAULT_REPO}`;
export const DEFAULT_API_BASE = 'https://api.github.com';
export const DEFAULT_WEB_BASE = 'https://github.com';

export const UPDATE_CHECK_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const UPDATE_REQUEST_TIMEOUT_MS = 5_000; // 5 seconds
export const UPDATE_DOWNLOAD_TIMEOUT_MS = 60_000; // 60 seconds
export const UPDATE_EXTRACT_TIMEOUT_MS = 30_000; // 30 seconds
export const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_SHA256_BYTES = 4096; // 4 KiB
export const MAX_REDIRECT_HOPS = 5;
export const MAX_ARCHIVE_ENTRIES = 5000;

const MAX_RELEASE_NOTES_CHARS = 8000;
const MIN_RATELIMIT_BACKOFF_MS = 60 * 1000;
const DEFAULT_RATELIMIT_BACKOFF_MS = 5 * 60 * 1000;
const MAX_RATELIMIT_BACKOFF_MS = 60 * 60 * 1000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const LOCK_ERROR_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);
const RETIRED_FILE_RE = /\.old\.\d{10,}(?:\.\d+)?$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const SAFE_TAG_RE = /^[A-Za-z0-9._-]{1,128}$/;
const FILE_RETRY_DELAYS_MS = [15, 35, 75];
const SLEEP_BUFFER = typeof SharedArrayBuffer === 'function' ? new Int32Array(new SharedArrayBuffer(4)) : null;

export const RUNTIME_ENTRIES = Object.freeze([
  'plugin.json',
  'hooks.json',
  'assets',
  'core',
  'hooks',
  'sidecars',
  'skills',
  'scripts',
  'README.md',
  'README.zh-CN.md',
  'LICENSE',
]);

export const REQUIRED_RUNTIME_ENTRIES = Object.freeze([
  'plugin.json',
  'hooks.json',
  'assets',
  'core',
  'hooks',
  'sidecars',
  'skills',
  'scripts',
]);

export const ALLOWED_DOWNLOAD_HOSTS = Object.freeze([
  'api.github.com',
  'github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

export const MANAGED_SIDECAR_ENV_VARS = Object.freeze([
  'ANTIGRAVITY_SIDECAR_WEB_PORT',
  'ANTIGRAVITY_SIDECAR_PORT',
  'ANTIGRAVITY_EXECUTABLE_DATA_DIR',
  'ANTIGRAVITY_SIDECAR_UI_TOKEN',
  'ANTIGRAVITY_SIDECAR_AUTH_TOKEN',
  'ANTIGRAVITY_SIDECAR_WEB_TOKEN',
  'ANTIGRAVITY_WEB_PORT',
  'ANTIGRAVITY_PORT',
  'ANTIGRAVITY_UI_TOKEN',
  'ANTIGRAVITY_AUTH_TOKEN',
  'ANTIGRAVITY_WEB_TOKEN',
]);

function makeUpdaterError(code, message, statusCode = 400) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

/**
 * Parse a SemVer 2.0.0 string (optional leading `v`).
 *
 * @param {unknown} raw
 * @returns {{ major: number, minor: number, patch: number, prerelease: string[], build: string, version: string } | null}
 */
export function parseSemver(raw) {
  if (raw === null || raw === undefined) return null;
  const clean = String(raw).trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(clean);
  if (!m) return null;
  const prerelease = m[4] ? m[4].split('.') : [];
  if (prerelease.some((id) => id.length === 0)) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  return {
    major,
    minor,
    patch,
    prerelease,
    build: m[5] || '',
    version: `${major}.${minor}.${patch}${m[4] ? `-${m[4]}` : ''}`,
  };
}

/**
 * Compare two SemVer strings. Returns -1, 0, or 1.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {-1 | 0 | 1}
 */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) {
    const cmp = String(a || '').localeCompare(String(b || ''));
    return cmp < 0 ? -1 : cmp > 0 ? 1 : 0;
  }
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa.prerelease[i];
    const y = pb.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x) ? Number(x) : null;
    const ny = /^\d+$/.test(y) ? Number(y) : null;
    if (nx !== null && ny !== null) {
      if (nx !== ny) return nx < ny ? -1 : 1;
    } else if (nx !== null) {
      return -1;
    } else if (ny !== null) {
      return 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Return true if candidate is a valid SemVer strictly greater than current.
 *
 * @param {unknown} candidate
 * @param {unknown} current
 * @returns {boolean}
 */
export function isNewerVersion(candidate, current) {
  if (!parseSemver(candidate)) return false;
  if (!current) return true;
  if (!parseSemver(current)) return false;
  return compareSemver(candidate, current) > 0;
}

/**
 * Parse a GitHub repository identifier or URL into `{ owner, repo, slug, url }`.
 * Accepts `owner/repo`, `https://github.com/owner/repo(.git)`, `git+https://...`,
 * `git@github.com:owner/repo.git`, or `{ url: '...' }`.
 *
 * @param {unknown} input
 * @returns {{ owner: string, repo: string, slug: string, url: string } | null}
 */
export function parseGitHubRepo(input) {
  if (!input) return null;
  let raw = '';
  if (typeof input === 'string') {
    raw = input.trim();
  } else if (typeof input === 'object' && typeof input.url === 'string') {
    raw = input.url.trim();
  } else {
    return null;
  }
  if (!raw) return null;

  raw = raw.replace(/^git\+/i, '').trim();

  // Shorthand: owner/repo
  const shortMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(raw);
  if (shortMatch) {
    const owner = shortMatch[1];
    const repo = shortMatch[2];
    if (owner === '.' || owner === '..' || repo === '.' || repo === '..') return null;
    return {
      owner,
      repo,
      slug: `${owner}/${repo}`,
      url: `https://github.com/${owner}/${repo}`,
    };
  }

  // SSH form: git@github.com:owner/repo(.git)
  const sshMatch = /^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i.exec(raw);
  if (sshMatch) {
    const owner = sshMatch[1];
    const repo = sshMatch[2];
    return {
      owner,
      repo,
      slug: `${owner}/${repo}`,
      url: `https://github.com/${owner}/${repo}`,
    };
  }

  // HTTPS / HTTP GitHub URL
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
    if (owner === '.' || owner === '..' || repo === '.' || repo === '..') return null;
    return {
      owner,
      repo,
      slug: `${owner}/${repo}`,
      url: `https://github.com/${owner}/${repo}`,
    };
  } catch {
    return null;
  }
}

/**
 * Inspect whether `pluginRoot` is a safe pure-copy installation or a protected
 * Git development checkout / legacy symlink.
 *
 * @param {string} pluginRoot
 */
export function inspectInstallMode(pluginRoot) {
  const absRoot = pluginRoot ? path.resolve(String(pluginRoot)) : '';
  if (!absRoot) {
    return {
      pluginRoot: '',
      installMode: 'missing',
      isGitRepo: false,
      isSymlink: false,
      canAutoUpdate: false,
      code: 'ERR_PLUGIN_ROOT_MISSING',
      reason: 'Plugin root path is not configured.',
    };
  }

  let st;
  try {
    st = fs.lstatSync(absRoot);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return {
        pluginRoot: absRoot,
        installMode: 'missing',
        isGitRepo: false,
        isSymlink: false,
        canAutoUpdate: false,
        code: 'ERR_PLUGIN_ROOT_MISSING',
        reason: `Plugin root directory does not exist: ${absRoot}`,
      };
    }
    throw err;
  }

  if (st.isSymbolicLink()) {
    return {
      pluginRoot: absRoot,
      installMode: 'symlink',
      isGitRepo: false,
      isSymlink: true,
      canAutoUpdate: false,
      code: 'ERR_SYMLINK_INSTALL',
      reason:
        'Plugin is installed via a legacy symlink; migrate to pure copy mode (`node scripts/install.mjs`) to enable auto-updates.',
    };
  }

  if (!st.isDirectory()) {
    return {
      pluginRoot: absRoot,
      installMode: 'invalid',
      isGitRepo: false,
      isSymlink: false,
      canAutoUpdate: false,
      code: 'ERR_INVALID_PLUGIN_ROOT',
      reason: `Plugin root is not a directory: ${absRoot}`,
    };
  }

  if (fs.existsSync(path.join(absRoot, '.git'))) {
    return {
      pluginRoot: absRoot,
      installMode: 'git',
      isGitRepo: true,
      isSymlink: false,
      canAutoUpdate: false,
      code: 'ERR_DEV_GIT_REPO',
      reason:
        'Plugin root is a Git development working tree (.git detected); update via `git pull` instead of auto-updating.',
    };
  }

  return {
    pluginRoot: absRoot,
    installMode: 'copy',
    isGitRepo: false,
    isSymlink: false,
    canAutoUpdate: true,
    code: '',
    reason: '',
  };
}

/**
 * Detect whether the current process is running under the Antigravity managed
 * sidecar supervisor (which restarts the sidecar on exit).
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {boolean | undefined} [explicitOverride]
 * @returns {boolean}
 */
export function isManagedSidecar(env = process.env, explicitOverride = undefined) {
  if (typeof explicitOverride === 'boolean') return explicitOverride;
  if (!env || typeof env !== 'object') return false;
  for (const key of MANAGED_SIDECAR_ENV_VARS) {
    const val = env[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return true;
    }
  }
  return false;
}

function truncateText(raw, maxLen = MAX_RELEASE_NOTES_CHARS) {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen).trimEnd()}\n...`;
}

function parseSha256Text(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const m = /\b([0-9a-fA-F]{64})\b/.exec(text);
  return m ? m[1].toLowerCase() : '';
}

function isRateLimitResponse(res, bodyText = '') {
  const status = Number(res?.status || 0);
  if (status === 429) return true;
  if (status !== 403) return false;
  const remaining = res?.headers?.get?.('x-ratelimit-remaining');
  const retryAfter = res?.headers?.get?.('retry-after');
  if (remaining === '0' || Boolean(retryAfter)) return true;
  const trimmed = String(bodyText || '').trim();
  if (!trimmed) return true;
  return /rate\s*limit|secondary rate|abuse detection/i.test(trimmed);
}

function computeRateLimitResetMs(res, nowMs) {
  const retryAfterRaw = res?.headers?.get?.('retry-after');
  if (retryAfterRaw) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(
        nowMs + MAX_RATELIMIT_BACKOFF_MS,
        Math.max(nowMs + MIN_RATELIMIT_BACKOFF_MS, nowMs + secs * 1000),
      );
    }
  }
  const resetEpochRaw = res?.headers?.get?.('x-ratelimit-reset');
  if (resetEpochRaw) {
    const resetEpochSec = Number(resetEpochRaw);
    if (Number.isFinite(resetEpochSec) && resetEpochSec > 0) {
      const target = resetEpochSec * 1000;
      if (target > nowMs) {
        return Math.min(
          nowMs + MAX_RATELIMIT_BACKOFF_MS,
          Math.max(nowMs + MIN_RATELIMIT_BACKOFF_MS, target),
        );
      }
    }
  }
  return nowMs + DEFAULT_RATELIMIT_BACKOFF_MS;
}

async function runExecFile(execFileImpl, file, args, options) {
  if (execFileImpl === defaultExecFileAsync) {
    return defaultExecFileAsync(file, args, options);
  }
  if (typeof execFileImpl !== 'function') {
    throw makeUpdaterError('ERR_EXTRACT_FAILED', 'Invalid execFileImpl provided', 500);
  }
  // Support both promisified (file, args, opts) and callback-style (file, args, opts, cb)
  if (execFileImpl.length >= 4) {
    return new Promise((resolvePromise, rejectPromise) => {
      execFileImpl(file, args, options, (err, stdout, stderr) => {
        if (err) rejectPromise(err);
        else resolvePromise({ stdout, stderr });
      });
    });
  }
  const result = await execFileImpl(file, args, options);
  if (result && typeof result === 'object' && ('stdout' in result || 'stderr' in result)) {
    return result;
  }
  return { stdout: typeof result === 'string' ? result : '', stderr: '' };
}

async function readResponseBytesBounded(res, { maxBytes, requireGzipMagic = false, urlForError = '' }) {
  const hash = createHash('sha256');
  const chunks = [];
  let totalBytes = 0;

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const magic = [];
    let magicChecked = !requireGzipMagic;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
        if (chunk.length === 0) continue;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            /* ignore */
          }
          throw makeUpdaterError('ERR_DOWNLOAD_TOO_LARGE', `Download exceeds ${maxBytes} bytes limit`, 400);
        }
        if (!magicChecked) {
          for (let i = 0; i < chunk.length && magic.length < 2; i += 1) {
            magic.push(chunk[i]);
          }
          if (magic.length >= 2) {
            if (magic[0] !== 0x1f || magic[1] !== 0x8b) {
              try {
                await reader.cancel();
              } catch {
                /* ignore */
              }
              throw makeUpdaterError(
                'ERR_INVALID_ARCHIVE',
                `Response from ${urlForError} is not a gzip archive`,
                400,
              );
            }
            magicChecked = true;
          }
        }
        hash.update(chunk);
        chunks.push(chunk);
      }
      if (!magicChecked) {
        throw makeUpdaterError(
          'ERR_INVALID_ARCHIVE',
          `Response from ${urlForError} is empty or truncated (< 2 bytes)`,
          400,
        );
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        /* ignore */
      }
    }
    return { buffer: Buffer.concat(chunks), sha256: hash.digest('hex'), bytes: totalBytes };
  }

  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  totalBytes = buf.length;
  if (totalBytes > maxBytes) {
    throw makeUpdaterError('ERR_DOWNLOAD_TOO_LARGE', `Download exceeds ${maxBytes} bytes limit`, 400);
  }
  if (requireGzipMagic && (buf.length < 2 || buf[0] !== 0x1f || buf[1] !== 0x8b)) {
    throw makeUpdaterError('ERR_INVALID_ARCHIVE', `Response from ${urlForError} is not a gzip archive`, 400);
  }
  hash.update(buf);
  return { buffer: buf, sha256: hash.digest('hex'), bytes: totalBytes };
}

function validateTarEntryList(listOutput) {
  const lines = String(listOutput || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw makeUpdaterError('ERR_INVALID_ARCHIVE', 'Tarball archive is empty', 400);
  }
  if (lines.length > MAX_ARCHIVE_ENTRIES) {
    throw makeUpdaterError(
      'ERR_UNSAFE_ARCHIVE',
      `Tarball archive exceeds maximum allowed entry count (${MAX_ARCHIVE_ENTRIES})`,
      400,
    );
  }

  for (const rawEntry of lines) {
    if (rawEntry.includes('\0')) {
      throw makeUpdaterError('ERR_UNSAFE_ARCHIVE', 'Tarball contains null byte in entry path', 400);
    }
    const normalized = rawEntry.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
      throw makeUpdaterError('ERR_UNSAFE_ARCHIVE', `Tarball contains absolute path: ${rawEntry}`, 400);
    }
    const segments = normalized.split('/');
    if (segments.some((seg) => seg === '..')) {
      throw makeUpdaterError('ERR_UNSAFE_ARCHIVE', `Tarball contains path traversal entry: ${rawEntry}`, 400);
    }
  }
  return lines;
}

function assertNoSymlinksInTree(rootDir) {
  const absRoot = path.resolve(rootDir);
  function walk(curDir) {
    for (const name of fs.readdirSync(curDir)) {
      const full = path.join(curDir, name);
      const lst = fs.lstatSync(full);
      if (lst.isSymbolicLink()) {
        throw makeUpdaterError(
          'ERR_UNSAFE_ARCHIVE',
          `Tarball extracted unexpected symlink: ${path.relative(absRoot, full)}`,
          400,
        );
      }
      if (lst.isDirectory()) {
        walk(full);
      }
    }
  }
  walk(absRoot);
}

function locateExtractedPluginRoot(extractDir) {
  if (fs.existsSync(path.join(extractDir, 'plugin.json'))) {
    return extractDir;
  }
  const topEntries = fs
    .readdirSync(extractDir)
    .filter((name) => name !== '.' && name !== '..' && name !== '__MACOSX');
  if (topEntries.length === 1) {
    const candidate = path.join(extractDir, topEntries[0]);
    const st = fs.lstatSync(candidate);
    if (st.isDirectory() && fs.existsSync(path.join(candidate, 'plugin.json'))) {
      return candidate;
    }
  }
  throw makeUpdaterError(
    'ERR_INVALID_BUNDLE',
    'Extracted archive does not contain plugin.json at root or single top-level directory',
    400,
  );
}

function validateStagedPluginRoot(stagedRoot, { expectedVersion = '', currentVersion = '', allowDowngrade = false } = {}) {
  const manifestPath = path.join(stagedRoot, 'plugin.json');
  const manifest = safeReadJsonSync(manifestPath, null);
  if (!manifest || typeof manifest !== 'object') {
    throw makeUpdaterError('ERR_INVALID_BUNDLE', 'Staged plugin.json is missing or malformed JSON', 400);
  }
  if (manifest.name !== PLUGIN_NAME) {
    throw makeUpdaterError(
      'ERR_INVALID_BUNDLE',
      `Staged plugin.json name mismatch: expected "${PLUGIN_NAME}", got "${String(manifest.name || '')}"`,
      400,
    );
  }
  const parsedVersion = parseSemver(manifest.version);
  if (!parsedVersion) {
    throw makeUpdaterError(
      'ERR_INVALID_BUNDLE',
      `Staged plugin.json has invalid semver version: "${String(manifest.version || '')}"`,
      400,
    );
  }
  if (expectedVersion) {
    const expectedSem = parseSemver(expectedVersion);
    if (expectedSem && parsedVersion.version !== expectedSem.version) {
      throw makeUpdaterError(
        'ERR_VERSION_MISMATCH',
        `Staged plugin.json version ${parsedVersion.version} does not match expected version ${expectedSem.version}`,
        409,
      );
    }
  }
  if (!allowDowngrade && currentVersion && parseSemver(currentVersion)) {
    if (compareSemver(parsedVersion.version, currentVersion) < 0) {
      throw makeUpdaterError(
        'ERR_INVALID_BUNDLE',
        `Refusing downgrade from v${currentVersion} to v${parsedVersion.version}`,
        400,
      );
    }
  }

  for (const rel of REQUIRED_RUNTIME_ENTRIES) {
    const full = path.join(stagedRoot, rel);
    if (!fs.existsSync(full)) {
      throw makeUpdaterError(
        'ERR_INVALID_BUNDLE',
        `Staged release is missing required runtime entry: ${rel}`,
        400,
      );
    }
  }

  // Validate hooks.json parses cleanly
  const hooksJson = safeReadJsonSync(path.join(stagedRoot, 'hooks.json'), null);
  if (!hooksJson || typeof hooksJson !== 'object') {
    throw makeUpdaterError('ERR_INVALID_BUNDLE', 'Staged hooks.json is malformed JSON', 400);
  }

  return {
    manifest,
    version: parsedVersion.version,
  };
}

function sleepSyncMs(ms) {
  if (SLEEP_BUFFER && typeof Atomics?.wait === 'function') {
    try {
      Atomics.wait(SLEEP_BUFFER, 0, 0, ms);
      return;
    } catch {
      /* fallback below */
    }
  }
  const end = Date.now() + ms;
  while (Date.now() < end) {
    /* bounded short fallback spin */
  }
}

function readRetiredFilesList(updatesDir) {
  if (!updatesDir) return [];
  const parsed = safeReadJsonSync(path.join(updatesDir, 'retired-files.json'), null);
  return Array.isArray(parsed) ? parsed.filter((p) => typeof p === 'string' && p.trim()) : [];
}

function writeRetiredFilesList(updatesDir, list) {
  if (!updatesDir) return;
  fs.mkdirSync(updatesDir, { recursive: true });
  atomicWriteJsonSync(path.join(updatesDir, 'retired-files.json'), [...new Set(list)]);
}

function recordRetiredFiles(updatesDir, newlyRetired) {
  if (!updatesDir || !Array.isArray(newlyRetired) || newlyRetired.length === 0) return;
  try {
    const prev = readRetiredFilesList(updatesDir);
    writeRetiredFilesList(updatesDir, [...prev, ...newlyRetired]);
  } catch {
    /* non-fatal retired-files metadata write failure */
  }
}

/**
 * Sweep unlocked `*.old.<ts>` retired files recorded during Windows EBUSY/EPERM swaps.
 *
 * @param {string} updatesDir
 * @returns {{ removed: number, remaining: number }}
 */
export function sweepRetiredFiles(updatesDir) {
  if (!updatesDir) return { removed: 0, remaining: 0 };
  const list = readRetiredFilesList(updatesDir);
  if (list.length === 0) return { removed: 0, remaining: 0 };

  const remaining = [];
  let removed = 0;
  for (const oldPath of list) {
    const absOld = path.resolve(oldPath);
    if (!fs.existsSync(absOld)) {
      removed += 1;
      continue;
    }
    try {
      const lst = fs.lstatSync(absOld);
      if (lst.isSymbolicLink() || !lst.isFile() || !RETIRED_FILE_RE.test(absOld)) {
        continue;
      }
      fs.unlinkSync(absOld);
      removed += 1;
    } catch {
      remaining.push(oldPath);
    }
  }
  try {
    writeRetiredFilesList(updatesDir, remaining);
  } catch {
    /* ignore */
  }
  return { removed, remaining: remaining.length };
}

function allocateRetiredPath(dstFile, nowMs) {
  let candidate = `${dstFile}.old.${nowMs}`;
  let seq = 1;
  while (fs.existsSync(candidate)) {
    candidate = `${dstFile}.old.${nowMs}.${seq}`;
    seq += 1;
  }
  return candidate;
}

function listAllRelFiles(rootDir) {
  const out = [];
  if (!fs.existsSync(rootDir)) return out;

  function walk(curAbs, relPrefix) {
    for (const name of fs.readdirSync(curAbs)) {
      const full = path.join(curAbs, name);
      const rel = relPrefix ? path.posix.join(relPrefix, name) : name;
      const lst = fs.lstatSync(full);
      if (lst.isSymbolicLink()) continue;
      if (lst.isDirectory()) {
        walk(full, rel);
      } else if (lst.isFile()) {
        out.push(rel);
      }
    }
  }
  walk(rootDir, '');
  return out;
}

function copyFileWithTransientRetry(srcFile, dstFile) {
  let lastErr = null;
  for (let attempt = 0; attempt <= FILE_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      fs.copyFileSync(srcFile, dstFile);
      return;
    } catch (err) {
      lastErr = err;
      const retryable = Boolean(err && LOCK_ERROR_CODES.has(err.code));
      if (!retryable) throw err;
      if (attempt === 0 && (err.code === 'EPERM' || err.code === 'EACCES') && fs.existsSync(dstFile)) {
        try {
          fs.chmodSync(dstFile, 0o666);
        } catch {
          /* ignore chmod failure on locked files */
        }
      }
      if (attempt === FILE_RETRY_DELAYS_MS.length) {
        throw err;
      }
      sleepSyncMs(FILE_RETRY_DELAYS_MS[attempt]);
    }
  }
  if (lastErr) throw lastErr;
}

function copyFileLockSafe(srcFile, dstFile, { nowMs = Date.now(), retiredFiles = [], writeOverride = null, rel = '' } = {}) {
  fs.mkdirSync(path.dirname(dstFile), { recursive: true });
  try {
    if (fs.existsSync(dstFile) && fs.lstatSync(dstFile).isDirectory()) {
      fs.rmSync(dstFile, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  } catch {
    /* proceed to copy/retire */
  }

  try {
    if (typeof writeOverride === 'function') {
      writeOverride(srcFile, dstFile, rel);
    } else {
      copyFileWithTransientRetry(srcFile, dstFile);
    }
  } catch (err) {
    if (LOCK_ERROR_CODES.has(err?.code) && fs.existsSync(dstFile)) {
      const retiredFile = allocateRetiredPath(dstFile, nowMs);
      renameSyncWithRetry(dstFile, retiredFile);
      copyFileWithTransientRetry(srcFile, dstFile);
      retiredFiles.push(retiredFile);
      return;
    }
    throw err;
  }
}

function removeFileLockSafe(filePath, { nowMs = Date.now(), retiredFiles = [] } = {}) {
  if (!fs.existsSync(filePath)) return false;
  let lastErr = null;
  for (let attempt = 0; attempt <= FILE_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      fs.unlinkSync(filePath);
      return true;
    } catch (err) {
      if (err?.code === 'ENOENT') return true;
      lastErr = err;
      const retryable = Boolean(err && LOCK_ERROR_CODES.has(err.code));
      if (!retryable) throw err;
      if (attempt === 0 && (err.code === 'EPERM' || err.code === 'EACCES')) {
        try {
          fs.chmodSync(filePath, 0o666);
        } catch {
          /* ignore */
        }
      }
      if (attempt === FILE_RETRY_DELAYS_MS.length) break;
      sleepSyncMs(FILE_RETRY_DELAYS_MS[attempt]);
    }
  }
  if (LOCK_ERROR_CODES.has(lastErr?.code) && fs.existsSync(filePath)) {
    const retiredFile = allocateRetiredPath(filePath, nowMs);
    try {
      renameSyncWithRetry(filePath, retiredFile);
      retiredFiles.push(retiredFile);
      return true;
    } catch {
      /* leave for next sweep */
      return false;
    }
  }
  if (lastErr) throw lastErr;
  return false;
}

function pruneEmptyDirsSafe(rootDir) {
  if (!fs.existsSync(rootDir)) return;
  function walk(curDir) {
    let names;
    try {
      names = fs.readdirSync(curDir);
    } catch {
      return;
    }
    for (const entry of names) {
      const sub = path.join(curDir, entry);
      try {
        const lst = fs.lstatSync(sub);
        if (lst.isSymbolicLink() || !lst.isDirectory()) continue;
        walk(sub);
        if (fs.readdirSync(sub).length === 0) {
          fs.rmdirSync(sub);
        }
      } catch {
        /* ignore locked CWD or non-empty directory */
      }
    }
  }
  walk(rootDir);
}

/**
 * Windows lock-safe in-place directory sync:
 * - Overwrites files in place without renaming or deleting `targetDir` or its live subdirectories
 *   (avoids Windows CWD `EPERM`/`EBUSY` handle failures on `sidecars/soul_studio`).
 * - On per-file `EBUSY`/`EPERM`/`EACCES`, renames the locked file aside to `<file>.old.<ts>`
 *   and records it in `updatesDir/retired-files.json` for boot-time cleanup.
 * - Removes stale files no longer present in `sourceDir` and prunes empty subdirectories safely.
 *
 * @param {{ sourceDir: string, targetDir: string, updatesDir?: string, nowMs?: number, writeOverride?: Function | null, relPrefix?: string }} opts
 */
export function syncDirectoryLockSafe({
  sourceDir,
  targetDir,
  updatesDir = '',
  nowMs = Date.now(),
  writeOverride = null,
  relPrefix = '',
}) {
  const absSrc = path.resolve(sourceDir);
  const absDst = path.resolve(targetDir);

  if (fs.existsSync(absDst) && !fs.lstatSync(absDst).isDirectory()) {
    fs.unlinkSync(absDst);
  }
  fs.mkdirSync(absDst, { recursive: true });

  const incomingFiles = listAllRelFiles(absSrc);
  const incomingSet = new Set(incomingFiles);
  const existingFiles = listAllRelFiles(absDst);
  const retiredFiles = [];

  for (const rel of incomingFiles) {
    const srcFile = path.join(absSrc, rel);
    const dstFile = path.join(absDst, rel);
    const fullRel = relPrefix ? path.posix.join(relPrefix, rel) : rel;
    copyFileLockSafe(srcFile, dstFile, { nowMs, retiredFiles, writeOverride, rel: fullRel });
  }

  let removedStale = 0;
  for (const rel of existingFiles) {
    if (incomingSet.has(rel)) continue;
    if (RETIRED_FILE_RE.test(rel)) continue;
    const staleFile = path.join(absDst, rel);
    if (removeFileLockSafe(staleFile, { nowMs, retiredFiles })) {
      removedStale += 1;
    }
  }

  recordRetiredFiles(updatesDir, retiredFiles);
  pruneEmptyDirsSafe(absDst);

  return {
    syncedFiles: incomingFiles.length,
    removedStale,
    retiredFiles,
  };
}

function removeEntryLockSafe(targetEntry, { nowMs = Date.now(), retiredFiles = [] } = {}) {
  if (!fs.existsSync(targetEntry)) return;
  const st = fs.lstatSync(targetEntry);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    removeFileLockSafe(targetEntry, { nowMs, retiredFiles });
    return;
  }
  for (const rel of listAllRelFiles(targetEntry)) {
    if (RETIRED_FILE_RE.test(rel)) continue;
    removeFileLockSafe(path.join(targetEntry, rel), { nowMs, retiredFiles });
  }
  pruneEmptyDirsSafe(targetEntry);
  try {
    if (fs.existsSync(targetEntry) && fs.readdirSync(targetEntry).length === 0) {
      fs.rmdirSync(targetEntry);
    }
  } catch {
    /* ignore locked directory */
  }
}

function syncEntryFromSourceLockSafe({
  rel,
  sourceEntry,
  targetEntry,
  updatesDir = '',
  nowMs = Date.now(),
  retiredFiles = [],
  writeOverride = null,
}) {
  const hasSource = fs.existsSync(sourceEntry);
  if (!hasSource) {
    if (fs.existsSync(targetEntry)) {
      removeEntryLockSafe(targetEntry, { nowMs, retiredFiles });
    }
    return;
  }

  const srcStat = fs.lstatSync(sourceEntry);
  if (srcStat.isDirectory()) {
    const res = syncDirectoryLockSafe({
      sourceDir: sourceEntry,
      targetDir: targetEntry,
      updatesDir,
      nowMs,
      writeOverride,
      relPrefix: rel,
    });
    for (const r of res.retiredFiles) retiredFiles.push(r);
    return;
  }

  copyFileLockSafe(sourceEntry, targetEntry, {
    nowMs,
    retiredFiles,
    writeOverride,
    rel,
  });
}

function rmDirSafe(dirPath) {
  if (!dirPath) return;
  try {
    fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    /* ignore */
  }
}

function createWorkDir(updatesDir, opId) {
  if (updatesDir) {
    const dir = path.join(updatesDir, 'staging', opId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  return fs.mkdtempSync(path.join(os.tmpdir(), `${PLUGIN_NAME}-update-`));
}

/**
 * Create an agy-soul upstream updater instance bound to `pluginRoot`.
 *
 * @param {object} [options]
 */
export function createUpdater({
  pluginRoot = DEFAULT_PLUGIN_ROOT,
  dataDir = '',
  updatesDir = '',
  repo = '',
  currentVersion = '',
  apiBase = DEFAULT_API_BASE,
  webBase = DEFAULT_WEB_BASE,
  allowedHosts = null,
  allowInsecureLoopback = false,
  allowGitRepo = false,
  cacheTtlMs = undefined,
  updateCheckTtlMs = UPDATE_CHECK_TTL_MS,
  cacheFile = '',
  timeoutMs = UPDATE_REQUEST_TIMEOUT_MS,
  downloadTimeoutMs = UPDATE_DOWNLOAD_TIMEOUT_MS,
  extractTimeoutMs = UPDATE_EXTRACT_TIMEOUT_MS,
  maxDownloadBytes = MAX_DOWNLOAD_BYTES,
  fetchImpl = globalThis.fetch,
  execFileImpl = defaultExecFileAsync,
  nowFn = () => Date.now(),
  env = process.env,
  managedSidecar = undefined,
  onBeforeSwap = null,
  onRollback = null,
  onAfterUpdate = null,
  _swapEntryOverride = null,
  _writeOverride = null,
} = {}) {
  const absPluginRoot = path.resolve(String(pluginRoot || DEFAULT_PLUGIN_ROOT));
  const absUpdatesDir = updatesDir
    ? path.resolve(String(updatesDir))
    : dataDir
      ? path.join(path.resolve(String(dataDir)), 'updates')
      : '';
  const journalPath = absUpdatesDir ? path.join(absUpdatesDir, 'pending-journal.json') : '';
  const normalizedApiBase = String(apiBase || DEFAULT_API_BASE).replace(/\/+$/, '');
  const normalizedWebBase = String(webBase || DEFAULT_WEB_BASE).replace(/\/+$/, '');
  const effectiveTtlMs = Number.isFinite(cacheTtlMs) ? cacheTtlMs : updateCheckTtlMs;
  const absCacheFile = cacheFile ? path.resolve(String(cacheFile)) : '';

  const effectiveAllowedHosts = new Set(
    (Array.isArray(allowedHosts) && allowedHosts.length > 0 ? allowedHosts : ALLOWED_DOWNLOAD_HOSTS).map((h) =>
      String(h).toLowerCase(),
    ),
  );
  // If custom apiBase/webBase was supplied (e.g., test mock host), ensure it's allowed only if explicit or loopback
  if (allowInsecureLoopback) {
    for (const h of LOOPBACK_HOSTS) effectiveAllowedHosts.add(h);
  }

  let memCache = null;
  let rateLimitResetAtMs = 0;
  let inFlightCheck = null;
  let updateInProgress = false;
  let updatedVersionOverride = '';

  function readLocalManifest() {
    return safeReadJsonSync(path.join(absPluginRoot, 'plugin.json'), null);
  }

  function resolveCurrentVersion() {
    if (updatedVersionOverride) return updatedVersionOverride;
    if (currentVersion) {
      const sem = parseSemver(currentVersion);
      return sem ? sem.version : String(currentVersion).trim();
    }
    const manifest = readLocalManifest();
    const raw = manifest?.version ? String(manifest.version).trim() : '0.0.0';
    const sem = parseSemver(raw);
    return sem ? sem.version : raw;
  }

  function resolveRepoInfo() {
    const manifest = readLocalManifest();
    const candidates = [repo, manifest?.repository, manifest?.homepage, DEFAULT_REPO_URL];
    for (const candidate of candidates) {
      const parsed = parseGitHubRepo(candidate);
      if (parsed) return parsed;
    }
    return parseGitHubRepo(DEFAULT_REPO);
  }

  function userAgent() {
    return `${PLUGIN_NAME}/${resolveCurrentVersion()}`;
  }

  function loadCache() {
    if (memCache) return memCache;
    if (absCacheFile) {
      const disk = safeReadJsonSync(absCacheFile, null);
      if (disk && typeof disk === 'object') {
        memCache = disk;
      }
    }
    return memCache;
  }

  function saveCache(record) {
    memCache = record;
    if (absCacheFile) {
      try {
        atomicWriteJsonSync(absCacheFile, record);
      } catch {
        /* non-fatal cache write failure */
      }
    }
  }

  function assertAllowedDownloadUrl(rawUrl) {
    let parsed;
    try {
      parsed = new URL(String(rawUrl || ''));
    } catch {
      throw makeUpdaterError('ERR_UNTRUSTED_DOWNLOAD_URL', `Invalid download URL: "${String(rawUrl || '')}"`, 400);
    }

    if (parsed.username || parsed.password) {
      throw makeUpdaterError('ERR_UNTRUSTED_DOWNLOAD_URL', 'Download URL must not contain credentials', 400);
    }

    const host = parsed.hostname.toLowerCase();
    const isHttps = parsed.protocol === 'https:';
    const isAllowedLoopbackHttp =
      allowInsecureLoopback && parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(host);

    if (!isHttps && !isAllowedLoopbackHttp) {
      throw makeUpdaterError(
        'ERR_UNTRUSTED_DOWNLOAD_URL',
        `Download URL must use HTTPS (got ${parsed.protocol})`,
        400,
      );
    }

    if (!effectiveAllowedHosts.has(host)) {
      throw makeUpdaterError(
        'ERR_UNTRUSTED_DOWNLOAD_URL',
        `Download host "${host}" is not in the trusted GitHub allowlist`,
        400,
      );
    }

    return parsed.toString();
  }

  async function fetchWithManualRedirects(initialUrl, reqTimeoutMs) {
    let currentUrl = assertAllowedDownloadUrl(initialUrl);

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': userAgent(),
        },
        signal: AbortSignal.timeout(reqTimeoutMs),
      });

      if (REDIRECT_STATUSES.has(res.status)) {
        const loc = res.headers?.get?.('location');
        if (!loc) {
          throw makeUpdaterError('ERR_DOWNLOAD_FAILED', `Redirect ${res.status} missing Location header`, 502);
        }
        let nextUrl;
        try {
          nextUrl = new URL(loc, currentUrl).toString();
        } catch {
          throw makeUpdaterError('ERR_UNTRUSTED_DOWNLOAD_URL', `Invalid redirect Location "${loc}"`, 400);
        }
        currentUrl = assertAllowedDownloadUrl(nextUrl);
        continue;
      }

      return { res, finalUrl: currentUrl, hops: hop };
    }

    throw makeUpdaterError('ERR_TOO_MANY_REDIRECTS', `Exceeded maximum redirect hops (${MAX_REDIRECT_HOPS})`, 400);
  }

  function formatStatus(record, { fromCache = false, offline = false, rateLimited = false, error = null } = {}) {
    const repoInfo = resolveRepoInfo();
    const curVer = resolveCurrentVersion();
    const envInfo = inspectInstallMode(absPluginRoot);
    const effectiveCanAutoUpdate = envInfo.canAutoUpdate || (allowGitRepo && envInfo.isGitRepo);
    const rel = record?.release || null;
    const latestVersion = rel?.latestVersion || null;
    const updateAvailable = Boolean(latestVersion && isNewerVersion(latestVersion, curVer));

    let reason = '';
    if (!effectiveCanAutoUpdate) {
      reason = envInfo.reason;
    } else if (offline) {
      reason = error || 'Unable to reach GitHub to check for updates.';
    } else if (rateLimited) {
      reason = 'GitHub API rate limit reached; try again later.';
    } else if (!latestVersion) {
      reason = record?.checkedAt
        ? 'No upstream release or version metadata found.'
        : 'Updates have not been checked yet.';
    }

    return {
      repo: repoInfo.slug,
      currentVersion: curVer,
      latestVersion,
      latestTag: rel?.latestTag || null,
      updateAvailable,
      releaseUrl: rel?.releaseUrl || repoInfo.url,
      releaseNotes: rel?.releaseNotes || '',
      publishedAt: rel?.publishedAt || null,
      source: rel?.source || 'none',
      checkedAt: record?.checkedAt || null,
      canAutoUpdate: effectiveCanAutoUpdate,
      installMode: envInfo.installMode,
      reason,
      fromCache,
      offline,
      rateLimited,
      updateInProgress,
      error: error || null,
    };
  }

  function parseReleasePayload(data, repoInfo) {
    if (!data || typeof data !== 'object') return null;
    if (data.draft === true || data.prerelease === true) return null;

    const tagName = String(data.tag_name || '').trim();
    const sem = parseSemver(tagName);
    if (!sem || sem.prerelease.length > 0) return null;

    const assets = Array.isArray(data.assets) ? data.assets : [];
    const primaryAsset =
      assets.find((a) => /^agy-soul.*\.(?:tar\.gz|tgz)$/i.test(String(a?.name || ''))) ||
      assets.find((a) => /\.(?:tar\.gz|tgz)$/i.test(String(a?.name || '')));

    let downloadUrl = '';
    let assetDigest = '';
    let sha256AssetUrl = '';

    if (primaryAsset && typeof primaryAsset.browser_download_url === 'string' && primaryAsset.browser_download_url.trim()) {
      downloadUrl = primaryAsset.browser_download_url.trim();
      const digestMatch = /^sha256:([0-9a-f]{64})$/i.exec(String(primaryAsset.digest || '').trim());
      if (digestMatch) {
        assetDigest = digestMatch[1].toLowerCase();
      }
      const expectedCompanion = `${String(primaryAsset.name || '').toLowerCase()}.sha256`;
      const companion =
        assets.find((a) => String(a?.name || '').toLowerCase() === expectedCompanion) ||
        assets.find((a) => /\.(?:tar\.gz|tgz)\.sha256$/i.test(String(a?.name || '')));
      if (companion && typeof companion.browser_download_url === 'string' && companion.browser_download_url.trim()) {
        sha256AssetUrl = companion.browser_download_url.trim();
      }
    } else {
      downloadUrl =
        typeof data.tarball_url === 'string' && data.tarball_url.trim()
          ? data.tarball_url.trim()
          : `${normalizedApiBase}/repos/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/tarball/${encodeURIComponent(tagName)}`;
    }

    const releaseUrl =
      typeof data.html_url === 'string' && data.html_url.trim()
        ? data.html_url.trim()
        : `${normalizedWebBase}/${repoInfo.slug}/releases/tag/${encodeURIComponent(tagName)}`;

    return {
      latestVersion: sem.version,
      latestTag: tagName,
      releaseUrl,
      releaseNotes: truncateText(data.body || ''),
      publishedAt: data.published_at || data.created_at || null,
      downloadUrl,
      assetDigest,
      sha256AssetUrl,
      source: 'release',
    };
  }

  async function probeLatestReleaseRedirect(repoInfo) {
    const url = `${normalizedWebBase}/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/releases/latest`;
    try {
      const res = await fetchImpl(url, {
        method: 'HEAD',
        redirect: 'manual',
        headers: { 'User-Agent': userAgent() },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status !== 301 && res.status !== 302) return null;
      const loc = String(res.headers?.get?.('location') || '').trim();
      const m = /\/releases\/tag\/([^/?#]+)/i.exec(loc);
      if (!m) return null;
      const tagName = decodeURIComponent(m[1]);
      const sem = parseSemver(tagName);
      if (!sem || sem.prerelease.length > 0) return null;
      return {
        latestVersion: sem.version,
        latestTag: tagName,
        releaseUrl: `${normalizedWebBase}/${repoInfo.slug}/releases/tag/${encodeURIComponent(tagName)}`,
        releaseNotes: '',
        publishedAt: null,
        downloadUrl: `https://codeload.github.com/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/tar.gz/refs/tags/${encodeURIComponent(tagName)}`,
        assetDigest: '',
        sha256AssetUrl: '',
        source: 'release',
      };
    } catch {
      return null;
    }
  }

  async function fallbackCheckTags(repoInfo, headers) {
    const tagsUrl = `${normalizedApiBase}/repos/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/tags?per_page=30`;
    const res = await fetchImpl(tagsUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 404) return { release: null, rateLimited: false, res };
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      if (isRateLimitResponse(res, bodyText)) {
        return { release: null, rateLimited: true, res };
      }
      return { release: null, rateLimited: false, res };
    }

    const tags = await res.json();
    if (!Array.isArray(tags) || tags.length === 0) {
      return { release: null, rateLimited: false, res };
    }

    let best = null;
    for (const item of tags) {
      const tagName = String(item?.name || '').trim();
      const sem = parseSemver(tagName);
      if (!sem || sem.prerelease.length > 0) continue;
      if (!best || compareSemver(sem.version, best.sem.version) > 0) {
        best = { item, tagName, sem };
      }
    }

    if (!best) return { release: null, rateLimited: false, res };

    const downloadUrl =
      typeof best.item?.tarball_url === 'string' && best.item.tarball_url.trim()
        ? best.item.tarball_url.trim()
        : `${normalizedApiBase}/repos/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/tarball/${encodeURIComponent(best.tagName)}`;

    return {
      release: {
        latestVersion: best.sem.version,
        latestTag: best.tagName,
        releaseUrl: `${normalizedWebBase}/${repoInfo.slug}/releases/tag/${encodeURIComponent(best.tagName)}`,
        releaseNotes: '',
        publishedAt: null,
        downloadUrl,
        assetDigest: '',
        sha256AssetUrl: '',
        source: 'tag',
      },
      rateLimited: false,
      res,
    };
  }

  async function fallbackCheckDefaultBranchManifest(repoInfo, headers) {
    const contentsUrl = `${normalizedApiBase}/repos/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/contents/plugin.json`;
    const res = await fetchImpl(contentsUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 404) return { release: null, rateLimited: false, res };
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      if (isRateLimitResponse(res, bodyText)) {
        return { release: null, rateLimited: true, res };
      }
      return { release: null, rateLimited: false, res };
    }

    const payload = await res.json();
    let manifest = null;
    let branch = 'main';

    if (payload && typeof payload === 'object') {
      if (typeof payload.html_url === 'string') {
        const branchMatch = /\/blob\/([^/]+)\/plugin\.json/i.exec(payload.html_url);
        if (branchMatch) branch = decodeURIComponent(branchMatch[1]);
      }
      if (typeof payload.content === 'string') {
        const encoding = String(payload.encoding || 'base64').toLowerCase();
        const decoded =
          encoding === 'base64'
            ? Buffer.from(payload.content.replace(/\s+/g, ''), 'base64').toString('utf8')
            : payload.content;
        try {
          manifest = JSON.parse(decoded);
        } catch {
          manifest = null;
        }
      } else if (typeof payload.version === 'string') {
        manifest = payload;
      }
    }

    if (!manifest || (manifest.name && manifest.name !== PLUGIN_NAME)) {
      return { release: null, rateLimited: false, res };
    }
    const sem = parseSemver(manifest.version);
    if (!sem) return { release: null, rateLimited: false, res };

    return {
      release: {
        latestVersion: sem.version,
        latestTag: branch,
        releaseUrl: `${normalizedWebBase}/${repoInfo.slug}/tree/${encodeURIComponent(branch)}`,
        releaseNotes: '',
        publishedAt: null,
        downloadUrl: `${normalizedApiBase}/repos/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/tarball/${encodeURIComponent(branch)}`,
        assetDigest: '',
        sha256AssetUrl: '',
        source: 'branch',
      },
      rateLimited: false,
      res,
    };
  }

  async function fetchCompanionSha256(sha256Url) {
    const fetched = await fetchWithManualRedirects(sha256Url, timeoutMs);
    if (!fetched.res.ok) {
      throw makeUpdaterError(
        'ERR_SHA256_FETCH_FAILED',
        `Companion .sha256 checksum returned HTTP ${fetched.res.status}`,
        400,
      );
    }
    const payload = await readResponseBytesBounded(fetched.res, {
      maxBytes: MAX_SHA256_BYTES,
      requireGzipMagic: false,
      urlForError: fetched.finalUrl,
    });
    const digest = parseSha256Text(payload.buffer.toString('utf8'));
    if (!digest) {
      throw makeUpdaterError(
        'ERR_SHA256_FETCH_FAILED',
        'Companion .sha256 asset did not contain a valid 64-hex SHA-256 digest',
        400,
      );
    }
    return digest;
  }

  function getCachedStatus() {
    const cached = loadCache();
    return formatStatus(cached, { fromCache: Boolean(cached), offline: false, rateLimited: false });
  }

  async function runCheckForUpdates({ force = false } = {}) {
    const nowMs = nowFn();
    const cached = loadCache();
    const repoInfo = resolveRepoInfo();

    // 1. Serve valid TTL cache unless forced
    if (!force && cached && Number.isFinite(cached.checkedAtMs) && nowMs - cached.checkedAtMs < effectiveTtlMs) {
      return formatStatus(cached, { fromCache: true, offline: false, rateLimited: false });
    }

    // 2. Respect rate-limit backoff window unless forced
    if (!force && rateLimitResetAtMs > nowMs) {
      const redirectRel = await probeLatestReleaseRedirect(repoInfo);
      const mergedRel =
        redirectRel && (!cached?.release || compareSemver(redirectRel.latestVersion, cached.release.latestVersion) > 0)
          ? redirectRel
          : cached?.release || null;
      const mergedRecord = {
        checkedAt: cached?.checkedAt || new Date(nowMs).toISOString(),
        checkedAtMs: cached?.checkedAtMs || nowMs,
        etag: cached?.etag || '',
        release: mergedRel,
      };
      if (redirectRel) saveCache(mergedRecord);
      return formatStatus(mergedRecord, {
        fromCache: Boolean(cached) && !redirectRel,
        offline: false,
        rateLimited: true,
      });
    }

    const baseHeaders = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': userAgent(),
    };
    const releaseHeaders = { ...baseHeaders };
    if (!force && cached?.etag) {
      releaseHeaders['If-None-Match'] = cached.etag;
    }

    const releaseUrl = `${normalizedApiBase}/repos/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/releases/latest`;

    try {
      const res = await fetchImpl(releaseUrl, {
        method: 'GET',
        headers: releaseHeaders,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.status === 304) {
        const refreshed = {
          checkedAt: new Date(nowMs).toISOString(),
          checkedAtMs: nowMs,
          etag: res.headers?.get?.('etag') || cached?.etag || '',
          release: cached?.release || null,
        };
        saveCache(refreshed);
        return formatStatus(refreshed, { fromCache: false, offline: false, rateLimited: false });
      }

      if (res.status === 200) {
        const data = await res.json();
        const parsedRel = parseReleasePayload(data, repoInfo);
        const record = {
          checkedAt: new Date(nowMs).toISOString(),
          checkedAtMs: nowMs,
          etag: res.headers?.get?.('etag') || '',
          release: parsedRel,
        };
        saveCache(record);
        return formatStatus(record, { fromCache: false, offline: false, rateLimited: false });
      }

      if (res.status === 404) {
        // No formal GitHub Release yet -> fallback to tags, then default branch plugin.json
        const tagFallback = await fallbackCheckTags(repoInfo, baseHeaders);
        if (tagFallback.rateLimited) {
          rateLimitResetAtMs = computeRateLimitResetMs(tagFallback.res, nowMs);
          return formatStatus(cached, { fromCache: false, offline: false, rateLimited: true });
        }
        if (tagFallback.release) {
          const record = {
            checkedAt: new Date(nowMs).toISOString(),
            checkedAtMs: nowMs,
            etag: '',
            release: tagFallback.release,
          };
          saveCache(record);
          return formatStatus(record, { fromCache: false, offline: false, rateLimited: false });
        }

        const branchFallback = await fallbackCheckDefaultBranchManifest(repoInfo, baseHeaders);
        if (branchFallback.rateLimited) {
          rateLimitResetAtMs = computeRateLimitResetMs(branchFallback.res, nowMs);
          return formatStatus(cached, { fromCache: false, offline: false, rateLimited: true });
        }
        const record = {
          checkedAt: new Date(nowMs).toISOString(),
          checkedAtMs: nowMs,
          etag: '',
          release: branchFallback.release || null,
        };
        saveCache(record);
        return formatStatus(record, { fromCache: false, offline: false, rateLimited: false });
      }

      const bodyText = await res.text().catch(() => '');
      if (isRateLimitResponse(res, bodyText)) {
        rateLimitResetAtMs = computeRateLimitResetMs(res, nowMs);
        const redirectRel = await probeLatestReleaseRedirect(repoInfo);
        const mergedRel =
          redirectRel && (!cached?.release || compareSemver(redirectRel.latestVersion, cached.release.latestVersion) > 0)
            ? redirectRel
            : cached?.release || null;
        const record = {
          checkedAt: new Date(nowMs).toISOString(),
          checkedAtMs: nowMs,
          etag: cached?.etag || '',
          release: mergedRel,
        };
        if (redirectRel) saveCache(record);
        return formatStatus(record, { fromCache: false, offline: false, rateLimited: true });
      }

      return formatStatus(cached, {
        fromCache: false,
        offline: true,
        rateLimited: false,
        error: `GitHub API returned HTTP ${res.status}`,
      });
    } catch (err) {
      return formatStatus(cached, {
        fromCache: false,
        offline: true,
        rateLimited: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function checkForUpdates({ force = false } = {}) {
    if (!force && inFlightCheck) return inFlightCheck;
    const promise = runCheckForUpdates({ force }).finally(() => {
      if (inFlightCheck === promise) inFlightCheck = null;
    });
    if (!force) inFlightCheck = promise;
    return promise;
  }

  async function applyUpdate({ expectedVersion = '', targetTag = '', allowDowngrade = false } = {}) {
    const cleanExpectedVersion = String(expectedVersion || '').trim();
    const cleanTargetTag = String(targetTag || '').trim();

    if (cleanExpectedVersion && !parseSemver(cleanExpectedVersion)) {
      throw makeUpdaterError(
        'ERR_INVALID_TARGET',
        `Invalid expectedVersion "${cleanExpectedVersion}" (must be valid SemVer)`,
        400,
      );
    }
    if (cleanTargetTag && (!SAFE_TAG_RE.test(cleanTargetTag) || cleanTargetTag.includes('..'))) {
      throw makeUpdaterError(
        'ERR_INVALID_TARGET',
        `Invalid targetTag "${cleanTargetTag}" (unsafe characters or path traversal)`,
        400,
      );
    }

    if (updateInProgress) {
      throw makeUpdaterError('ERR_UPDATE_IN_PROGRESS', 'An update is already in progress', 409);
    }

    // 1. Pre-flight install environment guards (never clobber .git working tree or legacy symlink)
    const envInfo = inspectInstallMode(absPluginRoot);
    if (envInfo.isGitRepo && !allowGitRepo) {
      throw makeUpdaterError('ERR_DEV_GIT_REPO', envInfo.reason, 409);
    }
    if (envInfo.isSymlink) {
      throw makeUpdaterError('ERR_SYMLINK_INSTALL', envInfo.reason, 409);
    }
    if (!envInfo.canAutoUpdate && !(allowGitRepo && envInfo.isGitRepo)) {
      throw makeUpdaterError(envInfo.code || 'ERR_INVALID_PLUGIN_ROOT', envInfo.reason, 400);
    }

    updateInProgress = true;
    const repoInfo = resolveRepoInfo();
    const fromVersion = resolveCurrentVersion();
    const opId = `upd-${nowFn()}-${randomBytes(4).toString('hex')}`;
    let workDir = '';
    let stageDir = '';
    let backupDir = '';
    let swapStarted = false;
    let journalWritten = false;
    let swappedEntries = [];
    const retiredFiles = [];

    try {
      // 2. Resolve upstream metadata (zero client-supplied URLs)
      const status = await runCheckForUpdates({ force: true });
      if (status.offline) {
        throw makeUpdaterError('ERR_UPDATE_OFFLINE', status.error || 'Unable to reach GitHub API', 502);
      }

      const releaseMeta = memCache?.release || null;
      if (status.rateLimited && !releaseMeta && !cleanTargetTag) {
        throw makeUpdaterError('ERR_RATE_LIMITED', 'GitHub API rate limit reached', 429);
      }

      if (!cleanTargetTag) {
        if (!releaseMeta || !releaseMeta.latestVersion) {
          throw makeUpdaterError('ERR_NO_UPSTREAM_RELEASE', 'No upstream release or version found', 404);
        }
        if (!allowDowngrade && !isNewerVersion(releaseMeta.latestVersion, fromVersion)) {
          return {
            ok: true,
            updated: false,
            alreadyUpToDate: true,
            fromVersion,
            toVersion: fromVersion,
            targetTag: releaseMeta.latestTag || '',
            retiredFiles: [],
            willRestart: false,
            message: `Already up to date (v${fromVersion}).`,
          };
        }
        if (cleanExpectedVersion) {
          const expectedSem = parseSemver(cleanExpectedVersion);
          if (expectedSem && releaseMeta.latestVersion !== expectedSem.version) {
            throw makeUpdaterError(
              'ERR_VERSION_MISMATCH',
              `Expected version ${expectedSem.version} does not match latest upstream version ${releaseMeta.latestVersion}`,
              409,
            );
          }
        }
      }

      const resolvedTag = cleanTargetTag || releaseMeta?.latestTag || '';
      const useReleaseDownload =
        releaseMeta?.downloadUrl && (!cleanTargetTag || cleanTargetTag === releaseMeta.latestTag);
      const downloadUrl = useReleaseDownload
        ? releaseMeta.downloadUrl
        : `${normalizedApiBase}/repos/${encodeURIComponent(repoInfo.owner)}/${encodeURIComponent(repoInfo.repo)}/tarball/${encodeURIComponent(resolvedTag)}`;

      let expectedSha256 = useReleaseDownload ? releaseMeta?.assetDigest || '' : '';
      if (!expectedSha256 && useReleaseDownload && releaseMeta?.sha256AssetUrl) {
        expectedSha256 = await fetchCompanionSha256(releaseMeta.sha256AssetUrl);
      }

      // 3. Download tarball with HTTPS + strict host allowlist + size cap + gzip check
      const fetched = await fetchWithManualRedirects(downloadUrl, downloadTimeoutMs);
      if (!fetched.res.ok) {
        throw makeUpdaterError(
          'ERR_DOWNLOAD_FAILED',
          `Tarball download returned HTTP ${fetched.res.status}`,
          502,
        );
      }
      const dlResult = await readResponseBytesBounded(fetched.res, {
        maxBytes: maxDownloadBytes,
        requireGzipMagic: true,
        urlForError: fetched.finalUrl,
      });

      if (expectedSha256 && dlResult.sha256.toLowerCase() !== expectedSha256.toLowerCase()) {
        throw makeUpdaterError(
          'ERR_SHA256_MISMATCH',
          `Tarball SHA-256 mismatch: expected ${expectedSha256}, got ${dlResult.sha256}`,
          400,
        );
      }

      // 4. Stage & inspect/extract archive out-of-tree (never polluting plugins/)
      workDir = createWorkDir(absUpdatesDir, opId);
      const archivePath = path.join(workDir, 'release.tar.gz');
      const extractDir = path.join(workDir, 'extract');
      stageDir = path.join(workDir, 'stage');
      backupDir = path.join(workDir, 'backup');

      fs.mkdirSync(extractDir, { recursive: true });
      fs.mkdirSync(stageDir, { recursive: true });
      fs.mkdirSync(backupDir, { recursive: true });
      fs.writeFileSync(archivePath, dlResult.buffer);

      let listResult;
      try {
        listResult = await runExecFile(execFileImpl, 'tar', ['-tzf', 'release.tar.gz'], {
          cwd: workDir,
          timeout: extractTimeoutMs,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        });
      } catch (err) {
        throw makeUpdaterError(
          'ERR_EXTRACT_FAILED',
          `Failed to inspect tarball archive: ${err instanceof Error ? err.message : String(err)}`,
          500,
        );
      }
      validateTarEntryList(listResult.stdout);

      try {
        await runExecFile(execFileImpl, 'tar', ['-xzf', 'release.tar.gz', '-C', 'extract'], {
          cwd: workDir,
          timeout: extractTimeoutMs,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        });
      } catch (err) {
        throw makeUpdaterError(
          'ERR_EXTRACT_FAILED',
          `Failed to extract tarball archive: ${err instanceof Error ? err.message : String(err)}`,
          500,
        );
      }

      assertNoSymlinksInTree(extractDir);
      const extractedPluginRoot = locateExtractedPluginRoot(extractDir);
      const validated = validateStagedPluginRoot(extractedPluginRoot, {
        expectedVersion: cleanExpectedVersion,
        currentVersion: fromVersion,
        allowDowngrade,
      });

      // Stage only clean RUNTIME_ENTRIES (never copy .git, test/, promo/, etc.)
      for (const rel of RUNTIME_ENTRIES) {
        const src = path.join(extractedPluginRoot, rel);
        if (!fs.existsSync(src)) continue;
        fs.cpSync(src, path.join(stageDir, rel), { recursive: true, dereference: true });
      }

      // Preserve scoped isolation identity (e.g. `sparkbubble--agy-soul`) when updating in-place
      const currentLocalManifest = readLocalManifest();
      const scopedLocalName =
        typeof currentLocalManifest?.name === 'string' &&
        currentLocalManifest.name.trim() &&
        currentLocalManifest.name.trim() !== PLUGIN_NAME &&
        /^[a-z0-9][a-z0-9._-]{0,127}$/.test(currentLocalManifest.name.trim())
          ? currentLocalManifest.name.trim()
          : '';
      if (scopedLocalName) {
        const stagedManifestPath = path.join(stageDir, 'plugin.json');
        const stagedManifest = safeReadJsonSync(stagedManifestPath, null);
        if (stagedManifest && typeof stagedManifest === 'object') {
          stagedManifest.name = scopedLocalName;
          if (!stagedManifest.displayName) {
            stagedManifest.displayName = currentLocalManifest.displayName || PLUGIN_NAME;
          }
          atomicWriteJsonSync(stagedManifestPath, stagedManifest);
        }
        for (const mdRel of ['skills/soul/SKILL.md', 'README.md', 'README.zh-CN.md']) {
          const mdPath = path.join(stageDir, mdRel);
          if (!fs.existsSync(mdPath)) continue;
          const prevMd = fs.readFileSync(mdPath, 'utf8');
          const nextMd = prevMd
            .replace(/customization:\/\/agy-soul(?=[)\s"'`]|$)/g, `customization://${scopedLocalName}`)
            .replace(/sidecar:\/\/agy-soul\//g, `sidecar://${scopedLocalName}/`);
          if (nextMd !== prevMd) {
            fs.writeFileSync(mdPath, nextMd, 'utf8');
          }
        }
      }

      // 5. Back up current runtime entries from pluginRoot (excluding retired *.old.* files, never touching user data)
      for (const rel of RUNTIME_ENTRIES) {
        const cur = path.join(absPluginRoot, rel);
        if (!fs.existsSync(cur)) continue;
        fs.cpSync(cur, path.join(backupDir, rel), {
          recursive: true,
          dereference: true,
          filter: (p) => !RETIRED_FILE_RE.test(String(p).replace(/\\/g, '/')),
        });
      }

      if (typeof onBeforeSwap === 'function') {
        await onBeforeSwap({
          fromVersion,
          toVersion: validated.version,
          targetTag: resolvedTag || `v${validated.version}`,
        });
      }

      // Persist crash-recovery journal via fsync before mutating live plugin files
      if (journalPath) {
        atomicWriteJsonFsyncSync(journalPath, {
          version: 1,
          opId,
          action: 'self-update',
          pluginRoot: absPluginRoot,
          fromVersion,
          toVersion: validated.version,
          workDir,
          stageDir,
          backupDir,
          startedAt: new Date(nowFn()).toISOString(),
        });
        journalWritten = true;
      }

      // 6. Windows lock-safe in-place sync of runtime entries into pluginRoot
      //    (never renames or deletes live directories such as `sidecars/soul_studio` CWD)
      swapStarted = true;
      swappedEntries = [];
      const syncNowMs = nowFn();

      for (const rel of RUNTIME_ENTRIES) {
        const stagedEntry = path.join(stageDir, rel);
        const targetEntry = path.join(absPluginRoot, rel);
        const hasStaged = fs.existsSync(stagedEntry);
        const hasTarget = fs.existsSync(targetEntry);

        if (!hasStaged && !hasTarget) continue;

        swappedEntries.push(rel);

        if (typeof _swapEntryOverride === 'function') {
          _swapEntryOverride({ rel, stagedEntry, targetEntry, hasStaged, hasTarget });
        }

        syncEntryFromSourceLockSafe({
          rel,
          sourceEntry: stagedEntry,
          targetEntry,
          updatesDir: absUpdatesDir,
          nowMs: syncNowMs,
          retiredFiles,
          writeOverride: _writeOverride,
        });
      }

      recordRetiredFiles(absUpdatesDir, retiredFiles);

      // 7. Clear crash-recovery journal, clean up temporary workspace & update cached status
      if (journalWritten && journalPath) {
        rmDirSafe(journalPath);
        journalWritten = false;
      }
      rmDirSafe(workDir);
      workDir = '';

      if (currentVersion) {
        updatedVersionOverride = validated.version;
      }

      const nowMs = nowFn();
      saveCache({
        checkedAt: new Date(nowMs).toISOString(),
        checkedAtMs: nowMs,
        etag: memCache?.etag || '',
        release: {
          ...(releaseMeta || {}),
          latestVersion: validated.version,
          latestTag: resolvedTag || `v${validated.version}`,
          releaseUrl: releaseMeta?.releaseUrl || `${repoInfo.url}/releases/tag/${encodeURIComponent(resolvedTag || `v${validated.version}`)}`,
          releaseNotes: releaseMeta?.releaseNotes || '',
          publishedAt: releaseMeta?.publishedAt || null,
          source: releaseMeta?.source || 'release',
        },
      });

      const willRestart = isManagedSidecar(env, managedSidecar);
      const result = {
        ok: true,
        updated: true,
        alreadyUpToDate: false,
        fromVersion,
        toVersion: validated.version,
        targetTag: resolvedTag || `v${validated.version}`,
        sha256: dlResult.sha256,
        retiredFiles: [...retiredFiles],
        willRestart,
        message: willRestart
          ? `Updated ${PLUGIN_NAME} from v${fromVersion} to v${validated.version}; restarting sidecar.`
          : `Updated ${PLUGIN_NAME} from v${fromVersion} to v${validated.version}; restart Soul Studio to load the new version.`,
      };

      if (typeof onAfterUpdate === 'function') {
        await onAfterUpdate(result);
      }

      return result;
    } catch (err) {
      let rolledBack = false;
      if (swapStarted) {
        rolledBack = true;
        const rollbackNowMs = nowFn();
        for (let i = swappedEntries.length - 1; i >= 0; i -= 1) {
          const rel = swappedEntries[i];
          const targetEntry = path.join(absPluginRoot, rel);
          const backupEntry = path.join(backupDir, rel);
          try {
            syncEntryFromSourceLockSafe({
              rel,
              sourceEntry: backupEntry,
              targetEntry,
              updatesDir: absUpdatesDir,
              nowMs: rollbackNowMs,
              retiredFiles,
            });
          } catch {
            rolledBack = false;
          }
        }
        recordRetiredFiles(absUpdatesDir, retiredFiles);
        if (typeof onRollback === 'function') {
          try {
            await onRollback(err, { rolledBack });
          } catch {
            /* preserve original error */
          }
        }
      }

      if (!swapStarted || rolledBack) {
        if (journalWritten && journalPath) {
          rmDirSafe(journalPath);
        }
        if (workDir) {
          rmDirSafe(workDir);
        }
      }

      if (err && typeof err === 'object') {
        if (swapStarted) err.rolledBack = rolledBack;
        if (!err.code) {
          err.code = swapStarted ? 'ERR_SWAP_FAILED' : 'ERR_UPDATE_FAILED';
          err.statusCode = 500;
        }
      }
      throw err;
    } finally {
      updateInProgress = false;
    }
  }

  function isRecoverableStageDir(candidateStageDir) {
    if (!candidateStageDir || !fs.existsSync(path.join(candidateStageDir, 'plugin.json'))) {
      return false;
    }
    const manifest = safeReadJsonSync(path.join(candidateStageDir, 'plugin.json'), null);
    if (!manifest || typeof manifest !== 'object' || !parseSemver(manifest.version)) {
      return false;
    }
    const name = typeof manifest.name === 'string' ? manifest.name.trim() : '';
    if (!name || !/^[a-z0-9][a-z0-9._-]{0,127}$/.test(name)) {
      return false;
    }
    const hooksJson = safeReadJsonSync(path.join(candidateStageDir, 'hooks.json'), null);
    if (!hooksJson || typeof hooksJson !== 'object') {
      return false;
    }
    return REQUIRED_RUNTIME_ENTRIES.every((rel) => fs.existsSync(path.join(candidateStageDir, rel)));
  }

  /**
   * Run boot-time retired file sweep (`*.old.<ts>`) and crash-recovery journal replay/rollback.
   */
  function recoverPendingUpdate() {
    const swept = absUpdatesDir ? sweepRetiredFiles(absUpdatesDir) : { removed: 0, remaining: 0 };
    if (!journalPath || !fs.existsSync(journalPath)) {
      return { recovered: false, action: 'none', swept };
    }

    const journal = safeReadJsonSync(journalPath, null);
    if (!journal || typeof journal !== 'object') {
      rmDirSafe(journalPath);
      return { recovered: false, action: 'corrupt-cleared', swept };
    }

    const targetDir = journal.pluginRoot ? path.resolve(String(journal.pluginRoot)) : absPluginRoot;
    const envCheck = inspectInstallMode(targetDir);
    if (envCheck.isSymlink || (envCheck.isGitRepo && !allowGitRepo)) {
      rmDirSafe(journalPath);
      return { recovered: false, action: 'blocked-env-cleared', swept };
    }

    const nowMs = nowFn();
    const recoveredRetired = [];
    try {
      if (isRecoverableStageDir(journal.stageDir)) {
        for (const rel of RUNTIME_ENTRIES) {
          syncEntryFromSourceLockSafe({
            rel,
            sourceEntry: path.join(journal.stageDir, rel),
            targetEntry: path.join(targetDir, rel),
            updatesDir: absUpdatesDir,
            nowMs,
            retiredFiles: recoveredRetired,
          });
        }
        recordRetiredFiles(absUpdatesDir, recoveredRetired);
        if (journal.workDir) rmDirSafe(journal.workDir);
        rmDirSafe(journalPath);
        return { recovered: true, action: 'completed-forward', toVersion: journal.toVersion || null, swept };
      }

      if (journal.backupDir && fs.existsSync(path.join(journal.backupDir, 'plugin.json'))) {
        for (const rel of RUNTIME_ENTRIES) {
          syncEntryFromSourceLockSafe({
            rel,
            sourceEntry: path.join(journal.backupDir, rel),
            targetEntry: path.join(targetDir, rel),
            updatesDir: absUpdatesDir,
            nowMs,
            retiredFiles: recoveredRetired,
          });
        }
        recordRetiredFiles(absUpdatesDir, recoveredRetired);
        if (journal.workDir) rmDirSafe(journal.workDir);
        else rmDirSafe(journal.backupDir);
        rmDirSafe(journalPath);
        return { recovered: true, action: 'rolled-back', fromVersion: journal.fromVersion || null, swept };
      }
    } catch (err) {
      return {
        recovered: false,
        action: 'error',
        error: err instanceof Error ? err.message : String(err),
        swept,
      };
    }

    rmDirSafe(journalPath);
    return { recovered: false, action: 'stale-cleared', swept };
  }

  return {
    getCachedStatus,
    checkForUpdates,
    applyUpdate,
    recoverPendingUpdate,
    recoverPendingJournal: recoverPendingUpdate,
    sweepRetiredFiles: () => (absUpdatesDir ? sweepRetiredFiles(absUpdatesDir) : { removed: 0, remaining: 0 }),
    isUpdateInProgress: () => updateInProgress,
    inspectInstallMode: () => inspectInstallMode(absPluginRoot),
  };
}
