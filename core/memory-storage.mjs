import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertPathInside, atomicWriteFileSync, ensureDirSync } from './atomic-fs.mjs';
import { getPairStorageKeys, getPaths, getWorkspaceLookupKey, isValidId } from './paths.mjs';

export const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');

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

export function sharedMemoryFile(userId, opts) {
  if (!isValidId(userId)) throw new Error('Invalid userId.');
  const epoch = identityEpoch('user', userId, opts);
  const name = userId + (epoch ? '.' + epoch : '') + '.md';
  return checkedPath(getPaths(opts).dataDir, 'memory-v2', 'shared', name);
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
export function memoryOwner({ characterId, userId = null, workspacePath, conversationId }, opts = {}) {
  const dir = resolvePairMemoryDir(characterId, userId, opts);
  const identity = digest(path.relative(getPaths(opts).memoriesDir, dir).split(path.sep).join('/')).slice(0, 32);
  const workspace = workspaceKey(workspacePath, conversationId);
  return { characterId, userId, dir, identity, workspace, conversationId: conversationId || '' };
}

export function hasMissingIdentity(resolved) {
  return resolved?.warnings?.some((warning) =>
    warning.code === 'MISSING_CHARACTER_CARD' || warning.code === 'MISSING_USER_CARD') || false;
}
