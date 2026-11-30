import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  assertPathInside,
  atomicWriteFileSync,
  atomicWriteJsonSync,
  safeReadJsonSync,
  safeReadTextSync,
} from '../core/atomic-fs.mjs';
import {
  getDataDir,
  getPairFilename,
  getPaths,
  isSafeAvatarFilename,
  isValidId,
  normalizeWorkspacePath,
  resolveAppDataDir,
  resolveConversationDbPath,
  safeConversationFilename,
  slugifyId,
} from '../core/paths.mjs';
import {
  DEFAULT_SETTINGS,
  INHERIT_SENTINEL,
  MAX_FAVORITES,
  bumpReanchorToken,
  createDefaultRuntime,
  deleteCard,
  ensureDataStore,
  getCard,
  getPair,
  listCards,
  manageFavorite,
  pruneRuntimeFiles,
  readBindings,
  readRuntime,
  readSettings,
  resolveAvatarPath,
  saveAvatar,
  saveCard,
  savePair,
  saveSettings,
  seedExamplesIfNeeded,
  setBindingScope,
  writeRuntime,
} from '../core/store.mjs';

// Minimal valid 1x1 PNG bytes
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// Minimal valid JPEG header bytes
const VALID_JPEG_BASE64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]).toString('base64');
// Minimal valid WebP header bytes (RIFF....WEBP)
const VALID_WEBP_BASE64 = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]).toString('base64');
const VALID_SVG_BASE64 = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#88f"/></svg>',
  'utf8',
).toString('base64');

