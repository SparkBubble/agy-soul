import crypto from 'node:crypto';
import { atomicWriteFileSync } from './atomic-fs.mjs';
import { historyPolicy, readEvidence, revokeArchive, sourceBlocked } from './memory-archive.mjs';
import { isCurrent, memoryStateFile, needsContextRefresh, refreshViews, stateStamp } from './memory-context.mjs';
import { checkedPath, digest, newestFirst, memoryError, readMemoryJson, withMemoryLock } from './memory-storage.mjs';
import { redactSecrets } from './memory-transcript.mjs';

const DAY = 86_400_000;
const KINDS = ['preference', 'agreement', 'progress', 'followup', 'journal'];
const MUTATIONS = ['replace', 'close', 'dismiss', 'reschedule', 'mentioned'];
const LIMIT = 32 * 1024 * 1024;
const iso = date => new Date(date).toISOString();

const fail = message => { throw memoryError('MEMORY_INPUT', message); };
const stale = () => { throw memoryError('MEMORY_STALE', 'The memory changed. Review its latest revision.'); };

function dateField(value) {
  if (!value) return '';
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(T.*)?$/.test(value)) fail('Use an ISO date or timestamp.');
  const day = value.slice(0, 10);
  const utc = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(utc.getTime()) || iso(utc).slice(0, 10) !== day) fail('Invalid calendar date.');
  const date = new Date(value.length === 10 ? value + 'T00:00:00' : value);
  if (Number.isNaN(date.getTime())) fail('Invalid date.');
  return iso(date);
}

function cleanText(value, kind) {
  if (typeof value !== 'string' || !value.trim() || value.length > (kind === 'journal' ? 6000 : 800)) {
    fail('Supply a short, nonempty memory.');
  }
  const text = value.trim().replace(/\r\n?/g, '\n');
  if (redactSecrets(text) !== text) fail('Omit sensitive values from memory.');
  return text;
}

function priority(kind, value) {
  if (value === undefined || value === false) return false;
  if (value !== true || !['preference', 'agreement', 'progress'].includes(kind)) {
    fail('Use important:true only for preferences, agreements or project decisions.');
  }
  return true;
}

function cleanTags(input) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > 8 || input.some(tag => typeof tag !== 'string'
    || !tag.trim() || tag.length > 40 || redactSecrets(tag) !== tag)) fail('Use at most eight short tags.');
  return [...new Set(input.map(tag => tag.trim()))];
}

function load(owner) {
  const state = readMemoryJson(memoryStateFile(owner), { version: 1, records: [], receipts: [] }, LIMIT);
  if (state.version !== 1 || !Array.isArray(state.records) || !Array.isArray(state.receipts)) {
    throw memoryError('MEMORY_STATE', 'Invalid state. No data was replaced.');
  }
  const policy = historyPolicy(owner);
  state.records = state.records.filter(r => !r.sources.some(s => sourceBlocked(policy, s.ref, s.workspace, s.at, s.archived)));
  return state;
}

function save(owner, state, restrictive = false) {
  const raw = JSON.stringify(state) + '\n';
  if (Buffer.byteLength(raw) > LIMIT) fail('This memory library is full. Review it in Studio.');
  atomicWriteFileSync(memoryStateFile(owner), raw);
  if (restrictive) atomicWriteFileSync(checkedPath(owner.dir, 'restrictions'), crypto.randomUUID());
  refreshViews(owner, state.records);
}

function inScope(owner, record) {
  return record.scope === 'relationship' || (owner.workspace && record.workspace === owner.workspace);
}

function publicRecord(owner, record) {
  // Do not expose even a lookup handle or a chat ID for another project's log.
  const { workspace, sources, superseded, ...rest } = record;
  return { ...rest, sources: sources.filter(s => s.workspace === owner.workspace && s.archived !== false)
    .map(({ ref, at, revision }) => ({ ref, at, revision })) };
}

export function listRecords(owner, { includeInactive = false, story = false, now = Date.now(), repair } = {}) {
  const stamp = repair && stateStamp(owner);
  const { records } = load(owner);
  if (stamp && needsContextRefresh(owner, records, stamp)) {
    try {
      withMemoryLock({ ...repair, lockWaitMs: 0 }, () => {
        if (stateStamp(owner) === stamp) refreshViews(owner, records);
      });
    } catch {
      // A busy writer or a read-only backup must not hide the authoritative notes.
    }
  }
  return records.filter(r => inScope(owner, r)
    && (includeInactive || (isCurrent(r, now) && (r.scope === 'story') === story)))
    .sort((a, b) => newestFirst(a.updatedAt, b.updatedAt))
    .map(r => publicRecord(owner, r));
}

