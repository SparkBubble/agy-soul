import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { computeDeliveryStatus, verifyFullInjectionInTranscript } from '../core/delivery.mjs';
import { createDefaultRuntime } from '../core/store.mjs';

describe('core/delivery verification & ground-truth status', () => {
  let tmpRoot;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-delivery-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('verifyFullInjectionInTranscript returns found, missing, and fail-open unknown accurately', () => {
    const missingFile = path.join(tmpRoot, 'does-not-exist.jsonl');
    assert.equal(verifyFullInjectionInTranscript(missingFile, 0), 'unknown');
    assert.equal(verifyFullInjectionInTranscript('', 0), 'unknown');

    const emptyFile = path.join(tmpRoot, 'empty.jsonl');
    fs.writeFileSync(emptyFile, '', 'utf8');
    assert.equal(verifyFullInjectionInTranscript(emptyFile, 0), 'unknown');

    // Step observed < minStepIndex -> unflushed -> unknown
    const behindFile = path.join(tmpRoot, 'behind.jsonl');
    fs.writeFileSync(
      behindFile,
      `${JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: 'hi' })}\n`,
      'utf8',
    );
    assert.equal(verifyFullInjectionInTranscript(behindFile, 3), 'unknown');

    // Step observed >= minStepIndex with NO <agy_soul SYSTEM_MESSAGE -> missing
    const droppedFile = path.join(tmpRoot, 'dropped.jsonl');
    fs.writeFileSync(
      droppedFile,
      [
        JSON.stringify({ step_index: 1, type: 'USER_INPUT', content: 'hi' }),
        JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', content: 'hello' }),
      ].join('\n') + '\n',
      'utf8',
    );
    assert.equal(verifyFullInjectionInTranscript(droppedFile, 1), 'missing');

    // Ignores earlier <agy_soul if looking at newer step >= 4, finds step >= 4 when present
    const recoveredFile = path.join(tmpRoot, 'recovered.jsonl');
    fs.writeFileSync(
      recoveredFile,
      [
        JSON.stringify({ step_index: 0, type: 'SYSTEM_MESSAGE', content: '<agy_soul>old</agy_soul>' }),
        JSON.stringify({ step_index: 4, type: 'USER_INPUT', content: 'retry' }),
        JSON.stringify({ step_index: 5, type: 'SYSTEM_MESSAGE', content: '<agy_soul mode="companion">ok</agy_soul>' }),
      ].join('\n') + '\n',
      'utf8',
    );
    assert.equal(verifyFullInjectionInTranscript(recoveredFile, 4), 'found');
    assert.equal(verifyFullInjectionInTranscript(recoveredFile, 6), 'unknown');

    // Truncated tail (>2MiB file) where first observed step is already past minStepIndex -> unknown (fail-open)
    const largeFile = path.join(tmpRoot, 'large.jsonl');
    const fillerLine = `${JSON.stringify({ step_index: 0, type: 'PLANNER_RESPONSE', content: 'x'.repeat(2048) })}\n`;
    const chunks = [];
    for (let i = 0; i < 1100; i += 1) {
      chunks.push(
        `${JSON.stringify({ step_index: i + 10, type: 'PLANNER_RESPONSE', content: 'x'.repeat(2048) })}\n`,
      );
    }
    fs.writeFileSync(largeFile, `${fillerLine}${chunks.join('')}`, 'utf8');
    assert.equal(verifyFullInjectionInTranscript(largeFile, 1), 'unknown');

    // Negative minStepIndex (-1) on multi-turn session fails open to unknown to avoid matching turn 1
    assert.equal(verifyFullInjectionInTranscript(recoveredFile, -1, { isMultiTurn: false }), 'found');
    assert.equal(verifyFullInjectionInTranscript(recoveredFile, -1, { isMultiTurn: true }), 'unknown');
  });

  it('computeDeliveryStatus covers all states in both en and zh-CN', () => {
    // 1. inactive (vanilla & paused)
    const inactiveEn = computeDeliveryStatus({ resolved: { active: false, paused: false }, runtime: null, lang: 'en' });
    assert.equal(inactiveEn.state, 'inactive');
    assert.equal(inactiveEn.tone, 'muted');
    assert.match(inactiveEn.label, /Vanilla/);

    const pausedZh = computeDeliveryStatus({ resolved: { active: false, paused: true }, runtime: null, lang: 'zh-CN' });
    assert.equal(pausedZh.state, 'inactive');
    assert.match(pausedZh.detail, /暂停扮演/);

    // 2. pending_clear
    const clearEn = computeDeliveryStatus({
      resolved: { active: false, conversationId: 'c1' },
      runtime: { ...createDefaultRuntime('c1'), active: true, hash: 'h1' },
      lang: 'en',
    });
    assert.equal(clearEn.state, 'pending_clear');
    assert.equal(clearEn.tone, 'pending');

    // 3. blank-chat draft / no conversationId
    const draftZh = computeDeliveryStatus({
      resolved: { active: true, conversationId: '', isDraft: true },
      runtime: null,
      lang: 'zh-CN',
    });
    assert.equal(draftZh.state, 'pending_inject');
    assert.equal(draftZh.shortLabel, '已就绪');

    // 4. pending_inject on switch or reanchor
    const reanchorEn = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 2 },
      runtime: { ...createDefaultRuntime('c1'), active: true, hash: 'h1', lastReanchorToken: 1 },
      lang: 'en',
    });
    assert.equal(reanchorEn.state, 'pending_inject');
    assert.equal(reanchorEn.tone, 'pending');
    assert.match(reanchorEn.detail, /re-anchor/);
    const resolved = { active: true, conversationId: 'c1', hash: 'new' };
    const pending = computeDeliveryStatus({ resolved, lang: 'zh-CN' });
    assert.equal(pending.shortLabel, '待注入');
    assert.match(pending.detail, /暂无有效的注入记录/);
    const switched = computeDeliveryStatus({ resolved, runtime: { active: true, hash: 'old' }, lang: 'zh-CN' });
    assert.match(switched.detail, /已变更/);

    // 5. verified via runtime.lastFullInjectVerified or transcript
    const verifiedZh = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: {
        ...createDefaultRuntime('c1'),
        active: true,
        hash: 'h1',
        lastReanchorToken: 0,
        lastFullInjectStep: 4,
        lastFullInjectVerified: true,
        userTurnCount: 2,
      },
      lang: 'zh-CN',
    });
    assert.equal(verifiedZh.state, 'verified');
    assert.equal(verifiedZh.tone, 'ok');
    assert.match(verifiedZh.detail, /第 4 步/);

    // 6. drop_detected (retrying vs exhausted)
    const droppedPath = path.join(tmpRoot, 'drop-status.jsonl');
    fs.writeFileSync(
      droppedPath,
      `${JSON.stringify({ step_index: 3, type: 'PLANNER_RESPONSE', content: 'no soul' })}\n`,
      'utf8',
    );
    const retryingEn = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: {
        ...createDefaultRuntime('c1'),
        active: true,
        hash: 'h1',
        lastFullInjectStep: 2,
        lastFullInjectVerified: false,
        dropRetryCount: 0,
      },
      transcriptPath: droppedPath,
      lang: 'en',
    });
    assert.equal(retryingEn.state, 'drop_detected');
    assert.equal(retryingEn.tone, 'error');
    assert.match(retryingEn.label, /Retrying next/);

    const exhaustedEn = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: {
        ...createDefaultRuntime('c1'),
        active: true,
        hash: 'h1',
        lastFullInjectStep: 2,
        lastFullInjectVerified: false,
        dropRetryCount: 1,
      },
      transcriptPath: droppedPath,
      lang: 'en',
    });
    assert.equal(exhaustedEn.state, 'drop_detected');
    assert.match(exhaustedEn.label, /Check settings/);

    // 7. injected_unverified (transcript unavailable)
    const unverifiedEn = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: { ...createDefaultRuntime('c1'), active: true, hash: 'h1', lastFullInjectStep: 1 },
      transcriptPath: path.join(tmpRoot, 'missing.jsonl'),
      lang: 'en',
    });
    assert.equal(unverifiedEn.state, 'injected_unverified');
    assert.equal(unverifiedEn.tone, 'ok');

    // 8. Multi-turn switch with missing initialNumSteps (lastFullInjectStep === -1) fails open to injected_unverified
    const multiTurnTranscript = path.join(tmpRoot, 'multi-turn.jsonl');
    fs.writeFileSync(
      multiTurnTranscript,
      [
        JSON.stringify({ step_index: 0, type: 'SYSTEM_MESSAGE', content: '<agy_soul mode="companion">old</agy_soul>' }),
        JSON.stringify({ step_index: 4, type: 'USER_INPUT', content: 'after switch' }),
        JSON.stringify({ step_index: 5, type: 'PLANNER_RESPONSE', content: 'dropped switch' }),
      ].join('\n') + '\n',
      'utf8',
    );
    const multiTurnUnknown = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h2', reanchorToken: 0 },
      runtime: {
        ...createDefaultRuntime('c1'),
        active: true,
        hash: 'h2',
        lastFullInjectStep: -1,
        lastFullInjectVerified: false,
        userTurnCount: 2,
      },
      transcriptPath: multiTurnTranscript,
      lang: 'en',
    });
    assert.equal(multiTurnUnknown.state, 'injected_unverified');
  });
});
