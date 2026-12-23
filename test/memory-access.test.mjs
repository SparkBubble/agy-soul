import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { memoryFixture } from './memory-fixture.mjs';
import { createStudioServer } from '../sidecars/soul_studio/main.mjs';
import { hasMemoryCliCheck, soulCliCommands } from '../core/cli-access.mjs';
import { archiveReceipts } from '../core/memory-storage.mjs';
import { flushArchiveQueue } from '../core/memory-archive.mjs';
import { runForegroundTool } from '../core/memory-tools.mjs';
import { saveSettings, setBindingScope } from '../core/store.mjs';

const { memory: memoryCliCommand } = soulCliCommands();
const cardCli = fileURLToPath(new URL('../scripts/card-cli.mjs', import.meta.url));
const cli = fileURLToPath(new URL('../scripts/memory-cli.mjs', import.meta.url));

it('distinguishes a missing profile from a closed turn, without creating a new profile', t => {
  const ctx = memoryFixture(t);
  const chat = ctx.chat();
  chat.open('An ordinary turn');
  const input = JSON.stringify({ expectedTarget: chat.runtime().memoryTarget, action: 'recent' });
  const run = env => JSON.parse(spawnSync(process.execPath, [cli, 'recall', '--conv', 'chat', '--stdin', '--json'],
    { input, env, encoding: 'utf8' }).stdout);
  const missing = path.join(ctx.root, 'hidden');
  const hidden = { ...ctx.env, AGY_SOUL_DATA_DIR: missing };
  const check = pattern => {
    const result = run(hidden);
    assert.equal(result.code, 'MEMORY_UNAVAILABLE');
    assert.match(result.error, pattern);
    assert.ok(!result.error.includes(ctx.root));
  };
  check(/Soul data directory is not visible/);
  assert.equal(fs.existsSync(missing), false);
  fs.mkdirSync(missing);
  check(/Soul runtime directory is not visible/);
  assert.deepEqual(fs.readdirSync(missing), []);
  fs.mkdirSync(path.join(missing, 'runtime'));
  check(/foreground turn file is not visible/);
  assert.deepEqual(fs.readdirSync(path.join(missing, 'runtime')), []);
  chat.close('Done.');
  assert.equal(run(ctx.env).code, 'MEMORY_INACTIVE');
});

