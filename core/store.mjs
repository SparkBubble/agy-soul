import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertPathInside,
  atomicWriteFileSync,
  atomicWriteJsonSync,
  ensureDirSync,
  safeReadJsonSync,
  safeReadTextSync,
} from './atomic-fs.mjs';
import { DEFAULT_MEMORY_MAX_CHARS, archiveReceipts, readMemoryJson, retireIdentity } from './memory-storage.mjs';
import { DEFAULT_LANGUAGE, normalizeLanguage } from './i18n.mjs';
import {
  findWorkspaceBindingEntry,
  getPaths,
  getWorkspaceLookupKey,
  isSafeAvatarFilename,
  isSameWorkspacePath,
  isValidId,
  normalizeWorkspacePath,
  resolveConversationDbPath,
  resolveTranscriptPath,
  safeConversationFilename,
  scratchConversationId,
  slugifyId,
} from './paths.mjs';
import { currentCardFields } from './card-compat.mjs';
import { parseYamlMd, serializeYamlMd } from './yaml-md.mjs';

export const CARD_KINDS = Object.freeze(['character', 'user']);
export const MAX_FAVORITES = 12;
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const MAX_CARD_BACKUPS = 20;
export const MAX_CARD_BACKUP_BYTES = 512 * 1024;
export const MAX_MARKET_CUSTOM_FEEDS = 10;
export const INHERIT_SENTINEL = '__inherit__';
export const DEFAULT_PENDING_DRAFT_TTL_MS = 30 * 60 * 1000;

export const CHARACTER_FIELD_ORDER = Object.freeze([
  'schemaVersion',
  'id',
  'kind',
  'name',
  'tagline',
  'avatar',
  'anchor',
  'tags',
  'createdAt',
  'updatedAt',
]);

export const USER_FIELD_ORDER = Object.freeze([
  'schemaVersion',
  'id',
  'kind',
  'name',
  'tagline',
  'avatar',
  'tags',
  'createdAt',
  'updatedAt',
]);

export { PAIR_FIELD_ORDER, getPair, savePair } from './pairs.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  version: 1,
  language: DEFAULT_LANGUAGE,
  badgeStyleVersion: 2,
  chatBadgeStyle: 'inline_badge',
  reinjectOnCompact: true,
  periodicAnchorTurns: 0,
  temporalAwareness: true,
  reunionGapMinutes: 240,
  applyToSubagents: false,
  memoryEnabled: true,
  archiveEnabled: true,
  memoryEpoch: 0,
  memoryMaxChars: DEFAULT_MEMORY_MAX_CHARS,
  memoryRecentJournalCount: 5,
  memoryDetailedJournals: true,
  memoryCheckinDelayHours: 6,
  memoryCheckinCooldownDays: 7,
  memoryRecentDays: 30,
  reflectionSuggestTurns: 0,
  // Composer status bar pill (Option B)
  composerPillEnabled: true,
  // v1.0.0 updates & Soul Market
  dismissedUpdateVersion: '',
  marketCustomFeeds: Object.freeze([]),
});

export const DEFAULT_BINDINGS = Object.freeze({
  version: 1,
  global: Object.freeze({
    characterId: null,
    userId: null,
  }),
  workspaces: Object.freeze({}),
  conversations: Object.freeze({}),
  favorites: Object.freeze([]),
  pendingDraft: null,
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
    },
    workspaces: {},
    conversations: {},
    favorites: [],
    pendingDraft: null,
  };
}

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
    lastStepCount: 0,
    lastInvocationNum: 0,
    userTurnCount: 0,
    turnsSinceAnchor: 0,
    lastReanchorToken: 0,
    lastInteractionAt: null,
    lastCompactMarker: '',
    lastInputHash: '',
    memoryTarget: '',
    memoryDigest: '',
    memoryParts: {},
    memoryGuard: '',
    cliGuideHash: '',
    memoryPaused: false,
    memoryTurn: null,
    memoryQueue: [],
    memoryDropped: 0,
    lastDeliveryMode: '',
    lastFullInjectStep: -1,
    lastFullInjectVerified: false,
    dropRetryCount: 0,
    claimedDraftToken: '',
    // Phase 2 fields
    flashedMemoryIds: [],
    turnsSinceReflection: 0,
    pendingReflection: false,
    pendingReflectionAt: '',
    updatedAt: null,
  };
}

function assertValidKind(kind) {
  if (kind !== 'character' && kind !== 'user') {
    throw new Error(`Invalid card kind: ${String(kind)}. Expected "character" or "user".`);
  }
}

function getCardDir(kind, paths) {
  assertValidKind(kind);
  return kind === 'character' ? paths.charactersDir : paths.usersDir;
}

