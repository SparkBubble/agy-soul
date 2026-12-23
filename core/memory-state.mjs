import crypto from 'node:crypto';
import { atomicWriteFileSync } from './atomic-fs.mjs';
import { historyPolicy, readEvidence, revokeArchive, sourceBlocked } from './memory-archive.mjs';
import { isCurrent, memoryStateFile, needsContextRefresh, refreshViews, stateStamp } from './memory-context.mjs';
import { checkedPath, digest, newestFirst, memoryError, readMemoryJson, readSharedFacts,
  sharedFactsFile, SHARED_FACT_LIMIT, withMemoryLock } from './memory-storage.mjs';
import { redactSecrets } from './memory-transcript.mjs';

const DAY = 86_400_000;
const KINDS = ['preference', 'habit', 'detail', 'impression', 'bond', 'agreement', 'progress', 'followup', 'journal', 'fact'];
const subjective = kind => ['impression', 'bond', 'journal'].includes(kind);
const factId = id => typeof id === 'string' && id.startsWith('f_');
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
  if (value !== true || !['preference', 'habit', 'detail', 'agreement', 'progress', 'fact'].includes(kind)) {
    fail('Use important:true only for explicit details, preferences, agreements or project decisions.');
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

function encodeState(state, limit) {
  const raw = JSON.stringify(state) + '\n';
  if (Buffer.byteLength(raw) > limit) fail('This memory library is full. Review it in Studio.');
  return raw;
}

function save(owner, state, restrictive = false) {
  const raw = encodeState(state, LIMIT);
  atomicWriteFileSync(memoryStateFile(owner), raw);
  if (restrictive) atomicWriteFileSync(checkedPath(owner.dir, 'restrictions'), crypto.randomUUID());
  refreshViews(owner, state.records);
}

function factState(owner) {
  if (!owner.userId) fail('Shared facts require a user card. Use detail for private information.');
  return readSharedFacts(owner.userId, owner);
}

function saveFacts(owner, state) {
  atomicWriteFileSync(sharedFactsFile(owner.userId, owner), encodeState(state, SHARED_FACT_LIMIT));
}

// Validate the entire batch before publishing either file. Keep facts and
// their receipts out of the pair file and its prompt views.
function saveBatch(owner, state, changes, restrictive) {
  const partition = shared => ({
    version: 1,
    ...(shared && state.excluded ? { excluded: state.excluded } : {}),
    records: state.records.filter(r => (r.kind === 'fact') === shared),
    receipts: state.receipts.filter(r => factId(r.result.id) === shared).slice(0, 256),
  });
  if (!changes.some(factId)) return save(owner, partition(false), restrictive);
  const facts = partition(true);
  if (changes.every(factId)) return saveFacts(owner, facts);
  const file = sharedFactsFile(owner.userId, owner);
  const raw = encodeState(facts, SHARED_FACT_LIMIT);
  const previous = load(owner);
  try {
    save(owner, partition(false), restrictive);
    atomicWriteFileSync(file, raw);
  } catch (error) {
    save(owner, previous);
    throw error;
  }
}

function inScope(owner, record) {
  if (record.kind === 'fact') return !!owner.userId && record.scope === 'shared';
  return record.scope === 'relationship' || (owner.workspace && record.workspace === owner.workspace);
}

function publicRecord(owner, record) {
  // Do not expose even a lookup handle or a chat ID for another project's log.
  const { workspace, sources, superseded, ...rest } = record;
  return { ...rest, sources: sources.filter(s => s.workspace === owner.workspace && s.archived !== false
      && (record.kind !== 'fact' || s.origin === owner.identity))
    .map(({ ref, at, revision }) => ({ ref, at, revision })) };
}

export function listRecords(owner, { includeInactive = false, story = false, now = Date.now(), repair } = {}) {
  const stamp = repair && owner.characterId && stateStamp(owner);
  const records = owner.characterId ? load(owner).records : [];
  if (stamp && needsContextRefresh(owner, records, stamp)) {
    try {
      withMemoryLock({ ...repair, lockWaitMs: 0 }, () => {
        if (stateStamp(owner) === stamp) refreshViews(owner, records);
      });
    } catch {
      // A busy writer or a read-only backup must not hide the authoritative notes.
    }
  }
  const visible = owner.userId && !story ? records.concat(factState(owner).records) : records;
  return visible.filter(r => inScope(owner, r)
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
  const quiet = refs.length ? quietSources(owner, records.concat(owner.userId ? factState(owner).records : [])) : null;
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

function factSources(session, op) {
  if (!session.owner.userId || (op.scope && op.scope !== 'shared') || (op.basis && op.basis !== 'explicit')
    || op.evidenceRefs?.length || op.duration || op.expiresAt || op.milestone) {
    fail('Share only stable, explicit user facts from the current turn. Keep private or inferred details with this character.');
  }
  return sourcesFor(session, op, []).map(s => ({ ...s, origin: session.owner.identity }));
}

function addRecord(session, op, now, records) {
  const kind = op.op === 'journal' ? 'journal' : op.kind;
  if (!KINDS.includes(kind)) fail('Unknown memory kind.');
  if (op.basis && !['explicit', 'shared', 'impression'].includes(op.basis)) fail('Unknown basis.');
  if (op.basis === 'impression' && !subjective(kind)) fail('Use impression, bond or journal for interpretations.');
  const fact = kind === 'fact';
  const sources = fact ? factSources(session, op) : sourcesFor(session, op, records);
  const project = sources.length > 1 || kind === 'progress';
  const scope = fact ? 'shared' : op.scope ?? (project ? 'project' : 'relationship');
  if ((!fact && !['relationship', 'project', 'story'].includes(scope))
    || (scope === 'story' && kind !== 'journal') || (scope === 'relationship' && project)) {
    fail('Projects and recalled sources stay in their workspace. Stories belong in the journal.');
  }
  const notBefore = dateField(op.notBefore ?? op.dueAt);
  if (notBefore && kind !== 'followup') fail('Only followups have a next check-in.');
  const expiresAt = dateField(op.expiresAt)
    || (op.duration === 'recent' ? iso(now + (session.settings?.memoryRecentDays ?? 30) * DAY) : '');
  if (expiresAt && (Date.parse(expiresAt) <= now || (notBefore && expiresAt <= notBefore))) fail('Invalid expiry.');
  return {
    id: (fact ? 'f_' : 'm_') + crypto.randomBytes(8).toString('hex'), revision: 1,
    kind, scope, workspace: scope === 'relationship' || fact ? '' : session.owner.workspace,
    basis: subjective(kind) ? 'impression' : op.basis || (kind === 'progress' ? 'shared' : 'explicit'),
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
  if (record.kind === 'fact' && (op.duration || op.expiresAt || op.milestone || op.evidenceRefs?.length)) {
    fail('Keep shared facts independent of temporary plans and past conversations.');
  }
  if (op.op === 'replace') {
    if (op.basis && op.basis !== record.basis) fail('Do not change the basis of a memory.');
    record.text = cleanText(op.text, record.kind);
    if (op.tags !== undefined) record.tags = cleanTags(op.tags);
    if (op.important !== undefined) record.important = priority(record.kind, op.important);
    if (session) {
      const sources = record.kind === 'fact' ? factSources(session, op) : sourcesFor(session, op, records);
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
    let removed = 0;
    // Validate the archive request first, then remove shared facts before
    // revoking the source so other roles cannot keep a stale copy.
    revokeArchive(owner, input, opts, policy => {
      if (!owner.userId) return;
      const facts = factState(owner);
      const keep = facts.records.filter(r => !r.sources.some(s => s.origin === owner.identity &&
        sourceBlocked(policy, s.ref, s.workspace, s.at, s.archived)));
      removed = facts.records.length - keep.length;
      if (removed) saveFacts(owner, { ...facts, records: keep });
    });
    const after = load(owner);
    save(owner, after);
    return { removedRecords: before - after.records.length + removed };
  });
}

// Foreground only. Receipts contain digests and IDs, never past text.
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
    const userOnly = !owner.characterId;
    if (ops.length === 1 && ops[0].op === 'exclude') {
      if (userOnly) {
        const facts = factState(owner);
        facts.records = facts.records.filter(r => !r.sources.some(s => s.ref === turn.ref));
        facts.excluded = [digest(turn.ref), ...(facts.excluded || [])].slice(0, 256);
        saveFacts(owner, facts);
      } else forgetHistory(owner, { ref: turn.ref, current: true }, opts);
      return [{ status: 'excluded' }];
    }
    const isFactOp = op => op.op === 'add' ? op.kind === 'fact' : MUTATIONS.includes(op.op) && factId(op.id);
    if (userOnly && !ops.every(isFactOp)) fail('A user card alone supports only shared facts.');
    const facts = ops.some(isFactOp) ? factState(owner) : null;
    if (facts?.excluded?.includes(digest(turn.ref)) || (!userOnly &&
      sourceBlocked(historyPolicy(owner), turn.ref, owner.workspace, turn.startedAt, session.archive))) {
      throw memoryError('MEMORY_EXCLUDED', 'This turn is excluded.');
    }
    const state = userOnly ? facts : load(owner);
    if (facts && !userOnly) {
      state.records.push(...facts.records);
      state.receipts.push(...facts.receipts);
      state.excluded = facts.excluded;
    }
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
    const changes = [];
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
      changes.push(result.id);
    }
    if (changes.length) saveBatch(owner, state, changes, ops.some(op => op.op === 'dismiss'));
    return results;
  });
}

// Studio may correct, restore or permanently forget exactly the reviewed revision.
// Only forgetting raw evidence cascades to other records, never a simple edit.
export function manageRecord(owner, op, opts = {}) {
  return withMemoryLock(opts, () => {
    const state = factId(op.id) ? factState(owner) : load(owner);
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
    if (record.kind === 'fact') saveFacts(owner, state);
    else save(owner, state, ['forget', 'dismiss'].includes(op.op));
    return { id: record.id, revision: record.revision, forgotten: op.op === 'forget' };
  });
}

export function quietSources(owner, records = load(owner).records.concat(owner.userId ? factState(owner).records : [])) {
  const refs = new Set();
  for (const r of records.filter(record => inScope(owner, record))) {
    if (r.status === 'dismissed' || r.scope === 'story') {
      for (const s of r.sources) if (s.workspace === owner.workspace) refs.add(s.ref);
    }
    for (const ref of r.superseded || []) refs.add(ref);
  }
  return refs;
}
