import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runPreInvocation } from '../hooks/inject.mjs';
import { deleteCard, saveCard, saveSettings, setBindingScope } from '../core/store.mjs';
import { getPaths } from '../core/paths.mjs';
import {
  buildMemorySnapshot, deleteJournalEntry, getMemoryBundle, listJournalEntries,
  savePairCoreMemory, saveSharedMemory, serializeJournalMd, updateJournalEntry,
} from '../core/memory.mjs';
import { dismissMigration, migrateMemory, migrationNotice, previewMigration } from '../core/memory-migration.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, AGY_SOUL_DATA_DIR: path.join(root, 'test library'),
    AGY_SOUL_BRAIN_DIR: path.join(root, 'brain'), AGY_SOUL_DB_DIR: path.join(root, 'db') };
  const opts = { env, dataDir: env.AGY_SOUL_DATA_DIR };
  const paths = getPaths(opts);
  const target = { characterId: 'studio', userId: 'owner', conversationId: 'chat' };
  const card = { id: 'studio', meta: { name: 'Studio' }, body: 'A collaborator' };
  saveCard('character', card, opts);
  saveCard('user', { id: 'owner', meta: { name: 'Owner' }, body: 'Reader' }, opts);
  setBindingScope({ scope: 'global', patch: target }, opts);
  const old = path.join(paths.legacyMemoriesDir, 'pairs', 'studio__owner');
  const facts = path.join(paths.legacyMemoriesDir, 'shared', 'owner.md');
  fs.mkdirSync(old, { recursive: true });
  fs.mkdirSync(path.dirname(facts), { recursive: true });
  const events = [1, 2].map(n => ({ id: 'day-' + n, date: '2025-01-0' + n, pinned: n === 1,
    tags: ['first', '纪念'], conv: 'old-chat', content: 'Legacy day ' + n + '\n---\nMemory' }));
  const journal = path.join(old, 'journal.md');
  fs.writeFileSync(journal, serializeJournalMd(events).replace('date=', 'unknown="extra" date='));
  fs.writeFileSync(path.join(old, 'core.md'), 'Legacy impression');
  fs.writeFileSync(facts, 'Legacy facts');
  const command = (args, input = '') => spawnSync(process.execPath,
    [fileURLToPath(new URL('../scripts/memory-cli.mjs', import.meta.url)), ...args, '--conv', 'chat', '--json'],
    { input: input && JSON.stringify(input), env, encoding: 'utf8' });
  return { opts, target, paths, card, journal, old, facts, events, command };
}