function normalizeTags(input) {
  if (Array.isArray(input)) {
    const out = [];
    const seen = new Set();
    for (const item of input) {
      const s = String(item ?? '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
    return out;
  }
  if (typeof input === 'string' && input.trim()) {
    return normalizeTags(input.split(/[,，]/));
  }
  return [];
}

function normalizeCard(kind, id, parsed, filePath, rawMarkdown) {
  const meta = parsed?.meta && typeof parsed.meta === 'object' ? parsed.meta : {};
  const name = typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : id;
  const tagline = typeof meta.tagline === 'string' ? meta.tagline : '';
  const avatar = isSafeAvatarFilename(meta.avatar) ? meta.avatar : '';
  const base = {
    schemaVersion: 1,
    id,
    kind,
    name,
    tagline,
    avatar,
    tags: normalizeTags(currentCardFields(meta).tags),
    createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : '',
    updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : '',
    body: typeof parsed?.body === 'string' ? parsed.body : '',
    rawMarkdown,
    filePath,
  };
  if (kind === 'character') {
    base.anchor = typeof meta.anchor === 'string' ? meta.anchor : '';
  }
  return base;
}

/**
 * Ensure all data store directories and initial bindings/settings files exist.
 * Note: Only call from Sidecar / CLI / Setup — Hook must stay read-only on bindings/settings.
 *
 * @param {object} [opts]
 */
export function ensureDataStore(opts = {}) {
  const paths = getPaths(opts);
  ensureDirSync(paths.dataDir);
  ensureDirSync(paths.charactersDir);
  ensureDirSync(paths.usersDir);
  ensureDirSync(paths.pairsDir);
  ensureDirSync(paths.avatarsDir);
  ensureDirSync(paths.memoriesDir);
  ensureDirSync(paths.sharedMemoriesDir);
  ensureDirSync(paths.pairMemoriesDir);
  ensureDirSync(paths.runtimeDir);

  if (!fs.existsSync(paths.bindingsFile)) {
    atomicWriteJsonSync(paths.bindingsFile, createDefaultBindings());
  }
  if (!fs.existsSync(paths.settingsFile)) {
    atomicWriteJsonSync(paths.settingsFile, {
      ...DEFAULT_SETTINGS,
      marketCustomFeeds: [...DEFAULT_SETTINGS.marketCustomFeeds],
    });
  }
  return paths;
}

/**
 * Read a single character or user card by ID. Returns null if not found or invalid ID.
 *
 * @param {'character' | 'user'} kind
 * @param {string} id
 * @param {object} [opts]
 */
export function getCard(kind, id, opts = {}) {
  assertValidKind(kind);
  if (!isValidId(id)) return null;
  const paths = getPaths(opts);
  const dir = getCardDir(kind, paths);
  const filePath = assertPathInside(dir, path.join(dir, `${id}.md`));
  const raw = safeReadTextSync(filePath, null);
  if (raw === null) return null;
  const parsed = parseYamlMd(raw);
  return normalizeCard(kind, id, parsed, filePath, raw);
}

/**
 * List all cards of a given kind, sorted by updatedAt descending then id ascending.
 *
 * @param {'character' | 'user'} kind
 * @param {object} [opts]
 */
export function listCards(kind, opts = {}) {
  assertValidKind(kind);
  const paths = getPaths(opts);
  const dir = getCardDir(kind, paths);
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const cards = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const id = entry.name.slice(0, -3);
    if (!isValidId(id)) continue;
    try {
      const card = getCard(kind, id, opts);
      if (card) cards.push(card);
    } catch {
      // Fail-open: skip unreadable/corrupt card file.
    }
  }

  cards.sort((a, b) => {
    const timeCmp = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    if (timeCmp !== 0) return timeCmp;
    return a.id.localeCompare(b.id);
  });

  return cards;
}

function allocateUniqueId(dir, baseId, reservedId = '') {
  let candidate = baseId;
  let counter = 2;
  while (candidate === reservedId || fs.existsSync(path.join(dir, `${candidate}.md`))) {
    const suffix = `-${counter}`;
    const trimmedBase = baseId.slice(0, Math.max(1, 64 - suffix.length)).replace(/[-_]+$/, '') || 'c';
    candidate = `${trimmedBase}${suffix}`;
    counter += 1;
  }
  return candidate;
}

/**
 * Save a character or user card atomically.
 * Accepts either `rawMarkdown` or structured `{ id, meta, body, createNew }`.
 * Enforces immutable `id` when editing an existing card.
 *
 * @param {'character' | 'user'} kind
 * @param {{ id?: string, rawMarkdown?: string, meta?: Record<string, unknown>, body?: string, createNew?: boolean, copyOf?: string, backupBeforeEdit?: boolean }} input
 * @param {object} [opts]
 */
export function saveCard(kind, input, opts = {}) {
  assertValidKind(kind);
  if (!input || typeof input !== 'object') {
    throw new Error('saveCard requires an input object');
  }

  const paths = getPaths(opts);
  const dir = getCardDir(kind, paths);
  ensureDirSync(dir);

  let parsedMeta = {};
  let parsedBody = undefined;
  if (typeof input.rawMarkdown === 'string') {
    const parsed = parseYamlMd(input.rawMarkdown);
    parsedMeta = parsed.meta;
    parsedBody = parsed.body;
  }

  const incomingMeta = {
    ...parsedMeta,
    ...(input.meta && typeof input.meta === 'object' ? input.meta : {}),
  };

  let id;
  if (input.createNew) {
    const explicit = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : '';
    const metaId = typeof incomingMeta.id === 'string' && incomingMeta.id.trim() ? incomingMeta.id.trim() : '';
    const candidateSeed = explicit || metaId;
    const base = isValidId(candidateSeed)
      ? candidateSeed
      : slugifyId(incomingMeta.name || candidateSeed || '', kind === 'character' ? 'char' : 'user');
    // A clone must not silently reclaim a deleted card's identity or memories.
    id = allocateUniqueId(dir, base, input.copyOf);
  } else {
    // Authoritative ID: input.id always wins over frontmatter id (enforces immutable id on edit).
    id =
      typeof input.id === 'string' && input.id.trim()
        ? input.id.trim()
        : typeof incomingMeta.id === 'string'
          ? incomingMeta.id.trim()
          : '';
    if (!isValidId(id)) {
      throw new Error(`Invalid card id: ${String(id)}`);
    }
  }

  const existing = input.createNew ? null : getCard(kind, id, opts);
  const nowIso = new Date().toISOString();

  // Resolve avatar safely
  let avatar;
  if (incomingMeta.avatar === undefined) {
    avatar = existing?.avatar ?? '';
  } else if (incomingMeta.avatar === '' || incomingMeta.avatar === null) {
    avatar = '';
  } else if (isSafeAvatarFilename(incomingMeta.avatar)) {
    avatar = incomingMeta.avatar;
  } else {
    throw new Error(`Invalid avatar filename: ${String(incomingMeta.avatar)}`);
  }

  // If cloning / creating a new card with an existing avatar filename belonging to another card,
  // duplicate the avatar bytes into this new card's own `<kind>-<id>.<ext>` file so future uploads
  // or deletions on either card never alias or clobber each other.
  if (input.createNew && avatar && isSafeAvatarFilename(avatar)) {
    const ext = path.extname(avatar).toLowerCase();
    const ownedName = `${kind}-${id}${ext}`;
    if (avatar !== ownedName) {
      const srcAvatarPath = resolveAvatarPath(avatar, opts);
      if (srcAvatarPath && fs.existsSync(srcAvatarPath)) {
        try {
          ensureDirSync(paths.avatarsDir);
          const dstAvatarPath = assertPathInside(paths.avatarsDir, path.join(paths.avatarsDir, ownedName));
          const bytes = fs.readFileSync(srcAvatarPath);
          atomicWriteFileSync(dstAvatarPath, bytes);
          avatar = ownedName;
        } catch {
          // Best-effort: keep referencing existing avatar filename if copy fails
        }
      }
    }
  }

  const nameRaw =
    typeof incomingMeta.name === 'string' && incomingMeta.name.trim()
      ? incomingMeta.name.trim()
      : existing?.name || id;
  const tagline =
    typeof incomingMeta.tagline === 'string' ? incomingMeta.tagline : existing?.tagline || '';
  const tags =
    incomingMeta.tags !== undefined ? normalizeTags(incomingMeta.tags) : existing?.tags || [];
  const createdAt =
    existing?.createdAt ||
    (typeof incomingMeta.createdAt === 'string' && incomingMeta.createdAt ? incomingMeta.createdAt : nowIso);

  const cleanMeta = currentCardFields({
    // Form and avatar saves are patches. Only raw Markdown replaces the entire header.
    ...(existing && typeof input.rawMarkdown !== 'string' ? parseYamlMd(existing.rawMarkdown).meta : {}),
    ...incomingMeta,
    schemaVersion: 1,
    id,
    kind,
    name: nameRaw,
    tagline,
    avatar,
    tags,
    createdAt,
    updatedAt: nowIso,
  });

  if (kind === 'character') {
    cleanMeta.anchor =
      typeof incomingMeta.anchor === 'string' ? incomingMeta.anchor : existing?.anchor || '';
  } else {
    delete cleanMeta.anchor;
  }

  const body =
    input.body !== undefined
      ? String(input.body ?? '')
      : parsedBody !== undefined
        ? parsedBody
        : existing?.body ?? '';

  const fieldOrder = kind === 'character' ? CHARACTER_FIELD_ORDER : USER_FIELD_ORDER;
  if (existing && input.backupBeforeEdit) {
    // Repeated Save / Ctrl+S must not evict useful snapshots from the 20-entry history.
    const unchanged = serializeYamlMd({ ...cleanMeta, updatedAt: existing.updatedAt }, body, fieldOrder);
    if (unchanged === existing.rawMarkdown) return existing;
    backupCard(kind, id, opts);
  }
  const serialized = serializeYamlMd(cleanMeta, body, fieldOrder);
  const filePath = assertPathInside(dir, path.join(dir, `${id}.md`));
  atomicWriteFileSync(filePath, serialized);

  // Clean up orphaned previous avatar file when avatar is cleared or replaced
  if (existing?.avatar && existing.avatar !== cleanMeta.avatar) {
    cleanupOrphanAvatar(existing.avatar, opts);
  }

  return normalizeCard(kind, id, { meta: cleanMeta, body, hasFrontmatter: true }, filePath, serialized);
}

function isAvatarReferencedByAnyCard(avatarFileName, opts) {
  if (!avatarFileName) return false;
  for (const kind of CARD_KINDS) {
    const cards = listCards(kind, opts);
    if (cards.some((c) => c.avatar === avatarFileName)) {
      return true;
    }
  }
  return false;
}

function cleanupOrphanAvatar(avatarFileName, opts) {
  if (!avatarFileName || !isSafeAvatarFilename(avatarFileName)) {
    return null;
  }
  if (isAvatarReferencedByAnyCard(avatarFileName, opts)) {
    return null;
  }
  const avatarPath = resolveAvatarPath(avatarFileName, opts);
  if (!avatarPath || !fs.existsSync(avatarPath)) {
    return null;
  }
  try {
    fs.unlinkSync(avatarPath);
    return avatarFileName;
  } catch {
    // Best-effort cleanup
    return null;
  }
}

/**
 * Delete a card file, remove its owned avatar if no other card uses it,
 * and prune all dangling references from bindings.json (global/workspaces/conversations/favorites).
 *
 * @param {'character' | 'user'} kind
 * @param {string} id
 * @param {object} [opts]
 */
export function deleteCard(kind, id, opts = {}) {
  assertValidKind(kind);
  if (!isValidId(id)) {
    throw new Error(`Invalid card id: ${String(id)}`);
  }

  const paths = getPaths(opts);
  const dir = getCardDir(kind, paths);
  const filePath = assertPathInside(dir, path.join(dir, `${id}.md`));
  const existing = getCard(kind, id, opts);
  const existed = fs.existsSync(filePath);

  if (existed) {
    retireIdentity(kind, id, opts, () => fs.unlinkSync(filePath));
  }

  // Remove owned avatar if no remaining card references it
  const removedAvatar = existing?.avatar ? cleanupOrphanAvatar(existing.avatar, opts) : null;

  // Prune dangling references from bindings.json
  const field = kind === 'character' ? 'characterId' : 'userId';
  let prunedBindings = false;
  if (fs.existsSync(paths.bindingsFile)) {
    const bindings = readBindings(opts);
    if (bindings.global[field] === id) {
      bindings.global[field] = null;
      prunedBindings = true;
    }
    for (const [ws, entry] of Object.entries(bindings.workspaces)) {
      if (entry && entry[field] === id) {
        delete entry[field];
        entry.updatedAt = new Date().toISOString();
        bindings.workspaces[ws] = entry;
        prunedBindings = true;
      }
    }
    for (const [cid, entry] of Object.entries(bindings.conversations)) {
      if (entry && entry[field] === id) {
        delete entry[field];
        entry.updatedAt = new Date().toISOString();
        bindings.conversations[cid] = entry;
        prunedBindings = true;
      }
    }
    if (bindings.pendingDraft && bindings.pendingDraft[field] === id) {
      delete bindings.pendingDraft[field];
      bindings.pendingDraft.updatedAt = new Date().toISOString();
      prunedBindings = true;
    }
    const nextFavorites = [];
    for (const fav of bindings.favorites) {
      if (fav && fav[field] === id) {
        prunedBindings = true;
        const updated = { ...fav, [field]: null };
        if (updated.characterId || updated.userId) {
          nextFavorites.push(updated);
        }
      } else {
        nextFavorites.push(fav);
      }
    }
    if (nextFavorites.length !== bindings.favorites.length || prunedBindings) {
      bindings.favorites = nextFavorites;
    }
    if (prunedBindings) {
      writeBindings(bindings, opts);
    }
  }

  return { deleted: existed, kind, id, removedAvatar, prunedBindings };
}

function normalizeDeclaredMime(mimeType) {
  if (typeof mimeType !== 'string' || !mimeType.trim()) return '';
  const base = mimeType.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return base;
}

export function detectSafeImageFormat(buf) {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }

  // Safe SVG XML (strictly disallow scripts, foreignObject, inline event handlers, javascript:/data:text/html)
  if (!buf.includes(0x00)) {
    const text = buf.toString('utf8');
    const stripped = text
      .replace(/^\uFEFF/, '')
      .replace(/^\s*(?:<\?xml[\s\S]*?\?>\s*)?/i, '')
      .replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/g, '')
      .replace(/^\s*(?:<!DOCTYPE\s+svg[^>]*>\s*)?/i, '')
      .replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/g, '')
      .trim();

    if (/^<svg\b/i.test(stripped) && /<\/svg>\s*$/i.test(stripped)) {
      const unsafePatterns = [
        /<\s*script\b/i,
        /<\s*foreignObject\b/i,
        /<\s*iframe\b/i,
        /<\s*object\b/i,
        /<\s*embed\b/i,
        /\bon[a-z]+\s*=/i,
        /javascript\s*:/i,
        /vbscript\s*:/i,
        /data\s*:\s*text\/html/i,
      ];
      for (const pattern of unsafePatterns) {
        if (pattern.test(text)) {
          throw new Error('Unsafe SVG content rejected (active scripts or event handlers are forbidden)');
        }
      }
      return { ext: 'svg', mimeType: 'image/svg+xml' };
    }
  }

  throw new Error('Unsupported or invalid avatar image format (expected PNG, JPEG, WebP, or safe SVG)');
}

