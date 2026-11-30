import crypto from 'node:crypto';
import {
  atomicWriteJsonSync,
  safeReadJsonSync,
} from './atomic-fs.mjs';
import {
  getPaths,
  isValidId,
  normalizeWorkspacePath,
} from './paths.mjs';

export const MAX_FAVORITES = 12;
export const INHERIT_SENTINEL = '__inherit__';

export const DEFAULT_BINDINGS = Object.freeze({
  version: 1,
  global: Object.freeze({
    characterId: null,
    userId: null,
    mode: null,
  }),
  workspaces: Object.freeze({}),
  conversations: Object.freeze({}),
  favorites: Object.freeze([]),
});

/**
 * Create a fresh mutable default bindings object.
 */
export function createDefaultBindings() {
  return {
    version: 1,
    global: {
      characterId: null,
      userId: null,
      mode: null,
    },
    workspaces: {},
    conversations: {},
    favorites: [],
  };
}

function normalizeScopeMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const out = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = { ...v };
    }
  }
  return out;
}

function normalizeBindings(raw) {
  const base = createDefaultBindings();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const g = raw.global && typeof raw.global === 'object' ? raw.global : {};
  base.global = {
    characterId: typeof g.characterId === 'string' && isValidId(g.characterId) ? g.characterId : null,
    userId: typeof g.userId === 'string' && isValidId(g.userId) ? g.userId : null,
    mode: g.mode === 'companion' || g.mode === 'immersive' ? g.mode : null,
  };
  base.workspaces = normalizeScopeMap(raw.workspaces);
  base.conversations = normalizeScopeMap(raw.conversations);
  base.favorites = Array.isArray(raw.favorites)
    ? raw.favorites
        .filter((f) => f && typeof f === 'object' && typeof f.id === 'string' && f.id)
        .slice(0, MAX_FAVORITES)
        .map((f) => ({
          id: String(f.id),
          label: typeof f.label === 'string' ? f.label : '',
          characterId: typeof f.characterId === 'string' && isValidId(f.characterId) ? f.characterId : null,
          userId: typeof f.userId === 'string' && isValidId(f.userId) ? f.userId : null,
          mode: f.mode === 'companion' || f.mode === 'immersive' ? f.mode : null,
        }))
    : [];
  return base;
}

/**
 * Read bindings.json (Fail-Open; never creates or mutates files on disk).
 *
 * @param {object} [opts]
 */
export function readBindings(opts = {}) {
  const paths = getPaths(opts);
  const raw = safeReadJsonSync(paths.bindingsFile, null);
  return normalizeBindings(raw);
}

/**
 * Atomically write bindings.json (Sidecar / CLI writer only).
 *
 * @param {object} bindings
 * @param {object} [opts]
 */
export function writeBindings(bindings, opts = {}) {
  const paths = getPaths(opts);
  const normalized = normalizeBindings(bindings);
  atomicWriteJsonSync(paths.bindingsFile, normalized);
  return normalized;
}

function applyTriStateField(target, key, value, isGlobal) {
  if (value === INHERIT_SENTINEL || value === undefined) {
    if (isGlobal) {
      target[key] = null;
    } else {
      delete target[key];
    }
    return;
  }
  if (value === null) {
    target[key] = null;
    return;
  }
  if (key === 'characterId' || key === 'userId') {
    if (!isValidId(value)) {
      throw new Error(`Invalid ${key}: ${String(value)}`);
    }
    target[key] = value;
    return;
  }
  if (key === 'mode') {
    if (value !== 'companion' && value !== 'immersive') {
      throw new Error(`Invalid mode: ${String(value)}`);
    }
    target.mode = value;
  }
}

/**
 * Update a single binding scope (`global` | `workspace` | `conversation`) with tri-state patch semantics:
 * - Only keys present on `patch` are modified.
 * - Value `'__inherit__'` or `undefined` deletes the override on workspace/conversation (sets `null` on global).
 * - Value `null` explicitly overrides to vanilla (`characterId`/`userId`) or card default (`mode`).
 * - String value sets the explicit card ID or mode.
 *
 * @param {{ scope: 'global' | 'workspace' | 'conversation', conversationId?: string, workspacePath?: string, patch?: Record<string, unknown> }} params
 * @param {object} [opts]
 */
export function setBindingScope({ scope, conversationId, workspacePath, patch = {} }, opts = {}) {
  if (scope !== 'global' && scope !== 'workspace' && scope !== 'conversation') {
    throw new Error(`Invalid binding scope: ${String(scope)}`);
  }
  if (!patch || typeof patch !== 'object') {
    throw new Error('patch must be an object');
  }

  const bindings = readBindings(opts);
  const nowIso = new Date().toISOString();

  if (scope === 'global') {
    for (const key of ['characterId', 'userId', 'mode']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        applyTriStateField(bindings.global, key, patch[key], true);
      }
    }
    return writeBindings(bindings, opts);
  }

  if (scope === 'workspace') {
    const normalizedWs = normalizeWorkspacePath(workspacePath);
    if (!normalizedWs) {
      throw new Error('workspacePath is required for workspace scope');
    }
    const entry = bindings.workspaces[normalizedWs] ? { ...bindings.workspaces[normalizedWs] } : {};
    for (const key of ['characterId', 'userId', 'mode']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        applyTriStateField(entry, key, patch[key], false);
      }
    }
    entry.updatedAt = nowIso;
    bindings.workspaces[normalizedWs] = entry;
    return writeBindings(bindings, opts);
  }

  // scope === 'conversation'
  const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!convId) {
    throw new Error('conversationId is required for conversation scope');
  }
  const entry = bindings.conversations[convId] ? { ...bindings.conversations[convId] } : {};
  for (const key of ['characterId', 'userId', 'mode']) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      applyTriStateField(entry, key, patch[key], false);
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'paused')) {
    if (patch.paused === INHERIT_SENTINEL || patch.paused === undefined) {
      delete entry.paused;
    } else {
      entry.paused = Boolean(patch.paused);
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'reanchorToken')) {
    const n = Number(patch.reanchorToken);
    if (!Number.isInteger(n) || n < 0) {
      throw new Error(`Invalid reanchorToken: ${String(patch.reanchorToken)}`);
    }
    entry.reanchorToken = n;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'reflectionAckAt')) {
    if (
      patch.reflectionAckAt === INHERIT_SENTINEL ||
      patch.reflectionAckAt === undefined ||
      patch.reflectionAckAt === null
    ) {
      delete entry.reflectionAckAt;
    } else if (typeof patch.reflectionAckAt === 'string') {
      entry.reflectionAckAt = patch.reflectionAckAt;
    } else {
      throw new Error(`Invalid reflectionAckAt: ${String(patch.reflectionAckAt)}`);
    }
  }
  entry.updatedAt = nowIso;
  bindings.conversations[convId] = entry;
  return writeBindings(bindings, opts);
}

