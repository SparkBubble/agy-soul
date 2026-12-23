import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { memoryFixture } from './memory-fixture.mjs';
import { migrateMemory, previewMigration } from '../core/memory-migration.mjs';
import {
  addJournalEntry, buildMemorySnapshot, deleteJournalEntry, listJournalEntries, serializeJournalMd,
  togglePinJournalEntry, updateJournalEntry,
} from '../core/memory.mjs';
import { runForegroundTool } from '../core/memory-tools.mjs';

function largeJournal(t, count, pin = count - 1) {
  const ctx = memoryFixture(t, { pair: true });
  const original = path.join(ctx.paths.legacyMemoriesDir, 'pairs', 'studio__reader', 'journal.md');
  const entries = Array.from({ length: count }, (_, i) => ({
    id: 'j-' + i, date: new Date(Date.UTC(2026, 8, 30 - i)).toISOString().slice(0, 10),
    pinned: i === pin, content: '第' + i + '篇。' + (i === pin ? '春分看海。' : '') + '潮水缓缓退去。'.repeat(46) + '🌊',
  }));
  const raw = serializeJournalMd(entries).replace('pinned="true"', 'pinned="true" custom="keep"').replaceAll('\n', '\r\n');
  fs.mkdirSync(path.dirname(original), { recursive: true });
  fs.writeFileSync(original, raw);
  const target = { ...ctx.cards, conversationId: 'start' };
  const preview = previewMigration(target, ctx.opts);
  assert.equal(preview.parts.journal.count, count);
  assert.equal(migrateMemory(target, preview, ctx.opts).journalCount, count);
  const file = path.join(ctx.paths.pairMemoriesDir, 'studio__reader', 'journal.md');
  for (const name of [original, file]) assert.equal(fs.readFileSync(name, 'utf8'), raw);
  const snap = () => buildMemorySnapshot({ resolved: { ...target, active: true }, settings: { memoryRecentJournalCount: 0 },
    opts: { ...ctx.opts, boundedMarkdown: true } });
  return { ctx, file, original, raw, snap, id: 'j-' + pin };
}

for (const [count, index] of [[101, 100], [201, 200], [820, 402]]) {
  it('finds a migrated pin on first activation in a ' + count + '-entry journal', t => {
    const { ctx, snap, file, id } = largeJournal(t, count, index);
    assert.equal(fs.statSync(file).size > 192 * 1024, count > 101);
    assert.equal(listJournalEntries('studio', 'reader', ctx.opts).length, count);
    const chat = ctx.chat('start');
    const output = chat.open('早上好。');
    const result = runForegroundTool('recall', 'start', {
      expectedTarget: chat.runtime().memoryTarget, action: 'search', queries: ['春分看海'],
    }, ctx.opts);
    assert.ok(result.notes.some(n => n.id === id));
    assert.equal(JSON.stringify(output).split('春分看海').length - 1, 1);
    assert.deepEqual(snap().includedIds, [id]);
  });
}

it('updates ranges on pin, edit, unpin and deletion without modifying the legacy source', t => {
  const { ctx, snap, file, id, raw, original } = largeJournal(t, 810, 405);
  const index = path.join(path.dirname(file), 'journal-pins.json');
  const content = fs.readFileSync(index, 'utf8');
  assert.ok(Buffer.byteLength(content) < 32 * 1024);
  assert.doesNotMatch(content, /春分|潮水|j-405/);
  assert.equal(JSON.parse(content).ranges.length, 1);
  updateJournalEntry('studio', 'reader', id, { content: '修改后的手记。' }, ctx.opts);
  assert.match(snap().memoryBlock, /修改后的手记/);
  assert.doesNotMatch(snap().memoryBlock, /春分/);
  togglePinJournalEntry('studio', 'reader', id, false, ctx.opts);
  assert.deepEqual(snap().includedIds, []);
  togglePinJournalEntry('studio', 'reader', 'j-501', true, ctx.opts);
  assert.deepEqual(snap().includedIds, ['j-501']);
  addJournalEntry('studio', 'reader', { content: '没有置顶的新日记。' }, ctx.opts);
  assert.deepEqual(snap().includedIds, ['j-501']);
  deleteJournalEntry('studio', 'reader', 'j-501', ctx.opts);
  assert.deepEqual(snap().includedIds, []);
  assert.equal(fs.readFileSync(original, 'utf8'), raw);
});

it('reads bounded ranges, ignores stale offsets and repairs only on an explicit Studio read', t => {
  const { ctx, file, snap, id } = largeJournal(t, 950, 450);
  const index = path.join(path.dirname(file), 'journal-pins.json');
  const original = fs.readFileSync(index, 'utf8');
  const source = fs.readFileSync(file, 'utf8');
  const read = fs.readFileSync;
  const readSync = fs.readSync;
  let bytes = 0;
  const calls = t.mock.method(fs, 'readFileSync', function (p, ...args) {
    assert.notEqual(p, file, 'bounded prompt should not read the full journal');
    return read.call(this, p, ...args);
  });
  const chunks = t.mock.method(fs, 'readSync', function (...args) {
    const n = readSync.call(this, ...args);
    bytes += n;
    return n;
  });
  assert.deepEqual(snap().includedIds, [id]);
  assert.ok(bytes <= (192 * 2 + 32) * 1024);
  calls.mock.restore();
  chunks.mock.restore();
  fs.writeFileSync(index, '{');
  assert.doesNotMatch(snap().memoryBlock, /春分/);
  assert.equal(fs.readFileSync(index, 'utf8'), '{');
  const repair = () => listJournalEntries('studio', 'reader', { ...ctx.opts, repairJournalIndex: true });
  assert.equal(repair().length, 950);
  assert.deepEqual(snap().includedIds, [id]);
  fs.writeFileSync(file, source.replace('pinned="true"', 'pinned="false"'));
  fs.writeFileSync(index, original);
  assert.deepEqual(snap().includedIds, []);
  repair();
  assert.deepEqual(snap().includedIds, []);
  assert.deepEqual(JSON.parse(fs.readFileSync(index, 'utf8')).ranges, []);
});

it('keeps an old tail pin accessible before a pre-index library has been reopened in Studio', t => {
  const { file, snap, id } = largeJournal(t, 405);
  const index = path.join(path.dirname(file), 'journal-pins.json');
  fs.unlinkSync(index);
  assert.deepEqual(snap().includedIds, [id]);
  assert.equal(fs.existsSync(index), false);
});
