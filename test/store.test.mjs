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
  detectHostVersion,
  isMetadataUserMarkdownSafe,
  normalizeHostVersion,
  readHostEnvCache,
  resolveHostCompat,
  writeHostEnvCache,
} from '../core/host-compat.mjs';
import {
  findWorkspaceBindingEntry,
  getDataDir,
  getPairFilename,
  getPaths,
  getWorkspaceLookupKey,
  isSafeAvatarFilename,
  isSameWorkspacePath,
  isValidId,
  normalizeWorkspacePath,
  resolveAppDataDir,
  resolveConversationDbPath,
  safeConversationFilename,
  slugifyId,
} from '../core/paths.mjs';
import {
  DEFAULT_BINDINGS,
  DEFAULT_SETTINGS,
  INHERIT_SENTINEL,
  MAX_CARD_BACKUPS,
  MAX_CARD_BACKUP_BYTES,
  MAX_FAVORITES,
  MAX_MARKET_CUSTOM_FEEDS,
  backupCard,
  bumpReanchorToken,
  claimPendingDraft,
  clearPendingDraft,
  createDefaultRuntime,
  deleteCard,
  ensureDataStore,
  getCard,
  getPair,
  isPendingDraftValid,
  listCardBackups,
  listCards,
  manageFavorite,
  pruneRuntimeFiles,
  readBindings,
  readCardBackup,
  readRuntime,
  readSettings,
  resolveAvatarPath,
  restoreCardBackup,
  saveAvatar,
  saveCard,
  savePair,
  saveSettings,
  setBindingScope,
  setPendingDraft,
  writeRuntime,
} from '../core/store.mjs';
import * as storeModule from '../core/store.mjs';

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
    assert.equal(p.sharedMemoriesDir, path.join(tmpDir, 'memory-v2', 'shared'));
    assert.equal(p.pairMemoriesDir, path.join(tmpDir, 'memory-v2', 'pairs'));
    assert.equal(p.runtimeDir, path.join(tmpDir, 'runtime'));
    assert.equal(p.marketCacheDir, path.join(tmpDir, 'market-cache'));
    assert.equal(p.marketReceiptsFile, path.join(tmpDir, 'market-receipts.json'));
    assert.equal(p.bindingsFile, path.join(tmpDir, 'bindings.json'));
    assert.equal(p.settingsFile, path.join(tmpDir, 'settings.json'));
    assert.equal(p.hostEnvFile, path.join(tmpDir, 'host-env.json'));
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

    assert.equal(normalizeWorkspacePath('/tmp/foo/bar/', { platform: 'linux' }), '/tmp/foo/bar');
    assert.equal(normalizeWorkspacePath('/', { platform: 'linux' }), '/');
    const root = process.platform === 'win32' ? 'C:' + path.sep : path.sep;
    const dir = path.join(root, 'foo', 'bar');
    assert.equal(normalizeWorkspacePath(dir + path.sep), dir);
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
    assert.equal(fromArtifact, path.resolve('/home/u/.gemini/antigravity'));

    const fromPluginData = resolveAppDataDir(
      {},
      { PLUGIN_DATA: '/home/u/.gemini/antigravity/plugin_data/agy-soul' },
    );
    assert.equal(fromPluginData, path.resolve('/home/u/.gemini/antigravity'));

    const fallback = resolveAppDataDir({}, {});
    assert.equal(fallback, path.join(os.homedir(), '.gemini', 'antigravity'));

    assert.equal(
      resolveConversationDbPath('conv-123', { artifactDirectoryPath: '/opt/app/brain/conv-123' }, {}),
      path.join(path.resolve('/opt/app'), 'conversations', 'conv-123.db'),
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
      path.join(path.resolve('/opt/app'), 'conversations', 'conv-456.db'),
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

  it('starts a fresh dataDir with 0 character cards and 0 user cards without auto-seeding', () => {
    assert.equal('seedExamplesIfNeeded' in storeModule, false);
    assert.equal('buildSeedExamples' in storeModule, false);

    ensureDataStore(opts);
    assert.deepEqual(listCards('character', opts), []);
    assert.deepEqual(listCards('user', opts), []);
    assert.equal(getCard('character', 'example-character', opts), null);
    assert.equal(getCard('user', 'example-user', opts), null);

    // Explicit user-created cards still work normally
    const createdChar = saveCard(
      'character',
      { id: 'custom-guide', meta: { name: 'Guide', tags: ['custom'] }, body: 'Hello {{user}}.' },
      opts,
    );
    const createdUser = saveCard(
      'user',
      { id: 'custom-user', meta: { name: 'Builder', tags: ['dev'] }, body: 'Concise style.' },
      opts,
    );
    assert.equal(listCards('character', opts).length, 1);
    assert.equal(listCards('user', opts).length, 1);
    assert.equal(getCard('character', 'custom-guide', opts)?.name, createdChar.name);
    assert.equal(getCard('user', 'custom-user', opts)?.name, createdUser.name);
  });

  it('supports card CRUD, unique createNew slugs, immutable id on edit, and horizontal rules', () => {
    ensureDataStore(opts);
    const created1 = saveCard(
      'character',
      {
        createNew: true,
        meta: { name: 'Alpha Bot', tagline: 'First', tags: ['dev'] },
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

    // resolveAvatarPath blocks path traversal
    assert.equal(resolveAvatarPath('../bindings.json', opts), null);
    assert.equal(resolveAvatarPath('sub/character-luna.svg', opts), null);
  });

  it('blocks avatar symlink escape in resolveAvatarPath', (t) => {
    ensureDataStore(opts);
    const outsideFile = path.join(tmpDir, 'outside.png');
    fs.writeFileSync(outsideFile, Buffer.from(VALID_PNG_BASE64, 'base64'));
    const escapeLink = path.join(tmpDir, 'avatars', 'character-escape.png');
    try {
      fs.symlinkSync(outsideFile, escapeLink);
    } catch (err) {
      if (process.platform === 'win32' && (err?.code === 'EPERM' || err?.code === 'EACCES')) {
        return t.skip(`Symlink creation not permitted on Windows (${err.code})`);
      }
      throw err;
    }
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
    const projAKey = normalizeWorkspacePath('/proj/a');
    assert.equal('characterId' in b.workspaces[projAKey], false);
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
    const demoKey = normalizeWorkspacePath('/work/demo');
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo/', patch: { characterId: 'luna' } }, opts);
    assert.equal(readBindings(opts).workspaces[demoKey].characterId, 'luna');
    // Patching only mode leaves characterId untouched
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo', patch: { mode: null } }, opts);
    assert.equal(readBindings(opts).workspaces[demoKey].characterId, 'luna');
    assert.equal(readBindings(opts).workspaces[demoKey].mode, undefined);
    // Clearing with INHERIT_SENTINEL deletes key
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo', patch: { characterId: INHERIT_SENTINEL } }, opts);
    assert.equal('characterId' in readBindings(opts).workspaces[demoKey], false);
    // Clearing with explicit undefined key deletes key
    setBindingScope({ scope: 'workspace', workspacePath: '/work/demo', patch: { mode: undefined } }, opts);
    assert.equal('mode' in readBindings(opts).workspaces[demoKey], false);

    // bumpReanchorToken increments monotonically in bindings.json without writing runtime/
    const r1 = bumpReanchorToken('conv-x', opts);
    const r2 = bumpReanchorToken('conv-x', opts);
    assert.equal(r1.reanchorToken, 1);
    assert.equal(r2.reanchorToken, 2);
    assert.equal(fs.existsSync(path.join(tmpDir, 'runtime', 'conv-x.json')), false);

    // Favorites limit = 12 + apply + delete
    for (let i = 1; i <= MAX_FAVORITES; i += 1) {
      manageFavorite(
        { action: 'add', favorite: { id: `fav_${i}`, label: `Preset ${i}`, characterId: 'luna', userId: 'traveler' } },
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

    // Omitting favorite.label falls back to neutral English 'Favorite Preset'
    const fallbackFav = manageFavorite(
      { action: 'add', favorite: { id: 'fav_default_label', characterId: 'luna' } },
      opts,
    );
    assert.equal(fallbackFav.favorite.label, 'Favorite Preset');
    manageFavorite({ action: 'delete', id: 'fav_default_label' }, opts);

    // Settings merge & validation
    const s = saveSettings({ periodicAnchorTurns: 5, chatBadgeStyle: 'native_collapsible', reunionGapMinutes: 120 }, opts);
    assert.equal(s.periodicAnchorTurns, 5);
    assert.equal(s.chatBadgeStyle, 'native_collapsible');
    assert.equal(s.reunionGapMinutes, 120);
    assert.equal(s.reinjectOnCompact, true);

    // Runtime read/write & pruning by mtime
    const defRt = createDefaultRuntime('conv-0', '/work/demo/');
    assert.equal(defRt.workspacePath, normalizeWorkspacePath('/work/demo'));
    assert.equal(defRt.lastCompactMarker, '');
    assert.equal(defRt.lastInputHash, '');
    assert.equal(Object.hasOwn(defRt, 'lastUserInput'), false);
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
    assert.equal(rt.lastDeliveryMode, '');
    assert.equal(rt.claimedDraftToken, '');
  });

  it('raises the old memory default on read and preserves customized limits across upgrades', () => {
    assert.equal(readSettings(opts).memoryMaxChars, 10000);
    const file = path.join(tmpDir, 'settings.json');
    atomicWriteJsonSync(file, { version: 1, memoryMaxChars: 3200 });
    assert.equal(readSettings(opts).memoryMaxChars, 10000);
    assert.equal(JSON.parse(fs.readFileSync(file)).memoryMaxChars, 3200);
    atomicWriteJsonSync(file, { version: 1, memoryMaxChars: 2200 });
    assert.equal(readSettings(opts).memoryMaxChars, 2200);
    for (const chosen of [3200, 6400, 10000, 32000]) {
      saveSettings({ memoryMaxChars: chosen }, opts);
      assert.equal(readSettings(opts).memoryMaxChars, chosen);
    }
  });

  it('uses inline_badge for new and legacy profiles, then respects an explicit choice', () => {
    assert.equal(DEFAULT_SETTINGS.chatBadgeStyle, 'inline_badge');
    assert.equal(DEFAULT_SETTINGS.language, 'en');
    assert.equal(readSettings(opts).chatBadgeStyle, 'inline_badge');
    assert.equal(readSettings(opts).language, 'en');

    // Existing 2.36.0 / zh-CN / legacy seededExamples user settings must be parsed tolerantly
    ensureDataStore(opts);
    atomicWriteJsonSync(path.join(tmpDir, 'settings.json'), {
      version: 1,
      language: 'zh-CN',
      chatBadgeStyle: 'native_collapsible',
      seededExamples: true,
    });
    const legacy = readSettings(opts);
    assert.equal(legacy.chatBadgeStyle, 'inline_badge');
    assert.equal(legacy.language, 'zh-CN');
    const file = path.join(tmpDir, 'settings.json');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).chatBadgeStyle, 'native_collapsible');
    assert.equal(saveSettings({ temporalAwareness: false }, opts).chatBadgeStyle, 'inline_badge');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).badgeStyleVersion, 2);
    saveSettings({ chatBadgeStyle: 'native_collapsible' }, opts);
    assert.equal(saveSettings({ reinjectOnCompact: false }, opts).chatBadgeStyle, 'native_collapsible');
    assert.equal(readSettings(opts).chatBadgeStyle, 'native_collapsible');
    assert.equal('seededExamples' in legacy, false);
    assert.equal(legacy.dismissedUpdateVersion, '');
    assert.deepEqual(legacy.marketCustomFeeds, []);

    // Locale variants normalize cleanly (including Japanese)
    assert.equal(saveSettings({ language: 'en-US' }, opts).language, 'en');
    assert.equal(saveSettings({ language: 'zh' }, opts).language, 'zh-CN');
    assert.equal(saveSettings({ language: 'ja-JP' }, opts).language, 'ja');
    assert.equal(saveSettings({ language: 'jp' }, opts).language, 'ja');
  });

  it('persists and sanitizes dismissedUpdateVersion and marketCustomFeeds (HTTPS-only, deduped, max 10)', () => {
    assert.equal(DEFAULT_SETTINGS.dismissedUpdateVersion, '');
    assert.deepEqual(DEFAULT_SETTINGS.marketCustomFeeds, []);
    assert.equal(MAX_MARKET_CUSTOM_FEEDS, 10);

    ensureDataStore(opts);
    const saved = saveSettings(
      {
        dismissedUpdateVersion: '  1.0.0  ',
        marketCustomFeeds: [
          'https://EXAMPLE.COM/cards/index.json#frag',
          'https://example.com/cards/index.json', // duplicate after canonicalization
          'http://insecure.example.com/index.json', // rejected: non-HTTPS
          'file:///etc/passwd', // rejected: file scheme
          'javascript:alert(1)', // rejected
          'https://user:pass@secret.example.com/index.json', // rejected: credentials
          'not-a-url',
          'https://bad.example.com/a\nb', // rejected: control char
          '  https://feeds.example.org/v1/index.json  ',
          123,
          null,
        ],
      },
      opts,
    );
    assert.equal(saved.dismissedUpdateVersion, '1.0.0');
    assert.deepEqual(saved.marketCustomFeeds, [
      'https://example.com/cards/index.json',
      'https://feeds.example.org/v1/index.json',
    ]);

    const reloaded = readSettings(opts);
    assert.equal(reloaded.dismissedUpdateVersion, '1.0.0');
    assert.deepEqual(reloaded.marketCustomFeeds, saved.marketCustomFeeds);

    // Enforces MAX_MARKET_CUSTOM_FEEDS = 10 cap
    const manyFeeds = Array.from({ length: 15 }, (_, i) => `https://feed-${i}.example.com/index.json`);
    const capped = saveSettings({ marketCustomFeeds: manyFeeds }, opts);
    assert.equal(capped.marketCustomFeeds.length, MAX_MARKET_CUSTOM_FEEDS);
    assert.equal(capped.marketCustomFeeds[0], 'https://feed-0.example.com/index.json');
    assert.equal(capped.marketCustomFeeds[9], 'https://feed-9.example.com/index.json');

    // Control characters or non-string dismissedUpdateVersion sanitize cleanly to ''
    assert.equal(saveSettings({ dismissedUpdateVersion: '1.0.0\ninjected' }, opts).dismissedUpdateVersion, '');
    assert.equal(saveSettings({ dismissedUpdateVersion: 123 }, opts).dismissedUpdateVersion, '');
  });

  it('persists and normalizes runtime lastDeliveryMode, claimedDraftToken, and delivery verification fields', () => {
    const defRt = createDefaultRuntime('conv-compat');
    assert.equal(defRt.lastDeliveryMode, '');
    assert.equal(defRt.claimedDraftToken, '');
    assert.equal(defRt.lastFullInjectStep, -1);
    assert.equal(defRt.lastFullInjectVerified, false);
    assert.equal(defRt.dropRetryCount, 0);

    const saved = writeRuntime(
      'conv-compat',
      {
        active: true,
        hash: 'h1',
        lastDeliveryMode: 'plain',
        claimedDraftToken: 'draft_abc123',
        lastFullInjectStep: 12,
        lastFullInjectVerified: true,
        dropRetryCount: 1,
      },
      opts,
    );
    assert.equal(saved.lastDeliveryMode, 'plain');
    assert.equal(saved.claimedDraftToken, 'draft_abc123');
    assert.equal(saved.lastFullInjectStep, 12);
    assert.equal(saved.lastFullInjectVerified, true);
    assert.equal(saved.dropRetryCount, 1);

    const readBack = readRuntime('conv-compat', opts);
    assert.equal(readBack.lastDeliveryMode, 'plain');
    assert.equal(readBack.claimedDraftToken, 'draft_abc123');
    assert.equal(readBack.lastFullInjectStep, 12);
    assert.equal(readBack.lastFullInjectVerified, true);
    assert.equal(readBack.dropRetryCount, 1);

    // Invalid lastDeliveryMode / negative counters are sanitized
    const sanitized = writeRuntime(
      'conv-compat',
      { lastDeliveryMode: 'invalid', lastFullInjectStep: -5, dropRetryCount: -2 },
      opts,
    );
    assert.equal(sanitized.lastDeliveryMode, '');
    assert.equal(sanitized.lastFullInjectStep, -1);
    assert.equal(sanitized.dropRetryCount, 0);
  });

  it('reads a v1.0.x file verbatim and drops only obsolete metadata on explicit save and restore', () => {
    const file = path.join(getPaths(opts).charactersDir, 'guide.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const raw = '---\nschemaVersion: 1\nid: "guide"\nkind: "character"\nname: "Guide"\ndefaultMode: "immersive"\n'
      + 'anchor: "A quiet greeting"\ncustomKey: "keep"\ntags:\n  - "companion"\n  - "coding"\n---\nOne\n---\nTwo\n';
    fs.writeFileSync(file, raw);
    const card = getCard('character', 'guide', opts);
    assert.equal(card.defaultMode, undefined);
    assert.equal(card.anchor, 'A quiet greeting');
    assert.deepEqual(card.tags, ['coding']);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
    const backup = storeModule.backupCard('character', 'guide', opts);
    assert.equal(fs.readFileSync(backup.filePath, 'utf8'), raw);
    const updated = saveCard('character', { id: 'guide', meta: { tagline: 'An edit' } }, opts);
    assert.equal(updated.body, card.body);
    assert.doesNotMatch(updated.rawMarkdown, /defaultMode|companion|immersive/);
    const restored = storeModule.restoreCardBackup('character', 'guide', backup.fileName, opts).card;
    assert.equal(restored.body, card.body);
    assert.match(restored.rawMarkdown, /customKey: "keep"/);
    assert.doesNotMatch(restored.rawMarkdown, /defaultMode|companion|immersive/);
    assert.equal(fs.readFileSync(backup.filePath, 'utf8'), raw);
  });

  it('keeps old favorites, drops obsolete keys on a normal write and ignores stale pane actions', () => {
    const draft = { token: 'old', mode: 'immersive', expiresAt: '2099-01-01T00:00:00Z' };
    const modes = ['companion', 'immersive'];
    const favorites = modes.map((mode, i) => ({
      id: 'fav' + i, label: 'Saved ' + i, characterId: 'guide', userId: null, mode,
    }));
    const file = getPaths(opts).bindingsFile;
    const before = JSON.stringify({ favorites, pendingDraft: draft, global: { mode: 'immersive' },
      workspaces: { [tmpDir]: { userId: 'reader', mode: 'companion' } },
      conversations: { old: { mode: 'immersive', memoryPaused: true, memoryRevision: 17 } } });
    fs.writeFileSync(file, before);
    const bindings = readBindings(opts);
    assert.equal(bindings.workspaces[normalizeWorkspacePath(tmpDir)].userId, 'reader');
    assert.equal(bindings.conversations.old.memoryRevision, 17);
    assert.equal(bindings.conversations.old.memoryPaused, true);
    assert.doesNotMatch(JSON.stringify(bindings), /"mode"|defaultMode/);
    assert.equal(isPendingDraftValid(bindings.pendingDraft), false);
    assert.equal(claimPendingDraft({ conversationId: 'new', allowOverwrite: true }, opts).claimed, false);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    manageFavorite({ action: 'apply', id: 'fav1', conversationId: 'old' }, opts);
    const saved = readBindings(opts);
    assert.deepEqual(saved.favorites, favorites.map(({ mode, ...selection }) => selection));
    assert.equal(saved.conversations.old.characterId, 'guide');
    assert.equal(saved.conversations.old.mode, undefined);
    assert.equal(saved.pendingDraft, null);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /"mode"|defaultMode/);
    assert.equal(setPendingDraft({ patch: { mode: 'immersive' } }, opts).draft, null);
    const real = setPendingDraft({ patch: { characterId: 'guide' }, workspacePath: '/project/a' }, opts);
    setPendingDraft({ patch: { mode: 'immersive' }, workspacePath: '/project/b' }, opts);
    assert.deepEqual(readBindings(opts).pendingDraft, real.draft);
  });

  it('manages pendingDraft lifecycle (tri-state, TTL, workspace match, atomic claim, anti-double-claim, deleteCard prune)', () => {
    assert.equal(DEFAULT_BINDINGS.pendingDraft, null);
    assert.equal(readBindings(opts).pendingDraft, null);

    saveCard('character', { id: 'luna', meta: { name: '露娜' }, body: 'b' }, opts);
    saveCard('user', { id: 'traveler', meta: { name: '旅人' }, body: 'u' }, opts);

    const t0 = Date.parse('2026-12-01T10:00:00.000Z');

    // 1. Set character override in workspace /ws/alpha
    const r1 = setPendingDraft(
      { patch: { characterId: 'luna' }, workspacePath: '/ws/alpha/', ttlMs: 30 * 60 * 1000, now: t0 },
      opts,
    );
    assert.ok(r1.draft);
    assert.match(r1.draft.token, /^draft_/);
    assert.equal(r1.draft.workspacePath, normalizeWorkspacePath('/ws/alpha'));
    assert.equal(r1.draft.characterId, 'luna');
    assert.equal('userId' in r1.draft, false);
    assert.equal(isPendingDraftValid(r1.draft, { workspacePath: '/ws/alpha', now: t0 + 1000 }), true);
    assert.equal(isPendingDraftValid(r1.draft, { workspacePath: '', now: t0 + 1000 }), true);
    assert.equal(isPendingDraftValid(r1.draft, { workspacePath: '/ws/beta', now: t0 + 1000 }), false);
    assert.equal(isPendingDraftValid(r1.draft, { workspacePath: '/ws/alpha', now: t0 + 30 * 60 * 1000 }), false);

    // 2. Merge a user into the active draft, ignoring obsolete fields.
    const r2 = setPendingDraft(
      { patch: { userId: 'traveler' }, workspacePath: '/ws/alpha', now: t0 + 2000 },
      opts,
    );
    assert.equal(r2.draft.token, r1.draft.token);
    assert.equal(r2.draft.characterId, 'luna');
    assert.equal(r2.draft.userId, 'traveler');
    assert.equal(r2.draft.mode, undefined);

    // 3. Reverting all fields to inherit clears pendingDraft to null
    const rClearViaInherit = setPendingDraft(
      {
        patch: { characterId: INHERIT_SENTINEL, userId: INHERIT_SENTINEL, mode: INHERIT_SENTINEL },
        workspacePath: '/ws/alpha',
        now: t0 + 3000,
      },
      opts,
    );
    assert.equal(rClearViaInherit.draft, null);
    assert.equal(readBindings(opts).pendingDraft, null);

    // 4. Explicit vanilla draft (null/null) stays non-null and can be cleared via clearPendingDraft
    const rVanilla = setPendingDraft(
      { patch: { characterId: null, userId: null }, workspacePath: '/ws/alpha', now: t0 + 4000 },
      opts,
    );
    assert.equal(rVanilla.draft.characterId, null);
    assert.equal(rVanilla.draft.userId, null);
    const cleared = clearPendingDraft(opts);
    assert.equal(cleared.cleared, true);
    assert.equal(readBindings(opts).pendingDraft, null);
    assert.equal(clearPendingDraft(opts).cleared, false);

    // 5. Claim draft: rejects mismatched workspace without destroying draft; promotes on match
    const rActive = setPendingDraft(
      { patch: { characterId: 'luna' }, workspacePath: '/ws/alpha', now: t0 + 5000 },
      opts,
    );
    const mismatchClaim = claimPendingDraft(
      { conversationId: 'conv-other-ws', workspacePath: '/ws/beta', now: t0 + 6000 },
      opts,
    );
    assert.equal(mismatchClaim.claimed, false);
    assert.ok(readBindings(opts).pendingDraft); // still preserved for /ws/alpha

    // Existing explicit conversation binding is not overwritten when allowOverwrite=false
    setBindingScope({ scope: 'conversation', conversationId: 'conv-existing', patch: { characterId: null } }, opts);
    const blockedClaim = claimPendingDraft(
      { conversationId: 'conv-existing', workspacePath: '/ws/alpha', now: t0 + 6000 },
      opts,
    );
    assert.equal(blockedClaim.claimed, false);
    assert.ok(readBindings(opts).pendingDraft);

    // Atomic promotion into new conversation
    const okClaim = claimPendingDraft(
      { conversationId: 'conv-new-1', workspacePath: '/ws/alpha', now: t0 + 7000 },
      opts,
    );
    assert.equal(okClaim.claimed, true);
    assert.equal(okClaim.draft.token, rActive.draft.token);
    assert.equal(okClaim.bindings.pendingDraft, null);
    assert.equal(okClaim.bindings.conversations['conv-new-1'].characterId, 'luna');
    assert.equal(okClaim.bindings.conversations['conv-new-1'].mode, undefined);
    assert.equal(okClaim.bindings.conversations['conv-new-1'].claimedDraftToken, rActive.draft.token);

    // Second claim attempt after promotion returns claimed: false
    const secondClaim = claimPendingDraft(
      { conversationId: 'conv-new-2', workspacePath: '/ws/alpha', now: t0 + 8000 },
      opts,
    );
    assert.equal(secondClaim.claimed, false);

    // 6. Expired draft is rejected and cleaned up on claimPendingDraft
    setPendingDraft(
      { patch: { characterId: 'luna' }, workspacePath: '/ws/alpha', ttlMs: 1000, now: t0 + 10000 },
      opts,
    );
    const expClaim = claimPendingDraft(
      { conversationId: 'conv-expired', workspacePath: '/ws/alpha', now: t0 + 12000 },
      opts,
    );
    assert.equal(expClaim.claimed, false);
    assert.equal(readBindings(opts).pendingDraft, null);

    // 7. deleteCard prunes dangling card reference in pendingDraft
    setPendingDraft({ patch: { characterId: 'luna' }, workspacePath: '/ws/alpha', now: t0 + 15000 }, opts);
    assert.equal(readBindings(opts).pendingDraft.characterId, 'luna');
    deleteCard('character', 'luna', opts);
    assert.equal(readBindings(opts).pendingDraft, null);
  });
});

