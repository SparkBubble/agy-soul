import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  addJournalEntry, deleteJournalEntry, findMemoryFlashback, getMemoryBundle,
  getMemoryFileFingerprint, isPendingReflectionEffective, savePairCoreMemory,
  saveSharedMemory, serializeJournalMd, togglePinJournalEntry, updateJournalEntry,
} from '../core/memory.mjs';
import { getPairFilename, getPaths, isValidId } from '../core/paths.mjs';
import { getPair, saveCard, savePair, setBindingScope } from '../core/store.mjs';
import { serializeYamlMd } from '../core/yaml-md.mjs';
import { runPreInvocation } from '../hooks/inject.mjs';
import { runMemoryCli } from '../scripts/memory-cli.mjs';

const first = { characterId: 'dev__team', userId: 'alpha' };
const second = { characterId: 'dev', userId: 'team__alpha' };
const legacyKey = 'dev__team__alpha';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-pair-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data');
  const env = {
    ...process.env, AGY_SOUL_DATA_DIR: dataDir, AGY_SOUL_DB_DIR: path.join(root, 'db'),
    AGY_SOUL_BRAIN_DIR: path.join(root, 'brain'),
  };
  const opts = { dataDir, env };
  const paths = getPaths(opts);
  for (const [id, pair] of [['one', first], ['two', second]]) {
    saveCard('character', { id: pair.characterId, body: 'Collaborate.' }, opts);
    saveCard('user', { id: pair.userId, body: 'Show examples.' }, opts);
    setBindingScope({ scope: 'conversation', conversationId: id, patch: pair }, opts);
  }
  const cli = async (...args) => {
    const result = await runMemoryCli([...args, '--json', '--data-dir', dataDir], { env });
    return JSON.parse(result.stdout);
  };
  const hook = (conversationId, invocationNum = 0) =>
    runPreInvocation({ conversationId, invocationNum, cwd: root, isSubagent: false, initialNumSteps: 1 }, opts);
  const prompt = (id) => hook(id).injectSteps[0].systemMessage.systemMessage;
  const oldDir = path.join(paths.legacyMemoriesDir, 'pairs', legacyKey);
  const oldNote = path.join(paths.pairsDir, legacyKey + '.md');
  return { opts, paths, cli, hook, prompt, oldDir, oldNote };
}

