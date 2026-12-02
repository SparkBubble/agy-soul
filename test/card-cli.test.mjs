import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getPaths } from '../core/paths.mjs';
import {
  MAX_AVATAR_BYTES,
  MAX_CARD_BACKUPS,
  backupCard,
  ensureDataStore,
  getCard,
  listCardBackups,
  readBindings,
} from '../core/store.mjs';
import { runCardCli } from '../scripts/card-cli.mjs';

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('scripts/card-cli & card backup snapshots', () => {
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

  it('creates, gets, backs up, updates without clobbering mode, restores, lists, attaches avatar, and binds cards', async () => {
    const imgPath = path.join(tmpDir, 'avatar-src.png');
    fs.writeFileSync(imgPath, Buffer.from(VALID_PNG_BASE64, 'base64'));

    // 1. Create new immersive character card with stdin body, avatar file, and conversation bind
    const saveRes = await runCardCli(
      [
        'save',
        '--kind',
        'character',
        '--name',
        'Guide',
        '--tagline',
        'Steady collaborator',
        '--mode',
        'immersive',
        '--anchor',
        '{{char}}: stays concise and supportive with {{user}}.',
        '--tags',
        'immersive,writing',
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
      { readStdin: async () => 'Original body for {{char}} with {{user}}.\n' },
    );
    assert.equal(saveRes.exitCode, 0);
    const created = JSON.parse(saveRes.stdout);
    assert.equal(created.ok, true);
    assert.equal(created.created, true);
    assert.equal(created.card.id, 'guide');
    assert.equal(created.card.defaultMode, 'immersive');
    assert.equal(created.card.avatar, 'character-guide.png');
    assert.equal(created.avatar.fileName, 'character-guide.png');
    assert.equal(readBindings(opts).conversations['conv-cli-1'].characterId, 'guide');

    // 2. Read existing card via `get` (--json, --raw, and default text)
    const getJsonRes = await runCardCli(['get', '--kind', 'character', '--id', 'guide', '--data-dir', tmpDir, '--json']);
    const gotJson = JSON.parse(getJsonRes.stdout);
    assert.equal(gotJson.ok, true);
    assert.equal(gotJson.card.id, 'guide');
    assert.equal(gotJson.card.defaultMode, 'immersive');
    assert.match(gotJson.card.body, /Original body/);

    const getRawRes = await runCardCli(['get', '--kind', 'character', '--id', 'guide', '--raw', '--data-dir', tmpDir]);
    assert.match(getRawRes.stdout, /^---\n/);
    assert.match(getRawRes.stdout, /Original body/);

    const getTextRes = await runCardCli(['get', '--kind', 'character', '--id', 'guide', '--data-dir', tmpDir]);
    assert.match(getTextRes.stdout, /defaultMode: immersive/);
    assert.match(getTextRes.stdout, /Original body/);

    // 3. Update existing card by --id with --backup and WITHOUT --mode -> preserves immersive mode & saves backup
    const updateRes = await runCardCli([
      'save',
      '--kind',
      'character',
      '--id',
      'guide',
      '--name',
      'Guide v2',
      '--backup',
      '--data-dir',
      tmpDir,
      '--body',
      'Updated body for {{char}}.',
      '--json',
    ]);
    const updated = JSON.parse(updateRes.stdout);
    assert.equal(updated.created, false);
    assert.equal(updated.card.id, 'guide');
    assert.equal(updated.card.name, 'Guide v2');
    assert.equal(updated.card.defaultMode, 'immersive');
    assert.ok(updated.backup && updated.backup.fileName.startsWith('character-guide.'));
    assert.equal(fs.existsSync(updated.backup.filePath), true);
    assert.equal(getCard('character', 'guide', opts).avatar, 'character-guide.png');

    // 4. Standalone backup command works too
    const backupRes = await runCardCli(['backup', '--kind', 'character', '--id', 'guide', '--data-dir', tmpDir, '--json']);
    const backedUp = JSON.parse(backupRes.stdout);
    assert.equal(backedUp.ok, true);
    assert.equal(fs.existsSync(backedUp.backup.filePath), true);

    // 5. Restore original snapshot by bare filename inside backups/cards/
    const restoreRes = await runCardCli([
      'restore',
      '--kind',
      'character',
      '--id',
      'guide',
      '--file',
      updated.backup.fileName,
      '--data-dir',
      tmpDir,
      '--json',
    ]);
    const restored = JSON.parse(restoreRes.stdout);
    assert.equal(restored.ok, true);
    assert.equal(restored.card.id, 'guide');
    assert.equal(restored.card.name, 'Guide');
    assert.equal(restored.card.defaultMode, 'immersive');
    assert.match(restored.card.body, /Original body/);

    // 6. List cards
    const listRes = await runCardCli(['list', '--kind', 'character', '--data-dir', tmpDir, '--json']);
    const listed = JSON.parse(listRes.stdout);
    assert.equal(listed.characters.length, 1);
    assert.equal(listed.characters[0].id, 'guide');

    // 7. Bind global to null (vanilla)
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

  it('rejects missing flags, invalid inputs, non-file or oversized --avatar-file, and bad restore files', async () => {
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
    await assert.rejects(
      () => runCardCli(['get', '--kind', 'character', '--id', 'missing', '--data-dir', tmpDir]),
      /Card not found/,
    );
    await assert.rejects(
      () => runCardCli(['backup', '--kind', 'character', '--id', 'missing', '--data-dir', tmpDir]),
      /Card not found/,
    );
    await assert.rejects(
      () =>
        runCardCli([
          'restore',
          '--kind',
          'character',
          '--id',
          'guide',
          '--file',
          '..evil.md',
          '--data-dir',
          tmpDir,
        ]),
      /Invalid backup filename/,
    );

    // Pre-check rejects directory passed to --avatar-file without reading it
    const subDir = path.join(tmpDir, 'not-a-file');
    fs.mkdirSync(subDir);
    await assert.rejects(
      () =>
        runCardCli([
          'save',
          '--kind',
          'character',
          '--name',
          'DirAvatar',
          '--avatar-file',
          subDir,
          '--data-dir',
          tmpDir,
        ]),
      /not a regular file/,
    );
    assert.equal(getCard('character', 'diravatar', opts), null);

    // Pre-check rejects oversized file (> MAX_AVATAR_BYTES) before reading into memory
    const bigFile = path.join(tmpDir, 'oversized.png');
    fs.writeFileSync(bigFile, Buffer.alloc(MAX_AVATAR_BYTES + 16, 0x41));
    await assert.rejects(
      () =>
        runCardCli([
          'save',
          '--kind',
          'character',
          '--name',
          'BigAvatar',
          '--avatar-file',
          bigFile,
          '--data-dir',
          tmpDir,
        ]),
      /exceeds maximum size/,
    );
    assert.equal(getCard('character', 'bigavatar', opts), null);
  });

  it('prunes per-card backups beyond MAX_CARD_BACKUPS cleanly', async () => {
    await runCardCli([
      'save',
      '--kind',
      'character',
      '--id',
      'pruned-card',
      '--name',
      'Pruned',
      '--body',
      'Hello',
      '--data-dir',
      tmpDir,
    ]);

    const createdFiles = [];
    const total = MAX_CARD_BACKUPS + 3;
    for (let i = 0; i < total; i += 1) {
      const snap = backupCard('character', 'pruned-card', opts);
      assert.ok(snap);
      const t = new Date(Date.now() - (total - i) * 5000);
      fs.utimesSync(snap.filePath, t, t);
      createdFiles.push(snap.fileName);
    }

    const listed = listCardBackups('character', 'pruned-card', opts);
    assert.equal(listed.length, MAX_CARD_BACKUPS);
    assert.equal(
      fs.existsSync(path.join(getPaths(opts).cardBackupsDir, createdFiles[0])),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(getPaths(opts).cardBackupsDir, createdFiles[total - 1])),
      true,
    );
  });
});
