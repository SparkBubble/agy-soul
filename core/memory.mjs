import crypto from 'node:crypto';
import fs from 'node:fs';
import { isCurrent, loadContextRows, selectContext } from './memory-context.mjs';
import { excerpt } from './memory-search.mjs';
import { formatLocalDate } from './temporal.mjs';
import {
  checkedPath, digest, hasMissingIdentity, isMemoryPair, memoryOwner, newestFirst, sharedMemoryFile as resolveSharedFilePath, withMemoryLock,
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
const CJK_RUN_REGEX = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]+/gu;
const CJK_PARTICLE_SPLIT_REGEX = /[的了吗呢吧啊呀哦嘛啦哈嗯]+/;

const DEFAULT_MEMORY_MAX_CHARS = 6400;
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

// The prompt path has a fixed I/O budget. Manual management and explicit
// searches can still read an entire large Markdown document.
function readMarkdown(file, opts) {
  if (opts?.boundedMarkdown) {
    const max = 192 * 1024;
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat?.size > max) {
      const fd = fs.openSync(file, 'r');
      try {
        const buf = Buffer.alloc(max);
        const raw = buf.subarray(0, fs.readSync(fd, buf, 0, max, 0)).toString('utf8');
        if (!file.endsWith('journal.md')) return raw;
        const boundary = raw.lastIndexOf('\n<!-- soul-entry');
        return boundary > 0 ? raw.slice(0, boundary) : '';
      } finally {
        fs.closeSync(fd);
      }
    }
  }
  return safeReadTextSync(file, null);
}

