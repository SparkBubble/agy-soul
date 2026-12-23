import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFileSync } from './atomic-fs.mjs';
import { getPaths } from './paths.mjs';
import { readRuntime, readSettings } from './store.mjs';
import {
  archiveReceiptPath, archiveReceipts, checkedPath, digest, memoryError, memoryOwner, newestFirst, readMemoryJson, readOptional, withMemoryLock,
} from './memory-storage.mjs';
import { extractVisibleTurn } from './memory-transcript.mjs';
import { excerpt, foldText, indexedBlocks, indexRevision, supportsHistoryIndex, updateIndex } from './memory-search.mjs';

const CHUNK_STEPS = 32;
const MAX_SCAN = 4 * 1024 * 1024;
const MAX_REPAIR = 512 * 1024;
const repairs = new Map();
const KEY = /^[0-9a-f]{20}-[0-9]{1,16}$/;
const REF = /^t_([0-9a-f]{20})_(\d{1,16})_([a-f0-9]{12})$/;
const SCOPE = /^[a-f0-9]{32}$/;
const encode = value => JSON.stringify(value) + '\n';

function directory(owner) {
  if (!SCOPE.test(owner.workspace)) throw memoryError('MEMORY_SCOPE', 'Select a workspace or conversation.');
  return checkedPath(owner.dir, 'history', owner.workspace);
}

function blockKey(ref) {
  const match = REF.exec(ref);
  if (!match) throw memoryError('MEMORY_REFERENCE', 'Unknown turn reference.');
  return match[1] + '-' + Math.floor(Number(match[2]) / CHUNK_STEPS);
}

function blockFile(dir, key) {
  if (!KEY.test(key)) throw memoryError('MEMORY_BLOCK', 'Invalid archive block.');
  return checkedPath(dir, key + '.json');
}

function readBlock(dir, key, hash) {
  const raw = readOptional(blockFile(dir, key), { limit: 32 * 1024 * 1024 });
  if (raw === null && !hash) return { key, turns: [] };
  if (!raw || (hash && digest(raw) !== hash)) throw memoryError('MEMORY_BLOCK', 'A history block changed.');
  const block = JSON.parse(raw);
  if (block.key !== key || !Array.isArray(block.turns)
    || block.turns.some(t => blockKey(t.ref) !== key || !t.user || !t.assistant)) {
    throw memoryError('MEMORY_BLOCK', 'Invalid history block.');
  }
  return block;
}

function catalog(dir) {
  const data = readMemoryJson(checkedPath(dir, 'catalog.json'), { revision: '', blocks: [] });
  if (!Array.isArray(data.blocks) || typeof data.revision !== 'string') throw memoryError('MEMORY_CATALOG', 'Invalid history catalog.');
  return data;
}

function describeBlock(block, raw) {
  const { key, turns } = block;
  return { key, hash: digest(raw), bytes: Buffer.byteLength(raw), count: turns.length,
    first: turns[0].startedAt, last: turns.at(-1).closedAt };
}

// The journal lists only affected keys. After interruption recover them from
// the authoritative blocks before writing another catalog. Index lag is safe.
function commit(dir, manifest, blocks, opts, recovering = false) {
  const keys = new Set(blocks.map(block => block.key));
  const next = { revision: crypto.randomUUID(), blocks: manifest.blocks.filter(item => !keys.has(item.key)) };
  const journal = checkedPath(dir, 'pending.json');
  if (!recovering) atomicWriteFileSync(journal, encode([...keys]));
  for (const block of blocks) {
    const file = blockFile(dir, block.key);
    if (!block.turns.length) {
      if (!recovering && fs.existsSync(file)) fs.unlinkSync(file);
      continue;
    }
    const raw = encode(block);
    if (!recovering) atomicWriteFileSync(file, raw);
    next.blocks.push(describeBlock(block, raw));
  }
  next.blocks.sort((a, b) => newestFirst(a.last, b.last) || (a.key === b.key ? 0 : a.key < b.key ? -1 : 1));
  atomicWriteFileSync(checkedPath(dir, 'catalog.json'), encode(next));
  fs.unlinkSync(journal);
  if (!updateIndex(dir, manifest.revision, next.revision, blocks, opts)) queueRepair(dir, opts);
  return next;
}

