import fs from 'node:fs';
import { atomicWriteFileSync } from './atomic-fs.mjs';
import { checkedPath, digest, newestFirst, readMemoryJson } from './memory-storage.mjs';
import { excerpt } from './memory-search.mjs';

const VIEW_LIMIT = 192 * 1024;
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
    const pool = [
      ...high.slice(-6), ...high.slice(0, 6), ...diary.slice(0, 10),
      ...latest.filter(r => r.kind === 'followup').slice(0, 24),
      ...latest.filter(r => !['journal', 'followup'].includes(r.kind)).slice(0, 60),
    ];
    const seen = new Set();
    const rows = [];
    let size = 0;
    for (const r of pool) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const row = { id: r.id, revision: r.revision, kind: r.kind, scope: r.scope,
        text: excerpt(r.text, [], r.kind === 'journal' ? 480 : 320), tags: r.tags, milestone: r.milestone,
        writtenAt: r.writtenAt, updatedAt: r.updatedAt, eventAt: r.eventAt, expiresAt: r.expiresAt,
        notBefore: r.notBefore, status: r.status };
      size += Buffer.byteLength(JSON.stringify(row)) + 1;
      if (size < VIEW_LIMIT - 512) rows.push(row);
    }
    atomicWriteFileSync(checkedPath(dir, scopeFile(key)), JSON.stringify({ stamp, rows }) + '\n');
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
      if (view?.stamp !== stamp || !Array.isArray(view.rows)) return true;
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

export function selectContext(owner, settings, now = new Date(), view = loadContextRows(owner)) {
  const time = new Date(now).getTime();
  const rows = view.filter(r => isCurrent(r, time))
    .sort((a, b) => newestFirst(a.updatedAt, b.updatedAt));
  const diary = rows.filter(r => r.kind === 'journal');
  const facts = rows.filter(r => r.kind !== 'journal' && r.kind !== 'followup');
  const recent = diary.slice(0, Math.min(5, settings.memoryRecentJournalCount ?? 5));
  const milestones = diary.filter(r => r.milestone && !recent.includes(r));
  const open = rows.filter(r => r.kind === 'followup' && (!r.notBefore || Date.parse(r.notBefore) <= time));
  const pick = list => {
    if (!list.length) return [];
    const offset = parseInt(digest(owner.conversationId || owner.identity).slice(0, 8), 16) % list.length;
    return [list[offset]];
  };
  const active = settings.memoryFlashbackEnabled !== false;
  const selected = [
    ...facts.slice(0, 3),
    ...(active ? pick(open) : []),
    ...(active ? pick(milestones) : []),
    ...recent.slice(0, 2), ...facts.slice(3, 14), ...recent.slice(2),
  ];
  return selected.map(r => {
    const label = r.kind === 'followup' ? 'followup if welcome'
      : r.kind === 'journal' ? (r.milestone ? 'shared milestone, journal' : 'journal perspective') : r.kind;
    const scope = r.scope === 'project' ? ', project' : '';
    const date = (r.eventAt || r.writtenAt).slice(0, 10);
    const written = r.writtenAt.slice(0, 10);
    const timing = r.kind === 'journal' && date !== written ? 'event ' + date + ', written ' + written : date;
    return { id: r.id, text: '[' + label + scope + ' ' + r.id + '@' + r.revision + ' ' + timing + '] ' + r.text };
  });
}