// The live Hook supplies the triggering turn. An old source may be cited only
// if the original turn can still be read in this exact project.
function sourcesFor(session, op, records) {
  const { owner, turn } = session;
  const refs = op.evidenceRefs ?? [];
  if (!Array.isArray(refs) || refs.length > 5) fail('Use at most five recalled sources.');
  if (refs.length && !session.archive) fail('History is disabled.');
  const quiet = refs.length ? quietSources(owner, records) : null;
  const sources = [{ ref: turn.ref, workspace: owner.workspace, at: turn.startedAt, archived: session.archive && !!turn.start }];
  for (const value of refs) {
    const ref = typeof value === 'string' ? value : value?.ref;
    if (!ref || typeof ref !== 'string') fail('A source ref is required.');
    if (quiet.has(ref)) throw memoryError('MEMORY_REFERENCE', 'This source is no longer available to recall.');
    const old = readEvidence(owner, ref, value?.revision);
    if (!sources.some(item => item.ref === ref)) {
      sources.push({ ref, workspace: owner.workspace, at: old.startedAt, revision: old.revision });
    }
  }
  return sources;
}

function addRecord(session, op, now, records) {
  const kind = op.op === 'journal' ? 'journal' : op.kind;
  if (!KINDS.includes(kind)) fail('Unknown memory kind.');
  if (op.basis && !['explicit', 'shared', 'impression'].includes(op.basis)) fail('Unknown basis.');
  if (op.basis === 'impression' && kind !== 'journal') fail('Keep inferences in the journal.');
  const sources = sourcesFor(session, op, records);
  const project = sources.length > 1 || kind === 'progress';
  const scope = op.scope ?? (project ? 'project' : 'relationship');
  if (!['relationship', 'project', 'story'].includes(scope)
    || (scope === 'story' && kind !== 'journal') || (scope === 'relationship' && project)) {
    fail('Projects and recalled sources stay in their workspace. Stories belong in the journal.');
  }
  const notBefore = dateField(op.notBefore ?? op.dueAt);
  if (notBefore && kind !== 'followup') fail('Only followups have a next check-in.');
  const expiresAt = dateField(op.expiresAt)
    || (op.duration === 'recent' ? iso(now + (session.settings?.memoryRecentDays ?? 30) * DAY) : '');
  if (expiresAt && (Date.parse(expiresAt) <= now || (notBefore && expiresAt <= notBefore))) fail('Invalid expiry.');
  return {
    id: 'm_' + crypto.randomBytes(8).toString('hex'), revision: 1,
    kind, scope, workspace: scope === 'relationship' ? '' : session.owner.workspace,
    basis: kind === 'journal' ? 'impression' : op.basis || (kind === 'progress' ? 'shared' : 'explicit'),
    text: cleanText(op.text, kind), tags: cleanTags(op.tags), milestone: kind === 'journal' && op.milestone === true,
    important: priority(kind, op.important),
    status: 'active', writtenAt: iso(now), updatedAt: iso(now), eventAt: sources[1]?.at || sources[0].at,
    notBefore: kind === 'followup' ? notBefore || iso(now + (session.settings?.memoryCheckinDelayHours ?? 6) * 3600_000) : '',
    expiresAt, sources,
  };
}

function checkedRecord(state, owner, op) {
  const record = state.records.find(item => item.id === op.id && inScope(owner, item));
  if (!record || record.revision !== op.ifRevision) stale();
  return record;
}

function mutate(record, op, now, session, records) {
  if (op.scope && op.scope !== record.scope) fail('Do not expand the scope of a memory.');
  if (op.kind && op.kind !== record.kind) fail('Kind cannot change.');
  if (op.op === 'replace') {
    if (op.basis && op.basis !== record.basis) fail('Keep subjective impressions in the journal.');
    record.text = cleanText(op.text, record.kind);
    if (op.tags !== undefined) record.tags = cleanTags(op.tags);
    if (op.important !== undefined) record.important = priority(record.kind, op.important);
    if (session) {
      const sources = sourcesFor(session, op, records);
      if (sources.length > 1 && record.scope === 'relationship') fail('Keep old evidence in its project.');
      if (record.kind !== 'journal') {
        record.superseded = [...new Set([...(record.superseded || []), ...record.sources.map(s => s.ref)])]
          .filter(ref => !sources.some(s => s.ref === ref));
        record.sources = sources;
        record.eventAt = sources[1]?.at || sources[0].at;
      } else {
        for (const item of sources) if (!record.sources.some(s => s.ref === item.ref)) record.sources.push(item);
      }
    }
    if (op.expiresAt !== undefined) record.expiresAt = dateField(op.expiresAt);
    if (op.duration === 'recent') record.expiresAt = iso(now + (session?.settings?.memoryRecentDays ?? 30) * DAY);
    if (op.milestone !== undefined && record.kind === 'journal') record.milestone = op.milestone === true;
  } else if (op.op === 'dismiss' || op.op === 'close') {
    record.status = op.op === 'dismiss' ? 'dismissed' : 'closed';
  } else if (op.op === 'reschedule' || op.op === 'mentioned') {
    if (record.kind !== 'followup') fail('Only followups can be rescheduled.');
    const when = op.op === 'mentioned'
      ? iso(now + (session?.settings?.memoryCheckinCooldownDays ?? 7) * DAY) : dateField(op.notBefore ?? op.dueAt);
    if (!when || (op.op !== 'mentioned' && record.expiresAt && when >= record.expiresAt)) fail('Check the followup date.');
    record.notBefore = record.expiresAt && when >= record.expiresAt ? record.expiresAt : when;
  } else if (op.op === 'restore' && !session) {
    record.status = 'active';
    record.expiresAt = '';
  } else fail('Unsupported operation.');
  record.revision++;
  record.updatedAt = iso(now);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return typeof value === 'string' ? value.trim() : value;
}

