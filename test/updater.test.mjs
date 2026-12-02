import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  compareSemver,
  createUpdater,
  inspectInstallMode,
  isNewerVersion,
  parseGitHubRepo,
  parseSemver,
  RUNTIME_ENTRIES,
} from '../core/updater.mjs';
import {
  inspectInstall,
  installCopy,
  parseArgs,
  uninstallPlugin,
} from '../scripts/install.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const INSTALL_SCRIPT = path.join(REPO_ROOT, 'scripts', 'install.mjs');

function makeTempDir(prefix = 'agy-soul-updater-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakePluginTree(rootDir, { version = '0.1.0', name = 'agy-soul', extraMarker = 'v1', includeGit = false, omitEntry = '' } = {}) {
  fs.mkdirSync(rootDir, { recursive: true });
  const manifest = {
    name,
    displayName: 'Soul Studio · 灵魂人格',
    version,
    homepage: 'https://github.com/SparkBubble/agy-soul',
    repository: 'https://github.com/SparkBubble/agy-soul',
  };
  if (omitEntry !== 'plugin.json') {
    fs.writeFileSync(path.join(rootDir, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }
  if (omitEntry !== 'hooks.json') {
    fs.writeFileSync(path.join(rootDir, 'hooks.json'), JSON.stringify({ 'agy-soul': {} }, null, 2), 'utf8');
  }

  const dirs = ['assets', 'core', 'hooks', 'sidecars', 'skills', 'scripts'];
  for (const dir of dirs) {
    if (omitEntry === dir) continue;
    fs.mkdirSync(path.join(rootDir, dir), { recursive: true });
    fs.writeFileSync(path.join(rootDir, dir, 'marker.txt'), `${dir}:${extraMarker}\n`, 'utf8');
  }
  if (omitEntry !== 'README.md') {
    fs.writeFileSync(path.join(rootDir, 'README.md'), `# agy-soul ${version}\n`, 'utf8');
  }
  if (includeGit) {
    fs.mkdirSync(path.join(rootDir, '.git'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
  }
}

function createTarGzBuffer(parentDir, topDirName) {
  const outPath = path.join(parentDir, `${topDirName}.tar.gz`);
  execFileSync('tar', ['-czf', outPath, '-C', parentDir, topDirName]);
  return fs.readFileSync(outPath);
}

function createUserDataFixture(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'characters'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'users'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'pairs'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'characters', 'my-soul.md'), '# My Custom Soul\nKeep me forever!\n', 'utf8');
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ theme: 'night' }), 'utf8');
}

function mockJsonResponse(body, { status = 200, headers = {} } = {}) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const textBody = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k) => headerMap.get(String(k).toLowerCase()) ?? null,
    },
    async json() {
      return JSON.parse(textBody);
    },
    async text() {
      return textBody;
    },
    async arrayBuffer() {
      const buf = Buffer.from(textBody, 'utf8');
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  };
}

function mockBinaryResponse(buffer, { status = 200, headers = {} } = {}) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k) => headerMap.get(String(k).toLowerCase()) ?? null,
    },
    async arrayBuffer() {
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    },
    async text() {
      return buffer.toString('utf8');
    },
  };
}

function runInstallCli(args, { env = {} } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [INSTALL_SCRIPT, ...args], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      status: typeof err.status === 'number' ? err.status : 1,
      stdout: String(err.stdout || ''),
      stderr: String(err.stderr || ''),
    };
  }
}

// ============================================================================
// 1. Pure Helpers: compareSemver, parseSemver, parseGitHubRepo, inspectInstallMode
// ============================================================================

test('parseSemver & compareSemver handle standard, v-prefixed, and prerelease versions', () => {
  assert.deepEqual(parseSemver('v1.2.3')?.version, '1.2.3');
  assert.equal(parseSemver('not-a-version'), null);
  assert.equal(parseSemver('1.2.3-'), null);

  assert.equal(compareSemver('0.1.0', '0.1.0'), 0);
  assert.equal(compareSemver('v0.2.0', '0.1.9'), 1);
  assert.equal(compareSemver('0.1.9', 'v0.2.0'), -1);
  assert.equal(compareSemver('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10'), -1);
  assert.equal(compareSemver('1.0.0-beta', '1.0.0-alpha'), 1);
  assert.equal(compareSemver('1.2.3+build.1', '1.2.3+build.99'), 0);

  assert.equal(isNewerVersion('0.2.0', '0.1.0'), true);
  assert.equal(isNewerVersion('0.1.0', '0.1.0'), false);
  assert.equal(isNewerVersion('0.0.9', '0.1.0'), false);
});

test('parseGitHubRepo parses slugs, HTTPS URLs, SSH URLs, and rejects non-GitHub URLs', () => {
  assert.deepEqual(parseGitHubRepo('SparkBubble/agy-soul'), {
    owner: 'SparkBubble',
    repo: 'agy-soul',
    slug: 'SparkBubble/agy-soul',
    url: 'https://github.com/SparkBubble/agy-soul',
  });
  assert.equal(parseGitHubRepo('https://github.com/SparkBubble/agy-soul')?.slug, 'SparkBubble/agy-soul');
  assert.equal(parseGitHubRepo('https://github.com/SparkBubble/agy-soul.git')?.slug, 'SparkBubble/agy-soul');
  assert.equal(parseGitHubRepo('git+https://github.com/SparkBubble/agy-soul.git')?.slug, 'SparkBubble/agy-soul');
  assert.equal(parseGitHubRepo('git@github.com:SparkBubble/agy-soul.git')?.slug, 'SparkBubble/agy-soul');
  assert.equal(parseGitHubRepo({ url: 'https://github.com/SparkBubble/agy-soul/' })?.slug, 'SparkBubble/agy-soul');

  assert.equal(parseGitHubRepo('https://gitlab.com/SparkBubble/agy-soul'), null);
  assert.equal(parseGitHubRepo('not-a-repo'), null);
  assert.equal(parseGitHubRepo(null), null);
});