function decodeValidatedImage({ base64, mimeType = '', label = 'Avatar' } = {}) {
  if (typeof base64 !== 'string' || !base64.trim()) {
    throw new Error(`${label} base64 payload is required`);
  }

  let dataPart = base64.trim();
  let embeddedMime = '';
  const dataUrlMatch = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(dataPart);
  if (dataUrlMatch) {
    embeddedMime = dataUrlMatch[1];
    dataPart = dataUrlMatch[2];
  }
  const cleanB64 = dataPart.replace(/\s+/g, '');
  if (cleanB64.length > Math.ceil((MAX_AVATAR_BYTES * 4) / 3) + 16) {
    throw new Error(`${label} exceeds maximum size of ${MAX_AVATAR_BYTES} bytes (2MB)`);
  }

  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0) {
    throw new Error(`${label} payload decoded to empty buffer`);
  }
  if (buf.length > MAX_AVATAR_BYTES) {
    throw new Error(`${label} exceeds maximum size of ${MAX_AVATAR_BYTES} bytes (2MB)`);
  }

  const detected = detectSafeImageFormat(buf);
  const declared = normalizeDeclaredMime(mimeType || embeddedMime);
  if (declared && declared !== detected.mimeType) {
    throw new Error(`${label} MIME type mismatch: declared ${declared}, detected ${detected.mimeType}`);
  }

  return { buf, ext: detected.ext, mimeType: detected.mimeType };
}

