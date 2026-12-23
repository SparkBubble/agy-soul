import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertPathInside, atomicWriteFileSync, ensureDirSync } from './atomic-fs.mjs';
import { getPairStorageKeys, getPaths, getWorkspaceLookupKey, isValidId, safeConversationFilename } from './paths.mjs';

// Memory text only. Card bodies and relationship notes have separate paths.
export const DEFAULT_MEMORY_MAX_CHARS = 10000;

export const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');

// Fixed-width UTC timestamps and YYYY-MM-DD journal dates already sort
// chronologically. Avoid initializing a locale collator in each short-lived hook.
export function newestFirst(a, b) {
  return a === b ? 0 : a > b ? -1 : 1;
}

export function memoryError(code, message) {
  return Object.assign(new Error(message), { code });
}

// Check every existing component below the configured root, including the file.
// Neither a link to the old library nor an alias outside it can become a new target.
export function checkedPath(root, ...parts) {
  const file = assertPathInside(root, path.join(root, ...parts));
  let here = path.resolve(root);
  for (const part of path.relative(here, file).split(path.sep)) {
    here = path.join(here, part);
    const stat = fs.lstatSync(here, { throwIfNoEntry: false });
    if (!stat) break;
    if (stat.isSymbolicLink()) throw memoryError('MEMORY_LINK', 'Memory paths cannot contain symbolic links.');
    if (here === file && !stat.isFile() && !stat.isDirectory()) {
      throw memoryError('MEMORY_FILE', 'Expected a regular file or directory.');
    }
  }
  return file;
}

export function readOptional(file, { limit = Infinity, fallback = null } = {}) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > limit) throw memoryError('MEMORY_SIZE', 'Invalid or oversized memory file.');
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

// Writers must distinguish a missing file from damaged data. Never replace the latter with defaults.
export function readMemoryJson(file, fallback, limit) {
  const raw = readOptional(file, { limit });
  if (raw === null) return fallback;
  return JSON.parse(raw);
}

const heldLocks = new Set();
const sleep = new Int32Array(new SharedArrayBuffer(4));

// CLI and Sidecar writes are synchronous and short. Hooks never acquire this lock.
export function withMemoryLock(opts, run) {
  const { dataDir, memoriesDir } = getPaths(opts);
  const lock = checkedPath(dataDir, 'memory-v2', '.writer');
  if (heldLocks.has(lock)) return run();
  ensureDirSync(memoriesDir);
  const until = Date.now() + (opts?.lockWaitMs ?? 250);
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const stat = fs.lstatSync(lock, { throwIfNoEntry: false });
      if (stat?.isDirectory() && Date.now() - stat.mtimeMs > 120_000) {
        // Reclaim abandoned empty directories only. Never steal a live writer's lock.
        const owner = fs.readdirSync(lock);
        if (owner.length === 1 && /^[1-9]\d*$/.test(owner[0])) {
          try { process.kill(Number(owner[0]), 0); } catch (e) {
            if (e.code === 'ESRCH') {
              try { fs.unlinkSync(path.join(lock, owner[0])); } catch {}
            }
          }
        }
        try { fs.rmdirSync(lock); } catch {}
      }
      if (Date.now() >= until) throw memoryError('MEMORY_BUSY', 'Memory is busy. Retry later.');
      Atomics.wait(sleep, 0, 0, 8);
    }
  }
  const token = path.join(lock, String(process.pid));
  try {
    fs.writeFileSync(token, '', { flag: 'wx' });
    heldLocks.add(lock);
    return run();
  } finally {
    heldLocks.delete(lock);
    try { fs.unlinkSync(token); } catch {}
    try { fs.rmdirSync(lock); } catch {}
  }
}

export function archiveReceiptPath(conversationId, opts) {
  return checkedPath(getPaths(opts).dataDir, 'memory-v2', 'receipts', safeConversationFilename(conversationId));
}

export function archiveReceipts(conversationId, opts) {
  return readMemoryJson(archiveReceiptPath(conversationId, opts), {}, 32 * 1024);
}

