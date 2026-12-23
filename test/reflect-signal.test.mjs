import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  addJournalEntry,
  getPairCoreMemory,
  getSharedMemory,
  isPendingReflectionEffective,
  listJournalEntries,
} from '../core/memory.mjs';
import { getPaths, safeConversationFilename } from '../core/paths.mjs';
import {
  ensureDataStore,
  readBindings,
  readRuntime,
  saveSettings,
  setBindingScope,
  writeRuntime,
} from '../core/store.mjs';
import { runStopHook } from '../hooks/reflect-signal.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REFLECT_SCRIPT = path.join(REPO_ROOT, 'hooks', 'reflect-signal.mjs');
const CLI_SCRIPT = path.join(REPO_ROOT, 'scripts', 'memory-cli.mjs');

describe('hooks/reflect-signal & scripts/memory-cli', () => {
  let tmpRoot;
  let dataDir;
  let storeOpts;
  let hookEnv;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-reflect-'));
    dataDir = path.join(tmpRoot, 'data');
    storeOpts = { dataDir };
    hookEnv = { ...process.env, AGY_SOUL_DATA_DIR: dataDir };
    ensureDataStore(storeOpts);
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function runtimeFilePath(convId) {
    return path.join(getPaths(storeOpts).runtimeDir, safeConversationFilename(convId));
  }

  it('enforces Lock L11 guard (terminationReason, continuationActive, memoryEnabled, runtime.active) with zero writes', () => {
    const convId = 'conv-guard';
    writeRuntime(
      convId,
      {
        active: true,
        characterId: 'luna',
        userId: 'traveler',
        turnsSinceReflection: 0,
        pendingReflection: false,
      },
      storeOpts,
    );

    const rtFile = runtimeFilePath(convId);
    const oldTime = new Date('2020-01-01T00:00:00.000Z');
    fs.utimesSync(rtFile, oldTime, oldTime);
    const mtimeBefore = fs.statSync(rtFile).mtimeMs;

    // Non-NO_TOOL_CALL -> no write
    assert.deepEqual(
      runStopHook(
        { conversationId: convId, terminationReason: 'USER_CANCELED', continuationActive: false },
        { dataDir, env: hookEnv },
      ),
      {},
    );
    // continuationActive === true -> no write
    assert.deepEqual(
      runStopHook(
        { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: true },
        { dataDir, env: hookEnv },
      ),
      {},
    );
    assert.equal(fs.statSync(rtFile).mtimeMs, mtimeBefore);

    // memoryEnabled === false -> no write
    saveSettings({ memoryEnabled: false }, storeOpts);
    assert.deepEqual(
      runStopHook(
        { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: false },
        { dataDir, env: hookEnv },
      ),
      {},
    );
    assert.equal(fs.statSync(rtFile).mtimeMs, mtimeBefore);

    // Inactive runtime -> no write
    saveSettings({ memoryEnabled: true }, storeOpts);
    const convInactive = 'conv-inactive';
    assert.deepEqual(
      runStopHook(
        { conversationId: convInactive, terminationReason: 'NO_TOOL_CALL', continuationActive: false },
        { dataDir, env: hookEnv },
      ),
      {},
    );
    assert.equal(fs.existsSync(runtimeFilePath(convInactive)), false);
  });

  it('increments turnsSinceReflection, raises pendingReflection + pendingReflectionAt, and resets after reflectionAckAt or memory save', () => {
    saveSettings({ reflectionSuggestTurns: 3, memoryEnabled: true }, storeOpts);
    const convId = 'conv-reflect';
    writeRuntime(
      convId,
      {
        active: true,
        characterId: 'luna',
        userId: 'traveler',
        turnsSinceReflection: 0,
        pendingReflection: false,
        pendingReflectionAt: '',
      },
      storeOpts,
    );

    // Single-writer guard: verify bindings.json & settings.json are NEVER touched by Stop hook
    const paths = getPaths(storeOpts);
    const oldTime = new Date('2020-01-01T00:00:00.000Z');
    fs.utimesSync(paths.bindingsFile, oldTime, oldTime);
    fs.utimesSync(paths.settingsFile, oldTime, oldTime);
    const bindingsMtime = fs.statSync(paths.bindingsFile).mtimeMs;
    const settingsMtime = fs.statSync(paths.settingsFile).mtimeMs;

    // Turn 1 & Turn 2: increments without triggering pendingReflection
    runStopHook(
      { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0 },
      { dataDir, env: hookEnv, now: '2026-11-29T01:00:00.000Z' },
    );
    let rt = readRuntime(convId, storeOpts);
    assert.equal(rt.turnsSinceReflection, 1);
    assert.equal(rt.pendingReflection, false);
    assert.equal(rt.pendingReflectionAt, '');

    runStopHook(
      { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0 },
      { dataDir, env: hookEnv, now: '2026-11-29T01:05:00.000Z' },
    );
    rt = readRuntime(convId, storeOpts);
    assert.equal(rt.turnsSinceReflection, 2);
    assert.equal(rt.pendingReflection, false);

    // Turn 3: reaches reflectionSuggestTurns (3) -> raises pendingReflection & pendingReflectionAt
    const t3 = '2026-11-29T01:10:00.000Z';
    runStopHook(
      { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0 },
      { dataDir, env: hookEnv, now: t3 },
    );
    rt = readRuntime(convId, storeOpts);
    assert.equal(rt.turnsSinceReflection, 3);
    assert.equal(rt.pendingReflection, true);
    assert.equal(rt.pendingReflectionAt, t3);

    // Single-writer check
    assert.equal(fs.statSync(paths.bindingsFile).mtimeMs, bindingsMtime);
    assert.equal(fs.statSync(paths.settingsFile).mtimeMs, settingsMtime);

    // Effective check is true prior to ack
    assert.equal(
      isPendingReflectionEffective({
        runtime: rt,
        bindings: readBindings(storeOpts),
        characterId: 'luna',
        userId: 'traveler',
        opts: storeOpts,
      }),
      true,
    );

    // Sidecar dismisses / acks via bindings.json (NEVER writing runtime/)
    setBindingScope(
      { scope: 'conversation', conversationId: convId, patch: { reflectionAckAt: '2026-11-29T01:12:00.000Z' } },
      storeOpts,
    );
    assert.equal(
      isPendingReflectionEffective({
        runtime: rt,
        bindings: readBindings(storeOpts),
        characterId: 'luna',
        userId: 'traveler',
        opts: storeOpts,
      }),
      false,
    );

    // Turn 4 Stop hook detects prior ack -> resets counter to 0 then increments to 1, clearing pendingReflection!
    runStopHook(
      { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0 },
      { dataDir, env: hookEnv, now: '2026-11-29T01:15:00.000Z' },
    );
    rt = readRuntime(convId, storeOpts);
    assert.equal(rt.turnsSinceReflection, 1);
    assert.equal(rt.pendingReflection, false);
    assert.equal(rt.pendingReflectionAt, '');

    // Also test clearing via memory file save (newer mtime without reflectionAckAt)
    writeRuntime(
      convId,
      {
        ...rt,
        turnsSinceReflection: 3,
        pendingReflection: true,
        pendingReflectionAt: '2020-01-01T00:00:00.000Z',
      },
      storeOpts,
    );
    addJournalEntry('luna', 'traveler', { content: '刚写下的新日记。', date: '2026-11-29' }, storeOpts);
    runStopHook(
      { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: false, executionNum: 0 },
      { dataDir, env: hookEnv, now: '2026-11-29T01:20:00.000Z' },
    );
    rt = readRuntime(convId, storeOpts);
    assert.equal(rt.turnsSinceReflection, 1);
    assert.equal(rt.pendingReflection, false);
    assert.equal(rt.pendingReflectionAt, '');
  });

  it('only reads the conversation binding table when a reflection needs an acknowledgement check', (t) => {
    const conversationId = 'reflection-reads';
    const { bindingsFile } = getPaths(storeOpts);
    saveSettings({ memoryEnabled: true, reflectionSuggestTurns: 1 }, storeOpts);
    writeRuntime(conversationId, { active: true, characterId: 'peer', userId: 'author' }, storeOpts);
    const read = t.mock.method(fs, 'readFileSync');
    const bindingReads = () => read.mock.calls.filter(({ arguments: args }) => args[0] === bindingsFile).length;
    const stop = () => runStopHook({ conversationId, terminationReason: 'NO_TOOL_CALL' }, storeOpts);
    stop();
    assert.equal(readRuntime(conversationId, storeOpts).pendingReflection, true);
    assert.equal(bindingReads(), 0);
    stop();
    assert.equal(bindingReads(), 1);
  });

  it('fails open via CLI subprocess and completes in < 20ms in-process', () => {
    const convId = 'conv-perf-stop';
    saveSettings({ reflectionSuggestTurns: 10 }, storeOpts);
    writeRuntime(
      convId,
      { active: true, characterId: 'luna', userId: 'traveler', turnsSinceReflection: 0 },
      storeOpts,
    );

    const t0 = performance.now();
    const res = runStopHook(
      { conversationId: convId, terminationReason: 'NO_TOOL_CALL', continuationActive: false },
      { dataDir, env: hookEnv },
    );
    const elapsed = performance.now() - t0;
    assert.deepEqual(res, {});
    assert.ok(elapsed < 20, `Expected Stop hook < 20ms, got ${elapsed.toFixed(2)}ms`);

    // Corrupt stdin -> {}\n exit 0
    const badStdin = execFileSync(process.execPath, [REFLECT_SCRIPT], {
      input: '{{{not-json',
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(badStdin.trim(), '{}');

    // Empty stdin -> {}\n exit 0
    const emptyStdin = execFileSync(process.execPath, [REFLECT_SCRIPT], {
      input: '',
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(emptyStdin.trim(), '{}');

    // Real CLI execution updates runtime/<convId>.json and outputs {}
    const validOut = execFileSync(process.execPath, [REFLECT_SCRIPT], {
      input: '\uFEFF' + JSON.stringify({
        conversationId: convId,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        executionNum: 0,
      }),
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(validOut.trim(), '{}');
    assert.equal(readRuntime(convId, storeOpts).turnsSinceReflection, 2);
  });

  it('runs scripts/memory-cli.mjs subcommands (add-journal --stdin, set-shared/set-core --append, list --tag, pin, delete-journal) without touching runtime/', () => {
    const runCli = (args, input = '') =>
      execFileSync(process.execPath, [CLI_SCRIPT, '--data-dir', dataDir, ...args], {
        input,
        env: hookEnv,
        encoding: 'utf8',
      });

    // --help
    const helpOut = runCli(['--help']);
    assert.match(helpOut, /add-journal/);
    assert.match(helpOut, /set-shared/);

    // set-shared + --append
    const shared1 = JSON.parse(
      runCli(['set-shared', '--user', 'traveler', '--content', '喜欢零依赖架构。', '--json']),
    );
    assert.equal(shared1.ok, true);
    runCli(['set-shared', '--user', 'traveler', '--append', '平时常在深夜写代码。']);
    assert.match(getSharedMemory('traveler', storeOpts).content, /喜欢零依赖架构/);
    assert.match(getSharedMemory('traveler', storeOpts).content, /深夜写代码/);

    // set-core via --stdin and --append
    runCli(['set-core', '--char', 'luna', '--user', 'traveler', '--stdin'], '搭档思路极快。\n对复杂度零容忍。');
    runCli(['set-core', '--char', 'luna', '--user', 'traveler', '--append', '约定一起把 Phase 2 做稳。']);
    const core = getPairCoreMemory('luna', 'traveler', storeOpts);
    assert.match(core.content, /对复杂度零容忍/);
    assert.match(core.content, /Phase 2/);

    // add-journal via --stdin (multi-line) + normal --content
    const added1 = JSON.parse(
      runCli(
        [
          'add-journal',
          '--char',
          'luna',
          '--user',
          'traveler',
          '--stdin',
          '--tags',
          'agy-soul,设计',
          '--pinned',
          '--date',
          '2026-11-29',
          '--conv',
          'conv-cli-1',
          '--json',
        ],
        '第一行日记内容。\n\n第二行多行感悟。',
      ),
    );
    assert.equal(added1.ok, true);
    assert.equal(added1.entry.pinned, true);
    assert.deepEqual(added1.entry.tags, ['agy-soul', '设计']);
    assert.equal(added1.entry.conv, 'conv-cli-1');
    assert.match(added1.entry.content, /第二行多行感悟/);

    const added2 = JSON.parse(
      runCli([
        'add-journal',
        '--char',
        'luna',
        '--user',
        'traveler',
        '--content',
        '顺手喝了杯热美式。',
        '--tags',
        '日常',
        '--date',
        '2026-11-28',
        '--json',
      ]),
    );
    assert.equal(added2.ok, true);

    // list --tag --json
    const listFiltered = JSON.parse(
      runCli(['list', '--char', 'luna', '--user', 'traveler', '--tag', '设计', '--json']),
    );
    assert.equal(listFiltered.ok, true);
    assert.equal(listFiltered.journal.length, 1);
    assert.equal(listFiltered.journal[0].id, added1.entry.id);

    // list human-readable summary
    const listText = runCli(['list', '--char', 'luna', '--user', 'traveler']);
    assert.match(listText, /luna × traveler/);
    assert.match(listText, /置顶 1 条/);

    // pin / --unpin
    const unpinRes = JSON.parse(
      runCli(['pin', '--char', 'luna', '--user', 'traveler', '--id', added1.entry.id, '--unpin', '--json']),
    );
    assert.equal(unpinRes.entry.pinned, false);
    const pinRes = JSON.parse(
      runCli(['pin', '--char', 'luna', '--user', 'traveler', '--id', added2.entry.id, '--json']),
    );
    assert.equal(pinRes.entry.pinned, true);

    // delete-journal
    const delRes = JSON.parse(
      runCli(['delete-journal', '--char', 'luna', '--user', 'traveler', '--id', added1.entry.id, '--json']),
    );
    assert.equal(delRes.deleted, true);
    assert.equal(listJournalEntries('luna', 'traveler', storeOpts).length, 1);

    // Single-writer check: CLI MUST NEVER create any file inside runtime/
    const runtimeFiles = fs.readdirSync(getPaths(storeOpts).runtimeDir);
    assert.deepEqual(runtimeFiles, []);
  });
});
