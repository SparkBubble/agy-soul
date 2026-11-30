import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const AVATAR_FILENAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.(png|jpg|jpeg|webp|svg)$/;
export const REFERENCE_FILENAME_REGEX = /^ref_[0-9]+_[a-f0-9]{8}\.(png|jpg|jpeg|webp|svg)$/;
const SAFE_CONV_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Resolve the unified agy-soul user data directory.
 * Precedence: opts.dataDir -> env.AGY_SOUL_DATA_DIR -> ~/.gemini/config/agy-soul
 *
 * @param {{ dataDir?: string, env?: Record<string, string | undefined> }} [opts]
 * @returns {string}
 */
export function getDataDir(opts = {}) {
  const env = opts?.env ?? process.env;
  if (typeof opts?.dataDir === 'string' && opts.dataDir.trim()) {
    return path.resolve(opts.dataDir.trim());
  }
  if (typeof env?.AGY_SOUL_DATA_DIR === 'string' && env.AGY_SOUL_DATA_DIR.trim()) {
    return path.resolve(env.AGY_SOUL_DATA_DIR.trim());
  }
  return path.join(os.homedir(), '.gemini', 'config', 'agy-soul');
}

/**
 * Return all canonical filesystem paths inside the agy-soul data directory.
 *
 * @param {{ dataDir?: string, env?: Record<string, string | undefined> }} [opts]
 */
export function getPaths(opts = {}) {
  const dataDir = getDataDir(opts);
  const memoriesDir = path.join(dataDir, 'memories');
  return {
    dataDir,
    charactersDir: path.join(dataDir, 'characters'),
    usersDir: path.join(dataDir, 'users'),
    pairsDir: path.join(dataDir, 'pairs'),
    avatarsDir: path.join(dataDir, 'avatars'),
    referencesDir: path.join(dataDir, 'references'),
    memoriesDir,
    sharedMemoriesDir: path.join(memoriesDir, 'shared'),
    pairMemoriesDir: path.join(memoriesDir, 'pairs'),
    runtimeDir: path.join(dataDir, 'runtime'),
    bindingsFile: path.join(dataDir, 'bindings.json'),
    settingsFile: path.join(dataDir, 'settings.json'),
  };
}

/**
 * Validate immutable card ID: ^[a-z0-9][a-z0-9_-]{0,63}$
 *
 * @param {unknown} id
 * @returns {boolean}
 */
export function isValidId(id) {
  return typeof id === 'string' && ID_REGEX.test(id);
}

/**
 * Derive a valid slug ID from arbitrary user input (ASCII or Unicode).
 *
 * @param {unknown} input
 * @param {string} [fallbackPrefix='card']
 * @returns {string}
 */
export function slugifyId(input, fallbackPrefix = 'card') {
  const rawPrefix = String(fallbackPrefix ?? 'card')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/[-_]+$/, '');
  const prefix = rawPrefix ? rawPrefix.slice(0, 24) : 'card';

  const raw = String(input ?? '').trim();
  const asciiSlug = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/[-_]+$/, '')
    .slice(0, 64)
    .replace(/[-_]+$/, '');

  if (asciiSlug && isValidId(asciiSlug)) {
    return asciiSlug;
  }

  if (raw) {
    const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8);
    return `${prefix}-${hash}`;
  }

  return prefix;
}

/**
 * Normalize a workspace path to a canonical absolute path without trailing slash
 * (except for the filesystem root).
 *
 * @param {unknown} p
 * @returns {string}
 */
export function normalizeWorkspacePath(p) {
  if (typeof p !== 'string') return '';
  const trimmed = p.trim();
  if (!trimmed) return '';
  const resolved = path.resolve(trimmed);
  const root = path.parse(resolved).root;
  if (resolved === root) return resolved;
  return resolved.replace(/[/\\]+$/, '');
}

/**
 * Convert an arbitrary conversationId into a traversal-safe filename ending in .json.
 *
 * @param {string} convId
 * @returns {string}
 */
export function safeConversationFilename(convId) {
  if (typeof convId !== 'string' || !convId.trim()) {
    throw new Error('Invalid conversationId: expected non-empty string');
  }
  const trimmed = convId.trim();
  if (SAFE_CONV_ID_REGEX.test(trimmed) && !trimmed.includes('..')) {
    return `${trimmed}.json`;
  }
  const hash = crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 24);
  return `conv_${hash}.json`;
}

/**
 * Build the canonical pair relationship filename: <characterId>__<userId>.md
 *
 * @param {string} characterId
 * @param {string} userId
 * @returns {string}
 */
export function getPairFilename(characterId, userId) {
  if (!isValidId(characterId)) {
    throw new Error(`Invalid characterId: ${String(characterId)}`);
  }
  if (!isValidId(userId)) {
    throw new Error(`Invalid userId: ${String(userId)}`);
  }
  return `${characterId}__${userId}.md`;
}