function writableCatalog(dir, opts) {
  const state = catalog(dir);
  const pending = readMemoryJson(checkedPath(dir, 'pending.json'), null);
  return pending ? commit(dir, state, pending.map(key => readBlock(dir, key)), opts, true) : state;
}

export function historyPolicy(owner) {
  return readMemoryJson(checkedPath(owner.dir, 'revocations.json'), { blocked: {}, cleared: {} });
}

export function sourceBlocked(policy, ref, workspace, at, archived = true) {
  const through = policy.cleared[workspace];
  return Object.hasOwn(policy.blocked, ref) || Boolean(archived && through && (!at || at <= through));
}

function blockMap(data) {
  return new Map(data.blocks.map(b => [b.key, b]));
}

// Called only by Sidecar/CLI under the writer lock. Retrying the same verified
// transcript never duplicates a turn, even if its runtime receipt was lost.
export function appendArchive(owner, turns, opts = {}) {
  if (!turns.length) return 0;
  return withMemoryLock(opts, () => {
    const dir = directory(owner);
    const policy = historyPolicy(owner);
    const manifest = writableCatalog(dir, opts);
    const existing = blockMap(manifest);
    const edits = new Map();
    let added = 0;
    for (const turn of turns) {
      if (sourceBlocked(policy, turn.ref, owner.workspace, turn.startedAt)) continue;
      const key = blockKey(turn.ref);
      const block = edits.get(key) || readBlock(dir, key, existing.get(key)?.hash);
      if (block.turns.some(row => row.ref === turn.ref)) continue;
      if (block.turns.some(row => row.conversationId !== turn.conversationId || row.segment !== turn.segment
        || row.step === turn.step)) throw memoryError('MEMORY_FORK', 'Conversation segment changed.');
      block.turns.push(turn);
      edits.set(key, block);
      added++;
    }
    if (edits.size) {
      for (const block of edits.values()) block.turns.sort((a, b) => a.step - b.step);
      commit(dir, manifest, [...edits.values()], opts);
    }
    return added;
  });
}

// Cheap change detection for an open recent-history page. Read no message
// bodies or index pages. The receipt also changes when a queued turn is skipped.
export function archiveStamp(owner, opts = {}) {
  if (!owner.workspace) return '';
  const files = [checkedPath(directory(owner), 'catalog.json')];
  if (owner.conversationId) files.push(archiveReceiptPath(owner.conversationId, opts));
  return digest(JSON.stringify(files.map(file => {
    const st = fs.statSync(file, { throwIfNoEntry: false });
    return st && [st.ino, st.size, st.mtimeMs];
  }))).slice(0, 24);
}

export function archiveStats(owner, opts = {}) {
  if (!owner.workspace) return { count: 0, bytes: 0, indexBytes: 0 };
  const dir = directory(owner);
  const manifest = catalog(dir);
  const sqlite = checkedPath(dir, 'search.sqlite');
  const indexBytes = fs.statSync(sqlite, { throwIfNoEntry: false })?.size || 0;
  const bytes = manifest.blocks.reduce((sum, block) => sum + block.bytes, 0);
  const count = manifest.blocks.reduce((sum, block) => sum + block.count, 0);
  return { count, bytes, indexBytes, revision: manifest.revision };
}

function queueRepair(dir, opts) {
  if (opts.sqlite === false || !supportsHistoryIndex()) return;
  if (repairs.size < 32) repairs.set(dir, opts);
}

