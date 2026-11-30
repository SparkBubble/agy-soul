import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  addJournalEntry,
  savePairCoreMemory,
  saveSharedMemory,
} from '../core/memory.mjs';
import { getPaths, safeConversationFilename } from '../core/paths.mjs';
import {
  bumpReanchorToken,
  ensureDataStore,
  readRuntime,
  saveCard,
  savePair,
  saveSettings,
  setBindingScope,
  writeRuntime,
} from '../core/store.mjs';
import {
  buildHookOutput,
  detectCompactMarker,
  detectSubagent,
  parseProtobufFields,
  runPreInvocation,
  verifyFullInjectionInTranscript,
} from '../hooks/inject.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INJECT_SCRIPT = path.join(REPO_ROOT, 'hooks', 'inject.mjs');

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
  let storeOpts;
  let hookEnv;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-inject-'));
    dataDir = path.join(tmpRoot, 'data');
    dbDir = path.join(tmpRoot, 'conversations');
    fs.mkdirSync(dbDir, { recursive: true });
    storeOpts = { dataDir };
    hookEnv = {
      ...process.env,
      AGY_SOUL_DATA_DIR: dataDir,
      AGY_SOUL_DB_DIR: dbDir,
    };

    ensureDataStore(storeOpts);
    saveCard(
      'character',
      {
        id: 'luna',
        meta: {
          name: '露娜',
          tagline: '思路凌厉的系统架构师搭档',
          defaultMode: 'companion',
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
          defaultMode: 'immersive',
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
      env: hookEnv,
      ...extraOpts,
    });
  }

  it('builds Lock L4 output schema with inline_badge and omits metadata for native_collapsible', () => {
    const inlineOut = buildHookOutput({
      systemMessage: '<agy_soul>hello</agy_soul>',
      badgeMarkdown: '✨ **agy-soul** · 露娜',
      chatBadgeStyle: 'inline_badge',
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

    const defaultOut = buildHookOutput({
      systemMessage: '<agy_soul>hello</agy_soul>',
      badgeMarkdown: '✨ **agy-soul** · 露娜',
    });
    assert.deepEqual(defaultOut, nativeOut);
    assert.equal('metadata' in defaultOut.injectSteps[0].systemMessage, false);

    assert.deepEqual(buildHookOutput({ systemMessage: '   ' }), {});
  });

  it('emits full inject on first turn for native_collapsible default and inline_badge, and never pollutes runtime on brand-new vanilla', () => {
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

    // Activate global persona -> first turn full inject (native_collapsible default omits metadata)
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const t1 = '2026-11-29T01:00:00.000Z';
    const out1 = invoke(
      {
        conversationId: 'conv-1',
        cwd: '/ws/proj/',
        invocationNum: 0,
        initialNumSteps: 1,
        lastUserInput: '帮我设计状态机',
      },
      { now: t1 },
    );

    assert.equal(out1.injectSteps.length, 1);
    const msg1 = out1.injectSteps[0].systemMessage;
    assert.match(msg1.systemMessage, /<agy_soul mode="companion">/);
    assert.match(msg1.systemMessage, /露娜/);
    assert.match(msg1.systemMessage, /旅人/);
    assert.match(msg1.systemMessage, /彼此互称搭档/);
    assert.equal('metadata' in msg1, false);

    const rt1 = readRuntime('conv-1', storeOpts);
    assert.equal(rt1.active, true);
    assert.equal(rt1.workspacePath, '/ws/proj');
    assert.equal(rt1.characterId, 'luna');
    assert.equal(rt1.userId, 'traveler');
    assert.equal(rt1.userTurnCount, 1);
    assert.equal(rt1.turnsSinceAnchor, 0);
    assert.equal(rt1.lastStepCount, 1);
    assert.equal(rt1.lastFullInjectStep, 1);
    assert.equal(rt1.lastFullInjectVerified, false);
    assert.equal(rt1.dropRetryCount, 0);
    assert.equal(rt1.lastInteractionAt, t1);
    assert.equal(rt1.lastUserInput, '帮我设计状态机');

    // Switch chatBadgeStyle to inline_badge -> metadata.user_markdown is attached
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    const out2 = invoke(
      {
        conversationId: 'conv-inline',
        cwd: '/ws/proj',
        invocationNum: 0,
        initialNumSteps: 1,
        lastUserInput: 'hi',
      },
      { now: t1 },
    );
    assert.equal(out2.injectSteps.length, 1);
    const msg2 = out2.injectSteps[0].systemMessage;
    assert.match(msg2.systemMessage, /<agy_soul mode="companion">/);
    assert.match(msg2.metadata.user_markdown, /露娜 × 旅人/);
    assert.match(msg2.metadata.user_markdown, /已激活/);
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
    assert.equal(rt2.lastUserInput, '继续下一步');
  });

  it('re-injects full prompt when card body is edited or binding changes, and emits clear on pause or switch to vanilla', () => {
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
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
    assert.match(editOut.injectSteps[0].systemMessage.metadata.user_markdown, /已切换/);
    const hash2 = readRuntime(convId, storeOpts).hash;
    assert.notEqual(hash2, hash1);

    // 2. Switch conversation binding to sora -> fresh full inject (immersive)
    setBindingScope(
      { scope: 'conversation', conversationId: convId, patch: { characterId: 'sora' } },
      storeOpts,
    );
    const switchOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 5, lastUserInput: '换个角色' },
      { now: '2026-11-29T01:04:00.000Z' },
    );
    assert.equal(switchOut.injectSteps.length, 1);
    assert.match(switchOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul mode="immersive">/);
    assert.match(switchOut.injectSteps[0].systemMessage.systemMessage, /茶馆掌柜苍/);

    // 3. Pause conversation -> emits clear exit message with paused badge
    setBindingScope({ scope: 'conversation', conversationId: convId, patch: { paused: true } }, storeOpts);
    const pauseOut = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: '暂停扮演' },
      { now: '2026-11-29T01:06:00.000Z' },
    );
    assert.equal(pauseOut.injectSteps.length, 1);
    assert.match(pauseOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul_clear>/);
    assert.match(pauseOut.injectSteps[0].systemMessage.metadata.user_markdown, /暂停扮演/);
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
    assert.match(resumeOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul mode="immersive">/);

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
    assert.match(clearOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul_clear>/);
    assert.match(clearOut.injectSteps[0].systemMessage.metadata.user_markdown, /已切换为原版助手/);
    assert.equal(readRuntime(convId, storeOpts).active, false);
  });

  it('triggers P1 full re-inject on reanchorToken bump without double-triggering', () => {
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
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
    assert.match(reOut.injectSteps[0].systemMessage.systemMessage, /<agy_soul mode="companion">/);
    assert.match(reOut.injectSteps[0].systemMessage.metadata.user_markdown, /已巩固灵魂/);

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

  it('detects /compact via (a) SQLite steps step_type=23, (b) transcriptPath CHECKPOINT JSONL, and (c) initialNumSteps drop without double-triggering', () => {
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);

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
    assert.match(compactA1.injectSteps[0].systemMessage.systemMessage, /<agy_soul mode="companion">/);
    assert.match(compactA1.injectSteps[0].systemMessage.metadata.user_markdown, /压缩后已重注/);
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
    assert.match(compactB1.injectSteps[0].systemMessage.metadata.user_markdown, /压缩后已重注/);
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
    assert.match(compactC1.injectSteps[0].systemMessage.metadata.user_markdown, /压缩后已重注/);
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
    saveSettings({ chatBadgeStyle: 'inline_badge', periodicAnchorTurns: 2, temporalAwareness: true, reunionGapMinutes: 240 }, storeOpts);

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
    assert.match(msg3.systemMessage, /<agy_soul_anchor>/);
    assert.match(msg3.systemMessage, /旅人/);
    assert.doesNotMatch(msg3.systemMessage, /<context_time>/);
    assert.match(msg3.metadata.user_markdown, /已补注轻锚点/);
    assert.doesNotMatch(msg3.metadata.user_markdown, /久别重逢/);
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 0);

    // Turn 4 (5 hours later): turnsSinceAnchor becomes 1 (<2), reunion triggers standalone!
    const t4 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: 't4' },
      { now: '2026-11-29T06:20:00.000Z' },
    );
    assert.equal(t4.injectSteps.length, 1);
    const msg4 = t4.injectSteps[0].systemMessage;
    assert.match(msg4.systemMessage, /<context_time>/);
    assert.doesNotMatch(msg4.systemMessage, /<agy_soul_anchor>/);
    assert.match(msg4.metadata.user_markdown, /久别重逢/);
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 1);

    // Turn 5 (another 5 hours later): turnsSinceAnchor hits 2 AND reunion triggers -> MERGED into single systemMessage!
    const t5 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 9, lastUserInput: 't5' },
      { now: '2026-11-29T11:20:00.000Z' },
    );
    assert.equal(t5.injectSteps.length, 1);
    const msg5 = t5.injectSteps[0].systemMessage;
    assert.match(msg5.systemMessage, /<agy_soul_anchor>/);
    assert.match(msg5.systemMessage, /<context_time>/);
    assert.match(msg5.metadata.user_markdown, /已补注轻锚点/);
    assert.match(msg5.metadata.user_markdown, /久别重逢/);
    assert.equal(readRuntime(convId, storeOpts).turnsSinceAnchor, 0);
  });

  it('enforces Lock L6 Subagent Guard via payload flag, real SQLite protobuf fields 5 & 8, explicit binding override, and applyToSubagents=true', () => {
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

  it('supports Phase 2 memoryHook extension seam (snapshot hash/block, flashback with L11 guard, preserving Stop fields)', () => {
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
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
    assert.match(out1.injectSteps[0].systemMessage.metadata.user_markdown, /含灵魂记忆/);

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
    assert.match(out2.injectSteps[0].systemMessage.metadata.user_markdown, /闪回一段旧回忆（1 条）/);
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
    assert.match(out4.injectSteps[0].systemMessage.systemMessage, /<agy_soul mode="companion">/);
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

    // 5. Running with --no-warnings=ExperimentalWarning emits zero stderr spam (P2)
    const noWarnRes = spawnSync(
      process.execPath,
      ['--no-warnings=ExperimentalWarning', INJECT_SCRIPT],
      {
        input: '{}',
        env: { ...hookEnv, ANTIGRAVITY_CONVERSATION_ID: '' },
        encoding: 'utf8',
      },
    );
    assert.equal(noWarnRes.status, 0);
    assert.equal(noWarnRes.stdout.trim(), '{}');
    assert.equal(noWarnRes.stderr, '');
  });

  it('meets < 35ms in-process performance budget for both full inject and steady-state', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const convId = 'conv-perf';
    createConversationDb(dbDir, convId, {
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

  it('wires real Phase 2 memory snapshot, deduped flashback on unloaded entries only, and hash re-inject by default', () => {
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
    assert.match(out1.injectSteps[0].systemMessage.metadata.user_markdown, /含灵魂记忆/);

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
    assert.match(out3.injectSteps[0].systemMessage.metadata.user_markdown, /闪回一段旧回忆（1 条）/);
    assert.deepEqual(readRuntime(convId, storeOpts).flashedMemoryIds, [archivedEntry.id]);

    // Turn 4: bringing up the same archived topic with fresh wording MUST NOT flash a second time
    const out4 = invoke(
      { conversationId: convId, cwd: '/ws/p', invocationNum: 0, initialNumSteps: 7, lastUserInput: '再确认一下 sqlite 的并发锁' },
      { now: '2026-11-29T01:12:00.000Z' },
    );
    assert.deepEqual(out4, {});

    // Turn 5: adding a new pinned memory changes memorySnapshotHash -> P2 full re-inject!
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

  it('recovers once from silent-dropped full injection via transcript verification with safe native_collapsible fallback, and ignores non-SYSTEM_MESSAGE false positives', () => {
    const transcriptPath = path.join(tmpRoot, 'transcript_drop_recovery.jsonl');

    // 1. Direct unit checks for verifyFullInjectionInTranscript
    assert.equal(verifyFullInjectionInTranscript(transcriptPath, 1), 'unknown');
    fs.writeFileSync(transcriptPath, '', 'utf8');
    assert.equal(verifyFullInjectionInTranscript(transcriptPath, 1), 'unknown');

    // Unflushed transcript (max step 0 < minStep 1) -> 'unknown'
    fs.writeFileSync(
      transcriptPath,
      JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'hi' }) + '\n',
      'utf8',
    );
    assert.equal(verifyFullInjectionInTranscript(transcriptPath, 1), 'unknown');

    // Non-SYSTEM_MESSAGE mentioning <agy_soul> must NOT false-positive
    fs.appendFileSync(
      transcriptPath,
      [
        JSON.stringify({
          step_index: 1,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          content: 'let us inspect <agy_soul mode="companion"> in docs',
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          content: '<agy_soul> echoed from tool output',
        }),
      ].join('\n') + '\n',
      'utf8',
    );
    assert.equal(verifyFullInjectionInTranscript(transcriptPath, 1), 'missing');

    // Real SYSTEM_MESSAGE at step_index >= minStep -> 'found'
    const healthyTranscript = path.join(tmpRoot, 'transcript_healthy.jsonl');
    fs.writeFileSync(
      healthyTranscript,
      [
        JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'hello' }),
        JSON.stringify({
          step_index: 1,
          source: 'SYSTEM_SDK',
          type: 'SYSTEM_MESSAGE',
          content: '<SYSTEM_MESSAGE>\n<agy_soul mode="companion">\n...\n</agy_soul>\n</SYSTEM_MESSAGE>',
        }),
        JSON.stringify({ step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'ok' }),
      ].join('\n') + '\n',
      'utf8',
    );
    assert.equal(verifyFullInjectionInTranscript(healthyTranscript, 1), 'found');

    // 2. Healthy Turn 1 -> Turn 2 verifies and returns {}
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, storeOpts);
    const convHealthy = 'conv-healthy';
    const healthyOut1 = invoke({
      conversationId: convHealthy,
      cwd: '/ws/p',
      transcriptPath: healthyTranscript,
      invocationNum: 0,
      initialNumSteps: 1,
      lastUserInput: 'hello',
    });
    assert.equal(healthyOut1.injectSteps.length, 1);
    assert.equal(readRuntime(convHealthy, storeOpts).lastFullInjectVerified, false);

    const healthyOut2 = invoke({
      conversationId: convHealthy,
      cwd: '/ws/p',
      transcriptPath: healthyTranscript,
      invocationNum: 0,
      initialNumSteps: 3,
      lastUserInput: 'next',
    });
    assert.deepEqual(healthyOut2, {});
    assert.equal(readRuntime(convHealthy, storeOpts).lastFullInjectVerified, true);

    // 3. Dropped Turn 1 with inline_badge -> Turn 2 retries once with metadata omitted (native_collapsible fallback)
    saveSettings({ chatBadgeStyle: 'inline_badge' }, storeOpts);
    const convDropped = 'conv-dropped';
    const dropTranscript = path.join(tmpRoot, 'transcript_dropped_flow.jsonl');
    fs.writeFileSync(
      dropTranscript,
      [
        JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'hi' }),
        JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'no persona' }),
      ].join('\n') + '\n',
      'utf8',
    );

    const dropOut1 = invoke({
      conversationId: convDropped,
      cwd: '/ws/p',
      transcriptPath: dropTranscript,
      invocationNum: 0,
      initialNumSteps: 1,
      lastUserInput: 'hi',
    });
    assert.equal(dropOut1.injectSteps.length, 1);
    assert.ok(dropOut1.injectSteps[0].systemMessage.metadata?.user_markdown);

    const dropOut2 = invoke({
      conversationId: convDropped,
      cwd: '/ws/p',
      transcriptPath: dropTranscript,
      invocationNum: 0,
      initialNumSteps: 2,
      lastUserInput: 'still no persona?',
    });
    assert.equal(dropOut2.injectSteps.length, 1);
    const retryMsg = dropOut2.injectSteps[0].systemMessage;
    assert.match(retryMsg.systemMessage, /<agy_soul mode="companion">/);
    assert.equal('metadata' in retryMsg, false);

    const rtAfterRetry = readRuntime(convDropped, storeOpts);
    assert.equal(rtAfterRetry.dropRetryCount, 1);
    assert.equal(rtAfterRetry.lastFullInjectVerified, false);
    assert.equal(rtAfterRetry.lastFullInjectStep, 2);

    // 4. Bounded retry: if retry is also dropped, Turn 3 does NOT loop
    fs.appendFileSync(
      dropTranscript,
      [
        JSON.stringify({ step_index: 2, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'still no persona?' }),
        JSON.stringify({ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'still dropped' }),
      ].join('\n') + '\n',
      'utf8',
    );
    const dropOut3 = invoke({
      conversationId: convDropped,
      cwd: '/ws/p',
      transcriptPath: dropTranscript,
      invocationNum: 0,
      initialNumSteps: 4,
      lastUserInput: 'turn 3',
    });
    assert.deepEqual(dropOut3, {});
    assert.equal(readRuntime(convDropped, storeOpts).dropRetryCount, 1);

    // 5. Re-anchor resets dropRetryCount & updates lastFullInjectStep so an earlier Turn 1 inject cannot mask a dropped re-anchor
    fs.appendFileSync(
      healthyTranscript,
      [
        JSON.stringify({ step_index: 3, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'reanchor turn' }),
        JSON.stringify({ step_index: 4, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'dropped reanchor' }),
      ].join('\n') + '\n',
      'utf8',
    );
    bumpReanchorToken(convHealthy, storeOpts);
    const reanchorOut = invoke({
      conversationId: convHealthy,
      cwd: '/ws/p',
      transcriptPath: healthyTranscript,
      invocationNum: 0,
      initialNumSteps: 3,
      lastUserInput: 'reanchor turn',
    });
    assert.equal(reanchorOut.injectSteps.length, 1);
    const rtAfterReanchor = readRuntime(convHealthy, storeOpts);
    assert.equal(rtAfterReanchor.dropRetryCount, 0);
    assert.equal(rtAfterReanchor.lastFullInjectVerified, false);
    assert.equal(rtAfterReanchor.lastFullInjectStep, 3);

    // Next turn detects re-anchor was dropped after step 3 despite Turn 1 inject at step 1
    const reanchorRetry = invoke({
      conversationId: convHealthy,
      cwd: '/ws/p',
      transcriptPath: healthyTranscript,
      invocationNum: 0,
      initialNumSteps: 5,
      lastUserInput: 'after dropped reanchor',
    });
    assert.equal(reanchorRetry.injectSteps.length, 1);
    assert.equal('metadata' in reanchorRetry.injectSteps[0].systemMessage, false);
    assert.equal(readRuntime(convHealthy, storeOpts).dropRetryCount, 1);
  });
});
