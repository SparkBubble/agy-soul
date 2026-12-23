import fs from 'node:fs';
import { atomicWriteFileSync } from './atomic-fs.mjs';
import { checkedPath, digest, newestFirst, readMemoryJson } from './memory-storage.mjs';
import { excerpt } from './memory-search.mjs';
import { formatLocalDate } from './temporal.mjs';

const VIEW_LIMIT = 320 * 1024;
const VIEW_VERSION = 2;
const RECENT_FACTS = 16;
const TOPIC_SLOTS = 4;
const scopeFile = key => /^(relationship|[a-f0-9]{32})$/.test(key) ? key + '.json' : null;

export function memoryStateFile(owner) {
  return checkedPath(owner.dir, 'state.json');
}

export function stateStamp(owner) {
  return [memoryStateFile(owner), checkedPath(owner.dir, 'revocations.json')].map(file => {
    const s = fs.statSync(file, { throwIfNoEntry: false });
    return s ? [s.ino, s.size, s.mtimeMs].join('/') : '';
  }).join('|');
}

export function isCurrent(record, now = Date.now()) {
  return record.status === 'active' && (!record.expiresAt || Date.parse(record.expiresAt) > now);
}

// Called per scope in both the writer and the Hook. Older notes have no
// explicit priority. Keep a longstanding example of each kind in the mix
// instead of filling every reserved place from the same recent edits.
function lastingFacts(facts) {
  const durable = facts.filter(r => !r.expiresAt);
  const kinds = facts[0]?.scope === 'project' ? ['progress', 'agreement', 'preference'] : ['preference', 'agreement'];
  return [...new Set([
    ...durable.filter(r => r.important === true),
    ...durable.filter(r => r.revision > 1),
    ...kinds.map(kind => durable.findLast(r => r.kind === kind)).filter(Boolean),
    ...durable,
  ])];
}

// Small derived views keep the Hook independent of the length of a diary.
// Stamp both state and revocations. A crash or outside edit makes old views
// unreadable to the Hook until the Sidecar or CLI regenerates them.
export function refreshViews(owner, records) {
  const stamp = stateStamp(owner);
  const dir = checkedPath(owner.dir, 'context');
  const groups = new Map();
  for (const record of records) {
    if (record.status !== 'active' || record.scope === 'story') continue;
    const key = record.scope === 'relationship' ? 'relationship' : record.workspace;
    if (!scopeFile(key)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir)) {
      if (/^(relationship|[a-f0-9]{32})\.json$/.test(name) && !groups.has(name.slice(0, -5))) {
        fs.unlinkSync(checkedPath(dir, name));
      }
    }
  }
  for (const [key, items] of groups) {
    const latest = [...items].sort((a, b) => newestFirst(a.updatedAt, b.updatedAt));
    const diary = latest.filter(r => r.kind === 'journal');
    const high = diary.filter(r => r.milestone);
    const facts = latest.filter(r => r.kind !== 'journal' && r.kind !== 'followup');
    const lasting = lastingFacts(facts);
    const pool = [
      ...lasting.slice(0, 4), ...facts.slice(0, RECENT_FACTS),
      ...high.slice(-6), ...high.slice(0, 6), ...diary.slice(0, 5),
      ...latest.filter(r => r.kind === 'followup').slice(0, 24),
      ...lasting.slice(4, 24), ...diary.slice(5, 30), ...facts.slice(RECENT_FACTS, 640),
    ];
    const packed = new Map();
    let size = 0;
    for (const r of pool) {
      if (packed.has(r.id)) continue;
      const row = { id: r.id, revision: r.revision, kind: r.kind, scope: r.scope,
        text: excerpt(r.text, [], r.kind === 'journal' ? 640 : r.important ? 800 : 480),
        tags: r.tags, milestone: r.milestone, important: r.important,
        writtenAt: r.writtenAt, updatedAt: r.updatedAt, eventAt: r.eventAt, expiresAt: r.expiresAt,
        notBefore: r.notBefore, status: r.status };
      const bytes = Buffer.byteLength(JSON.stringify(row)) + 1;
      if (size + bytes > VIEW_LIMIT - 512) continue;
      packed.set(r.id, row);
      size += bytes;
    }
    // Keep the writer's order when one batch shares a timestamp. Packing
    // priority must not change which entry came first when the Hook reads it.
    const rows = latest.filter(r => packed.has(r.id)).map(r => packed.get(r.id));
    atomicWriteFileSync(checkedPath(dir, scopeFile(key)), JSON.stringify({ version: VIEW_VERSION, stamp, rows }) + '\n');
  }
}