// One bounded slice per pass in the existing Sidecar. CLI searches can make
// progress on the same cache. Never block on the writer or rely on partial hits.
function repairIndexSlice(dir, opts) {
  if (!repairs.has(dir)) return;
  repairs.delete(dir);
  try {
    const { dataDir } = getPaths(opts);
    if (!fs.existsSync(checkedPath(dataDir, path.relative(dataDir, dir)))) return;
    withMemoryLock({ ...opts, lockWaitMs: 0 }, () => {
      const manifest = catalog(dir);
      if (!manifest.blocks.length) return;
      let revision = '';
      try {
        revision = indexRevision(dir, opts);
      } catch (err) {
        // SQLite error codes for a corrupt index or a file that is not a DB.
        // Leave busy and permission failures alone.
        if (![11, 26].includes(err.errcode)) return;
        fs.unlinkSync(checkedPath(dir, 'search.sqlite'));
      }
      if (revision === manifest.revision) return;
      const prefix = 'repair/' + manifest.revision + '/';
      const offset = revision.startsWith(prefix) ? Number(revision.slice(prefix.length)) : 0;
      const start = Number.isSafeInteger(offset) && offset > 0 && offset < manifest.blocks.length ? offset : 0;
      const batch = [];
      let size = 0;
      for (let i = start; i < manifest.blocks.length && size < MAX_REPAIR && batch.length < 64; i++) {
        const block = manifest.blocks[i];
        batch.push(readBlock(dir, block.key, block.hash));
        size += block.bytes;
      }
      const next = start + batch.length;
      const complete = next === manifest.blocks.length;
      if (updateIndex(dir, start ? revision : '', complete ? manifest.revision : prefix + next, batch, opts)
        && !complete) queueRepair(dir, opts);
    });
  } catch (err) {
    if (err.code === 'MEMORY_BUSY') queueRepair(dir, opts);
  }
}

export function rebuildArchiveIndex(owner, opts = {}) {
  return withMemoryLock(opts, () => {
    const dir = directory(owner);
    const manifest = writableCatalog(dir, opts);
    if (!manifest.blocks.length) return false;
    const file = checkedPath(dir, 'search.sqlite');
    if (fs.existsSync(file)) fs.unlinkSync(file);
    function* blocks() {
      for (const { key, hash } of manifest.blocks) yield readBlock(dir, key, hash);
    }
    return updateIndex(dir, '', manifest.revision, blocks(), opts);
  });
}

function available(turn, owner, policy) {
  return !sourceBlocked(policy, turn.ref, owner.workspace, turn.startedAt);
}

export function readEvidence(owner, ref, revision) {
  const dir = directory(owner);
  const key = blockKey(ref);
  const block = catalog(dir).blocks.find(item => item.key === key);
  const turn = block && readBlock(dir, key, block.hash).turns.find(t => t.ref === ref);
  if (!turn || (revision && turn.revision !== revision) || !available(turn, owner, historyPolicy(owner))) {
    throw memoryError('MEMORY_REFERENCE', 'This source is unavailable, changed or outside the current workspace.');
  }
  return turn;
}

// Block first. Deletion must remain effective if a crash precedes physical cleanup.
// The caller also purges state records that cite the affected source(s).
export function revokeArchive(owner, { ref, through, revision, current = false }, opts = {}, beforeRevoke) {
  return withMemoryLock(opts, () => {
    const dir = directory(owner);
    const policy = historyPolicy(owner);
    const manifest = writableCatalog(dir, opts);
    let keys;
    if (ref) {
      if (!current && !Object.hasOwn(policy.blocked, ref)) readEvidence(owner, ref, revision);
      keys = new Set([blockKey(ref)]);
      policy.blocked[ref] = true;
    } else {
      if (!through || !Number.isFinite(Date.parse(through)) || revision !== manifest.revision) {
        throw memoryError('MEMORY_STALE', 'Review the history before clearing it.');
      }
      policy.cleared[owner.workspace] = [policy.cleared[owner.workspace] || '', through].sort().at(-1);
      keys = new Set(manifest.blocks.map(b => b.key));
    }
    beforeRevoke?.(policy);
    atomicWriteFileSync(checkedPath(owner.dir, 'revocations.json'), encode(policy));
    const changed = [];
    for (const { key, hash, last } of manifest.blocks) {
      if (!keys.has(key)) continue;
      // A full clear need not materialize a year's worth of plaintext in RAM.
      if (!ref && last <= through) {
        changed.push({ key, turns: [] });
        continue;
      }
      const block = readBlock(dir, key, hash);
      block.turns = block.turns.filter(t => available(t, owner, policy));
      changed.push(block);
    }
    if (changed.length) {
      // Discard the previous index so it cannot retain deleted tokens.
      const index = checkedPath(dir, 'search.sqlite');
      if (fs.existsSync(index)) fs.unlinkSync(index);
      const next = commit(dir, manifest, changed, { ...opts, sqlite: false });
      if (next.blocks.length && next.blocks.length <= 64 &&
          next.blocks.reduce((sum, block) => sum + block.bytes, 0) <= MAX_REPAIR) rebuildArchiveIndex(owner, opts);
      else if (next.blocks.length) queueRepair(dir, opts);
    }
    return policy;
  });
}

