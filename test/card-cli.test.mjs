import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { computeDeliveryStatus } from '../core/host-signals.mjs';
import { getPaths } from '../core/paths.mjs';
import {
  createDefaultRuntime,
  ensureDataStore,
  getCard,
  readBindings,
  resolveReferencePath,
  stageReferenceImage,
} from '../core/store.mjs';
import { runCardCli } from '../scripts/card-cli.mjs';

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const UNSAFE_SVG_BASE64 = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>',
  'utf8',
).toString('base64');

describe('scripts/card-cli, computeDeliveryStatus & reference staging', () => {
  let tmpDir;
  let opts;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-cardcli-'));
    opts = { dataDir: tmpDir };
    ensureDataStore(opts);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates, updates, lists, attaches avatar, and binds cards via runCardCli', async () => {
    const imgPath = path.join(tmpDir, 'avatar-src.png');
    fs.writeFileSync(imgPath, Buffer.from(VALID_PNG_BASE64, 'base64'));

    // Create new character card with stdin body, avatar file, and conversation bind
    const saveRes = await runCardCli(
      [
        'save',
        '--kind',
        'character',
        '--name',
        'StarCat',
        '--tagline',
        'Zero-G companion',
        '--mode',
        'companion',
        '--anchor',
        '{{char}}: stays sharp and playful with {{user}}.',
        '--tags',
        'companion,coding',
        '--avatar-file',
        imgPath,
        '--bind',
        'conversation',
        '--conv',
        'conv-cli-1',
        '--data-dir',
        tmpDir,
        '--stdin',
        '--json',
      ],
      { readStdin: async () => 'I am {{char}}, paired with {{user}}.\n' },
    );
    assert.equal(saveRes.exitCode, 0);
    const created = JSON.parse(saveRes.stdout);
    assert.equal(created.ok, true);
    assert.equal(created.created, true);
    assert.equal(created.card.id, 'starcat');
    assert.equal(created.card.avatar, 'character-starcat.png');
    assert.equal(created.avatar.fileName, 'character-starcat.png');
    assert.equal(readBindings(opts).conversations['conv-cli-1'].characterId, 'starcat');

    // Update existing card by --id without changing id
    const updateRes = await runCardCli(
      [
        'save',
        '--kind',
        'character',
        '--id',
        'starcat',
        '--name',
        'StarCat v2',
        '--data-dir',
        tmpDir,
        '--body',
        'Updated body for {{char}}.',
        '--json',
      ],
    );
    const updated = JSON.parse(updateRes.stdout);
    assert.equal(updated.created, false);
    assert.equal(updated.card.id, 'starcat');
    assert.equal(updated.card.name, 'StarCat v2');
    assert.equal(getCard('character', 'starcat', opts).avatar, 'character-starcat.png');

    // List cards
    const listRes = await runCardCli(['list', '--kind', 'character', '--data-dir', tmpDir, '--json']);
    const listed = JSON.parse(listRes.stdout);
    assert.equal(listed.characters.length, 1);
    assert.equal(listed.characters[0].id, 'starcat');

    // Bind global to null (vanilla)
    const bindRes = await runCardCli([
      'bind',
      '--scope',
      'global',
      '--char',
      'null',
      '--data-dir',
      tmpDir,
      '--json',
    ]);
    const bound = JSON.parse(bindRes.stdout);
    assert.equal(bound.bindings.global.characterId, null);
  });

  it('computes all 6 ground-truth deliveryStatus states accurately', () => {
    const transcriptPath = path.join(tmpDir, 'transcript_full.jsonl');

    // 1. inactive
    const sInactive = computeDeliveryStatus({
      resolved: { active: false, paused: false, conversationId: 'c1' },
      runtime: createDefaultRuntime('c1'),
      transcriptPath,
    });
    assert.equal(sInactive.state, 'inactive');
    assert.equal(sInactive.tone, 'muted');

    // 2. pending_inject (new binding, runtime inactive)
    const sPendingInject = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: createDefaultRuntime('c1'),
      transcriptPath,
    });
    assert.equal(sPendingInject.state, 'pending_inject');
    assert.equal(sPendingInject.tone, 'pending');

    // 3. pending_clear (paused or switched to vanilla while runtime active)
    const sPendingClear = computeDeliveryStatus({
      resolved: { active: false, paused: true, conversationId: 'c1' },
      runtime: { ...createDefaultRuntime('c1'), active: true, hash: 'h1', lastFullInjectStep: 1 },
      transcriptPath,
    });
    assert.equal(sPendingClear.state, 'pending_clear');
    assert.equal(sPendingClear.tone, 'pending');

    // 4. injected_unverified (hash matches, transcript file not created yet)
    const sUnverified = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: {
        ...createDefaultRuntime('c1'),
        active: true,
        hash: 'h1',
        lastFullInjectStep: 1,
        lastFullInjectVerified: false,
      },
      transcriptPath,
    });
    assert.equal(sUnverified.state, 'injected_unverified');
    assert.equal(sUnverified.tone, 'ok');

    // 5. drop_detected (transcript advanced past step 1 with no <agy_soul> SYSTEM_MESSAGE)
    fs.writeFileSync(
      transcriptPath,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'hi' }),
        JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', content: 'vanilla' }),
      ].join('\n') + '\n',
      'utf8',
    );
    const sDropped = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: {
        ...createDefaultRuntime('c1'),
        active: true,
        hash: 'h1',
        lastFullInjectStep: 1,
        lastFullInjectVerified: false,
        dropRetryCount: 0,
      },
      transcriptPath,
    });
    assert.equal(sDropped.state, 'drop_detected');
    assert.equal(sDropped.tone, 'error');

    // 6. verified (transcript contains <agy_soul> SYSTEM_MESSAGE at step >= 1)
    fs.writeFileSync(
      transcriptPath,
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'hi' }),
        JSON.stringify({ step_index: 1, type: 'SYSTEM_MESSAGE', content: '<agy_soul mode="companion">ok</agy_soul>' }),
      ].join('\n') + '\n',
      'utf8',
    );
    const sVerified = computeDeliveryStatus({
      resolved: { active: true, conversationId: 'c1', hash: 'h1', reanchorToken: 0 },
      runtime: {
        ...createDefaultRuntime('c1'),
        active: true,
        hash: 'h1',
        lastFullInjectStep: 1,
        lastFullInjectVerified: false,
        userTurnCount: 2,
      },
      transcriptPath,
    });
    assert.equal(sVerified.state, 'verified');
    assert.equal(sVerified.tone, 'ok');
    assert.match(sVerified.detail, /第 1 步/);
  });

  it('stages reference images safely, rejects unsafe SVG, and prunes beyond 10 files', () => {
    assert.throws(
      () => stageReferenceImage({ mimeType: 'image/svg+xml', base64: UNSAFE_SVG_BASE64 }, opts),
      /Unsafe SVG/i,
    );

    const stagedFiles = [];
    for (let i = 0; i < 12; i += 1) {
      const res = stageReferenceImage({ mimeType: 'image/png', base64: VALID_PNG_BASE64 }, opts);
      const t = new Date(Date.now() - (12 - i) * 5000);
      fs.utimesSync(res.filePath, t, t);
      stagedFiles.push(res.fileName);
      assert.ok(resolveReferencePath(res.fileName, opts));
    }

    const refs = fs.readdirSync(getPaths(opts).referencesDir);
    assert.equal(refs.length, 10);
    assert.equal(refs.includes(stagedFiles[0]), false);
    assert.equal(refs.includes(stagedFiles[11]), true);
  });
});