function resolveWhitelistedImage(fileName, dirPath, validator) {
  if (!validator(fileName)) {
    return null;
  }
  try {
    const candidate = assertPathInside(dirPath, path.join(dirPath, fileName));
    if (fs.existsSync(candidate) && fs.existsSync(dirPath)) {
      const realRoot = fs.realpathSync(dirPath);
      const realTarget = fs.realpathSync(candidate);
      assertPathInside(realRoot, realTarget);
    }
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Validate and atomically save an avatar for a card, cleaning stale extensions
 * and updating the card frontmatter `avatar` field.
 *
 * @param {{ kind: 'character' | 'user', id: string, mimeType?: string, base64: string }} params
 * @param {object} [opts]
 */
export function saveAvatar({ kind, id, mimeType = '', base64 }, opts = {}) {
  assertValidKind(kind);
  if (!isValidId(id)) {
    throw new Error(`Invalid card id: ${String(id)}`);
  }
  const card = getCard(kind, id, opts);
  if (!card) {
    throw new Error(`Card not found: ${kind}/${id}`);
  }

  const { buf, ext, mimeType: detectedMime } = decodeValidatedImage({ base64, mimeType, label: 'Avatar' });

  const paths = getPaths(opts);
  ensureDirSync(paths.avatarsDir);
  const fileName = `${kind}-${id}.${ext}`;
  const filePath = assertPathInside(paths.avatarsDir, path.join(paths.avatarsDir, fileName));
  atomicWriteFileSync(filePath, buf);

  // Clean stale extensions for <kind>-<id>.*
  const exts = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
  for (const otherExt of exts) {
    if (otherExt === ext) continue;
    const stalePath = assertPathInside(paths.avatarsDir, path.join(paths.avatarsDir, `${kind}-${id}.${otherExt}`));
    if (fs.existsSync(stalePath)) {
      try {
        fs.unlinkSync(stalePath);
      } catch {
        // Best-effort cleanup
      }
    }
  }

  const updatedCard = saveCard(
    kind,
    {
      id,
      meta: { avatar: fileName },
      body: card.body,
    },
    opts,
  );

  return {
    fileName,
    mimeType: detectedMime,
    size: buf.length,
    filePath,
    card: updatedCard,
  };
}

/**
 * Resolve an avatar filename to a verified path inside avatarsDir.
 * Returns null if the filename fails whitelist validation or escapes avatarsDir.
 *
 * @param {string} fileName
 * @param {object} [opts]
 * @returns {string | null}
 */
export function resolveAvatarPath(fileName, opts = {}) {
  const paths = getPaths(opts);
  return resolveWhitelistedImage(fileName, paths.avatarsDir, isSafeAvatarFilename);
}

function getCardBackupPrefix(kind, id) {
  return `${kind}-${id}.`;
}

function pruneCardBackups(backupsDir, kind, id, maxBackups = MAX_CARD_BACKUPS) {
  let names;
  try {
    names = fs.readdirSync(backupsDir);
  } catch {
    return;
  }
  const prefix = getCardBackupPrefix(kind, id);
  const files = [];
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith('.md') || name.length <= prefix.length + 3) continue;
    const fullPath = assertPathInside(backupsDir, path.join(backupsDir, name));
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) {
        files.push({ name, fullPath, mtimeMs: stat.mtimeMs });
      }
    } catch {
      // Ignore concurrent removal
    }
  }
  if (files.length <= maxBackups) return;
  files.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
  const toRemove = files.length - maxBackups;
  for (let i = 0; i < toRemove; i += 1) {
    try {
      fs.unlinkSync(files[i].fullPath);
    } catch {
      // Ignore concurrent removal
    }
  }
}

/**
 * Create an atomic timestamped backup snapshot of an existing card under `backups/cards/`.
 * Returns `null` if the card does not exist. Automatically prunes oldest per-card snapshots
 * beyond `MAX_CARD_BACKUPS`.
 *
 * @param {'character' | 'user'} kind
 * @param {string} id
 * @param {object} [opts]
 * @returns {{ kind: string, id: string, fileName: string, filePath: string, bytes: number, createdAt: string } | null}
 */
export function backupCard(kind, id, opts = {}) {
  assertValidKind(kind);
  if (!isValidId(id)) {
    throw new Error(`Invalid card id: ${String(id)}`);
  }
  const existing = getCard(kind, id, opts);
  if (!existing) return null;

  const paths = getPaths(opts);
  ensureDirSync(paths.cardBackupsDir);
  const createdAt = new Date().toISOString();
  const stamp = createdAt.replace(/[:.]/g, '-');
  const suffix = crypto.randomBytes(3).toString('hex');
  const fileName = `${getCardBackupPrefix(kind, id)}${stamp}.${suffix}.md`;
  const filePath = assertPathInside(paths.cardBackupsDir, path.join(paths.cardBackupsDir, fileName));
  atomicWriteFileSync(filePath, existing.rawMarkdown);
  pruneCardBackups(paths.cardBackupsDir, kind, id, MAX_CARD_BACKUPS);

  return {
    kind,
    id,
    fileName,
    filePath,
    bytes: Buffer.byteLength(existing.rawMarkdown, 'utf8'),
    createdAt,
  };
}

/**
 * List saved backup snapshots for a card, sorted newest-first.
 *
 * @param {'character' | 'user'} kind
 * @param {string} id
 * @param {object} [opts]
 * @returns {Array<{ fileName: string, filePath: string, size: number, mtimeMs: number }>}
 */
export function listCardBackups(kind, id, opts = {}) {
  assertValidKind(kind);
  if (!isValidId(id)) {
    throw new Error(`Invalid card id: ${String(id)}`);
  }
  const paths = getPaths(opts);
  let names;
  try {
    names = fs.readdirSync(paths.cardBackupsDir);
  } catch {
    return [];
  }
  const prefix = getCardBackupPrefix(kind, id);
  const items = [];
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith('.md') || name.length <= prefix.length + 3) continue;
    const fullPath = assertPathInside(paths.cardBackupsDir, path.join(paths.cardBackupsDir, name));
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) {
        items.push({ fileName: name, filePath: fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    } catch {
      // Ignore concurrent removal
    }
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs || b.fileName.localeCompare(a.fileName));
  return items;
}

