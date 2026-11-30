import fs from 'node:fs';
import path from 'node:path';
import {
  assertPathInside,
  atomicWriteJsonSync,
  ensureDirSync,
  safeReadJsonSync,
} from './atomic-fs.mjs';
import {
  getPaths,
  normalizeWorkspacePath,
  safeConversationFilename,
} from './paths.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  version: 1,
  language: 'zh-CN',
  chatBadgeStyle: 'native_collapsible',
  reinjectOnCompact: true,
  periodicAnchorTurns: 0,
  temporalAwareness: true,
  reunionGapMinutes: 240,
  applyToSubagents: false,
  seededExamples: false,
  // Phase 2 defaults
  memoryEnabled: true,
  memoryMaxChars: 3200,
  memoryRecentJournalCount: 5,
  memoryFlashbackEnabled: true,
  reflectionSuggestTurns: 10,
  // Composer status bar pill (Option B)
  composerPillEnabled: true,
});

/**
 * Create a fresh mutable default runtime state object for one conversation.
 *
 * @param {string} [conversationId='']
 * @param {string} [workspacePath='']
 */
export function createDefaultRuntime(conversationId = '', workspacePath = '') {
  return {
    version: 1,
    conversationId: String(conversationId || ''),
    workspacePath: workspacePath ? normalizeWorkspacePath(workspacePath) : '',
    hash: '',
    active: false,
    characterId: null,
    userId: null,
    mode: 'companion',
    lastStepCount: 0,
    lastInvocationNum: 0,
    userTurnCount: 0,
    turnsSinceAnchor: 0,
    lastReanchorToken: 0,
    lastInteractionAt: null,
    lastCompactMarker: '',
    lastUserInput: '',
    lastFullInjectStep: -1,
    lastFullInjectVerified: false,
    dropRetryCount: 0,
    // Phase 2 fields
    flashedMemoryIds: [],
    turnsSinceReflection: 0,
    pendingReflection: false,
    pendingReflectionAt: '',
    updatedAt: null,
  };
}

function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const intOr = (val, fallback, min) => {
    const n = Number(val);
    return Number.isInteger(n) && n >= min ? n : fallback;
  };
  const boolOr = (val, fallback) => (typeof val === 'boolean' ? val : fallback);

  return {
    version: 1,
    language: typeof src.language === 'string' && src.language.trim() ? src.language.trim() : DEFAULT_SETTINGS.language,
    chatBadgeStyle:
      src.chatBadgeStyle === 'native_collapsible' || src.chatBadgeStyle === 'inline_badge'
        ? src.chatBadgeStyle
        : DEFAULT_SETTINGS.chatBadgeStyle,
    reinjectOnCompact: boolOr(src.reinjectOnCompact, DEFAULT_SETTINGS.reinjectOnCompact),
    periodicAnchorTurns: intOr(src.periodicAnchorTurns, DEFAULT_SETTINGS.periodicAnchorTurns, 0),
    temporalAwareness: boolOr(src.temporalAwareness, DEFAULT_SETTINGS.temporalAwareness),
    reunionGapMinutes: intOr(src.reunionGapMinutes, DEFAULT_SETTINGS.reunionGapMinutes, 1),
    applyToSubagents: boolOr(src.applyToSubagents, DEFAULT_SETTINGS.applyToSubagents),
    seededExamples: boolOr(src.seededExamples, DEFAULT_SETTINGS.seededExamples),
    // Phase 2 settings
    memoryEnabled: boolOr(src.memoryEnabled, DEFAULT_SETTINGS.memoryEnabled),
    memoryMaxChars: intOr(src.memoryMaxChars, DEFAULT_SETTINGS.memoryMaxChars, 200),
    memoryRecentJournalCount: intOr(src.memoryRecentJournalCount, DEFAULT_SETTINGS.memoryRecentJournalCount, 0),
    memoryFlashbackEnabled: boolOr(src.memoryFlashbackEnabled, DEFAULT_SETTINGS.memoryFlashbackEnabled),
    reflectionSuggestTurns: intOr(src.reflectionSuggestTurns, DEFAULT_SETTINGS.reflectionSuggestTurns, 1),
    composerPillEnabled: boolOr(src.composerPillEnabled, DEFAULT_SETTINGS.composerPillEnabled),
  };
}

/**
 * Read settings.json merged over DEFAULT_SETTINGS (Fail-Open; never writes).
 *
 * @param {object} [opts]
 */
export function readSettings(opts = {}) {
  const paths = getPaths(opts);
  const raw = safeReadJsonSync(paths.settingsFile, null);
  return normalizeSettings(raw);
}

/**
 * Merge patch into settings.json and save atomically.
 *
 * @param {Record<string, unknown>} [patch={}]
 * @param {object} [opts]
 */
