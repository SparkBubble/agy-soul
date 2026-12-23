import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  checkedPath, hasMissingIdentity, isMemoryPair, sharedMemoryFile as resolveSharedFilePath, withMemoryLock,
} from './memory-storage.mjs';
import {
  atomicWriteFileSync,
  ensureDirSync,
  safeReadTextSync,
} from './atomic-fs.mjs';
import { getLegacyPairNotice, resolvePairMemoryDir } from './pairs.mjs';
import { isValidId } from './paths.mjs';

const HEADER_LINE_REGEX = /^\s*<!--\s*soul-entry\b([\s\S]*?)-->\s*$/;
const ATTR_REGEX = /([a-zA-Z0-9_-]+)=(?:"([^"]*)"|'([^']*)')/g;
const ENGLISH_WORD_REGEX = /[a-z0-9][a-z0-9_-]{1,}/g;
const CJK_RUN_REGEX = /[\u4e00-\u9fff]+/g;
const CJK_PARTICLE_SPLIT_REGEX = /[的了吗呢吧啊呀哦嘛啦哈嗯]+/;

const DEFAULT_MEMORY_MAX_CHARS = 3200;
const DEFAULT_RECENT_JOURNAL_COUNT = 5;
const SHARED_BUDGET_RATIO = 0.35;
const CORE_BUDGET_RATIO = 0.35;
const MAX_FLASHBACK_ENTRIES = 2;
const MAX_FLASHBACK_ENTRY_CHARS = 420;

const EN_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'so', 'as', 'at', 'by', 'for', 'from',
  'in', 'into', 'of', 'off', 'on', 'onto', 'out', 'over', 'to', 'under', 'up', 'with',
  'about', 'after', 'before', 'between', 'during', 'through', 'without',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'done', 'doing', 'have', 'has', 'had', 'having',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
  'not', 'no', 'yes', 'ok', 'okay', 'hi', 'hello', 'hey', 'please', 'thanks', 'thank',
  'me', 'my', 'we', 'our', 'you', 'your', 'he', 'his', 'she', 'her', 'it', 'its',
  'they', 'them', 'their', 'this', 'that', 'these', 'those',
  'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how',
  'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
  'only', 'own', 'same', 'than', 'too', 'very', 'just', 'now', 'then', 'here', 'there',
  'also', 'still', 'again', 'once', 'well', 'much', 'many', 'one', 'two',
  'get', 'got', 'make', 'let', 'use', 'using', 'used', 'need', 'want', 'like', 'know',
  'think', 'see', 'look', 'try', 'help', 'tell', 'give', 'take', 'come', 'go',
]);

const ZH_STOP_BIGRAMS = new Set([
  '我们', '你们', '他们', '她们', '它们', '自己', '大家',
  '这个', '那个', '这些', '那些', '这里', '那里', '这样', '那样', '这种', '那种',
  '什么', '怎么', '怎样', '为什么', '哪里', '哪个', '哪些', '多少',
  '可以', '能够', '应该', '必须', '需要', '想要', '希望', '觉得', '认为', '知道',
  '一下', '一个', '一些', '一点', '一起', '一直', '一定', '已经', '现在', '刚才',
  '今天', '昨天', '明天', '时候', '东西', '事情', '问题', '地方', '方面',
  '不是', '没有', '不会', '不能', '不要', '不用', '还没', '就是', '还是', '都是',
  '因为', '所以', '如果', '但是', '不过', '虽然', '然后', '或者', '而且', '以及',
  '帮我', '帮忙', '请问', '谢谢', '你好', '您好', '好的', '没关系', '当然', '其实',
]);

function coerceDate(input) {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? new Date() : input;
  }
  if (typeof input === 'string' || typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  return new Date();
}

