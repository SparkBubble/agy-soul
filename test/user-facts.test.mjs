import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { runForegroundTool } from '../core/memory-tools.mjs';
import { listRecords, forgetHistory } from '../core/memory-state.mjs';
import { flushArchiveQueue, searchArchive } from '../core/memory-archive.mjs';
import { readSharedFacts, sharedFactsFile } from '../core/memory-storage.mjs';
import { saveCard, deleteCard, setBindingScope, saveSettings } from '../core/store.mjs';
import { createStudioServer } from '../sidecars/soul_studio/main.mjs';
import { memoryFixture } from './memory-fixture.mjs';

const fact = { op: 'add', kind: 'fact', text: '性别为女生。' };
const add = (kind, text) => ({ op: 'add', kind, text });
function setup(t, characterId = 'studio', userId = 'reader') {
  const ctx = memoryFixture(t, { pair: true });
  const select = (characterId, userId = 'reader') =>
    setBindingScope({ scope: 'global', patch: { characterId, userId } }, ctx.opts);
  select(characterId, userId);
  function start(id, message, cwd) {
    const chat = ctx.chat(id, cwd);
    const prompt = chat.open(message).injectSteps[0].systemMessage.systemMessage;
    const expectedTarget = chat.runtime().memoryTarget;
    const run = (cmd, input) => runForegroundTool(cmd, id, { expectedTarget, ...input }, ctx.opts);
    return { ...chat, prompt, apply: (...ops) => run('apply', { source: 'current-user-turn', ops }).results,
      recall: (args = {}) => run('recall', { action: 'recent', ...args }) };
  }
  return { ...ctx, select, start };
}

it('separates the five sample notes, subjective understanding and relationship changes, sharing only explicit facts', t => {
  const ctx = setup(t);
  const chat = ctx.start('first', '我是女生，习惯晚睡，喜欢香蕉和草莓，明天去游乐园。');
  assert.match(chat.prompt, /kind fact.*neutral standalone/);
  const ops = [fact, add('habit', '习惯晚睡。'), add('preference', '喜欢香蕉。'), add('preference', '喜欢草莓。'),
    add('followup', '明天去游乐园。'), add('impression', '我觉得她更喜欢晚上聊天。'), add('bond', '我们有了一个新暗号。')];
  const results = chat.apply(...ops);
  assert.ok(chat.apply(...ops).every(r => r.replayed));
  const records = listRecords(chat.owner);
  assert.equal(records.length, 7);
  assert.deepEqual(records.filter(r => r.basis === 'impression').map(r => r.kind).sort(), ['bond', 'impression']);
  assert.equal(records.filter(r => r.scope === 'shared').length, 1);
  assert.equal(records.find(r => r.kind === 'fact').sources.length, 1);
  const shared = readSharedFacts('reader', ctx.opts);
  assert.equal(shared.records.length, 1);
  assert.equal(shared.receipts.length, 1);
  assert.doesNotMatch(JSON.stringify(shared), /香蕉|暗号|晚睡|草莓|游乐园/);
  assert.doesNotMatch(fs.readFileSync(path.join(chat.owner.dir, 'state.json'), 'utf8'), /性别为女生/);
  chat.close('好。');
  const same = ctx.start('next', '你好。');
  assert.match(same.prompt, /subjective impression, tentative.*我觉得她/);
  assert.match(same.prompt, /relationship change, subjective.*新暗号/);
  same.close('你好。');
  saveCard('character', { id: 'other', meta: { name: 'Other' }, body: 'Assistant' }, ctx.opts);
  ctx.select('other');
  const other = ctx.start('other', 'Hello', path.join(ctx.root, 'elsewhere'));
  assert.match(other.prompt, /shared user fact.*性别为女生/);
  assert.doesNotMatch(other.prompt, /香蕉|暗号|晚睡|草莓|游乐园/);
  const [row] = other.recall().notes;
  assert.equal(row.id, results[0].id);
  assert.deepEqual(row.sources, []);
  assert.doesNotMatch(JSON.stringify(row), /origin|workspace|superseded/);
  assert.equal(other.recall({ story: true }).notes.length, 0);
  other.apply({ op: 'replace', id: row.id, ifRevision: 1, text: '性别为女性。' });
  assert.throws(() => other.apply({ op: 'dismiss', id: row.id, ifRevision: 1 }), { code: 'MEMORY_STALE' });
  assert.deepEqual(listRecords(chat.owner).find(r => r.id === row.id).sources, []);
  other.close('OK.');
  ctx.select('studio');
  assert.match(ctx.start('again', '你好').prompt, /性别为女性/);
  saveCard('user', { id: 'another', meta: { name: 'Another' }, body: 'Another' }, ctx.opts);
  ctx.select('studio', 'another');
  assert.doesNotMatch(ctx.start('different', 'Hello').prompt, /性别为女性|香蕉/);
});