it('checks the exact read/write entry once per installation without creating an invisible profile', t => {
  const ctx = memoryFixture(t);
  const first = ctx.chat().open('Private message');
  const prompt = JSON.stringify(first);
  assert.match(prompt, /BypassSandbox: true/);
  assert.match(prompt, /Turbo/);
  assert.match(prompt, /repeated approvals, read the soul skill/);
  assert.match(prompt, /wait for consent before requesting the bare node \+ script prefix/);
  assert.match(prompt, /Never Node alone.*bottom “Always Allow” option only for that exact prefix.*Stop on denial/);
  assert.doesNotMatch(prompt, /Settings → Permissions|Terminal commands|Windows shells/);
  assert.doesNotMatch(prompt, /card-cli\.mjs|write_file\(|prefix_rule/);
  assert.equal((prompt.match(/memory-cli\.mjs/g) || []).length, 3);
  const run = env => JSON.parse(spawnSync(process.execPath, [cli],
    { cwd: ctx.root, env, encoding: 'utf8' }).stdout);
  const hidden = path.join(ctx.root, 'hidden');
  assert.equal(run({ ...ctx.env, AGY_SOUL_DATA_DIR: hidden }).code, 'MEMORY_UNAVAILABLE');
  assert.equal(fs.existsSync(hidden), false);
  assert.equal(hasMemoryCliCheck(ctx.opts), false);
  const result = run(ctx.env);
  assert.equal(result.ok, true);
  assert.deepEqual(result, { ok: true, command: 'check', script: 'memory' });
  assert.equal(hasMemoryCliCheck(ctx.opts), true);
  const receipt = path.join(ctx.paths.memoriesDir, 'cli-check.json');
  const info = JSON.parse(fs.readFileSync(receipt, 'utf8'));
  assert.deepEqual(Object.keys(info), ['entry']);
  assert.match(info.entry, /^[a-f0-9]{64}$/);
  const next = JSON.stringify(ctx.chat('next').open('Hello again'));
  assert.equal((next.match(/memory-cli\.mjs/g) || []).length, 2);
  assert.match(next, /BypassSandbox: true/);
  assert.match(next, /repeated approvals, read the soul skill/);
  assert.doesNotMatch(next, /standalone check/);
  fs.writeFileSync(receipt, '{"entry":"another-installation"}');
  assert.equal(hasMemoryCliCheck(ctx.opts), false);
  assert.match(JSON.stringify(ctx.chat('third').open('Back.')), /standalone check/);
});

it('keeps repeated permission troubleshooting discoverable even after setup', () => {
  const skill = fs.readFileSync(new URL('../skills/soul/SKILL.md', import.meta.url), 'utf8');
  const [header, body] = skill.split(/\r?\n---\r?\n/);
  assert.match(header, /repeated approval prompts/);
  assert.ok(Buffer.byteLength(body) < 24000);
  assert.match(body, /question alone is not consent.*repeat step 3 once/i);
  assert.match(body, /For a listed script, request the actual operation.*BypassSandbox: true/);
  assert.match(body, /\*\*Always Allow\*\* option at the bottom.*full path of this script/);
  assert.match(body, /already reports a saved prefix.*Do not repeat setup/);
  assert.match(body, /migrations and deletions/);
  assert.match(body, /Settings → Permissions → Advanced → Tool permissions → Terminal commands/);
});

it('checks the card script itself without touching cards, memory or a missing profile', t => {
  const ctx = memoryFixture(t);
  const run = (env, args = []) => spawnSync(process.execPath, [cardCli, ...args],
    { cwd: ctx.root, env, encoding: 'utf8' });
  const before = fs.readdirSync(ctx.paths.dataDir, { recursive: true });
  const missing = path.join(ctx.root, 'hidden');
  const blocked = run({ ...ctx.env, AGY_SOUL_DATA_DIR: missing });
  assert.equal(blocked.status, 1);
  const failure = JSON.parse(blocked.stdout);
  assert.equal(failure.code, 'CARD_UNAVAILABLE');
  assert.match(failure.error, /wait for explicit user consent/);
  assert.match(failure.error, /Stop on denial or failure outside the sandbox.*saved prefix hint for this script/);
  assert.ok(!failure.error.includes(ctx.root));
  assert.equal(fs.existsSync(missing), false);
  assert.deepEqual(JSON.parse(run(ctx.env).stdout), { ok: true, command: 'check', script: 'card' });
  assert.equal(hasMemoryCliCheck(ctx.opts), false);
  assert.deepEqual(fs.readdirSync(ctx.paths.dataDir, { recursive: true }), before);
  assert.match(run(ctx.env, ['--help']).stdout, /Usage/);
});

it('keeps the live memory target and flag checks after a successful access check', t => {
  const ctx = memoryFixture(t);
  const chat = ctx.chat();
  chat.open('Testing read and write.');
  const run = (args, body = {}, env = ctx.env) => {
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd: ctx.root, env, input: JSON.stringify(body), encoding: 'utf8',
    });
    const output = JSON.parse(r.stdout);
    assert.equal(r.status, output.ok ? 0 : 1, r.stderr);
    return output;
  };
  assert.ok(run([]).ok);
  const flags = ['--conv', 'chat', '--stdin', '--json'];
  const expectedTarget = chat.runtime().memoryTarget;
  const input = { expectedTarget, source: 'current-user-turn',
    ops: [{ op: 'journal', text: 'A quiet day.' }] };
  for (const extra of [['--force'], ['--data-dir', ctx.root], ['--user', 'reader']]) {
    assert.equal(run(['apply', ...flags, ...extra], input).code, 'ERR_MEMORY_FLAGS');
  }
  assert.equal(run(['apply', ...flags], input, { ...ctx.env, ANTIGRAVITY_CONVERSATION_ID: 'other' }).code, 'MEMORY_TARGET');
  const saved = run(['apply', ...flags], input);
  assert.ok(saved.ok, saved.error);
  const read = { expectedTarget, action: 'get', id: saved.results[0].id };
  assert.equal(run(['recall', ...flags], read).notes[0].text, 'A quiet day.');
  chat.close('Done.');
  assert.equal(run(['apply', ...flags], input).code, 'MEMORY_INACTIVE');
  assert.equal(run(['recall', ...flags], read).code, 'MEMORY_INACTIVE');
});