function visibleResult(turn, queries, cap, speaker) {
  return { ref: turn.ref, revision: turn.revision, at: turn.startedAt, redacted: turn.redacted,
    ...(speaker !== 'assistant' ? { user: excerpt(turn.user, queries, cap) } : {}),
    ...(speaker !== 'user' ? { assistant: excerpt(turn.assistant, queries, cap) } : {}) };
}

function around(owner, input, cap, opts) {
  const center = readEvidence(owner, input.ref, input.revision);
  const dir = directory(owner);
  const keys = catalog(dir).blocks.filter(b => b.key.startsWith(center.segment + '-'))
    .sort((a, b) => Number(a.key.split('-')[1]) - Number(b.key.split('-')[1]));
  const i = keys.findIndex(b => b.key === blockKey(center.ref));
  const radius = Math.min(2, Math.max(0, Number.isInteger(input.radius) ? input.radius : 1));
  const policy = historyPolicy(owner);
  const turns = keys.slice(Math.max(0, i - radius), i + 1 + radius)
    .flatMap(({ key, hash }) => readBlock(dir, key, hash).turns)
    .filter(t => t.conversationId === center.conversationId && available(t, owner, policy) && !opts.quiet?.has(t.ref));
  const pos = turns.findIndex(t => t.ref === center.ref);
  if (pos < 0) throw memoryError('MEMORY_REFERENCE', 'The source changed.');
  let first = pos, last = pos;
  while (first > 0 && pos - first < radius && turns[first].prior === turns[first - 1].ref) first--;
  while (last + 1 < turns.length && last - pos < radius && turns[last + 1].prior === turns[last].ref) last++;
  const results = turns.slice(first, last + 1).map(t => visibleResult(t, [], cap, input.speaker));
  return { results, partial: false };
}

function cursorOffset(cursor, token) {
  if (!cursor) return [0, 0];
  const [id, i, pos] = String(cursor).split('.');
  if (id !== token || !/^\d+$/.test(i) || !/^\d+$/.test(pos)) throw memoryError('MEMORY_CURSOR', 'History changed. Repeat the search.');
  return [Number(i), Number(pos)];
}