it('a lone user can add and correct only facts without retaining any copy or creating a pair', async t => {
  const ctx = setup(t, null);
  const chat = ctx.start('chat', 'I speak French. Private original.');
  assert.match(chat.prompt, /User card only/);
  assert.doesNotMatch(chat.prompt, /Use op journal|gentle check-in/);
  assert.equal(chat.runtime().memoryTurn.start, undefined);
  for (const op of [add('preference', 'Tea'), add('bond', 'Hello'), { op: 'journal', text: 'Hi' }]) {
    assert.throws(() => chat.apply(fact, op), { code: 'MEMORY_INPUT' });
  }
  assert.equal(fs.existsSync(sharedFactsFile('reader', ctx.opts)), false);
  const [saved] = chat.apply(add('fact', 'Speaks French.'));
  const read = chat.recall();
  assert.equal(read.archiveEnabled, false);
  assert.deepEqual(read.notes[0].sources, []);
  assert.equal(read.notes.length, 1);
  chat.close('Private response.');
  assert.deepEqual(chat.runtime().memoryQueue, []);
  assert.equal(flushArchiveQueue(ctx.opts).added, 0);
  assert.doesNotMatch(fs.readFileSync(sharedFactsFile('reader', ctx.opts), 'utf8'), /Private original|Private response/);
  assert.equal(fs.existsSync(ctx.paths.memoriesDir + path.sep + 'pairs'), false);
  assert.throws(() => chat.apply(fact), { code: 'MEMORY_INACTIVE' });
  const studio = createStudioServer({ ...ctx.opts, token: 'facts', defaultConversationId: 'chat' });
  const post = async (route, body = {}) => studio.inject({ method: 'POST', url: '/api/memory/' + route,
    headers: { 'X-Sidecar-Token': 'facts' }, body });
  const { library } = (await post('get')).json.bundle;
  assert.equal(library.hasWorkspace, false);
  assert.equal(library.records[0].text, 'Speaks French.');
  assert.notEqual((await post('history', { libraryKey: library.key })).status, 200);
  const request = { action: 'record', libraryKey: library.key, id: saved.id, ifRevision: 1, op: 'replace', text: 'Speaks English.' };
  assert.equal((await post('change', request)).status, 200);
  assert.equal((await post('change', request)).status, 409);
  ctx.select('studio');
  const pair = ctx.start('pair', 'Hi');
  assert.match(pair.prompt, /Speaks English/);
  assert.doesNotMatch(pair.prompt, /Speaks French/);
  assert.deepEqual(pair.recall().notes[0].sources, []);
});

it('rejects inferred, private or historical fact promotion and keeps invalid batches out of both stores', t => {
  const ctx = setup(t);
  const chat = ctx.start('current', 'Hello.');
  for (const extra of [{ basis: 'impression' }, { basis: 'shared' }, { scope: 'project' }, { scope: 'story' },
    { duration: 'recent' }, { evidenceRefs: ['some-ref'] }, { text: 'password=verysecret' }]) {
    assert.throws(() => chat.apply(add('habit', 'Evening'), { ...fact, ...extra }), { code: 'MEMORY_INPUT' });
  }
  assert.throws(() => chat.apply(fact, { ...add('impression', 'Maybe.'), scope: 'shared' }), { code: 'MEMORY_INPUT' });
  assert.equal(listRecords(chat.owner).length, 0);
  ctx.select('studio', null);
  const local = ctx.start('local', 'Hi.');
  assert.match(local.prompt, /No user card/);
  assert.throws(() => local.apply(fact), { code: 'MEMORY_INPUT' });
  local.apply(add('detail', 'Private profile.'));
  assert.equal(local.recall().notes[0].scope, 'relationship');
  ctx.select('studio');
  assert.doesNotMatch(ctx.start('pair', 'Again').prompt, /Private profile/);
});

it('revokes facts with their source, allows user-only exclusion and never reuses retired user generations', t => {
  const ctx = setup(t);
  const chat = ctx.start('chat', '我是女生。');
  chat.apply(fact, add('habit', '晚睡。'));
  chat.close('好。');
  flushArchiveQueue(ctx.opts);
  const [turn] = searchArchive(chat.owner, { action: 'recent' }).results;
  assert.throws(() => forgetHistory(chat.owner, { ref: turn.ref, revision: 'stale' }, ctx.opts));
  assert.equal(readSharedFacts('reader', ctx.opts).records.length, 1);
  assert.equal(forgetHistory(chat.owner, { ref: turn.ref, revision: turn.revision }, ctx.opts).removedRecords, 2);
  ctx.select(null);
  const user = ctx.start('user', 'Hello.');
  assert.doesNotMatch(user.prompt, /性别为女生/);
  user.apply(fact);
  user.apply({ op: 'exclude' });
  assert.throws(() => user.apply(fact), { code: 'MEMORY_EXCLUDED' });
  assert.equal(user.recall().notes.length, 0);
  user.close('OK.');
  ctx.start('fresh', 'Hi.').apply(fact);
  deleteCard('user', 'reader', ctx.opts);
  saveCard('user', { id: 'reader', meta: { name: 'New' }, body: 'New profile' }, ctx.opts);
  ctx.select(null);
  assert.doesNotMatch(ctx.start('new', 'Hi.').prompt, /性别为女生/);
  saveSettings({ memoryEnabled: false }, ctx.opts);
  const disabled = ctx.start('off', 'Hi.');
  assert.doesNotMatch(disabled.prompt, /soul_memory_tools/);
  assert.throws(() => disabled.apply(fact), { code: 'MEMORY_INACTIVE' });
});
