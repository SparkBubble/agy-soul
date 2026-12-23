import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { soulCliCommands } from '../core/cli-access.mjs';
import { cliConfigPath, matchSavedCliPrefixes, readSavedCliPrefixes } from '../core/host-compat.mjs';
import { saveSettings } from '../core/store.mjs';
import { runPreInvocation } from '../hooks/inject.mjs';
import { createStudioServer } from '../sidecars/soul_studio/main.mjs';
import { memoryFixture } from './memory-fixture.mjs';

const rule = cmd => 'command(' + cmd + ')';
const neither = { memory: false, card: false };
const prompt = result => result.injectSteps?.[0].systemMessage.systemMessage || '';

function desktop(t) {
  const ctx = memoryFixture(t);
  const home = path.join(ctx.root, "O'Neil 测试");
  ctx.env.HOME = ctx.env.USERPROFILE = home;
  const dir = path.join(home, '.gemini', 'config');
  const file = path.join(dir, 'config.json');
  const root = ctx.opts.pluginRoot = path.join(dir, 'plugins', 'publisher--agy-soul');
  fs.mkdirSync(root, { recursive: true });
  const commands = soulCliCommands(root);
  const read = () => readSavedCliPrefixes(commands, ctx.opts);
  const grant = (...names) => {
    const allow = ['command(unrelated-private-rule)', ...names.map(name => rule(commands[name]))];
    const config = { userSettings: { privateValue: 'private-setting', globalPermissionGrants: { allow } } };
    fs.writeFileSync(file, '\uFEFF' + JSON.stringify(config));
  };
  return { ...ctx, commands, file, read, grant };
}

it('uses native home and script paths for Windows, macOS and Linux, including prefixed installs', () => {
  for (const [platform, home] of [
    ['win32', "D:\\Users\\O'Neil 日本語"], ['win32', '\\\\server\\Profiles\\Team Member'],
    ['darwin', "/Users/D'Angelo 中文"], ['linux', '/home/Team Member'],
  ]) {
    const paths = platform === 'win32' ? path.win32 : path.posix;
    const config = paths.join(home, '.gemini', 'config');
    const root = paths.join(config, 'plugins', 'publisher--agy-soul');
    assert.equal(cliConfigPath(root, home, platform), paths.join(config, 'config.json'));
    assert.equal(cliConfigPath(paths.join(root, 'scripts'), home, platform), '');
    assert.equal(cliConfigPath(paths.join(home, 'project'), home, platform), '');
    const commands = soulCliCommands(root, platform);
    for (const name of ['card', 'memory']) {
      const file = paths.join(root, 'scripts', name + '-cli.mjs');
      const quoted = file.replaceAll("'", platform === 'win32' ? "''" : "'\"'\"'");
      assert.equal(commands[name], "node '" + quoted + "'");
      assert.deepEqual(matchSavedCliPrefixes({ allow: [rule(commands[name])] }, commands),
        { ...neither, [name]: true });
    }
  }
});

it('recognizes only the two exact installed prefixes, never a broader or one-off rule', t => {
  const { commands, opts } = desktop(t);
  const old = soulCliCommands(path.join(path.dirname(opts.pluginRoot), 'agy-soul'));
  const allow = ['command(node)', 'command(*)', 'command(regex:node .*)', rule(old.memory),
    rule(commands.memory + ' apply --conv example'), rule(commands.card + ' && other'),
    'write_file(' + opts.pluginRoot + ')', 'unsandboxed(' + commands.memory + ')', rule(commands.card + '.bak')];
  assert.deepEqual(matchSavedCliPrefixes({ allow }, commands), neither);
  allow.push(rule(commands.card), rule(commands.memory));
  for (const kind of ['ask', 'deny']) {
    assert.deepEqual(matchSavedCliPrefixes({ allow, [kind]: [rule(commands.memory)] }, commands),
      { memory: false, card: true });
    assert.deepEqual(matchSavedCliPrefixes({ allow, [kind]: [rule(commands.card + ' save')] }, commands),
      { memory: true, card: false });
    assert.deepEqual(matchSavedCliPrefixes({ allow, [kind]: ['command(node)'] }, commands), neither);
  }
});

it('falls back without creating or editing missing, unrelated, unreadable or oversized settings', t => {
  const { commands, file, read, grant, opts } = desktop(t);
  assert.deepEqual(read(), neither);
  assert.ok(!fs.existsSync(file));
  for (const raw of ['{', 'null', JSON.stringify({ allow: [rule(commands.memory)] }),
    JSON.stringify({ userSettings: { globalPermissionGrants: { allow: rule(commands.memory) } } })]) {
    fs.writeFileSync(file, raw);
    assert.deepEqual(read(), neither);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  }
  grant('card', 'memory');
  assert.deepEqual(read(), { memory: true, card: true });
  assert.deepEqual(readSavedCliPrefixes(commands, { ...opts, pluginRoot: path.dirname(file) }), neither);
  fs.appendFileSync(file, ' '.repeat(256 * 1024));
  assert.deepEqual(read(), neither);
  grant('memory');
  fs.renameSync(file, file + '.other');
  if (process.platform !== 'win32') {
    fs.symlinkSync(file + '.other', file);
    assert.deepEqual(read(), neither);
    fs.unlinkSync(file);
  }
  fs.mkdirSync(file);
  assert.deepEqual(read(), neither);
});

