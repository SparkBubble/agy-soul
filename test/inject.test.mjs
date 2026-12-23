import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { writeHostEnvCache } from '../core/host-compat.mjs';
import {
  addJournalEntry,
  savePairCoreMemory,
  saveSharedMemory,
} from '../core/memory.mjs';
import { getPaths, normalizeWorkspacePath, resolveHookWorkspacePath, resolveTranscriptPath, safeConversationFilename } from '../core/paths.mjs';
import {
  bumpReanchorToken,
  claimPendingDraft,
  ensureDataStore,
  readBindings,
  readRuntime,
  saveCard,
  savePair,
  saveSettings,
  setBindingScope,
  setPendingDraft,
  writeRuntime,
} from '../core/store.mjs';
import {
  buildHookOutput,
  detectCompactMarker,
  detectSubagent,
  parseProtobufFields,
  runPreInvocation,
} from '../hooks/inject.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INJECT_SCRIPT = path.join(REPO_ROOT, 'hooks', 'inject.mjs');
const DatabaseSync = process.getBuiltinModule('node:sqlite')?.DatabaseSync;
const sqliteOnly = { skip: DatabaseSync ? false : 'Run with --experimental-sqlite on early Node 22 releases' };

/**
 * Encode an unsigned varint for building deterministic protobuf test fixtures.
 */