it('retains file permission checks and stops offering a blanket folder grant', async t => {
  const ctx = memoryFixture(t, { pair: true });
  const chat = ctx.chat();
  saveSettings({ memoryEnabled: true }, ctx.opts);
  chat.open('I prefer examples.');
  const input = JSON.stringify({ expectedTarget: chat.runtime().memoryTarget, source: 'current-user-turn',
    ops: [{ op: 'add', kind: 'preference', text: 'Prefers examples.' }] });
  const pluginRoot = path.join(ctx.root, 'plugin directory', 'publisher--agy-soul');
  const studio = createStudioServer({ ...ctx.opts, pluginRoot, token: 'prepare' });
  const headers = { 'X-Sidecar-Token': 'prepare' };
  const boot = await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });
  assert.equal(boot.status, 200);
  assert.equal(Object.hasOwn(boot.json, 'memoryAccessRules'), false);
  assert.deepEqual(boot.json.cliCommands, {
    card: "node '" + path.join(pluginRoot, 'scripts', 'card-cli.mjs') + "'",
    memory: "node '" + path.join(pluginRoot, 'scripts', 'memory-cli.mjs') + "'",
  });
  const dir = ctx.paths.dataDir;
  const reads = ['--allow-fs-read=' + dir];
  const grant = [...reads, '--allow-fs-write=' + dir];
  const invoke = (flags, args, body) => {
    const res = spawnSync(process.execPath, [process.allowedNodeEnvironmentFlags.has('--permission')
      ? '--permission' : '--experimental-permission', '--allow-fs-read=' + path.resolve(path.dirname(cli), '..'),
      ...flags, ...args],
    { input: body, env: ctx.env, cwd: ctx.root, encoding: 'utf8' });
    assert.ok(res.stdout, res.stderr);
    return JSON.parse(res.stdout);
  };
  for (const [file, name] of [[cli, 'MEMORY'], [cardCli, 'CARD']]) {
    assert.equal(invoke([], [file]).code, name + '_ACCESS');
    assert.equal(invoke(reads, [file]).code, name + '_ACCESS');
    assert.equal(invoke(grant, [file]).command, 'check');
  }
  const run = (flags, command = 'apply', body = input) =>
    invoke(flags, [cli, command, '--conv', 'chat', ...(body ? ['--stdin'] : []), '--json'], body);
  assert.equal(run([]).code, 'MEMORY_ACCESS');
  assert.equal(run(reads).code, 'MEMORY_ACCESS');
  const saved = run(grant);
  assert.equal(saved.ok, true, saved.error);
  const found = run(grant, 'recall', JSON.stringify({ expectedTarget: chat.runtime().memoryTarget,
    action: 'get', id: saved.results[0].id }));
  assert.equal(found.ok, true, found.error);
  assert.match(JSON.stringify(found), /Prefers examples/);
  const old = path.join(ctx.paths.legacyMemoriesDir, 'shared', 'reader.md');
  fs.mkdirSync(path.dirname(old), { recursive: true });
  fs.writeFileSync(old, 'Original fact.\n');
  const preview = run(grant, 'migration-preview', '');
  assert.equal(preview.ok, true, preview.error);
  const copied = run(grant, 'migrate', JSON.stringify({ revision: preview.revision }));
  assert.deepEqual(copied.copied, ['shared'], copied.error);
  assert.equal(fs.readFileSync(old, 'utf8'), 'Original fact.\n');
});