export function saveSettings(patch = {}, opts = {}) {
  const paths = getPaths(opts);
  const current = readSettings(opts);
  const merged = normalizeSettings({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
  atomicWriteJsonSync(paths.settingsFile, merged);
  return merged;
}

function normalizeRuntime(conversationId, raw) {
  const base = createDefaultRuntime(conversationId);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const numOr = (val, fallback) => (Number.isFinite(Number(val)) ? Number(val) : fallback);
  const intOr = (val, fallback, min) => {
    if (val === null || val === undefined || val === '') return fallback;
    const n = Number(val);
    return Number.isInteger(n) && n >= min ? n : fallback;
  };
  return {
    version: 1,
    conversationId: String(conversationId || raw.conversationId || ''),
    workspacePath: raw.workspacePath ? normalizeWorkspacePath(raw.workspacePath) : '',
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    active: Boolean(raw.active),
    characterId: typeof raw.characterId === 'string' ? raw.characterId : null,
    userId: typeof raw.userId === 'string' ? raw.userId : null,
    mode: raw.mode === 'immersive' ? 'immersive' : 'companion',
    lastStepCount: numOr(raw.lastStepCount, 0),
    lastInvocationNum: numOr(raw.lastInvocationNum, 0),
    userTurnCount: numOr(raw.userTurnCount, 0),
    turnsSinceAnchor: numOr(raw.turnsSinceAnchor, 0),
    lastReanchorToken: numOr(raw.lastReanchorToken, 0),
    lastInteractionAt: typeof raw.lastInteractionAt === 'string' ? raw.lastInteractionAt : null,
    lastCompactMarker: typeof raw.lastCompactMarker === 'string' ? raw.lastCompactMarker : '',
    lastUserInput: typeof raw.lastUserInput === 'string' ? raw.lastUserInput : '',
    lastFullInjectStep: intOr(raw.lastFullInjectStep, -1, -1),
    lastFullInjectVerified: Boolean(raw.lastFullInjectVerified),
    dropRetryCount: intOr(raw.dropRetryCount, 0, 0),
    flashedMemoryIds: Array.isArray(raw.flashedMemoryIds)
      ? raw.flashedMemoryIds.map(String).filter(Boolean)
      : [],
    turnsSinceReflection: numOr(raw.turnsSinceReflection, 0),
    pendingReflection: Boolean(raw.pendingReflection),
    pendingReflectionAt: typeof raw.pendingReflectionAt === 'string' ? raw.pendingReflectionAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

/**
 * Read per-conversation runtime state (Fail-Open; never writes).
 *
 * @param {string} conversationId
 * @param {object} [opts]
 */
export function readRuntime(conversationId, opts = {}) {
  if (typeof conversationId !== 'string' || !conversationId.trim()) {
    return createDefaultRuntime('');
  }
  const paths = getPaths(opts);
  const filePath = assertPathInside(paths.runtimeDir, path.join(paths.runtimeDir, safeConversationFilename(conversationId)));
  const raw = safeReadJsonSync(filePath, null);
  return normalizeRuntime(conversationId.trim(), raw);
}

/**
 * Atomically write per-conversation runtime state (Hook writer only).
 *
 * @param {string} conversationId
 * @param {Record<string, unknown>} state
 * @param {object} [opts]
 */
export function writeRuntime(conversationId, state, opts = {}) {
  const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!convId) {
    throw new Error('conversationId is required for writeRuntime');
  }
  const paths = getPaths(opts);
  ensureDirSync(paths.runtimeDir);
  const filePath = assertPathInside(paths.runtimeDir, path.join(paths.runtimeDir, safeConversationFilename(convId)));
  const normalized = normalizeRuntime(convId, {
    ...(state && typeof state === 'object' ? state : {}),
    conversationId: convId,
    updatedAt: state?.updatedAt || new Date().toISOString(),
  });
  atomicWriteJsonSync(filePath, normalized);
  return normalized;
}

/**
 * Evict oldest runtime JSON files by mtime so at most `maxFiles` remain.
 *
 * @param {object} [opts]
 * @param {number} [maxFiles=200]
 * @returns {{ pruned: number, remaining: number }}
 */
export function pruneRuntimeFiles(opts = {}, maxFiles = 200) {
  const paths = getPaths(opts);
  const limit = Number.isInteger(maxFiles) && maxFiles >= 0 ? maxFiles : 200;
  let names;
  try {
    names = fs.readdirSync(paths.runtimeDir);
  } catch {
    return { pruned: 0, remaining: 0 };
  }

  const files = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const fullPath = assertPathInside(paths.runtimeDir, path.join(paths.runtimeDir, name));
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) {
        files.push({ name, fullPath, mtimeMs: stat.mtimeMs });
      }
    } catch {
      // Ignore files removed concurrently
    }
  }

  if (files.length <= limit) {
    return { pruned: 0, remaining: files.length };
  }

  files.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
  const toRemove = files.length - limit;
  let pruned = 0;

  for (let i = 0; i < toRemove; i += 1) {
    try {
      fs.unlinkSync(files[i].fullPath);
      pruned += 1;
    } catch {
      // Ignore concurrent removal
    }
  }

  return { pruned, remaining: files.length - pruned };
}