function resolveOwnedCardBackup(kind, id, backupFilename, opts = {}) {
  assertValidKind(kind);
  if (!isValidId(id)) {
    throw new Error(`Invalid card id: ${String(id)}`);
  }
  const fileName = typeof backupFilename === 'string' ? backupFilename.trim() : '';
  if (
    !fileName ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    path.isAbsolute(fileName) ||
    fileName.includes('..') ||
    fileName.includes('\0')
  ) {
    throw new Error(`Invalid backup filename: ${String(backupFilename)}`);
  }
  const expectedPrefix = getCardBackupPrefix(kind, id);
  if (
    !fileName.startsWith(expectedPrefix) ||
    !fileName.endsWith('.md') ||
    fileName.length <= expectedPrefix.length + 3
  ) {
    throw new Error(`Backup filename "${fileName}" does not belong to ${kind}/${id}`);
  }

  const paths = getPaths(opts);
  const filePath = assertPathInside(paths.cardBackupsDir, path.join(paths.cardBackupsDir, fileName));

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new Error(`Backup file not found: ${fileName}`);
  }

  if (fs.existsSync(paths.cardBackupsDir)) {
    const realRoot = fs.realpathSync(paths.cardBackupsDir);
    const realTarget = fs.realpathSync(filePath);
    assertPathInside(realRoot, realTarget);
  }

  if (!stat.isFile()) {
    throw new Error(`Backup path is not a regular file: ${fileName}`);
  }
  if (stat.size <= 0) {
    throw new Error(`Backup file is empty: ${fileName}`);
  }
  if (stat.size > MAX_CARD_BACKUP_BYTES) {
    throw new Error(`Backup file exceeds maximum size of ${MAX_CARD_BACKUP_BYTES} bytes: ${fileName}`);
  }

  return { fileName, filePath, stat };
}

/**
 * Read and parse a saved backup snapshot belonging to `<kind>/<id>` for previewing before restore.
 * Enforces strict filename ownership (`<kind>-<id>.*.md`), path-containment, symlink safety, and size cap.
 *
 * @param {'character' | 'user'} kind
 * @param {string} id
 * @param {string} backupFilename
 * @param {object} [opts]
 * @returns {{ kind: string, id: string, fileName: string, filePath: string, size: number, mtimeMs: number, rawMarkdown: string, card: object }}
 */
export function readCardBackup(kind, id, backupFilename, opts = {}) {
  const { fileName, filePath, stat } = resolveOwnedCardBackup(kind, id, backupFilename, opts);
  const rawMarkdown = fs.readFileSync(filePath, 'utf8');
  const parsed = parseYamlMd(rawMarkdown);
  const card = normalizeCard(kind, id, parsed, filePath, rawMarkdown);
  return {
    kind,
    id,
    fileName,
    filePath,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    rawMarkdown,
    card,
  };
}

// Markdown snapshots do not contain the image bytes. Restoring an older avatar
// reference (including an empty one) would let saveCard unlink today's only copy.
export function restoreCardMarkdown(kind, id, rawMarkdown, opts = {}) {
  const existing = getCard(kind, id, opts);
  const backedUpCurrent = existing ? backupCard(kind, id, opts) : null;
  const card = saveCard(kind, { id, rawMarkdown, meta: { avatar: existing?.avatar ?? '' } }, opts);
  return { card, backedUpCurrent };
}

/**
 * Atomically restore a card from an owned backup snapshot under `backups/cards/`.
 * Reads and validates the snapshot first, backs up the current card (if present),
 * and writes the restored card atomically while keeping `id` immutable.
 *
 * @param {'character' | 'user'} kind
 * @param {string} id
 * @param {string} backupFilename
 * @param {object} [opts]
 * @returns {{ ok: true, card: object, backedUpCurrent: object | null, restoredFrom: string, restoredFromPath: string }}
 */
export function restoreCardBackup(kind, id, backupFilename, opts = {}) {
  const snapshot = readCardBackup(kind, id, backupFilename, opts);
  const { card, backedUpCurrent } = restoreCardMarkdown(kind, id, snapshot.rawMarkdown, opts);

  return {
    ok: true,
    card,
    backedUpCurrent,
    restoredFrom: snapshot.fileName,
    restoredFromPath: snapshot.filePath,
  };
}

function normalizeWorkspaceScopeMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const byLookupKey = new Map();
  for (const [rawKey, v] of Object.entries(rawMap)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const canonicalKey = normalizeWorkspacePath(rawKey) || rawKey;
    const lookupKey = getWorkspaceLookupKey(canonicalKey) || canonicalKey;
    const existing = byLookupKey.get(lookupKey);
    if (!existing) {
      byLookupKey.set(lookupKey, { key: canonicalKey, entry: { ...v } });
      continue;
    }
    const existingMs = Date.parse(existing.entry?.updatedAt || '') || 0;
    const nextMs = Date.parse(v?.updatedAt || '') || 0;
    if (nextMs >= existingMs) {
      byLookupKey.set(lookupKey, { key: canonicalKey, entry: { ...existing.entry, ...v } });
    } else {
      byLookupKey.set(lookupKey, { key: existing.key, entry: { ...v, ...existing.entry } });
    }
  }
  const out = {};
  for (const { key, entry } of byLookupKey.values()) {
    out[key] = currentCardFields(entry);
  }
  return out;
}

function normalizeScopeMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const out = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = currentCardFields(v);
    }
  }
  return out;
}

// Only a card slot (including explicit null) can select or clear a persona.
// Obsolete keys alone never constitute a selection.
export function hasCardOverride(entry) {
  return Boolean(entry && typeof entry === 'object' && !Array.isArray(entry) && (
    (Object.hasOwn(entry, 'characterId') && entry.characterId !== undefined) ||
    (Object.hasOwn(entry, 'userId') && entry.userId !== undefined)
  ));
}

export function hasConversationBinding(entry) {
  return hasCardOverride(entry) || Boolean(
    entry?.paused || entry?.reanchorToken || entry?.claimedDraftToken || entry?.reflectionAckAt,
  );
}

function normalizePendingDraft(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const token = typeof raw.token === 'string' && raw.token.trim() ? raw.token.trim() : '';
  if (!token) {
    return null;
  }
  const draft = {
    token,
    workspacePath: raw.workspacePath ? normalizeWorkspacePath(raw.workspacePath) : '',
  };
  if (Object.prototype.hasOwnProperty.call(raw, 'characterId') && raw.characterId !== undefined) {
    if (raw.characterId === null) {
      draft.characterId = null;
    } else if (typeof raw.characterId === 'string' && isValidId(raw.characterId)) {
      draft.characterId = raw.characterId;
    }
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'userId') && raw.userId !== undefined) {
    if (raw.userId === null) {
      draft.userId = null;
    } else if (typeof raw.userId === 'string' && isValidId(raw.userId)) {
      draft.userId = raw.userId;
    }
  }
  if (!hasCardOverride(draft)) return null;
  draft.updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : null;
  draft.expiresAt = typeof raw.expiresAt === 'string' && raw.expiresAt ? raw.expiresAt : null;
  return draft;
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
    ...(Number.isSafeInteger(g.memoryRevision) && g.memoryRevision > 0 ? { memoryRevision: g.memoryRevision } : {}),
  };
  base.workspaces = normalizeWorkspaceScopeMap(raw.workspaces);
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
        }))
    : [];
  base.pendingDraft = normalizePendingDraft(raw.pendingDraft);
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

