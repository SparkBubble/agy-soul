import { flushArchiveQueue, searchArchive } from './memory-archive.mjs';
import { applyMemory, listRecords, quietSources } from './memory-state.mjs';
import { currentSession } from './memory-session.mjs';
import { excerpt, foldText } from './memory-search.mjs';
import { memoryError, withMemoryLock } from './memory-storage.mjs';
import { getMemoryBundle } from './memory.mjs';

function recallNotes(owner, input, opts) {
  if (input.cursor || input.action === 'around' || (input.speaker && input.speaker !== 'both')) return [];
  const limit = Math.min(8, Math.max(1, Number(input.limit) || 5));
  const queries = Array.isArray(input.queries) ? input.queries : [];
  const matches = value => !queries.length || queries.some(q => foldText(value).includes(foldText(q)));
  const records = listRecords(owner, { story: input.story === true, repair: opts });
  const picked = [];
  for (const r of records) {
    if (input.id && r.id !== input.id) continue;
    if (input.from && Date.parse(r.eventAt) < Date.parse(input.from)) continue;
    if (input.to && Date.parse(r.eventAt) > Date.parse(input.to)) continue;
    if (!matches([r.text, ...r.tags].join('\n'))) continue;
    picked.push({ ...r, text: excerpt(r.text, queries, input.id ? 6000 : 560) });
    if (picked.length === limit) return picked;
  }
  if (input.id || input.story || input.from || input.to || !queries.length) return picked;
  const manual = getMemoryBundle(owner, opts);
  const notes = [manual.shared, manual.core, ...manual.journal];
  for (const row of notes) {
    if (!row.content || !matches([row.content, ...(row.tags || [])].join('\n'))) continue;
    picked.push({ manual: true, id: row.id, date: row.date, text: excerpt(row.content, queries, 560) });
    if (picked.length === limit) break;
  }
  return picked;
}

function verify(conversationId, input, opts) {
  if (opts.env?.ANTIGRAVITY_CONVERSATION_ID && opts.env.ANTIGRAVITY_CONVERSATION_ID !== conversationId) {
    throw memoryError('MEMORY_TARGET', 'Use the active conversation.');
  }
  const session = currentSession(conversationId, opts);
  if (typeof input.expectedTarget !== 'string' || input.expectedTarget !== session.target) {
    throw memoryError('MEMORY_TARGET', 'The active identity changed. Use the latest context.');
  }
  const forbidden = ['path', 'file', 'dataDir', 'workspace', 'workspacePath', 'characterId', 'userId', 'force', 'conversationId'];
  if (forbidden.some(k => Object.hasOwn(input, k) || input.ops?.some?.(op => op && Object.hasOwn(op, k)))) {
    throw memoryError('MEMORY_TARGET', 'The active cards and workspace are resolved by the plugin.');
  }
  return session;
}

export function runForegroundTool(command, conversationId, input, opts = {}) {
  const initial = verify(conversationId, input, opts);
  if (command === 'apply') {
    return withMemoryLock(opts, () => {
      const session = verify(conversationId, input, opts);
      if (initial.turn.ref !== session.turn.ref) throw memoryError('MEMORY_TARGET', 'The user turn changed.');
      return { results: applyMemory(session, input, opts) };
    });
  }
  if (command !== 'recall') throw memoryError('MEMORY_INPUT', 'Unknown memory tool.');
  const { owner, archive } = initial;
  const action = input.action || 'search';
  const notesOnly = action === 'get' || input.story === true;
  if (!['recent', 'search', 'get', 'around'].includes(action) || (action === 'get' && !input.id)
    || (action === 'search' && (!Array.isArray(input.queries) || !input.queries.length))
    || (input.queries && (!Array.isArray(input.queries) || input.queries.length > 5
      || input.queries.some(q => typeof q !== 'string' || !q.trim() || q.length > 160)))) {
    throw memoryError('MEMORY_INPUT', 'Use search with queries, recent, around with ref, or get with id.');
  }
  let pending = false;
  if (archive && !notesOnly) {
    try {
      // A sandbox may hide host logs even when the memory library is writable.
      // Only Studio can declare an unseen queued turn permanently unavailable.
      const flushed = flushArchiveQueue({ ...opts, deferUnverified: true }, { onlyOwner: owner, maxChats: 24 });
      pending = flushed.pending || flushed.errors > 0;
    } catch {
      pending = true;
    }
  }
  const session = verify(conversationId, input, opts);
  if (initial.turn.ref !== session.turn.ref) throw memoryError('MEMORY_TARGET', 'The user turn changed.');
  const history = archive && !notesOnly
    ? searchArchive(owner, input, { ...opts, quiet: quietSources(owner) })
    : { results: [], partial: false };
  const notes = recallNotes(owner, input, opts);
  return { ...history, archiveEnabled: archive, pending, notes, evidenceOnly: true };
}
