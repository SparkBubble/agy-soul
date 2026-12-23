import fs from 'node:fs';
import { archiveStamp, archiveStats, flushArchiveQueue, queueStatus, readEvidence, searchArchive } from './memory-archive.mjs';
import { listRecords, manageRecord, forgetHistory } from './memory-state.mjs';
import { checkedPath, digest, isMemoryPair, memoryError, memoryOwner, userFactOwner, withMemoryLock } from './memory-storage.mjs';
import { migrationNotice } from './memory-migration.mjs';

function library(ctx, opts, expected) {
  if (!ctx.characterId && !ctx.userId) throw memoryError('MEMORY_OWNER', 'Select a card.');
  const owner = ctx.characterId ? memoryOwner({ characterId: ctx.characterId, userId: ctx.userId,
    conversationId: ctx.convId, workspacePath: ctx.runtime?.workspacePath ?? ctx.wsPath }, opts)
    : userFactOwner({ userId: ctx.userId, conversationId: ctx.convId }, opts);
  const key = digest([owner.identity, owner.workspace].join('/'));
  if (expected !== undefined && key !== expected) throw memoryError('MEMORY_STALE', 'Review the current cards and workspace.');
  return { owner, key };
}

export function editorLibrary(ctx, opts) {
  const migration = migrationNotice(ctx, opts);
  if (!isMemoryPair(ctx.characterId, ctx.userId) && !ctx.userId) return { migration, records: [] };
  const { owner, key } = library(ctx, opts);
  const records = listRecords(owner, { includeInactive: true, repair: opts });
  const revoked = owner.dir && fs.statSync(checkedPath(owner.dir, 'revocations.json'), { throwIfNoEntry: false });
  const historyRevision = revoked ? [revoked.ino, revoked.mtimeMs, revoked.size].join('/') : '';
  return { key, local: !owner.userId, migration, records, historyRevision, hasWorkspace: Boolean(owner.workspace) };
}

export function editorHistoryStamp(ctx, expected, opts) {
  if (!expected || !ctx.characterId) return '';
  try {
    return archiveStamp(library(ctx, opts, expected).owner, opts);
  } catch {
    // Switching cards or a workspace must not block the rest of a status poll.
    return '';
  }
}

export function editorHistory(ctx, body, opts) {
  const { owner } = library(ctx, opts, body.libraryKey || '');
  if (!owner.characterId) throw memoryError('MEMORY_OWNER', 'History requires a character.');
  if (body.ref) {
    const turn = readEvidence(owner, body.ref, body.revision);
    return { turn: { ref: turn.ref, revision: turn.revision, at: turn.startedAt,
      user: turn.user, assistant: turn.assistant, redacted: turn.redacted } };
  }
  const active = ctx.resolved.characterId === owner.characterId && ctx.resolved.userId === owner.userId;
  if (active && !body.cursor && !ctx.bindings.conversations?.[ctx.convId]?.memoryPaused) {
    flushArchiveQueue(opts, { onlyOwner: owner, maxChats: 8, maxTurns: 8 });
  }
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  // An append racing this read will trigger another refresh at the next poll.
  const historyStamp = archiveStamp(owner, opts);
  const result = searchArchive(owner, {
    action: query ? 'search' : 'recent', queries: [query], speaker: body.speaker || 'both',
    cursor: body.cursor, limit: 8, maxChars: 640, literal: body.literal === true,
  }, opts);
  return { ...result, historyStamp, stats: archiveStats(owner), queue: active ? queueStatus(ctx.convId, opts, owner) : null };
}

export function changeLibrary(ctx, body, opts) {
  return withMemoryLock(opts, () => {
    const { owner } = library(ctx, opts, body.libraryKey || '');
    if (!owner.characterId && (body.action !== 'record' || !String(body.id).startsWith('f_'))) {
      throw memoryError('MEMORY_OWNER', 'Only shared facts are available.');
    }
    if (body.action === 'record') {
      if (!['replace', 'close', 'dismiss', 'forget', 'restore'].includes(body.op)) {
        throw memoryError('MEMORY_INPUT', 'Choose a record action.');
      }
      return manageRecord(owner, body, opts);
    }
    if (body.action === 'forget' && typeof body.ref === 'string' && body.ref && body.revision) {
      return forgetHistory(owner, { ref: body.ref, revision: body.revision }, opts);
    }
    if (body.action === 'clear' && body.confirm === true && body.revision) {
      return forgetHistory(owner, { through: new Date().toISOString(), revision: body.revision }, opts);
    }
    throw memoryError('MEMORY_INPUT', 'Review the selected conversation history first.');
  });
}