function encodeVarint(value) {
  let v = BigInt(value);
  const bytes = [];
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

/**
 * Encode a length-delimited (wire type 2) protobuf field.
 */
function encodePbBytesField(fieldNumber, payload) {
  const buf = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : Buffer.from(payload);
  const tag = encodeVarint((BigInt(fieldNumber) << 3n) | 2n);
  const len = encodeVarint(buf.length);
  return Buffer.concat([tag, len, buf]);
}

/**
 * Encode a varint (wire type 0) protobuf field.
 */
function encodePbVarintField(fieldNumber, value) {
  const tag = encodeVarint((BigInt(fieldNumber) << 3n) | 0n);
  return Buffer.concat([tag, encodeVarint(value)]);
}

/**
 * Create a real temporary SQLite conversation DB matching hub-2.36.0 schema.
 */
function createConversationDb(dbDir, convId, { metadataBlob = null, steps = [] } = {}) {
  fs.mkdirSync(dbDir, { recursive: true });
  const dbPath = path.join(dbDir, `${convId}.db`);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS trajectory_metadata_blob (
        id TEXT PRIMARY KEY,
        data BLOB
      );
      CREATE TABLE IF NOT EXISTS steps (
        idx INTEGER PRIMARY KEY,
        step_type INTEGER,
        status INTEGER,
        metadata BLOB
      );
    `);
    if (metadataBlob !== null) {
      db.prepare('INSERT OR REPLACE INTO trajectory_metadata_blob (id, data) VALUES (?, ?)').run(
        'main',
        metadataBlob,
      );
    }
    const insertStep = db.prepare(
      'INSERT OR REPLACE INTO steps (idx, step_type, status, metadata) VALUES (?, ?, ?, ?)',
    );
    for (const s of steps) {
      insertStep.run(s.idx, s.step_type, s.status ?? 3, s.metadata ?? Buffer.alloc(0));
    }
  } finally {
    db.close();
  }
  return dbPath;
}

describe('hooks/inject', () => {
  let tmpRoot;
  let dataDir;
  let dbDir;
  let appDataDir;
  let storeOpts;
  let hookEnv;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-inject-'));
    dataDir = path.join(tmpRoot, 'data');
    dbDir = path.join(tmpRoot, 'conversations');
    appDataDir = path.join(tmpRoot, 'appdata');
    fs.mkdirSync(dbDir, { recursive: true });
    fs.mkdirSync(appDataDir, { recursive: true });
    storeOpts = { dataDir };
    const cleanEnv = { ...process.env };
    delete cleanEnv.ANTIGRAVITY_LS_VERSION;
    delete cleanEnv.ANTIGRAVITY_LS_ADDRESS;
    delete cleanEnv.ANTIGRAVITY_APP_DATA_DIR;
    delete cleanEnv.ANTIGRAVITY_AGENTAPI_EXE;
    hookEnv = {
      ...cleanEnv,
      AGY_SOUL_DATA_DIR: dataDir,
      AGY_SOUL_DB_DIR: dbDir,
      AGY_SOUL_BRAIN_DIR: path.join(tmpRoot, 'brain'),
    };

    ensureDataStore(storeOpts);
    saveCard(
      'character',
      {
        id: 'luna',
        meta: {
          name: '露娜',
          tagline: '思路凌厉的系统架构师搭档',
          anchor: '露娜：称呼 {{user}} 为搭档，干脆利落又靠谱。',
        },
        body: '我是{{char}}，陪{{user}}一起把系统打磨漂亮。',
      },
      storeOpts,
    );
    saveCard(
      'character',
      {
        id: 'sora',
        meta: {
          name: '苍',
          tagline: '雨夜茶馆掌柜',
          anchor: '苍：温润克制的茶馆掌柜，陪 {{user}} 喝茶聊心事。',
        },
        body: '我是雨夜茶馆掌柜{{char}}。',
      },
      storeOpts,
    );
    saveCard(
      'user',
      {
        id: 'traveler',
        meta: { name: '旅人', tagline: '偏爱简洁设计' },
        body: '我是{{user}}，喜欢清晰直接。',
      },
      storeOpts,
    );
    savePair('luna', 'traveler', '彼此互称搭档，写代码时高效务实。', storeOpts);
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function runtimeFilePath(convId) {
    return path.join(getPaths(storeOpts).runtimeDir, safeConversationFilename(convId));
  }

  function invoke(payload, extraOpts = {}) {
    return runPreInvocation(payload, {
      dataDir,
      appDataDir,
      env: hookEnv,
      ...extraOpts,
    });
  }

  it('builds Lock L4 output schema with inline_badge and omits metadata for native_collapsible or allowMetadata=false', () => {
    const inlineOut = buildHookOutput({
      systemMessage: '<agy_soul>hello</agy_soul>',
      badgeMarkdown: '✨ **agy-soul** · 露娜',
      chatBadgeStyle: 'inline_badge',
      allowMetadata: true,
    });
    assert.deepEqual(inlineOut, {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: '<agy_soul>hello</agy_soul>',
            metadata: { user_markdown: '✨ **agy-soul** · 露娜' },
          },
        },
      ],
    });

    // Host shield (allowMetadata=false) strictly omits metadata even for inline_badge
    const shieldedOut = buildHookOutput({
      systemMessage: '<agy_soul>hello</agy_soul>',
      badgeMarkdown: '✨ **agy-soul** · 露娜',
      chatBadgeStyle: 'inline_badge',
      allowMetadata: false,
    });
    assert.deepEqual(shieldedOut, {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: '<agy_soul>hello</agy_soul>',
          },
        },
      ],
    });
    assert.equal('metadata' in shieldedOut.injectSteps[0].systemMessage, false);

    const nativeOut = buildHookOutput({
      systemMessage: '<agy_soul>hello</agy_soul>',
      badgeMarkdown: '✨ **agy-soul** · 露娜',
      chatBadgeStyle: 'native_collapsible',
    });
    assert.deepEqual(nativeOut, {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: '<agy_soul>hello</agy_soul>',
          },
        },
      ],
    });
    assert.equal('metadata' in nativeOut.injectSteps[0].systemMessage, false);

    assert.deepEqual(buildHookOutput({ systemMessage: '   ' }), {});
  });

  it('emits full inject on first turn for explicit native_collapsible and default inline_badge on 2.36.0, and never pollutes runtime on brand-new vanilla', () => {
    // Brand-new vanilla conversation -> {} and ZERO runtime file created
    const vanillaOut = invoke({
      conversationId: 'conv-vanilla',
      cwd: '/ws/proj',
      invocationNum: 0,
      initialNumSteps: 1,
      lastUserInput: 'hello',
    });
    assert.deepEqual(vanillaOut, {});
    assert.equal(fs.existsSync(runtimeFilePath('conv-vanilla')), false);

    // Activate a global persona with the default on a supported host.
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const first = invoke({ conversationId: 'conv-default', cwd: '/ws/proj', invocationNum: 0,
      initialNumSteps: 1, lastUserInput: 'hello' }, { hostVersion: '2.41.1', platform: 'linux' });
    assert.ok(first.injectSteps[0].systemMessage.metadata?.user_markdown);

    // Explicit native_collapsible still omits metadata.
    saveSettings({ chatBadgeStyle: 'native_collapsible' }, storeOpts);
    const t1 = '2026-11-29T01:00:00.000Z';
    const outNative = invoke(
      {
        conversationId: 'conv-native-default',
        cwd: '/ws/proj/',
        invocationNum: 0,
        initialNumSteps: 1,
        lastUserInput: '帮我设计状态机',
      },
      { now: t1 },
    );
    assert.equal(outNative.injectSteps.length, 1);
    const msgNative = outNative.injectSteps[0].systemMessage;
    assert.match(msgNative.systemMessage, /<agy_soul>/);
    assert.match(msgNative.systemMessage, /露娜/);
    assert.match(msgNative.systemMessage, /旅人/);
    assert.match(msgNative.systemMessage, /彼此互称搭档/);
    assert.equal('metadata' in msgNative, false);
    const rtNative = readRuntime('conv-native-default', storeOpts);
    assert.equal(rtNative.active, true);
    assert.equal(rtNative.lastDeliveryMode, 'plain');

    // Switch chatBadgeStyle to inline_badge on Linux 2.36.0 -> metadata.user_markdown is emitted
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    const out1 = invoke(
      {
        conversationId: 'conv-1',
        cwd: '/ws/proj/',
        invocationNum: 0,
        initialNumSteps: 1,
        lastUserInput: '帮我设计状态机',
      },
      { now: t1, hostVersion: '2.36.0', platform: 'linux' },
    );

    assert.equal(out1.injectSteps.length, 1);
    const msg1 = out1.injectSteps[0].systemMessage;
    assert.match(msg1.systemMessage, /<agy_soul>/);
    assert.match(msg1.metadata.user_markdown, /露娜 × 旅人/);
    assert.match(msg1.metadata.user_markdown, /Active/);

    // Explicit zh-CN language emits Chinese badge on Linux 2.36.0
    saveSettings({ chatBadgeStyle: 'inline_badge', language: 'zh-CN' }, storeOpts);
    const outZh = invoke(
      {
        conversationId: 'conv-1-zh',
        cwd: '/ws/proj/',
        invocationNum: 0,
        initialNumSteps: 1,
        lastUserInput: '你好',
      },
      { now: t1, hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.match(outZh.injectSteps[0].systemMessage.metadata.user_markdown, /已激活/);

    const rt1 = readRuntime('conv-1', storeOpts);
    assert.equal(rt1.active, true);
    assert.equal(rt1.workspacePath, normalizeWorkspacePath('/ws/proj'));
    assert.equal(rt1.characterId, 'luna');
    assert.equal(rt1.userId, 'traveler');
    assert.equal(rt1.userTurnCount, 1);
    assert.equal(rt1.turnsSinceAnchor, 0);
    assert.equal(rt1.lastStepCount, 1);
    assert.equal(rt1.lastInteractionAt, t1);
    assert.match(rt1.lastInputHash, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(rt1), /帮我设计状态机/);
    assert.equal(rt1.lastDeliveryMode, 'metadata');
  });

  it('returns {} with ZERO disk write on same-turn tool loop (invocationNum = 1, 2) and updates state on steady-state new user turn', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const t1 = '2026-11-29T01:00:00.000Z';
    const out1 = invoke(
      {
        conversationId: 'conv-loop',
        cwd: '/ws/proj',
        invocationNum: 0,
        initialNumSteps: 1,
        lastUserInput: '查看文件',
      },
      { now: t1 },
    );
    assert.equal(out1.injectSteps.length, 1);

    const rtFile = runtimeFilePath('conv-loop');
    // Backdate mtime so any unexpected disk write would be unmistakably detected
    const fixedTime = new Date('2020-01-01T00:00:00.000Z');
    fs.utimesSync(rtFile, fixedTime, fixedTime);
    const statBefore = fs.statSync(rtFile);
    const rawBefore = fs.readFileSync(rtFile, 'utf8');

    // Same-turn tool loop: invocationNum = 1 and 2
    const loop1 = invoke(
      {
        conversationId: 'conv-loop',
        cwd: '/ws/proj',
        invocationNum: 1,
        initialNumSteps: 4,
        lastUserInput: '查看文件',
      },
      { now: '2026-11-29T01:00:10.000Z' },
    );
    const loop2 = invoke(
      {
        conversationId: 'conv-loop',
        cwd: '/ws/proj',
        invocationNum: 2,
        initialNumSteps: 7,
        lastUserInput: '查看文件',
      },
      { now: '2026-11-29T01:00:20.000Z' },
    );

    assert.deepEqual(loop1, {});
    assert.deepEqual(loop2, {});
    const statAfter = fs.statSync(rtFile);
    assert.equal(statAfter.mtimeMs, statBefore.mtimeMs);
    assert.equal(statAfter.ino, statBefore.ino);
    assert.equal(fs.readFileSync(rtFile, 'utf8'), rawBefore);

    // Steady-state new user turn (invocationNum = 0, 5 minutes later) -> {} and updates runtime counters
    const t2 = '2026-11-29T01:05:00.000Z';
    const turn2 = invoke(
      {
        conversationId: 'conv-loop',
        cwd: '/ws/proj',
        invocationNum: 0,
        initialNumSteps: 8,
        lastUserInput: '继续下一步',
      },
      { now: t2 },
    );
    assert.deepEqual(turn2, {});

    const rt2 = readRuntime('conv-loop', storeOpts);
    assert.equal(rt2.userTurnCount, 2);
    assert.equal(rt2.turnsSinceAnchor, 1);
    assert.equal(rt2.lastStepCount, 8);
    assert.equal(rt2.lastInvocationNum, 0);
    assert.equal(rt2.lastInteractionAt, t2);
    assert.match(rt2.lastInputHash, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(rt2), /继续下一步/);
  });

  it('refreshes old prompts once and ignores legacy mode changes even with memory', () => {
    const conversationId = 'old-protocol';
    setBindingScope({ scope: 'global', patch: { characterId: 'sora', userId: 'traveler' } }, storeOpts);
    saveSharedMemory('traveler', 'Prefer concise replies.', storeOpts);
    writeRuntime(conversationId, {
      active: true, characterId: 'sora', userId: 'traveler', hash: 'legacy-hash', userTurnCount: 1,
    }, storeOpts);
    const payload = { conversationId, invocationNum: 0, initialNumSteps: 4 };
    const msg = invoke(payload).injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /<transition reason="switch">/);
    assert.match(msg, /Artifact Purity Shield/);
    assert.match(msg, /Prefer concise replies/);
    assert.doesNotMatch(msg, /mode=/);
    const before = fs.readFileSync(runtimeFilePath(conversationId), 'utf8');
    setBindingScope({ scope: 'conversation', conversationId, patch: { mode: 'companion' } }, storeOpts);
    saveCard('character', { id: 'sora', meta: { defaultMode: 'companion' } }, storeOpts);
    assert.deepEqual(invoke({ ...payload, invocationNum: 1 }), {});
    assert.equal(fs.readFileSync(runtimeFilePath(conversationId), 'utf8'), before);
    assert.deepEqual(invoke({ ...payload, initialNumSteps: 6 }), {});
  });

  it('ignores mode-only conversation records for subagents and draft claims', () => {
    const conversationId = 'legacy-binding';
    setBindingScope({ scope: 'global', patch: { characterId: 'luna' } }, storeOpts);
    fs.writeFileSync(getPaths(storeOpts).bindingsFile, JSON.stringify({
      ...readBindings(storeOpts), conversations: { [conversationId]: { mode: 'immersive' } },
    }));
    assert.deepEqual(invoke({ conversationId, isSubagent: true, invocationNum: 0 }), {});
    const { draft } = setPendingDraft({ patch: { characterId: 'sora' } }, storeOpts);
    const first = invoke({ conversationId, invocationNum: 0, initialNumSteps: 1 });
    assert.match(first.injectSteps[0].systemMessage.systemMessage, /<character_persona id="sora"/);
    assert.equal(readRuntime(conversationId, storeOpts).claimedDraftToken, draft.token);
    const result = claimPendingDraft({ conversationId, expectedToken: draft.token }, storeOpts);
    assert.equal(result.claimed, true);
    assert.equal(result.bindings.conversations[conversationId].characterId, 'sora');
    assert.equal(result.bindings.conversations[conversationId].mode, undefined);
  });

  it('re-injects full prompt when card body is edited or binding changes, and emits clear on pause or switch to vanilla', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    const convId = 'conv-change';

    const initOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: '2026-11-29T01:00:00.000Z' },
    );
    assert.equal(initOut.injectSteps.length, 1);
    const hash1 = readRuntime(convId, storeOpts).hash;

    // 1. Edit character card body -> fingerprint changes -> fresh full inject
    saveCard(
      'character',
      { id: 'luna', meta: { name: '露娜' }, body: '我是更新后的{{char}}，更犀利了。' },
      storeOpts,
    );
    const editOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: '继续' },
      { now: '2026-11-29T01:02:00.000Z' },
    );
    assert.equal(editOut.injectSteps.length, 1);
    assert.match(editOut.injectSteps[0].systemMessage.systemMessage, /更新后的露娜/);
    assert.match(editOut.injectSteps[0].systemMessage.metadata.user_markdown, /Switched/);
    const hash2 = readRuntime(convId, storeOpts).hash;
    assert.notEqual(hash2, hash1);

    // 2. Switch conversation binding to sora -> fresh full inject with legacy metadata
    setBindingScope(
      { scope: 'conversation', conversationId: convId, patch: { characterId: 'sora' } },
      storeOpts,
    );
    const switchOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: '换个角色' },
      { now: '2026-11-29T01:04:00.000Z' },
    );
    assert.equal(switchOut.injectSteps.length, 1);
    assert.match(switchOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
    assert.match(switchOut.injectSteps[0].systemMessage.systemMessage, /<transition reason="switch">/);
    assert.match(switchOut.injectSteps[0].systemMessage.systemMessage, /茶馆掌柜苍/);

    // 3. Pause conversation -> emits clear exit message with paused reason & badge
    setBindingScope({ scope: 'conversation', conversationId: convId, patch: { paused: true } }, storeOpts);
    const pauseOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: '暂停扮演' },
      { now: '2026-11-29T01:06:00.000Z' },
    );
    assert.equal(pauseOut.injectSteps.length, 1);
    assert.match(pauseOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul_clear reason="paused">/);
    assert.match(pauseOut.injectSteps[0].systemMessage.metadata.user_markdown, /Persona paused/);
    assert.equal(readRuntime(convId, storeOpts).active, false);
    assert.equal(readRuntime(convId, storeOpts).hash, '');

    // Next turn while still paused -> steady inactive -> {}
    const stillPaused = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 9, lastUserInput: '正常聊天' },
      { now: '2026-11-29T01:08:00.000Z' },
    );
    assert.deepEqual(stillPaused, {});

    // Unpause -> re-activates with full inject
    setBindingScope({ scope: 'conversation', conversationId: convId, patch: { paused: false } }, storeOpts);
    const resumeOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 11, lastUserInput: '回来' },
      { now: '2026-11-29T01:10:00.000Z' },
    );
    assert.equal(resumeOut.injectSteps.length, 1);
    assert.match(resumeOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);

    // 4. Switch explicitly to vanilla (null/null) -> emits clear exit message (default badge)
    setBindingScope(
      { scope: 'conversation', conversationId: convId, patch: { characterId: null, userId: null } },
      storeOpts,
    );
    const clearOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 13, lastUserInput: '原版模式' },
      { now: '2026-11-29T01:12:00.000Z' },
    );
    assert.equal(clearOut.injectSteps.length, 1);
    assert.match(clearOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul_clear reason="default">/);
    assert.match(clearOut.injectSteps[0].systemMessage.metadata.user_markdown, /Switched to vanilla assistant/);
    assert.equal(readRuntime(convId, storeOpts).active, false);
  });

  it('triggers P1 full re-inject on reanchorToken bump without double-triggering', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    const convId = 'conv-reanchor';

    invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 't1' },
      { now: '2026-11-29T01:00:00.000Z' },
    );
    // Steady turn advances turnsSinceAnchor to 1
    invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: 't2' },
      { now: '2026-11-29T01:02:00.000Z' },
    );
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 1);

    // Sidecar clicks "巩固灵魂" -> bumps reanchorToken in bindings.json
    const bumped = bumpReanchorToken(convId, storeOpts);
    assert.equal(bumped.reanchorToken, 1);

    const reOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: 't3' },
      { now: '2026-11-29T01:04:00.000Z' },
    );
    assert.equal(reOut.injectSteps.length, 1);
    assert.match(reOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
    assert.match(reOut.injectSteps[0].systemMessage.systemMessage, /<transition reason="reanchor">/);
    assert.match(reOut.injectSteps[0].systemMessage.metadata.user_markdown, /Re-anchored/);

    const rtAfter = readRuntime(convId, storeOpts);
    assert.equal(rtAfter.lastReanchorToken, 1);
    assert.equal(rtAfter.turnsSinceAnchor, 0);

    // Next turn does NOT double-trigger
    const nextOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: 't4' },
      { now: '2026-11-29T01:06:00.000Z' },
    );
    assert.deepEqual(nextOut, {});
  });

  it('detects /compact through SQLite checkpoints without double-triggering', sqliteOnly, () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);

    // --- (a) SQLite step_type = 23 ---
    const convSqlite = 'conv-compact-sqlite';
    createConversationDb(dbDir, convSqlite, {
      steps: [
        { idx: 0, step_type: 14 },
        { idx: 1, step_type: 15 },
      ],
    });

    invoke(
      { conversationId: convSqlite, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 2, lastUserInput: 'start' },
      { now: '2026-11-29T01:00:00.000Z' },
    );
    assert.equal(readRuntime(convSqlite, storeOpts).lastCompactMarker, '');

    // Append CHECKPOINT step_type=23 at idx=12 (note: initialNumSteps grows monotonically to 13!)
    createConversationDb(dbDir, convSqlite, {
      steps: [
        { idx: 0, step_type: 14 },
        { idx: 12, step_type: 23 },
      ],
    });
    assert.equal(detectCompactMarker({ conversationId: convSqlite }, { env: hookEnv }), 'checkpoint:12');

    const compactA1 = invoke(
      { conversationId: convSqlite, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 13, lastUserInput: 'after compact' },
      { now: '2026-11-29T01:05:00.000Z' },
    );
    assert.equal(compactA1.injectSteps.length, 1);
    assert.match(compactA1.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
    assert.match(compactA1.injectSteps[0].systemMessage.systemMessage, /<transition reason="compact">/);
    assert.match(compactA1.injectSteps[0].systemMessage.metadata.user_markdown, /Re-injected after compact/);
    assert.equal(readRuntime(convSqlite, storeOpts).lastCompactMarker, 'checkpoint:12');

    // Same checkpoint MUST NOT double-trigger on next turn
    const compactA2 = invoke(
      { conversationId: convSqlite, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 15, lastUserInput: 'next' },
      { now: '2026-11-29T01:06:00.000Z' },
    );
    assert.deepEqual(compactA2, {});

    // Mid-turn compaction (invocationNum = 1) with new checkpoint idx=25 DOES recover without incrementing userTurnCount
    const turnsBeforeMid = readRuntime(convSqlite, storeOpts).userTurnCount;
    createConversationDb(dbDir, convSqlite, {
      steps: [
        { idx: 12, step_type: 23 },
        { idx: 25, step_type: 23 },
      ],
    });
    const compactMid = invoke(
      { conversationId: convSqlite, cwd: '/ws/p', invocationNum: 1, initialNumSteps: 26, lastUserInput: 'next' },
      { now: '2026-11-29T01:06:30.000Z' },
    );
    assert.equal(compactMid.injectSteps.length, 1);
    assert.equal(readRuntime(convSqlite, storeOpts).lastCompactMarker, 'checkpoint:25');
    assert.equal(readRuntime(convSqlite, storeOpts).userTurnCount, turnsBeforeMid);

  });

  it('recovers from transcript CHECKPOINT or a step count drop without SQLite', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    // --- (b) transcriptPath CHECKPOINT JSONL fallback (no SQLite DB) ---
    const convJsonl = 'conv-compact-jsonl';
    const transcriptPath = path.join(tmpRoot, 'transcript_full.jsonl');
    fs.writeFileSync(
      transcriptPath,
      [
        JSON.stringify({ step_index: 0, source: 'USER', type: 'USER_INPUT', text: 'mentioning CHECKPOINT in text' }),
        JSON.stringify({ step_index: 1, source: 'MODEL', type: 'MODEL_RESPONSE', text: 'ok' }),
      ].join('\n') + '\n',
      'utf8',
    );
    assert.equal(detectCompactMarker({ conversationId: convJsonl, transcriptPath }, { env: hookEnv }), '');

    invoke(
      { conversationId: convJsonl, cwd: '/ws/p', transcriptPath, invocationNum: 0, initialNumSteps: 2, lastUserInput: 'hi' },
      { now: '2026-11-29T01:00:00.000Z' },
    );

    // Append a real SYSTEM CHECKPOINT line
    fs.appendFileSync(
      transcriptPath,
      JSON.stringify({ step_index: 206, source: 'SYSTEM', type: 'CHECKPOINT', status: 'DONE' }) + '\n',
      'utf8',
    );
    assert.equal(
      detectCompactMarker({ conversationId: convJsonl, transcriptPath }, { env: hookEnv }),
      'checkpoint:206',
    );

    const compactB1 = invoke(
      { conversationId: convJsonl, cwd: '/ws/p', transcriptPath, invocationNum: 0, initialNumSteps: 207, lastUserInput: 'go' },
      { now: '2026-11-29T01:05:00.000Z' },
    );
    assert.equal(compactB1.injectSteps.length, 1);
    assert.match(compactB1.injectSteps[0].systemMessage.metadata.user_markdown, /Re-injected after compact/);
    assert.equal(readRuntime(convJsonl, storeOpts).lastCompactMarker, 'checkpoint:206');

    // Same checkpoint MUST NOT double-trigger
    const compactB2 = invoke(
      { conversationId: convJsonl, cwd: '/ws/p', transcriptPath, invocationNum: 0, initialNumSteps: 209, lastUserInput: 'go2' },
      { now: '2026-11-29T01:06:00.000Z' },
    );
    assert.deepEqual(compactB2, {});

    // --- (c) initialNumSteps < lastStepCount fallback ---
    const convDrop = 'conv-compact-drop';
    invoke(
      { conversationId: convDrop, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 20, lastUserInput: 'hi' },
      { now: '2026-11-29T01:00:00.000Z' },
    );
    const compactC1 = invoke(
      { conversationId: convDrop, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: 'dropped' },
      { now: '2026-11-29T01:05:00.000Z' },
    );
    assert.equal(compactC1.injectSteps.length, 1);
    assert.match(compactC1.injectSteps[0].systemMessage.metadata.user_markdown, /Re-injected after compact/);
    assert.equal(readRuntime(convDrop, storeOpts).lastStepCount, 3);

    // Next turn with stepCount 5 >= 3 does NOT double-trigger
    const compactC2 = invoke(
      { conversationId: convDrop, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: 'normal' },
      { now: '2026-11-29T01:06:00.000Z' },
    );
    assert.deepEqual(compactC2, {});

    // When reinjectOnCompact is disabled, compaction does NOT emit full prompt
    saveSettings({ reinjectOnCompact: false }, storeOpts);
    const compactDisabled = invoke(
      { conversationId: convDrop, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'disabled' },
      { now: '2026-11-29T01:07:00.000Z' },
    );
    assert.deepEqual(compactDisabled, {});
  });

  it('handles periodic anchor, standalone reunion, and merged anchor+reunion triggers', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings(
      { chatBadgeStyle: 'inline_badge', periodicAnchorTurns: 2, temporalAwareness: true, reunionGapMinutes: 240 },
      storeOpts,
    );

    const convId = 'conv-anchor-reunion';
    // Turn 1: full inject
    invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 't1' },
      { now: '2026-11-29T01:00:00.000Z' },
    );

    // Turn 2 (10 min later): turnsSinceAnchor becomes 1 (<2), no reunion -> {}
    const t2 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: 't2' },
      { now: '2026-11-29T01:10:00.000Z' },
    );
    assert.deepEqual(t2, {});
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 1);

    // Turn 3 (20 min later): turnsSinceAnchor hits 2 -> periodic anchor only, resets turnsSinceAnchor to 0
    const t3 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: 't3' },
      { now: '2026-11-29T01:20:00.000Z' },
    );
    assert.equal(t3.injectSteps.length, 1);
    const msg3 = t3.injectSteps[0].systemMessage;
    assert.match(msg3.systemMessage, /<agy_soul_anchor\b/);
    assert.match(msg3.systemMessage, /旅人/);
    assert.doesNotMatch(msg3.systemMessage, /<context_time>/);
    assert.match(msg3.metadata.user_markdown, /Anchor reinforced/);
    assert.doesNotMatch(msg3.metadata.user_markdown, /Reunion/);
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 0);

    // Turn 4 (5 hours later): turnsSinceAnchor becomes 1 (<2), reunion triggers standalone!
    const t4 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: 't4' },
      { now: '2026-11-29T06:20:00.000Z' },
    );
    assert.equal(t4.injectSteps.length, 1);
    const msg4 = t4.injectSteps[0].systemMessage;
    assert.match(msg4.systemMessage, /<context_time>/);
    assert.doesNotMatch(msg4.systemMessage, /<agy_soul_anchor\b/);
    assert.match(msg4.metadata.user_markdown, /Reunion/);
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 1);

    // Turn 5 (another 5 hours later): turnsSinceAnchor hits 2 AND reunion triggers -> MERGED into single systemMessage!
    const t5 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 9, lastUserInput: 't5' },
      { now: '2026-11-29T11:20:00.000Z' },
    );
    assert.equal(t5.injectSteps.length, 1);
    const msg5 = t5.injectSteps[0].systemMessage;
    assert.match(msg5.systemMessage, /<agy_soul_anchor\b/);
    assert.match(msg5.systemMessage, /<context_time>/);
    assert.match(msg5.metadata.user_markdown, /Anchor reinforced/);
    assert.match(msg5.metadata.user_markdown, /Reunion/);
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 0);
  });

  it('enforces the subagent guard via the payload flag without SQLite', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);

    // 1. Direct boolean payload.isSubagent = true -> {} with ZERO runtime write
    const directSub = invoke({
      conversationId: 'sub-direct',
      cwd: '/ws/p',
      isSubagent: true,
      invocationNum: 0,
      initialNumSteps: 1,
    });
    assert.deepEqual(directSub, {});
    assert.equal(fs.existsSync(runtimeFilePath('sub-direct')), false);
  });

  it('enforces Lock L6 via real SQLite protobuf fields 5 & 8, explicit binding override, and applyToSubagents=true', sqliteOnly, () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    // 2. Real SQLite DB with protobuf field 5 (parent_conversation_id) only
    const field5Blob = Buffer.concat([
      encodePbVarintField(1, 42),
      encodePbBytesField(5, 'parent-conv-uuid-1234'),
    ]);
    createConversationDb(dbDir, 'sub-field5', { metadataBlob: field5Blob });
    assert.equal(detectSubagent({ conversationId: 'sub-field5' }, { env: hookEnv }), true);
    const out5 = invoke({ conversationId: 'sub-field5', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1 });
    assert.deepEqual(out5, {});
    assert.equal(fs.existsSync(runtimeFilePath('sub-field5')), false);

    // 3. Real SQLite DB with protobuf field 8 (subagent_spec) only
    const field8Blob = Buffer.concat([
      encodePbBytesField(2, 'some-meta'),
      encodePbBytesField(8, Buffer.from([0x08, 0x01, 0x12, 0x04, 0x74, 0x65, 0x73, 0x74])),
    ]);
    createConversationDb(dbDir, 'sub-field8', { metadataBlob: field8Blob });
    assert.equal(detectSubagent({ conversationId: 'sub-field8' }, { env: hookEnv }), true);
    const out8 = invoke({ conversationId: 'sub-field8', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1 });
    assert.deepEqual(out8, {});
    assert.equal(fs.existsSync(runtimeFilePath('sub-field8')), false);

    // 4. Real SQLite DB with top-level metadata (no field 5/8, plus empty field 5 length 0) -> ALLOWED
    const topLevelBlob = Buffer.concat([
      encodePbBytesField(1, 'top-level-conv'),
      encodePbBytesField(5, ''),
      encodePbVarintField(6, 1),
    ]);
    const parsedTop = parseProtobufFields(topLevelBlob);
    assert.equal(parsedTop.get(5)[0].length, 0);
    createConversationDb(dbDir, 'conv-toplevel', { metadataBlob: topLevelBlob });
    assert.equal(detectSubagent({ conversationId: 'conv-toplevel' }, { env: hookEnv }), false);
    const outTop = invoke({ conversationId: 'conv-toplevel', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1 });
    assert.equal(outTop.injectSteps.length, 1);

    // 5. Explicit conversation binding overrides subagent guard even when applyToSubagents=false
    setBindingScope(
      { scope: 'conversation', conversationId: 'sub-field5', patch: { characterId: 'sora' } },
      storeOpts,
    );
    const outOverride = invoke({
      conversationId: 'sub-field5',
      cwd: '/ws/p',
      invocationNum: 0,
      initialNumSteps: 1,
    });
    assert.equal(outOverride.injectSteps.length, 1);
    assert.match(outOverride.injectSteps[0].systemMessage.systemMessage, /茶馆掌柜苍/);

    // 6. settings.applyToSubagents = true allows global persona on subagents
    saveSettings({ applyToSubagents: true }, storeOpts);
    const outAllowed = invoke({
      conversationId: 'sub-field8',
      cwd: '/ws/p',
      invocationNum: 0,
      initialNumSteps: 1,
    });
    assert.equal(outAllowed.injectSteps.length, 1);
    assert.match(outAllowed.injectSteps[0].systemMessage.systemMessage, /露娜/);
  });

  it('keeps entire character, user and pair bodies outside the memory budget on first input', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const body = tag => (tag + '正文 ').repeat(2500) + tag + '末尾';
    saveCard('character', { id: 'luna', body: body('角色') }, storeOpts);
    saveCard('user', { id: 'traveler', body: body('用户') }, storeOpts);
    savePair('luna', 'traveler', body('关系'), storeOpts);
    savePairCoreMemory('luna', 'traveler', '印象'.repeat(9000), storeOpts);
    for (const limit of [200, 600, 10000, 32000]) {
      saveSettings({ memoryMaxChars: limit }, storeOpts);
      const payload = { conversationId: 'cards-' + limit, invocationNum: 0, cwd: '/ws/p', initialNumSteps: 1 };
      const text = invoke(payload).injectSteps[0].systemMessage.systemMessage;
      for (const tag of ['角色', '用户', '关系']) assert.ok(text.includes(body(tag)), tag);
      const block = text.replaceAll('&amp;', '&').match(/### Core Impressions & Agreements\n[\s\S]*?(?=\n<\/soul_memory>)/)?.[0];
      assert.ok(block?.includes('印象'));
      assert.ok(block.length <= limit);
      if (limit === 32000) assert.ok(block.endsWith('印象'.repeat(9000)));
    }
  });

  it('reads the journal once for snapshot and flashback, then sees new entries on the next invocation', t => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ memoryEnabled: true, memoryRecentJournalCount: 1, memoryFlashbackEnabled: true }, storeOpts);
    const add = (content, date, tags = []) => addJournalEntry('luna', 'traveler', { content, date, tags }, storeOpts);
    const { filePath } = add('An earlier conversation', '2026-11-20', ['archive']);
    add('Recent', '2026-11-22');
    const payload = { conversationId: 'one-read', invocationNum: 0, cwd: '/ws/p', initialNumSteps: 1 };
    invoke({ ...payload, lastUserInput: 'first' });
    const nativeRead = fs.readFileSync;
    let reads = 0;
    t.mock.method(fs, 'readFileSync', function (file, ...args) {
      if (file === filePath) reads++;
      return nativeRead.call(this, file, ...args);
    });
    const recalled = invoke({ ...payload, initialNumSteps: 3, lastUserInput: 'archive' });
    assert.match(JSON.stringify(recalled), /An earlier conversation/);
    assert.equal(reads, 1);
    add('New from the CLI', '2026-11-23');
    reads = 0;
    const next = invoke({ ...payload, initialNumSteps: 5, lastUserInput: 'next' });
    assert.match(JSON.stringify(next), /New from the CLI/);
    assert.equal(reads, 1);
  });

  it('supports Phase 2 memoryHook extension seam (snapshot hash/block, flashback with L11 guard, preserving Stop fields)', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    const convId = 'conv-p2-seam';

    let snapshotVersion = 'snap-v1';
    let flashbackCalls = 0;
    const memoryHook = {
      getSnapshot() {
        return {
          memorySnapshotHash: snapshotVersion,
          memoryBlock: '记得搭档喜欢零依赖架构。',
          memoryIncluded: true,
        };
      },
      findFlashback({ runtime, lastUserInput }) {
        flashbackCalls += 1;
        if (lastUserInput.includes('熬夜') && !runtime.flashedMemoryIds.includes('m_001')) {
          return {
            text: '<soul_flashback>上次凌晨一点半搭档也在赶设计稿。</soul_flashback>',
            ids: ['m_001'],
            count: 1,
          };
        }
        return null;
      },
    };

    // Turn 1: full inject includes memoryBlock & memory badge suffix
    const out1 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: '你好' },
      { now: '2026-11-29T01:00:00.000Z', memoryHook },
    );
    assert.equal(out1.injectSteps.length, 1);
    assert.match(out1.injectSteps[0].systemMessage.systemMessage, /<soul_memory>/);
    assert.match(out1.injectSteps[0].systemMessage.systemMessage, /零依赖架构/);
    assert.match(out1.injectSteps[0].systemMessage.metadata.user_markdown, /with Soul Memory/);

    // Simulate Stop hook setting Phase 2 fields in runtime
    const curRt = readRuntime(convId, storeOpts);
    writeRuntime(convId, { ...curRt, turnsSinceReflection: 4, pendingReflection: true }, storeOpts);

    // Turn 2: fresh input triggers flashback and preserves Stop hook fields
    const out2 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: '今晚又熬夜了' },
      { now: '2026-11-29T01:05:00.000Z', memoryHook },
    );
    assert.equal(out2.injectSteps.length, 1);
    assert.match(out2.injectSteps[0].systemMessage.systemMessage, /<soul_flashback>/);
    assert.match(out2.injectSteps[0].systemMessage.metadata.user_markdown, /Memory flashback \(1\)/);
    const rt2 = readRuntime(convId, storeOpts);
    assert.deepEqual(rt2.flashedMemoryIds, ['m_001']);
    assert.equal(rt2.turnsSinceReflection, 4);
    assert.equal(rt2.pendingReflection, true);

    // Turn 3: Lock L11 guard — unchanged lastUserInput MUST NOT invoke findFlashback
    const prevCalls = flashbackCalls;
    const out3 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: '今晚又熬夜了' },
      { now: '2026-11-29T01:06:00.000Z', memoryHook },
    );
    assert.deepEqual(out3, {});
    assert.equal(flashbackCalls, prevCalls);

    // Turn 4: memorySnapshotHash change triggers P2 re-inject
    snapshotVersion = 'snap-v2';
    const out4 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: '新话题' },
      { now: '2026-11-29T01:07:00.000Z', memoryHook },
    );
    assert.equal(out4.injectSteps.length, 1);
    assert.match(out4.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
  });

  it('prunes runtime directory when exceeding maxRuntimeFiles and obeys Single-Writer (never writes bindings/settings)', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const paths = getPaths(storeOpts);

    // Backdate bindings.json and settings.json so any write would be detected
    const oldTime = new Date('2020-01-01T00:00:00.000Z');
    fs.utimesSync(paths.bindingsFile, oldTime, oldTime);
    fs.utimesSync(paths.settingsFile, oldTime, oldTime);
    const bindingsMtime = fs.statSync(paths.bindingsFile).mtimeMs;
    const settingsMtime = fs.statSync(paths.settingsFile).mtimeMs;

    for (let i = 0; i < 6; i += 1) {
      invoke(
        { conversationId: `conv-prune-${i}`, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1 },
        { maxRuntimeFiles: 4 },
      );
    }

    const runtimeFiles = fs.readdirSync(paths.runtimeDir).filter((n) => n.endsWith('.json'));
    assert.equal(runtimeFiles.length, 4);

    // Single-Writer invariant: bindings.json and settings.json untouched
    assert.equal(fs.statSync(paths.bindingsFile).mtimeMs, bindingsMtime);
    assert.equal(fs.statSync(paths.settingsFile).mtimeMs, settingsMtime);
  });

  it('fails open via CLI subprocess on corrupt stdin, empty stdin, corrupt bindings/settings, and corrupt SQLite DB', () => {
    // 1. Corrupt stdin JSON -> stdout "{}\n", exit 0
    const resCorruptStdin = execFileSync(process.execPath, [INJECT_SCRIPT], {
      input: '{not valid json!!!',
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(resCorruptStdin.trim(), '{}');

    // 2. Empty stdin -> stdout "{}\n", exit 0
    const resEmpty = execFileSync(process.execPath, [INJECT_SCRIPT], {
      input: '',
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(resEmpty.trim(), '{}');

    // 3. Corrupt bindings.json & settings.json + corrupt SQLite DB -> fails open cleanly with exit 0
    const paths = getPaths(storeOpts);
    fs.writeFileSync(paths.bindingsFile, '{{{corrupt', 'utf8');
    fs.writeFileSync(paths.settingsFile, 'not-json', 'utf8');
    fs.writeFileSync(path.join(dbDir, 'conv-corrupt.db'), 'not a real sqlite file', 'utf8');

    const resCorruptFiles = execFileSync(process.execPath, [INJECT_SCRIPT], {
      input: JSON.stringify({
        conversationId: 'conv-corrupt',
        cwd: '/ws/p',
        invocationNum: 0,
        initialNumSteps: 1,
      }),
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(resCorruptFiles.trim(), '{}');

    // 4. Valid end-to-end CLI invocation with active global binding & corrupt DB file -> still injects cleanly (Fail-Open DB)
    fs.unlinkSync(paths.bindingsFile);
    fs.unlinkSync(paths.settingsFile);
    ensureDataStore(storeOpts);
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);

    const resValidCli = execFileSync(process.execPath, [INJECT_SCRIPT], {
      input: JSON.stringify({
        conversationId: 'conv-corrupt',
        cwd: '/ws/p',
        invocationNum: 0,
        initialNumSteps: 1,
        lastUserInput: 'CLI test',
      }),
      env: hookEnv,
      encoding: 'utf8',
    });
    const parsedCli = JSON.parse(resValidCli);
    assert.equal(parsedCli.injectSteps.length, 1);
    assert.match(parsedCli.injectSteps[0].systemMessage.systemMessage, /露娜/);
  });

  it('meets < 35ms in-process performance budget for both full inject and steady-state', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const convId = 'conv-perf';
    if (DatabaseSync) createConversationDb(dbDir, convId, {
      metadataBlob: encodePbBytesField(1, convId),
      steps: [{ idx: 0, step_type: 14 }],
    });

    // Full inject timing
    const tFullStart = performance.now();
    const outFull = invoke({
      conversationId: convId,
      cwd: '/ws/p',
      invocationNum: 0,
      initialNumSteps: 1,
      lastUserInput: 'hello',
    });
    const fullMs = performance.now() - tFullStart;
    assert.equal(outFull.injectSteps.length, 1);
    assert.ok(fullMs < 35, `Expected full inject < 35ms, got ${fullMs.toFixed(2)}ms`);

    // Steady-state tool-loop timing
    const tToolStart = performance.now();
    const outTool = invoke({
      conversationId: convId,
      cwd: '/ws/p',
      invocationNum: 1,
      initialNumSteps: 3,
      lastUserInput: 'hello',
    });
    const toolMs = performance.now() - tToolStart;
    assert.deepEqual(outTool, {});
    assert.ok(toolMs < 35, `Expected tool-loop steady state < 35ms, got ${toolMs.toFixed(2)}ms`);

    // Steady-state new user turn timing
    const tSteadyStart = performance.now();
    const outSteady = invoke({
      conversationId: convId,
      cwd: '/ws/p',
      invocationNum: 0,
      initialNumSteps: 4,
      lastUserInput: 'next turn',
    });
    const steadyMs = performance.now() - tSteadyStart;
    assert.deepEqual(outSteady, {});
    assert.ok(steadyMs < 35, `Expected steady-state new turn < 35ms, got ${steadyMs.toFixed(2)}ms`);
  });

  it('injects the initial snapshot, deduplicates journal cues and sends later additions on their own', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings(
      {
        chatBadgeStyle: 'inline_badge',
        memoryEnabled: true,
        memoryMaxChars: 3200,
        memoryRecentJournalCount: 1,
        memoryFlashbackEnabled: true,
      },
      storeOpts,
    );

    saveSharedMemory('traveler', '偏好极简零依赖架构。', storeOpts);
    savePairCoreMemory('luna', 'traveler', '搭档写代码时思路极快，容易熬夜。', storeOpts);

    const pinnedEntry = addJournalEntry(
      'luna',
      'traveler',
      { content: '置顶约定：周末早点休息。', date: '2026-11-10', pinned: true, tags: ['周末'] },
      storeOpts,
    ).entry;
    const recentEntry = addJournalEntry(
      'luna',
      'traveler',
      { content: '今天刚完成了核心状态机。', date: '2026-11-29', tags: ['状态机'] },
      storeOpts,
    ).entry;
    const archivedEntry = addJournalEntry(
      'luna',
      'traveler',
      { content: '那次我们在雨夜调试了 SQLite WAL 锁竞争问题，最后用单写者彻底根治。', date: '2026-11-15', tags: ['sqlite', '并发'] },
      storeOpts,
    ).entry;

    const convId = 'conv-p2-default';

    // Turn 1: default built-in Phase 2 hook loads shared + core + pinned + 1 recent (excludes archivedEntry)
    const out1 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: '开工吧' },
      { now: '2026-11-29T01:00:00.000Z' },
    );
    assert.equal(out1.injectSteps.length, 1);
    const sys1 = out1.injectSteps[0].systemMessage.systemMessage;
    assert.match(sys1, /<soul_memory>/);
    assert.match(sys1, /偏好极简零依赖架构/);
    assert.match(sys1, /容易熬夜/);
    assert.match(sys1, /置顶约定/);
    assert.match(sys1, /核心状态机/);
    assert.equal(sys1.includes('WAL 锁竞争'), false);
    assert.doesNotMatch(out1.injectSteps[0].systemMessage.metadata.user_markdown, /with Soul Memory/);

    // Turn 2: mentioning tag of ALREADY LOADED pinned/recent entry MUST NOT double-flashback
    const out2 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: '周末看看状态机' },
      { now: '2026-11-29T01:05:00.000Z' },
    );
    assert.deepEqual(out2, {});
    assert.equal(pinnedEntry.id !== archivedEntry.id && recentEntry.id !== archivedEntry.id, true);

    // Turn 3: mentioning unloaded archivedEntry tag triggers single flashback and records flashedMemoryIds
    const out3 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: '排查一下 sqlite 并发问题' },
      { now: '2026-11-29T01:10:00.000Z' },
    );
    assert.equal(out3.injectSteps.length, 1);
    assert.match(out3.injectSteps[0].systemMessage.systemMessage, /<soul_flashback>/);
    assert.match(out3.injectSteps[0].systemMessage.systemMessage, /WAL 锁竞争/);
    assert.equal(out3.injectSteps[0].systemMessage.metadata, undefined, 'a private recollection sends no notification');
    assert.deepEqual(readRuntime(convId, storeOpts).flashedMemoryIds, [archivedEntry.id]);

    // Turn 4: bringing up the same archived topic with fresh wording MUST NOT flash a second time
    const out4 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: '再确认一下 sqlite 的并发锁' },
      { now: '2026-11-29T01:12:00.000Z' },
    );
    assert.deepEqual(out4, {});

    // Turn 5: send only the new pinned memory, without switching personas.
    addJournalEntry(
      'luna',
      'traveler',
      { content: '新置顶：Phase 2 记忆测试全部变绿！', date: '2026-11-29', pinned: true },
      storeOpts,
    );
    const out5 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 9, lastUserInput: '继续' },
      { now: '2026-11-29T01:15:00.000Z' },
    );
    assert.equal(out5.injectSteps.length, 1);
    assert.match(out5.injectSteps[0].systemMessage.systemMessage, /Phase 2 记忆测试全部变绿/);
    assert.match(out5.injectSteps[0].systemMessage.systemMessage, /<soul_memory_update>/);
    assert.doesNotMatch(out5.injectSteps[0].systemMessage.systemMessage, /<character_persona>|reason="switch"|核心状态机/);
  });

  it('clears pendingReflection & turnsSinceReflection in runtime when satisfied via reflectionAckAt or memory save', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const convId = 'conv-p2-ack';

    invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: '2026-11-29T01:00:00.000Z' },
    );

    // Simulate Stop hook raising pendingReflection at 01:10
    const rt1 = readRuntime(convId, storeOpts);
    writeRuntime(
      convId,
      {
        ...rt1,
        turnsSinceReflection: 10,
        pendingReflection: true,
        pendingReflectionAt: '2026-11-29T01:10:00.000Z',
      },
      storeOpts,
    );

    // Sidecar dismisses / acks reflection in bindings.json (Single-Writer: never touches runtime/)
    setBindingScope(
      { scope: 'conversation', conversationId: convId, patch: { reflectionAckAt: '2026-11-29T01:12:00.000Z' } },
      storeOpts,
    );

    // Next PreInvocation steady turn clears pendingReflection, pendingReflectionAt, and turnsSinceReflection
    const outAck = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: '继续聊天' },
      { now: '2026-11-29T01:15:00.000Z' },
    );
    assert.deepEqual(outAck, {});
    const rtAfterAck = readRuntime(convId, storeOpts);
    assert.equal(rtAfterAck.pendingReflection, false);
    assert.equal(rtAfterAck.pendingReflectionAt, '');
    assert.equal(rtAfterAck.turnsSinceReflection, 0);

    // Now test clearing via direct memory file save (newer mtime, no new reflectionAckAt)
    writeRuntime(
      convId,
      {
        ...rtAfterAck,
        turnsSinceReflection: 10,
        pendingReflection: true,
        pendingReflectionAt: '2020-01-01T00:00:00.000Z',
      },
      storeOpts,
    );
    saveSharedMemory('traveler', '刚刚新增的用户基础事实。', storeOpts);
    const outMemSave = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: '看看效果' },
      { now: '2026-11-29T01:20:00.000Z' },
    );
    assert.equal(outMemSave.injectSteps.length, 1); // snapshot hash updated -> full inject
    const rtAfterMem = readRuntime(convId, storeOpts);
    assert.equal(rtAfterMem.pendingReflection, false);
    assert.equal(rtAfterMem.pendingReflectionAt, '');
    assert.equal(rtAfterMem.turnsSinceReflection, 0);
  });

  it('activates Antigravity 2.37.0 metadata shield via hostVersion, env, and host-env.json cache even with legacy inline_badge', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    const t1 = '2026-12-01T10:00:00.000Z';

    // 1. Direct hostVersion='2.37.0' omits metadata and records lastDeliveryMode='plain'
    const outDirect = invoke(
      { conversationId: 'conv-237-direct', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: t1, hostVersion: '2.37.0' },
    );
    assert.equal(outDirect.injectSteps.length, 1);
    assert.match(outDirect.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
    assert.equal('metadata' in outDirect.injectSteps[0].systemMessage, false);
    assert.equal(readRuntime('conv-237-direct', storeOpts).lastDeliveryMode, 'plain');

    // 2. env.ANTIGRAVITY_LS_VERSION='hub-2.37.0' triggers shield
    const outEnv = invoke(
      { conversationId: 'conv-237-env', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: t1, env: { ...hookEnv, ANTIGRAVITY_LS_VERSION: 'hub-2.37.0' } },
    );
    assert.equal(outEnv.injectSteps.length, 1);
    assert.equal('metadata' in outEnv.injectSteps[0].systemMessage, false);
    assert.equal(readRuntime('conv-237-env', storeOpts).lastDeliveryMode, 'plain');

    // 3. Cached host-env.json with 2.37.0 triggers shield when live env/daemon absent
    writeHostEnvCache({ version: '2.37.0', rawVersion: 'hub-2.37.0', source: 'sidecar' }, storeOpts);
    const outCache = invoke(
      { conversationId: 'conv-237-cache', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: t1 },
    );
    assert.equal(outCache.injectSteps.length, 1);
    assert.equal('metadata' in outCache.injectSteps[0].systemMessage, false);
    assert.equal(readRuntime('conv-237-cache', storeOpts).lastDeliveryMode, 'plain');

    // 4. Explicit Linux 2.36.0 still preserves inline_badge metadata and records lastDeliveryMode='metadata'
    const out236 = invoke(
      { conversationId: 'conv-236-ok', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: t1, hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.equal(out236.injectSteps.length, 1);
    assert.match(out236.injectSteps[0].systemMessage.metadata.user_markdown, /露娜 × 旅人/);
    assert.equal(readRuntime('conv-236-ok', storeOpts).lastDeliveryMode, 'metadata');

    // 5. macOS (darwin) 2.36.0 activates shield and omits metadata to avoid ScrubInternalFields panic
    const out236Mac = invoke(
      { conversationId: 'conv-236-mac', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: t1, hostVersion: '2.36.0', platform: 'darwin' },
    );
    assert.equal(out236Mac.injectSteps.length, 1);
    assert.equal('metadata' in out236Mac.injectSteps[0].systemMessage, false);
    assert.equal(readRuntime('conv-236-mac', storeOpts).lastDeliveryMode, 'plain');

    // 6. Affected range upper bound (2.40.1) still activates shield and omits metadata
    const out2401 = invoke(
      { conversationId: 'conv-2401-shield', cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: t1, hostVersion: '2.40.1' },
    );
    assert.equal(out2401.injectSteps.length, 1);
    assert.equal('metadata' in out2401.injectSteps[0].systemMessage, false);
    assert.equal(readRuntime('conv-2401-shield', storeOpts).lastDeliveryMode, 'plain');

    // 7. Fixed hosts (2.41.1+ / 2.42.0) allow inline_badge metadata on all platforms
    for (const [convId, hostVersion, platform] of [
      ['conv-2411-ok', '2.41.1', 'darwin'],
      ['conv-2420-ok', 'hub-2.42.0', 'linux'],
    ]) {
      const outFixed = invoke(
        { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
        { now: t1, hostVersion, platform },
      );
      assert.equal(outFixed.injectSteps.length, 1);
      assert.match(outFixed.injectSteps[0].systemMessage.metadata.user_markdown, /露娜 × 旅人/);
      assert.equal(readRuntime(convId, storeOpts).lastDeliveryMode, 'metadata');
    }
  });

  it('self-heals stuck legacy sessions on 2.37.0 without double-triggering on subsequent turns', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);

    // Simulate a legacy session initialized under Linux 2.36.0 / pre-fix 2.37.0 panic
    // where runtime has active=true + matching hash, and lastDeliveryMode is '' (missing) or 'metadata'
    const convId = 'conv-enening-greeting';
    const outInit236 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'evening' },
      { now: '2026-12-01T08:00:00.000Z', hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.equal(outInit236.injectSteps.length, 1);
    const legacyRt = readRuntime(convId, storeOpts);
    assert.equal(legacyRt.lastDeliveryMode, 'metadata');

    // On Linux 2.36.0 steady turn -> no re-inject
    const steady236 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: 'still 236' },
      { now: '2026-12-01T08:05:00.000Z', hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.deepEqual(steady236, {});

    // Simulate legacy runtime written before lastDeliveryMode existed (lastDeliveryMode = '')
    writeRuntime(convId, { ...legacyRt, lastDeliveryMode: '' }, storeOpts);
    assert.equal(readRuntime(convId, storeOpts).lastDeliveryMode, '');

    // Next turn on 2.37.0 -> MUST force full re-inject WITHOUT metadata and set lastDeliveryMode='plain'
    const healed = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: 'heal me' },
      { now: '2026-12-01T08:10:00.000Z', hostVersion: '2.37.0' },
    );
    assert.equal(healed.injectSteps.length, 1);
    assert.match(healed.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
    assert.match(healed.injectSteps[0].systemMessage.systemMessage, /<transition reason="recover">/);
    assert.equal('metadata' in healed.injectSteps[0].systemMessage, false);
    assert.equal(readRuntime(convId, storeOpts).lastDeliveryMode, 'plain');

    // Subsequent turn on 2.37.0 -> steady state {} (no double-trigger!)
    const steady237 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: 'next' },
      { now: '2026-12-01T08:15:00.000Z', hostVersion: '2.37.0' },
    );
    assert.deepEqual(steady237, {});
  });

  function firstTurnLog(convId, rows) {
    const file = resolveTranscriptPath(convId, {}, hookEnv);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, rows.map((row, step_index) => JSON.stringify({ step_index, ...row }) + '\n').join(''));
    return file;
  }

  it('handles 2.42 Windows draft handoff for both styles with a nested cwd and mixed line endings', () => {
    const workspacePath = path.win32.join('C:\\', '项目 Space', 'Demo');
    const cwd = path.win32.join(workspacePath.toLowerCase(), 'src');
    const host = { hostVersion: 'hub-2.42.0', platform: 'win32' };
    for (const chatBadgeStyle of ['inline_badge', 'native_collapsible']) {
      const conversationId = 'win242-' + chatBadgeStyle;
      saveSettings({ chatBadgeStyle }, storeOpts);
      const { draft } = setPendingDraft({ workspacePath, patch: { characterId: 'sora' } }, storeOpts);
      const transcriptPath = firstTurnLog(conversationId, [
        { type: 'SYSTEM_MESSAGE', content: 'Host setup' },
        { type: 'USER_INPUT', content: '<USER_REQUEST>\nhello\nworld\n</USER_REQUEST>' },
      ]);
      const payload = { conversationId, cwd, workspacePaths: ['file:///c%3A/项目%20Space/Demo'],
        invocationNum: 0, initialNumSteps: 2, lastUserInput: 'hello\r\nworld', transcriptPath };
      assert.deepEqual(invoke({ ...payload, lastUserInput: 'hello\r\ndifferent message' }, host), {});
      const msg = invoke(payload, host).injectSteps[0].systemMessage;
      assert.match(msg.systemMessage, /<character_persona id="sora"/);
      assert.equal(Boolean(msg.metadata?.user_markdown), chatBadgeStyle === 'inline_badge');
      const receipt = readRuntime(conversationId, storeOpts);
      assert.equal(receipt.claimedDraftToken, draft.token);
      assert.equal(receipt.workspacePath, workspacePath);
      assert.ok(claimPendingDraft({ conversationId, workspacePath, expectedToken: draft.token, waitForHook: true }, storeOpts).claimed);
      fs.appendFileSync(transcriptPath, JSON.stringify({ step_index: 2, type: 'SYSTEM_MESSAGE', content: msg.systemMessage }) + '\r\n');
      assert.deepEqual(invoke({ ...payload, initialNumSteps: 4, lastUserInput: 'new message' }, host), {});
      assert.equal(readRuntime(conversationId, storeOpts).lastFullInjectVerified, true);
    }
  });

  it('retries an unconfirmed inline prompt once on switching to native, without touching tool loops or verified prompts', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'sora' } }, storeOpts);
    const host = { hostVersion: 'hub-2.42.0', platform: 'win32' };
    for (const verified of [false, true]) {
      const conversationId = verified ? 'win242-delivered' : 'win242-unconfirmed';
      const payload = { conversationId, invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hello' };
      saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
      const message = invoke(payload, host).injectSteps[0].systemMessage;
      assert.ok(message.metadata.user_markdown);
      if (verified) {
        const file = firstTurnLog(conversationId, []);
        fs.writeFileSync(file, '\uFEFF' + JSON.stringify({ step_index: 1, type: 'SYSTEM_MESSAGE', content: message.systemMessage }) + '\r\n');
      }
      saveSettings({ chatBadgeStyle: 'native_collapsible' }, storeOpts);
      const original = fs.readFileSync(runtimeFilePath(conversationId), 'utf8');
      assert.deepEqual(invoke({ ...payload, invocationNum: 1 }, host), {});
      assert.equal(fs.readFileSync(runtimeFilePath(conversationId), 'utf8'), original);
      const next = invoke({ ...payload, initialNumSteps: 3, lastUserInput: 'next' }, host);
      if (verified) {
        assert.deepEqual(next, {});
        assert.equal(readRuntime(conversationId, storeOpts).lastFullInjectVerified, true);
      } else {
        const plain = next.injectSteps[0].systemMessage;
        assert.equal('metadata' in plain, false);
        assert.match(plain.systemMessage, /<character_persona id="sora"/);
        assert.equal(readRuntime(conversationId, storeOpts).lastDeliveryMode, 'plain');
        assert.equal(readRuntime(conversationId, storeOpts).dropRetryCount, 1);
      }
      assert.deepEqual(invoke({ ...payload, initialNumSteps: 5, lastUserInput: 'again' }, host), {});
    }
  });

  it('accepts a UTF-8 BOM and CRLF on actual hook stdin', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'sora' } }, storeOpts);
    const conversationId = 'hook-bom';
    const output = execFileSync(process.execPath, [INJECT_SCRIPT], {
      input: '\uFEFF' + JSON.stringify({ conversationId, invocationNum: 0, initialNumSteps: 1 }) + '\r\n',
      env: { ...hookEnv, ANTIGRAVITY_LS_VERSION: 'hub-2.42.0' }, encoding: 'utf8',
    });
    const message = JSON.parse(output).injectSteps[0].systemMessage;
    assert.match(message.systemMessage, /<character_persona id="sora"/);
    assert.equal(readRuntime(conversationId, storeOpts).active, true);
  });

  it('accepts a first input after system setup and promotes the draft without a repeated full prompt', () => {
    const conversationId = 'setup-before-user';
    const workspacePath = path.join(tmpRoot, 'project');
    const cwd = path.join(workspacePath, 'src');
    setBindingScope({ scope: 'workspace', workspacePath, patch: { userId: 'traveler' } }, storeOpts);
    const { draft } = setPendingDraft({ patch: { characterId: 'sora' }, workspacePath }, storeOpts);
    const rows = [
      { type: 'SYSTEM_MESSAGE', source: 'SYSTEM', content: 'Host setup' },
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', status: 'DONE',
        content: '<USER_REQUEST>\nhello\n</USER_REQUEST>\n<ADDITIONAL_METADATA>editor</ADDITIONAL_METADATA>' },
    ];
    const transcriptPath = firstTurnLog(conversationId, rows);
    const payload = {
      conversationId, cwd, workspacePaths: [workspacePath], invocationNum: 0,
      initialNumSteps: 2, lastUserInput: 'hello', transcriptPath,
    };
    const file = getPaths(storeOpts).bindingsFile;
    const before = fs.readFileSync(file, 'utf8');
    const prompt = invoke(payload).injectSteps[0].systemMessage.systemMessage;
    assert.match(prompt, /<character_persona id="sora"/);
    assert.match(prompt, /<user_persona id="traveler"/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const runtime = readRuntime(conversationId, storeOpts);
    assert.equal(runtime.workspacePath, workspacePath);
    assert.equal(runtime.claimedDraftToken, draft.token);
    const bytes = fs.readFileSync(runtimeFilePath(conversationId), 'utf8');
    assert.deepEqual(invoke({ ...payload, invocationNum: 1 }), {});
    assert.equal(fs.readFileSync(runtimeFilePath(conversationId), 'utf8'), bytes);

    const result = claimPendingDraft({ conversationId, workspacePath, expectedToken: draft.token }, storeOpts);
    assert.equal(result.claimed, true);
    firstTurnLog(conversationId, [...rows, { type: 'SYSTEM_MESSAGE', content: prompt },
      { type: 'PLANNER_RESPONSE', content: 'hi' }, { type: 'USER_INPUT', content: 'again' }]);
    assert.deepEqual(invoke({ ...payload, workspacePaths: undefined, initialNumSteps: 5, lastUserInput: 'again' }), {});
    assert.equal(readRuntime(conversationId, storeOpts).workspacePath, workspacePath);
    assert.equal(readRuntime(conversationId, storeOpts).lastFullInjectVerified, true);
  });

  it('rejects stale, incomplete or unrelated first-turn evidence in a vanilla chat', () => {
    const { draft } = setPendingDraft({ patch: { characterId: 'sora' } }, storeOpts);
    saveSettings({ applyToSubagents: true }, storeOpts);
    const setup = { type: 'SYSTEM_MESSAGE', source: 'SYSTEM', content: 'Host setup' };
    const user = { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'same' };
    const reply = { type: 'PLANNER_RESPONSE', source: 'MODEL', content: 'previous reply' };
    const external = firstTurnLog('some-other-chat', [setup, user]);
    for (const [conversationId, rows, extra] of [
      ['repeated', [user, user]], ['prior-reply', [user, reply]], ['history', [user, reply, user]],
      ['mismatch', [setup, { ...user, content: 'different' }]],
      ['gap', [setup, { ...user, step_index: 3 }]], ['checkpoint', [{ type: 'CHECKPOINT' }, user]],
      ['old-prompt', [{ ...setup, content: '<agy_soul>old</agy_soul>' }, user]],
      ['wrong-source', [setup, { ...user, source: 'MODEL' }]],
      ['truncated', [setup, user], { initialNumSteps: 12 }],
      ['claimed-early', [user, reply], { initialNumSteps: 1 }],
      ['missing-count', [user, reply], { initialNumSteps: undefined }],
      ['missing-both', [], { initialNumSteps: undefined }],
      ['too-long', [{ ...setup, content: 'x'.repeat(256 * 1024) }, user]],
      ['wrong-user', [{ ...user, content: 'another input' }]],
      ['untrusted', [], { initialNumSteps: 2, transcriptPath: external }],
      ['tools', [setup, user], { invocationNum: 1 }],
      ['child', [setup, user], { isSubagent: true }],
    ]) {
      if (rows.length) firstTurnLog(conversationId, rows);
      assert.deepEqual(invoke({
        conversationId, invocationNum: 0, initialNumSteps: rows.length, lastUserInput: 'same', ...extra,
      }), {}, conversationId);
      assert.equal(fs.existsSync(runtimeFilePath(conversationId)), false, conversationId);
    }
    assert.equal(readBindings(storeOpts).pendingDraft.token, draft.token);
  });

  it('requires a trusted first input when the host omits the step count', () => {
    const { draft } = setPendingDraft({ patch: { userId: 'traveler' } }, storeOpts);
    const input = { type: 'USER_INPUT', text: 'start' };
    const payload = { invocationNum: 0, lastUserInput: 'start' };
    const file = firstTurnLog('verified', [input]);
    const other = firstTurnLog('unverified', []);
    fs.writeFileSync(other, '{"type":"USER_INPUT"');
    assert.deepEqual(invoke({ ...payload, conversationId: 'unverified' }), {});
    if (process.platform !== 'win32') {
      fs.unlinkSync(other);
      fs.symlinkSync(file, other);
      assert.deepEqual(invoke({ ...payload, conversationId: 'unverified' }), {});
    }
    assert.ok(invoke({ ...payload, conversationId: 'verified' }).injectSteps);
    assert.equal(readRuntime('verified', storeOpts).claimedDraftToken, draft.token);
  });

  it('distinguishes a preallocated database and first user input from an existing conversation', sqliteOnly, () => {
    const { draft } = setPendingDraft({ patch: { characterId: 'sora' } }, storeOpts);
    const steps = [{ idx: 0, step_type: 14 }, { idx: 1, step_type: 15 }];
    createConversationDb(dbDir, 'prior-steps', { steps });
    createConversationDb(dbDir, 'fresh-id', { steps: steps.slice(0, 1) });
    const payload = { invocationNum: 0, initialNumSteps: 1, lastUserInput: 'first' };
    assert.deepEqual(invoke({ ...payload, conversationId: 'prior-steps' }), {});
    firstTurnLog('fresh-id', [{ type: 'USER_INPUT', content: 'first' }]);
    assert.ok(invoke({ ...payload, conversationId: 'fresh-id' }).injectSteps);
    assert.equal(readRuntime('fresh-id', storeOpts).claimedDraftToken, draft.token);
  });

  it('matches declared project roots on path boundaries, including nested and Windows workspaces', () => {
    const root = path.join(tmpRoot, 'project');
    const child = path.join(root, 'package');
    const peer = root + '-other';
    assert.equal(resolveHookWorkspacePath({ cwd: path.join(child, 'src'), workspacePaths: [root, child] }), child);
    assert.equal(resolveHookWorkspacePath({ cwd: peer, workspacePaths: [root] }), peer);
    assert.equal(resolveHookWorkspacePath({ workspacePaths: [root] }), root);
    assert.equal(resolveHookWorkspacePath({}, root), root);
    assert.equal(resolveHookWorkspacePath({ cwd: child }, root), root);
    assert.equal(resolveHookWorkspacePath({ cwd: peer }, root), peer);
    assert.equal(resolveHookWorkspacePath({ cwd: child, workspacePaths: [child] }, root), child);
    assert.equal(resolveHookWorkspacePath({ cwd: 'd:\\PROJ\\src', workspacePaths: ['D:\\proj'] }), 'D:\\proj');
    const { draft } = setPendingDraft({ patch: { characterId: 'sora' }, workspacePath: root }, storeOpts);
    for (const cwd of ['', peer, child]) {
      assert.deepEqual(invoke({ conversationId: 'wrong-project', cwd, initialNumSteps: 1 }), {});
    }
    assert.equal(readBindings(storeOpts).pendingDraft.token, draft.token);
    assert.ok(invoke({ conversationId: 'project', workspacePaths: [root], initialNumSteps: 1 }).injectSteps);
  });

  it('recovers older scratch drafts without treating an unrelated project, sibling or workspace as scratch', () => {
    const brain = hookEnv.AGY_SOUL_BRAIN_DIR;
    const previous = path.join(brain, 'first', 'scratch');
    const cwd = path.join(brain, 'second', 'scratch');
    const project = path.join(tmpRoot, 'projects', 'scratch');
    const { draft } = setPendingDraft({ workspacePath: previous, patch: { characterId: 'sora' } }, storeOpts);
    const payload = { cwd, conversationId: 'second', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' };
    for (const override of [{ cwd: project }, { cwd: cwd + '-copy' }, { cwd: path.join(tmpRoot, 'brain-copy', 'second', 'scratch') },
      { conversationId: 'wrong' }, { workspacePaths: [project] }, { initialNumSteps: 3 }, { isSubagent: true }]) {
      assert.deepEqual(invoke({ ...payload, ...override }), {});
    }
    assert.ok(invoke(payload).injectSteps);
    assert.equal(readRuntime('second', storeOpts).claimedDraftToken, draft.token);
    assert.ok(claimPendingDraft({ workspacePath: cwd, conversationId: 'second', expectedToken: draft.token,
      waitForHook: true }, { ...storeOpts, env: hookEnv }).claimed);
    setPendingDraft({ workspacePath: project, patch: { characterId: 'sora' } }, storeOpts);
    const third = { ...payload, cwd: path.join(brain, 'third', 'scratch'), conversationId: 'third' };
    assert.deepEqual(invoke(third), {});
    assert.ok(invoke({ ...third, workspacePaths: [project] }).injectSteps);
    assert.equal(readRuntime('third', storeOpts).workspacePath, project);
    assert.equal(resolveHookWorkspacePath(third, project, hookEnv), project);
    assert.equal(resolveHookWorkspacePath({ conversationId: 'fresh', cwd: 'd:\\brain\\fresh\\scratch',
      workspacePaths: ['D:\\project'] }, '', { AGY_SOUL_BRAIN_DIR: 'D:\\Brain' }), 'D:\\project');
  });

  it('does not claim the next blank chat draft for an older vanilla conversation or a tool loop', () => {
    const { draft } = setPendingDraft({ patch: { characterId: 'sora' }, workspacePath: '/ws/proj' }, storeOpts);
    for (const [conversationId, invocationNum, initialNumSteps] of [
      ['existing', 0, 12], ['loop', 1, 1], ['second-turn', 0, 2],
    ]) {
      assert.deepEqual(invoke({ conversationId, cwd: '/ws/proj', invocationNum, initialNumSteps }), {});
      assert.equal(fs.existsSync(runtimeFilePath(conversationId)), false);
    }
    assert.equal(readBindings(storeOpts).pendingDraft.token, draft.token);
    const first = invoke({ conversationId: 'new', cwd: '/ws/proj', invocationNum: 0, initialNumSteps: 1 });
    assert.match(first.injectSteps[0].systemMessage.systemMessage, /<character_persona id="sora"/);
    assert.equal(readRuntime('new', storeOpts).claimedDraftToken, draft.token);
  });

  it('applies pendingDraft race-safely for new chats (read-only on bindings.json, prevents reuse & honors workspace/TTL/vanilla)', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const t0 = '2026-12-01T10:00:00.000Z';
    const { draft } = setPendingDraft(
      { patch: { characterId: 'sora' }, workspacePath: '/ws/proj', ttlMs: 30 * 60 * 1000, now: t0 },
      storeOpts,
    );
    const bindingsFile = getPaths(storeOpts).bindingsFile;
    const rawBindingsBefore = fs.readFileSync(bindingsFile, 'utf8');

    // Turn 1 of brand-new conversation in /ws/proj before Sidecar promotes draft
    const out1 = invoke(
      { conversationId: 'conv-draft-1', cwd: '/ws/proj', invocationNum: 0, initialNumSteps: 1, lastUserInput: '你好' },
      { now: '2026-12-01T10:01:00.000Z' },
    );
    assert.equal(out1.injectSteps.length, 1);
    assert.match(out1.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
    assert.match(out1.injectSteps[0].systemMessage.systemMessage, /茶馆掌柜苍/);
    assert.equal(fs.readFileSync(bindingsFile, 'utf8'), rawBindingsBefore); // Strictly read-only on bindings.json!

    const rt1 = readRuntime('conv-draft-1', storeOpts);
    assert.equal(rt1.characterId, 'sora');
    assert.equal(rt1.mode, undefined);
    assert.equal(rt1.claimedDraftToken, draft.token);

    // Turn 2 before Sidecar promotes draft: stays on sora via runtime.claimedDraftToken (steady state {})
    const out2 = invoke(
      { conversationId: 'conv-draft-1', cwd: '/ws/proj', invocationNum: 0, initialNumSteps: 3, lastUserInput: '继续' },
      { now: '2026-12-01T10:02:00.000Z' },
    );
    assert.deepEqual(out2, {});

    // Mismatched workspace ignores pendingDraft and falls back to global (luna)
    const outOtherWs = invoke(
      { conversationId: 'conv-other-ws', cwd: '/ws/different', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'hi' },
      { now: '2026-12-01T10:02:30.000Z' },
    );
    assert.equal(outOtherWs.injectSteps.length, 1);
    assert.match(outOtherWs.injectSteps[0].systemMessage.systemMessage, /露娜/);
    assert.equal(readRuntime('conv-other-ws', storeOpts).claimedDraftToken, '');

    // Sidecar promotes pendingDraft to conv-draft-1 -> Turn 3 remains steady-state {} (same hash)
    const promoted = claimPendingDraft(
      { conversationId: 'conv-draft-1', workspacePath: '/ws/proj', now: '2026-12-01T10:03:00.000Z' },
      storeOpts,
    );
    assert.equal(promoted.claimed, true);
    const out3 = invoke(
      { conversationId: 'conv-draft-1', cwd: '/ws/proj', invocationNum: 0, initialNumSteps: 5, lastUserInput: '继续聊' },
      { now: '2026-12-01T10:04:00.000Z' },
    );
    assert.deepEqual(out3, {});

    // Simulated race: even if pendingDraft somehow lingered with same token already claimed by conv-draft-1,
    // a different new conversation must NOT reuse it
    const bNow = readBindings(storeOpts);
    fs.writeFileSync(bindingsFile, JSON.stringify({ ...bNow, pendingDraft: draft }, null, 2), 'utf8');
    const outSecondConv = invoke(
      { conversationId: 'conv-draft-2', cwd: '/ws/proj', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'new' },
      { now: '2026-12-01T10:05:00.000Z' },
    );
    assert.equal(outSecondConv.injectSteps.length, 1);
    assert.match(outSecondConv.injectSteps[0].systemMessage.systemMessage, /露娜/);
    assert.equal(readRuntime('conv-draft-2', storeOpts).claimedDraftToken, '');

    // Explicit vanilla pendingDraft suppresses global persona cleanly and persists claimedDraftToken
    const { draft: vanillaDraft } = setPendingDraft(
      { patch: { characterId: null, userId: null }, workspacePath: '/ws/proj', ttlMs: 30 * 60 * 1000, now: '2026-12-01T10:10:00.000Z' },
      storeOpts,
    );
    const outVanilla1 = invoke(
      { conversationId: 'conv-draft-vanilla', cwd: '/ws/proj', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'plain' },
      { now: '2026-12-01T10:11:00.000Z' },
    );
    assert.deepEqual(outVanilla1, {});
    assert.equal(readRuntime('conv-draft-vanilla', storeOpts).claimedDraftToken, vanillaDraft.token);

    // Expired pendingDraft is ignored -> falls back to global luna
    const outExpired = invoke(
      { conversationId: 'conv-draft-expired', cwd: '/ws/proj', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'late' },
      { now: '2026-12-01T12:00:00.000Z' },
    );
    assert.equal(outExpired.injectSteps.length, 1);
    assert.match(outExpired.injectSteps[0].systemMessage.systemMessage, /露娜/);
  });

  it('short-circuits transcript.jsonl fallback scan when SQLite steps table is readable with zero checkpoints', sqliteOnly, () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const convId = 'conv-sqlite-shortcircuit';
    createConversationDb(dbDir, convId, {
      steps: [
        { idx: 0, step_type: 14 },
        { idx: 1, step_type: 15 },
      ],
    });
    // Place a synthetic CHECKPOINT line in transcriptPath that would trigger if fallback ran unnecessarily
    const fakeTranscript = path.join(tmpRoot, 'stale-transcript.jsonl');
    fs.writeFileSync(
      fakeTranscript,
      `${JSON.stringify({ source: 'SYSTEM', type: 'CHECKPOINT', status: 'DONE', step_index: 99 })}\n`,
      'utf8',
    );

    // SQLite steps table was checked and had 0 checkpoints -> detectCompactMarker returns '' without reading transcript
    assert.equal(
      detectCompactMarker({ conversationId: convId, transcriptPath: fakeTranscript }, { env: hookEnv }),
      '',
    );

    const out1 = invoke(
      {
        conversationId: convId,
        cwd: '/ws/p',
        invocationNum: 0,
        initialNumSteps: 2,
        transcriptPath: fakeTranscript,
        lastUserInput: 'hi',
      },
      { now: '2026-12-01T10:00:00.000Z' },
    );
    assert.equal(out1.injectSteps.length, 1);
    assert.equal(readRuntime(convId, storeOpts).lastCompactMarker, '');

    // When SQLite DB does NOT exist, transcriptPath fallback still works
    assert.equal(
      detectCompactMarker({ conversationId: 'conv-no-db', transcriptPath: fakeTranscript }, { env: hookEnv }),
      'checkpoint:99',
    );
  });

  it('recovers from silent host drop via bounded metadata-free retry and latches verification once landed', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);

    const convId = 'conv-drop-recover';
    const transcriptPath = path.join(tmpRoot, 'drop-recover-transcript.jsonl');

    // Turn 1: initial inject emits metadata on unshielded host version
    const out1 = invoke(
      {
        conversationId: convId,
        cwd: '/ws/p',
        invocationNum: 0,
        initialNumSteps: 1,
        transcriptPath,
        lastUserInput: 'first turn',
      },
      { now: '2026-12-01T09:00:00.000Z', hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.equal(out1.injectSteps.length, 1);
    assert.ok(out1.injectSteps[0].systemMessage.metadata);
    assert.equal(readRuntime(convId, storeOpts).dropRetryCount, 0);

    // Host panics & drops step 1 -> transcript has step 1 & 2 WITHOUT <agy_soul>
    fs.writeFileSync(
      transcriptPath,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: 'first turn' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: 'generic reply' }),
      ].join('\n') + '\n',
      'utf8',
    );

    // Turn 2: verifies transcript -> 'missing' -> emits bounded retry WITHOUT metadata
    const retryOut = invoke(
      {
        conversationId: convId,
        cwd: '/ws/p',
        invocationNum: 0,
        initialNumSteps: 3,
        transcriptPath,
        lastUserInput: 'second turn',
      },
      { now: '2026-12-01T09:05:00.000Z', hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.equal(retryOut.injectSteps.length, 1);
    assert.match(retryOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul>/);
    assert.equal('metadata' in retryOut.injectSteps[0].systemMessage, false);
    const rtAfterRetry = readRuntime(convId, storeOpts);
    assert.equal(rtAfterRetry.dropRetryCount, 1);
    assert.equal(rtAfterRetry.lastFullInjectStep, 3);
    assert.equal(rtAfterRetry.lastFullInjectVerified, false);

    // Turn 3a: even if step 3 still didn't land, does NOT loop past MAX_DROP_RETRIES = 1
    fs.appendFileSync(
      transcriptPath,
      `${JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', content: 'still missing' })}\n`,
      'utf8',
    );
    const exhaustedOut = invoke(
      {
        conversationId: convId,
        cwd: '/ws/p',
        invocationNum: 0,
        initialNumSteps: 4,
        transcriptPath,
        lastUserInput: 'third turn',
      },
      { now: '2026-12-01T09:06:00.000Z', hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.deepEqual(exhaustedOut, {});
    assert.equal(readRuntime(convId, storeOpts).lastFullInjectVerified, false);

    // Turn 3b: once <agy_soul> appears at/after step 3, latches lastFullInjectVerified = true
    fs.appendFileSync(
      transcriptPath,
      `${JSON.stringify({ step_index: 4, type: 'SYSTEM_MESSAGE', content: '<agy_soul>luna</agy_soul>' })}\n`,
      'utf8',
    );
    const verifiedOut = invoke(
      {
        conversationId: convId,
        cwd: '/ws/p',
        invocationNum: 0,
        initialNumSteps: 5,
        transcriptPath,
        lastUserInput: 'fourth turn',
      },
      { now: '2026-12-01T09:07:00.000Z', hostVersion: '2.36.0', platform: 'linux' },
    );
    assert.deepEqual(verifiedOut, {});
    assert.equal(readRuntime(convId, storeOpts).lastFullInjectVerified, true);
  });

  it('falls back to resolveTranscriptPath when payload.transcriptPath is absent and fails open on multi-turn stepIndex -1', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    saveSettings({ chatBadgeStyle: 'native_collapsible' }, storeOpts);

    // Part A: resolveTranscriptPath via AGY_SOUL_BRAIN_DIR when payload.transcriptPath is omitted
    const brainDir = path.join(tmpRoot, 'brain');
    const convFallback = 'conv-brain-fallback';
    const logsDir = path.join(brainDir, convFallback, '.system_generated', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const brainTranscript = path.join(logsDir, 'transcript_full.jsonl');
    const envWithBrain = { ...hookEnv, AGY_SOUL_BRAIN_DIR: brainDir };

    const t1 = invoke(
      { conversationId: convFallback, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 1, lastUserInput: 'turn 1' },
      { now: '2026-12-01T10:00:00.000Z', env: envWithBrain },
    );
    assert.equal(t1.injectSteps.length, 1);
    fs.writeFileSync(
      brainTranscript,
      `${JSON.stringify({ step_index: 1, type: 'SYSTEM_MESSAGE', content: '<agy_soul>luna</agy_soul>' })}\n`,
      'utf8',
    );

    const t2 = invoke(
      { conversationId: convFallback, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 3, lastUserInput: 'turn 2' },
      { now: '2026-12-01T10:02:00.000Z', env: envWithBrain },
    );
    assert.deepEqual(t2, {});
    assert.equal(readRuntime(convFallback, storeOpts).lastFullInjectVerified, true);

    // Part B: multi-turn switch with missing initialNumSteps (lastFullInjectStep === -1) fails open
    const convMulti = 'conv-multi-unknown-step';
    const multiTranscript = path.join(tmpRoot, 'multi-unknown.jsonl');
    fs.writeFileSync(
      multiTranscript,
      [
        JSON.stringify({ step_index: 0, type: 'SYSTEM_MESSAGE', content: '<agy_soul>luna</agy_soul>' }),
        JSON.stringify({ step_index: 3, type: 'USER_INPUT', content: 'after switch' }),
        JSON.stringify({ step_index: 4, type: 'PLANNER_RESPONSE', content: 'switched turn' }),
      ].join('\n') + '\n',
      'utf8',
    );
    // Turn 1 establishes multi-turn history
    invoke(
      { conversationId: convMulti, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 0, transcriptPath: multiTranscript, lastUserInput: 'm1' },
      { now: '2026-12-01T11:00:00.000Z' },
    );
    // Switch card on Turn 2 with initialNumSteps omitted -> stores lastFullInjectStep: -1, userTurnCount: 2
    setBindingScope({ scope: 'conversation', conversationId: convMulti, patch: { characterId: 'cang' } }, storeOpts);
    const sw = invoke(
      { conversationId: convMulti, cwd: '/ws/p', invocationNum: 0, transcriptPath: multiTranscript, lastUserInput: 'm2' },
      { now: '2026-12-01T11:01:00.000Z' },
    );
    assert.equal(sw.injectSteps.length, 1);
    assert.equal(readRuntime(convMulti, storeOpts).lastFullInjectStep, -1);

    // Turn 3: must NOT falsely latch lastFullInjectVerified = true from turn 1's step 0 <agy_soul>
    const t3 = invoke(
      { conversationId: convMulti, cwd: '/ws/p', invocationNum: 0, transcriptPath: multiTranscript, lastUserInput: 'm3' },
      { now: '2026-12-01T11:02:00.000Z' },
    );
    assert.deepEqual(t3, {});
    assert.equal(readRuntime(convMulti, storeOpts).lastFullInjectVerified, false);
  });

  it('outputs a complete large UTF-8 protocol response through a pipe even when node:sqlite is unavailable', () => {
    const body = 'Long Markdown 正文\n'.repeat(24000) + 'end-of-card';
    saveCard('character', { id: 'large', body }, storeOpts);
    setBindingScope({ scope: 'global', patch: { characterId: 'large' } }, storeOpts);
    fs.writeFileSync(path.join(dbDir, 'large-card.db'), '');
    const res = spawnSync(process.execPath, ['--no-experimental-sqlite', INJECT_SCRIPT], {
      input: JSON.stringify({ conversationId: 'large-card', invocationNum: 0, initialNumSteps: 1 }),
      encoding: 'utf8', env: hookEnv, maxBuffer: 2 * 1024 * 1024,
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    assert.ok(res.stdout.endsWith('}\n'), 'stdout truncated before the final JSON delimiter');
    assert.ok(JSON.parse(res.stdout).injectSteps[0].systemMessage.systemMessage.includes(body));
  });

  it('hooks/inject.mjs outputs {} with zero stderr warnings under --no-warnings=ExperimentalWarning', () => {
    const injectScript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../hooks/inject.mjs');
    const res = spawnSync(process.execPath, ['--no-warnings=ExperimentalWarning', injectScript], {
      input: '{}',
      env: hookEnv,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0);
    assert.equal(res.stdout, '{}\n');
    assert.equal(res.stderr, '');
  });
});
