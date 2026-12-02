import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getPaths } from '../core/paths.mjs';
import {
  MAX_REFERENCE_FILES,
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

describe('scripts/card-cli & reference image staging', () => {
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
    const updateRes = await runCardCli([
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
    ]);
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

  it('rejects missing required flags and invalid inputs cleanly', async () => {
    await assert.rejects(
      () => runCardCli(['save', '--kind', 'character', '--data-dir', tmpDir]),
      /requires --name or --id/,
    );
    await assert.rejects(
      () => runCardCli(['save', '--kind', 'other', '--name', 'x', '--data-dir', tmpDir]),
      /requires --kind character/,
    );
    await assert.rejects(
      () => runCardCli(['save', '--kind', 'character', '--name', 'x', '--mode', 'bad', '--data-dir', tmpDir]),
      /Invalid --mode/,
    );
    await assert.rejects(
      () => runCardCli(['bind', '--scope', 'global', '--data-dir', tmpDir]),
      /requires at least one of --char/,
    );
  });

  it('stages reference images safely, blocks traversal & unsafe SVG, and prunes beyond MAX_REFERENCE_FILES', () => {
    assert.throws(
      () => stageReferenceImage({ mimeType: 'image/svg+xml', base64: UNSAFE_SVG_BASE64 }, opts),
      /Unsafe SVG/i,
    );
    assert.equal(resolveReferencePath('../avatars/evil.png', opts), null);
    assert.equal(resolveReferencePath('bad_name.png', opts), null);

    const stagedFiles = [];
    const total = MAX_REFERENCE_FILES + 3;
    for (let i = 0; i < total; i += 1) {
      const res = stageReferenceImage({ mimeType: 'image/png', base64: VALID_PNG_BASE64 }, opts);
      const t = new Date(Date.now() - (total - i) * 5000);
      fs.utimesSync(res.filePath, t, t);
      stagedFiles.push(res.fileName);
      assert.ok(resolveReferencePath(res.fileName, opts));
    }

    const refs = fs.readdirSync(getPaths(opts).referencesDir);
    assert.equal(refs.length, MAX_REFERENCE_FILES);
    assert.equal(refs.includes(stagedFiles[0]), false);
    assert.equal(refs.includes(stagedFiles[total - 1]), true);
  });
});