describe('pair storage compatibility', () => {
  it('changes only filenames with a second valid split, including long IDs and overlapping separators', () => {
    const samples = ['a', 'b', 'a_', 'a__', 'a__b', 'a___b', 'a_____b', 'b__a__c', 'x'.repeat(64), 'x'.repeat(61) + '__a'];
    const keys = new Set();
    for (const char of samples) {
      for (const user of samples) {
        const oldKey = char + '__' + user;
        const splits = [...oldKey.matchAll(/(?=__)/g)].filter(({ index }) =>
          isValidId(oldKey.slice(0, index)) && isValidId(oldKey.slice(index + 2)));
        const actual = getPairFilename(char, user);
        assert.equal(actual, (splits.length === 1 ? oldKey : char + '@' + user) + '.md');
        assert.ok(!keys.has(actual), actual);
        keys.add(actual);
      }
    }
    assert.throws(() => getPairFilename('a@b', 'c'));
    assert.throws(() => getPairFilename('a', '@b'));
  });

  it('separates both directions through hooks, edit, pin, delete, flashbacks and UI polling', (t) => {
    const { opts, prompt, hook } = fixture(t);
    const fp = () => getMemoryFileFingerprint(second, opts);
    const initial = fp();
    const a = savePair(first.characterId, first.userId, 'First relationship', opts);
    savePairCoreMemory(first.characterId, first.userId, 'First impression', opts);
    const added = addJournalEntry(first.characterId, first.userId, {
      content: 'First journal on antique typography', tags: ['typography'], pinned: true,
    }, opts);
    assert.equal(fp(), initial);
    assert.equal(getPair(second.characterId, second.userId, opts), null);
    assert.equal(getMemoryBundle(second, opts).journal.length, 0);
    assert.equal(findMemoryFlashback({ resolved: { ...second, active: true }, lastUserInput: 'antique typography', opts }), null);
    for (const operation of [
      () => updateJournalEntry(second.characterId, second.userId, added.entry.id, { content: 'edit' }, opts),
      () => togglePinJournalEntry(second.characterId, second.userId, added.entry.id, false, opts),
    ]) assert.throws(operation, /not found/);
    const deleted = deleteJournalEntry(second.characterId, second.userId, added.entry.id, opts);
    assert.equal(deleted.deleted, false);
    assert.equal(fs.existsSync(deleted.filePath), false);
    const b = savePair(second.characterId, second.userId, 'Second relationship', opts);
    assert.notEqual(a.filePath, b.filePath);
    savePairCoreMemory(second.characterId, second.userId, 'Second impression', opts);
    addJournalEntry(second.characterId, second.userId, { content: 'Second journal' }, opts);
    const firstPrompt = prompt('one');
    const secondPrompt = prompt('two');
    for (const field of ['relationship', 'impression', 'journal']) {
      assert.ok(firstPrompt.includes('First ' + field));
      assert.ok(!firstPrompt.includes('Second ' + field));
      assert.ok(secondPrompt.includes('Second ' + field));
      assert.ok(!secondPrompt.includes('First ' + field));
    }
    assert.deepEqual(hook('two', 1), {});
    assert.equal(getMemoryBundle(first, opts).journal[0].pinned, true);
  });

  it('reads an old note only for its declared pair, with no migration even after saving or clearing', (t) => {
    const { opts, paths, oldNote } = fixture(t);
    fs.mkdirSync(paths.pairsDir, { recursive: true });
    const note = (pair) => getPair(pair.characterId, pair.userId, opts);
    for (const invalid of ['No header', serializeYamlMd({ characterId: first.characterId }, 'Partial')]) {
      fs.writeFileSync(oldNote, invalid);
      assert.equal(note(first), null);
      assert.equal(note(second), null);
    }
    const old = serializeYamlMd(first, 'Original\n\n---\n\nDetails');
    fs.writeFileSync(oldNote, old);
    assert.equal(note(first).body, 'Original\n\n---\n\nDetails');
    assert.equal(note(second), null);
    assert.deepEqual(fs.readdirSync(paths.pairsDir), [path.basename(oldNote)]);
    savePair(second.characterId, second.userId, 'Other note', opts);
    savePair(first.characterId, first.userId, '', opts);
    assert.equal(note(first).body, '');
    assert.equal(note(second).body, 'Other note');
    assert.equal(fs.readFileSync(oldNote, 'utf8'), old);
  });

  it('leaves unowned old memories out of prompts, search, fingerprints and reflection acknowledgements', (t) => {
    const { opts, paths, prompt, oldNote, oldDir } = fixture(t);
    const before = getMemoryFileFingerprint(first, opts);
    fs.mkdirSync(paths.pairsDir, { recursive: true });
    fs.mkdirSync(oldDir, { recursive: true });
    fs.writeFileSync(oldNote, serializeYamlMd(first, 'Owned relationship'));
    const oldCore = path.join(oldDir, 'core.md');
    const oldJournal = path.join(oldDir, 'journal.md');
    const original = serializeJournalMd([{ id: 'original', date: '2026-10-01', content: 'Unassigned antique typography', tags: ['typography'], pinned: true }]);
    fs.writeFileSync(oldCore, 'Unassigned impression');
    fs.writeFileSync(oldJournal, original);
    assert.equal(getMemoryFileFingerprint(first, opts), before);
    for (const pair of [first, second]) {
      const bundle = getMemoryBundle(pair, opts);
      assert.equal(bundle.core.exists, false);
      assert.equal(bundle.journal.length, 0);
      assert.equal(findMemoryFlashback({ resolved: { ...pair, active: true }, lastUserInput: 'antique typography', opts }), null);
      assert.equal(isPendingReflectionEffective({
        runtime: { pendingReflection: true, pendingReflectionAt: '2020-01-01T00:00:00Z' }, ...pair, opts,
      }), true);
    }
    const one = prompt('one');
    assert.match(one, /Owned relationship/);
    assert.doesNotMatch(one, /Unassigned/);
    assert.doesNotMatch(prompt('two'), /Unassigned|Owned relationship/);
    savePairCoreMemory(first.characterId, first.userId, 'New impression', opts);
    addJournalEntry(second.characterId, second.userId, { content: 'New entry' }, opts);
    assert.equal(fs.readFileSync(oldCore, 'utf8'), 'Unassigned impression');
    assert.equal(fs.readFileSync(oldJournal, 'utf8'), original);
  });

  it('reports only relative paths of unresolved files and excludes assigned relationship notes', async (t) => {
    const { cli, oldNote, oldDir, paths } = fixture(t);
    assert.equal((await cli('resolve', '--conv', 'one')).legacyPair, undefined);
    fs.mkdirSync(paths.pairsDir, { recursive: true });
    fs.mkdirSync(oldDir, { recursive: true });
    fs.writeFileSync(oldNote, 'Unclaimed note');
    fs.writeFileSync(path.join(oldDir, 'journal.md'), 'Unclaimed journal');
    const journal = path.join('memories', 'pairs', legacyKey, 'journal.md');
    const listed = await cli('list', '--conv', 'two');
    assert.deepEqual(listed.legacyPair, {
      pairKey: 'dev@team__alpha', unassignedNote: true, files: [path.join('pairs', legacyKey + '.md'), journal],
    });
    assert.doesNotMatch(JSON.stringify(listed), /Unclaimed/);
    fs.writeFileSync(oldNote, serializeYamlMd(first, 'Claimed note'));
    for (const id of ['one', 'two']) {
      const resolved = await cli('resolve', '--conv', id);
      assert.deepEqual(resolved.legacyPair.files, [journal]);
      assert.equal(resolved.legacyPair.unassignedNote, false);
      assert.doesNotMatch(JSON.stringify(resolved), /Claimed|Unclaimed/);
    }
  });

  it('uses the same canonical key for CLI reads and writes and keeps user facts shared', async (t) => {
    const { cli, opts, paths } = fixture(t);
    for (const [conv, key] of [['one', 'dev__team@alpha'], ['two', 'dev@team__alpha']]) {
      const args = ['--conv', conv];
      const resolved = await cli('resolve', ...args);
      assert.equal(resolved.pairKey, key);
      const core = await cli('set-core', ...args, '--content', 'Core for ' + conv);
      const write = await cli('add-journal', ...args, '--content', 'Journal for ' + conv);
      const list = await cli('list', ...args);
      assert.equal(core.filePath, path.join(paths.pairMemoriesDir, key, 'core.md'));
      assert.equal(list.filePath, path.join(paths.pairMemoriesDir, key, 'journal.md'));
      assert.equal(write.filePath, list.filePath);
      for (const result of [core, write, list]) assert.equal(result.pairKey, key);
      assert.equal(list.journal.length, 1);
    }
    saveSharedMemory('alpha', 'Across characters', opts);
    const shared = getMemoryBundle({ characterId: 'dev', userId: 'alpha' }, opts);
    assert.equal(shared.shared.content, 'Across characters');
    assert.equal(shared.core.content, '');
    assert.equal(shared.journal.length, 0);
  });
});