describe('core/paths & core/atomic-fs', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-paths-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('resolves dataDir precedence and canonical subpaths', () => {
    assert.equal(getDataDir({ dataDir: tmpDir, env: { AGY_SOUL_DATA_DIR: '/ignored' } }), path.resolve(tmpDir));
    assert.equal(getDataDir({ env: { AGY_SOUL_DATA_DIR: tmpDir } }), path.resolve(tmpDir));
    assert.equal(getDataDir({ env: {} }), path.join(os.homedir(), '.gemini', 'config', 'agy-soul'));

    const p = getPaths({ dataDir: tmpDir });
    assert.equal(p.charactersDir, path.join(tmpDir, 'characters'));
    assert.equal(p.usersDir, path.join(tmpDir, 'users'));
    assert.equal(p.pairsDir, path.join(tmpDir, 'pairs'));
    assert.equal(p.avatarsDir, path.join(tmpDir, 'avatars'));
    assert.equal(p.sharedMemoriesDir, path.join(tmpDir, 'memories', 'shared'));
    assert.equal(p.pairMemoriesDir, path.join(tmpDir, 'memories', 'pairs'));
    assert.equal(p.runtimeDir, path.join(tmpDir, 'runtime'));
    assert.equal(p.bindingsFile, path.join(tmpDir, 'bindings.json'));
    assert.equal(p.settingsFile, path.join(tmpDir, 'settings.json'));
  });

  it('validates IDs, slugs, workspace paths, pair names, conversation filenames, and avatar filenames', () => {
    assert.equal(isValidId('luna-architect'), true);
    assert.equal(isValidId('a'), true);
    assert.equal(isValidId('0_abc-9'), true);
    assert.equal(isValidId(''), false);
    assert.equal(isValidId('Uppercase'), false);
    assert.equal(isValidId('-starts-dash'), false);
    assert.equal(isValidId('../escape'), false);
    assert.equal(isValidId('a'.repeat(65)), false);

    assert.equal(slugifyId('Luna Architect!'), 'luna-architect');
    assert.equal(isValidId(slugifyId('露娜', 'char')), true);
    assert.notEqual(slugifyId('露娜', 'char'), slugifyId('苍', 'char'));
    assert.equal(isValidId(slugifyId('x'.repeat(100), 'char')), true);

    assert.equal(normalizeWorkspacePath('/tmp/foo/bar/'), '/tmp/foo/bar');
    assert.equal(normalizeWorkspacePath('/'), '/');
    assert.equal(normalizeWorkspacePath(''), '');

    assert.equal(safeConversationFilename('ca724f11-71b4-45a0-a847-c580136fd8a2'), 'ca724f11-71b4-45a0-a847-c580136fd8a2.json');
    const escapedConv = safeConversationFilename('../../etc/passwd');
    assert.match(escapedConv, /^conv_[a-f0-9]{24}\.json$/);

    assert.equal(getPairFilename('luna-architect', 'traveler'), 'luna-architect__traveler.md');
    assert.throws(() => getPairFilename('../bad', 'traveler'));

    assert.equal(isSafeAvatarFilename('character-luna-architect.png'), true);
    assert.equal(isSafeAvatarFilename('../secret.png'), false);
    assert.equal(isSafeAvatarFilename('a/b.png'), false);
    assert.equal(isSafeAvatarFilename('evil.html'), false);
    assert.equal(isSafeAvatarFilename('.hidden.svg'), false);
  });

  it('resolves appDataDir and conversation DB path per SPIKE L5 & L6 locks', () => {
    const fromArtifact = resolveAppDataDir(
      { artifactDirectoryPath: '/home/u/.gemini/antigravity/brain/conv-123' },
      { PLUGIN_DATA: '/home/u/.gemini/other/plugin_data/agy-soul' },
    );
    assert.equal(fromArtifact, '/home/u/.gemini/antigravity');

    const fromPluginData = resolveAppDataDir(
      {},
      { PLUGIN_DATA: '/home/u/.gemini/antigravity/plugin_data/agy-soul' },
    );
    assert.equal(fromPluginData, '/home/u/.gemini/antigravity');

    const fallback = resolveAppDataDir({}, {});
    assert.equal(fallback, path.join(os.homedir(), '.gemini', 'antigravity'));

    assert.equal(
      resolveConversationDbPath('conv-123', { artifactDirectoryPath: '/opt/app/brain/conv-123' }, {}),
      '/opt/app/conversations/conv-123.db',
    );
    assert.equal(
      resolveConversationDbPath('conv-123', {}, { AGY_SOUL_DB_DIR: tmpDir }),
      path.join(tmpDir, 'conv-123.db'),
    );
    // Blocks traversal in convId
    assert.equal(resolveConversationDbPath('../escape', {}, { AGY_SOUL_DB_DIR: tmpDir }), '');
    // Also supports single-object payload call form
    assert.equal(
      resolveConversationDbPath({ conversationId: 'conv-456', artifactDirectoryPath: '/opt/app/brain/conv-456' }, {}),
      '/opt/app/conversations/conv-456.db',
    );
  });

  it('enforces assertPathInside and performs fail-open reads and atomic writes', () => {
    assert.equal(assertPathInside(tmpDir, path.join(tmpDir, 'a', 'b.txt')), path.join(tmpDir, 'a', 'b.txt'));
    assert.throws(() => assertPathInside(tmpDir, path.join(tmpDir, '..', 'escape.txt')));
    assert.throws(() => assertPathInside(tmpDir, `${tmpDir}-sibling/file.txt`));
    assert.throws(() => assertPathInside(tmpDir, path.join(tmpDir, 'bad\0file')));

    const jsonPath = path.join(tmpDir, 'nested', 'data.json');
    atomicWriteJsonSync(jsonPath, { ok: true, count: 3 });
    assert.deepEqual(safeReadJsonSync(jsonPath), { ok: true, count: 3 });

    // No leftover .tmp files in directory
    const files = fs.readdirSync(path.dirname(jsonPath));
    assert.deepEqual(files, ['data.json']);

    // Fail-open on corrupt JSON or missing file
    const corruptPath = path.join(tmpDir, 'corrupt.json');
    atomicWriteFileSync(corruptPath, '{not valid json');
    assert.deepEqual(safeReadJsonSync(corruptPath, { fallback: 1 }), { fallback: 1 });
    assert.equal(safeReadTextSync(path.join(tmpDir, 'missing.txt'), 'fb'), 'fb');
  });
});