function sortJournalEntries(entries) {
  return [...entries].sort((a, b) => {
    const dateA = String(a?.date || '');
    const dateB = String(b?.date || '');
    if (dateA !== dateB) {
      return newestFirst(dateA, dateB);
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
 * @returns {Array<{ id: string, date: string, writtenAt?: string, pinned: boolean, tags: string[], conv: string, content: string }>}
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
      ...(currentAttrs.writtenAt && Number.isFinite(Date.parse(currentAttrs.writtenAt))
        ? { writtenAt: currentAttrs.writtenAt } : {}),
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
 * @param {Array<{ id?: string, date?: string, writtenAt?: string, pinned?: boolean, tags?: string[] | string, conv?: string, content?: string }>} entries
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

    const written = entry.writtenAt ? ` writtenAt="${sanitizeHeaderAttr(entry.writtenAt)}"` : '';
    const header = `<!-- soul-entry id="${id}" date="${date}" pinned="${pinned}" tags="${tags}" conv="${conv}"${written} -->`;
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
  const raw = readMarkdown(filePath, opts);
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
  const raw = readMarkdown(filePath, opts);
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
  const raw = readMarkdown(filePath, opts);
  if (raw === null) return [];
  return sortJournalEntries(parseJournalMd(raw));
}

// Share one parsed journal within a single invocation or Studio response.
// All mutation paths still call listJournalEntries directly for a fresh read.
const JOURNAL_VIEW = Symbol('journalView');

export function createMemoryReadScope(opts) {
  return { ...opts, [JOURNAL_VIEW]: {} };
}

function readContextView(owner, opts) {
  const view = opts[JOURNAL_VIEW];
  if (!view) return loadContextRows(owner);
  const key = owner.identity + '/' + owner.workspace;
  if (view.key !== key) {
    view.rows = loadContextRows(owner);
    view.key = key;
  }
  return view.rows;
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
    writtenAt: nowDate.toISOString(),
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
    ...(prev.writtenAt ? { writtenAt: prev.writtenAt } : {}),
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

// Keep the Stop hook free of journal parsing, full-text search and prompt rendering.
export { getMemoryFileFingerprint, isPendingReflectionEffective } from './memory-storage.mjs';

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
 * Budget policy (`settings.memoryMaxChars`, default 6400):
 * - Automatic notes, check-ins and diary excerpts target 60% of the budget.
 * - Shared user facts (`memory-v2/shared/<userId>.md`): <= 35% of budget
 * - Pair core impressions (`memory-v2/pairs/<pairKey>/core.md`): <= 35% of budget
 * - Remaining budget: pinned journal entries first, then newest non-pinned entries up to
 *   `settings.memoryRecentJournalCount` (default 5), stopping cleanly at entry boundary
 *   without ever chopping mid-sentence.
 *
 * @param {{ resolved?: object | null, settings?: object | null, lastUserInput?: string, previousParts?: object, opts?: object, now?: Date }} [params={}]
 */
export function buildMemorySnapshot({
  resolved = null, settings = null, opts = {}, now = new Date(), lastUserInput = '', previousParts = {},
} = {}) {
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
  const fragments = [];
  const addFragment = (id, text) => fragments.push({ id, text, hash: digest(text).slice(0, 16) });

  const appendSection = (sectionText, key) => {
    if (key) addFragment(key, sectionText);
    const sep = sections.length > 0 ? 2 : 0;
    sections.push(sectionText);
    usedChars += sep + sectionText.length;
  };

  if (isMemoryPair(characterId, userId)) {
    const owner = memoryOwner({ ...resolved, characterId, userId }, opts);
    const rows = selectContext(owner, settings || {}, now, readContextView(owner, opts), {
      score: makeTopicScore(lastUserInput), previousParts,
    });
    const cap = Math.max(140, Math.floor(maxChars * 0.60));
    for (const row of rows) {
      const available = cap - usedChars - (sections.length ? 2 : 0);
      if (available < 100) { truncated = true; break; }
      const fit = trimTextToCap(row.text, available);
      appendSection(fit.text, row.id);
      includedIds.push(row.id);
      if (fit.truncated) truncated = true;
    }
  }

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
          appendSection(`${header}${fitted.text}`, 'shared');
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
          appendSection(`${header}${fitted.text}`, 'core');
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
          addFragment('journal-' + digest(entry.id).slice(0, 16), 'Journal ' + formatted);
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
    fragments,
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
        // Prevent common Japanese particles and auxiliary endings from serving
        // as independent evidence for an otherwise unrelated topic.
        if (!ZH_STOP_BIGRAMS.has(bigram) && !/^[はがをのにでとへも]|[はがをのにでとへも]$|^(して|した|する|ます|です|って|いる|ない)$/.test(bigram)) {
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

// Match a bounded set of cues against short, already-authorized excerpts.
// A long word, a specific tag or two distinct cues are required. Never persist
// the question, nor compile regular expressions from arbitrary user text.
function makeTopicScore(input) {
  if (!input) return null;
  const lower = input.slice(0, 2048).toLowerCase();
  const { tokens, rawWords } = tokenizeText(lower);
  const terms = [];
  for (const word of tokens) {
    if (/^[a-z0-9_-]+$/.test(word)) {
      if (word.length < 3 || word.length > 64) continue;
      const re = new RegExp('(?:^|[^a-z0-9_-])' + word + '(?:$|[^a-z0-9_-])');
      terms.push({ match: text => re.test(text), weight: word.length >= 5 ? 2 : 1 });
    } else {
      terms.push({ match: text => text.includes(word), weight: 1 });
    }
    if (terms.length === 32) break;
  }
  if (!terms.length && !rawWords.size) return null;
  return row => {
    const text = row.text.toLowerCase();
    let score = 0;
    for (const tag of row.tags || []) {
      if (tag.length > 1 && !EN_STOPWORDS.has(tag.toLowerCase()) && !ZH_STOP_BIGRAMS.has(tag)
        && doesTagMatchInput(tag, lower, rawWords)) score += 4;
    }
    for (const term of terms) if (term.match(text)) score += term.weight;
    return score >= 2 ? score : 0;
  };
}

// Adjacent CJK bigrams can all describe one short noun. A shared word in
// a general task is weaker evidence than two independent details or a user
// asking about a shared experience. Preserve longer, more specific phrases.
function singleShortPhrase(matches, input, content) {
  if (matches.length < 2 || matches.length > 4) return false;
  if (!matches.every((token, i) => /^[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]{2}$/u.test(token)
    && (!i || token[0] === matches[i - 1][1]))) return false;
  const phrase = matches[0][0] + matches.map(token => token[1]).join('');
  // A shared activity with a time qualifier carries more context than
  // the noun alone (for example, “while travelling” vs “travel”).
  if (/(?:时|时候|以来|之后|之前|の時|の後)$/.test(phrase)) return false;
  return input.includes(phrase) && content.includes(phrase);
}

function formatFlashbackBlock(entries, tokens) {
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
    const snippet = excerpt(entry.content, tokens, MAX_FLASHBACK_ENTRY_CHARS);
    const source = entry.revision && entry.automatic ? ' [diary ' + entry.id + '@' + entry.revision + ']' : '';
    lines.push('- ' + datePart + source + tagPart + ' ' + snippet);
  }
  lines.push('</soul_flashback>');
  return lines.join('\n');
}

/**
 * Zero-dependency flashback retrieval over unloaded historical journal entries.
 *
 * Scoring:
 * - Exact tag match: +3 each. A single tag needs a personal, standalone or corroborating cue.
 * - Distinct keyword token hit (English word len >= 2 excl. stopwords, or Chinese 2-gram): +1 each
 *   (two independent cues, or one unambiguous topic in an explicit recall question)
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
  now = new Date(),
  opts = {},
} = {}) {
  if (settings?.memoryEnabled === false) {
    return null;
  }
  if (!resolved || !resolved.active || hasMissingIdentity(resolved)) {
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

  const owner = memoryOwner({ ...resolved, characterId, userId }, opts);
  const automatic = readContextView(owner, opts)
    .filter(row => row.kind === 'journal' && row.scope !== 'story' && isCurrent(row, new Date(now).getTime()))
    .map(row => ({ ...row, automatic: true, content: row.text, date: formatLocalDate(row.writtenAt) }));
  const candidates = [...automatic, ...readJournalView(characterId, userId, opts)]
    .filter(entry => !excluded.has(entry.id));
  if (candidates.length === 0) {
    return null;
  }

  lastUserInput = lastUserInput.slice(0, 4096);
  const inputLower = lastUserInput.toLowerCase();
  // One topic often appears in unrelated work. A lone tag is meaningful
  // when the user gives it as the entire cue or asks about shared experience.
  const personal = /之前|上次|那次|当初|约好|记得|我们|咱们|一起|我喜欢|还记|来着|意思|是什么|覚え|前回|いつも|一緒|っけ|には何|\b(?:we|our|my|remember|last time)\b/i.test(inputLower);
  const cue = inputLower.replace(/^[\s#]+|[。？！.!?\s]+$/g, '');
  const { tokens: queryTokens, rawWords: queryRawWords } = tokenizeText(lastUserInput);

  const askingAboutPast = /上次|那次|当初|约好|还记得|来着|覚えて|前回|っけ|\b(?:last time|do you remember|what did we|how did we)\b/i;
  const explicitRecall = askingAboutPast.test(inputLower);
  const singleHits = [];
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

    const matched = [];
    if (queryTokens.size > 0) {
      const { tokens: entryTokens } = tokenizeText(
        `${entry.content}\n${(entry.tags || []).join(' ')}`,
      );
      for (const tok of queryTokens) {
        if (entryTokens.has(tok)) {
          matched.push(tok);
        }
      }
    }

    const strongTag = tagMatches >= 2 || (tagMatches && (personal || seenMatchedTags.has(cue)));
    const matchedTags = [...seenMatchedTags];
    const body = tagMatches && !strongTag ? entry.content.toLowerCase() : '';
    const corroborated = body && [...queryTokens].some(q => body.includes(q)
      && !matchedTags.some(tag => tag.includes(q)));
    const independent = matched.length >= 2 && (personal || !singleShortPhrase(matched, inputLower, entry.content));
    if (strongTag || corroborated || (!tagMatches && independent)) {
      scored.push({ entry, score: tagMatches * 3 + matched.length, index });
    } else if (!tagMatches && explicitRecall && matched.length === 1
        && /[a-z\p{Script=Han}\p{Script=Katakana}]/u.test(matched[0])
        && !askingAboutPast.test(matched[0]) && !/^(?:remember|last|time|did|覚え|喜欢|爱好|偏好|以前|过去|习惯|还记|记得|厌恶|当时)$/.test(matched[0])) {
      singleHits.push({ entry, score: 1, index });
    }
  }

  if (!scored.length && singleHits.length === 1) scored.push(singleHits[0]);
  if (scored.length === 0) {
    return null;
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const dateCmp = newestFirst(String(a.entry.date || ''), String(b.entry.date || ''));
    if (dateCmp !== 0) return dateCmp;
    return a.index - b.index;
  });

  const selected = scored.slice(0, MAX_FLASHBACK_ENTRIES).map((item) => item.entry);
  const ids = selected.map((e) => e.id);
  const text = formatFlashbackBlock(selected, [...queryTokens]);

  return {
    entries: selected,
    ids,
    count: selected.length,
    text,
  };
}
