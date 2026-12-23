import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { memoryFixture } from './memory-fixture.mjs';
import { createStudioServer } from '../sidecars/soul_studio/main.mjs';
import { runForegroundTool } from '../core/memory-tools.mjs';
import { saveSettings } from '../core/store.mjs';
import { listRecords } from '../core/memory-state.mjs';
import { previewMigration } from '../core/memory-migration.mjs';

function studioFor(ctx) {
  const token = 'memory-fixture';
  const studio = createStudioServer({ ...ctx.opts, token, defaultConversationId: 'chat' });
  return async (route, body = {}, status = 200) => {
    const response = await studio.inject({ method: 'POST', url: '/api/' + route, body,
      headers: { 'X-Sidecar-Token': token } });
    assert.equal(response.status, status, response.json?.error);
    return response.json;
  };
}

function apply(ctx, chat, ...ops) {
  return runForegroundTool('apply', chat.owner.conversationId, {
    source: 'current-user-turn', expectedTarget: chat.runtime().memoryTarget, ops,
  }, ctx.opts).results;
}

describe('Studio memory library', () => {
  it('announces legacy data without exposing its contents and never imports by dismissal', async t => {
    const ctx = memoryFixture(t, { pair: true });
    const file = path.join(ctx.opts.dataDir, 'memories', 'shared', 'reader.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'pre-upgrade information');
    const post = studioFor(ctx);
    const boot = await post('bootstrap');
    assert.deepEqual(boot.memorySummary.migration.parts, ['shared']);
    const key = boot.memorySummary.migration.key;
    assert.equal(boot.settings.archiveNoticeSeen, false);
    assert.equal(boot.settings.reflectionSuggestTurns, 0);
    const { bundle } = await post('memory/get');
    assert.equal(bundle.shared.exists, false);
    assert.equal(bundle.library.migration.key, key);
    assert.doesNotMatch(JSON.stringify([boot, bundle]), /pre-upgrade information/);
    await post('memory/migration-dismiss', { key: 'other' }, 409);
    await post('memory/migration-dismiss', { key });
    assert.equal((await post('bootstrap')).memorySummary.migration, null);
    assert.equal(fs.readFileSync(file, 'utf8'), 'pre-upgrade information');
    assert.ok(previewMigration(ctx.cards, ctx.opts).revision);
    const res = await post('settings/save', { patch: { archiveNoticeSeen: true, archiveEnabled: false } });
    assert.equal(res.settings.archiveNoticeSeen, true);
    assert.equal(res.settings.archiveEnabled, false);
  });

  it('repairs missing or stale context views from reviewed records without changing the source', async t => {
    const ctx = memoryFixture(t);
    const chat = ctx.chat();
    chat.open('Small examples first.');
    apply(ctx, chat, { op: 'add', kind: 'preference', text: 'Prefer small examples.' },
      { op: 'add', kind: 'progress', text: 'One local test.' });
    chat.close('OK.');
    const post = studioFor(ctx);
    const dir = chat.owner.dir;
    const file = path.join(dir, 'state.json');
    const state = fs.readFileSync(file, 'utf8');
    const cached = path.join(dir, 'context', 'relationship.json');
    fs.unlinkSync(cached);
    assert.doesNotMatch(JSON.stringify(ctx.chat('before').open('Hi')), /Prefer small examples/);
    assert.equal(fs.existsSync(cached), false);
    assert.equal((await post('memory/get')).bundle.library.records.length, 2);
    assert.match(JSON.stringify(ctx.chat('after').open('Hi')), /Prefer small examples/);
    fs.utimesSync(file, new Date(1), new Date(1));
    const oldView = fs.readFileSync(cached, 'utf8');
    await post('memory/get');
    assert.notEqual(fs.readFileSync(cached, 'utf8'), oldView);
    assert.equal(fs.readFileSync(file, 'utf8'), state);
    const elsewhere = ctx.chat('elsewhere', path.join(ctx.root, 'other'));
    assert.doesNotMatch(JSON.stringify(elsewhere.open('Hi')), /One local test/);
  });

  it('keeps a character-only diary, corrects the reviewed version, and guards source removal', async t => {
    const ctx = memoryFixture(t);
    const chat = ctx.chat();
    chat.open('Please use examples.');
    const [pref] = apply(ctx, chat, { op: 'add', kind: 'preference', text: 'Likes examples.' },
      { op: 'journal', text: 'I learned something.', milestone: true });
    chat.close('I will.');
    const post = studioFor(ctx);
    await post('memory/save', { target: 'core', content: 'A manual note.' });
    const { bundle } = await post('memory/save', { target: 'journal_add', content: 'A manual entry.' });
    assert.equal(bundle.library.local, true);
    assert.equal(bundle.library.records.length, 2);
    assert.equal(bundle.stats.journalCount, 2);
    assert.equal(bundle.stats.pinnedCount, 1);
    assert.equal(bundle.userId, null);
    const libraryKey = bundle.library.key;
    const request = { action: 'record', libraryKey, id: pref.id, ifRevision: 1, op: 'replace', text: 'Revised.' };
    await post('memory/change', { ...request, userId: 'reader' }, 409);
    assert.equal((await post('memory/change', request)).result.revision, 2);
    await post('memory/change', request, 409);
    await post('memory/change', { ...request, op: 'dismiss', ifRevision: 2 });
    await post('memory/change', { ...request, op: 'restore', ifRevision: 3 });
    const history = await post('memory/history', { libraryKey, query: 'examples' });
    assert.equal(history.stats.count, 1);
    assert.ok(history.stats.bytes > 0);
    const { ref, revision } = history.results[0];
    const full = await post('memory/history', { libraryKey, ref, revision });
    assert.equal(full.turn.user, 'Please use examples.');
    assert.equal(full.turn.assistant, 'I will.');
    assert.doesNotMatch(JSON.stringify(full), /private|ADDITIONAL_METADATA|hidden/);
    await post('memory/history', { libraryKey, ref, revision: 'old' }, 409);
    await post('memory/change', { libraryKey, action: 'forget', ref, revision: 'old' }, 409);
    await post('memory/change', { libraryKey, action: 'clear', revision: history.stats.revision }, 400);
    const removed = await post('memory/change', { libraryKey, action: 'forget', ref, revision });
    assert.equal(removed.result.removedRecords, 2);
    assert.equal(removed.bundle.journal[0].content, 'A manual entry.');
    assert.equal(removed.bundle.core.content, 'A manual note.');
    await post('memory/history', { libraryKey, ref, revision }, 409);
    assert.equal((await post('memory/history', { libraryKey })).stats.count, 0);
    assert.equal(fs.readFileSync(chat.file, 'utf8').includes('Please use examples.'), true);
  });

  it('scopes history to the verified workspace and excludes notes made with the archive off from a clear', async t => {
    const ctx = memoryFixture(t);
    const chat = ctx.chat();
    chat.open('The private project is called Studio.');
    apply(ctx, chat, { op: 'add', kind: 'progress', text: 'Project-local progress.' });
    chat.close('Ready to start.');
    const post = studioFor(ctx);
    const { library } = (await post('memory/get')).bundle;
    const libraryKey = library.key;
    await post('memory/history', { libraryKey, conversationId: 'other', workspacePath: ctx.cwd }, 409);
    const first = await post('memory/history', { libraryKey });
    assert.equal(first.stats.count, 1);
    chat.open('One more detail.'); chat.close('Go ahead.');
    const second = await post('memory/history', { libraryKey });
    assert.equal(second.stats.count, 2);
    const clear = { libraryKey, action: 'clear', confirm: true, revision: first.stats.revision };
    await post('memory/change', clear, 409);
    saveSettings({ archiveEnabled: false }, ctx.opts);
    chat.open('A durable preference without a transcript.');
    apply(ctx, chat, { op: 'add', kind: 'preference', text: 'Keep local-only notes.' });
    chat.close('Yes.');
    const after = await post('memory/change', { ...clear, revision: second.stats.revision });
    assert.equal(after.result.removedRecords, 1);
    assert.equal(after.bundle.library.records.length, 1);
    assert.deepEqual(after.bundle.library.records[0].sources, []);
    assert.equal(listRecords(chat.owner)[0].text, 'Keep local-only notes.');
    assert.equal((await post('memory/history', { libraryKey })).stats.count, 0);
  });

  it('pauses only the current chat without rewriting runtime or losing card assignments', async t => {
    const ctx = memoryFixture(t);
    const chat = ctx.chat();
    chat.open('Please pause.');
    const post = studioFor(ctx);
    const before = chat.runtime();
    const patch = paused => post('binding/set', { conversationId: 'chat',
      scope: 'conversation', patch: { memoryPaused: paused } });
    const paused = await patch(true);
    assert.equal(paused.memorySummary.paused, true);
    assert.equal(paused.resolved.characterId, 'studio');
    assert.deepEqual(chat.runtime(), before);
    assert.throws(() => apply(ctx, chat, { op: 'journal', text: 'Forbidden' }), { code: 'MEMORY_INACTIVE' });
    assert.equal((await post('bootstrap', { conversationId: 'other' })).memorySummary.paused, false);
    await patch(false);
    assert.throws(() => apply(ctx, chat, { op: 'journal', text: 'Stale' }), { code: 'MEMORY_INACTIVE' });
    chat.close('Done.');
    chat.open('Now we can resume.');
    apply(ctx, chat, { op: 'journal', text: 'Resumed.' });
    assert.equal(listRecords(chat.owner).length, 1);
  });
});