describe('core/host-compat', () => {
  let tmpDir;
  let opts;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-compat-'));
    opts = { dataDir: tmpDir };
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('normalizes host versions and classifies metadata.user_markdown safety accurately', () => {
    assert.equal(normalizeHostVersion('hub-2.37.0'), '2.37.0');
    assert.equal(normalizeHostVersion('v2.36.4-beta.1'), '2.36.4');
    assert.equal(normalizeHostVersion('2.37.0'), '2.37.0');
    assert.equal(normalizeHostVersion('unknown'), '');
    assert.equal(normalizeHostVersion(null), '');

    assert.equal(isMetadataUserMarkdownSafe('2.37.0'), false);
    assert.equal(isMetadataUserMarkdownSafe('hub-2.37.0'), false);
    assert.equal(isMetadataUserMarkdownSafe('2.38.0'), false);
    assert.equal(isMetadataUserMarkdownSafe('2.39.0'), false);
    assert.equal(isMetadataUserMarkdownSafe('2.40.0'), false);
    assert.equal(isMetadataUserMarkdownSafe('hub-2.40.1'), false);
    assert.equal(isMetadataUserMarkdownSafe('2.36.0', { platform: 'linux' }), true);
    assert.equal(isMetadataUserMarkdownSafe('2.36.0', { platform: 'darwin' }), false);
    assert.equal(isMetadataUserMarkdownSafe('hub-2.36.5'), true);
    assert.equal(isMetadataUserMarkdownSafe('2.41.1'), true);
    assert.equal(isMetadataUserMarkdownSafe('2.41.3'), true);
    assert.equal(isMetadataUserMarkdownSafe('hub-2.42.0'), true);
    assert.equal(isMetadataUserMarkdownSafe('3.0.0'), true);
    assert.equal(isMetadataUserMarkdownSafe('2.41.0'), null);
    assert.equal(isMetadataUserMarkdownSafe('2.35.2'), null);
    assert.equal(isMetadataUserMarkdownSafe('1.5.29'), null);
    assert.equal(isMetadataUserMarkdownSafe(''), null);
  });

  it('detects host version from env, exe adjacent package.json, and daemon hub_*.json with Fail-Open fallback', () => {
    const emptyAppData = path.join(tmpDir, 'empty-appdata');
    fs.mkdirSync(emptyAppData, { recursive: true });

    // 1. env.ANTIGRAVITY_LS_VERSION takes top precedence
    const fromEnv = detectHostVersion({
      env: { ANTIGRAVITY_LS_VERSION: 'hub-2.37.0' },
      appDataDir: emptyAppData,
    });
    assert.equal(fromEnv.version, '2.37.0');
    assert.equal(fromEnv.rawVersion, 'hub-2.37.0');
    assert.equal(fromEnv.source, 'env:ANTIGRAVITY_LS_VERSION');
    assert.equal(fromEnv.metadataSafe, false);

    // 2. env.ANTIGRAVITY_AGENTAPI_EXE adjacent package.json
    const appRoot = path.join(tmpDir, 'Antigravity');
    const exeDir = path.join(appRoot, 'resources', 'app', 'bin');
    fs.mkdirSync(exeDir, { recursive: true });
    atomicWriteJsonSync(path.join(appRoot, 'resources', 'app', 'package.json'), {
      name: 'antigravity',
      version: '2.36.0',
    });
    const fromExe = detectHostVersion({
      env: { ANTIGRAVITY_AGENTAPI_EXE: path.join(exeDir, 'agentapi') },
      appDataDir: emptyAppData,
      platform: 'linux',
    });
    assert.equal(fromExe.version, '2.36.0');
    assert.equal(fromExe.metadataSafe, true);

    const fromExeDarwin = detectHostVersion({
      env: { ANTIGRAVITY_AGENTAPI_EXE: path.join(exeDir, 'agentapi') },
      appDataDir: emptyAppData,
      platform: 'darwin',
    });
    assert.equal(fromExeDarwin.version, '2.36.0');
    assert.equal(fromExeDarwin.metadataSafe, false);

    // 3. <appDataDir>/daemon/hub_*.json: matches ANTIGRAVITY_LS_ADDRESS port first & filters stale dead-PID files
    const daemonDir = path.join(tmpDir, 'appdata-daemon', 'daemon');
    fs.mkdirSync(daemonDir, { recursive: true });
    const stalePath = path.join(daemonDir, 'hub_36715.json');
    const livePath = path.join(daemonDir, 'hub_41519.json');
    atomicWriteJsonSync(stalePath, { pid: 99999999, httpPort: 36715, lsVersion: '2.31.0' });
    atomicWriteJsonSync(livePath, { pid: process.pid, httpPort: 41519, lsVersion: '2.37.0' });
    // Even if stale dead-PID file has a newer mtime, live PID wins
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(stalePath, future, future);

    const fromDaemonExact = detectHostVersion({
      env: {
        ANTIGRAVITY_LS_ADDRESS: 'localhost:41519',
        ANTIGRAVITY_APP_DATA_DIR: path.join(tmpDir, 'appdata-daemon'),
      },
    });
    assert.equal(fromDaemonExact.version, '2.37.0');
    assert.equal(fromDaemonExact.source, 'daemon:hub_41519.json');
    assert.equal(fromDaemonExact.metadataSafe, false);

    const fromDaemonLivePid = detectHostVersion({
      env: {},
      appDataDir: path.join(tmpDir, 'appdata-daemon'),
    });
    assert.equal(fromDaemonLivePid.version, '2.37.0');
    assert.equal(fromDaemonLivePid.source, 'daemon:hub_41519.json');
    assert.equal(fromDaemonLivePid.metadataSafe, false);

    // Dead-PID-only daemon directory returns unknown (ignores stale files)
    const staleOnlyAppData = path.join(tmpDir, 'appdata-stale');
    fs.mkdirSync(path.join(staleOnlyAppData, 'daemon'), { recursive: true });
    atomicWriteJsonSync(path.join(staleOnlyAppData, 'daemon', 'hub_36873.json'), {
      pid: 99999999,
      lsVersion: '2.35.0',
    });
    const staleOnly = detectHostVersion({ env: {}, appDataDir: staleOnlyAppData });
    assert.equal(staleOnly.version, '');
    assert.equal(staleOnly.source, 'unknown');

    // 4. Unknown when nothing is present
    const unknown = detectHostVersion({ env: {}, appDataDir: emptyAppData });
    assert.equal(unknown.version, '');
    assert.equal(unknown.source, 'unknown');
    assert.equal(unknown.metadataSafe, null);
  });

  it('writes and reads host-env.json cache and resolves allowMetadata precedence cleanly', () => {
    const emptyAppData = path.join(tmpDir, 'empty-appdata');
    fs.mkdirSync(emptyAppData, { recursive: true });

    assert.equal(readHostEnvCache(opts), null);

    const written = writeHostEnvCache(
      { version: '2.37.0', rawVersion: 'hub-2.37.0', source: 'env:ANTIGRAVITY_LS_VERSION' },
      opts,
    );
    assert.equal(written.version, '2.37.0');
    assert.equal(written.metadataSafe, false);

    const cached = readHostEnvCache(opts);
    assert.equal(cached.version, '2.37.0');
    assert.equal(cached.metadataSafe, false);

    // Fallback to cache when live detection has no signal
    const fromCache = resolveHostCompat({ env: {}, appDataDir: emptyAppData, opts });
    assert.equal(fromCache.version, '2.37.0');
    assert.equal(fromCache.source, 'cache');
    assert.equal(fromCache.metadataSafe, false);
    assert.equal(fromCache.allowMetadata, false);

    // Explicit hostVersion override wins over cache
    const override236 = resolveHostCompat({
      env: {},
      appDataDir: emptyAppData,
      opts,
      hostVersion: '2.36.0',
      platform: 'linux',
    });
    assert.equal(override236.version, '2.36.0');
    assert.equal(override236.metadataSafe, true);
    assert.equal(override236.allowMetadata, true);

    // macOS 2.36.0 is shielded automatically (hub-2.36.0 ScrubInternalFields panic)
    const darwin236 = resolveHostCompat({
      env: {},
      appDataDir: emptyAppData,
      opts,
      hostVersion: '2.36.0',
      platform: 'darwin',
    });
    assert.equal(darwin236.version, '2.36.0');
    assert.equal(darwin236.metadataSafe, false);
    assert.equal(darwin236.allowMetadata, false);

    // Explicit boolean allowMetadata wins over version detection
    const forcedAllow = resolveHostCompat({
      env: {},
      appDataDir: emptyAppData,
      opts,
      hostVersion: '2.37.0',
      allowMetadata: true,
    });
    assert.equal(forcedAllow.metadataSafe, false);
    assert.equal(forcedAllow.allowMetadata, true);

    // Corrupt host-env.json fails open
    atomicWriteFileSync(path.join(tmpDir, 'host-env.json'), '{broken');
    assert.equal(readHostEnvCache(opts), null);
    const failOpen = resolveHostCompat({ env: {}, appDataDir: emptyAppData, opts });
    assert.equal(failOpen.allowMetadata, true);
  });

  it('normalizes Windows workspace paths, deduplicates case variants, and matches pendingDraft case-insensitively', () => {
    ensureDataStore(opts);
    saveCard('character', { id: 'luna', meta: { name: '露娜' }, body: 'Hi' }, opts);
    saveCard('character', { id: 'sora', meta: { name: '苍' }, body: 'Hi' }, opts);

    assert.equal(normalizeWorkspacePath('file:///c%3A/Users/Me/Proj/'), 'C:\\Users\\Me\\Proj');
    assert.equal(normalizeWorkspacePath('c:\\Users\\Me\\Proj\\'), 'C:\\Users\\Me\\Proj');
    assert.equal(normalizeWorkspacePath('C:/Users/Me/Proj/'), 'C:\\Users\\Me\\Proj');
    assert.equal(normalizeWorkspacePath('file://fileserver/team/repo/'), '\\\\fileserver\\team\\repo');
    assert.equal(isSameWorkspacePath('c:\\Users\\Me\\Proj', 'C:\\users\\me\\proj\\'), true);
    assert.equal(getWorkspaceLookupKey('C:\\Users\\Me\\Proj'), 'c:\\users\\me\\proj');

    // Setting binding with lowercase drive & updating via file URI + different case merges into 1 canonical entry
    setBindingScope(
      { scope: 'workspace', workspacePath: 'c:\\users\\me\\proj\\', patch: { characterId: 'luna' } },
      opts,
    );
    setBindingScope(
      { scope: 'workspace', workspacePath: 'file:///C%3A/Users/Me/Proj/', patch: { characterId: 'sora' } },
      opts,
    );

    const bindings = readBindings(opts);
    assert.equal(Object.keys(bindings.workspaces).length, 1);
    const matched = findWorkspaceBindingEntry(bindings.workspaces, 'c:\\USERS\\ME\\PROJ');
    assert.ok(matched);
    assert.equal(matched.entry.characterId, 'sora');

    // pendingDraft workspace match is case-insensitive for Windows paths
    const { draft } = setPendingDraft(
      { patch: { characterId: 'luna' }, workspacePath: 'C:\\Users\\Me\\Proj', now: '2026-12-01T10:00:00.000Z' },
      opts,
    );
    assert.equal(
      isPendingDraftValid(draft, { workspacePath: 'file:///c%3A/users/me/proj/', now: '2026-12-01T10:05:00.000Z' }),
      true,
    );
  });

  it('duplicates avatars on card clone and cleans up orphaned avatars when cleared or deleted', () => {
    ensureDataStore(opts);
    saveCard('character', { id: 'luna', meta: { name: '露娜' }, body: 'Original' }, opts);
    saveAvatar({ kind: 'character', id: 'luna', mimeType: 'image/png', base64: VALID_PNG_BASE64 }, opts);
    assert.equal(fs.existsSync(resolveAvatarPath('character-luna.png', opts)), true);

    // Clone card passing original avatar -> creates its own owned avatar file
    const cloned = saveCard(
      'character',
      { createNew: true, meta: { name: '露娜 (副本)', avatar: 'character-luna.png' }, body: 'Clone' },
      opts,
    );
    assert.notEqual(cloned.id, 'luna');
    assert.equal(cloned.avatar, `character-${cloned.id}.png`);
    assert.equal(fs.existsSync(resolveAvatarPath(cloned.avatar, opts)), true);
    assert.equal(fs.existsSync(resolveAvatarPath('character-luna.png', opts)), true);

    // Clearing avatar on original removes original's orphaned avatar without touching clone's avatar
    const cleared = saveCard('character', { id: 'luna', meta: { avatar: '' } }, opts);
    assert.equal(cleared.avatar, '');
    assert.equal(fs.existsSync(path.join(tmpDir, 'avatars', 'character-luna.png')), false);
    assert.equal(fs.existsSync(resolveAvatarPath(cloned.avatar, opts)), true);

    // Deleting clone cleans up clone's owned avatar
    deleteCard('character', cloned.id, opts);
    assert.equal(fs.existsSync(path.join(tmpDir, 'avatars', cloned.avatar)), false);
  });

  it('creates timestamped card backups inside backups/cards, previews them, restores safely with backup-before-restore, and rejects traversal/cross-card misuse', () => {
    ensureDataStore(opts);
    saveCard(
      'character',
      { id: 'alpha', createNew: true, meta: { name: 'Alpha v1', tagline: 'First draft' }, body: 'Body v1' },
      opts,
    );
    saveCard('user', { id: 'beta', createNew: true, meta: { name: 'Beta' }, body: 'Beta user body' }, opts);
    assert.equal(backupCard('character', 'does-not-exist', opts), null);

    const snap1 = backupCard('character', 'alpha', opts);
    assert.ok(snap1);
    assert.ok(snap1.filePath.startsWith(getPaths(opts).cardBackupsDir));
    assert.match(fs.readFileSync(snap1.filePath, 'utf8'), /Body v1/);

    const backups = listCardBackups('character', 'alpha', opts);
    assert.equal(backups.length, 1);
    assert.equal(backups[0].fileName, snap1.fileName);

    // Update card to v2 before previewing and restoring v1
    saveCard(
      'character',
      { id: 'alpha', meta: { name: 'Alpha v2', tagline: 'Second draft' }, body: 'Body v2' },
      opts,
    );

    // Preview snapshot via readCardBackup
    const preview = readCardBackup('character', 'alpha', snap1.fileName, opts);
    assert.equal(preview.kind, 'character');
    assert.equal(preview.id, 'alpha');
    assert.equal(preview.fileName, snap1.fileName);
    assert.equal(preview.filePath, snap1.filePath);
    assert.ok(preview.size > 0);
    assert.ok(Number.isFinite(preview.mtimeMs));
    assert.equal(preview.card.name, 'Alpha v1');
    assert.equal(preview.card.defaultMode, undefined);
    assert.equal(preview.card.body, 'Body v1');

    // Restore v1 -> automatically backs up current v2 first, then writes v1 atomically
    const restored = restoreCardBackup('character', 'alpha', snap1.fileName, opts);
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredFrom, snap1.fileName);
    assert.equal(restored.restoredFromPath, snap1.filePath);
    assert.ok(restored.backedUpCurrent);
    assert.notEqual(restored.backedUpCurrent.fileName, snap1.fileName);
    assert.match(fs.readFileSync(restored.backedUpCurrent.filePath, 'utf8'), /Body v2/);
    assert.equal(restored.card.id, 'alpha');
    assert.equal(restored.card.name, 'Alpha v1');
    assert.equal(restored.card.defaultMode, undefined);
    assert.equal(restored.card.body, 'Body v1');
    assert.equal(getCard('character', 'alpha', opts)?.body, 'Body v1');

    // Restoring when current card was deleted succeeds with backedUpCurrent === null
    deleteCard('character', 'alpha', opts);
    assert.equal(getCard('character', 'alpha', opts), null);
    const restoredAfterDelete = restoreCardBackup('character', 'alpha', snap1.fileName, opts);
    assert.equal(restoredAfterDelete.ok, true);
    assert.equal(restoredAfterDelete.backedUpCurrent, null);
    assert.equal(getCard('character', 'alpha', opts)?.body, 'Body v1');

    // Restoring oldest snapshot in a full MAX_CARD_BACKUPS ring reads snapshot before pruning
    const ringSnapshots = [];
    for (let i = 0; i < MAX_CARD_BACKUPS; i += 1) {
      saveCard('character', { id: 'ring', meta: { name: `Ring ${i}` }, body: `Ring body ${i}` }, opts);
      const b = backupCard('character', 'ring', opts);
      const t = new Date(Date.now() - (MAX_CARD_BACKUPS - i) * 5000);
      fs.utimesSync(b.filePath, t, t);
      ringSnapshots.push(b);
    }
    saveCard('character', { id: 'ring', meta: { name: 'Ring Latest' }, body: 'Ring latest body' }, opts);
    const oldestRestore = restoreCardBackup('character', 'ring', ringSnapshots[0].fileName, opts);
    assert.equal(oldestRestore.ok, true);
    assert.equal(oldestRestore.card.body, 'Ring body 0');
    assert.ok(oldestRestore.backedUpCurrent);
    assert.match(fs.readFileSync(oldestRestore.backedUpCurrent.filePath, 'utf8'), /Ring latest body/);

    // Reject path traversal, cross-card ownership, bare prefix without stamp, symlinks, empty, and oversized files
    const betaSnap = backupCard('user', 'beta', opts);
    assert.ok(betaSnap);
    assert.throws(() => readCardBackup('character', 'alpha', '../bindings.json', opts), /Invalid backup filename/);
    assert.throws(() => readCardBackup('character', 'alpha', 'sub/character-alpha.1.md', opts), /Invalid backup filename/);
    assert.throws(() => readCardBackup('character', 'alpha', '/etc/passwd', opts), /Invalid backup filename/);
    assert.throws(() => readCardBackup('character', 'alpha', 'character-alpha.md', opts), /does not belong/);
    assert.throws(() => readCardBackup('character', 'alpha', betaSnap.fileName, opts), /does not belong/);
    assert.throws(() => restoreCardBackup('character', 'alpha', betaSnap.fileName, opts), /does not belong/);
    assert.throws(() => restoreCardBackup('character', 'alpha', 'character-alpha.missing.md', opts), /not found/);
    assert.throws(() => restoreCardBackup('invalid', 'alpha', snap1.fileName, opts), /Invalid card kind/);
    assert.throws(() => restoreCardBackup('character', '../bad', snap1.fileName, opts), /Invalid card id/);

    // Empty and oversized backup files are rejected
    const emptyName = 'character-alpha.empty.md';
    fs.writeFileSync(path.join(getPaths(opts).cardBackupsDir, emptyName), '', 'utf8');
    assert.throws(() => readCardBackup('character', 'alpha', emptyName, opts), /empty/);

    const hugeName = 'character-alpha.huge.md';
    fs.writeFileSync(
      path.join(getPaths(opts).cardBackupsDir, hugeName),
      Buffer.alloc(MAX_CARD_BACKUP_BYTES + 16, 0x61),
    );
    assert.throws(() => readCardBackup('character', 'alpha', hugeName, opts), /exceeds maximum size/);
  });

  it('blocks backup symlink escape inside backups/cards', (t) => {
    ensureDataStore(opts);
    saveCard('character', { id: 'alpha', createNew: true, meta: { name: 'Alpha' }, body: 'Body' }, opts);
    assert.ok(backupCard('character', 'alpha', opts));
    const outsideMd = path.join(tmpDir, 'outside.md');
    fs.writeFileSync(outsideMd, '---\nname: "Escape"\n---\nEscape body\n', 'utf8');
    const escapeLink = path.join(getPaths(opts).cardBackupsDir, 'character-alpha.symlink.md');
    try {
      fs.symlinkSync(outsideMd, escapeLink);
    } catch (err) {
      if (process.platform === 'win32' && (err?.code === 'EPERM' || err?.code === 'EACCES')) {
        return t.skip(`Symlink creation not permitted on Windows (${err.code})`);
      }
      throw err;
    }
    assert.throws(() => readCardBackup('character', 'alpha', 'character-alpha.symlink.md', opts));
    assert.throws(() => restoreCardBackup('character', 'alpha', 'character-alpha.symlink.md', opts));
  });
});