describe('core/store', () => {
  let tmpDir;
  let opts;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-store-'));
    opts = { dataDir: tmpDir };
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seeds 2 minimal example cards once and never resurrects deleted example cards', () => {
    const first = seedExamplesIfNeeded(opts);
    assert.equal(first.seeded, true);
    assert.equal(first.created.length, 2);
    assert.deepEqual(first.created, ['character/example-character', 'user/example-user']);

    assert.equal(readSettings(opts).seededExamples, true);
    const charCard = getCard('character', 'example-character', opts);
    assert.equal(charCard?.name, '示例角色');
    assert.equal(charCard?.defaultMode, 'companion');
    assert.deepEqual(charCard?.tags, ['example']);
    assert.ok(charCard?.anchor.includes('{{char}}'));
    assert.ok(charCard?.anchor.includes('{{user}}'));
    const userCard = getCard('user', 'example-user', opts);
    assert.equal(userCard?.name, '示例用户');
    assert.deepEqual(userCard?.tags, ['example']);

    // Delete one seeded card and run seeder again
    deleteCard('character', 'example-character', opts);
    assert.equal(getCard('character', 'example-character', opts), null);

    const second = seedExamplesIfNeeded(opts);
    assert.equal(second.seeded, false);
    assert.equal(getCard('character', 'example-character', opts), null);
  });

  it('supports card CRUD, unique createNew slugs, immutable id on edit, and horizontal rules', () => {
    ensureDataStore(opts);
    const created1 = saveCard(
      'character',
      {
        createNew: true,
        meta: { name: 'Alpha Bot', tagline: 'First', defaultMode: 'companion', tags: ['dev'] },
        body: 'Section 1\n\n---\n\nSection 2',
      },
      opts,
    );
    assert.equal(created1.id, 'alpha-bot');
    assert.equal(created1.body, 'Section 1\n\n---\n\nSection 2');

    // Second createNew with same name gets unique suffix -2
    const created2 = saveCard(
      'character',
      { createNew: true, meta: { name: 'Alpha Bot' }, body: 'Clone' },
      opts,
    );
    assert.equal(created2.id, 'alpha-bot-2');

    // Editing via rawMarkdown attempting to mutate id must keep original id immutable
    const edited = saveCard(
      'character',
      {
        id: 'alpha-bot',
        rawMarkdown: '---\nid: "hijacked-id"\nname: "Alpha Renamed"\ntags: ["v2"]\n---\n\nUpdated\n---\nStill intact',
      },
      opts,
    );
    assert.equal(edited.id, 'alpha-bot');
    assert.equal(edited.name, 'Alpha Renamed');
    assert.equal(edited.createdAt, created1.createdAt);
    assert.equal(edited.body, 'Updated\n---\nStill intact');
    assert.equal(getCard('character', 'hijacked-id', opts), null);
    assert.equal(listCards('character', opts).length, 2);
  });

  it('validates avatar uploads (PNG/JPEG/WebP/safe SVG), cleans stale extensions, and blocks XSS/oversize/traversal', () => {
    ensureDataStore(opts);
    saveCard('character', { id: 'luna', meta: { name: '露娜' }, body: 'Hi' }, opts);

    const pngRes = saveAvatar({ kind: 'character', id: 'luna', mimeType: 'image/png', base64: VALID_PNG_BASE64 }, opts);
    assert.equal(pngRes.fileName, 'character-luna.png');
    assert.equal(getCard('character', 'luna', opts).avatar, 'character-luna.png');
    assert.equal(fs.existsSync(resolveAvatarPath('character-luna.png', opts)), true);

    // Replace with JPEG -> cleans up old .png
    const jpgRes = saveAvatar({ kind: 'character', id: 'luna', base64: VALID_JPEG_BASE64 }, opts);
    assert.equal(jpgRes.fileName, 'character-luna.jpg');
    assert.equal(fs.existsSync(path.join(tmpDir, 'avatars', 'character-luna.png')), false);

    // Replace with WebP
    const webpRes = saveAvatar({ kind: 'character', id: 'luna', mimeType: 'image/webp', base64: VALID_WEBP_BASE64 }, opts);
    assert.equal(webpRes.fileName, 'character-luna.webp');

    // Replace with safe SVG
    const svgRes = saveAvatar({ kind: 'character', id: 'luna', mimeType: 'image/svg+xml', base64: VALID_SVG_BASE64 }, opts);
    assert.equal(svgRes.fileName, 'character-luna.svg');

    // Reject SVG with <script> or onclick
    const xssSvg1 = Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64');
    const xssSvg2 = Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
    assert.throws(() => saveAvatar({ kind: 'character', id: 'luna', base64: xssSvg1 }, opts));
    assert.throws(() => saveAvatar({ kind: 'character', id: 'luna', base64: xssSvg2 }, opts));

    // Reject MIME mismatch & bogus magic bytes
    assert.throws(() =>
      saveAvatar({ kind: 'character', id: 'luna', mimeType: 'image/jpeg', base64: VALID_PNG_BASE64 }, opts),
    );
    assert.throws(() =>
      saveAvatar({ kind: 'character', id: 'luna', base64: Buffer.from('not an image').toString('base64') }, opts),
    );

    // Reject >2MB payload
    const tooBig = Buffer.alloc(2 * 1024 * 1024 + 16, 0x41).toString('base64');
    assert.throws(() => saveAvatar({ kind: 'character', id: 'luna', base64: tooBig }, opts));

    // resolveAvatarPath blocks path traversal & symlink escape
    assert.equal(resolveAvatarPath('../bindings.json', opts), null);
    assert.equal(resolveAvatarPath('sub/character-luna.svg', opts), null);
    const outsideFile = path.join(tmpDir, 'outside.png');
    fs.writeFileSync(outsideFile, Buffer.from(VALID_PNG_BASE64, 'base64'));
    fs.symlinkSync(outsideFile, path.join(tmpDir, 'avatars', 'character-escape.png'));
    assert.equal(resolveAvatarPath('character-escape.png', opts), null);
  });

  it('prunes dangling bindings, favorites, and unreferenced avatar on deleteCard', () => {
    ensureDataStore(opts);
    saveCard('character', { id: 'luna', meta: { name: '露娜' }, body: 'Body' }, opts);
    saveCard('user', { id: 'traveler', meta: { name: '旅人' }, body: 'Body' }, opts);
    saveAvatar({ kind: 'character', id: 'luna', base64: VALID_PNG_BASE64 }, opts);

    setBindingScope({ scope: 'global', patch: { characterId: 'luna', userId: 'traveler' } }, opts);
    setBindingScope({ scope: 'workspace', workspacePath: '/proj/a', patch: { characterId: 'luna' } }, opts);
    setBindingScope({ scope: 'conversation', conversationId: 'conv-1', patch: { characterId: 'luna', paused: true } }, opts);
    manageFavorite(
      { action: 'add', favorite: { id: 'fav-luna-only', label: 'Only Luna', characterId: 'luna', userId: null } },
      opts,
    );
    manageFavorite(
      { action: 'add', favorite: { id: 'fav-both', label: 'Both', characterId: 'luna', userId: 'traveler' } },
      opts,
    );

    const res = deleteCard('character', 'luna', opts);
    assert.equal(res.deleted, true);
    assert.equal(res.removedAvatar, 'character-luna.png');
    assert.equal(res.prunedBindings, true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'avatars', 'character-luna.png')), false);

    const b = readBindings(opts);
    assert.equal(b.global.characterId, null);
    assert.equal(b.global.userId, 'traveler');
    assert.equal('characterId' in b.workspaces['/proj/a'], false);
    assert.equal('characterId' in b.conversations['conv-1'], false);
    assert.equal(b.conversations['conv-1'].paused, true);
    // fav-luna-only dropped completely; fav-both retains userId: 'traveler'
    assert.equal(b.favorites.length, 1);
    assert.equal(b.favorites[0].id, 'fav-both');
    assert.equal(b.favorites[0].characterId, null);
    assert.equal(b.favorites[0].userId, 'traveler');
  });

  it('saves and reads pair notes safely', () => {
    assert.equal(getPair('luna', 'traveler', opts), null);
    const saved = savePair('luna', 'traveler', '称呼彼此搭档\n\n---\n\n约定早睡', opts);
    assert.equal(saved.characterId, 'luna');
    assert.equal(saved.userId, 'traveler');
    const loaded = getPair('luna', 'traveler', opts);
    assert.equal(loaded.body, '称呼彼此搭档\n\n---\n\n约定早睡');
  });

  it('handles tri-state binding scopes, reanchorToken bumps, favorites max-12, settings, and runtime pruning', () => {
    // Fail-open reads when dataDir does not even have files yet (zero writes!)
    assert.equal(readBindings(opts).global.characterId, null);
    assert.deepEqual(readSettings(opts), DEFAULT_SETTINGS);
    assert.equal(fs.existsSync(path.join(tmpDir, 'bindings.json')), false);

    // Tri-state setBindingScope
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo/', patch: { characterId: 'luna', mode: 'immersive' } }, opts);
    assert.equal(readBindings(opts).workspaces['/work/demo'].characterId, 'luna');
    // Patching only mode leaves characterId untouched
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo', patch: { mode: null } }, opts);
    assert.equal(readBindings(opts).workspaces['/work/demo'].characterId, 'luna');
    assert.equal(readBindings(opts).workspaces['/work/demo'].mode, null);
    // Clearing with INHERIT_SENTINEL deletes key
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo', patch: { characterId: INHERIT_SENTINEL } }, opts);
    assert.equal('characterId' in readBindings(opts).workspaces['/work/demo'], false);
    // Clearing with explicit undefined key deletes key
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo', patch: { mode: undefined } }, opts);
    assert.equal('mode' in readBindings(opts).workspaces['/work/demo'], false);

    // bumpReanchorToken increments monotonically in bindings.json without writing runtime/
    const r1 = bumpReanchorToken('conv-x', opts);
    const r2 = bumpReanchorToken('conv-x', opts);
    assert.equal(r1.reanchorToken, 1);
    assert.equal(r2.reanchorToken, 2);
    assert.equal(fs.existsSync(path.join(tmpDir, 'runtime', 'conv-x.json')), false);

    // Favorites limit = 12 + apply + delete
    for (let i = 1; i <= MAX_FAVORITES; i += 1) {
      manageFavorite(
        { action: 'add', favorite: { id: `fav_${i}`, label: `Preset ${i}`, characterId: 'luna', userId: 'traveler', mode: 'companion' } },
        opts,
      );
    }
    assert.throws(() =>
      manageFavorite({ action: 'add', favorite: { id: 'fav_13', label: 'Too many', characterId: 'luna' } }, opts),
    );
    manageFavorite({ action: 'apply', id: 'fav_1', scope: 'conversation', conversationId: 'conv-fav' }, opts);
    assert.equal(readBindings(opts).conversations['conv-fav'].characterId, 'luna');
    assert.equal(readBindings(opts).conversations['conv-fav'].userId, 'traveler');
    const delRes = manageFavorite({ action: 'delete', id: 'fav_1' }, opts);
    assert.equal(delRes.deleted, true);
    assert.equal(readBindings(opts).favorites.length, MAX_FAVORITES - 1);

    // Settings merge & validation
    assert.equal(readSettings(opts).chatBadgeStyle, 'native_collapsible');
    const sInline = saveSettings({ chatBadgeStyle: 'inline_badge' }, opts);
    assert.equal(sInline.chatBadgeStyle, 'inline_badge');
    const s = saveSettings({ periodicAnchorTurns: 5, chatBadgeStyle: 'native_collapsible', reunionGapMinutes: 120 }, opts);
    assert.equal(s.periodicAnchorTurns, 5);
    assert.equal(s.chatBadgeStyle, 'native_collapsible');
    assert.equal(s.reunionGapMinutes, 120);
    assert.equal(s.reinjectOnCompact, true);

    // Runtime read/write & pruning by mtime
    const defRt = createDefaultRuntime('conv-0', '/work/demo/');
    assert.equal(defRt.workspacePath, '/work/demo');
    assert.equal(defRt.lastCompactMarker, '');
    assert.equal(defRt.lastUserInput, '');
    assert.equal(defRt.lastFullInjectStep, -1);
    assert.equal(defRt.lastFullInjectVerified, false);
    assert.equal(defRt.dropRetryCount, 0);
    assert.deepEqual(defRt.flashedMemoryIds, []);

    for (let i = 0; i < 5; i += 1) {
      const cid = `conv-${i}`;
      writeRuntime(cid, { active: true, hash: `h${i}`, lastCompactMarker: `checkpoint:${i}` }, opts);
      const fp = path.join(tmpDir, 'runtime', `${cid}.json`);
      const ts = new Date(Date.now() - (5 - i) * 10000);
      fs.utimesSync(fp, ts, ts);
    }
    assert.equal(readRuntime('conv-4', opts).lastCompactMarker, 'checkpoint:4');
    const pruned = pruneRuntimeFiles(opts, 3);
    assert.equal(pruned.pruned, 2);
    assert.equal(pruned.remaining, 3);
    assert.equal(fs.existsSync(path.join(tmpDir, 'runtime', 'conv-0.json')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'runtime', 'conv-1.json')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'runtime', 'conv-4.json')), true);
  });

  it('fails open on corrupt bindings.json, settings.json, and runtime JSON files', () => {
    ensureDataStore(opts);
    atomicWriteFileSync(path.join(tmpDir, 'bindings.json'), '{broken');
    atomicWriteFileSync(path.join(tmpDir, 'settings.json'), 'not-json');
    atomicWriteFileSync(path.join(tmpDir, 'runtime', 'conv-bad.json'), '{{{');

    assert.equal(readBindings(opts).global.characterId, null);
    assert.deepEqual(readSettings(opts), DEFAULT_SETTINGS);
    const rt = readRuntime('conv-bad', opts);
    assert.equal(rt.conversationId, 'conv-bad');
    assert.equal(rt.active, false);
    assert.equal(rt.hash, '');
  });
});