function identityFile(kind, id, opts) {
  if (!['user', 'character'].includes(kind) || !isValidId(id)) throw new Error('Invalid memory identity.');
  return checkedPath(getPaths(opts).dataDir, 'memory-v2', 'identities', kind, id);
}

// Deleting and later recreating a card with the same slug must not inherit its predecessor's life.
export function retireIdentity(kind, id, opts, removeCard) {
  return withMemoryLock(opts, () => {
    const file = identityFile(kind, id, opts);
    const prior = readOptional(file);
    atomicWriteFileSync(file, crypto.randomUUID());
    try {
      return removeCard();
    } catch (err) {
      if (prior === null) fs.unlinkSync(file);
      else atomicWriteFileSync(file, prior);
      throw err;
    }
  });
}

export function identityEpoch(kind, id, opts) {
  if (id === null) return '';
  const generation = readOptional(identityFile(kind, id, opts), { limit: 64, fallback: '' });
  if (generation && !/^[a-f0-9-]{36}$/.test(generation)) throw new Error('Invalid memory identity generation.');
  return generation;
}

function userMemoryFile(userId, suffix, opts) {
  if (!isValidId(userId)) throw new Error('Invalid userId.');
  const epoch = identityEpoch('user', userId, opts);
  const name = userId + (epoch ? '.' + epoch : '') + suffix;
  return checkedPath(getPaths(opts).dataDir, 'memory-v2', 'shared', name);
}

export const sharedMemoryFile = (userId, opts) => userMemoryFile(userId, '.md', opts);
export const sharedFactsFile = (userId, opts) => userMemoryFile(userId, '.facts.json', opts);
export const SHARED_FACT_LIMIT = 512 * 1024;

// Automatic facts are bounded, user-owned and independent of the manual note.
// A damaged file must never be replaced by an empty library.
export function readSharedFacts(userId, opts) {
  const state = readMemoryJson(sharedFactsFile(userId, opts), { version: 1, records: [], receipts: [] }, SHARED_FACT_LIMIT);
  if (state?.version !== 1 || !Array.isArray(state.records) || !Array.isArray(state.receipts)
    || state.records.some(r => r?.kind !== 'fact' || r.scope !== 'shared' || r.basis !== 'explicit'
      || !/^f_[a-f0-9]{16}$/.test(r.id) || typeof r.text !== 'string' || !Array.isArray(r.sources))) {
    throw memoryError('MEMORY_STATE', 'Invalid user facts. No data was replaced.');
  }
  return state;
}

export function isMemoryPair(characterId, userId) {
  return isValidId(characterId) && (userId === null || isValidId(userId));
}

export function resolvePairMemoryDir(characterId, userId, opts = {}) {
  if (!isMemoryPair(characterId, userId)) throw new Error('Invalid memory identity.');
  const char = identityEpoch('character', characterId, opts);
  const user = identityEpoch('user', userId, opts);
  const key = userId ? getPairStorageKeys(characterId, userId).pairKey : characterId;
  const suffix = char || user ? '.' + digest(char + '/' + user).slice(0, 24) : '';
  return checkedPath(getPaths(opts).dataDir, 'memory-v2', userId ? 'pairs' : 'local', key + suffix);
}

export function workspaceKey(workspacePath, conversationId) {
  const key = getWorkspaceLookupKey(workspacePath);
  if (!key && !conversationId) return '';
  return digest(key ? 'workspace:' + key : 'conversation:' + conversationId).slice(0, 32);
}

// The owner is always computed locally. No tool may supply a path or select a different owner.
export function userFactOwner({ userId, conversationId }, opts = {}) {
  const identity = digest('user/' + userId + '/' + identityEpoch('user', userId, opts)).slice(0, 32);
  return { characterId: null, userId, identity, workspace: '', conversationId: conversationId || '',
    dataDir: getPaths(opts).dataDir };
}

export function memoryOwner({ characterId, userId = null, workspacePath, conversationId }, opts = {}) {
  const dir = resolvePairMemoryDir(characterId, userId, opts);
  const identity = digest(path.relative(getPaths(opts).memoriesDir, dir).split(path.sep).join('/')).slice(0, 32);
  const workspace = workspaceKey(workspacePath, conversationId);
  return { characterId, userId, dir, identity, workspace, conversationId: conversationId || '',
    dataDir: getPaths(opts).dataDir };
}