export function searchArchive(owner, input = {}, opts = {}) {
  const { action = 'search', speaker = 'both' } = input;
  if (!['user', 'assistant', 'both'].includes(speaker)) throw memoryError('MEMORY_QUERY', 'Invalid speaker.');
  const cap = Math.min(4000, Math.max(120, Number(input.maxChars) || 600));
  if (action === 'around') return around(owner, input, cap, opts);
  const queries = action === 'recent' ? [] : input.queries;
  if (!['search', 'recent'].includes(action) || !Array.isArray(queries) || (action === 'search' && !queries.length)
    || queries.length > 5 || queries.some(q => typeof q !== 'string' || !q.trim() || q.length > 160)) {
    throw memoryError('MEMORY_QUERY', 'Use recent, around, or search with 1–5 short phrases.');
  }
  const needles = queries.map(q => foldText(q.trim()));
  const from = input.from ? Date.parse(input.from) : -Infinity;
  const to = input.to ? Date.parse(input.to) : Infinity;
  if (!(from <= to)) throw memoryError('MEMORY_QUERY', 'Invalid time range.');
  const limit = Math.max(1, Math.min(12, Number(input.limit) || 5));
  const dir = directory(owner);
  const policy = historyPolicy(owner);
  const data = catalog(dir);
  const candidates = needles.length && !input.literal && data.blocks.length
    ? indexedBlocks(dir, data.revision, needles, opts, () => queueRepair(dir, opts)) : null;
  if (!candidates && opts.sqlite !== false && repairs.has(dir)) repairIndexSlice(dir, opts);
  const token = digest(JSON.stringify([owner.identity, owner.workspace, data.revision,
    action, needles, speaker, input.from, input.to])).slice(0, 16);
  const [start, offset] = cursorOffset(input.cursor, token);
  const results = [];
  let bytes = 0;
  const finish = nextCursor => ({ results, partial: Boolean(nextCursor), nextCursor, indexed: Boolean(candidates),
    remainingBlocks: nextCursor ? data.blocks.length - Number(nextCursor.split('.')[1]) : 0 });
  for (let i = start; i < data.blocks.length; i++) {
    const { key, hash, bytes: length, first, last } = data.blocks[i];
    if ((candidates && !candidates.has(key)) || Date.parse(last) < from || Date.parse(first) > to) continue;
    if (bytes && bytes + length > (opts.scanBytes ?? MAX_SCAN)) return finish(token + '.' + i + '.0');
    const turns = readBlock(dir, key, hash).turns.reverse();
    bytes += length;
    for (let j = i === start ? offset : 0; j < turns.length; j++) {
      const turn = turns[j];
      if (opts.quiet?.has(turn.ref) || !available(turn, owner, policy) || Date.parse(turn.startedAt) < from || Date.parse(turn.startedAt) > to) continue;
      const bodies = speaker === 'both' ? [turn.user, turn.assistant] : [turn[speaker]];
      if (needles.length && !bodies.some(body => {
        const text = foldText(body);
        return needles.some(q => text.includes(q));
      })) continue;
      results.push(visibleResult(turn, queries, cap, speaker));
      if (results.length >= limit && (j + 1 < turns.length || i + 1 < data.blocks.length)) {
        return finish(token + '.' + i + '.' + (j + 1));
      }
    }
  }
  return finish(null);
}

export function queueStatus(conversationId, opts, owner) {
  if (!conversationId) return { pending: 0, skipped: 0 };
  const settings = readSettings(opts);
  if (!settings.memoryEnabled || !settings.archiveEnabled) return { pending: 0, skipped: 0 };
  const runtime = readRuntime(conversationId, opts);
  const rows = runtime.memoryQueue.filter(t => t?.epoch === settings.memoryEpoch &&
    (!owner || (t.identity === owner.identity && t.workspace === owner.workspace)));
  const done = archiveReceipts(conversationId, opts);
  return { pending: rows.filter(t => t && !done[t.ref]).length,
    skipped: runtime.memoryDropped + rows.filter(t => t && done[t.ref] === 'skipped').length };
}

