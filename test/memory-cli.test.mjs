import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildMemorySnapshot,
  getMemoryBundle,
  getPairCoreMemory,
  getSharedMemory,
  listJournalEntries,
} from '../core/memory.mjs';
import { getPaths } from '../core/paths.mjs';
import { resolveEffectiveConfig } from '../core/resolver.mjs';
import {
  DEFAULT_SETTINGS,
  ensureDataStore,
  readBindings,
  saveCard,
  setBindingScope,
  setPendingDraft,
  writeRuntime,
} from '../core/store.mjs';
import { runMemoryCli } from '../scripts/memory-cli.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI_SCRIPT = path.join(REPO_ROOT, 'scripts', 'memory-cli.mjs');

describe('scripts/memory-cli (resolve, --conv auto-resolution, mismatch & card guards)', () => {
  let tmpRoot;
  let dataDir;
  let storeOpts;
  let cliEnv;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-memcli-'));
    dataDir = path.join(tmpRoot, 'data');
    storeOpts = { dataDir };
    cliEnv = { ...process.env, AGY_SOUL_DATA_DIR: dataDir };
    ensureDataStore(storeOpts);

    saveCard(
      'character',
      {
        id: 'char-61442dd4',
        meta: { name: 'Guide Alpha', defaultMode: 'companion' },
        body: 'Primary test character.',
      },
      storeOpts,
    );
    saveCard(
      'character',
      {
        id: 'char-legacy',
        meta: { name: 'Legacy Character', defaultMode: 'immersive' },
        body: 'Older character card.',
      },
      storeOpts,
    );
    saveCard(
      'user',
      {
        id: 'user-active',
        meta: { name: 'Active User' },
        body: 'Active user profile.',
      },
      storeOpts,
    );
    saveCard(
      'user',
      {
        id: 'user-legacy',
        meta: { name: 'Legacy User' },
        body: 'Older user profile.',
      },
      storeOpts,
    );
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  async function execInProc(args, readStdin) {
    return runMemoryCli(['--data-dir', dataDir, ...args], readStdin ? { readStdin } : undefined);
  }

  function execSubprocess(args, input = '') {
    return spawnSync(process.execPath, [CLI_SCRIPT, '--data-dir', dataDir, ...args], {
      input,
      env: cliEnv,
      encoding: 'utf8',
    });
  }

  it('resolves active conversation bindings across conversation, workspace (runtime & flag), global, draft, runtime fallback, paused, vanilla, and character-only modes', async () => {
    const wsPath = path.join(tmpRoot, 'workspace-proj');

    // 1. Global default
    setBindingScope(
      { scope: 'global', patch: { characterId: 'char-legacy', userId: 'user-legacy' } },
      storeOpts,
    );
    const globalRes = JSON.parse((await execInProc(['resolve', '--conv', 'conv-global', '--json'])).stdout);
    assert.equal(globalRes.ok, true);
    assert.equal(globalRes.active, true);
    assert.equal(globalRes.paused, false);
    assert.equal(globalRes.characterId, 'char-legacy');
    assert.equal(globalRes.characterName, 'Legacy Character');
    assert.equal(globalRes.userId, 'user-legacy');
    assert.equal(globalRes.memoryUserId, 'user-legacy');
    assert.equal(globalRes.userName, 'Legacy User');
    assert.equal(globalRes.mode, undefined);
    assert.equal(globalRes.source, 'global');
    assert.equal(globalRes.pairKey, 'char-legacy__user-legacy');

    // 2. Workspace binding via explicit --workspace flag (no runtime file needed)
    setBindingScope(
      {
        scope: 'workspace',
        workspacePath: wsPath,
        patch: { characterId: 'char-61442dd4', userId: 'user-active', mode: 'companion' },
      },
      storeOpts,
    );
    const wsFlagRes = JSON.parse(
      (await execInProc(['resolve', '--conv', 'conv-ws-flag', '--workspace', wsPath, '--json'])).stdout,
    );
    assert.equal(wsFlagRes.active, true);
    assert.equal(wsFlagRes.characterId, 'char-61442dd4');
    assert.equal(wsFlagRes.userId, 'user-active');
    assert.equal(wsFlagRes.memoryUserId, 'user-active');
    assert.equal(wsFlagRes.source, 'workspace');
    assert.equal(wsFlagRes.pairKey, 'char-61442dd4__user-active');

    // 3. Workspace binding discovered automatically via runtime.workspacePath (no --workspace flag)
    writeRuntime(
      'conv-ws-rt',
      {
        active: true,
        workspacePath: wsPath,
        characterId: 'char-61442dd4',
        userId: 'user-active',
      },
      storeOpts,
    );
    const wsRtRes = JSON.parse((await execInProc(['resolve', '--conv', 'conv-ws-rt', '--json'])).stdout);
    assert.equal(wsRtRes.active, true);
    assert.equal(wsRtRes.characterId, 'char-61442dd4');
    assert.equal(wsRtRes.userId, 'user-active');
    assert.equal(wsRtRes.source, 'workspace');
    assert.equal(wsRtRes.pairKey, 'char-61442dd4__user-active');

    // 4. Conversation binding overrides workspace & global
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: 'conv-explicit',
        patch: { characterId: 'char-61442dd4', userId: 'user-active', mode: 'immersive' },
      },
      storeOpts,
    );
    const convRes = JSON.parse((await execInProc(['resolve', '--conv', 'conv-explicit', '--json'])).stdout);
    assert.equal(convRes.active, true);
    assert.equal(convRes.characterId, 'char-61442dd4');
    assert.equal(convRes.userId, 'user-active');
    assert.equal(convRes.mode, undefined);
    assert.equal(convRes.source, 'conversation');
    assert.equal(convRes.pairKey, 'char-61442dd4__user-active');

    // Human-readable resolve output includes key fields
    const convText = (await execInProc(['resolve', '--conv', 'conv-explicit'])).stdout;
    assert.match(convText, /conversationId: conv-explicit/);
    assert.match(convText, /characterId: char-61442dd4 \(Guide Alpha\)/);
    assert.match(convText, /userId: user-active \(Active User\)/);
    assert.match(convText, /pairKey: char-61442dd4__user-active/);

    // 5. Paused conversation
    setBindingScope(
      { scope: 'conversation', conversationId: 'conv-paused', patch: { paused: true } },
      storeOpts,
    );
    const pausedRes = JSON.parse((await execInProc(['resolve', '--conv', 'conv-paused', '--json'])).stdout);
    assert.equal(pausedRes.active, false);
    assert.equal(pausedRes.paused, true);

    // 6. Explicit vanilla override (must NOT resurrect stale runtime)
    writeRuntime(
      'conv-vanilla-override',
      {
        active: true,
        characterId: 'char-legacy',
        userId: 'user-legacy',
      },
      storeOpts,
    );
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: 'conv-vanilla-override',
        patch: { characterId: null, userId: null },
      },
      storeOpts,
    );
    const vanillaOverrideRes = JSON.parse(
      (await execInProc(['resolve', '--conv', 'conv-vanilla-override', '--json'])).stdout,
    );
    assert.equal(vanillaOverrideRes.active, false);
    assert.equal(vanillaOverrideRes.paused, false);
    assert.equal(vanillaOverrideRes.characterId, null);
    assert.equal(vanillaOverrideRes.userId, null);
    assert.equal(vanillaOverrideRes.pairKey, null);

    // 7. Character-only mode (character active, no user card -> memoryUserId=null, pairKey=null)
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: 'conv-char-only',
        patch: { characterId: 'char-61442dd4', userId: null },
      },
      storeOpts,
    );
    const charOnlyRes = JSON.parse(
      (await execInProc(['resolve', '--conv', 'conv-char-only', '--json'])).stdout,
    );
    assert.equal(charOnlyRes.active, true);
    assert.equal(charOnlyRes.characterId, 'char-61442dd4');
    assert.equal(charOnlyRes.userId, null);
    assert.equal(charOnlyRes.memoryUserId, null);
    assert.equal(charOnlyRes.pairKey, null);

    // 8. Clear global to test pure vanilla, claimed pendingDraft, and runtime fallback
    setBindingScope({ scope: 'global', patch: { characterId: null, userId: null } }, storeOpts);
    const pureVanillaRes = JSON.parse(
      (await execInProc(['resolve', '--conv', 'conv-unbound', '--json'])).stdout,
    );
    assert.equal(pureVanillaRes.active, false);
    assert.equal(pureVanillaRes.paused, false);
    assert.equal(pureVanillaRes.source, 'none');
    assert.equal(pureVanillaRes.pairKey, null);

    // 9. Hook-claimed pendingDraft before Sidecar materialization despite an old mode-only record
    setBindingScope({
      scope: 'conversation', conversationId: 'conv-draft-claimed', patch: { mode: 'immersive' },
    }, storeOpts);
    const { draft } = setPendingDraft(
      { patch: { characterId: 'char-61442dd4', userId: 'user-active', mode: 'companion' } },
      storeOpts,
    );
    writeRuntime(
      'conv-draft-claimed',
      {
        active: true,
        characterId: 'char-61442dd4',
        userId: 'user-active',
        claimedDraftToken: draft.token,
      },
      storeOpts,
    );
    const draftRes = JSON.parse(
      (await execInProc(['resolve', '--conv', 'conv-draft-claimed', '--json'])).stdout,
    );
    assert.equal(draftRes.active, true);
    assert.equal(draftRes.characterId, 'char-61442dd4');
    assert.equal(draftRes.userId, 'user-active');
    assert.equal(draftRes.source, 'draft');
    assert.equal(draftRes.pairKey, 'char-61442dd4__user-active');

    // 10. Runtime fallback when bindings have no match and runtime recorded valid active IDs
    writeRuntime(
      'conv-runtime-fallback',
      {
        active: true,
        characterId: 'char-61442dd4',
        userId: 'user-active',
        mode: 'immersive',
      },
      storeOpts,
    );
    const rtFallbackRes = JSON.parse(
      (await execInProc(['resolve', '--conv', 'conv-runtime-fallback', '--json'])).stdout,
    );
    assert.equal(rtFallbackRes.active, true);
    assert.equal(rtFallbackRes.characterId, 'char-61442dd4');
    assert.equal(rtFallbackRes.userId, 'user-active');
    assert.equal(rtFallbackRes.mode, undefined);
    assert.equal(rtFallbackRes.source, 'runtime');
    assert.equal(rtFallbackRes.pairKey, 'char-61442dd4__user-active');
  });

  it('never revives the last injected pair after clearing a global or workspace binding', async () => {
    const pair = { characterId: 'char-legacy', userId: 'user-legacy' };
    const workspacePath = path.join(tmpRoot, 'ws');
    for (const scope of ['global', 'workspace']) {
      const id = `previous-${scope}`;
      const context = scope === 'workspace' ? { workspacePath } : {};
      setBindingScope({ scope, ...context, patch: pair }, storeOpts);
      writeRuntime(id, { ...pair, ...context, active: true, hash: 'previous-injection' }, storeOpts);
      setBindingScope({ scope, ...context, patch: { characterId: null, userId: null } }, storeOpts);
      const current = JSON.parse((await execInProc(['resolve', '--conv', id, '--json'])).stdout);
      assert.equal(current.active, false);
      await assert.rejects(
        () => execInProc(['add-journal', '--conv', id, '--content', 'Must not be stored']),
        { code: 'ERR_CONVERSATION_INACTIVE' },
      );
    }
    assert.deepEqual(listJournalEntries(pair.characterId, pair.userId, storeOpts), []);
  });

  it('auto-resolves active pair across add-journal, set-core, set-shared, list, pin, and delete-journal using --conv alone and matches Soul Studio getMemoryBundle', async () => {
    const convId = 'conv-auto-full';
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: convId,
        patch: { characterId: 'char-61442dd4', userId: 'user-active' },
      },
      storeOpts,
    );

    // 1. add-journal --conv (omitting --char and --user)
    const addRes = JSON.parse(
      (
        await execInProc([
          'add-journal',
          '--conv',
          convId,
          '--content',
          'Remembered our module boundary agreement today.',
          '--tags',
          'architecture,agreement',
          '--json',
        ])
      ).stdout,
    );
    assert.equal(addRes.ok, true);
    assert.equal(addRes.characterId, 'char-61442dd4');
    assert.equal(addRes.userId, 'user-active');
    assert.equal(addRes.pairKey, 'char-61442dd4__user-active');
    assert.equal(addRes.source, 'conversation');
    assert.equal(addRes.entry.conv, convId);
    assert.ok(addRes.filePath.includes(`char-61442dd4__user-active`));

    // Text output also prints target IDs & filePath clearly
    const addText = (
      await execInProc([
        'add-journal',
        '--conv',
        convId,
        '--content',
        'Second journal entry via text mode.',
        '--tags',
        'daily',
      ])
    ).stdout;
    assert.match(addText, /char-61442dd4 × user-active/);
    assert.match(addText, /pairKey: char-61442dd4__user-active/);
    assert.match(addText, /journal\.md/);

    // 2. set-core --conv (set + append)
    const coreRes = JSON.parse(
      (await execInProc(['set-core', '--conv', convId, '--content', 'Prefers clean zero-dep modules.', '--json']))
        .stdout,
    );
    assert.equal(coreRes.characterId, 'char-61442dd4');
    assert.equal(coreRes.userId, 'user-active');
    assert.equal(coreRes.pairKey, 'char-61442dd4__user-active');
    assert.ok(coreRes.filePath.includes(`char-61442dd4__user-active`));
    await execInProc(['set-core', '--conv', convId, '--append', 'Values concise reviews.']);
    assert.match(getPairCoreMemory('char-61442dd4', 'user-active', storeOpts).content, /Values concise reviews/);

    // 3. set-shared --conv (set + append)
    const sharedRes = JSON.parse(
      (await execInProc(['set-shared', '--conv', convId, '--content', 'Uses Node 22+ ESM.', '--json'])).stdout,
    );
    assert.equal(sharedRes.userId, 'user-active');
    assert.ok(sharedRes.filePath.endsWith(path.join('memory-v2', 'shared', 'user-active.md')));
    await execInProc(['set-shared', '--conv', convId, '--append', 'Prefers English default UI.']);
    assert.match(getSharedMemory('user-active', storeOpts).content, /English default UI/);

    // 4. Verify Soul Studio's exact reader (getMemoryBundle) & hook snapshot (buildMemorySnapshot) read the exact written entries!
    const bundle = getMemoryBundle({ characterId: 'char-61442dd4', userId: 'user-active' }, storeOpts);
    assert.equal(bundle.stats.journalCount, 2);
    assert.equal(bundle.journal.some((e) => e.id === addRes.entry.id), true);
    assert.match(bundle.core.content, /Prefers clean zero-dep modules/);
    assert.match(bundle.shared.content, /Uses Node 22\+ ESM/);

    const resolved = resolveEffectiveConfig({
      conversationId: convId,
      bindings: readBindings(storeOpts),
      settings: DEFAULT_SETTINGS,
      opts: storeOpts,
    });
    const snap = buildMemorySnapshot({ resolved, settings: DEFAULT_SETTINGS, opts: storeOpts });
    assert.ok(snap.memoryBlock.includes('Remembered our module boundary agreement today.'));
    assert.equal(listJournalEntries('char-legacy', 'user-legacy', storeOpts).length, 0);

    // 5. list --conv (json + text)
    const listJson = JSON.parse(
      (await execInProc(['list', '--conv', convId, '--tag', 'architecture', '--json'])).stdout,
    );
    assert.equal(listJson.ok, true);
    assert.equal(listJson.characterId, 'char-61442dd4');
    assert.equal(listJson.userId, 'user-active');
    assert.equal(listJson.pairKey, 'char-61442dd4__user-active');
    assert.ok(listJson.filePath.includes(`char-61442dd4__user-active`));
    assert.equal(listJson.journal.length, 1);
    assert.equal(listJson.journal[0].id, addRes.entry.id);

    const listText = (await execInProc(['list', '--conv', convId])).stdout;
    assert.match(listText, /char-61442dd4 × user-active/);
    assert.match(listText, /pairKey: char-61442dd4__user-active/);

    // 6. pin --conv (pin + unpin)
    const pinRes = JSON.parse(
      (await execInProc(['pin', '--conv', convId, '--id', addRes.entry.id, '--json'])).stdout,
    );
    assert.equal(pinRes.characterId, 'char-61442dd4');
    assert.equal(pinRes.userId, 'user-active');
    assert.equal(pinRes.pairKey, 'char-61442dd4__user-active');
    assert.equal(pinRes.entry.pinned, true);
    assert.ok(pinRes.filePath.includes(`char-61442dd4__user-active`));

    const unpinText = (await execInProc(['pin', '--conv', convId, '--id', addRes.entry.id, '--unpin'])).stdout;
    assert.match(unpinText, /char-61442dd4 × user-active/);

    // 7. delete-journal --conv
    const delRes = JSON.parse(
      (await execInProc(['delete-journal', '--conv', convId, '--id', addRes.entry.id, '--json'])).stdout,
    );
    assert.equal(delRes.deleted, true);
    assert.equal(delRes.characterId, 'char-61442dd4');
    assert.equal(delRes.userId, 'user-active');
    assert.equal(delRes.pairKey, 'char-61442dd4__user-active');
    assert.equal(delRes.remaining, 1);
    assert.ok(delRes.filePath.includes(`char-61442dd4__user-active`));

    // Single-Writer check: CLI never creates files under runtime/
    assert.deepEqual(fs.readdirSync(getPaths(storeOpts).runtimeDir), []);
  });

  it('rejects mismatched --char/--user against active --conv with ERR_PAIR_MISMATCH and allows explicit --force override', async () => {
    const convId = 'conv-mismatch';
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: convId,
        patch: { characterId: 'char-61442dd4', userId: 'user-active' },
      },
      storeOpts,
    );

    // Mismatch on both --char and --user
    await assert.rejects(
      () =>
        execInProc([
          'add-journal',
          '--conv',
          convId,
          '--char',
          'char-legacy',
          '--user',
          'user-legacy',
          '--content',
          'Should not land in legacy pair.',
        ]),
      (err) => {
        assert.equal(err.code, 'ERR_PAIR_MISMATCH');
        assert.match(err.message, /ERR_PAIR_MISMATCH/);
        assert.match(err.message, /char-legacy/);
        assert.match(err.message, /user-legacy/);
        assert.match(err.message, /char-61442dd4/);
        assert.match(err.message, /user-active/);
        assert.match(err.message, /--force/);
        return true;
      },
    );
    assert.equal(listJournalEntries('char-legacy', 'user-legacy', storeOpts).length, 0);

    // Mismatch on single flag (--char only) or set-shared (--user mismatch)
    await assert.rejects(
      () =>
        execInProc([
          'set-core',
          '--conv',
          convId,
          '--char',
          'char-legacy',
          '--content',
          'Wrong char core.',
        ]),
      /ERR_PAIR_MISMATCH/,
    );
    await assert.rejects(
      () =>
        execInProc([
          'set-shared',
          '--conv',
          convId,
          '--user',
          'user-legacy',
          '--content',
          'Wrong user shared.',
        ]),
      /ERR_PAIR_MISMATCH/,
    );
    await assert.rejects(
      () => execInProc(['list', '--conv', convId, '--char', 'char-legacy', '--user', 'user-legacy']),
      /ERR_PAIR_MISMATCH/,
    );

    // Subprocess --json surfaces structured error code and non-zero exit code
    const subFail = execSubprocess([
      'add-journal',
      '--conv',
      convId,
      '--char',
      'char-legacy',
      '--user',
      'user-legacy',
      '--content',
      'Subprocess mismatch.',
      '--json',
    ]);
    assert.equal(subFail.status, 1);
    const parsedFail = JSON.parse(subFail.stdout);
    assert.equal(parsedFail.ok, false);
    assert.equal(parsedFail.code, 'ERR_PAIR_MISMATCH');
    assert.match(parsedFail.error, /char-61442dd4/);

    // Explicit --force overrides mismatch intentionally
    const forced = JSON.parse(
      (
        await execInProc([
          'add-journal',
          '--conv',
          convId,
          '--char',
          'char-legacy',
          '--user',
          'user-legacy',
          '--content',
          'Intentional cross-pair note.',
          '--force',
          '--json',
        ])
      ).stdout,
    );
    assert.equal(forced.ok, true);
    assert.equal(forced.characterId, 'char-legacy');
    assert.equal(forced.userId, 'user-legacy');
    assert.equal(forced.pairKey, 'char-legacy__user-legacy');
    assert.equal(listJournalEntries('char-legacy', 'user-legacy', storeOpts).length, 1);
  });

  it('uses local memory for a lone character and guards inactive, paused and user-only chats', async () => {
    // Inactive / unbound conversation
    await assert.rejects(
      () =>
        execInProc([
          'add-journal',
          '--conv',
          'conv-inactive',
          '--content',
          'Must not guess pair.',
        ]),
      (err) => err.code === 'ERR_CONVERSATION_INACTIVE',
    );
    await assert.rejects(
      () => execInProc(['list', '--conv', 'conv-inactive']),
      (err) => err.code === 'ERR_CONVERSATION_INACTIVE',
    );

    // Paused conversation
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: 'conv-paused',
        patch: { characterId: 'char-61442dd4', userId: 'user-active', paused: true },
      },
      storeOpts,
    );
    await assert.rejects(
      () =>
        execInProc([
          'add-journal',
          '--conv',
          'conv-paused',
          '--content',
          'Must not write while paused.',
        ]),
      (err) => err.code === 'ERR_CONVERSATION_INACTIVE',
    );

    // Character-only conversation has a private local identity and no shared facts.
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: 'conv-char-only',
        patch: { characterId: 'char-61442dd4', userId: null },
      },
      storeOpts,
    );
    await execInProc(['add-journal', '--conv', 'conv-char-only', '--content', 'No user card active.']);
    const local = JSON.parse((await execInProc(['list', '--conv', 'conv-char-only', '--json'])).stdout);
    assert.equal(local.userId, null);
    assert.equal(local.pairKey, null);
    assert.equal(local.journal[0].content, 'No user card active.');
    assert.equal(local.filePath, path.join(dataDir, 'memory-v2', 'local', 'char-61442dd4', 'journal.md'));
    await assert.rejects(
      () =>
        execInProc([
          'set-shared',
          '--conv',
          'conv-char-only',
          '--content',
          'No user card active.',
        ]),
      (err) => err.code === 'ERR_UNRESOLVED_USER',
    );

    // User-only conversation (no character card active -> pair commands fail cleanly, set-shared succeeds!)
    setBindingScope(
      {
        scope: 'conversation',
        conversationId: 'conv-user-only',
        patch: { characterId: null, userId: 'user-active' },
      },
      storeOpts,
    );
    await assert.rejects(
      () =>
        execInProc([
          'add-journal',
          '--conv',
          'conv-user-only',
          '--content',
          'No character card active.',
        ]),
      (err) => err.code === 'ERR_UNRESOLVED_PAIR',
    );
    const sharedUserOnly = JSON.parse(
      (
        await execInProc([
          'set-shared',
          '--conv',
          'conv-user-only',
          '--content',
          'User-only shared fact.',
          '--json',
        ])
      ).stdout,
    );
    assert.equal(sharedUserOnly.ok, true);
    assert.equal(sharedUserOnly.userId, 'user-active');
  });

  it('rejects unknown card IDs when real cards exist on disk and allows --force bypass, and documents new options in --help', async () => {
    await assert.rejects(
      () =>
        execInProc([
          'add-journal',
          '--char',
          'nonexistent-char',
          '--user',
          'user-active',
          '--content',
          'Typo character slug.',
        ]),
      (err) => {
        assert.equal(err.code, 'ERR_UNKNOWN_CARD');
        assert.match(err.message, /char-61442dd4/);
        return true;
      },
    );

    await assert.rejects(
      () =>
        execInProc([
          'set-shared',
          '--user',
          'nonexistent-user',
          '--content',
          'Typo user slug.',
        ]),
      (err) => {
        assert.equal(err.code, 'ERR_UNKNOWN_CARD');
        assert.match(err.message, /user-active/);
        return true;
      },
    );

    // --force bypasses unknown card guard (while still preserving valid ID & path safety)
    const forcedUnknown = JSON.parse(
      (
        await execInProc([
          'add-journal',
          '--char',
          'custom-slug',
          '--user',
          'custom-user',
          '--content',
          'Forced custom pair.',
          '--force',
          '--json',
        ])
      ).stdout,
    );
    assert.equal(forcedUnknown.ok, true);
    assert.equal(forcedUnknown.pairKey, 'custom-slug__custom-user');

    // --help documents resolve, --conv, --workspace, --force
    const helpText = (await execInProc(['--help'])).stdout;
    assert.match(helpText, /\bresolve\b/);
    assert.match(helpText, /--conv/);
    assert.match(helpText, /--workspace/);
    assert.match(helpText, /--force/);
  });
});