// A switch away and back during a single foreground turn must invalidate the
// previous target, even if no hook ran between the two binding changes.
function bumpMemoryRevision(next, before = {}) {
  if (['characterId', 'userId', 'paused', 'memoryPaused'].some(k => next[k] !== before[k])) {
    next.memoryRevision = Math.max(Date.now(), (Number(before.memoryRevision) || 0) + 1);
  }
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
}

/**
 * Update a single binding scope (`global` | `workspace` | `conversation`) with tri-state patch semantics:
 * - Only keys present on `patch` are modified.
 * - Value `'__inherit__'` or `undefined` deletes the override on workspace/conversation (sets `null` on global).
 * - Value `null` explicitly overrides to vanilla (`characterId`/`userId`).
 * - String value sets the explicit card ID.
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
  if (!Object.keys(patch).some(key => ['characterId', 'userId', 'paused', 'memoryPaused', 'reanchorToken', 'reflectionAckAt'].includes(key))) {
    return bindings;
  }
  const nowIso = new Date().toISOString();

  if (scope === 'global') {
    const before = { ...bindings.global };
    for (const key of ['characterId', 'userId']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        applyTriStateField(bindings.global, key, patch[key], true);
      }
    }
    bumpMemoryRevision(bindings.global, before);
    return writeBindings(bindings, opts);
  }

  if (scope === 'workspace') {
    const normalizedWs = normalizeWorkspacePath(workspacePath);
    if (!normalizedWs) {
      throw new Error('workspacePath is required for workspace scope');
    }
    const matched = findWorkspaceBindingEntry(bindings.workspaces, normalizedWs);
    const entry = matched?.entry ? { ...matched.entry } : {};
    if (matched && matched.key !== normalizedWs) {
      delete bindings.workspaces[matched.key];
    }
    for (const key of ['characterId', 'userId']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        applyTriStateField(entry, key, patch[key], false);
      }
    }
    bumpMemoryRevision(entry, matched?.entry);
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
  for (const key of ['characterId', 'userId']) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      applyTriStateField(entry, key, patch[key], false);
    }
  }
  if (Object.hasOwn(patch, 'memoryPaused')) {
    if (patch.memoryPaused) entry.memoryPaused = true;
    else delete entry.memoryPaused;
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
  bumpMemoryRevision(entry, bindings.conversations[convId]);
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

function coerceTimestampMs(now) {
  if (now instanceof Date) {
    const ms = now.getTime();
    return Number.isFinite(ms) ? ms : Date.now();
  }
  if (typeof now === 'number' && Number.isFinite(now)) {
    return now;
  }
  if (typeof now === 'string' && now.trim()) {
    const parsed = Date.parse(now);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }
  return Date.now();
}

function findConversationClaimingDraft(conversations, token) {
  if (!token || !conversations || typeof conversations !== 'object') return '';
  for (const [cid, entry] of Object.entries(conversations)) {
    if (entry && typeof entry === 'object' && entry.claimedDraftToken === token) {
      return cid;
    }
  }
  return '';
}

/**
 * Check whether a pendingDraft object is non-null, structurally valid, unexpired,
 * and matches the requested workspace. An empty string is unknown, null confirms no project.
 *
 * @param {object | null | undefined} draft
 * @param {{ workspacePath?: string | null, now?: Date | string | number, conversationId?: string, env?: object }} [params]
 * @returns {boolean}
 */
export function isPendingDraftValid(draft, { workspacePath = '', now, conversationId = '', env } = {}) {
  const normalized = normalizePendingDraft(draft);
  if (!hasCardOverride(normalized)) return false;
  if (!normalized.expiresAt) return false;

  const expiresMs = Date.parse(normalized.expiresAt);
  if (!Number.isFinite(expiresMs)) return false;

  const nowMs = coerceTimestampMs(now);
  if (nowMs >= expiresMs) return false;

  const draftWs = normalized.workspacePath;
  if (draftWs && workspacePath === null) return Boolean(scratchConversationId(draftWs, env));
  const targetWs = normalizeWorkspacePath(workspacePath || '');
  if (draftWs && targetWs && !isSameWorkspacePath(draftWs, targetWs)) {
    // Older panes copied the preceding chat's scratch folder into a draft.
    // Permit only a handoff to this chat's own scratch under the same brain.
    return Boolean(conversationId && scratchConversationId(draftWs, env) &&
      scratchConversationId(targetWs, env) === conversationId);
  }

  return true;
}

/**
 * Set or update the pre-selection draft for an upcoming new conversation (`bindings.pendingDraft`).
 * Uses tri-state semantics (`'__inherit__'` / `undefined` removes field, `null` forces vanilla/default,
 * string sets a card ID). When all override fields revert to inherit, clears `pendingDraft` to `null`.
 *
 * @param {{ patch?: Record<string, unknown>, workspacePath?: string | null, ttlMs?: number, now?: Date | string | number }} [params]
 * @param {object} [opts]
 * @returns {{ draft: object | null, bindings: object }}
 */
export function setPendingDraft(
  { patch = {}, workspacePath = '', ttlMs = DEFAULT_PENDING_DRAFT_TTL_MS, now } = {},
  opts = {},
) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('patch must be an object');
  }

  const bindings = readBindings(opts);
  const nowMs = coerceTimestampMs(now);
  const nowIso = new Date(nowMs).toISOString();
  const normalizedWs = normalizeWorkspacePath(workspacePath || '');

  const prev = bindings.pendingDraft;
  // An obsolete pane action must not renew or replace a real selection.
  if (!Object.hasOwn(patch, 'characterId') && !Object.hasOwn(patch, 'userId')) {
    const draft = isPendingDraftValid(prev, { workspacePath, now: nowMs, env: opts.env }) ? prev : null;
    return { draft, bindings };
  }
  const canMergePrev =
    prev &&
    isPendingDraftValid(prev, { workspacePath, now: nowMs, env: opts.env }) &&
    !findConversationClaimingDraft(bindings.conversations, prev.token);

  const draft = canMergePrev
    ? { ...prev }
    : {
        token: `draft_${crypto.randomBytes(6).toString('hex')}`,
        workspacePath: normalizedWs,
      };

  if (normalizedWs || workspacePath === null) {
    draft.workspacePath = normalizedWs;
  }

  for (const key of ['characterId', 'userId']) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      applyTriStateField(draft, key, patch[key], false);
    }
  }

  if (!hasCardOverride(draft)) {
    bindings.pendingDraft = null;
  } else {
    const parsedTtl = Number(ttlMs);
    const effectiveTtl =
      Number.isFinite(parsedTtl) && parsedTtl >= 0 ? parsedTtl : DEFAULT_PENDING_DRAFT_TTL_MS;
    draft.updatedAt = nowIso;
    draft.expiresAt = new Date(nowMs + effectiveTtl).toISOString();
    bindings.pendingDraft = draft;
  }

  const saved = writeBindings(bindings, opts);
  return {
    draft: saved.pendingDraft,
    bindings: saved,
  };
}

