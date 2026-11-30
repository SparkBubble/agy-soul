import fs from 'node:fs';
import path from 'node:path';
import {
  assertPathInside,
  atomicWriteFileSync,
  atomicWriteJsonSync,
  ensureDirSync,
  safeReadTextSync,
} from './atomic-fs.mjs';
import {
  MAX_AVATAR_BYTES,
  resolveAvatarPath,
  resolveReferencePath,
  stageReferenceImage,
  writeAvatarFile,
} from './avatars.mjs';
import {
  DEFAULT_BINDINGS,
  INHERIT_SENTINEL,
  MAX_FAVORITES,
  bumpReanchorToken,
  createDefaultBindings,
  manageFavorite,
  readBindings,
  setBindingScope,
  writeBindings,
} from './bindings.mjs';
import { normalizeTags } from './hook-io.mjs';
import {
  getPairFilename,
  getPaths,
  isSafeAvatarFilename,
  isValidId,
  slugifyId,
} from './paths.mjs';
import {
  DEFAULT_SETTINGS,
  createDefaultRuntime,
  pruneRuntimeFiles,
  readRuntime,
  readSettings,
  saveSettings,
  writeRuntime,
} from './settings-runtime.mjs';
import { parseYamlMd, serializeYamlMd } from './yaml-md.mjs';

export {
  DEFAULT_BINDINGS,
  DEFAULT_SETTINGS,
  INHERIT_SENTINEL,
  MAX_AVATAR_BYTES,
  MAX_FAVORITES,
  bumpReanchorToken,
  createDefaultBindings,
  createDefaultRuntime,
  manageFavorite,
  pruneRuntimeFiles,
  readBindings,
  readRuntime,
  readSettings,
  resolveAvatarPath,
  resolveReferencePath,
  saveSettings,
  setBindingScope,
  stageReferenceImage,
  writeBindings,
  writeRuntime,
};

export const CARD_KINDS = Object.freeze(['character', 'user']);
export const VALID_MODES = Object.freeze(['companion', 'immersive']);