// A profile restore can change the file identity even when the contents are
// intact. Only a writer can rebuild these views from the filtered state.
export function needsContextRefresh(owner, records, stamp) {
  const scopes = new Set();
  for (const row of records) {
    if (row.status !== 'active' || row.scope === 'story') continue;
    if (row.scope === 'relationship') scopes.add('relationship');
    else if (owner.workspace && row.workspace === owner.workspace) scopes.add(owner.workspace);
  }
  for (const key of scopes) {
    try {
      const view = readMemoryJson(checkedPath(owner.dir, 'context', scopeFile(key)), null, VIEW_LIMIT);
      if (view?.version !== VIEW_VERSION || view.stamp !== stamp || !Array.isArray(view.rows)) return true;
    } catch {
      return true;
    }
  }
  return false;
}

export function loadContextRows(owner) {
  const stamp = stateStamp(owner);
  if (stamp === '|') return [];
  const rows = [];
  for (const key of ['relationship', owner.workspace]) {
    if (!scopeFile(key)) continue;
    const file = checkedPath(owner.dir, 'context', scopeFile(key));
    const view = readMemoryJson(file, null, VIEW_LIMIT);
    if (view?.stamp === stamp && Array.isArray(view.rows)) rows.push(...view.rows);
  }
  return rows;
}

// Never search full state from the Hook. Keep previous matches when a short
// follow-up has no new cues, subject to the same status and scope checks.
function topicalFacts(facts, reserved, { score, previousParts = {} }) {
  const ranked = [];
  for (const row of facts.slice(RECENT_FACTS)) {
    if (reserved.includes(row)) continue;
    const weight = score?.(row) || 0;
    if (weight || Object.hasOwn(previousParts, row.id)) ranked.push({ row, weight });
  }
  return ranked.sort((a, b) => b.weight - a.weight).slice(0, TOPIC_SLOTS).map(item => item.row);
}

export function selectContext(owner, settings, now = new Date(), view = loadContextRows(owner), topic = {}) {
  if (settings.memoryEnabled === false) return [];
  const time = new Date(now).getTime();
  const rows = view.filter(r => isCurrent(r, time))
    .sort((a, b) => newestFirst(a.updatedAt, b.updatedAt));
  const diary = rows.filter(r => r.kind === 'journal');
  const facts = rows.filter(r => r.kind !== 'journal' && r.kind !== 'followup');
  const personal = lastingFacts(facts.filter(r => r.scope === 'relationship')).slice(0, 2);
  const shared = lastingFacts(facts.filter(r => r.kind === 'fact')).slice(0, 2);
  const project = lastingFacts(facts.filter(r => r.scope === 'project')).slice(0, 2);
  const topical = topicalFacts(facts, [...personal, ...project, ...shared], topic);
  const recent = diary.slice(0, Math.min(30, settings.memoryRecentJournalCount ?? 5));
  const milestones = diary.filter(r => r.milestone && !recent.includes(r));
  const open = rows.filter(r => r.kind === 'followup' && (!r.notBefore || Date.parse(r.notBefore) <= time));
  const pick = list => {
    if (!list.length) return [];
    const offset = parseInt(digest(owner.conversationId || owner.identity).slice(0, 8), 16) % list.length;
    return [list[offset]];
  };
  const selected = [...new Set([
    shared[0], personal[0], project[0], facts[0], ...topical.slice(0, 1),
    ...pick(open), ...pick(milestones),
    shared[1], personal[1], project[1], ...topical.slice(1),
    ...recent.slice(0, 2), ...facts.slice(1, RECENT_FACTS), ...recent.slice(2),
  ].filter(Boolean))];
  return selected.map(r => {
    const label = r.kind === 'fact' ? 'shared user fact'
      : r.kind === 'impression' ? 'subjective impression, tentative'
      : r.kind === 'bond' ? 'relationship change, subjective'
      : r.kind === 'followup' ? 'followup if welcome'
      : r.kind === 'journal' ? (r.milestone ? 'shared milestone, journal' : 'journal perspective') : r.kind;
    const scope = r.scope === 'project' ? ', project' : '';
    const written = formatLocalDate(r.writtenAt);
    const date = r.eventAt && r.eventAt !== r.writtenAt ? formatLocalDate(r.eventAt) : written;
    const timing = r.kind === 'journal' && date !== written ? 'event ' + date + ', written ' + written : date;
    return { id: r.id, text: '[' + label + scope + ' ' + r.id + '@' + r.revision + ' ' + timing + '] ' + r.text };
  });
}
