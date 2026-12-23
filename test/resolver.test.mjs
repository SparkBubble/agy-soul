import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { computeConfigHash, resolveEffectiveConfig } from '../core/resolver.mjs';
import { ensureDataStore, saveCard, savePair, setBindingScope } from '../core/store.mjs';

describe('core/resolver', () => {
  let tmpDir;
  let opts;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-resolver-'));
    opts = { dataDir: tmpDir };
    ensureDataStore(opts);

    saveCard(
      'character',
      {
        id: 'luna',
        meta: { name: '露娜', defaultMode: 'companion', anchor: '露娜锚点' },
        body: '我是{{char}}，陪{{user}}写代码。',
      },
      opts,
    );
    saveCard(
      'character',
      {
        id: 'sora',
        meta: { name: '苍', defaultMode: 'immersive', anchor: '苍锚点' },
        body: '我是茶馆掌柜{{char}}。',
      },
      opts,
    );
    saveCard(
      'user',
      {
        id: 'traveler',
        meta: { name: '旅人' },
        body: '偏爱简洁设计。',
      },
      opts,
    );
    savePair('luna', 'traveler', '彼此互称搭档。', opts);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns inactive vanilla state when nothing is bound', () => {
    const res = resolveEffectiveConfig({ conversationId: 'c1', workspacePath: '/ws/a', opts });
    assert.equal(res.active, false);
    assert.equal(res.paused, false);
    assert.equal(res.hash, '');
    assert.equal(res.character, null);
    assert.equal(res.user, null);
    assert.equal(res.pair, null);
    assert.equal(res.mode, undefined);
    assert.equal(res.source, 'none');
  });

  it('applies 3-tier inheritance: conversation > workspace > global', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, opts);
    setBindingScope({ scope: 'workspace', workspacePath: '/ws/a/', patch: { characterId: 'sora' } }, opts);

    // Workspace overrides character, inherits user from global
    const wsRes = resolveEffectiveConfig({ conversationId: 'c1', workspacePath: '/ws/a', opts });
    assert.equal(wsRes.active, true);
    assert.equal(wsRes.characterId, 'sora');
    assert.equal(wsRes.userId, 'traveler');
    assert.equal(wsRes.mode, undefined);
    assert.equal(wsRes.sources.character, 'workspace');
    assert.equal(wsRes.sources.user, 'global');
    assert.equal(wsRes.sources.mode, undefined);
    assert.equal(wsRes.source, 'workspace');
    assert.equal(wsRes.pair, null); // no sora__traveler pair

    // Conversation overrides character back to luna & loads pair luna__traveler
    setBindingScope({ scope: 'conversation', conversationId: 'c1', patch: { characterId: 'luna', mode: 'immersive' } }, opts);
    const convRes = resolveEffectiveConfig({ conversationId: 'c1', workspacePath: '/ws/a', opts });
    assert.equal(convRes.characterId, 'luna');
    assert.equal(convRes.userId, 'traveler');
    assert.equal(convRes.mode, undefined);
    assert.equal(convRes.sources.character, 'conversation');
    assert.equal(convRes.sources.mode, undefined);
    assert.equal(convRes.source, 'conversation');
    assert.equal(convRes.pair?.body, '彼此互称搭档。');
  });

  it('supports tri-state explicit null forcing vanilla even when parent scope binds cards', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, opts);
    setBindingScope({ scope: 'conversation', conversationId: 'c-vanilla', patch: { characterId: null, userId: null } }, opts);

    const res = resolveEffectiveConfig({ conversationId: 'c-vanilla', workspacePath: '/ws/any', opts });
    assert.equal(res.active, false);
    assert.equal(res.characterId, null);
    assert.equal(res.userId, null);
    assert.equal(res.hash, '');
    assert.equal(res.sources.character, 'conversation');
  });

  it('degrades missing cards gracefully with warnings instead of throwing', () => {
    const bindings = {
      version: 1,
      global: { characterId: 'deleted-char', userId: 'traveler', mode: 'immersive' },
      workspaces: {},
      conversations: {},
      favorites: [],
    };
    const res = resolveEffectiveConfig({ conversationId: 'c1', bindings, opts });
    assert.equal(res.active, true); // user card still valid
    assert.equal(res.character, null);
    assert.equal(res.characterId, null);
    assert.equal(res.userId, 'traveler');
    // A legacy mode must not change a user-only selection.
    assert.equal(res.mode, undefined);
    assert.equal(res.warnings.length, 1);
    assert.equal(res.warnings[0].code, 'MISSING_CHARACTER_CARD');

    // Both missing -> inactive
    const bothMissing = resolveEffectiveConfig({
      conversationId: 'c2',
      bindings: { ...bindings, global: { characterId: 'ghost-c', userId: 'ghost-u', mode: null } },
      opts,
    });
    assert.equal(bothMissing.active, false);
    assert.equal(bothMissing.hash, '');
    assert.equal(bothMissing.warnings.length, 2);
  });

  it('short-circuits paused conversations to active=false while retaining inherited UI metadata', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, opts);
    setBindingScope({ scope: 'conversation', conversationId: 'c-paused', patch: { paused: true } }, opts);

    const res = resolveEffectiveConfig({ conversationId: 'c-paused', opts });
    assert.equal(res.active, false);
    assert.equal(res.paused, true);
    assert.equal(res.hash, '');
    // Inherited cards retained for Soul Studio status display
    assert.equal(res.character?.name, '露娜');
    assert.equal(res.user?.name, '旅人');
    assert.equal(res.pair?.body, '彼此互称搭档。');
    assert.equal(res.sources.character, 'global');
  });

  it('computes deterministic SHA-256 hash that responds to content and memory but ignores legacy mode and timestamps', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, opts);
    const r1 = resolveEffectiveConfig({ conversationId: 'c1', opts });
    const r2 = resolveEffectiveConfig({ conversationId: 'c1', opts });
    assert.equal(r1.hash.length, 64);
    assert.equal(r1.hash, r2.hash);

    // Changing only card updatedAt / tagline / anchor does NOT change hash
    saveCard(
      'character',
      { id: 'luna', meta: { name: '露娜', tagline: 'New tagline', anchor: 'New anchor' }, body: '我是{{char}}，陪{{user}}写代码。' },
      opts,
    );
    const r3 = resolveEffectiveConfig({ conversationId: 'c1', opts });
    assert.equal(r3.hash, r1.hash);

    setBindingScope({ scope: 'conversation', conversationId: 'c1', patch: { mode: 'immersive' } }, opts);
    saveCard('character', { id: 'luna', meta: { defaultMode: 'immersive' } }, opts);
    const legacy = resolveEffectiveConfig({ conversationId: 'c1', opts });
    assert.equal(legacy.hash, r1.hash);
    assert.equal(legacy.source, 'global');
    assert.equal(computeConfigHash({ active: true, mode: 'immersive' }), computeConfigHash({ active: true }));

    // Changing body changes hash
    saveCard('character', { id: 'luna', meta: { name: '露娜' }, body: '全新正文内容。' }, opts);
    const r4 = resolveEffectiveConfig({ conversationId: 'c1', opts });
    assert.notEqual(r4.hash, r1.hash);

    // Changing memorySnapshotHash changes hash
    const r5 = resolveEffectiveConfig({ conversationId: 'c1', memorySnapshotHash: 'mem-v2', opts });
    assert.notEqual(r5.hash, r4.hash);

    // Direct computeConfigHash on inactive returns ''
    assert.equal(computeConfigHash({ active: false }), '');
  });

  it('applies draftOverride when conversationId is empty or unbound, and ignores it when conversation has explicit binding', () => {
    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, opts);

    // 1. Empty conversationId (new-chat blank page) with draftOverride
    const draft = {
      token: 'draft_001',
      workspacePath: '/ws/a',
      characterId: 'sora',
    };
    const blankRes = resolveEffectiveConfig({
      conversationId: '',
      workspacePath: '/ws/a',
      draftOverride: draft,
      opts,
    });
    assert.equal(blankRes.active, true);
    assert.equal(blankRes.characterId, 'sora');
    assert.equal(blankRes.userId, 'traveler');
    assert.equal(blankRes.mode, undefined);
    assert.equal(blankRes.source, 'draft');
    assert.equal(blankRes.sources.character, 'draft');
    assert.equal(blankRes.sources.user, 'global');
    assert.equal(blankRes.isDraft, true);
    assert.equal(blankRes.draftToken, 'draft_001');

    // 2. Unbound conversationId applies draftOverride
    const unboundRes = resolveEffectiveConfig({
      conversationId: 'conv-unbound',
      workspacePath: '/ws/a',
      draftOverride: draft,
      opts,
    });
    assert.equal(unboundRes.characterId, 'sora');
    assert.equal(unboundRes.source, 'draft');
    assert.equal(unboundRes.isDraft, true);
    assert.equal(unboundRes.draftToken, 'draft_001');

    // 3. Explicit vanilla draftOverride forces inactive over global binding
    const vanillaDraftRes = resolveEffectiveConfig({
      conversationId: '',
      workspacePath: '/ws/a',
      draftOverride: { token: 'draft_vanilla', characterId: null, userId: null },
      opts,
    });
    assert.equal(vanillaDraftRes.active, false);
    assert.equal(vanillaDraftRes.characterId, null);
    assert.equal(vanillaDraftRes.userId, null);
    assert.equal(vanillaDraftRes.source, 'draft');
    assert.equal(vanillaDraftRes.sources.character, 'draft');
    assert.equal(vanillaDraftRes.isDraft, true);
    assert.equal(vanillaDraftRes.draftToken, 'draft_vanilla');

    // 4. Mode-only draftOverride is inert and cannot claim a new chat
    const modeDraftRes = resolveEffectiveConfig({
      conversationId: '',
      workspacePath: '/ws/a',
      draftOverride: { token: 'draft_mode', mode: 'immersive' },
      opts,
    });
    assert.equal(modeDraftRes.active, true);
    assert.equal(modeDraftRes.characterId, 'luna');
    assert.equal(modeDraftRes.mode, undefined);
    assert.equal(modeDraftRes.source, 'global');
    assert.equal(modeDraftRes.sources.character, 'global');
    assert.equal(modeDraftRes.sources.mode, undefined);
    assert.equal(modeDraftRes.isDraft, false);
    assert.equal(modeDraftRes.draftToken, '');

    // 5. Conversation with explicit binding ignores draftOverride
    setBindingScope({ scope: 'conversation', conversationId: 'conv-bound', patch: { characterId: 'luna' } }, opts);
    const boundRes = resolveEffectiveConfig({
      conversationId: 'conv-bound',
      workspacePath: '/ws/a',
      draftOverride: draft,
      opts,
    });
    assert.equal(boundRes.characterId, 'luna');
    assert.equal(boundRes.source, 'conversation');
    assert.equal(boundRes.isDraft, false);
    assert.equal(boundRes.draftToken, '');
  });
});