/**
 * Clear `bindings.pendingDraft` back to `null`.
 *
 * @param {object} [opts]
 * @returns {{ cleared: boolean, bindings: object }}
 */
export function clearPendingDraft(opts = {}) {
  const bindings = readBindings(opts);
  const hadDraft = bindings.pendingDraft !== null;
  bindings.pendingDraft = null;
  const saved = hadDraft ? writeBindings(bindings, opts) : bindings;
  return {
    cleared: hadDraft,
    bindings: saved,
  };
}

/**
 * Atomically promote a matching valid `pendingDraft` into `bindings.conversations[conversationId]`
 * with `claimedDraftToken`, and clear `bindings.pendingDraft`.
 *
 * @param {{ conversationId: string, workspacePath?: string, expectedToken?: string, waitForHook?: boolean, allowOverwrite?: boolean, now?: Date | string | number }} [params]
 * @param {object} [opts]
 * @returns {{ claimed: boolean, draft: object | null, bindings: object }}
 */
export function claimPendingDraft(
  { conversationId, workspacePath = '', expectedToken = '', waitForHook = false, allowOverwrite = false, now } = {},
  opts = {},
) {
  const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!convId) {
    throw new Error('conversationId is required for claimPendingDraft');
  }

  const bindings = readBindings(opts);
  const draft = bindings.pendingDraft;
  const nowMs = coerceTimestampMs(now);

  if (!hasCardOverride(draft) || (expectedToken && expectedToken !== draft.token)) {
    return { claimed: false, draft: null, bindings };
  }

  if (!isPendingDraftValid(draft, { workspacePath, now: nowMs, conversationId: convId, env: opts.env })) {
    // If expired globally (not merely a workspace mismatch), tidy up the stale draft.
    if (!isPendingDraftValid(draft, { workspacePath: '', now: nowMs })) {
      bindings.pendingDraft = null;
      const saved = writeBindings(bindings, opts);
      return { claimed: false, draft: null, bindings: saved };
    }
    return { claimed: false, draft: null, bindings };
  }

  const existingClaimer = findConversationClaimingDraft(bindings.conversations, draft.token);
  if (existingClaimer) {
    bindings.pendingDraft = null;
    const saved = writeBindings(bindings, opts);
    if (existingClaimer === convId) {
      return { claimed: true, draft, bindings: saved };
    }
    return { claimed: false, draft: null, bindings: saved };
  }

  const existingConv = bindings.conversations[convId];
  if (!allowOverwrite) {
    if (hasConversationBinding(existingConv)) return { claimed: false, draft: null, bindings };
    const runtime = readRuntime(convId, opts);
    if (runtime.claimedDraftToken !== draft.token) {
      // An ID can arrive before PreInvocation or belong to an old vanilla chat
      // with no runtime. Only a matching hook claim can settle that ambiguity.
      const env = opts.env ?? process.env;
      if (waitForHook || runtime.claimedDraftToken || runtime.active || runtime.hash ||
          runtime.userTurnCount || runtime.lastStepCount ||
          fs.existsSync(resolveConversationDbPath(convId, {}, env)) ||
          fs.existsSync(resolveTranscriptPath(convId, {}, env))) {
        return { claimed: false, draft: null, bindings };
      }
    }
  }

  const nowIso = new Date(nowMs).toISOString();
  const entry = existingConv ? { ...existingConv } : {};
  for (const key of ['characterId', 'userId']) {
    if (Object.prototype.hasOwnProperty.call(draft, key) && draft[key] !== undefined) {
      entry[key] = draft[key];
    }
  }
  entry.claimedDraftToken = draft.token;
  entry.updatedAt = nowIso;
  bindings.conversations[convId] = entry;
  bindings.pendingDraft = null;

  const saved = writeBindings(bindings, opts);
  return {
    claimed: true,
    draft,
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
    if (charId !== null && !isValidId(charId)) {
      throw new Error(`Invalid favorite characterId: ${String(charId)}`);
    }
    if (userId !== null && !isValidId(userId)) {
      throw new Error(`Invalid favorite userId: ${String(userId)}`);
    }

    const favId =
      typeof favorite.id === 'string' && favorite.id.trim()
        ? favorite.id.trim()
        : `fav_${crypto.randomBytes(4).toString('hex')}`;
    const label =
      typeof favorite.label === 'string' && favorite.label.trim() ? favorite.label.trim() : 'Favorite Preset';

    const entry = {
      id: favId,
      label,
      characterId: charId,
      userId,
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
        },
      },
      opts,
    );
    return { bindings: updated, favorite: found, scope: targetScope };
  }

  throw new Error(`Invalid manageFavorite action: ${String(action)}`);
}

function normalizeDismissedVersion(val) {
  if (typeof val !== 'string') return DEFAULT_SETTINGS.dismissedUpdateVersion;
  const trimmed = val.trim();
  if (!trimmed || /[\r\n\t\0]/.test(trimmed)) return '';
  return trimmed.slice(0, 64);
}

function normalizeMarketCustomFeeds(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  const seen = new Set();
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 2048 || /[\r\n\t\0]/.test(trimmed)) continue;
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname) continue;
    if (parsed.username || parsed.password) continue;
    parsed.hash = '';
    const canonical = parsed.toString();
    if (!seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
      if (out.length >= MAX_MARKET_CUSTOM_FEEDS) break;
    }
  }
  return out;
}

