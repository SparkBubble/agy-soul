import fs from 'node:fs';
import { atomicWriteFileSync, atomicWriteJsonSync } from './atomic-fs.mjs';
import { getPairStorageKeys, getPaths, isValidId } from './paths.mjs';
import { journalEntryRevision, parseJournalMd } from './memory.mjs';
import { refreshJournalPins } from './journal-pins.mjs';
import {
  checkedPath, digest, identityEpoch, memoryError, readMemoryJson, readOptional,
  resolvePairMemoryDir, sharedMemoryFile, withMemoryLock,
} from './memory-storage.mjs';

// Keep legacy content out of the normal read path. The notice requires metadata only.
// A reclaimed card ID never silently acquires a previous owner's migration offer.
function locations({ characterId, userId }, opts) {
  if (!isValidId(userId) || (characterId !== null && !isValidId(characterId))) return null;
  if (identityEpoch('user', userId, opts) || identityEpoch('character', characterId, opts)) return null;
  const { dataDir } = getPaths(opts);
  const pair = characterId ? getPairStorageKeys(characterId, userId).pairKey : '';
  const key = pair ? 'pair-' + pair : 'user-' + userId;
  const sources = { shared: checkedPath(dataDir, 'memories', 'shared', userId + '.md') };
  const targets = { shared: sharedMemoryFile(userId, opts) };
  if (pair) {
    const target = resolvePairMemoryDir(characterId, userId, opts);
    for (const part of ['core', 'journal']) {
      sources[part] = checkedPath(dataDir, 'memories', 'pairs', pair, part + '.md');
      targets[part] = checkedPath(target, part + '.md');
    }
  }
  return {
    key, sources, targets,
    receipt: checkedPath(dataDir, 'memory-v2', 'imports', key + '.json'),
    sharedReceipt: checkedPath(dataDir, 'memory-v2', 'imports', 'shared-' + userId + '.json'),
  };
}

export function migrationNotice(target, opts = {}) {
  try {
    const paths = locations(target, opts);
    if (!paths) return null;
    const receipt = readMemoryJson(paths.receipt, {});
    if (receipt.dismissed) return null;
    const parts = [];
    for (const [part, file] of Object.entries(paths.sources)) {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile() || !stat.size) continue;
      const marker = part === 'shared' ? readMemoryJson(paths.sharedReceipt, {}) : receipt;
      if (marker[part] !== stamp(stat)) parts.push(part);
    }
    return parts.length ? { parts, key: paths.key } : null;
  } catch {
    return null;
  }
}

const stamp = stat => [stat.size, stat.mtimeMs, stat.ino].join('/');

export function dismissMigration(target, key, opts = {}) {
  return withMemoryLock(opts, () => {
    const paths = locations(target, opts);
    if (!paths || paths.key !== key) throw memoryError('MIGRATION_STALE', 'Review the active cards again.');
    atomicWriteJsonSync(paths.receipt, { ...readMemoryJson(paths.receipt, {}), dismissed: true });
  });
}

// No rewriting of old Markdown. Preserve even unknown frontmatter and entry attributes.
// Entries have stable IDs. Refuse malformed fragments rather than claiming a partial parse succeeded.
function journalBlocks(raw) {
  if (!raw.trim()) return [];
  const blocks = raw.split(/(?=^[ \t]*<!--[ \t]*soul-entry\b[^\n]*-->[ \t]*\r?$)/m)
    .filter(block => block?.trim());
  const ids = new Set();
  return blocks.map(block => {
    const entries = parseJournalMd(block);
    if (entries.length !== 1 || !/^\s*<!--\s*soul-entry\b[^>\n]*\sid=(?:"[^"\n]+"|'[^'\n]+')/.test(block)
      || ids.has(entries[0].id)) {
      throw memoryError('MIGRATION_JOURNAL', 'Unrecognized journal or duplicate ID. Review it manually.');
    }
    ids.add(entries[0].id);
    return { entry: entries[0], block };
  });
}

function inspect(target, opts) {
  const paths = locations(target, opts);
  if (!paths) throw memoryError('MIGRATION_OWNER', 'Select the original user card and, for a journal, its character.');
  const parts = {};
  for (const [part, file] of Object.entries(paths.sources)) {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || !stat.size) continue;
    const raw = readOptional(file, { limit: 32 * 1024 * 1024 });
    if (!raw?.trim()) continue;
    if (stamp(stat) !== stamp(fs.statSync(file))) throw memoryError('MIGRATION_STALE', 'Source changed. Preview again.');
    parts[part] = { raw, stamp: stamp(stat), hash: digest(raw) };
  }
  const revision = digest(JSON.stringify([paths.key, target.conversationId, ...Object.entries(parts)
    .map(([key, part]) => [key, part.hash])]));
  return { paths, parts, revision };
}