/**
 * Monotonically increment `bindings.conversations[conversationId].reanchorToken`
 * so the PreInvocation Hook re-injects the full soul package on the next turn
 * without violating the single-writer boundary (never writes `runtime/`).
 *
 * @param {string} conversationId
 * @param {object} [opts]
 */
export function bumpReanchorToken(conversationId, opts = {}) {
  const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!convId) {
    throw new Error('conversationId is required for bumpReanchorToken');
  }
  const bindings = readBindings(opts);
  const prev = bindings.conversations[convId] ? { ...bindings.conversations[convId] } : {};
  const nextToken = (Number.isInteger(prev.reanchorToken) ? prev.reanchorToken : 0) + 1;
  prev.reanchorToken = nextToken;
  prev.updatedAt = new Date().toISOString();
  bindings.conversations[convId] = prev;
  const saved = writeBindings(bindings, opts);
  return {
    conversationId: convId,
    reanchorToken: nextToken,
    bindings: saved,
  };
}

/**
 * Manage favorite soul presets (max 12): `add`, `delete`, or `apply`.
 *
 * @param {{ action: 'add' | 'delete' | 'apply', favorite?: object, id?: string, scope?: 'global' | 'workspace' | 'conversation', conversationId?: string, workspacePath?: string }} params
 * @param {object} [opts]
 */
export function manageFavorite(
  { action, favorite, id, scope, conversationId, workspacePath } = {},
  opts = {},
) {
  const bindings = readBindings(opts);

  if (action === 'add') {
    if (!favorite || typeof favorite !== 'object') {
      throw new Error('favorite object is required for action "add"');
    }
    const charId = favorite.characterId ?? null;
    const userId = favorite.userId ?? null;
    const mode = favorite.mode ?? null;
    if (charId !== null && !isValidId(charId)) {
      throw new Error(`Invalid favorite characterId: ${String(charId)}`);
    }
    if (userId !== null && !isValidId(userId)) {
      throw new Error(`Invalid favorite userId: ${String(userId)}`);
    }
    if (mode !== null && mode !== 'companion' && mode !== 'immersive') {
      throw new Error(`Invalid favorite mode: ${String(mode)}`);
    }

    const favId =
      typeof favorite.id === 'string' && favorite.id.trim()
        ? favorite.id.trim()
        : `fav_${crypto.randomBytes(4).toString('hex')}`;
    const label =
      typeof favorite.label === 'string' && favorite.label.trim() ? favorite.label.trim() : '常用搭配';

    const entry = {
      id: favId,
      label,
      characterId: charId,
      userId,
      mode,
    };

    const existingIdx = bindings.favorites.findIndex((f) => f.id === favId);
    if (existingIdx >= 0) {
      bindings.favorites[existingIdx] = entry;
    } else {
      if (bindings.favorites.length >= MAX_FAVORITES) {
        throw new Error(`Favorites limit reached (max ${MAX_FAVORITES})`);
      }
      bindings.favorites.push(entry);
    }

    const saved = writeBindings(bindings, opts);
    return { bindings: saved, favorite: entry };
  }

  if (action === 'delete') {
    const targetId = String(id || favorite?.id || '').trim();
    if (!targetId) {
      throw new Error('id is required for action "delete"');
    }
    const before = bindings.favorites.length;
    bindings.favorites = bindings.favorites.filter((f) => f.id !== targetId);
    const deleted = bindings.favorites.length < before;
    const saved = writeBindings(bindings, opts);
    return { bindings: saved, deleted, id: targetId };
  }

  if (action === 'apply') {
    const targetId = String(id || favorite?.id || '').trim();
    const found = bindings.favorites.find((f) => f.id === targetId);
    if (!found) {
      throw new Error(`Favorite not found: ${targetId}`);
    }
    const targetScope =
      scope || (conversationId ? 'conversation' : workspacePath ? 'workspace' : 'global');
    const updated = setBindingScope(
      {
        scope: targetScope,
        conversationId,
        workspacePath,
        patch: {
          characterId: found.characterId ?? null,
          userId: found.userId ?? null,
          mode: found.mode ?? null,
        },
      },
      opts,
    );
    return { bindings: updated, favorite: found, scope: targetScope };
  }

  throw new Error(`Invalid manageFavorite action: ${String(action)}`);
}