function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const intOr = (val, fallback, min, max = Infinity) => {
    const n = Number(val);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  };
  const boolOr = (val, fallback) => (typeof val === 'boolean' ? val : fallback);

  // Legacy fields such as `seededExamples` are intentionally tolerated and ignored.
  return {
    version: 1,
    language:
      typeof src.language === 'string' && src.language.trim()
        ? normalizeLanguage(src.language)
        : DEFAULT_SETTINGS.language,
    // v1.1 changes the default for every existing profile. Hooks never rewrite
    // settings. The next settings save persists the marker and any new choice.
    badgeStyleVersion: DEFAULT_SETTINGS.badgeStyleVersion,
    chatBadgeStyle: src.badgeStyleVersion === DEFAULT_SETTINGS.badgeStyleVersion
      && src.chatBadgeStyle === 'native_collapsible' ? 'native_collapsible' : DEFAULT_SETTINGS.chatBadgeStyle,
    reinjectOnCompact: boolOr(src.reinjectOnCompact, DEFAULT_SETTINGS.reinjectOnCompact),
    periodicAnchorTurns: intOr(src.periodicAnchorTurns, DEFAULT_SETTINGS.periodicAnchorTurns, 0),
    temporalAwareness: boolOr(src.temporalAwareness, DEFAULT_SETTINGS.temporalAwareness),
    reunionGapMinutes: intOr(src.reunionGapMinutes, DEFAULT_SETTINGS.reunionGapMinutes, 1),
    applyToSubagents: boolOr(src.applyToSubagents, DEFAULT_SETTINGS.applyToSubagents),
    memoryEnabled: boolOr(src.memoryEnabled, DEFAULT_SETTINGS.memoryEnabled),
    archiveEnabled: boolOr(src.archiveEnabled, DEFAULT_SETTINGS.archiveEnabled),
    memoryEpoch: intOr(src.memoryEpoch, 0, 0),
    // 1.0.x serialized its 3200 default on any settings change. Preserve
    // other saved limits, including 3200 once the new format is in use.
    memoryMaxChars: src.memoryEpoch === undefined && src.memoryMaxChars === 3200
      ? DEFAULT_MEMORY_MAX_CHARS : intOr(src.memoryMaxChars, DEFAULT_MEMORY_MAX_CHARS, 200),
    memoryRecentJournalCount: intOr(src.memoryRecentJournalCount, DEFAULT_SETTINGS.memoryRecentJournalCount, 0),
    // The three old recall switches now follow memoryEnabled. Ignore stale values.
    memoryDetailedJournals: boolOr(src.memoryDetailedJournals, DEFAULT_SETTINGS.memoryDetailedJournals),
    memoryCheckinDelayHours: intOr(src.memoryCheckinDelayHours, DEFAULT_SETTINGS.memoryCheckinDelayHours, 1, 168),
    memoryCheckinCooldownDays: intOr(src.memoryCheckinCooldownDays, DEFAULT_SETTINGS.memoryCheckinCooldownDays, 1, 90),
    memoryRecentDays: intOr(src.memoryRecentDays, DEFAULT_SETTINGS.memoryRecentDays, 1, 365),
    // Retire the original default nudge. Preserve deliberately configured intervals.
    reflectionSuggestTurns: src.memoryEpoch === undefined && src.reflectionSuggestTurns === 10
      ? 0 : intOr(src.reflectionSuggestTurns, DEFAULT_SETTINGS.reflectionSuggestTurns, 0),
    composerPillEnabled: boolOr(src.composerPillEnabled, DEFAULT_SETTINGS.composerPillEnabled),
    // v1.0.0 updates & Soul Market
    dismissedUpdateVersion: normalizeDismissedVersion(src.dismissedUpdateVersion),
    marketCustomFeeds: normalizeMarketCustomFeeds(src.marketCustomFeeds),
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
  const changed = merged.memoryEnabled !== current.memoryEnabled || merged.archiveEnabled !== current.archiveEnabled;
  merged.memoryEpoch = changed ? Math.max(Date.now(), current.memoryEpoch + 1) : current.memoryEpoch;
  atomicWriteJsonSync(paths.settingsFile, merged);
  return merged;
}

function normalizeRuntime(conversationId, raw) {
  const base = createDefaultRuntime(conversationId);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const numOr = (val, fallback) => (Number.isFinite(Number(val)) ? Number(val) : fallback);
  return {
    version: 1,
    conversationId: String(conversationId || raw.conversationId || ''),
    workspacePath: raw.workspacePath ? normalizeWorkspacePath(raw.workspacePath) : '',
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    active: Boolean(raw.active),
    characterId: typeof raw.characterId === 'string' ? raw.characterId : null,
    userId: typeof raw.userId === 'string' ? raw.userId : null,
    lastStepCount: numOr(raw.lastStepCount, 0),
    lastInvocationNum: numOr(raw.lastInvocationNum, 0),
    userTurnCount: numOr(raw.userTurnCount, 0),
    turnsSinceAnchor: numOr(raw.turnsSinceAnchor, 0),
    lastReanchorToken: numOr(raw.lastReanchorToken, 0),
    lastInteractionAt: typeof raw.lastInteractionAt === 'string' ? raw.lastInteractionAt : null,
    lastCompactMarker: typeof raw.lastCompactMarker === 'string' ? raw.lastCompactMarker : '',
    lastInputHash: typeof raw.lastInputHash === 'string' ? raw.lastInputHash
      : raw.lastUserInput && typeof raw.lastUserInput === 'string'
        ? crypto.createHash('sha256').update(raw.lastUserInput.trim().replace(/\r\n?/g, '\n')).digest('hex') : '',
    memoryTarget: typeof raw.memoryTarget === 'string' ? raw.memoryTarget : '',
    memoryDigest: typeof raw.memoryDigest === 'string' ? raw.memoryDigest : '',
    memoryParts: raw.memoryParts && typeof raw.memoryParts === 'object' ? raw.memoryParts : {},
    memoryGuard: typeof raw.memoryGuard === 'string' ? raw.memoryGuard : '',
    cliGuideHash: typeof raw.cliGuideHash === 'string' ? raw.cliGuideHash : '',
    memoryPaused: raw.memoryPaused === true,
    memoryTurn: raw.memoryTurn && typeof raw.memoryTurn === 'object' ? raw.memoryTurn : null,
    memoryQueue: Array.isArray(raw.memoryQueue) ? raw.memoryQueue.slice(-64) : [],
    memoryDropped: numOr(raw.memoryDropped, 0),
    lastDeliveryMode:
      raw.lastDeliveryMode === 'plain' || raw.lastDeliveryMode === 'metadata'
        ? raw.lastDeliveryMode
        : '',
    lastFullInjectStep:
      Number.isInteger(Number(raw.lastFullInjectStep)) && Number(raw.lastFullInjectStep) >= -1
        ? Number(raw.lastFullInjectStep)
        : -1,
    lastFullInjectVerified: Boolean(raw.lastFullInjectVerified),
    dropRetryCount:
      Number.isInteger(Number(raw.dropRetryCount)) && Number(raw.dropRetryCount) >= 0
        ? Number(raw.dropRetryCount)
        : 0,
    claimedDraftToken: typeof raw.claimedDraftToken === 'string' ? raw.claimedDraftToken : '',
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
      const stat = fs.lstatSync(fullPath);
      if (stat.isFile()) {
        files.push({ name, fullPath, mtimeMs: stat.mtimeMs, size: stat.size });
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
  // Inspect a small group of the oldest candidates. Prefer retired or fully
  // consumed runtime files so a delayed importer still has a chance to catch up.
  const candidates = files.slice(0, Math.min(files.length, toRemove + 16));
  const available = [];
  const waiting = [];
  for (const file of candidates) {
    if (available.length === toRemove) break;
    try {
      const state = file.size <= 128 * 1024 ? readMemoryJson(file.fullPath, {}) : {};
      let pending = state.memoryTurn && !state.memoryTurn.closedAt;
      if (!pending && state.memoryQueue?.length) {
        const done = archiveReceipts(file.name.slice(0, -5), opts);
        pending = state.memoryQueue.some(t => t && !done[t.ref]);
      }
      (pending ? waiting : available).push(file);
    } catch {
      available.push(file);
    }
  }
  const remove = available.concat(waiting).slice(0, toRemove);
  let pruned = 0;

  for (const file of remove) {
    try {
      fs.unlinkSync(file.fullPath);
      pruned += 1;
    } catch {
      // Ignore concurrent removal
    }
  }

  return { pruned, remaining: files.length - pruned };
}