export function previewMigration(target, opts = {}) {
  const { paths, parts, revision } = inspect(target, opts);
  const summary = {};
  for (const [part, { raw }] of Object.entries(parts)) {
    const current = readOptional(paths.targets[part]);
    if (part === 'journal') {
      try {
        const existing = new Map(journalBlocks(current ?? '').map(({ entry }) => [entry.id, journalEntryRevision(entry)]));
        const blocks = journalBlocks(raw);
        const conflicts = blocks.filter(({ entry }) => existing.has(entry.id)
          && existing.get(entry.id) !== journalEntryRevision(entry)).length;
        summary[part] = { count: blocks.length, conflicts };
      } catch (err) {
        if (err.code !== 'MIGRATION_JOURNAL') throw err;
        summary[part] = { reviewRequired: true };
      }
    } else {
      summary[part] = { chars: raw.length, conflict: current !== null && current !== raw };
    }
  }
  return { revision, characterId: target.characterId, userId: target.userId, parts: summary };
}

// Receipt is written last. On retry compare the bytes and IDs in the new library first.
// Never overwrite edits or reinsert previously imported and subsequently forgotten material.
export function migrateMemory(target, input, opts = {}) {
  return withMemoryLock(opts, () => {
    const { paths, parts, revision } = inspect(target, opts);
    if (input.revision !== revision) throw memoryError('MIGRATION_STALE', 'Source or cards changed. Preview again.');
    const selected = input.include ?? Object.keys(parts);
    if (!Array.isArray(selected) || !selected.length || selected.some(p => typeof p !== 'string' || !Object.hasOwn(parts, p))) {
      throw memoryError('MIGRATION_PARTS', 'Choose available parts from the preview.');
    }
    const receipt = readMemoryJson(paths.receipt, {});
    const shared = readMemoryJson(paths.sharedReceipt, {});
    const result = { copied: [], skipped: [], conflicts: [], journalCount: 0 };
    for (const part of new Set(selected)) {
      const { raw, stamp, hash } = parts[part];
      const record = part === 'shared' ? shared : receipt;
      if (record[part + 'Hash'] === hash) {
        // A backup tool can touch an unchanged source. Refresh only its marker.
        record[part] = stamp;
        result.skipped.push(part);
        continue;
      }
      const file = paths.targets[part];
      const current = readOptional(file);
      if (part === 'journal') {
        try {
          const prior = new Set(receipt.journalIds || []);
          const existing = new Map(journalBlocks(current ?? '').map(({ entry }) => [entry.id, journalEntryRevision(entry)]));
          const additions = [];
          for (const { entry, block } of journalBlocks(raw)) {
            const id = digest(entry.id);
            if (existing.has(entry.id) && existing.get(entry.id) !== journalEntryRevision(entry)) {
              result.conflicts.push('journal:' + entry.id);
              continue;
            }
            if (!existing.has(entry.id) && !prior.has(id)) additions.push(block);
            prior.add(id);
          }
          if (additions.length) {
            const merged = (current ? current + '\n\n' : '') + additions.join('');
            atomicWriteFileSync(file, merged);
            refreshJournalPins(file, merged);
            result.journalCount = additions.length;
          }
          receipt.journalIds = [...prior];
          (additions.length ? result.copied : result.skipped).push(part);
          if (result.conflicts.some(id => id.startsWith('journal:'))) continue;
        } catch (err) {
          if (err.code !== 'MIGRATION_JOURNAL') throw err;
          result.conflicts.push(part);
          continue;
        }
      } else if (current === raw) {
        result.skipped.push(part);
      } else if (current !== null || record[part + 'Hash']) {
        result.conflicts.push(part);
        continue;
      } else {
        atomicWriteFileSync(file, raw);
        result.copied.push(part);
      }
      record[part] = stamp;
      record[part + 'Hash'] = hash;
    }
    if (selected.includes('shared')) atomicWriteJsonSync(paths.sharedReceipt, shared);
    atomicWriteJsonSync(paths.receipt, receipt);
    return result;
  });
}
