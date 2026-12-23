import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  appendArchive, archiveStats, flushArchiveQueue, queueStatus, readEvidence, rebuildArchiveIndex, revokeArchive, searchArchive,
} from '../core/memory-archive.mjs';
import { supportsHistoryIndex } from '../core/memory-search.mjs';
import { redactSecrets } from '../core/memory-transcript.mjs';
import { currentSession } from '../core/memory-session.mjs';
import { memoryOwner } from '../core/memory-storage.mjs';
import { claimPendingDraft, saveSettings, setBindingScope, setPendingDraft, pruneRuntimeFiles, writeRuntime } from '../core/store.mjs';
import { runStopHook } from '../hooks/reflect-signal.mjs';
import { runPreInvocation } from '../hooks/inject.mjs';
import { memoryFixture } from './memory-fixture.mjs';

function textIn(dir) {
  return fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, f))
    .filter(f => fs.statSync(f).isFile()).map(f => fs.readFileSync(f, 'utf8')).join('\n');
}

describe('Independent visible chat archive', () => {
  it('keeps the first verified memory turn through draft promotion and a nested workspace cwd', t => {
    const { chat, cwd, cards, opts } = memoryFixture(t, { pair: true });
    setBindingScope({ scope: 'global', patch: { characterId: null, userId: null } }, opts);
    const { draft } = setPendingDraft({ patch: cards, workspacePath: cwd }, opts);
    const { open, close, runtime, owner } = chat('first-claim');
    const nested = path.join(cwd, 'src');
    const first = open('A promise on the first turn', { overrides: { cwd: nested, workspacePaths: [cwd] } });
    assert.match(JSON.stringify(first), /soul_memory_tools/);
    assert.equal(runtime().claimedDraftToken, draft.token);
    const before = currentSession('first-claim', opts);
    assert.equal(before.owner.workspace, owner.workspace);
    assert.equal(claimPendingDraft({ conversationId: 'first-claim', expectedToken: draft.token,
      workspacePath: cwd, waitForHook: true }, opts).claimed, true);
    assert.equal(currentSession('first-claim', opts).target, before.target);
    close('Of course.', { overrides: { cwd: nested } });
    assert.equal(flushArchiveQueue(opts).added, 1);
    assert.equal(searchArchive(owner, { queries: ['promise'] }).results[0].assistant, 'Of course.');
    open('This one belongs here too.', { overrides: { cwd: nested, workspacePaths: [cwd] } });
    close('Wrong workspace.', { overrides: { cwd: cwd + '-unrelated', workspacePaths: [cwd + '-unrelated'] } });
    assert.equal(flushArchiveQueue(opts).added, 0);
  });

  it('preserves ordinary prose while masking sensitive fields and rejecting non-visible replies', t => {
    assert.equal(redactSecrets('Basic examples are useful.'), 'Basic examples are useful.');
    const input = 'Authorization: Basic QXg=\nBearer anotherToken\npassword="has spaces"\n{"passwd":"abc"}';
    const masked = redactSecrets(input);
    assert.doesNotMatch(masked, /QXg=|anotherToken|spaces|abc/);
    assert.equal(masked.split('[redacted]').length, 5);
    const ctx = memoryFixture(t);
    const active = ctx.chat();
    for (const row of [{ isHidden: true }, { isSubagent: true }, { toolCalls: [{ name: 'tool' }] }]) {
      active.open('Unrelated');
      active.close('Should never appear.', { row });
    }
    assert.equal(flushArchiveQueue(ctx.opts).added, 0);
  });

  it('saves only verified visible content, masks credentials and works after the host log is removed', t => {
    const { chat, paths, opts } = memoryFixture(t);
    const { open, close, file, owner, runtime, payload } = chat();
    open('纸船离开桥边啦。 password=verysecret');
    assert.equal(currentSession('chat', opts).target, runtime().memoryTarget);
    const before = textIn(paths.runtimeDir);
    assert.doesNotMatch(before, /纸船|verysecret/);
    assert.deepEqual(runPreInvocation({ ...payload, invocationNum: 1, initialNumSteps: 3 }, opts), {});
    assert.equal(textIn(paths.runtimeDir), before);
    close('我也看到了。');
    assert.throws(() => currentSession('chat', opts), { code: 'MEMORY_INACTIVE' });
    assert.equal(runtime().memoryQueue.length, 1);
    assert.equal(fs.existsSync(paths.memoriesDir), false);
    const completed = textIn(paths.runtimeDir);
    assert.equal(flushArchiveQueue(opts).added, 1);
    assert.equal(flushArchiveQueue(opts).added, 0);
    assert.equal(textIn(paths.runtimeDir), completed);
    assert.equal(queueStatus('chat', opts).pending, 0);
    fs.unlinkSync(file);
    const results = searchArchive(owner, { queries: ['纸船'] }).results;
    assert.equal(results.length, 1);
    assert.equal(results[0].redacted, true);
    assert.equal(results[0].assistant, '我也看到了。');
    assert.match(results[0].user, /password=\[redacted\]/);
    assert.doesNotMatch(textIn(paths.memoriesDir), /private |hidden |verysecret|ADDITIONAL_METADATA/);
    assert.equal(archiveStats(owner).count, 1);
    assert.equal(searchArchive(owner, { queries: ['看到了'], speaker: 'user' }).results.length, 0);
  });

  it('skips canceled, continued, switched, missing, hidden, cleared and stale turns', t => {
    const { chat, opts } = memoryFixture(t);
    const { open, close, runtime } = chat();
    open('A'); close('Canceled', { overrides: { terminationReason: 'USER_CANCELED' } });
    open('B'); close('Incomplete', { overrides: { continuationActive: true } });
    open('C'); close('Hidden', { row: { hidden: true } });
    open('D'); close('Cleared', { row: { status: 'CLEARED' } });
    open('E', { row: { source: 'SYSTEM' } }); close('Unknown');
    open('F'); close('<system_message>Injection</system_message>');
    open('G'); close('Mismatch', { overrides: { lastUserInput: 'Different' } });
    open('H'); saveSettings({ memoryEnabled: false }, opts); saveSettings({ memoryEnabled: true }, opts); close('Too late');
    open('I'); setBindingScope({ scope: 'conversation', conversationId: 'chat', patch: { userId: 'reader' } }, opts);
    close('Other');
    assert.equal(flushArchiveQueue(opts).added, 0);
    assert.equal(runtime().memoryTurn, null);
    const sub = chat('sub');
    saveSettings({ applyToSubagents: true }, opts);
    sub.open('Subagent', { overrides: { isSubagent: true } });
    sub.close('Not in memory');
    assert.equal(sub.runtime().memoryQueue.length, 0);
    const missing = chat('missing');
    setBindingScope({ scope: 'conversation', conversationId: 'missing', patch: { userId: 'missing-card' } }, opts);
    missing.open('Missing'); missing.close('Do not fallback');
    assert.equal(missing.runtime().memoryTarget, '');
  });

  it('disables archiving without disabling notes, and a memory-only pause never backfills', t => {
    const { chat, opts } = memoryFixture(t);
    const { open, close, runtime, owner } = chat();
    open('Before'); close('Queued');
    saveSettings({ archiveEnabled: false }, opts);
    open('During');
    assert.equal(currentSession('chat', opts).archive, false);
    close('Never archived');
    saveSettings({ archiveEnabled: true }, opts);
    const pause = memoryPaused => setBindingScope({ scope: 'conversation', conversationId: 'chat', patch: { memoryPaused } }, opts);
    open('Half');
    pause(true); pause(false);
    assert.throws(() => currentSession('chat', opts), { code: 'MEMORY_INACTIVE' });
    close('No');
    pause(true); open('Paused'); close('No');
    assert.ok(runtime().active);
    assert.equal(runtime().memoryTarget, '');
    pause(false);
    open('After'); close('Yes');
    assert.equal(flushArchiveQueue(opts).added, 1);
    assert.deepEqual(searchArchive(owner, { action: 'recent' }).results.map(r => r.user), ['After']);
  });

  it('treats rotation and symlinks as missing evidence, never following payload-supplied paths', t => {
    const { chat, opts, root } = memoryFixture(t);
    const { open, close, file } = chat();
    open('Repeated input');
    close('Old text');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Old text', 'New text'));
    assert.equal(flushArchiveQueue(opts).added, 0);
    const outside = path.join(root, 'other');
    fs.renameSync(path.dirname(file), outside);
    fs.symlinkSync(outside, path.dirname(file), 'junction');
    const result = flushArchiveQueue(opts);
    assert.equal(result.added, 0);
    assert.equal(result.errors, 1);
  });

  it('uses verified log boundaries for repeated input, uncertain step counts and a late final row', t => {
    const { chat, opts } = memoryFixture(t);
    const same = chat('repeated');
    same.open('继续'); same.close('First.');
    same.append({ type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'After stop', step_index: 5 });
    same.open('继续', { overrides: { initialNumSteps: 25 } });
    same.close('Second.');
    const late = chat('late');
    const now = Date.now();
    late.open('Waiting.', { now: now - 1000 });
    const row = JSON.stringify({ type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE',
      content: 'Late reply.', step_index: 1 });
    fs.appendFileSync(late.file, row.slice(0, 16));
    runStopHook({ ...late.payload, terminationReason: 'NO_TOOL_CALL', fullyIdle: true }, { ...opts, now });
    assert.equal(flushArchiveQueue(opts).added, 2);
    fs.appendFileSync(late.file, row.slice(16) + '\n');
    assert.equal(flushArchiveQueue(opts).added, 1);
    const results = searchArchive(same.owner, { action: 'recent' }).results;
    assert.deepEqual(new Set(results.map(t => t.assistant)), new Set(['First.', 'Second.', 'Late reply.']));
    assert.equal(results.filter(t => t.user === '继续').length, 2);
  });

  it('rejects an old completed exchange with identical text, hidden channels and rewritten long answers', t => {
    const { chat, opts } = memoryFixture(t);
    const old = chat('old');
    old.append({ type: 'USER_INPUT', source: 'USER_EXPLICIT', status: 'DONE', content: 'Repeat', step_index: 0 },
      { type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE', content: 'Unrelated', step_index: 1 });
    runPreInvocation({ ...old.payload, lastUserInput: 'Repeat', initialNumSteps: 1 }, opts);
    runStopHook({ ...old.payload, lastUserInput: 'Repeat', terminationReason: 'NO_TOOL_CALL' }, opts);
    const hidden = chat('hidden');
    for (const row of [{ channel: 'analysis' }, { is_subagent: true }, { tool_calls: { name: 'private' } },
      { is_hidden: true }, { visibility: 'INTERNAL' }]) {
      hidden.open('What is this?'); hidden.close('Not a visible answer.', { row });
    }
    const edited = chat('edited');
    edited.open('Long answer'); edited.close('Original ' + 'header '.repeat(150));
    fs.writeFileSync(edited.file, fs.readFileSync(edited.file, 'utf8').replace('Original', 'Replaced'));
    assert.equal(flushArchiveQueue(opts).added, 0);
  });

  it('invalidates a previous foreground target across an inherited switch away and back', t => {
    const ctx = memoryFixture(t);
    for (const scope of ['workspace', 'global']) {
      const name = 'scope-' + scope;
      const active = ctx.chat(name, path.join(ctx.root, scope));
      const change = userId => setBindingScope({ scope, workspacePath: active.payload.cwd, patch: { userId } }, ctx.opts);
      active.open('A test.');
      change('reader'); change('__inherit__');
      assert.throws(() => currentSession(name, ctx.opts), { code: 'MEMORY_INACTIVE' });
      active.close('Abandoned.');
      active.open('A fresh turn.');
      const session = currentSession(name, ctx.opts);
      assert.ok(session.target);
      setBindingScope({ scope, workspacePath: active.payload.cwd, patch: { mode: 'immersive' } }, ctx.opts);
      assert.equal(currentSession(name, ctx.opts).target, session.target);
      active.close('Saved.');
    }
    assert.equal(flushArchiveQueue(ctx.opts).added, 2);
  });

  it('catches up a verified first turn with no host counter behind other chats without a running pane', t => {
    const ctx = memoryFixture(t);
    const { chat, opts, cwd, cards, paths } = ctx;
    setBindingScope({ scope: 'global', patch: { characterId: null, userId: null } }, opts);
    setPendingDraft({ patch: cards, workspacePath: cwd }, opts);
    const active = chat('no-counter');
    const output = active.open('A verified first turn', { overrides: { initialNumSteps: undefined } });
    assert.match(JSON.stringify(output), /soul_memory_tools/);
    assert.equal(currentSession('no-counter', opts).turn.noStep, true);
    active.close('Ready to go.');
    const then = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(paths.runtimeDir, 'no-counter.json'), then, then);
    for (let i = 0; i < 40; i++) writeRuntime('quiet-' + i, { active: false }, opts);
    const pass = flushArchiveQueue(opts, { onlyOwner: active.owner, maxChats: 8 });
    assert.equal(pass.added, 1);
    assert.equal(pass.pending, false);
    assert.equal(searchArchive(active.owner, { queries: ['verified'] }).results[0].assistant, 'Ready to go.');
    assert.equal(flushArchiveQueue(opts, { maxChats: 4 }).checked, 4);
    const later = active.open('Ambiguous row', { overrides: { initialNumSteps: undefined } });
    assert.ok(later);
    const turn = active.runtime();
    turn.memoryTurn.start.size = 0;
    turn.memoryTurn.start.tag = '';
    writeRuntime('no-counter', turn, opts);
    active.close('Ignore an unanchored reply.');
    assert.equal(flushArchiveQueue(opts, { onlyOwner: active.owner }).added, 0);
  });

  it('drains acknowledged turns, bounds an offline queue and prefers consumed runtime files when pruning', t => {
    const { opts, paths, chat } = memoryFixture(t);
    const pending = chat('pending');
    for (let i = 0; i < 66; ++i) {
      pending.open('Turn ' + i); pending.close('Answer ' + i);
    }
    assert.equal(pending.runtime().memoryQueue.length, 64);
    assert.deepEqual(queueStatus('pending', opts), { pending: 64, skipped: 2 });
    const file = path.join(paths.runtimeDir, 'pending.json');
    const then = new Date(Date.now() - 60_000);
    fs.utimesSync(file, then, then);
    for (let i = 0; i < 200; ++i) writeRuntime('consumed-' + i, { active: false }, opts);
    assert.deepEqual(pruneRuntimeFiles(opts), { pruned: 1, remaining: 200 });
    assert.ok(fs.existsSync(file));
    assert.equal(flushArchiveQueue(opts, { maxChats: 201, maxTurns: 64 }).added, 64);
    pending.open('Afterwards'); pending.close('Fresh.');
    assert.equal(pending.runtime().memoryQueue.length, 1);
    assert.deepEqual(queueStatus('pending', opts), { pending: 1, skipped: 2 });
  });

  it('keeps FTS usable after large shadow rowids, repairs stale indexes in bounded batches, and preserves cursors', {
    skip: !supportsHistoryIndex(),
  }, t => {
    const ctx = memoryFixture(t);
    const { owner } = ctx.chat();
    const segment = 'b'.repeat(20);
    const count = 2600;
    const turns = Array.from({ length: count }, (_, i) => {
      const step = 5 * i;
      const at = new Date(1_700_000_000_000 + i * 60000).toISOString();
      return { ref: ['t', segment, step, 'a'.repeat(12)].join('_'), step, segment, conversationId: 'chat',
        startedAt: at, closedAt: at, revision: String(i),
        user: i === 0 ? '稀有的信标 releasePreviewHelper' : 'One more answer for ' + i + ' repeated.',
        assistant: 'A line about code and reading. '.repeat(12) + i };
    });
    for (let start = 0; start < count; start += 1024) {
      const batch = turns.slice(start, start + 1024);
      assert.equal(appendArchive(owner, batch, ctx.opts), batch.length);
    }
    const rare = () => searchArchive(owner, { queries: ['信标'] }, ctx.opts);
    assert.equal(rare().indexed, true);
    assert.equal(rare().results[0].ref, turns[0].ref);
    const part = searchArchive(owner, { queries: ['Preview'] }, ctx.opts);
    assert.equal(part.indexed, true);
    assert.equal(part.results[0].ref, turns[0].ref);
    const file = path.join(owner.dir, 'history', owner.workspace, 'search.sqlite');
    fs.unlinkSync(file);
    const first = searchArchive(owner, { queries: ['repeated'], limit: 2 }, ctx.opts);
    assert.equal(first.indexed, false);
    assert.ok(first.nextCursor);
    let attempts = 0;
    while (++attempts < 16 && !rare().indexed) {}
    assert.ok(attempts > 1 && attempts < 16);
    const next = searchArchive(owner, { queries: ['repeated'], limit: 2, cursor: first.nextCursor }, ctx.opts);
    assert.equal(next.indexed, true);
    assert.equal(next.results[0].ref, turns[count - 3].ref);
    fs.writeFileSync(file, 'corrupt rebuildable index');
    assert.equal(rare().results[0].ref, turns[0].ref);
    for (let i = 0; i < 16 && !rare().indexed; i++) {}
    assert.equal(rare().indexed, true);
  });

  for (const sqlite of [true, false]) it('supports multilingual search, offsets, neighborhood and bounded pages, sqlite=' + sqlite, t => {
    const { chat, opts, paths } = memoryFixture(t, { pair: true });
    opts.sqlite = sqlite;
    const { open, close, owner } = chat();
    for (let i = 0; i < 11; i++) {
      open('第 ' + i + ' 次合影 ' + (i === 6 ? '写真を撮る' : ''));
      close(i === 6 ? 'z '.repeat(800) + 'late evidence — Photo_File 🌅' : '收到');
    }
    assert.equal(flushArchiveQueue(opts, { maxTurns: 12 }).added, 11);
    const found = searchArchive(owner, { queries: ['写真', '影子'], limit: 2 }, opts);
    assert.equal(found.results.length, 1);
    assert.equal(found.indexed, sqlite && supportsHistoryIndex());
    const ref = found.results[0].ref;
    const around = searchArchive(owner, { action: 'around', ref, radius: 2 }, opts).results;
    assert.deepEqual(around.map(t => t.user.split(' ')[1]), ['4', '5', '6', '7', '8']);
    assert.match(searchArchive(owner, { queries: ['photo_file'] }, opts).results[0].assistant, /late evidence/);
    assert.equal(searchArchive(owner, { queries: ['🌅'] }, opts).results[0].ref, ref);
    const first = searchArchive(owner, { action: 'recent', limit: 12 }, { ...opts, scanBytes: 1 });
    assert.equal(first.partial, true);
    const second = searchArchive(owner, { action: 'recent', limit: 12, cursor: first.nextCursor }, opts);
    assert.equal(first.results.length + second.results.length, 11);
    assert.throws(() => searchArchive(owner, { queries: ['其他'], cursor: first.nextCursor }, opts), { code: 'MEMORY_CURSOR' });
    const other = chat('elsewhere', path.join(paths.dataDir, 'other')).owner;
    assert.equal(searchArchive(other, { action: 'recent' }, opts).results.length, 0);
    assert.throws(() => readEvidence(other, ref), { code: 'MEMORY_REFERENCE' });
    const local = memoryOwner({ characterId: 'studio', userId: null, workspacePath: paths.dataDir, conversationId: 'chat' }, opts);
    assert.equal(archiveStats(local).count, 0);
    assert.throws(() => readEvidence(owner, ref, 'stale'), { code: 'MEMORY_REFERENCE' });
    revokeArchive(owner, { ref, revision: found.results[0].revision }, opts);
    fs.rmSync(path.join(paths.memoriesDir, 'receipts'), { recursive: true });
    assert.equal(flushArchiveQueue(opts, { maxTurns: 12 }).added, 0);
    assert.equal(searchArchive(owner, { queries: ['写真'] }, opts).results.length, 0);
    assert.doesNotMatch(textIn(paths.memoriesDir), /late evidence/);
    const earlier = around[1];
    const history = searchArchive(owner, { action: 'around', ref: earlier.ref, radius: 2 }, opts);
    assert.equal(history.results.at(-1).ref, earlier.ref, 'deletion breaks the neighborhood');
    assert.throws(() => readEvidence(owner, ref), { code: 'MEMORY_REFERENCE' });
    if (sqlite && supportsHistoryIndex()) assert.equal(rebuildArchiveIndex(owner, opts), true);
    const stats = archiveStats(owner);
    assert.equal(stats.count, 10);
    revokeArchive(owner, { through: new Date().toISOString(), revision: stats.revision }, opts);
    assert.equal(archiveStats(owner).count, 0);
    assert.doesNotMatch(textIn(paths.memoriesDir), /合影/);
  });
});