function formatLocalDate(now = new Date()) {
  const d = coerceDate(now);
  const yyyy = String(d.getFullYear()).padStart(4, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function sanitizeHeaderAttr(val) {
  let s = String(val ?? '')
    .replace(/[\r\n\0\t]+/g, ' ')
    .replace(/"/g, "'")
    .replace(/<!--/g, '');
  while (s.includes('-->')) {
    s = s.replaceAll('-->', '->');
  }
  return s.trim();
}

function normalizeTags(input) {
  if (Array.isArray(input)) {
    const out = [];
    const seen = new Set();
    for (const item of input) {
      const cleaned = sanitizeHeaderAttr(String(item ?? '').replace(/[,，]+/g, ' '));
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    }
    return out;
  }
  if (typeof input === 'string' && input.trim()) {
    return normalizeTags(input.split(/[,，]/));
  }
  return [];
}

function normalizeBody(content) {
  return String(content ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

function getFileMtimeIso(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    return stat.mtime.toISOString();
  } catch {
    return null;
  }
}

function ensureMtimeNotBehindWrite(filePath, writeDate) {
  try {
    const stat = fs.statSync(filePath);
    const targetMs = writeDate.getTime();
    if (stat.mtimeMs < targetMs) {
      fs.utimesSync(filePath, writeDate, writeDate);
      return writeDate.toISOString();
    }
    return stat.mtime.toISOString();
  } catch {
    return writeDate.toISOString();
  }
}

function resolvePairCoreFilePath(characterId, userId, opts = {}) {
  const pairDir = resolvePairMemoryDir(characterId, userId, opts);
  return checkedPath(pairDir, 'core.md');
}

function resolvePairJournalFilePath(characterId, userId, opts = {}) {
  const pairDir = resolvePairMemoryDir(characterId, userId, opts);
  return checkedPath(pairDir, 'journal.md');
}

function sortJournalEntries(entries) {
  return [...entries].sort((a, b) => {
    const dateA = String(a?.date || '');
    const dateB = String(b?.date || '');
    if (dateA !== dateB) {
      return dateB.localeCompare(dateA);
    }
    return 0;
  });
}

function parseHeaderAttrs(attrStr) {
  const attrs = {};
  ATTR_REGEX.lastIndex = 0;
  let match;
  while ((match = ATTR_REGEX.exec(attrStr)) !== null) {
    const key = match[1];
    const value = match[2] !== undefined ? match[2] : match[3] ?? '';
    attrs[key] = value;
  }
  return attrs;
}

/**
 * Generate a unique journal entry ID: `m_YYYYMMDD_HHMM_<4hex>`.
 *
 * @param {Date | string | number} [now=new Date()]
 * @returns {string}
 */
export function generateEntryId(now = new Date()) {
  const d = coerceDate(now);
  const yyyy = String(d.getFullYear()).padStart(4, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const hex = crypto.randomBytes(2).toString('hex');
  return `m_${yyyy}${mm}${dd}_${hh}${min}_${hex}`;
}

/**
 * Parse `journal.md` into structured journal entries.
 * Each entry begins with an HTML comment header:
 *   `<!-- soul-entry id="..." date="YYYY-MM-DD" pinned="true|false" tags="a,b" conv="..." -->`
 * followed by arbitrary multi-line Markdown content.
 *
 * @param {string} raw
 * @returns {Array<{ id: string, date: string, pinned: boolean, tags: string[], conv: string, content: string }>}
 */
export function parseJournalMd(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];

  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const entries = [];
  let currentAttrs = null;
  let currentBodyLines = [];

  const flush = () => {
    if (!currentAttrs) return;
    const content = currentBodyLines.join('\n').trim();
    const rawId = typeof currentAttrs.id === 'string' ? currentAttrs.id.trim() : '';
    const date = typeof currentAttrs.date === 'string' ? currentAttrs.date.trim() : '';
    // Only older, hand-written entries need a generated ID.
    const id = rawId || 'm_legacy_' + crypto.createHash('sha256')
      .update(`${date}\n${content}\n${entries.length}`).digest('hex').slice(0, 8);

    entries.push({
      id,
      date,
      pinned: String(currentAttrs.pinned || '').trim().toLowerCase() === 'true',
      tags: normalizeTags(currentAttrs.tags || ''),
      conv: typeof currentAttrs.conv === 'string' ? currentAttrs.conv.trim() : '',
      content,
    });
  };

  for (const line of lines) {
    const match = HEADER_LINE_REGEX.exec(line);
    if (match) {
      flush();
      currentAttrs = parseHeaderAttrs(match[1]);
      currentBodyLines = [];
    } else if (currentAttrs) {
      currentBodyLines.push(line);
    }
  }
  flush();

  return entries;
}

/**
 * Serialize journal entries back into canonical `journal.md` Markdown.
 * Sanitizes header attributes against `-->`, `"`, and newlines while preserving entry body.
 *
 * @param {Array<{ id?: string, date?: string, pinned?: boolean, tags?: string[] | string, conv?: string, content?: string }>} entries
 * @returns {string}
 */
export function serializeJournalMd(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return '';

  const blocks = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const id = sanitizeHeaderAttr(entry.id) || generateEntryId();
    const date = sanitizeHeaderAttr(entry.date);
    const pinned = entry.pinned ? 'true' : 'false';
    const tags = normalizeTags(entry.tags).join(',');
    const conv = sanitizeHeaderAttr(entry.conv);
    const body = normalizeBody(entry.content);

    const header = `<!-- soul-entry id="${id}" date="${date}" pinned="${pinned}" tags="${tags}" conv="${conv}" -->`;
    blocks.push(body ? `${header}\n${body}` : header);
  }

  return blocks.length > 0 ? `${blocks.join('\n\n')}\n` : '';
}

/**
 * Read cross-character shared user facts (`memory-v2/shared/<userId>.md`).
 * Fail-open on missing file or invalid ID.
 *
 * @param {string} userId
 * @param {object} [opts={}]
 */
export function getSharedMemory(userId, opts = {}) {
  if (!isValidId(userId)) {
    return {
      userId: typeof userId === 'string' ? userId : '',
      content: '',
      exists: false,
      updatedAt: null,
      filePath: '',
    };
  }
  const filePath = resolveSharedFilePath(userId, opts);
  const raw = safeReadTextSync(filePath, null);
  if (raw === null) {
    return {
      userId,
      content: '',
      exists: false,
      updatedAt: null,
      filePath,
    };
  }
  return {
    userId,
    content: raw,
    exists: true,
    updatedAt: getFileMtimeIso(filePath),
    filePath,
  };
}

/**
 * Atomically save cross-character shared user facts (`memory-v2/shared/<userId>.md`).
 * Validates `isValidId(userId)` and path confinement.
 *
 * @param {string} userId
 * @param {string} content
 * @param {object} [opts={}]
 */
export function saveSharedMemory(userId, content, opts = {}) {
  return withMemoryLock(opts, () => saveSharedMemoryLocked(userId, content, opts));
}

function saveSharedMemoryLocked(userId, content, opts) {
  if (!isValidId(userId)) {
    throw new Error(`Invalid userId: ${String(userId)}`);
  }
  const filePath = resolveSharedFilePath(userId, opts);
  const text = typeof content === 'string' ? content : '';
  const writeDate = new Date();
  atomicWriteFileSync(filePath, text);
  const updatedAt = ensureMtimeNotBehindWrite(filePath, writeDate);
  return {
    userId,
    content: text,
    updatedAt,
    filePath,
  };
}

/**
 * Read character×user core impression memory (`memory-v2/pairs/<pairKey>/core.md`).
 * Fail-open on missing file or invalid IDs.
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {object} [opts={}]
 */
export function getPairCoreMemory(characterId, userId, opts = {}) {
  if (!isMemoryPair(characterId, userId)) {
    return {
      characterId: typeof characterId === 'string' ? characterId : '',
      userId: typeof userId === 'string' ? userId : '',
      content: '',
      exists: false,
      updatedAt: null,
      filePath: '',
    };
  }
  const filePath = resolvePairCoreFilePath(characterId, userId, opts);
  const raw = safeReadTextSync(filePath, null);
  if (raw === null) {
    return {
      characterId,
      userId,
      content: '',
      exists: false,
      updatedAt: null,
      filePath,
    };
  }
  return {
    characterId,
    userId,
    content: raw,
    exists: true,
    updatedAt: getFileMtimeIso(filePath),
    filePath,
  };
}

/**
 * Atomically save character×user core impression memory (`memory-v2/pairs/<pairKey>/core.md`).
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {string} content
 * @param {object} [opts={}]
 */
export function savePairCoreMemory(characterId, userId, content, opts = {}) {
  return withMemoryLock(opts, () => savePairCoreMemoryLocked(characterId, userId, content, opts));
}

function savePairCoreMemoryLocked(characterId, userId, content, opts) {
  if (!isValidId(characterId)) {
    throw new Error(`Invalid characterId: ${String(characterId)}`);
  }
  if (userId !== null && !isValidId(userId)) {
    throw new Error(`Invalid userId: ${String(userId)}`);
  }
  const pairDir = resolvePairMemoryDir(characterId, userId, opts);
  ensureDirSync(pairDir);
  const filePath = resolvePairCoreFilePath(characterId, userId, opts);
  const text = typeof content === 'string' ? content : '';
  const writeDate = new Date();
  atomicWriteFileSync(filePath, text);
  const updatedAt = ensureMtimeNotBehindWrite(filePath, writeDate);
  return {
    characterId,
    userId,
    content: text,
    updatedAt,
    filePath,
  };
}

/**
 * List journal entries for `<pairKey>`, sorted reverse chronologically
 * by `date desc`, preserving newest-first order within the same day.
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {object} [opts={}]
 */
export function listJournalEntries(characterId, userId, opts = {}) {
  if (!isMemoryPair(characterId, userId)) return [];
  const filePath = resolvePairJournalFilePath(characterId, userId, opts);
  const raw = safeReadTextSync(filePath, null);
  if (raw === null) return [];
  return sortJournalEntries(parseJournalMd(raw));
}

// Share one parsed journal within a single invocation or Studio response.
// All mutation paths still call listJournalEntries directly for a fresh read.
const JOURNAL_VIEW = Symbol('journalView');

export function createMemoryReadScope(opts) {
  return { ...opts, [JOURNAL_VIEW]: {} };
}

function readJournalView(characterId, userId, opts) {
  const view = opts[JOURNAL_VIEW];
  if (!view) return listJournalEntries(characterId, userId, opts);
  if (view.characterId !== characterId || view.userId !== userId) {
    const entries = listJournalEntries(characterId, userId, opts);
    Object.assign(view, { characterId, userId, entries });
  }
  return view.entries;
}

// A change to a different entry in the same Markdown file is not a conflict.
// Check the exact entry from the read used for the write, including metadata.
export function journalEntryRevision({ id, date, pinned, tags, conv, content }) {
  return crypto.createHash('sha256')
    .update(JSON.stringify([id, date, pinned, tags, conv, content]))
    .digest('hex');
}

function checkJournalRevision(entry, opts) {
  if (typeof opts.expectedRevision !== 'string') return;
  if (entry && journalEntryRevision(entry) === opts.expectedRevision) return;
  throw Object.assign(new Error('The journal entry changed or was deleted. Review it before saving.'), {
    code: 'ERR_JOURNAL_CHANGED',
  });
}

function writeJournalEntries(characterId, userId, entries, opts = {}) {
  const pairDir = resolvePairMemoryDir(characterId, userId, opts);
  ensureDirSync(pairDir);
  const filePath = resolvePairJournalFilePath(characterId, userId, opts);
  const sorted = sortJournalEntries(entries);
  const serialized = serializeJournalMd(sorted);
  const writeDate = new Date();
  atomicWriteFileSync(filePath, serialized);
  const updatedAt = ensureMtimeNotBehindWrite(filePath, writeDate);
  return {
    entries: sorted,
    updatedAt,
    filePath,
  };
}

/**
 * Add a new first-person journal entry for `<pairKey>`.
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {{ content: string, date?: string, pinned?: boolean, tags?: string[] | string, conv?: string, now?: Date | string | number }} input
 * @param {object} [opts={}]
 */
export function addJournalEntry(characterId, userId, input, opts = {}) {
  return withMemoryLock(opts, () => addJournalEntryLocked(characterId, userId, input, opts));
}

function addJournalEntryLocked(characterId, userId, input, opts) {
  if (!isValidId(characterId)) {
    throw new Error(`Invalid characterId: ${String(characterId)}`);
  }
  if (userId !== null && !isValidId(userId)) {
    throw new Error(`Invalid userId: ${String(userId)}`);
  }
  if (!input || typeof input !== 'object') {
    throw new Error('Journal entry payload is required');
  }
  const content = normalizeBody(input.content);
  if (!content) {
    throw new Error('Journal entry content must not be empty');
  }

  const nowDate = coerceDate(input.now);
  const existing = listJournalEntries(characterId, userId, opts);
  const existingIds = new Set(existing.map((e) => e.id));
  let id = generateEntryId(nowDate);
  while (existingIds.has(id)) {
    id = generateEntryId(nowDate);
  }

  const dateStr =
    typeof input.date === 'string' && sanitizeHeaderAttr(input.date)
      ? sanitizeHeaderAttr(input.date)
      : formatLocalDate(nowDate);

  const entry = {
    id,
    date: dateStr,
    pinned: Boolean(input.pinned),
    tags: normalizeTags(input.tags),
    conv: sanitizeHeaderAttr(input.conv || ''),
    content,
  };

  // Prepend so newest entries appear first within the same day after stable sort.
  const result = writeJournalEntries(characterId, userId, [entry, ...existing], opts);
  return {
    entry,
    entries: result.entries,
    updatedAt: result.updatedAt,
    filePath: result.filePath,
  };
}

/**
 * Update an existing journal entry by ID.
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {string} id
 * @param {{ content?: string, date?: string, pinned?: boolean, tags?: string[] | string, conv?: string }} patch
 * @param {object} [opts={}]
 */
export function updateJournalEntry(characterId, userId, id, patch = {}, opts = {}) {
  if (!patch || typeof patch !== 'object') throw new Error('Journal update patch must be an object');
  return patchJournalEntry(characterId, userId, id, () => patch, opts);
}

function readJournalForEdit(characterId, userId, id, opts) {
  if (!isValidId(characterId)) throw new Error(`Invalid characterId: ${String(characterId)}`);
  if (userId !== null && !isValidId(userId)) throw new Error(`Invalid userId: ${String(userId)}`);
  const targetId = typeof id === 'string' ? id.trim() : '';
  if (!targetId) throw new Error('Journal entry id is required');

  const existing = listJournalEntries(characterId, userId, opts);
  const idx = existing.findIndex((e) => e.id === targetId);
  checkJournalRevision(existing[idx], opts);
  return { existing, idx, targetId };
}

function patchJournalEntry(characterId, userId, id, getPatch, opts) {
  return withMemoryLock(opts, () => patchJournalEntryLocked(characterId, userId, id, getPatch, opts));
}

function patchJournalEntryLocked(characterId, userId, id, getPatch, opts) {
  const { existing, idx, targetId } = readJournalForEdit(characterId, userId, id, opts);
  if (idx < 0) {
    throw new Error(`Journal entry not found: ${targetId}`);
  }

  const prev = existing[idx];
  const patch = getPatch(prev);
  let nextContent = prev.content;
  if (Object.prototype.hasOwnProperty.call(patch, 'content')) {
    const cleaned = normalizeBody(patch.content);
    if (!cleaned) {
      throw new Error('Journal entry content must not be empty');
    }
    nextContent = cleaned;
  }

  const nextEntry = {
    id: prev.id,
    date: Object.prototype.hasOwnProperty.call(patch, 'date')
      ? sanitizeHeaderAttr(patch.date) || prev.date
      : prev.date,
    pinned: Object.prototype.hasOwnProperty.call(patch, 'pinned')
      ? Boolean(patch.pinned)
      : prev.pinned,
    tags: Object.prototype.hasOwnProperty.call(patch, 'tags')
      ? normalizeTags(patch.tags)
      : prev.tags,
    conv: Object.prototype.hasOwnProperty.call(patch, 'conv')
      ? sanitizeHeaderAttr(patch.conv)
      : prev.conv,
    content: nextContent,
  };

  const nextList = [...existing];
  nextList[idx] = nextEntry;
  const result = writeJournalEntries(characterId, userId, nextList, opts);
  return {
    entry: nextEntry,
    entries: result.entries,
    updatedAt: result.updatedAt,
    filePath: result.filePath,
  };
}

/**
 * Delete a journal entry by ID.
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {string} id
 * @param {object} [opts={}]
 */
export function deleteJournalEntry(characterId, userId, id, opts = {}) {
  return withMemoryLock(opts, () => deleteJournalEntryLocked(characterId, userId, id, opts));
}

function deleteJournalEntryLocked(characterId, userId, id, opts) {
  const { existing, targetId } = readJournalForEdit(characterId, userId, id, opts);
  const filtered = existing.filter((e) => e.id !== targetId);
  const deleted = filtered.length < existing.length;

  if (!deleted) {
    const filePath = resolvePairJournalFilePath(characterId, userId, opts);
    return {
      deleted: false,
      id: targetId,
      entries: existing,
      updatedAt: getFileMtimeIso(filePath),
      filePath,
    };
  }

  const result = writeJournalEntries(characterId, userId, filtered, opts);
  return {
    deleted: true,
    id: targetId,
    entries: result.entries,
    updatedAt: result.updatedAt,
    filePath: result.filePath,
  };
}

/**
 * Set or toggle the `pinned` flag on a journal entry.
 * If `pinned` is a boolean, sets it explicitly; otherwise toggles the current value.
 *
 * @param {string} characterId
 * @param {string} userId
 * @param {string} id
 * @param {boolean | object} [pinned]
 * @param {object} [opts={}]
 */
export function togglePinJournalEntry(characterId, userId, id, pinned, opts = {}) {
  const resolvedOpts = pinned && typeof pinned === 'object' ? pinned : opts;
  return patchJournalEntry(characterId, userId, id, entry => ({
    pinned: typeof pinned === 'boolean' ? pinned : !entry.pinned,
  }), resolvedOpts);
}

function maxIsoTimestamp(candidates) {
  let bestIso = null;
  let bestMs = -Infinity;
  for (const ts of candidates) {
    if (typeof ts !== 'string' || !ts) continue;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms;
      bestIso = ts;
    }
  }
  return bestIso;
}

/**
 * Aggregate shared memory, pair core memory, journal entries, and summary statistics.
 *
 * @param {{ characterId?: string | null, userId?: string | null }} [params={}]
 * @param {object} [opts={}]
 */
export function getMemoryBundle({ characterId = null, userId = null } = {}, opts = {}) {
  const validCharId = isValidId(characterId) ? characterId : null;
  const validUserId = isValidId(userId) ? userId : null;

  const sharedRes = validUserId
    ? getSharedMemory(validUserId, opts)
    : { content: '', exists: false, updatedAt: null };

  const coreRes =
    isMemoryPair(validCharId, userId)
      ? getPairCoreMemory(validCharId, validUserId, opts)
      : { content: '', exists: false, updatedAt: null };

  const journal =
    isMemoryPair(validCharId, userId) ? readJournalView(validCharId, validUserId, opts) : [];
  const journalUpdatedAt =
    isMemoryPair(validCharId, userId)
      ? getFileMtimeIso(resolvePairJournalFilePath(validCharId, validUserId, opts))
      : null;

  const sharedChars = sharedRes.content.length;
  const coreChars = coreRes.content.length;
  const pinnedCount = journal.reduce((acc, e) => acc + (e.pinned ? 1 : 0), 0);
  const latestUpdatedAt = maxIsoTimestamp([sharedRes.updatedAt, coreRes.updatedAt, journalUpdatedAt]);
  const legacyPair = getLegacyPairNotice(validCharId, validUserId, opts);

  return {
    characterId: validCharId,
    userId: validUserId,
    ...(legacyPair ? { legacyPair } : {}),
    shared: {
      content: sharedRes.content,
      exists: sharedRes.exists,
      updatedAt: sharedRes.updatedAt,
      charCount: sharedChars,
    },
    core: {
      content: coreRes.content,
      exists: coreRes.exists,
      updatedAt: coreRes.updatedAt,
      charCount: coreChars,
    },
    journal,
    stats: {
      sharedChars,
      coreChars,
      journalCount: journal.length,
      pinnedCount,
      latestUpdatedAt,
    },
  };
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
  const files = isValidId(userId) ? [resolveSharedFilePath(userId, opts)] : [];
  if (isMemoryPair(characterId, userId)) {
    files.push(resolvePairCoreFilePath(characterId, userId, opts), resolvePairJournalFilePath(characterId, userId, opts));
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
 * nor any of the up to 3 memory files' `mtimeMs` (`statSync` only, zero file reads) is `>= pendingAt`.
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

function trimTextToCap(text, maxLen) {
  if (maxLen <= 0) return { text: '', truncated: text.length > 0 };
  if (text.length <= maxLen) return { text, truncated: false };
  if (maxLen === 1) return { text: '…', truncated: true };

  const sliceLimit = maxLen - 1;
  const candidate = text.slice(0, sliceLimit);
  const minSoftBreak = Math.floor(sliceLimit * 0.7);
  let cutAt = -1;
  for (let i = candidate.length - 1; i >= minSoftBreak; i -= 1) {
    const ch = candidate[i];
    if (ch === '\n' || ch === '。' || ch === '！' || ch === '？' || ch === '.' || ch === '!' || ch === '?') {
      cutAt = i + (ch === '\n' ? 0 : 1);
      break;
    }
  }
  const finalBody = (cutAt > 0 ? candidate.slice(0, cutAt) : candidate).trimEnd();
  return {
    text: `${finalBody}…`,
    truncated: true,
  };
}

function formatJournalSnapshotLine(entry) {
  const pinMark = entry.pinned ? ' 📌' : '';
  const datePart = entry.date ? `[${entry.date}${pinMark}]` : entry.pinned ? '[📌]' : '';
  const tagPart =
    Array.isArray(entry.tags) && entry.tags.length > 0
      ? ` (${entry.tags.map((tag) => `#${tag}`).join(' ')})`
      : '';
  const meta = `${datePart}${tagPart}`.trim();
  return meta ? `- ${meta} ${entry.content}` : `- ${entry.content}`;
}

/**
 * Build the budget-capped memory snapshot injected inside `<soul_memory>` on full prompt compilation.
 *
 * Budget policy (`settings.memoryMaxChars`, default 3200):
 * - Shared user facts (`memory-v2/shared/<userId>.md`): <= 35% of budget
 * - Pair core impressions (`memory-v2/pairs/<pairKey>/core.md`): <= 35% of budget
 * - Remaining budget: pinned journal entries first, then newest non-pinned entries up to
 *   `settings.memoryRecentJournalCount` (default 5), stopping cleanly at entry boundary
 *   without ever chopping mid-sentence.
 *
 * @param {{ resolved?: object | null, settings?: object | null, opts?: object }} [params={}]
 */
export function buildMemorySnapshot({ resolved = null, settings = null, opts = {} } = {}) {
  const enabled = settings?.memoryEnabled !== false;
  const emptyStats = {
    sharedIncluded: false,
    coreIncluded: false,
    pinnedIncluded: 0,
    recentIncluded: 0,
  };

  if (!enabled || !resolved || !resolved.active || hasMissingIdentity(resolved)) {
    return {
      enabled,
      memoryBlock: '',
      memorySnapshotHash: '',
      includedIds: [],
      charCount: 0,
      truncated: false,
      stats: emptyStats,
    };
  }

  const characterId = resolved.character?.id ?? resolved.characterId ?? null;
  const userId = resolved.user?.id ?? resolved.userId ?? null;
  if (!characterId && !userId) {
    return {
      enabled,
      memoryBlock: '',
      memorySnapshotHash: '',
      includedIds: [],
      charCount: 0,
      truncated: false,
      stats: emptyStats,
    };
  }

  const maxChars =
    Number.isInteger(settings?.memoryMaxChars) && settings.memoryMaxChars > 0
      ? settings.memoryMaxChars
      : DEFAULT_MEMORY_MAX_CHARS;
  const recentLimit =
    Number.isInteger(settings?.memoryRecentJournalCount) && settings.memoryRecentJournalCount >= 0
      ? settings.memoryRecentJournalCount
      : DEFAULT_RECENT_JOURNAL_COUNT;

  const sharedCap = Math.floor(maxChars * SHARED_BUDGET_RATIO);
  const coreCap = Math.floor(maxChars * CORE_BUDGET_RATIO);

  const sections = [];
  let usedChars = 0;
  let truncated = false;
  let sharedIncluded = false;
  let coreIncluded = false;
  let pinnedIncluded = 0;
  let recentIncluded = 0;
  const includedIds = [];

  const appendSection = (sectionText) => {
    const sep = sections.length > 0 ? 2 : 0;
    sections.push(sectionText);
    usedChars += sep + sectionText.length;
  };

  // 1. Shared user facts (<= 35% budget)
  if (isValidId(userId)) {
    const shared = getSharedMemory(userId, opts);
    const sharedClean = normalizeBody(shared.content);
    if (sharedClean) {
      const header = '### Shared User Facts\n';
      const sep = sections.length > 0 ? 2 : 0;
      const sectionCap = Math.min(sharedCap, maxChars - usedChars - sep);
      const bodyCap = sectionCap - header.length;
      if (bodyCap > 0) {
        const fitted = trimTextToCap(sharedClean, bodyCap);
        if (fitted.truncated) truncated = true;
        if (fitted.text) {
          appendSection(`${header}${fitted.text}`);
          sharedIncluded = true;
        }
      } else {
        truncated = true;
      }
    }
  }

  // 2. Pair core impressions (<= 35% budget)
  if (isMemoryPair(characterId, userId)) {
    const core = getPairCoreMemory(characterId, userId, opts);
    const coreClean = normalizeBody(core.content);
    if (coreClean) {
      const header = '### Core Impressions & Agreements\n';
      const sep = sections.length > 0 ? 2 : 0;
      const sectionCap = Math.min(coreCap, maxChars - usedChars - sep);
      const bodyCap = sectionCap - header.length;
      if (bodyCap > 0) {
        const fitted = trimTextToCap(coreClean, bodyCap);
        if (fitted.truncated) truncated = true;
        if (fitted.text) {
          appendSection(`${header}${fitted.text}`);
          coreIncluded = true;
        }
      } else {
        truncated = true;
      }
    }
  }

  // 3. Journal entries: pinned first, then recent non-pinned newest-first, strict entry-boundary cutoff
  if (isMemoryPair(characterId, userId)) {
    const allEntries = readJournalView(characterId, userId, opts);
    if (allEntries.length > 0) {
      const pinnedEntries = allEntries.filter((e) => e.pinned);
      const recentEntries = allEntries.filter((e) => !e.pinned).slice(0, recentLimit);
      const candidates = [
        ...pinnedEntries.map((entry) => ({ entry, isPinned: true })),
        ...recentEntries.map((entry) => ({ entry, isPinned: false })),
      ];

      if (candidates.length > 0) {
        const header = '### First-Person Journal\n';
        const sep = sections.length > 0 ? 2 : 0;
        const availableForJournal = maxChars - usedChars - sep;
        const journalLines = [];
        let journalChars = header.length;

        for (const { entry, isPinned } of candidates) {
          const formatted = formatJournalSnapshotLine(entry);
          const lineSep = journalLines.length > 0 ? 1 : 0;
          if (journalChars + lineSep + formatted.length > availableForJournal) {
            truncated = true;
            continue;
          }
          journalLines.push(formatted);
          journalChars += lineSep + formatted.length;
          includedIds.push(entry.id);
          if (isPinned) {
            pinnedIncluded += 1;
          } else {
            recentIncluded += 1;
          }
        }

        if (journalLines.length > 0) {
          appendSection(`${header}${journalLines.join('\n')}`);
        }
      }
    }
  }

  const memoryBlock = sections.join('\n\n');
  const memorySnapshotHash = memoryBlock
    ? crypto.createHash('sha256').update(memoryBlock, 'utf8').digest('hex')
    : '';

  return {
    enabled: true,
    memoryBlock,
    memorySnapshotHash,
    includedIds,
    charCount: memoryBlock.length,
    truncated,
    stats: {
      sharedIncluded,
      coreIncluded,
      pinnedIncluded,
      recentIncluded,
    },
  };
}

function tokenizeText(text) {
  const tokens = new Set();
  const rawWords = new Set();
  if (typeof text !== 'string' || !text.trim()) {
    return { tokens, rawWords };
  }

  const lower = text.toLowerCase();

  ENGLISH_WORD_REGEX.lastIndex = 0;
  let enMatch;
  while ((enMatch = ENGLISH_WORD_REGEX.exec(lower)) !== null) {
    const whole = enMatch[0];
    rawWords.add(whole);
    if (whole.length >= 2 && !EN_STOPWORDS.has(whole)) {
      tokens.add(whole);
    }
    if (whole.includes('-') || whole.includes('_')) {
      for (const part of whole.split(/[-_]+/)) {
        if (part.length >= 2) {
          rawWords.add(part);
          if (!EN_STOPWORDS.has(part)) {
            tokens.add(part);
          }
        }
      }
    }
  }

  CJK_RUN_REGEX.lastIndex = 0;
  let cjkMatch;
  while ((cjkMatch = CJK_RUN_REGEX.exec(lower)) !== null) {
    for (const seg of cjkMatch[0].split(CJK_PARTICLE_SPLIT_REGEX)) {
      if (seg.length < 2) continue;
      for (let i = 0; i <= seg.length - 2; i += 1) {
        const bigram = seg.slice(i, i + 2);
        if (!ZH_STOP_BIGRAMS.has(bigram)) {
          tokens.add(bigram);
        }
      }
    }
  }

  return { tokens, rawWords };
}

function doesTagMatchInput(tag, inputLower, queryRawWords) {
  const t = String(tag || '').trim().toLowerCase();
  if (!t) return false;
  if (/^[a-z0-9_-]+$/.test(t)) {
    if (queryRawWords.has(t)) return true;
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9_-])${escaped}(?:$|[^a-z0-9_-])`, 'i').test(inputLower);
  }
  return inputLower.includes(t);
}

function formatFlashbackBlock(entries) {
  const lines = [
    '<soul_flashback>',
    'Related memories from past journal entries surfaced naturally—echo them lightly only if relevant to the moment, never recite them like a database:',
  ];
  for (const entry of entries) {
    const datePart = entry.date ? `[${entry.date}]` : '[undated]';
    const tagPart =
      Array.isArray(entry.tags) && entry.tags.length > 0
        ? ` (${entry.tags.map((tag) => `#${tag}`).join(' ')})`
        : '';
    const snippet =
      entry.content.length > MAX_FLASHBACK_ENTRY_CHARS
        ? trimTextToCap(entry.content, MAX_FLASHBACK_ENTRY_CHARS).text
        : entry.content;
    lines.push(`- ${datePart}${tagPart} ${snippet}`);
  }
  lines.push('</soul_flashback>');
  return lines.join('\n');
}

/**
 * Zero-dependency flashback retrieval over unloaded historical journal entries.
 *
 * Scoring:
 * - Exact tag match: +3 each (qualifies when `tagMatches >= 1`)
 * - Distinct keyword token hit (English word len >= 2 excl. stopwords, or Chinese 2-gram): +1 each
 *   (qualifies when `keywordMatches >= 2`)
 *
 * Excludes entries already in `alreadyLoadedIds` or `runtime.flashedMemoryIds`.
 * Returns top <= 2 entries wrapped in `<soul_flashback>...</soul_flashback>`, or `null`.
 *
 * @param {{
 *   resolved?: object | null,
 *   settings?: object | null,
 *   runtime?: object | null,
 *   lastUserInput?: string,
 *   alreadyLoadedIds?: string[],
 *   opts?: object,
 * }} [params={}]
 */
export function findMemoryFlashback({
  resolved = null,
  settings = null,
  runtime = null,
  lastUserInput = '',
  alreadyLoadedIds = [],
  opts = {},
} = {}) {
  if (settings?.memoryEnabled === false || settings?.memoryFlashbackEnabled === false) {
    return null;
  }
  if (!resolved || !resolved.active) {
    return null;
  }

  const characterId = resolved.character?.id ?? resolved.characterId ?? null;
  const userId = resolved.user?.id ?? resolved.userId ?? null;
  if (!isMemoryPair(characterId, userId)) {
    return null;
  }
  if (typeof lastUserInput !== 'string' || !lastUserInput.trim()) {
    return null;
  }

  const excluded = new Set();
  if (Array.isArray(alreadyLoadedIds)) {
    for (const id of alreadyLoadedIds) {
      if (id) excluded.add(String(id));
    }
  }
  if (Array.isArray(runtime?.flashedMemoryIds)) {
    for (const id of runtime.flashedMemoryIds) {
      if (id) excluded.add(String(id));
    }
  }

  const allEntries = readJournalView(characterId, userId, opts);
  const candidates = allEntries.filter((entry) => !excluded.has(entry.id));
  if (candidates.length === 0) {
    return null;
  }

  const inputLower = lastUserInput.toLowerCase();
  const { tokens: queryTokens, rawWords: queryRawWords } = tokenizeText(lastUserInput);

  const scored = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const entry = candidates[index];
    let tagMatches = 0;
    const seenMatchedTags = new Set();
    for (const tag of entry.tags || []) {
      const lowerTag = String(tag).trim().toLowerCase();
      if (!lowerTag || seenMatchedTags.has(lowerTag)) continue;
      if (doesTagMatchInput(lowerTag, inputLower, queryRawWords)) {
        seenMatchedTags.add(lowerTag);
        tagMatches += 1;
      }
    }

    let keywordMatches = 0;
    if (queryTokens.size > 0) {
      const { tokens: entryTokens } = tokenizeText(
        `${entry.content}\n${(entry.tags || []).join(' ')}`,
      );
      for (const tok of queryTokens) {
        if (entryTokens.has(tok)) {
          keywordMatches += 1;
        }
      }
    }

    if (tagMatches >= 1 || keywordMatches >= 2) {
      const score = tagMatches * 3 + keywordMatches;
      scored.push({ entry, score, index });
    }
  }

  if (scored.length === 0) {
    return null;
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const dateCmp = String(b.entry.date || '').localeCompare(String(a.entry.date || ''));
    if (dateCmp !== 0) return dateCmp;
    return a.index - b.index;
  });

  const selected = scored.slice(0, MAX_FLASHBACK_ENTRIES).map((item) => item.entry);
  const ids = selected.map((e) => e.id);
  const text = formatFlashbackBlock(selected);

  return {
    entries: selected,
    ids,
    count: selected.length,
    text,
  };
}