export function hasMissingIdentity(resolved) {
  return resolved?.warnings?.some((warning) =>
    warning.code === 'MISSING_CHARACTER_CARD' || warning.code === 'MISSING_USER_CARD') || false;
}

function getFileMtimeMs(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return Number.NaN;
    return stat.mtimeMs;
  } catch {
    return Number.NaN;
  }
}

function memoryFiles({ characterId, userId }, opts) {
  const files = isValidId(userId) ? [sharedMemoryFile(userId, opts), sharedFactsFile(userId, opts)] : [];
  if (isMemoryPair(characterId, userId)) {
    const dir = resolvePairMemoryDir(characterId, userId, opts);
    files.push(checkedPath(dir, 'core.md'), checkedPath(dir, 'journal.md'),
      checkedPath(dir, 'state.json'), checkedPath(dir, 'revocations.json'));
  }
  return files;
}

// Sidecar polling only. Do not include file times in the prompt or its configuration hash.
export function getMemoryFileFingerprint(target, opts = {}) {
  return memoryFiles(target, opts).map((file) => {
    try {
      const st = fs.statSync(file, { throwIfNoEntry: false });
      return st?.isFile() ? [st.mtimeMs, st.size, st.ino].join(':') : '-';
    } catch {
      return '-';
    }
  }).join('|');
}

function getLatestMemoryMtimeMs(target, opts) {
  const times = memoryFiles(target, opts).map(getFileMtimeMs).filter(Number.isFinite);
  return times.length ? Math.max(...times) : Number.NaN;
}

/**
 * Determine whether a conversation's pending reflection prompt is still active
 * under the Single-Writer boundary:
 * - `hooks/reflect-signal.mjs` sets `runtime.pendingReflection = true` + `runtime.pendingReflectionAt`
 * - Sidecar/CLI never write `runtime/`; instead Sidecar writes `bindings.conversations[convId].reflectionAckAt`
 *   and memory writes advance memory files' `latestUpdatedAt`.
 *
 * Returns `true` ONLY when `runtime?.pendingReflection === true` AND neither `reflectionAckAt`
 * nor any of the memory files' `mtimeMs` (`statSync` only, zero file reads) is `>= pendingAt`.
 *
 * @param {{ runtime?: object | null, bindings?: object | null, characterId?: string | null, userId?: string | null, opts?: object }} [params={}]
 * @returns {boolean}
 */
export function isPendingReflectionEffective({
  runtime = null,
  bindings = null,
  characterId = null,
  userId = null,
  opts = {},
} = {}) {
  if (!runtime || runtime.pendingReflection !== true) {
    return false;
  }

  const pendingAtIso =
    (typeof runtime.pendingReflectionAt === 'string' && runtime.pendingReflectionAt) ||
    (typeof runtime.updatedAt === 'string' && runtime.updatedAt) ||
    '';
  const pendingAtMs = pendingAtIso ? Date.parse(pendingAtIso) : Number.NaN;

  const convId = typeof runtime.conversationId === 'string' ? runtime.conversationId.trim() : '';
  const convBinding = convId && bindings?.conversations ? bindings.conversations[convId] : null;
  const ackIso =
    typeof convBinding?.reflectionAckAt === 'string' ? convBinding.reflectionAckAt : '';
  const ackMs = ackIso ? Date.parse(ackIso) : Number.NaN;

  if (Number.isFinite(ackMs)) {
    if (!Number.isFinite(pendingAtMs) || ackMs >= pendingAtMs) {
      return false;
    }
  }

  const effectiveCharId = characterId ?? runtime.characterId ?? null;
  const effectiveUserId = userId ?? runtime.userId ?? null;
  if ((effectiveCharId || effectiveUserId) && Number.isFinite(pendingAtMs)) {
    const latestMs = getLatestMemoryMtimeMs(
      { characterId: effectiveCharId, userId: effectiveUserId },
      opts,
    );
    if (Number.isFinite(latestMs) && latestMs >= pendingAtMs) {
      return false;
    }
  }

  return true;
}
