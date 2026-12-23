import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_PLUGIN_NAME = 'agy-soul';
const SAFE_PLUGIN_NAME_REGEX = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const pluginNameCache = new Map();

/**
 * Resolve the installed plugin directory / manifest name dynamically so scoped
 * installs (e.g. `sparkbubble--agy-soul`) keep working alongside native `agy-soul`.
 *
 * @param {{ pluginName?: string, pluginRoot?: string, env?: Record<string, string | undefined>, bypassCache?: boolean }} [opts]
 * @returns {string}
 */
export function resolveInstalledPluginName(opts = {}) {
  const explicit = typeof opts?.pluginName === 'string' ? opts.pluginName.trim() : '';
  if (explicit && SAFE_PLUGIN_NAME_REGEX.test(explicit)) {
    return explicit;
  }

  const envName = typeof opts?.env?.ANTIGRAVITY_PLUGIN_NAME === 'string' ? opts.env.ANTIGRAVITY_PLUGIN_NAME.trim() : '';
  if (envName && SAFE_PLUGIN_NAME_REGEX.test(envName)) {
    return envName;
  }

  const absRoot =
    typeof opts?.pluginRoot === 'string' && opts.pluginRoot.trim()
      ? path.resolve(opts.pluginRoot.trim())
      : DEFAULT_PLUGIN_ROOT;

  if (!opts?.bypassCache && pluginNameCache.has(absRoot)) {
    return pluginNameCache.get(absRoot);
  }

  let resolved = DEFAULT_PLUGIN_NAME;
  try {
    const manifestPath = path.join(absRoot, 'plugin.json');
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const candidate = typeof parsed?.name === 'string' ? parsed.name.trim() : '';
      if (candidate && SAFE_PLUGIN_NAME_REGEX.test(candidate)) {
        resolved = candidate;
      }
    }
  } catch {
    resolved = DEFAULT_PLUGIN_NAME;
  }

  if (!opts?.bypassCache) {
    if (pluginNameCache.size >= 32) pluginNameCache.clear();
    pluginNameCache.set(absRoot, resolved);
  }
  return resolved;
}