test('inspectInstallMode differentiates copy, git, symlink, and missing roots', () => {
  const tmp = makeTempDir();
  try {
    const copyDir = path.join(tmp, 'copy-plugin');
    const gitDir = path.join(tmp, 'git-plugin');
    const linkPath = path.join(tmp, 'link-plugin');
    createFakePluginTree(copyDir, { version: '0.1.0' });
    createFakePluginTree(gitDir, { version: '0.1.0', includeGit: true });
    fs.symlinkSync(copyDir, linkPath, 'dir');

    const copyInfo = inspectInstallMode(copyDir);
    assert.equal(copyInfo.installMode, 'copy');
    assert.equal(copyInfo.canAutoUpdate, true);

    const gitInfo = inspectInstallMode(gitDir);
    assert.equal(gitInfo.installMode, 'git');
    assert.equal(gitInfo.canAutoUpdate, false);
    assert.equal(gitInfo.code, 'ERR_DEV_GIT_REPO');

    const linkInfo = inspectInstallMode(linkPath);
    assert.equal(linkInfo.installMode, 'symlink');
    assert.equal(linkInfo.canAutoUpdate, false);
    assert.equal(linkInfo.code, 'ERR_SYMLINK_INSTALL');

    const missingInfo = inspectInstallMode(path.join(tmp, 'does-not-exist'));
    assert.equal(missingInfo.installMode, 'missing');
    assert.equal(missingInfo.canAutoUpdate, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================================
// 2. checkForUpdates: Release, Tags Fallback, Branch Fallback, TTL Cache & force
// ============================================================================

test('checkForUpdates parses GitHub Latest Release, honors TTL cache, and respects force: true', async () => {
  const tmp = makeTempDir();
  try {
    const pluginRoot = path.join(tmp, 'agy-soul');
    createFakePluginTree(pluginRoot, { version: '0.1.0' });

    let nowMs = 1_700_000_000_000;
    let fetchCalls = 0;

    const updater = createUpdater({
      pluginRoot,
      cacheTtlMs: 60_000,
      nowFn: () => nowMs,
      fetchImpl: async (url) => {
        fetchCalls += 1;
        assert.equal(url, 'https://api.github.com/repos/SparkBubble/agy-soul/releases/latest');
        return mockJsonResponse(
          {
            tag_name: fetchCalls === 1 ? 'v0.2.0' : 'v0.3.0',
            html_url: `https://github.com/SparkBubble/agy-soul/releases/tag/${fetchCalls === 1 ? 'v0.2.0' : 'v0.3.0'}`,
            body: '## Highlights\n- Pure copy installer\n- Auto-updater',
            published_at: '2026-12-01T10:00:00Z',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          },
          { status: 200, headers: { etag: `"etag-${fetchCalls}"` } },
        );
      },
    });

    // Initial cached status before any check
    const initial = updater.getCachedStatus();
    assert.equal(initial.currentVersion, '0.1.0');
    assert.equal(initial.latestVersion, null);
    assert.equal(initial.updateAvailable, false);
    assert.equal(initial.canAutoUpdate, true);
    assert.equal(initial.installMode, 'copy');

    // First network check
    const first = await updater.checkForUpdates();
    assert.equal(fetchCalls, 1);
    assert.equal(first.currentVersion, '0.1.0');
    assert.equal(first.latestVersion, '0.2.0');
    assert.equal(first.latestTag, 'v0.2.0');
    assert.equal(first.updateAvailable, true);
    assert.equal(first.source, 'release');
    assert.equal(first.fromCache, false);
    assert.match(first.releaseNotes, /Auto-updater/);
    assert.equal(first.releaseUrl, 'https://github.com/SparkBubble/agy-soul/releases/tag/v0.2.0');
    assert.ok(first.checkedAt);

    // Within TTL -> served from cache without hitting network
    nowMs += 30_000;
    const cached = await updater.checkForUpdates();
    assert.equal(fetchCalls, 1);
    assert.equal(cached.fromCache, true);
    assert.equal(cached.latestVersion, '0.2.0');

    // force: true bypasses TTL cache
    const forced = await updater.checkForUpdates({ force: true });
    assert.equal(fetchCalls, 2);
    assert.equal(forced.fromCache, false);
    assert.equal(forced.latestVersion, '0.3.0');

    // Cache expired after TTL -> fetches again
    nowMs += 61_000;
    const expired = await updater.checkForUpdates();
    assert.equal(fetchCalls, 3);
    assert.equal(expired.fromCache, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkForUpdates falls back to tags and then default branch plugin.json when no formal release exists', async () => {
  const tmp = makeTempDir();
  try {
    const pluginRoot = path.join(tmp, 'agy-soul');
    createFakePluginTree(pluginRoot, { version: '0.1.0' });

    // Case A: 404 on /releases/latest -> falls back to /tags
    const updaterTags = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({ message: 'Not Found' }, { status: 404 });
        }
        if (url.includes('/tags')) {
          return mockJsonResponse([
            { name: 'v0.1.5', tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.1.5' },
            { name: 'v0.2.1', tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.1' },
            { name: 'v0.3.0-beta.1', tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.3.0-beta.1' },
          ]);
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const tagStatus = await updaterTags.checkForUpdates({ force: true });
    assert.equal(tagStatus.source, 'tag');
    assert.equal(tagStatus.latestVersion, '0.2.1');
    assert.equal(tagStatus.latestTag, 'v0.2.1');
    assert.equal(tagStatus.updateAvailable, true);

    // Case B: 404 on /releases/latest AND empty /tags -> falls back to /contents/plugin.json
    const updaterBranch = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({ message: 'Not Found' }, { status: 404 });
        }
        if (url.includes('/tags')) {
          return mockJsonResponse([]);
        }
        if (url.endsWith('/contents/plugin.json')) {
          const manifestB64 = Buffer.from(
            JSON.stringify({ name: 'agy-soul', version: '0.4.0' }),
            'utf8',
          ).toString('base64');
          return mockJsonResponse({
            encoding: 'base64',
            content: manifestB64,
            html_url: 'https://github.com/SparkBubble/agy-soul/blob/main/plugin.json',
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const branchStatus = await updaterBranch.checkForUpdates({ force: true });
    assert.equal(branchStatus.source, 'branch');
    assert.equal(branchStatus.latestVersion, '0.4.0');
    assert.equal(branchStatus.latestTag, 'main');
    assert.equal(branchStatus.updateAvailable, true);
    assert.equal(branchStatus.releaseUrl, 'https://github.com/SparkBubble/agy-soul/tree/main');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkForUpdates fails silently when offline without throwing', async () => {
  const tmp = makeTempDir();
  try {
    const pluginRoot = path.join(tmp, 'agy-soul');
    createFakePluginTree(pluginRoot, { version: '0.1.0' });

    const updater = createUpdater({
      pluginRoot,
      fetchImpl: async () => {
        throw new Error('ENOTFOUND api.github.com');
      },
    });

    const status = await updater.checkForUpdates({ force: true });
    assert.equal(status.offline, true);
    assert.equal(status.updateAvailable, false);
    assert.match(status.reason, /ENOTFOUND/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkForUpdates handles ETag 304, rate-limit HEAD redirect fallback, and default repo fallback', async () => {
  const tmp = makeTempDir();
  try {
    const pluginRoot = path.join(tmp, 'agy-soul');
    createFakePluginTree(pluginRoot, { version: '0.1.0' });
    // Remove repository & homepage to verify fallback to SparkBubble/agy-soul
    const manifestPath = path.join(pluginRoot, 'plugin.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    delete manifest.repository;
    delete manifest.homepage;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    let nowMs = 1_700_000_000_000;
    let call = 0;

    const updater = createUpdater({
      pluginRoot,
      cacheTtlMs: 1000,
      nowFn: () => nowMs,
      fetchImpl: async (url, init) => {
        call += 1;
        if (call === 1) {
          assert.equal(url, 'https://api.github.com/repos/SparkBubble/agy-soul/releases/latest');
          return mockJsonResponse(
            {
              tag_name: 'v0.1.5',
              html_url: 'https://github.com/SparkBubble/agy-soul/releases/tag/v0.1.5',
              body: 'Patch release',
            },
            { status: 200, headers: { etag: '"etag-1"' } },
          );
        }
        if (call === 2) {
          assert.equal(init.headers['If-None-Match'], '"etag-1"');
          return mockJsonResponse('', { status: 304, headers: { etag: '"etag-1"' } });
        }
        if (url.endsWith('/releases/latest') && init.method === 'GET') {
          return mockJsonResponse(
            { message: 'API rate limit exceeded' },
            { status: 403, headers: { 'x-ratelimit-remaining': '0', 'retry-after': '120' } },
          );
        }
        if (url === 'https://github.com/SparkBubble/agy-soul/releases/latest' && init.method === 'HEAD') {
          return mockJsonResponse('', {
            status: 302,
            headers: { location: 'https://github.com/SparkBubble/agy-soul/releases/tag/v0.2.5' },
          });
        }
        throw new Error(`Unexpected call ${call}: ${init.method} ${url}`);
      },
    });

    const first = await updater.checkForUpdates();
    assert.equal(first.repo, 'SparkBubble/agy-soul');
    assert.equal(first.latestVersion, '0.1.5');

    // Expire TTL -> sends If-None-Match and handles 304
    nowMs += 2000;
    const second = await updater.checkForUpdates();
    assert.equal(second.latestVersion, '0.1.5');
    assert.equal(second.fromCache, false);

    // Expire TTL -> hits 403 rate limit -> falls back to HEAD /releases/latest redirect
    nowMs += 2000;
    const third = await updater.checkForUpdates();
    assert.equal(third.rateLimited, true);
    assert.equal(third.latestVersion, '0.2.5');
    assert.equal(third.updateAvailable, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================================
// 3. applyUpdate: Staging, Atomic Swap, SHA-256, Rollback, .git Guard & Security
// ============================================================================

test('applyUpdate downloads tarball via allowed redirect, verifies SHA-256, swaps runtime entries, and preserves user data', async () => {
  const tmp = makeTempDir();
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    const userDataDir = path.join(tmp, 'user-data', 'agy-soul');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'SparkBubble-agy-soul-abc123');

    createFakePluginTree(pluginRoot, { version: '0.1.0', extraMarker: 'old-v0.1.0' });
    createUserDataFixture(userDataDir);

    // Create v0.2.0 tarball containing runtime entries + an extra repo-only `test/` dir that should NOT be copied
    createFakePluginTree(releaseTree, { version: '0.2.0', extraMarker: 'new-v0.2.0' });
    fs.mkdirSync(path.join(releaseTree, 'test'), { recursive: true });
    fs.writeFileSync(path.join(releaseTree, 'test', 'should-not-install.txt'), 'dev only', 'utf8');
    const tarballBuf = createTarGzBuffer(buildParent, 'SparkBubble-agy-soul-abc123');
    const tarballSha = createHash('sha256').update(tarballBuf).digest('hex');

    let inProgressSeenDuringSwap = false;

    const updater = createUpdater({
      pluginRoot,
      env: { ANTIGRAVITY_SIDECAR_PORT: '18888', AGY_SOUL_DATA_DIR: userDataDir },
      onBeforeSwap: () => {
        inProgressSeenDuringSwap = updater.isUpdateInProgress();
      },
      fetchImpl: async (url) => {
        if (url === 'https://api.github.com/repos/SparkBubble/agy-soul/releases/latest') {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            html_url: 'https://github.com/SparkBubble/agy-soul/releases/tag/v0.2.0',
            body: 'Release v0.2.0',
            assets: [
              {
                name: 'agy-soul-v0.2.0.tar.gz',
                browser_download_url: 'https://github.com/SparkBubble/agy-soul/releases/download/v0.2.0/agy-soul-v0.2.0.tar.gz',
                digest: `sha256:${tarballSha}`,
              },
            ],
          });
        }
        if (url === 'https://github.com/SparkBubble/agy-soul/releases/download/v0.2.0/agy-soul-v0.2.0.tar.gz') {
          return mockJsonResponse('', {
            status: 302,
            headers: { location: 'https://objects.githubusercontent.com/github-production-release-asset/v0.2.0.tar.gz' },
          });
        }
        if (url === 'https://objects.githubusercontent.com/github-production-release-asset/v0.2.0.tar.gz') {
          return mockBinaryResponse(tarballBuf);
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const result = await updater.applyUpdate({ expectedVersion: '0.2.0', targetTag: 'v0.2.0' });
    assert.equal(result.ok, true);
    assert.equal(result.updated, true);
    assert.equal(result.fromVersion, '0.1.0');
    assert.equal(result.toVersion, '0.2.0');
    assert.equal(result.targetTag, 'v0.2.0');
    assert.equal(result.willRestart, true);
    assert.equal(inProgressSeenDuringSwap, true);
    assert.equal(updater.isUpdateInProgress(), false);

    // Verify swapped files in pluginRoot
    const installedManifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8'));
    assert.equal(installedManifest.version, '0.2.0');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'core', 'marker.txt'), 'utf8'), 'core:new-v0.2.0\n');
    // Repo-only `test/` directory must NOT leak into pure-copy pluginRoot
    assert.equal(fs.existsSync(path.join(pluginRoot, 'test')), false);

    // Verify cached status immediately reflects v0.2.0 and updateAvailable === false
    const postStatus = updater.getCachedStatus();
    assert.equal(postStatus.currentVersion, '0.2.0');
    assert.equal(postStatus.updateAvailable, false);

    // Verify user data directory is completely untouched
    assert.equal(
      fs.readFileSync(path.join(userDataDir, 'characters', 'my-soul.md'), 'utf8'),
      '# My Custom Soul\nKeep me forever!\n',
    );
    assert.equal(fs.readFileSync(path.join(userDataDir, 'settings.json'), 'utf8'), JSON.stringify({ theme: 'night' }));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyUpdate rolls back all runtime entries cleanly if swap fails midway', async () => {
  const tmp = makeTempDir();
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    const userDataDir = path.join(tmp, 'user-data', 'agy-soul');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'SparkBubble-agy-soul-v2');

    createFakePluginTree(pluginRoot, { version: '0.1.0', extraMarker: 'original-v0.1.0' });
    createUserDataFixture(userDataDir);
    createFakePluginTree(releaseTree, { version: '0.2.0', extraMarker: 'broken-v0.2.0' });
    const tarballBuf = createTarGzBuffer(buildParent, 'SparkBubble-agy-soul-v2');

    let rollbackCallbackCalled = false;

    const updater = createUpdater({
      pluginRoot,
      onRollback: (_err, info) => {
        rollbackCallbackCalled = Boolean(info?.rolledBack);
      },
      _swapEntryOverride: ({ rel }) => {
        // Fail AFTER plugin.json, hooks.json, assets, core have already been swapped!
        if (rel === 'sidecars') {
          const err = new Error('Simulated disk full during swap');
          err.code = 'ENOSPC';
          throw err;
        }
      },
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          });
        }
        return mockBinaryResponse(tarballBuf);
      },
    });

    await assert.rejects(
      () => updater.applyUpdate({ expectedVersion: '0.2.0' }),
      (err) => err.code === 'ENOSPC' && err.rolledBack === true,
    );

    assert.equal(rollbackCallbackCalled, true);
    assert.equal(updater.isUpdateInProgress(), false);

    // Every previously swapped entry MUST be restored back to v0.1.0
    const restoredManifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8'));
    assert.equal(restoredManifest.version, '0.1.0');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'core', 'marker.txt'), 'utf8'), 'core:original-v0.1.0\n');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'sidecars', 'marker.txt'), 'utf8'), 'sidecars:original-v0.1.0\n');

    // User data untouched
    assert.equal(
      fs.readFileSync(path.join(userDataDir, 'characters', 'my-soul.md'), 'utf8'),
      '# My Custom Soul\nKeep me forever!\n',
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyUpdate refuses to overwrite a .git dev working tree (ERR_DEV_GIT_REPO) or legacy symlink (ERR_SYMLINK_INSTALL)', async () => {
  const tmp = makeTempDir();
  try {
    const gitRoot = path.join(tmp, 'dev-repo');
    const copyRoot = path.join(tmp, 'copy-root');
    const linkRoot = path.join(tmp, 'legacy-link');
    createFakePluginTree(gitRoot, { version: '0.1.0', includeGit: true });
    createFakePluginTree(copyRoot, { version: '0.1.0' });
    fs.symlinkSync(copyRoot, linkRoot, 'dir');

    let fetchCalled = false;
    const failFetch = async () => {
      fetchCalled = true;
      throw new Error('Should not fetch when blocked by pre-flight guard');
    };

    const gitUpdater = createUpdater({ pluginRoot: gitRoot, fetchImpl: failFetch });
    await assert.rejects(() => gitUpdater.applyUpdate(), (err) => err.code === 'ERR_DEV_GIT_REPO' && err.statusCode === 409);
    assert.equal(fetchCalled, false);

    const linkUpdater = createUpdater({ pluginRoot: linkRoot, fetchImpl: failFetch });
    await assert.rejects(() => linkUpdater.applyUpdate(), (err) => err.code === 'ERR_SYMLINK_INSTALL' && err.statusCode === 409);
    assert.equal(fetchCalled, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyUpdate rejects untrusted redirect hosts, oversized downloads, path traversal archives, and invalid bundles', async () => {
  const tmp = makeTempDir();
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    createFakePluginTree(pluginRoot, { version: '0.1.0' });

    // 1. Untrusted redirect host
    const untrustedUpdater = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          });
        }
        return mockJsonResponse('', {
          status: 302,
          headers: { location: 'https://evil.example.com/malware.tar.gz' },
        });
      },
    });
    await assert.rejects(
      () => untrustedUpdater.applyUpdate(),
      (err) => err.code === 'ERR_UNTRUSTED_DOWNLOAD_URL',
    );

    // 2. Oversized download cap
    const oversizeUpdater = createUpdater({
      pluginRoot,
      maxDownloadBytes: 64,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          });
        }
        const bigBuf = Buffer.concat([Buffer.from([0x1f, 0x8b]), Buffer.alloc(128, 0x41)]);
        return mockBinaryResponse(bigBuf);
      },
    });
    await assert.rejects(
      () => oversizeUpdater.applyUpdate(),
      (err) => err.code === 'ERR_DOWNLOAD_TOO_LARGE',
    );

    // 3. Path traversal archive reported by tar -tzf (mocked execFileImpl)
    const traversalUpdater = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          });
        }
        return mockBinaryResponse(Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x00]));
      },
      execFileImpl: async (_file, args) => {
        if (args[0] === '-tzf') {
          return { stdout: 'agy-soul/plugin.json\n../../etc/passwd\n', stderr: '' };
        }
        throw new Error('Should not extract unsafe archive');
      },
    });
    await assert.rejects(
      () => traversalUpdater.applyUpdate(),
      (err) => err.code === 'ERR_UNSAFE_ARCHIVE',
    );

    // 4. Invalid bundle (wrong plugin.json name)
    const badBuildParent = path.join(tmp, 'bad-bundle');
    const badTree = path.join(badBuildParent, 'wrong-plugin');
    createFakePluginTree(badTree, { version: '0.2.0', name: 'some-other-plugin' });
    const badTar = createTarGzBuffer(badBuildParent, 'wrong-plugin');

    const badBundleUpdater = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          });
        }
        return mockBinaryResponse(badTar);
      },
    });
    await assert.rejects(
      () => badBundleUpdater.applyUpdate(),
      (err) => err.code === 'ERR_INVALID_BUNDLE',
    );
    // Original pluginRoot must remain untouched at v0.1.0
    assert.equal(JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8')).version, '0.1.0');

    // 5. SHA-256 mismatch, non-gzip archive, already-up-to-date, invalid target, and single-flight mutex
    const shaMismatchUpdater = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            assets: [
              {
                name: 'agy-soul-v0.2.0.tar.gz',
                browser_download_url: 'https://github.com/SparkBubble/agy-soul/releases/download/v0.2.0/agy-soul-v0.2.0.tar.gz',
                digest: `sha256:${'0'.repeat(64)}`,
              },
            ],
          });
        }
        return mockBinaryResponse(badTar);
      },
    });
    await assert.rejects(() => shaMismatchUpdater.applyUpdate(), (err) => err.code === 'ERR_SHA256_MISMATCH');

    const nonGzipUpdater = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          });
        }
        return mockBinaryResponse(Buffer.from('plain html error page', 'utf8'));
      },
    });
    await assert.rejects(() => nonGzipUpdater.applyUpdate(), (err) => err.code === 'ERR_INVALID_ARCHIVE');

    await assert.rejects(
      () => nonGzipUpdater.applyUpdate({ targetTag: '../evil/path' }),
      (err) => err.code === 'ERR_INVALID_TARGET',
    );

    const upToDateUpdater = createUpdater({
      pluginRoot,
      fetchImpl: async () =>
        mockJsonResponse({
          tag_name: 'v0.1.0',
          tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.1.0',
        }),
    });
    const upToDateRes = await upToDateUpdater.applyUpdate();
    assert.equal(upToDateRes.ok, true);
    assert.equal(upToDateRes.updated, false);
    assert.equal(upToDateRes.alreadyUpToDate, true);
    assert.equal(upToDateRes.willRestart, false);

    // Concurrent single-flight mutex
    let releaseFirstFetch;
    const blockingPromise = new Promise((resolve) => {
      releaseFirstFetch = resolve;
    });
    const mutexUpdater = createUpdater({
      pluginRoot,
      fetchImpl: async () => {
        await blockingPromise;
        return mockJsonResponse({
          tag_name: 'v0.1.0',
          tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.1.0',
        });
      },
    });
    const firstRun = mutexUpdater.applyUpdate();
    assert.equal(mutexUpdater.isUpdateInProgress(), true);
    await assert.rejects(() => mutexUpdater.applyUpdate(), (err) => err.code === 'ERR_UPDATE_IN_PROGRESS' && err.statusCode === 409);
    releaseFirstFetch();
    await firstRun;
    assert.equal(mutexUpdater.isUpdateInProgress(), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================================
// 4. scripts/install.mjs CLI & Exported Helpers (Pure Copy Only)
// ============================================================================

test('scripts/install.mjs CLI: default pure copy, --copy, --link rejected, legacy symlink migration, --status, --uninstall', () => {
  const tmp = makeTempDir('agy-soul-install-cli-');
  try {
    const pluginsDir = path.join(tmp, 'plugins');
    const userDataDir = path.join(tmp, 'user-data');
    const targetPath = path.join(pluginsDir, 'agy-soul');
    createUserDataFixture(userDataDir);
    const cliEnv = { AGY_SOUL_DATA_DIR: userDataDir };

    // 1. --link is explicitly rejected with clear guidance
    const linkRes = runInstallCli(['--link', '--plugins-dir', pluginsDir], { env: cliEnv });
    assert.notEqual(linkRes.status, 0);
    assert.match(linkRes.stderr, /--link/);
    assert.match(linkRes.stderr, /--copy|install\.mjs/);
    assert.equal(fs.existsSync(targetPath), false);

    // 1b. --help succeeds and documents pure copy mode
    const helpRes = runInstallCli(['--help'], { env: cliEnv });
    assert.equal(helpRes.status, 0);
    assert.match(helpRes.stdout, /--copy/);
    assert.match(helpRes.stdout, /纯拷贝/);

    // 2. --status before install reports not-installed
    const statusBefore = runInstallCli(['--status', '--plugins-dir', pluginsDir], { env: cliEnv });
    assert.equal(statusBefore.status, 0);
    assert.match(statusBefore.stdout, /not-installed/);

    // 3. Default invocation (no mode flag) performs pure copy install
    const defaultRes = runInstallCli(['--plugins-dir', pluginsDir], { env: cliEnv });
    assert.equal(defaultRes.status, 0, defaultRes.stderr);
    assert.equal(fs.lstatSync(targetPath).isSymbolicLink(), false);
    assert.equal(fs.lstatSync(targetPath).isDirectory(), true);
    assert.equal(fs.existsSync(path.join(targetPath, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(targetPath, 'core', 'updater.mjs')), true);
    assert.equal(fs.existsSync(path.join(targetPath, '.git')), false);
    assert.equal(fs.existsSync(path.join(targetPath, 'test')), false);

    // 4. Explicit --copy cleanly replaces existing copy install
    fs.writeFileSync(path.join(targetPath, 'stale-file.txt'), 'should disappear on swap', 'utf8');
    const copyRes = runInstallCli(['--copy', '--plugins-dir', pluginsDir], { env: cliEnv });
    assert.equal(copyRes.status, 0, copyRes.stderr);
    assert.equal(fs.existsSync(path.join(targetPath, 'stale-file.txt')), false);
    assert.equal(fs.existsSync(path.join(targetPath, 'plugin.json')), true);

    // 5. --status reports copy install
    const statusAfter = runInstallCli(['--status', '--plugins-dir', pluginsDir], { env: cliEnv });
    assert.equal(statusAfter.status, 0);
    assert.match(statusAfter.stdout, /安装状态: copy/);

    // 6. --uninstall removes plugin dir and NEVER touches user data
    const uninstallRes = runInstallCli(['--uninstall', '--plugins-dir', pluginsDir], { env: cliEnv });
    assert.equal(uninstallRes.status, 0, uninstallRes.stderr);
    assert.equal(fs.existsSync(targetPath), false);
    assert.equal(
      fs.readFileSync(path.join(userDataDir, 'characters', 'my-soul.md'), 'utf8'),
      '# My Custom Soul\nKeep me forever!\n',
    );

    // 7. Legacy symlink migration -> atomically replaces symlink with pure copy without touching symlink target
    const legacyRepoDir = path.join(tmp, 'legacy-repo');
    createFakePluginTree(legacyRepoDir, { version: '0.0.9', extraMarker: 'legacy-repo-intact', includeGit: true });
    fs.mkdirSync(pluginsDir, { recursive: true });
    fs.symlinkSync(legacyRepoDir, targetPath, 'dir');

    const statusLegacy = runInstallCli(['--status', '--plugins-dir', pluginsDir], { env: cliEnv });
    assert.equal(statusLegacy.status, 0);
    assert.match(statusLegacy.stdout, /安装状态: symlink/);

    const migrateRes = runInstallCli(['--plugins-dir', pluginsDir], { env: cliEnv });
    assert.equal(migrateRes.status, 0, migrateRes.stderr);
    assert.equal(fs.lstatSync(targetPath).isSymbolicLink(), false);
    assert.equal(fs.lstatSync(targetPath).isDirectory(), true);
    assert.equal(fs.existsSync(path.join(targetPath, 'core', 'updater.mjs')), true);
    // Legacy symlink target repo MUST remain completely untouched!
    assert.equal(fs.existsSync(path.join(legacyRepoDir, '.git', 'HEAD')), true);
    assert.equal(
      fs.readFileSync(path.join(legacyRepoDir, 'core', 'marker.txt'), 'utf8'),
      'core:legacy-repo-intact\n',
    );
    // User data MUST remain untouched!
    assert.equal(
      fs.readFileSync(path.join(userDataDir, 'characters', 'my-soul.md'), 'utf8'),
      '# My Custom Soul\nKeep me forever!\n',
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('scripts/install.mjs exported helpers work programmatically and protect unrelated directories', () => {
  const tmp = makeTempDir('agy-soul-install-api-');
  try {
    const pluginsDir = path.join(tmp, 'plugins');
    const userDataDir = path.join(tmp, 'user-data');
    const targetPath = path.join(pluginsDir, 'agy-soul');
    createUserDataFixture(userDataDir);

    assert.equal(parseArgs([]).action, 'copy');
    assert.equal(parseArgs(['--copy']).action, 'copy');
    assert.throws(() => parseArgs(['--link']), /--link/);

    // Unrelated directory should be rejected without --force
    fs.mkdirSync(targetPath, { recursive: true });
    fs.writeFileSync(path.join(targetPath, 'notes.txt'), 'unrelated', 'utf8');
    assert.throws(
      () => installCopy({ pluginsDir, dataDir: userDataDir, logger: null }),
      /非 agy-soul 条目/,
    );

    // With force: true, replaces unrelated directory cleanly
    const res = installCopy({ pluginsDir, dataDir: userDataDir, force: true, logger: null });
    assert.equal(res.ok, true);
    assert.equal(res.action, 'copy');
    assert.equal(inspectInstall(targetPath).state, 'copy');
    for (const entry of RUNTIME_ENTRIES) {
      if (fs.existsSync(path.join(REPO_ROOT, entry))) {
        assert.equal(fs.existsSync(path.join(targetPath, entry)), true, `Missing copied entry: ${entry}`);
      }
    }

    const un = uninstallPlugin({ pluginsDir, dataDir: userDataDir, logger: null });
    assert.equal(un.ok, true);
    assert.equal(un.removed, true);
    assert.equal(inspectInstall(targetPath).state, 'not-installed');
    assert.equal(fs.existsSync(path.join(userDataDir, 'characters', 'my-soul.md')), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyUpdate invokes tar with relative archive/extract args and cwd=workDir for Windows drive-letter safety', async () => {
  const tmp = makeTempDir('agy-soul-tar-cwd-');
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    createFakePluginTree(pluginRoot, { version: '0.1.0' });

    const tarCalls = [];
    const updater = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.0',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.0',
          });
        }
        return mockBinaryResponse(Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x00]));
      },
      execFileImpl: async (file, args, opts) => {
        tarCalls.push({ file, args, cwd: opts?.cwd });
        if (args[0] === '-tzf') {
          return { stdout: 'agy-soul/plugin.json\n../../escape\n', stderr: '' };
        }
        throw new Error('Should not extract unsafe archive');
      },
    });

    await assert.rejects(
      () => updater.applyUpdate(),
      (err) => err.code === 'ERR_UNSAFE_ARCHIVE',
    );
    assert.equal(tarCalls.length, 1);
    assert.equal(tarCalls[0].file, 'tar');
    assert.deepEqual(tarCalls[0].args, ['-tzf', 'release.tar.gz']);
    assert.ok(tarCalls[0].cwd && path.isAbsolute(tarCalls[0].cwd));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyUpdate preserves scoped plugin identity and rewrites SKILL links on scoped installs', async () => {
  const tmp = makeTempDir('agy-soul-scoped-update-');
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'sparkbubble--agy-soul');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'agy-soul-0.2.1');

    createFakePluginTree(pluginRoot, { version: '0.2.0', name: 'sparkbubble--agy-soul' });
    createFakePluginTree(releaseTree, { version: '0.2.1', name: 'agy-soul', extraMarker: 'v0.2.1' });
    fs.mkdirSync(path.join(releaseTree, 'skills', 'soul'), { recursive: true });
    fs.writeFileSync(
      path.join(releaseTree, 'skills', 'soul', 'SKILL.md'),
      '[Soul Studio](sidecar://agy-soul/soul_studio/) · [agy-soul](customization://agy-soul)\n',
      'utf8',
    );
    fs.writeFileSync(path.join(releaseTree, 'README.zh-CN.md'), '# 中文文档\n', 'utf8');
    fs.writeFileSync(path.join(releaseTree, 'LICENSE'), 'MIT\n', 'utf8');

    const tarballBuf = createTarGzBuffer(buildParent, 'agy-soul-0.2.1');
    const updater = createUpdater({
      pluginRoot,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.1',
            assets: [
              {
                name: 'agy-soul-v0.2.1.tar.gz',
                browser_download_url: 'https://github.com/SparkBubble/agy-soul/releases/download/v0.2.1/agy-soul-v0.2.1.tar.gz',
              },
            ],
          });
        }
        return mockBinaryResponse(tarballBuf);
      },
    });

    const res = await updater.applyUpdate();
    assert.equal(res.ok, true);
    assert.equal(res.toVersion, '0.2.1');
    const updatedManifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8'));
    assert.equal(updatedManifest.name, 'sparkbubble--agy-soul');
    assert.equal(updatedManifest.version, '0.2.1');
    const updatedSkill = fs.readFileSync(path.join(pluginRoot, 'skills', 'soul', 'SKILL.md'), 'utf8');
    assert.ok(updatedSkill.includes('sidecar://sparkbubble--agy-soul/soul_studio/'));
    assert.ok(updatedSkill.includes('customization://sparkbubble--agy-soul'));
    assert.equal(fs.existsSync(path.join(pluginRoot, 'README.zh-CN.md')), true);
    assert.equal(fs.existsSync(path.join(pluginRoot, 'LICENSE')), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================================
// 5. Windows Lock-Safe In-Place Sync, Retired File Sweep & Crash Recovery
// ============================================================================

test('applyUpdate updates sidecars/soul_studio in-place without renaming/removing directories or polluting plugins/', async () => {
  const tmp = makeTempDir('agy-soul-win-inplace-');
  try {
    const pluginsDir = path.join(tmp, 'plugins');
    const pluginRoot = path.join(pluginsDir, 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'agy-soul-0.2.2');

    createFakePluginTree(pluginRoot, { version: '0.2.0', extraMarker: 'old' });
    const studioDir = path.join(pluginRoot, 'sidecars', 'soul_studio');
    fs.mkdirSync(path.join(studioDir, 'web'), { recursive: true });
    fs.writeFileSync(path.join(studioDir, 'main.mjs'), '// v0.2.0 main\n', 'utf8');
    fs.writeFileSync(path.join(studioDir, 'stale-old.mjs'), '// remove me\n', 'utf8');
    fs.writeFileSync(path.join(studioDir, 'web', 'index.html'), '<h1>0.2.0</h1>', 'utf8');
    // Non-runtime host/market receipt file should remain untouched
    fs.writeFileSync(path.join(pluginRoot, '.agy-market-receipt.json'), '{"id":"agy-soul"}\n', 'utf8');

    const sidecarsInoBefore = fs.statSync(path.join(pluginRoot, 'sidecars')).ino;
    const studioInoBefore = fs.statSync(studioDir).ino;

    createFakePluginTree(releaseTree, { version: '0.2.2', extraMarker: 'new' });
    const releaseStudioDir = path.join(releaseTree, 'sidecars', 'soul_studio');
    fs.mkdirSync(path.join(releaseStudioDir, 'web'), { recursive: true });
    fs.writeFileSync(path.join(releaseStudioDir, 'main.mjs'), '// v0.2.2 main\n', 'utf8');
    fs.writeFileSync(path.join(releaseStudioDir, 'web', 'index.html'), '<h1>0.2.2</h1>', 'utf8');
    const tarballBuf = createTarGzBuffer(buildParent, 'agy-soul-0.2.2');

    const updater = createUpdater({
      pluginRoot,
      dataDir,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.2',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.2',
          });
        }
        return mockBinaryResponse(tarballBuf);
      },
    });

    const res = await updater.applyUpdate();
    assert.equal(res.ok, true);
    assert.equal(res.toVersion, '0.2.2');
    assert.deepEqual(res.retiredFiles, []);

    // Directory handles (inodes) for sidecars/ and sidecars/soul_studio/ MUST stay identical
    assert.equal(fs.statSync(path.join(pluginRoot, 'sidecars')).ino, sidecarsInoBefore);
    assert.equal(fs.statSync(studioDir).ino, studioInoBefore);

    // Updated files landed, stale files removed, non-runtime receipt preserved
    assert.equal(fs.readFileSync(path.join(studioDir, 'main.mjs'), 'utf8'), '// v0.2.2 main\n');
    assert.equal(fs.readFileSync(path.join(studioDir, 'web', 'index.html'), 'utf8'), '<h1>0.2.2</h1>');
    assert.equal(fs.existsSync(path.join(studioDir, 'stale-old.mjs')), false);
    assert.equal(fs.readFileSync(path.join(pluginRoot, '.agy-market-receipt.json'), 'utf8'), '{"id":"agy-soul"}\n');

    // pluginsDir must NEVER contain leftover .agy-soul.update-* temp directories
    assert.deepEqual(fs.readdirSync(pluginsDir), ['agy-soul']);
    assert.equal(fs.existsSync(path.join(dataDir, 'updates', 'pending-journal.json')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyUpdate retires locked EBUSY/EPERM files to .old.<ts> and sweeps them on next boot', async () => {
  const tmp = makeTempDir('agy-soul-win-retire-');
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'agy-soul-0.2.2');

    createFakePluginTree(pluginRoot, { version: '0.2.0', extraMarker: 'v0.2.0' });
    const studioDir = path.join(pluginRoot, 'sidecars', 'soul_studio');
    fs.mkdirSync(studioDir, { recursive: true });
    fs.writeFileSync(path.join(studioDir, 'main.mjs'), '// locked old main\n', 'utf8');

    createFakePluginTree(releaseTree, { version: '0.2.2', extraMarker: 'v0.2.2' });
    fs.mkdirSync(path.join(releaseTree, 'sidecars', 'soul_studio'), { recursive: true });
    fs.writeFileSync(path.join(releaseTree, 'sidecars', 'soul_studio', 'main.mjs'), '// fresh new main\n', 'utf8');
    const tarballBuf = createTarGzBuffer(buildParent, 'agy-soul-0.2.2');

    const updater = createUpdater({
      pluginRoot,
      dataDir,
      nowFn: () => 1_796_200_000_000,
      _writeOverride: (srcFile, dstFile, rel) => {
        if (rel === 'sidecars/soul_studio/main.mjs' || rel === 'plugin.json') {
          const err = new Error(`Simulated Windows lock on ${rel}`);
          err.code = rel === 'plugin.json' ? 'EPERM' : 'EBUSY';
          throw err;
        }
        fs.copyFileSync(srcFile, dstFile);
      },
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.2',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.2',
          });
        }
        return mockBinaryResponse(tarballBuf);
      },
    });

    const res = await updater.applyUpdate();
    assert.equal(res.ok, true);
    assert.equal(res.toVersion, '0.2.2');
    assert.equal(res.retiredFiles.length, 2);
    assert.equal(fs.readFileSync(path.join(studioDir, 'main.mjs'), 'utf8'), '// fresh new main\n');
    assert.equal(JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8')).version, '0.2.2');

    for (const retiredPath of res.retiredFiles) {
      assert.equal(fs.existsSync(retiredPath), true, `Retired file should exist until boot sweep: ${retiredPath}`);
    }

    // Simulated post-restart boot sweep cleans up all retired *.old.<ts> files
    const recovery = updater.recoverPendingUpdate();
    assert.equal(recovery.recovered, false);
    assert.equal(recovery.action, 'none');
    assert.equal(recovery.swept.removed, 2);
    assert.equal(recovery.swept.remaining, 0);
    for (const retiredPath of res.retiredFiles) {
      assert.equal(fs.existsSync(retiredPath), false);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyUpdate lock-safe rollback restores sidecars/soul_studio in-place without deleting directory handles', async () => {
  const tmp = makeTempDir('agy-soul-win-rollback-');
  try {
    const pluginsDir = path.join(tmp, 'plugins');
    const pluginRoot = path.join(pluginsDir, 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'agy-soul-0.2.2');

    createFakePluginTree(pluginRoot, { version: '0.2.0', extraMarker: 'orig' });
    const studioDir = path.join(pluginRoot, 'sidecars', 'soul_studio');
    fs.mkdirSync(studioDir, { recursive: true });
    fs.writeFileSync(path.join(studioDir, 'main.mjs'), '// original main\n', 'utf8');
    fs.writeFileSync(path.join(studioDir, 'sidecar.json'), '{"command":"node"}\n', 'utf8');

    const studioInoBefore = fs.statSync(studioDir).ino;

    createFakePluginTree(releaseTree, { version: '0.2.2', extraMarker: 'new' });
    const releaseStudioDir = path.join(releaseTree, 'sidecars', 'soul_studio');
    fs.mkdirSync(releaseStudioDir, { recursive: true });
    fs.writeFileSync(path.join(releaseStudioDir, 'a-new-file.mjs'), '// added before crash\n', 'utf8');
    fs.writeFileSync(path.join(releaseStudioDir, 'main.mjs'), '// broken v0.2.2 main\n', 'utf8');
    fs.writeFileSync(path.join(releaseStudioDir, 'z-fail.mjs'), '// triggers failure\n', 'utf8');
    const tarballBuf = createTarGzBuffer(buildParent, 'agy-soul-0.2.2');

    const updater = createUpdater({
      pluginRoot,
      dataDir,
      _writeOverride: (srcFile, dstFile, rel) => {
        if (rel === 'sidecars/soul_studio/z-fail.mjs') {
          const err = new Error('Simulated disk full inside sidecars/soul_studio');
          err.code = 'ENOSPC';
          throw err;
        }
        fs.copyFileSync(srcFile, dstFile);
      },
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.2',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.2',
          });
        }
        return mockBinaryResponse(tarballBuf);
      },
    });

    await assert.rejects(
      () => updater.applyUpdate(),
      (err) => err.code === 'ENOSPC' && err.rolledBack === true,
    );

    // sidecars/soul_studio inode preserved, original files intact, newly added file removed
    assert.equal(fs.statSync(studioDir).ino, studioInoBefore);
    assert.equal(fs.readFileSync(path.join(studioDir, 'main.mjs'), 'utf8'), '// original main\n');
    assert.equal(fs.readFileSync(path.join(studioDir, 'sidecar.json'), 'utf8'), '{"command":"node"}\n');
    assert.equal(fs.existsSync(path.join(studioDir, 'a-new-file.mjs')), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8')).version, '0.2.0');
    assert.deepEqual(fs.readdirSync(pluginsDir), ['agy-soul']);
    assert.equal(fs.existsSync(path.join(dataDir, 'updates', 'pending-journal.json')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('recoverPendingUpdate completes forward when staged bundle is valid and rolls back when only backup exists', () => {
  const tmp = makeTempDir('agy-soul-journal-recover-');
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    const updatesDir = path.join(dataDir, 'updates');
    const journalPath = path.join(updatesDir, 'pending-journal.json');

    createFakePluginTree(pluginRoot, { version: '0.2.0', extraMarker: 'partial-corrupt' });
    const updater = createUpdater({ pluginRoot, dataDir });

    // Case A: valid stageDir -> completes forward to v0.2.2
    const workA = path.join(updatesDir, 'staging', 'op-forward');
    const stageA = path.join(workA, 'stage');
    const backupA = path.join(workA, 'backup');
    createFakePluginTree(stageA, { version: '0.2.2', extraMarker: 'forward-v0.2.2' });
    createFakePluginTree(backupA, { version: '0.2.0', extraMarker: 'backup-v0.2.0' });
    fs.mkdirSync(updatesDir, { recursive: true });
    fs.writeFileSync(
      journalPath,
      JSON.stringify({
        version: 1,
        opId: 'op-forward',
        pluginRoot,
        fromVersion: '0.2.0',
        toVersion: '0.2.2',
        workDir: workA,
        stageDir: stageA,
        backupDir: backupA,
      }),
      'utf8',
    );

    const resA = updater.recoverPendingUpdate();
    assert.equal(resA.recovered, true);
    assert.equal(resA.action, 'completed-forward');
    assert.equal(resA.toVersion, '0.2.2');
    assert.equal(JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8')).version, '0.2.2');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'core', 'marker.txt'), 'utf8'), 'core:forward-v0.2.2\n');
    assert.equal(fs.existsSync(journalPath), false);
    assert.equal(fs.existsSync(workA), false);

    // Case B: missing/corrupt stageDir with valid backupDir -> rolls back to v0.2.0
    const workB = path.join(updatesDir, 'staging', 'op-rollback');
    const stageB = path.join(workB, 'stage');
    const backupB = path.join(workB, 'backup');
    fs.mkdirSync(stageB, { recursive: true }); // incomplete stage
    createFakePluginTree(backupB, { version: '0.2.0', extraMarker: 'restored-v0.2.0' });
    fs.writeFileSync(
      journalPath,
      JSON.stringify({
        version: 1,
        opId: 'op-rollback',
        pluginRoot,
        fromVersion: '0.2.0',
        toVersion: '0.2.3',
        workDir: workB,
        stageDir: stageB,
        backupDir: backupB,
      }),
      'utf8',
    );

    const resB = updater.recoverPendingUpdate();
    assert.equal(resB.recovered, true);
    assert.equal(resB.action, 'rolled-back');
    assert.equal(resB.fromVersion, '0.2.0');
    assert.equal(JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8')).version, '0.2.0');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'core', 'marker.txt'), 'utf8'), 'core:restored-v0.2.0\n');
    assert.equal(fs.existsSync(journalPath), false);
    assert.equal(fs.existsSync(workB), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installCopy updates existing copy installation in-place without replacing sidecars/soul_studio directory handle', () => {
  const tmp = makeTempDir('agy-soul-install-inplace-');
  try {
    const pluginsDir = path.join(tmp, 'plugins');
    const userDataDir = path.join(tmp, 'user-data');
    const targetPath = path.join(pluginsDir, 'agy-soul');

    installCopy({ pluginsDir, dataDir: userDataDir, logger: null });
    const studioDir = path.join(targetPath, 'sidecars', 'soul_studio');
    const studioInoBefore = fs.statSync(studioDir).ino;
    fs.writeFileSync(path.join(studioDir, 'stale-runtime.mjs'), '// stale\n', 'utf8');

    const res = installCopy({ pluginsDir, dataDir: userDataDir, logger: null });
    assert.equal(res.ok, true);
    assert.equal(fs.statSync(studioDir).ino, studioInoBefore);
    assert.equal(fs.existsSync(path.join(studioDir, 'stale-runtime.mjs')), false);
    assert.equal(fs.existsSync(path.join(studioDir, 'main.mjs')), true);
    assert.deepEqual(fs.readdirSync(pluginsDir), ['agy-soul']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test(
  'Windows live CWD lock: applyUpdate updates and rolls back while a child holds sidecars/soul_studio as CWD',
  { skip: process.platform !== 'win32' },
  async () => {
    const tmp = makeTempDir('agy-soul-win-live-cwd-');
    const pluginsDir = path.join(tmp, 'plugins');
    const pluginRoot = path.join(pluginsDir, 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'agy-soul-0.2.2');

    createFakePluginTree(pluginRoot, { version: '0.2.0', extraMarker: 'v0.2.0' });
    const studioDir = path.join(pluginRoot, 'sidecars', 'soul_studio');
    fs.mkdirSync(studioDir, { recursive: true });
    fs.writeFileSync(path.join(studioDir, 'main.mjs'), '// v0.2.0 main\n', 'utf8');
    fs.writeFileSync(path.join(studioDir, 'stale.mjs'), '// remove\n', 'utf8');

    createFakePluginTree(releaseTree, { version: '0.2.2', extraMarker: 'v0.2.2' });
    fs.mkdirSync(path.join(releaseTree, 'sidecars', 'soul_studio'), { recursive: true });
    fs.writeFileSync(path.join(releaseTree, 'sidecars', 'soul_studio', 'main.mjs'), '// v0.2.2 main\n', 'utf8');
    const tarballBuf = createTarGzBuffer(buildParent, 'agy-soul-0.2.2');

    const child = spawn(process.execPath, ['-e', 'console.log("ready"); setInterval(() => {}, 1000)'], {
      cwd: studioDir,
      stdio: ['ignore', 'pipe', 'inherit'],
      windowsHide: true,
    });
    const exited = once(child, 'exit');

    try {
      await once(child.stdout, 'data');

      const mockFetch = async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v0.2.2',
            tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v0.2.2',
          });
        }
        return mockBinaryResponse(tarballBuf);
      };

      // 1. Rollback while CWD is locked
      const failingUpdater = createUpdater({
        pluginRoot,
        dataDir,
        _writeOverride: (srcFile, dstFile, rel) => {
          if (rel === 'sidecars/soul_studio/main.mjs') {
            const err = new Error('Simulated disk error');
            err.code = 'ENOSPC';
            throw err;
          }
          fs.copyFileSync(srcFile, dstFile);
        },
        fetchImpl: mockFetch,
      });
      await assert.rejects(
        () => failingUpdater.applyUpdate(),
        (err) => err.code === 'ENOSPC' && err.rolledBack === true,
      );
      assert.equal(fs.readFileSync(path.join(studioDir, 'main.mjs'), 'utf8'), '// v0.2.0 main\n');
      assert.equal(fs.existsSync(path.join(studioDir, 'stale.mjs')), true);

      // 2. Full update while CWD is locked
      const okUpdater = createUpdater({ pluginRoot, dataDir, fetchImpl: mockFetch });
      const res = await okUpdater.applyUpdate();
      assert.equal(res.ok, true);
      assert.equal(res.toVersion, '0.2.2');
      assert.equal(child.exitCode, null);
      assert.equal(fs.readFileSync(path.join(studioDir, 'main.mjs'), 'utf8'), '// v0.2.2 main\n');
      assert.equal(fs.existsSync(path.join(studioDir, 'stale.mjs')), false);
      assert.deepEqual(fs.readdirSync(pluginsDir), ['agy-soul']);
    } finally {
      child.kill();
      await exited;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  },
);
