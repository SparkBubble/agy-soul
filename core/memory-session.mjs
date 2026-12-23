import fs from 'node:fs';
import path from 'node:path';
import { isSameWorkspacePath, resolveHookWorkspacePath, resolveTranscriptPath, safeConversationFilename } from './paths.mjs';
import { checkedPath, digest, hasMissingIdentity, memoryError, memoryOwner } from './memory-storage.mjs';
import { resolveEffectiveConfig } from './resolver.mjs';
import { hasConversationBinding, readBindings, readRuntime, readSettings } from './store.mjs';

export function inputDigest(value) {
  const text = typeof value === 'string' ? value.trim().replace(/\r\n?/g, '\n') : '';
  return text ? digest(text) : '';
}

export function memoryAllowed(resolved, settings, bindings, isSubagent = false) {
  return Boolean(resolved?.active && !isSubagent && settings.memoryEnabled && !hasMissingIdentity(resolved)
    && !bindings.conversations?.[resolved.conversationId]?.memoryPaused);
}

// A target detects stale context. It is deliberately independent of persona edits,
// clock ticks, memory writes, mode metadata and a draft becoming a live binding.
export function sessionFor(resolved, settings, bindings, opts, isSubagent = false) {
  if (!memoryAllowed(resolved, settings, bindings, isSubagent) || !resolved.characterId) return null;
  const { conversationId } = resolved;
  if (!conversationId || safeConversationFilename(conversationId) !== conversationId + '.json'
    || !/^[a-zA-Z0-9_-]{1,160}$/.test(conversationId)) return null;
  const owner = memoryOwner(resolved, opts);
  const rev = bindings.conversations?.[conversationId]?.memoryRevision || 0;
  const epoch = settings.memoryEpoch || 0;
  const target = digest(JSON.stringify([conversationId, owner.identity, owner.workspace, epoch, rev])).slice(0, 32);
  return { owner, target, epoch, archive: settings.archiveEnabled !== false };
}

export function currentSession(conversationId, opts, { runtime, bindings, settings } = {}) {
  runtime ??= readRuntime(conversationId, opts);
  bindings ??= readBindings(opts);
  settings ??= readSettings(opts);
  const pending = bindings.pendingDraft;
  const draftOverride = pending?.token && runtime.claimedDraftToken === pending.token
    && !hasConversationBinding(bindings.conversations?.[conversationId])
    && !Object.values(bindings.conversations).some(entry => entry?.claimedDraftToken === pending.token)
    ? pending : null;
  const resolved = resolveEffectiveConfig({ conversationId, workspacePath: runtime.workspacePath,
    bindings, settings, draftOverride, opts });
  const session = sessionFor(resolved, settings, bindings, opts);
  const turn = runtime.memoryTurn;
  if (!session || !runtime.active || runtime.memoryTarget !== session.target || turn?.target !== session.target
    || turn.input !== runtime.lastInputHash || !turn.input || turn.closedAt
    || runtime.characterId !== resolved.characterId || runtime.userId !== resolved.userId) {
    throw memoryError('MEMORY_INACTIVE', 'There is no verified foreground turn for these cards.');
  }
  return { ...session, turn, settings };
}

// Archive input is always a known log filename inside the host brain tree.
// Never read an arbitrary payload transcriptPath, a file from a model, or a linked directory.
export function transcriptFile(conversationId, opts = {}, fileName = '') {
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(conversationId)) return '';
  const file = resolveTranscriptPath(conversationId, {}, opts.env ?? process.env);
  if (!file) return '';
  const name = fileName || path.basename(file);
  if (!['transcript_full.jsonl', 'transcript.jsonl'].includes(name)) return '';
  const brain = path.resolve(path.dirname(file), '..', '..', '..');
  return checkedPath(brain, conversationId, '.system_generated', 'logs', name);
}

// Fingerprint a small tail at the boundary. This detects rotations, edits, and
// a file getting replaced while the Sidecar is closed. Never queue actual text.
export function boundary(file) {
  if (!file) return null;
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  const fd = fs.openSync(file, 'r');
  try {
    return { size: stat.size, tag: boundaryTag(fd, stat.size) };
  } finally {
    fs.closeSync(fd);
  }
}

export function boundaryTag(fd, size) {
  const len = Math.min(size, 256);
  const bytes = Buffer.alloc(len);
  if (fs.readSync(fd, bytes, 0, len, size - len) !== len) return '';
  return digest(bytes).slice(0, 24);
}

export function beginTurn({ session, runtime, isNewUserTurn, input, initialNumSteps, now, opts }) {
  if (!session) return null;
  const { owner, target, epoch, archive } = session;
  const previous = runtime.memoryTurn;
  if (!isNewUserTurn) return previous?.target === target ? previous : null;
  if (!input || !Number.isSafeInteger(initialNumSteps) || initialNumSteps < 0) return null;
  const step = initialNumSteps;
  if (previous?.target === target && step === previous.step && previous.input === input) return previous;
  const segment = previous?.target === target && previous.closedAt && previous.step < step
    ? previous.segment : digest(JSON.stringify([target, now, step, input])).slice(0, 20);
  const ref = ['t', segment, step, digest(input + target).slice(0, 12)].join('_');
  const prior = previous?.segment === segment ? previous.ref : '';
  const turn = { ref, prior, target, segment, input, step, startedAt: now, epoch };
  if (archive) {
    try {
      const file = transcriptFile(owner.conversationId, opts);
      const start = boundary(file);
      turn.start = start || { size: 0, tag: '' };
      if (start) turn.file = path.basename(file);
    } catch {
      // The host may not expose logs. Explicit current-turn notes still work.
    }
  }
  return turn;
}

export function finishTurn({ runtime, payload, settings, now, opts }) {
  const pending = runtime.memoryTurn;
  const workspace = resolveHookWorkspacePath(payload, runtime.workspacePath);
  if (!pending || pending.closedAt) return {};
  const discard = { memoryTurn: null };
  if (payload.error || payload.isSubagent || payload.fullyIdle === false
    || (payload.lastUserInput && inputDigest(payload.lastUserInput) !== pending.input)
    || (workspace && !isSameWorkspacePath(workspace, runtime.workspacePath))) return discard;
  try {
    const { owner, turn, archive } = currentSession(runtime.conversationId, opts, { runtime, settings });
    const closed = { ...turn, closedAt: now };
    const result = { memoryTurn: closed };
    if (!archive || !turn.start) return result;
    const file = transcriptFile(owner.conversationId, opts, turn.file);
    const end = boundary(file);
    if (!end || end.size < turn.start.size || !end.size) return result;
    const queue = runtime.memoryQueue.filter(item => item?.epoch === turn.epoch);
    const receipt = { ...closed, end, file: path.basename(file), characterId: owner.characterId,
      userId: owner.userId, identity: owner.identity, workspace: owner.workspace };
    if (!queue.some(item => item.ref === receipt.ref)) queue.push(receipt);
    return { ...result, memoryQueue: queue.slice(-64) };
  } catch {
    return discard;
  }
}