describe('Fresh memory library and deliberate imports', () => {
  it('keeps old text out of the first turn and migrates exactly once via the active CLI', t => {
    const { target, opts, paths, journal, command, events } = fixture(t);
    const raw = fs.readFileSync(journal, 'utf8');
    const initial = runPreInvocation({ ...target, isSubagent: false, initialNumSteps: 1,
      invocationNum: 0, lastUserInput: 'Legacy day' }, opts);
    assert.doesNotMatch(JSON.stringify(initial), /Legacy/);
    assert.equal(getMemoryBundle(target, opts).journal.length, 0);
    assert.deepEqual(migrationNotice(target, opts).parts, ['shared', 'core', 'journal']);
    assert.equal(fs.existsSync(paths.memoriesDir), false);
    const preview = command(['migration-preview']);
    assert.equal(preview.status, 0, preview.stderr);
    assert.doesNotMatch(preview.stdout, /Legacy/);
    const { revision, parts } = JSON.parse(preview.stdout);
    assert.equal(parts.journal.count, 2);
    assert.equal(fs.existsSync(paths.memoriesDir), false);
    const copied = command(['migrate', '--stdin'], { revision });
    assert.equal(copied.status, 0, copied.stderr);
    assert.equal(JSON.parse(copied.stdout).journalCount, 2);
    assert.equal(migrationNotice(target, opts), null);
    const bundle = getMemoryBundle(target, opts);
    assert.equal(bundle.shared.content, 'Legacy facts');
    assert.equal(bundle.core.content, 'Legacy impression');
    assert.deepEqual(bundle.journal, events.reverse());
    assert.equal(fs.readFileSync(path.join(paths.pairMemoriesDir, 'studio__owner', 'journal.md'), 'utf8'), raw);
    assert.match(buildMemorySnapshot({ resolved: { active: true, ...target }, opts }).memoryBlock, /Legacy day/);
    deleteJournalEntry('studio', 'owner', 'day-2', opts);
    const retry = command(['migrate', '--stdin'], { revision });
    assert.deepEqual(JSON.parse(retry.stdout).copied, []);
    assert.equal(listJournalEntries('studio', 'owner', opts).length, 1);
    assert.equal(fs.readFileSync(journal, 'utf8'), raw);
  });

  it('protects concurrent changes, skips malformed material and preserves conflicting notes and dates', t => {
    const { target, opts, journal, facts, events } = fixture(t);
    saveSharedMemory('owner', 'New facts', opts);
    const first = previewMigration(target, opts);
    fs.writeFileSync(facts, 'Changed facts');
    assert.throws(() => migrateMemory(target, first, opts), { code: 'MIGRATION_STALE' });
    const result = migrateMemory(target, previewMigration(target, opts), opts);
    assert.deepEqual(result.conflicts, ['shared']);
    updateJournalEntry('studio', 'owner', 'day-1', { content: 'New diary' }, opts);
    fs.appendFileSync(journal, serializeJournalMd([{ ...events[0], id: 'other' }]));
    const second = migrateMemory(target, previewMigration(target, opts), opts);
    assert.deepEqual(second.conflicts, ['shared', 'journal:day-1']);
    assert.equal(second.journalCount, 1);
    const current = getMemoryBundle(target, opts);
    assert.equal(current.shared.content, 'New facts');
    assert.equal(current.journal.find(entry => entry.id === 'day-1').content, 'New diary');
    fs.writeFileSync(journal, 'unparsed notes');
    assert.equal(previewMigration(target, opts).parts.journal.reviewRequired, true);
    assert.ok(migrateMemory(target, previewMigration(target, opts), opts).conflicts.includes('journal'));
    const notice = migrationNotice(target, opts);
    dismissMigration(target, notice.key, opts);
    assert.equal(migrationNotice(target, opts), null);
  });

  it('respects a deliberately blank note and a touched source never revives a removed memory', t => {
    const { target, opts, journal, facts } = fixture(t);
    saveSharedMemory('owner', '', opts);
    fs.writeFileSync(journal, fs.readFileSync(journal, 'utf8').replace('id="day-1"', "id='day-1'"));
    const preview = previewMigration(target, opts);
    assert.equal(preview.parts.shared.conflict, true);
    assert.equal(migrateMemory(target, preview, opts).journalCount, 2);
    assert.equal(getMemoryBundle(target, opts).shared.content, '');
    deleteJournalEntry('studio', 'owner', 'day-1', opts);
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(journal, future, future);
    assert.ok(migrationNotice(target, opts).parts.includes('journal'));
    assert.ok(migrateMemory(target, previewMigration(target, opts), opts).skipped.includes('journal'));
    assert.deepEqual(migrationNotice(target, opts).parts, ['shared']);
    assert.equal(listJournalEntries('studio', 'owner', opts).length, 1);
    assert.equal(fs.readFileSync(facts, 'utf8'), 'Legacy facts');
  });

  it('refuses overrides and paused, disabled, incomplete or mismatched owners', t => {
    const { target, opts, command } = fixture(t);
    assert.notEqual(command(['migration-preview', '--force']).status, 0);
    assert.notEqual(command(['migration-preview', '--data-dir', opts.dataDir]).status, 0);
    const preview = previewMigration(target, opts);
    assert.throws(() => migrateMemory({ ...target, userId: null }, preview, opts), { code: 'MIGRATION_OWNER' });
    assert.throws(() => migrateMemory({ ...target, characterId: 'other' }, preview, opts), { code: 'MIGRATION_STALE' });
    saveSettings({ memoryEnabled: false }, opts);
    assert.notEqual(command(['migration-preview']).status, 0);
    saveSettings({ memoryEnabled: true }, opts);
    setBindingScope({ scope: 'conversation', conversationId: 'chat', patch: { paused: true } }, opts);
    assert.notEqual(command(['migrate', '--stdin'], preview).status, 0);
    assert.equal(getMemoryBundle(target, opts).core.exists, false);
  });

  it('keeps local and paired identities apart and retires them on delete and recreation', t => {
    const { target, opts, card } = fixture(t);
    const local = { characterId: 'studio', userId: null };
    savePairCoreMemory('studio', null, 'Local life', opts);
    savePairCoreMemory('studio', 'owner', 'Old pair', opts);
    const before = getMemoryBundle(local, opts);
    assert.equal(before.core.content, 'Local life');
    assert.equal(getMemoryBundle(target, opts).core.content, 'Old pair');
    const missing = { ...local, active: true, warnings: [{ code: 'MISSING_USER_CARD' }] };
    assert.equal(buildMemorySnapshot({ resolved: missing, opts }).memoryBlock, '');
    deleteCard('character', 'studio', opts);
    saveCard('character', card, opts);
    assert.equal(getMemoryBundle(local, opts).core.content, '');
    assert.equal(getMemoryBundle(target, opts).core.content, '');
    assert.equal(migrationNotice(target, opts), null);
    assert.throws(() => previewMigration(target, opts), { code: 'MIGRATION_OWNER' });
  });

  it('ignores ambiguous legacy paths and rejects links instead of following them', t => {
    const { opts, target, paths, old } = fixture(t);
    const ambiguous = { characterId: 'dev', userId: 'a__b' };
    const dir = path.join(paths.legacyMemoriesDir, 'pairs', 'dev__a__b');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'core.md'), 'Unassigned');
    assert.equal(migrationNotice(ambiguous, opts), null);
    assert.deepEqual(previewMigration(ambiguous, opts).parts, {});
    fs.mkdirSync(paths.pairMemoriesDir, { recursive: true });
    fs.symlinkSync(old, path.join(paths.pairMemoriesDir, 'studio__owner'), 'junction');
    assert.throws(() => savePairCoreMemory('studio', 'owner', 'Unsafe', opts), { code: 'MEMORY_LINK' });
    assert.equal(migrationNotice(target, opts), null);
    assert.equal(fs.readFileSync(path.join(old, 'core.md'), 'utf8'), 'Legacy impression');
  });
});