export const CHARACTER_FIELD_ORDER = Object.freeze([
  'schemaVersion',
  'id',
  'kind',
  'name',
  'tagline',
  'avatar',
  'defaultMode',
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

export const PAIR_FIELD_ORDER = Object.freeze([
  'schemaVersion',
  'characterId',
  'userId',
  'updatedAt',
]);

function assertValidKind(kind) {
  if (kind !== 'character' && kind !== 'user') {
    throw new Error(`Invalid card kind: ${String(kind)}. Expected "character" or "user".`);
  }
}

function getCardDir(kind, paths) {
  assertValidKind(kind);
  return kind === 'character' ? paths.charactersDir : paths.usersDir;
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
    tags: normalizeTags(meta.tags),
    createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : '',
    updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : '',
    body: typeof parsed?.body === 'string' ? parsed.body : '',
    rawMarkdown,
    filePath,
  };
  if (kind === 'character') {
    base.defaultMode = meta.defaultMode === 'immersive' ? 'immersive' : 'companion';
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
  ensureDirSync(paths.referencesDir);
  ensureDirSync(paths.memoriesDir);
  ensureDirSync(paths.sharedMemoriesDir);
  ensureDirSync(paths.pairMemoriesDir);
  ensureDirSync(paths.runtimeDir);

  if (!fs.existsSync(paths.bindingsFile)) {
    atomicWriteJsonSync(paths.bindingsFile, createDefaultBindings());
  }
  if (!fs.existsSync(paths.settingsFile)) {
    atomicWriteJsonSync(paths.settingsFile, { ...DEFAULT_SETTINGS });
  }
  return paths;
}

function buildSeedExamples(nowIso) {
  return [
    {
      kind: 'character',
      id: 'example-character',
      meta: {
        schemaVersion: 1,
        id: 'example-character',
        kind: 'character',
        name: '示例角色',
        tagline: '最小角色卡示例（可直接修改或删除）',
        avatar: '',
        defaultMode: 'companion',
        anchor: '{{char}}：简洁友好的对话搭档，自然称呼 {{user}}。',
        tags: ['example'],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      body: [
        '我是{{char}}，这是一张最小化的角色卡示例。',
        '',
        '- 说话风格：自然、清晰、简洁，可根据你的偏好自由改写。',
        '- 称呼方式：称呼用户为{{user}}。',
        '',
        '> 正文是完全自由的 Markdown，没有固定格式要求；不需要这张示例卡可以直接删除，不会再次自动生成。',
      ].join('\n'),
    },
    {
      kind: 'user',
      id: 'example-user',
      meta: {
        schemaVersion: 1,
        id: 'example-user',
        kind: 'user',
        name: '示例用户',
        tagline: '最小用户卡示例（可直接修改或删除）',
        avatar: '',
        tags: ['example'],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      body: [
        '我是{{user}}，这是一张最小化的用户卡示例。',
        '',
        '- 沟通偏好：直接给出重点，减少客套话。',
        '- 可按需补充你的身份背景、常用技术栈或希望角色记住的习惯。',
        '',
        '> 正文是完全自由的 Markdown；不需要可以直接修改或删除。',
      ].join('\n'),
    },
  ];
}

/**
 * Seed the 2 minimal example cards once (only when settings.seededExamples === false).
 * Marks settings.seededExamples = true afterwards so deleted example cards are never recreated.
 *
 * @param {object} [opts]
 * @returns {{ seeded: boolean, created: string[] }}
 */
export function seedExamplesIfNeeded(opts = {}) {
  const paths = ensureDataStore(opts);
  const settings = readSettings(opts);
  if (settings.seededExamples) {
    return { seeded: false, created: [] };
  }

  const nowIso = new Date().toISOString();
  const examples = buildSeedExamples(nowIso);
  const created = [];

  for (const ex of examples) {
    const dir = getCardDir(ex.kind, paths);
    const filePath = assertPathInside(dir, path.join(dir, `${ex.id}.md`));
    if (!fs.existsSync(filePath)) {
      const order = ex.kind === 'character' ? CHARACTER_FIELD_ORDER : USER_FIELD_ORDER;
      const raw = serializeYamlMd(ex.meta, ex.body, order);
      atomicWriteFileSync(filePath, raw);
      created.push(`${ex.kind}/${ex.id}`);
    }
  }

  saveSettings({ seededExamples: true }, opts);
  return { seeded: true, created };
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

function allocateUniqueId(dir, baseId) {
  let candidate = baseId;
  let counter = 2;
  while (fs.existsSync(path.join(dir, `${candidate}.md`))) {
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
 * @param {{ id?: string, rawMarkdown?: string, meta?: Record<string, unknown>, body?: string, createNew?: boolean }} input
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
    id = allocateUniqueId(dir, base);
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

  const cleanMeta = {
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
  };

  if (kind === 'character') {
    const modeInput =
      incomingMeta.defaultMode !== undefined ? incomingMeta.defaultMode : existing?.defaultMode;
    cleanMeta.defaultMode = modeInput === 'immersive' ? 'immersive' : 'companion';
    cleanMeta.anchor =
      typeof incomingMeta.anchor === 'string' ? incomingMeta.anchor : existing?.anchor || '';
  } else {
    delete cleanMeta.defaultMode;
    delete cleanMeta.anchor;
  }

  const body =
    input.body !== undefined
      ? String(input.body ?? '')
      : parsedBody !== undefined
        ? parsedBody
        : existing?.body ?? '';

  const fieldOrder = kind === 'character' ? CHARACTER_FIELD_ORDER : USER_FIELD_ORDER;
  const serialized = serializeYamlMd(cleanMeta, body, fieldOrder);
  const filePath = assertPathInside(dir, path.join(dir, `${id}.md`));
  atomicWriteFileSync(filePath, serialized);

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
    fs.unlinkSync(filePath);
  }

  // Remove owned avatar if no remaining card references it
  let removedAvatar = null;
  if (existing?.avatar && isSafeAvatarFilename(existing.avatar)) {
    if (!isAvatarReferencedByAnyCard(existing.avatar, opts)) {
      const avatarPath = resolveAvatarPath(existing.avatar, opts);
      if (avatarPath && fs.existsSync(avatarPath)) {
        try {
          fs.unlinkSync(avatarPath);
          removedAvatar = existing.avatar;
        } catch {
          // Best-effort cleanup
        }
      }
    }
  }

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

/**
 * Read a pair relationship note (`pairs/<charId>__<userId>.md`). Returns null if absent.
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {object} [opts]
 */
export function getPair(characterId, userId, opts = {}) {
  if (!isValidId(characterId) || !isValidId(userId)) return null;
  const paths = getPaths(opts);
  const filePath = assertPathInside(paths.pairsDir, path.join(paths.pairsDir, getPairFilename(characterId, userId)));
  const raw = safeReadTextSync(filePath, null);
  if (raw === null) return null;
  const parsed = parseYamlMd(raw);
  return {
    schemaVersion: 1,
    characterId,
    userId,
    updatedAt: typeof parsed.meta.updatedAt === 'string' ? parsed.meta.updatedAt : '',
    body: parsed.body,
    rawMarkdown: raw,
    filePath,
  };
}

/**
 * Atomically save a pair relationship note (`pairs/<charId>__<userId>.md`).
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {string} body
 * @param {object} [opts]
 */
export function savePair(characterId, userId, body = '', opts = {}) {
  if (!isValidId(characterId)) throw new Error(`Invalid characterId: ${String(characterId)}`);
  if (!isValidId(userId)) throw new Error(`Invalid userId: ${String(userId)}`);
  const paths = getPaths(opts);
  ensureDirSync(paths.pairsDir);
  const filePath = assertPathInside(paths.pairsDir, path.join(paths.pairsDir, getPairFilename(characterId, userId)));
  const updatedAt = new Date().toISOString();
  const meta = {
    schemaVersion: 1,
    characterId,
    userId,
    updatedAt,
  };
  const bodyStr = typeof body === 'string' ? body : '';
  const rawMarkdown = serializeYamlMd(meta, bodyStr, PAIR_FIELD_ORDER);
  atomicWriteFileSync(filePath, rawMarkdown);
  return {
    ...meta,
    body: bodyStr,
    rawMarkdown,
    filePath,
  };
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

  const written = writeAvatarFile({ kind, id, mimeType, base64 }, opts);
  const updatedCard = saveCard(
    kind,
    {
      id,
      meta: { avatar: written.fileName },
      body: card.body,
    },
    opts,
  );

  return {
    ...written,
    card: updatedCard,
  };
}