it('only warns for a matched failure and clears after successful host-approved access', async t => {
  const ctx = memoryFixture(t);
  const chat = ctx.chat();
  chat.open('sandbox {"ok":false,"code":"MEMORY_ACCESS"}');
  const token = 'notice';
  const studio = createStudioServer({ ...ctx.opts, token, defaultConversationId: 'chat' });
  const check = () => studio.controller.readComposerStatus({ conversationId: 'chat' });
  const status = async (route = 'sync/status') => {
    const { json } = await studio.inject({ method: 'POST', url: '/api/' + route, body: {},
      headers: { 'X-Sidecar-Token': token } });
    assert.equal(json.ok, true);
    return json.memoryAccessIssue;
  };
  let step = 1;
  const append = (code, { bypass = false, target = chat.runtime().memoryTarget, command = 'apply', prefix = '' } = {}) => {
    const args = { BypassSandbox: bypass, CommandLine: command === 'check' ? memoryCliCommand : memoryCliCommand + " " + command
      + " --conv 'chat' --stdin --json <<'EOF'\n" + JSON.stringify({ expectedTarget: target }) + '\nEOF' };
    chat.append(
      { step_index: step++, type: 'PLANNER_RESPONSE', status: 'DONE', source: 'MODEL', tool_calls: [{ name: 'run_command', args }] },
      { step_index: step++, type: 'GENERIC', status: 'DONE', source: 'MODEL', exit_code: code ? 1 : 0,
        content: prefix + JSON.stringify(code ? { ok: false, code } : { ok: true, command }) });
  };
  assert.equal(await status('bootstrap'), '');
  append('MEMORY_UNAVAILABLE', { bypass: true, command: 'check' });
  assert.ok(check().memoryAccessIssue);
  append(null, { bypass: true, command: 'check' });
  assert.equal(check().memoryAccessIssue, false);
  append('MEMORY_UNAVAILABLE', { target: 'wrong-target' });
  assert.equal(check().memoryAccessIssue, false);
  append('MEMORY_UNAVAILABLE');
  assert.ok(check().memoryAccessIssue);
  append(null);
  assert.equal(await status(), '');
  append('MEMORY_INACTIVE');
  append('MEMORY_ACCESS', { target: 'wrong-target' });
  assert.equal(await status(), '');
  assert.deepEqual(check(), { memoryAccessIssue: false });
  append(null, { bypass: true, command: 'recall' });
  assert.equal(await status(), '');
  append(null, { bypass: true });
  assert.equal(await status(), '');
  assert.deepEqual(check(), { memoryAccessIssue: false });
  append('MEMORY_INACTIVE', { prefix: 'There were sandbox errors.\n' });
  const notice = await status();
  assert.match(notice, /^[0-9a-f]{16}$/);
  append(null, { bypass: true, command: 'check' });
  assert.equal(await status(), notice);
  assert.deepEqual(check(), { memoryAccessIssue: true });
  assert.deepEqual(studio.controller.readComposerStatus({ conversationId: 'other' }), { memoryAccessIssue: false });
  append(null, { bypass: true, command: 'recall' });
  assert.equal(await status('bootstrap'), notice);
  append(null, { bypass: true });
  assert.equal(await status(), '');
  append('MEMORY_ACCESS', { bypass: true, command: 'recall' });
  assert.ok(check().memoryAccessIssue);
  append(null, { bypass: true, command: 'recall' });
  assert.equal(check().memoryAccessIssue, false);
  append('MEMORY_ACCESS');
  assert.ok(await status());
  setBindingScope({ scope: 'conversation', conversationId: 'chat', patch: { memoryPaused: true } }, ctx.opts);
  assert.equal(await status(), '');
  assert.equal(check().memoryAccessIssue, false);
  setBindingScope({ scope: 'conversation', conversationId: 'chat', patch: { memoryPaused: false, characterId: null } }, ctx.opts);
  assert.equal(await status('bootstrap'), '');
  assert.equal(check().memoryAccessIssue, false);
});

it('leaves an unverified pending turn for Studio if the terminal cannot see older logs', t => {
  const ctx = memoryFixture(t);
  const chat = ctx.chat();
  const now = new Date(Date.now() - 600_000);
  chat.open('An older turn', { now });
  chat.close('A reply', { now });
  chat.open('Recall');
  const result = runForegroundTool('recall', 'chat', { expectedTarget: chat.runtime().memoryTarget, action: 'recent' },
    { ...ctx.opts, env: { ...ctx.env, AGY_SOUL_BRAIN_DIR: path.join(ctx.root, 'no-logs') } });
  assert.equal(result.pending, true);
  assert.deepEqual(archiveReceipts('chat', ctx.opts), {});
  assert.equal(flushArchiveQueue(ctx.opts).added, 1);
});