it('routes first use in a new chat and the Studio preview by script, without leaking settings or checking first', async t => {
  const ctx = desktop(t);
  ctx.grant('memory');
  const before = fs.readFileSync(ctx.file, 'utf8');
  for (const id of ['first', 'second']) {
    const chat = ctx.chat(id);
    const text = prompt(chat.open('Hi'));
    assert.match(text, /Saved AGY prefix for this memory script.*BypassSandbox: true/);
    assert.doesNotMatch(text, /standalone check|Always Allow|card-cli|private-setting|unrelated-private-rule/);
    assert.ok(text.includes(ctx.commands.memory + ' recall'));
    assert.ok(text.includes(ctx.commands.memory + ' apply'));
    assert.ok(text.includes(chat.runtime().memoryTarget));
    assert.doesNotMatch(JSON.stringify(chat.runtime()), /cli\.mjs|private-setting|unrelated-private-rule/);
    chat.close('Welcome.');
  }
  const studio = createStudioServer({ ...ctx.opts, token: 'secret', defaultConversationId: 'second' });
  const preview = async () => {
    const response = await studio.inject({ method: 'POST', url: '/api/preview',
      headers: { 'X-Sidecar-Token': 'secret' }, body: { conversationId: 'second' } });
    assert.equal(response.status, 200);
    assert.doesNotMatch(JSON.stringify(response.json), /private-setting|unrelated-private-rule/);
    return response.json.promptText;
  };
  assert.match(await preview(), /Saved AGY prefix for this memory script/);
  assert.equal(fs.readFileSync(ctx.file, 'utf8'), before);
  assert.ok(!fs.existsSync(path.join(ctx.paths.memoriesDir, 'cli-check.json')));
  ctx.grant('card');
  const text = await preview();
  assert.ok(text.includes(ctx.commands.card));
  assert.match(text, /standalone check/);
  assert.doesNotMatch(text, /Saved AGY prefix for this memory script/);
});

it('refreshes an added or removed grant without changing persona, live target or repeating a tool-loop write', t => {
  const ctx = desktop(t);
  const chat = ctx.chat();
  assert.match(prompt(chat.open('Hello')), /standalone check/);
  const previous = chat.runtime();
  const loop = () => runPreInvocation({ ...chat.payload, lastUserInput: 'Hello', initialNumSteps: 1, invocationNum: 1 }, ctx.opts);
  ctx.grant('memory', 'card');
  const updated = prompt(loop());
  assert.match(updated, /soul_card_cli.*BypassSandbox: true/);
  assert.match(updated, /Saved AGY prefix for this memory script/);
  assert.doesNotMatch(updated, /standalone check|retracted evidence|Discard the earlier memory/);
  assert.equal(chat.runtime().memoryTarget, previous.memoryTarget);
  assert.equal(chat.runtime().hash, previous.hash);
  const runtimeFile = path.join(ctx.paths.runtimeDir, 'chat.json');
  const stamp = fs.statSync(runtimeFile, { bigint: true }).mtimeNs;
  assert.deepEqual(loop(), {});
  assert.equal(fs.statSync(runtimeFile, { bigint: true }).mtimeNs, stamp);
  ctx.grant();
  const revoked = prompt(loop());
  assert.match(revoked, /Discard prior Soul saved prefix hints/);
  assert.match(revoked, /standalone check/);
  assert.doesNotMatch(revoked, /Saved AGY prefix|soul_card_cli/);
  assert.deepEqual(loop(), {});
});

it('keeps card hints independent of memory and out of subagents', t => {
  const ctx = desktop(t);
  ctx.grant('card', 'memory');
  saveSettings({ memoryEnabled: false }, ctx.opts);
  const chat = ctx.chat();
  const text = prompt(chat.open('Edit the card.'));
  assert.ok(text.includes(ctx.commands.card));
  assert.doesNotMatch(text, /memory-cli|soul_memory_tools/);
  const sub = ctx.chat('sub').open('Work.', { overrides: { isSubagent: true } });
  assert.doesNotMatch(JSON.stringify(sub), /saved AGY prefix|BypassSandbox/i);
  ctx.grant('memory');
  const revoked = prompt(runPreInvocation({ ...chat.payload, invocationNum: 1 }, ctx.opts));
  assert.match(revoked, /Discard prior Soul saved prefix hints/);
  assert.doesNotMatch(revoked, /BypassSandbox|memory-cli|soul_memory_tools/);
});