function flushConversation(id, settings, opts, onlyOwner, budget) {
  const runtime = readRuntime(id, opts);
  const queue = runtime.memoryQueue.filter(t => t && t.epoch === settings.memoryEpoch && REF.test(t.ref)
    && (!onlyOwner || (onlyOwner.identity === t.identity && onlyOwner.workspace === t.workspace)));
  if (!queue.length) return { idle: true, added: 0, pending: false };
  const receipt = archiveReceiptPath(id, opts);
  const done = readMemoryJson(receipt, {});
  const batch = queue.filter(t => !done[t.ref]).slice(0, budget);
  if (!batch.length) return { idle: true, added: 0, pending: false };
  const groups = new Map();
  const processed = {};
  for (const t of batch) {
    const owner = memoryOwner({ characterId: t.characterId, userId: t.userId, conversationId: id }, opts);
    if (owner.identity !== t.identity || !SCOPE.test(t.workspace)) {
      processed[t.ref] = 'skipped';
      continue;
    }
    owner.workspace = t.workspace;
    const key = owner.identity + owner.workspace;
    if (!groups.has(key)) groups.set(key, { owner, turns: [], policy: historyPolicy(owner) });
    const group = groups.get(key);
    if (sourceBlocked(group.policy, t.ref, owner.workspace, t.startedAt)) {
      processed[t.ref] = 'forgotten';
      continue;
    }
    const turn = extractVisibleTurn(id, t, opts);
    if (turn) {
      group.turns.push(turn);
      processed[t.ref] = 'saved';
    } else if (!opts.deferUnverified && Date.now() - Date.parse(t.closedAt) > 120_000) {
      processed[t.ref] = 'skipped';
    }
  }
  if (!Object.keys(processed).length) return { added: 0, pending: true };
  return withMemoryLock(opts, () => {
    const live = readSettings(opts);
    if (!live.memoryEnabled || !live.archiveEnabled || live.memoryEpoch !== settings.memoryEpoch) {
      return { added: 0, pending: false };
    }
    let added = 0;
    for (const { owner, turns } of groups.values()) added += appendArchive(owner, turns, opts);
    const merged = { ...readMemoryJson(receipt, {}), ...processed };
    const recent = runtime.memoryQueue.filter(t => t && merged[t.ref]).map(t => [t.ref, merged[t.ref]]);
    atomicWriteFileSync(receipt, encode(Object.fromEntries(recent)));
    return { added, pending: queue.some(t => !merged[t.ref]) };
  });
}

// A bounded pass through changed runtime descriptors. Sidecar and CLI never
// modify runtime files. Catch-up works without a running pane or SQLite.
export function flushArchiveQueue(opts = {}, { onlyOwner, seen, maxChats = 8, maxTurns = 8 } = {}) {
  const settings = readSettings(opts);
  const result = { added: 0, checked: 0, pending: false, errors: 0 };
  if (!settings.memoryEnabled || !settings.archiveEnabled) return result;
  const { runtimeDir } = getPaths(opts);
  if (!fs.existsSync(runtimeDir)) return result;
  const entries = [];
  for (const name of fs.readdirSync(runtimeDir)) {
    if (!/^[a-zA-Z0-9_-]{1,160}\.json$/.test(name)) continue;
    const stat = fs.lstatSync(path.join(runtimeDir, name), { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > 512 * 1024) continue;
    const stamp = [stat.mtimeMs, stat.ino, stat.size].join('/');
    if (seen?.get(name) !== stamp) entries.push({ name, stamp, mtime: stat.mtimeMs, size: stat.size });
  }
  entries.sort((a, b) => b.mtime - a.mtime);
  let scanned = 0;
  let work = 0;
  for (const { name, stamp, size } of entries) {
    // A foreground lookup may follow many unrelated chats. Count only queues
    // with work for this owner, with an independent cap on descriptor reads.
    if (work >= maxChats || result.added >= maxTurns || (onlyOwner && scanned >= MAX_SCAN)) {
      result.pending = true;
      break;
    }
    try {
      scanned += size;
      const out = flushConversation(name.slice(0, -5), settings, opts, onlyOwner, maxTurns - result.added);
      if (!onlyOwner || !out.idle) work++;
      result.checked++;
      result.added += out.added;
      if (out.pending) result.pending = true;
      else seen?.set(name, stamp);
    } catch {
      work++;
      result.errors++;
    }
  }
  if (seen?.size > 400) seen.clear();
  return result;
}

export function startArchivePump(opts = {}, interval = 4_000) {
  const seen = new Map();
  const timer = setInterval(() => {
    try {
      flushArchiveQueue({ ...opts, lockWaitMs: 0 }, { seen, maxChats: 4, maxTurns: 4 });
      if (repairs.size) {
        const settings = readSettings(opts);
        const root = getPaths(opts).dataDir + path.sep;
        const next = [...repairs.keys()].find(dir => dir.startsWith(root));
        if (next && settings.archiveEnabled && settings.memoryEnabled) repairIndexSlice(next, repairs.get(next));
      }
    } catch {
      // A busy/unreadable disk never interrupts the pane or a conversation.
    }
  }, interval);
  timer.unref?.();
  return () => clearInterval(timer);
}