export const ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const AVATAR_FILENAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.(png|jpg|jpeg|webp|svg)$/;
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
  const memoriesDir = path.join(dataDir, 'memory-v2');
  return {
    dataDir,
    charactersDir: path.join(dataDir, 'characters'),
    usersDir: path.join(dataDir, 'users'),
    pairsDir: path.join(dataDir, 'pairs'),
    avatarsDir: path.join(dataDir, 'avatars'),
    cardBackupsDir: path.join(dataDir, 'backups', 'cards'),
    memoriesDir,
    legacyMemoriesDir: path.join(dataDir, 'memories'),
    localMemoriesDir: path.join(memoriesDir, 'local'),
    sharedMemoriesDir: path.join(memoriesDir, 'shared'),
    pairMemoriesDir: path.join(memoriesDir, 'pairs'),
    runtimeDir: path.join(dataDir, 'runtime'),
    marketCacheDir: path.join(dataDir, 'market-cache'),
    marketReceiptsFile: path.join(dataDir, 'market-receipts.json'),
    bindingsFile: path.join(dataDir, 'bindings.json'),
    settingsFile: path.join(dataDir, 'settings.json'),
    hostEnvFile: path.join(dataDir, 'host-env.json'),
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

const WINDOWS_DRIVE_PATH_REGEX = /^[a-zA-Z]:(?:[\\/]|$)/;
const WINDOWS_UNC_PATH_REGEX = /^\\\\[^\\]+\\[^\\]+/;

/**
 * Return true if the given path string represents a Windows drive-letter or UNC path.
 *
 * @param {unknown} p
 * @returns {boolean}
 */
export function isWindowsPath(p) {
  if (typeof p !== 'string') return false;
  const trimmed = p.trim();
  return WINDOWS_DRIVE_PATH_REGEX.test(trimmed) || WINDOWS_UNC_PATH_REGEX.test(trimmed);
}

/**
 * Decode a `file://` URI into a local filesystem path when applicable.
 * Handles encoded Windows drive colons (`file:///c%3A/foo`) and UNC hosts (`file://server/share`).
 *
 * @param {string} raw
 * @returns {string}
 */
function decodeFileUriIfNeeded(raw) {
  if (!/^file:\/\//i.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    let pathname = decodeURIComponent(parsed.pathname || '');
    if (parsed.hostname && parsed.hostname.toLowerCase() !== 'localhost') {
      const uncTail = pathname.replace(/\//g, '\\');
      return `\\\\${parsed.hostname}${uncTail}`;
    }
    if (/^\/[a-zA-Z]:(?:\/|$)/.test(pathname)) {
      pathname = pathname.slice(1);
    }
    return pathname || raw;
  } catch {
    return raw;
  }
}

/**
 * Normalize a workspace path to a canonical absolute path without trailing slash
 * (except for the filesystem root).
 *
 * Cross-platform guarantees:
 * - Decodes `file://` URIs cleanly (including `file:///c%3A/...`).
 * - Normalizes Windows drive letters to uppercase (`c:\foo` -> `C:\foo`) and uses
 *   canonical `\` separators even when inspected across `win32` / POSIX tests.
 *
 * @param {unknown} p
 * @param {{ platform?: string }} [options]
 * @returns {string}
 */
export function normalizeWorkspacePath(p, options = {}) {
  if (typeof p !== 'string') return '';
  let trimmed = p.trim();
  if (!trimmed) return '';

  trimmed = decodeFileUriIfNeeded(trimmed);
  if (!trimmed) return '';

  const platform = options?.platform || process.platform;
  const treatAsWindows = platform === 'win32' || isWindowsPath(trimmed);

  if (treatAsWindows) {
    // Handle bare drive like "c:" -> "C:\\"
    const input = /^[a-zA-Z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed;
    let resolved = path.win32.resolve(input);
    if (/^[a-z]:/.test(resolved)) {
      resolved = resolved[0].toUpperCase() + resolved.slice(1);
    }
    const root = path.win32.parse(resolved).root;
    if (resolved === root) return resolved;
    return resolved.replace(/[/\\]+$/, '');
  }

  const resolved = path.posix.resolve(trimmed);
  const root = path.posix.parse(resolved).root;
  if (resolved === root) return resolved;
  return resolved.replace(/[/\\]+$/, '');
}

/**
 * Return a comparison key for workspace path matching.
 * Case-insensitive on Windows paths (drive letter and NTFS folder casing),
 * exact on POSIX paths.
 *
 * @param {unknown} p
 * @param {{ platform?: string }} [options]
 * @returns {string}
 */
export function getWorkspaceLookupKey(p, options = {}) {
  const normalized = normalizeWorkspacePath(p, options);
  if (!normalized) return '';
  const platform = options?.platform || process.platform;
  if (platform === 'win32' || isWindowsPath(normalized)) {
    return normalized.toLowerCase();
  }
  return normalized;
}

/**
 * Compare two workspace paths for canonical equality (case-insensitive for Windows paths).
 *
 * @param {unknown} a
 * @param {unknown} b
 * @param {{ platform?: string }} [options]
 * @returns {boolean}
 */
export function isSameWorkspacePath(a, b, options = {}) {
  const ka = getWorkspaceLookupKey(a, options);
  const kb = getWorkspaceLookupKey(b, options);
  return Boolean(ka && kb && ka === kb);
}

// Scratch belongs to one chat. Only recognize the host's own brain tree,
// never a project whose name happens to be "scratch".
export function scratchConversationId(workspacePath, env = process.env) {
  if (!workspacePath || !/(?:^|[\\/])scratch(?:[\\/]|$)/i.test(workspacePath)) return '';
  const brain = getWorkspaceLookupKey(env?.AGY_SOUL_BRAIN_DIR?.trim() || path.join(resolveAppDataDir({}, env), 'brain'));
  const ws = getWorkspaceLookupKey(workspacePath);
  const api = isWindowsPath(brain) ? path.win32 : path.posix;
  if (!ws.startsWith(brain + api.sep)) return '';
  const [id, dir] = ws.slice(brain.length + 1).split(api.sep);
  return dir === 'scratch' && /^[a-zA-Z0-9_-]{1,160}$/.test(id) ? id : '';
}

/**
 * The host may run a hook in a subdirectory of a declared project. Use the
 * closest containing root, never a textual prefix or the pending draft's path.
 */
export function resolveHookWorkspacePath(payload = {}, fallback = '', env = process.env) {
  const cwd = normalizeWorkspacePath(payload.cwd);
  const roots = Array.isArray(payload.workspacePaths)
    ? payload.workspacePaths.map((p) => normalizeWorkspacePath(p)).filter(Boolean)
    : [];
  const previous = normalizeWorkspacePath(fallback);
  if (!cwd) return roots[0] || previous;
  // A scratch cwd can sit outside the only declared project. A real project
  // wins here, but never infer which project to use from a pending draft.
  if (payload.conversationId && scratchConversationId(cwd, env) === payload.conversationId) {
    const projects = roots.filter(root => !scratchConversationId(root, env));
    if (projects.length === 1) return projects[0];
    if (!roots.length && previous && !scratchConversationId(previous, env)) return previous;
  }
  // Some later invocations omit workspacePaths but retain the nested cwd.
  if (!roots.length && previous) roots.push(previous);
  const pathApi = isWindowsPath(cwd) ? path.win32 : path.posix;
  let best = '';
  for (const root of roots) {
    if (isWindowsPath(root) !== isWindowsPath(cwd)) continue;
    if (isSameWorkspacePath(root, cwd)) return root;
    const rel = pathApi.relative(root, cwd);
    if (rel === '..' || rel.startsWith('..' + pathApi.sep) || pathApi.isAbsolute(rel)) continue;
    if (root.length > best.length) best = root;
  }
  return best || cwd;
}

/**
 * Look up a workspace binding entry from a workspaces map, trying exact normalized key
 * first and falling back to case-insensitive Windows path matching for legacy entries.
 *
 * @param {Record<string, any> | null | undefined} workspacesMap
 * @param {unknown} workspacePath
 * @param {{ platform?: string }} [options]
 * @returns {{ key: string, entry: any } | null}
 */
export function findWorkspaceBindingEntry(workspacesMap, workspacePath, options = {}) {
  if (!workspacesMap || typeof workspacesMap !== 'object' || Array.isArray(workspacesMap)) {
    return null;
  }
  const normalized = normalizeWorkspacePath(workspacePath, options);
  if (!normalized) return null;

  if (Object.prototype.hasOwnProperty.call(workspacesMap, normalized) && workspacesMap[normalized]) {
    return { key: normalized, entry: workspacesMap[normalized] };
  }

  const targetKey = getWorkspaceLookupKey(normalized, options);
  for (const [rawKey, entry] of Object.entries(workspacesMap)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (getWorkspaceLookupKey(rawKey, options) === targetKey) {
      return { key: rawKey, entry };
    }
  }
  return null;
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
 * Retain the original filename unless it admits another valid pair of slugs.
 * Count overlapping separators and validate both halves (including the length
 * limit). Never depend on which cards happen to exist at the time of a read.
 * An @ cannot occur in either slug or in a legacy key.
 */
export function getPairStorageKeys(characterId, userId) {
  if (!isValidId(characterId)) {
    throw new Error(`Invalid characterId: ${String(characterId)}`);
  }
  if (!isValidId(userId)) {
    throw new Error(`Invalid userId: ${String(userId)}`);
  }
  const joined = `${characterId}__${userId}`;
  for (let i = joined.indexOf('__'); i !== -1; i = joined.indexOf('__', i + 1)) {
    if (i !== characterId.length && isValidId(joined.slice(0, i)) && isValidId(joined.slice(i + 2))) {
      return { pairKey: `${characterId}@${userId}`, legacyKey: joined };
    }
  }
  return { pairKey: joined, legacyKey: null };
}

export function getPairFilename(characterId, userId) {
  return `${getPairStorageKeys(characterId, userId).pairKey}.md`;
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