/**
 * Strict whitelist validation for avatar filenames (blocks traversal and disallowed extensions).
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isSafeAvatarFilename(name) {
  if (typeof name !== 'string' || !name) return false;
  if (name.includes('..') || name.includes('/') || name.includes('\\') || name.includes('\0')) {
    return false;
  }
  return AVATAR_FILENAME_REGEX.test(name);
}

/**
 * Strict whitelist validation for staged AI reference image filenames.
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isSafeReferenceFilename(name) {
  if (typeof name !== 'string' || !name) return false;
  if (name.includes('..') || name.includes('/') || name.includes('\\') || name.includes('\0')) {
    return false;
  }
  return REFERENCE_FILENAME_REGEX.test(name);
}

/**
 * SPIKE Contract Lock L5:
 * Resolve Antigravity appDataDir from minimal hook context:
 *   dirname(dirname(payload.artifactDirectoryPath))
 *   -> dirname(dirname(env.PLUGIN_DATA))
 *   -> ~/.gemini/antigravity
 *
 * @param {{ artifactDirectoryPath?: string }} [payload]
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function resolveAppDataDir(payload = {}, env = process.env) {
  if (typeof payload?.artifactDirectoryPath === 'string' && payload.artifactDirectoryPath.trim()) {
    return path.dirname(path.dirname(path.resolve(payload.artifactDirectoryPath.trim())));
  }
  if (typeof env?.PLUGIN_DATA === 'string' && env.PLUGIN_DATA.trim()) {
    return path.dirname(path.dirname(path.resolve(env.PLUGIN_DATA.trim())));
  }
  return path.join(os.homedir(), '.gemini', 'antigravity');
}

/**
 * SPIKE Contract Lock L5 & L6:
 * Resolve the read-only SQLite database path for a conversation.
 * Honors env.AGY_SOUL_DB_DIR override for deterministic testing.
 * Returns '' if conversationId is missing or unsafe.
 *
 * @param {string} conversationId
 * @param {{ artifactDirectoryPath?: string, conversationId?: string }} [payload]
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function resolveConversationDbPath(conversationId, payload = {}, env = process.env) {
  let convIdArg = conversationId;
  let payloadArg = payload;
  let envArg = env;
  if (convIdArg && typeof convIdArg === 'object') {
    envArg = payload && typeof payload === 'object' ? payload : process.env;
    payloadArg = convIdArg;
    convIdArg = payloadArg.conversationId || '';
  }

  const convId = String(convIdArg || payloadArg?.conversationId || envArg?.ANTIGRAVITY_CONVERSATION_ID || '').trim();
  if (!convId || convId.includes('/') || convId.includes('\\') || convId.includes('..') || convId.includes('\0')) {
    return '';
  }

  const baseDir =
    typeof envArg?.AGY_SOUL_DB_DIR === 'string' && envArg.AGY_SOUL_DB_DIR.trim()
      ? path.resolve(envArg.AGY_SOUL_DB_DIR.trim())
      : path.join(resolveAppDataDir(payloadArg, envArg), 'conversations');

  const candidate = path.resolve(baseDir, `${convId}.db`);
  const rel = path.relative(baseDir, candidate);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return '';
  }
  return candidate;
}

/**
 * Resolve the conversation transcript JSONL path safely for read-only delivery verification.
 * Prefers explicit `payload.transcriptPath`, then `<brainDir>/<convId>/.system_generated/logs/transcript_full.jsonl`
 * (or `transcript.jsonl` if present). Honors `env.AGY_SOUL_BRAIN_DIR` override for deterministic testing.
 *
 * @param {string} conversationId
 * @param {{ artifactDirectoryPath?: string, conversationId?: string, transcriptPath?: string }} [payload]
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function resolveTranscriptPath(conversationId, payload = {}, env = process.env) {
  if (typeof payload?.transcriptPath === 'string' && payload.transcriptPath.trim()) {
    return payload.transcriptPath.trim();
  }

  const convId = String(conversationId || payload?.conversationId || env?.ANTIGRAVITY_CONVERSATION_ID || '').trim();
  if (!convId || convId.includes('/') || convId.includes('\\') || convId.includes('..') || convId.includes('\0')) {
    return '';
  }

  const baseDir =
    typeof env?.AGY_SOUL_BRAIN_DIR === 'string' && env.AGY_SOUL_BRAIN_DIR.trim()
      ? path.resolve(env.AGY_SOUL_BRAIN_DIR.trim())
      : path.join(resolveAppDataDir(payload, env), 'brain');

  const convDir = path.resolve(baseDir, convId);
  const rel = path.relative(baseDir, convDir);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return '';
  }

  const logsDir = path.join(convDir, '.system_generated', 'logs');
  const fullPath = path.join(logsDir, 'transcript_full.jsonl');
  if (fs.existsSync(fullPath)) {
    return fullPath;
  }
  const compactPath = path.join(logsDir, 'transcript.jsonl');
  if (fs.existsSync(compactPath)) {
    return compactPath;
  }
  return fullPath;
}