export function forgetHistory(owner, input, opts = {}) {
  return withMemoryLock(opts, () => {
    const before = load(owner).records.length;
    revokeArchive(owner, input, opts);
    const after = load(owner);
    save(owner, after);
    return { removedRecords: before - after.records.length };
  });
}

// Foreground only. Validate the complete batch in memory and replace the one
// authoritative file once. Receipts contain digests and IDs, never past text.
export function applyMemory(session, input, opts = {}) {
  if (session.target !== input.expectedTarget || input.source !== 'current-user-turn') {
    throw memoryError('MEMORY_TARGET', 'Use the current foreground target and current-user-turn.');
  }
  const { owner, turn } = session;
  const ops = input.ops;
  if (!Array.isArray(ops) || !ops.length || ops.length > 12) fail('Use 1–12 operations.');
  if (ops.some(op => !op || typeof op !== 'object' || Array.isArray(op))) fail('Invalid operation.');
  return withMemoryLock(opts, () => {
    const now = opts.now === undefined ? Date.now() : new Date(opts.now).getTime();
    if (ops.length === 1 && ops[0].op === 'exclude') {
      forgetHistory(owner, { ref: turn.ref, current: true }, opts);
      return [{ status: 'excluded' }];
    }
    if (sourceBlocked(historyPolicy(owner), turn.ref, owner.workspace, turn.startedAt, session.archive)) {
      throw memoryError('MEMORY_EXCLUDED', 'This turn is excluded.');
    }
    const state = load(owner);
    const keys = ops.map(op => digest(JSON.stringify([turn.ref, canonical(op)])));
    // A receipt describes a previous write. Only replay it if the live library
    // still agrees. A complete batch can advance the same item more than once.
    const retries = new Map();
    for (const key of keys) {
      const previous = state.receipts.find(item => item.key === key)?.result;
      if (previous) retries.set(previous.id, previous);
    }
    for (const { id, revision, status } of retries.values()) {
      const live = checkedRecord(state, owner, { id, ifRevision: revision });
      if (live.status !== status || (status === 'active' && !isCurrent(live, now))) stale();
    }
    const results = [];
    let changed = false;
    for (const [index, op] of ops.entries()) {
      const key = keys[index];
      const receipt = state.receipts.find(item => item.key === key);
      if (receipt) {
        results.push({ ...receipt.result, replayed: true });
        continue;
      }
      let record;
      if (op.op === 'add' || op.op === 'journal') {
        const candidate = addRecord(session, op, now, state.records);
        if (state.records.some(r => inScope(owner, r) && r.status === 'dismissed'
          && r.text === candidate.text && r.kind === candidate.kind)) {
          throw memoryError('MEMORY_DISMISSED', 'Respect the earlier request not to bring this up.');
        }
        record = state.records.find(item => inScope(owner, item) && item.kind === candidate.kind
          && item.scope === candidate.scope && item.text === candidate.text && isCurrent(item, now)
          && (item.kind !== 'journal' || item.sources[0].ref === turn.ref));
        if (!record) {
          record = candidate;
          state.records.unshift(record);
        }
      } else if (MUTATIONS.includes(op.op)) {
        record = checkedRecord(state, owner, op);
        if (!isCurrent(record, now)) stale();
        mutate(record, op, now, session, state.records);
      } else fail('Unsupported operation.');
      const result = { id: record.id, revision: record.revision, status: record.status };
      results.push(result);
      state.receipts.unshift({ key, result });
      changed = true;
    }
    if (changed) {
      state.receipts = state.receipts.slice(0, 256);
      save(owner, state, ops.some(op => op.op === 'dismiss'));
    }
    return results;
  });
}

// Studio may correct, restore or permanently forget exactly the reviewed revision.
// Only forgetting raw evidence cascades to other records, never a simple edit.
export function manageRecord(owner, op, opts = {}) {
  return withMemoryLock(opts, () => {
    const state = load(owner);
    const record = checkedRecord(state, owner, op);
    if (op.op === 'forget') {
      state.records = state.records.filter(r => r.id !== record.id);
    } else {
      mutate(record, op, Date.now(), null);
      if (op.op === 'replace') {
        record.edited = true;
        if (record.kind !== 'journal') {
          record.superseded = [...new Set([...(record.superseded || []), ...record.sources.map(s => s.ref)])];
        }
      }
    }
    save(owner, state, ['forget', 'dismiss'].includes(op.op));
    return { id: record.id, revision: record.revision, forgotten: op.op === 'forget' };
  });
}

export function quietSources(owner, records = load(owner).records) {
  const refs = new Set();
  for (const r of records.filter(record => inScope(owner, record))) {
    if (r.status === 'dismissed' || r.scope === 'story') {
      for (const s of r.sources) if (s.workspace === owner.workspace) refs.add(s.ref);
    }
    for (const ref of r.superseded || []) refs.add(ref);
  }
  return refs;
}
