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
  ALLOWED_RELEASES_HOSTS,
  buildReleasesJsonUrls,
  compareSemver,
  createUpdater,
  DEFAULT_RELEASES_JSDELIVR_URL,
  DEFAULT_RELEASES_RAW_URL,
  extractFallbackHighlightsFromBody,
  inspectInstallMode,
  isNewerVersion,
  MAX_RELEASES_JSON_BYTES,
  normalizeReleasesManifest,
  parseGitHubRepo,
  parseSemver,
  RELEASES_FETCH_TIMEOUT_MS,
  RUNTIME_ENTRIES,
  UPDATE_IN_PROGRESS_MARKER,
  summarizeVersionSpan,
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
    fs.symlinkSync(copyDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');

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
        if (url.endsWith('/releases.json')) {
          return mockJsonResponse({ message: 'Not Found' }, { status: 404 });
        }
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

test('a scheduled restart check revalidates a warm disk cache while preserving ETags and coalescing requests', async t => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pluginRoot = path.join(tmp, 'agy-soul');
  createFakePluginTree(pluginRoot, { version: '1.0.2' });
  let nowMs = 1_700_000_000_000;
  let checks = 0;
  const options = {
    pluginRoot,
    cacheFile: path.join(tmp, 'update-cache.json'),
    nowFn: () => nowMs,
    fetchImpl: async (url, init) => {
      if (url.endsWith('/releases.json')) return mockJsonResponse({}, { status: 404 });
      checks++;
      if (checks === 1) return mockJsonResponse({ tag_name: 'v1.0.2' }, { headers: { etag: '"v102"' } });
      assert.equal(init.headers['If-None-Match'], '"v102"');
      if (checks === 2) return mockJsonResponse('', { status: 304 });
      return mockJsonResponse({ tag_name: 'v1.0.3' }, { headers: { etag: '"v103"' } });
    },
  };
  await createUpdater(options).checkForUpdates();
  nowMs += 3 * 60_000;
  const restarted = createUpdater(options);
  assert.equal((await restarted.checkForUpdates()).fromCache, true);
  assert.equal(checks, 1);
  const unchanged = await restarted.checkForUpdates({ revalidate: true });
  assert.equal(unchanged.fromCache, false);
  assert.equal(unchanged.updateAvailable, false);
  nowMs += 30 * 60_000;
  const results = await Promise.all([
    restarted.checkForUpdates({ revalidate: true }),
    restarted.checkForUpdates({ revalidate: true, lang: 'ja' }),
    restarted.checkForUpdates({ force: true, lang: 'zh-CN' }),
  ]);
  assert.equal(checks, 3);
  for (const status of results) {
    assert.equal(status.latestVersion, '1.0.3');
    assert.equal(status.updateAvailable, true);
  }
  assert.equal(createUpdater(options).getCachedStatus().latestVersion, '1.0.3');
});

test('a failed revalidation is visible through status polling and a later verified redirect recovers', async t => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pluginRoot = path.join(tmp, 'agy-soul');
  createFakePluginTree(pluginRoot, { version: '1.0.2' });
  let state = 'available';
  const updater = createUpdater({
    pluginRoot,
    fetchImpl: async (url, init) => {
      if (url.endsWith('/releases.json')) return mockJsonResponse({}, { status: 404 });
      if (state === 'available') return mockJsonResponse({ tag_name: 'v1.0.2' });
      if (state === 'invalid') return mockJsonResponse({ message: 'temporarily unavailable' });
      if (init.method === 'HEAD' && state !== 'offline') {
        return mockJsonResponse('', { status: 302, headers: { location: state } });
      }
      throw new Error('ENOTFOUND api.github.com');
    },
  });
  const original = await updater.checkForUpdates();
  state = 'offline';
  assert.equal((await updater.checkForUpdates({ revalidate: true })).offline, true);
  const stale = updater.getCachedStatus();
  assert.equal(stale.offline, true);
  assert.equal(stale.checkedAt, original.checkedAt);
  assert.match(stale.error, /ENOTFOUND/);
  state = 'https://example.org/SparkBubble/agy-soul/releases/tag/v9.9.9';
  assert.equal((await updater.checkForUpdates({ force: true })).updateAvailable, false);
  state = 'https://github.com/other/project/releases/tag/v9.9.9';
  assert.equal((await updater.checkForUpdates({ force: true })).updateAvailable, false);
  state = 'https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.3';
  const recovered = await updater.checkForUpdates({ revalidate: true });
  assert.equal(recovered.latestVersion, '1.0.3');
  assert.equal(recovered.updateAvailable, true);
  assert.equal(updater.getCachedStatus().offline, false);
  state = 'invalid';
  const invalid = await updater.checkForUpdates({ revalidate: true });
  assert.equal(invalid.offline, true);
  assert.equal(invalid.latestVersion, '1.0.3');
  assert.equal(invalid.checkedAt, recovered.checkedAt);
  state = 'offline';
  await updater.checkForUpdates({ revalidate: true });
  assert.equal(updater.getCachedStatus().offline, true);
  assert.equal(updater.getCachedStatus().updateAvailable, true);
});

test('restarting during Retry-After uses the web release, keeps API backoff and then refreshes metadata', async t => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pluginRoot = path.join(tmp, 'agy-soul');
  createFakePluginTree(pluginRoot, { version: '1.0.2' });
  let nowMs = 1_700_000_000_000;
  let api = 0, web = 0;
  const options = {
    pluginRoot, cacheFile: path.join(tmp, 'update-cache.json'), nowFn: () => nowMs,
    fetchImpl: async (url, init) => {
      if (url.endsWith('/releases.json')) return mockJsonResponse({}, { status: 404 });
      if (init.method === 'HEAD') {
        web++;
        if (web === 1) throw new Error('Offline');
        return mockJsonResponse('', { status: 302, headers: { location: '/SparkBubble/agy-soul/releases/tag/v1.0.3' } });
      }
      api++;
      if (api === 1) return mockJsonResponse({}, { status: 429, headers: { 'retry-after': '120' } });
      return mockJsonResponse({ tag_name: 'v1.0.4', body: 'Patch release' });
    },
  };
  const a = createUpdater(options);
  assert.equal((await a.checkForUpdates()).rateLimited, true);
  assert.equal(a.getCachedStatus().rateLimited, true);
  nowMs += 60_000;
  const b = createUpdater(options);
  const r = await b.checkForUpdates({ revalidate: true });
  assert.equal(r.latestVersion, '1.0.3');
  assert.equal(api, 1);
  assert.equal(web, 2);
  nowMs += 61_000;
  const fresh = await b.checkForUpdates({ revalidate: true });
  assert.equal(fresh.latestVersion, '1.0.4');
  assert.equal(fresh.rateLimited, false);
  assert.equal(b.getCachedStatus().rateLimited, false);
  assert.equal(api, 2);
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

test('prereleases stay out of update checks, including the default branch and cached results', async (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pluginRoot = path.join(tmp, 'agy-soul');
  createFakePluginTree(pluginRoot, { version: '1.0.3' });
  const cacheFile = path.join(tmp, 'cache.json');
  fs.writeFileSync(cacheFile, JSON.stringify({
    checkedAtMs: Date.now(), etag: 'preview',
    release: { latestVersion: '1.1.0-rc.1', latestTag: 'main', source: 'branch' },
  }));
  const requests = [];
  const updater = createUpdater({
    pluginRoot, cacheFile,
    fetchImpl: async (url, options) => {
      requests.push([url, options.headers['If-None-Match']]);
      if (url.endsWith('/releases/latest')) return mockJsonResponse({}, { status: 404 });
      if (url.includes('/tags?')) return mockJsonResponse([{ name: 'v1.1.0-rc.1' }]);
      if (url.endsWith('/contents/plugin.json')) {
        const content = Buffer.from(JSON.stringify({ name: 'agy-soul', version: '1.1.0-rc.1' })).toString('base64');
        return mockJsonResponse({ encoding: 'base64', content });
      }
      throw new Error('Unexpected download');
    },
  });
  assert.equal(updater.getCachedStatus().updateAvailable, false);
  const status = await updater.checkForUpdates();
  assert.ok(requests.some(([url]) => url.endsWith('/contents/plugin.json')));
  assert.ok(requests.every(([, etag]) => !etag));
  assert.equal(status.latestVersion, null);
  assert.equal(status.updateAvailable, false);
  await assert.rejects(updater.applyUpdate(), { code: 'ERR_NO_UPSTREAM_RELEASE' });
  assert.ok(requests.every(([url]) => !/tarball|releases\.json/.test(url)));
});

test('an installed RC skips later previews and sees the final release without preview notes', async (t) => {
  const pluginRoot = makeTempDir();
  t.after(() => fs.rmSync(pluginRoot, { recursive: true, force: true }));
  createFakePluginTree(pluginRoot, { version: '1.1.0-rc.1' });
  let latest = '1.1.0-rc.2';
  const releases = ['1.1.0', '1.1.0-rc.2', '1.1.0-rc.1'].map(version => ({
    version, date: '2026-12-24', breaking: version.includes('-'), highlights: { en: [version] },
  }));
  const updater = createUpdater({
    pluginRoot, fetchImpl: async (url) => {
      if (url.endsWith('/releases.json')) return mockJsonResponse({ schemaVersion: 1, releases });
      if (url.startsWith('https://github.com/')) return mockJsonResponse('', {
        status: 302, headers: { location: '/SparkBubble/agy-soul/releases/tag/v' + latest },
      });
      return mockJsonResponse({ tag_name: 'v' + latest, prerelease: false });
    },
  });
  assert.equal((await updater.checkForUpdates()).updateAvailable, false);
  latest = '1.1.0';
  const stable = await updater.checkForUpdates({ force: true });
  assert.equal(stable.updateAvailable, true);
  assert.deepEqual(stable.summary.groupedDetails.map(entry => entry.version), ['1.1.0']);
  assert.equal(stable.summary.hasBreaking, false);
  assert.equal(summarizeVersionSpan(releases, '1.0.3', latest).versionsSkipped, 1);
  assert.equal(summarizeVersionSpan(releases, '1.0.3', '1.1.0-rc.1').hasBreaking, true);
});

test('applyUpdate rejects a branch that changes to a prerelease after checking its manifest', async (t) => {
  const tmp = makeTempDir();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pluginRoot = path.join(tmp, 'agy-soul');
  createFakePluginTree(pluginRoot, { version: '1.0.3' });
  createFakePluginTree(path.join(tmp, 'preview'), { version: '1.1.0-rc.1' });
  const archive = createTarGzBuffer(tmp, 'preview');
  const updater = createUpdater({
    pluginRoot, fetchImpl: async (url) => {
      if (url.endsWith('/releases/latest')) return mockJsonResponse({}, { status: 404 });
      if (url.includes('/tags?')) return mockJsonResponse([]);
      if (url.endsWith('/contents/plugin.json')) return mockJsonResponse({ version: '1.0.4' });
      return mockBinaryResponse(archive);
    },
  });
  await assert.rejects(updater.applyUpdate(), { code: 'ERR_VERSION_MISMATCH' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json'))).version, '1.0.3');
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
        if (url.endsWith('/releases.json')) {
          return mockJsonResponse({ message: 'Not Found' }, { status: 404 });
        }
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
    fs.symlinkSync(copyRoot, linkRoot, process.platform === 'win32' ? 'junction' : 'dir');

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
    fs.symlinkSync(legacyRepoDir, targetPath, process.platform === 'win32' ? 'junction' : 'dir');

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

    assert.equal(
      fs.existsSync(path.join(pluginRoot, UPDATE_IN_PROGRESS_MARKER)),
      false,
      '.update-in-progress marker must be removed after applyUpdate succeeds',
    );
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
    assert.equal(
      fs.existsSync(path.join(pluginRoot, UPDATE_IN_PROGRESS_MARKER)),
      false,
      '.update-in-progress marker must be removed after clean rollback',
    );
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

// ============================================================================
// 6. Phase 1 v1.0.0: RUNTIME_ENTRIES, releases.json, summarizeVersionSpan & Fetcher
// ============================================================================

test('RUNTIME_ENTRIES includes README.ja.md and excludes releases.json and docs/PLAN_V1.0.md', () => {
  assert.equal(RUNTIME_ENTRIES.includes('README.ja.md'), true);
  assert.equal(RUNTIME_ENTRIES.includes('README.md'), true);
  assert.equal(RUNTIME_ENTRIES.includes('README.zh-CN.md'), true);
  assert.equal(RUNTIME_ENTRIES.includes('releases.json'), false);
  assert.equal(RUNTIME_ENTRIES.includes('docs/PLAN_V1.0.md'), false);
  assert.equal(RUNTIME_ENTRIES.includes('docs'), false);

  assert.equal(RELEASES_FETCH_TIMEOUT_MS, 4000);
  assert.equal(MAX_RELEASES_JSON_BYTES, 256 * 1024);
  assert.deepEqual(ALLOWED_RELEASES_HOSTS, ['cdn.jsdelivr.net', 'raw.githubusercontent.com']);
  assert.equal(DEFAULT_RELEASES_JSDELIVR_URL, 'https://cdn.jsdelivr.net/gh/SparkBubble/agy-soul@main/releases.json');
  assert.equal(DEFAULT_RELEASES_RAW_URL, 'https://raw.githubusercontent.com/SparkBubble/agy-soul/main/releases.json');
  assert.deepEqual(buildReleasesJsonUrls('https://github.com/acme/custom-soul.git', 'release'), [
    'https://cdn.jsdelivr.net/gh/acme/custom-soul@release/releases.json',
    'https://raw.githubusercontent.com/acme/custom-soul/release/releases.json',
  ]);
  // Unsafe branch falls back to main
  assert.deepEqual(buildReleasesJsonUrls('SparkBubble/agy-soul', '../evil'), [
    DEFAULT_RELEASES_JSDELIVR_URL,
    DEFAULT_RELEASES_RAW_URL,
  ]);
});

test('the copy installer restores omitted manuals and license with the same version as the release notes', (t) => {
  const root = makeTempDir('agy-soul-upgrade-docs-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const opts = { pluginsDir: path.join(root, 'plugins'), dataDir: path.join(root, 'data'), logger: null };
  // The v0.2.0 updater only copied the English manual. Recreate its file list.
  const omitted = ['README.zh-CN.md', 'README.ja.md', 'LICENSE'];
  const { targetPath } = installCopy({ ...opts, entries: RUNTIME_ENTRIES.filter(file => !omitted.includes(file)) });
  for (const file of omitted) assert.equal(fs.existsSync(path.join(targetPath, file)), false);
  createUserDataFixture(opts.dataDir);
  const result = installCopy(opts);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(fs.readdirSync(targetPath).sort(), [...RUNTIME_ENTRIES].sort());
  const read = file => fs.readFileSync(path.join(targetPath, file), 'utf8');
  const { version } = JSON.parse(read('plugin.json'));
  const latest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'releases.json'), 'utf8')).releases[0];
  assert.equal(latest.version, version);
  const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
  assert.equal(changelog.match(/^## \[[^\]]+\].*$/m)?.[0], '## [' + version + '] - ' + latest.date);
  for (const file of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'LICENSE']) {
    assert.equal(read(file), fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  }
  assert.equal(fs.readFileSync(path.join(opts.dataDir, 'characters', 'my-soul.md'), 'utf8'),
    '# My Custom Soul\nKeep me forever!\n');
});

test('repo root releases.json conforms to schemaVersion 1 with trilingual highlights for the current version and history', () => {
  const releasesPath = path.join(REPO_ROOT, 'releases.json');
  assert.equal(fs.existsSync(releasesPath), true, 'releases.json must exist at repo root');

  const raw = JSON.parse(fs.readFileSync(releasesPath, 'utf8'));
  assert.equal(raw.schemaVersion, 1);
  assert.ok(Array.isArray(raw.releases) && raw.releases.length >= 6);

  const { version } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'plugin.json'), 'utf8'));
  const expectedVersions = new Set([version, '1.0.3', '1.0.2', '1.0.1', '1.0.0', '0.3.0', '0.2.2', '0.2.1', '0.2.0', '0.1.0']);
  const byVersion = new Map(raw.releases.map((r) => [r.version, r]));
  for (const ver of expectedVersions) {
    const entry = byVersion.get(ver);
    assert.ok(entry, `Missing version ${ver} in releases.json`);
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/, `Invalid date format for ${ver}`);
    assert.equal(typeof entry.breaking, 'boolean');
    for (const lang of ['en', 'zh-CN', 'ja']) {
      const list = entry.highlights?.[lang];
      assert.ok(Array.isArray(list) && list.length >= 2, `Expected >=2 ${lang} highlights for ${ver}`);
      if (ver === version) assert.ok(list.length <= 5, `Too many ${lang} highlights for ${ver}`);
      for (const item of list) {
        assert.equal(typeof item, 'string');
        assert.ok(item.trim().length > 0);
        assert.equal(item.includes('\n'), false, `Highlight must be single-line (${ver}/${lang})`);
        assert.equal(/^#{1,6}\s/.test(item), false, `Highlight must not start with markdown header (${ver}/${lang})`);
      }
    }
  }

  const v103 = byVersion.get('1.0.3');
  assert.equal(v103.date, '2026-12-23');
  assert.equal(v103.breaking, false);
  for (const lang of ['en', 'zh-CN', 'ja']) assert.equal(v103.highlights[lang].length, 3);

  const v102 = byVersion.get('1.0.2');
  assert.equal(v102.date, '2026-12-20');
  assert.equal(v102.breaking, false);
  assert.equal(v102.highlights.en.length, 3);
  assert.equal(v102.highlights['zh-CN'].length, 3);
  assert.equal(v102.highlights.ja.length, 3);

  const v101 = byVersion.get('1.0.1');
  assert.equal(v101.date, '2026-12-19');
  assert.equal(v101.breaking, false);
  assert.equal(v101.highlights.en.length, 3);
  assert.equal(v101.highlights['zh-CN'].length, 3);
  assert.equal(v101.highlights.ja.length, 3);

  const v1 = byVersion.get('1.0.0');
  assert.equal(v1.date, '2026-12-13');
  assert.equal(v1.breaking, false);
  assert.equal(v1.highlights.en.length, 4);
  assert.equal(v1.highlights['zh-CN'].length, 4);
  assert.equal(v1.highlights.ja.length, 4);

  const normalized = normalizeReleasesManifest(raw);
  assert.ok(normalized);
  assert.equal(normalized.schemaVersion, 1);
  assert.equal(normalized.releases[0].version, version);
  const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes(`## [${version}] - ${normalized.releases[0].date}`));
  for (const file of ['README.md', 'README.zh-CN.md', 'README.ja.md']) {
    const manual = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
    // A hyphen in the message part of a static Shields badge is doubled.
    assert.ok(manual.includes(`release-v${version.replaceAll('-', '--')}-blue.svg`), file);
    assert.ok(manual.includes(`agy-soul-v${version}.tar.gz`), file);
  }
});

test('a single release can show five highlights while a multi-version summary stays at four', () => {
  const highlights = { en: ['First', 'Migration', 'Third', 'Fourth', 'Fifth', 'Extra'] };
  const releases = [{ version: '1.1.0-rc.1', highlights }, { version: '1.0.3', highlights }];
  const single = summarizeVersionSpan(releases, '1.0.3', '1.1.0-rc.1');
  assert.deepEqual(single.headlineHighlights.map(item => item.text), highlights.en.slice(0, 5));
  const multi = summarizeVersionSpan(releases, '1.0.2', '1.1.0-rc.1');
  assert.equal(multi.headlineHighlights.length, 4);
  assert.deepEqual(multi.groupedDetails[0].highlights, highlights.en);
});

test('extractFallbackHighlightsFromBody strips markdown noise and caps cleanly', () => {
  const markdownBody = [
    '## [0.3.0] - 2026-12-02',
    '![build](https://img.shields.io/badge/build-passing-green)',
    '### Added',
    '- **Two-Layer Live Feedback** (`core/delivery.mjs`): Real-time `<agy_soul>` verification by @alice in https://github.com/SparkBubble/agy-soul/pull/1',
    '- [Chat-Native Card CLI](https://github.com/SparkBubble/agy-soul): Edit _cards_ directly in chat',
    '* Silent-drop auto-retry with ~~broken~~ bounded recovery',
    '- Fourth item that should be excluded by maxItems=3',
    '---',
    '**Full Changelog**: https://github.com/SparkBubble/agy-soul/compare/v0.2.2...v0.3.0',
  ].join('\n');

  const extracted = extractFallbackHighlightsFromBody(markdownBody, 3);
  assert.equal(extracted.length, 3);
  assert.equal(extracted[0], 'Two-Layer Live Feedback (core/delivery.mjs): Real-time <agy_soul> verification');
  assert.equal(extracted[1], 'Chat-Native Card CLI: Edit cards directly in chat');
  assert.equal(extracted[2], 'Silent-drop auto-retry with broken bounded recovery');

  // Prose fallback when there are no bullet items
  assert.deepEqual(extractFallbackHighlightsFromBody('## Summary\nA crisp single-line release summary.\n'), [
    'A crisp single-line release summary.',
  ]);

  // Empty / noise-only body returns []
  assert.deepEqual(
    extractFallbackHighlightsFromBody('## Empty\n---\n**Full Changelog**: https://github.com/a/b/compare/v1...v2\n'),
    [],
  );
  assert.deepEqual(extractFallbackHighlightsFromBody(null), []);
});

test('summarizeVersionSpan handles single-version jump in en, zh-CN, and ja using real releases.json', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'releases.json'), 'utf8'));

  const enSummary = summarizeVersionSpan(manifest.releases, '0.3.0', '1.0.0', 'en-US');
  assert.equal(enSummary.currentVersion, '0.3.0');
  assert.equal(enSummary.latestVersion, '1.0.0');
  assert.equal(enSummary.lang, 'en');
  assert.equal(enSummary.versionsSkipped, 1);
  assert.equal(enSummary.isMultiVersion, false);
  assert.equal(enSummary.hasBreaking, false);
  assert.equal(enSummary.source, 'releases.json');
  assert.equal(enSummary.headlineHighlights.length, 4);
  assert.ok(enSummary.headlineHighlights.every((h) => h.version === '1.0.0' && h.breaking === false));
  assert.match(enSummary.headlineHighlights[0].text, /Soul Market/);
  assert.equal(enSummary.groupedDetails.length, 1);
  assert.equal(enSummary.groupedDetails[0].version, '1.0.0');
  assert.equal(enSummary.groupedDetails[0].highlights.length, 4);

  const zhSummary = summarizeVersionSpan(manifest, '0.3.0', '1.0.0', 'zh_CN');
  assert.equal(zhSummary.lang, 'zh-CN');
  assert.equal(zhSummary.headlineHighlights.length, 4);
  assert.match(zhSummary.headlineHighlights[0].text, /人格集市/);

  const jaSummary = summarizeVersionSpan(manifest.releases, '0.3.0', '1.0.0', 'jp');
  assert.equal(jaSummary.lang, 'ja');
  assert.equal(jaSummary.headlineHighlights.length, 4);
  assert.match(jaSummary.headlineHighlights[0].text, /人格マーケット|Soul Market/);

  // Up-to-date or older target yields empty summary with source: 'none'
  const sameVer = summarizeVersionSpan(manifest.releases, '1.0.0', '1.0.0', 'en');
  assert.equal(sameVer.versionsSkipped, 0);
  assert.equal(sameVer.isMultiVersion, false);
  assert.deepEqual(sameVer.headlineHighlights, []);
  assert.deepEqual(sameVer.groupedDetails, []);
  assert.equal(sameVer.source, 'none');
});

test('summarizeVersionSpan prioritizes latest 2 + breaking/major/minor intermediates on multi-version jumps', () => {
  const syntheticReleases = [
    {
      version: '0.1.0',
      date: '2026-11-01',
      breaking: false,
      highlights: { en: ['Initial 0.1.0'] },
    },
    {
      version: '0.2.0',
      date: '2026-11-15',
      breaking: false,
      highlights: { en: ['Minor 0.2.0 feature'] },
    },
    {
      version: '0.2.1',
      date: '2026-11-20',
      breaking: false,
      highlights: { en: ['Patch 0.2.1 fix'] },
    },
    {
      version: '1.0.0',
      date: '2026-12-01',
      breaking: false,
      highlights: { en: ['Major 1.0.0 milestone', 'Major 1.0.0 second'] },
    },
    {
      version: '1.1.0',
      date: '2026-12-10',
      breaking: true,
      highlights: { en: ['Breaking 1.1.0 schema change', 'Other 1.1.0 detail'] },
    },
    {
      version: '1.2.0',
      date: '2026-12-15',
      breaking: false,
      highlights: { en: ['Minor 1.2.0 feature'] },
    },
    {
      version: '1.2.1',
      date: '2026-12-20',
      breaking: false,
      highlights: { en: ['Latest 1.2.1 fix A', 'Latest 1.2.1 fix B', 'Latest 1.2.1 fix C'] },
    },
    {
      version: '2.0.0',
      date: '2027-01-01',
      breaking: true,
      highlights: { en: ['Future beyond latestVersion'] },
    },
  ];

  const summary = summarizeVersionSpan(syntheticReleases, '0.1.0', '1.2.1', 'en');
  assert.equal(summary.versionsSkipped, 6);
  assert.equal(summary.isMultiVersion, true);
  assert.equal(summary.hasBreaking, true);
  assert.equal(summary.source, 'releases.json');

  // Strictly <= 4: 2 from latest (1.2.1) + breaking (1.1.0) + major (1.0.0)
  assert.deepEqual(summary.headlineHighlights, [
    { version: '1.2.1', text: 'Latest 1.2.1 fix A', breaking: false },
    { version: '1.2.1', text: 'Latest 1.2.1 fix B', breaking: false },
    { version: '1.1.0', text: 'Breaking 1.1.0 schema change', breaking: true },
    { version: '1.0.0', text: 'Major 1.0.0 milestone', breaking: false },
  ]);

  // groupedDetails keeps ALL 6 matched versions strictly descending
  assert.deepEqual(
    summary.groupedDetails.map((g) => g.version),
    ['1.2.1', '1.2.0', '1.1.0', '1.0.0', '0.2.1', '0.2.0'],
  );
  assert.equal(summary.groupedDetails[0].highlights.length, 3);

  // Two-version jump where latest has 3 highlights & 1 intermediate -> fills 4th slot from latest's 3rd highlight
  const twoJump = summarizeVersionSpan(syntheticReleases, '1.1.0', '1.2.1', 'en');
  assert.equal(twoJump.versionsSkipped, 2);
  assert.deepEqual(twoJump.headlineHighlights, [
    { version: '1.2.1', text: 'Latest 1.2.1 fix A', breaking: false },
    { version: '1.2.1', text: 'Latest 1.2.1 fix B', breaking: false },
    { version: '1.2.0', text: 'Minor 1.2.0 feature', breaking: false },
    { version: '1.2.1', text: 'Latest 1.2.1 fix C', breaking: false },
  ]);
});

test('summarizeVersionSpan applies per-entry language fallback and release-body fallback when latest is missing', () => {
  const partialLangReleases = [
    {
      version: '1.0.0',
      date: '2026-12-12',
      breaking: false,
      highlights: {
        en: ['English fallback highlight'],
      },
    },
    {
      version: '0.9.0',
      date: '2026-12-05',
      breaking: false,
      highlights: {
        'zh-CN': ['仅中文高亮'],
      },
    },
    {
      version: '0.8.0',
      date: '2026-12-01',
      breaking: false,
      highlights: {
        ja: ['日本語のみのハイライト'],
      },
    },
    {
      version: '0.7.0',
      date: '2026-11-28',
      breaking: false,
      highlights: {
        ko: ['한국어 하이라이트'],
      },
    },
  ];

  // Requesting 'ja': 1.0.0 falls back to en, 0.9.0 -> zh-CN, 0.8.0 -> ja (exact), 0.7.0 -> first non-empty (ko)
  const fallbackLang = summarizeVersionSpan(partialLangReleases, '0.6.0', '1.0.0', 'ja-JP');
  assert.equal(fallbackLang.lang, 'ja');
  assert.deepEqual(
    fallbackLang.groupedDetails.map((d) => [d.version, d.highlights[0]]),
    [
      ['1.0.0', 'English fallback highlight'],
      ['0.9.0', '仅中文高亮'],
      ['0.8.0', '日本語のみのハイライト'],
      ['0.7.0', '한국어 하이라이트'],
    ],
  );

  // Missing latestVersion with zero matched entries -> fallback to GitHub Release body
  const bodyOnly = summarizeVersionSpan(
    [{ version: '0.3.0', date: '2026-12-02', breaking: false, highlights: { en: ['Old'] } }],
    '0.3.0',
    '1.0.0',
    'zh-CN',
    '## Release v1.0.0\n- First body item\n- Second body item\n- Third body item\n- Fourth ignored\n',
  );
  assert.equal(bodyOnly.source, 'release-body');
  assert.equal(bodyOnly.versionsSkipped, 1);
  assert.equal(bodyOnly.isMultiVersion, false);
  assert.deepEqual(
    bodyOnly.headlineHighlights.map((h) => h.text),
    ['First body item', 'Second body item', 'Third body item'],
  );

  // Missing latestVersion when intermediate entries DO exist -> prepends synthetic latest from body
  const mixedFallback = summarizeVersionSpan(
    [{ version: '0.3.0', date: '2026-12-02', breaking: false, highlights: { en: ['v0.3.0 delivery feedback'] } }],
    '0.2.0',
    '1.0.0',
    'en',
    '- v1.0.0 Soul Market\n- v1.0.0 Visual Redesign\n',
  );
  assert.equal(mixedFallback.source, 'release-body');
  assert.equal(mixedFallback.versionsSkipped, 2);
  assert.equal(mixedFallback.isMultiVersion, true);
  assert.deepEqual(
    mixedFallback.headlineHighlights.map((h) => [h.version, h.text]),
    [
      ['1.0.0', 'v1.0.0 Soul Market'],
      ['1.0.0', 'v1.0.0 Visual Redesign'],
      ['0.3.0', 'v0.3.0 delivery feedback'],
    ],
  );
});

test('checkForUpdates fetches releases.json via jsDelivr, caches in updates/releases-cache.json, and serves instant trilingual summaries', async () => {
  const tmp = makeTempDir('agy-soul-releases-jsdelivr-');
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    createFakePluginTree(pluginRoot, { version: '0.3.0' });

    const realManifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'releases.json'), 'utf8'));
    const requestedUrls = [];
    let nowMs = 1_797_000_000_000;

    const updater = createUpdater({
      pluginRoot,
      dataDir,
      cacheFile: path.join(dataDir, 'update-cache.json'),
      cacheTtlMs: 60_000,
      nowFn: () => nowMs,
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        if (url === 'https://api.github.com/repos/SparkBubble/agy-soul/releases/latest') {
          return mockJsonResponse({
            tag_name: 'v1.0.0',
            html_url: 'https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.0',
            body: '## v1.0.0\n- Fallback body line',
            published_at: '2026-12-12T00:00:00Z',
          });
        }
        if (url === DEFAULT_RELEASES_JSDELIVR_URL) {
          return mockJsonResponse(realManifest);
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const status = await updater.checkForUpdates({ force: true, lang: 'en' });
    assert.equal(status.updateAvailable, true);
    assert.equal(status.latestVersion, '1.0.0');
    assert.equal(status.releasesChannel, 'jsdelivr');
    assert.equal(status.summary.source, 'releases.json');
    assert.equal(status.summary.lang, 'en');
    assert.equal(status.summary.versionsSkipped, 1);
    assert.equal(status.summary.headlineHighlights.length, 4);
    assert.match(status.summary.headlineHighlights[0].text, /Soul Market/);

    // Verify jsDelivr was hit and GitHub Raw was NOT needed
    assert.deepEqual(requestedUrls, [
      'https://api.github.com/repos/SparkBubble/agy-soul/releases/latest',
      DEFAULT_RELEASES_JSDELIVR_URL,
    ]);

    // Verify atomic cache persisted in updates/releases-cache.json
    const releasesCachePath = path.join(dataDir, 'updates', 'releases-cache.json');
    assert.equal(fs.existsSync(releasesCachePath), true);
    const cachedDisk = JSON.parse(fs.readFileSync(releasesCachePath, 'utf8'));
    assert.equal(cachedDisk.schemaVersion, 1);
    assert.equal(cachedDisk.channel, 'jsdelivr');
    assert.equal(cachedDisk.releases[0].version, realManifest.releases[0].version);

    // Instant language switching via getUpdateSummary & getStatus requires ZERO additional fetches
    const zhSummary = updater.getUpdateSummary('zh-CN');
    assert.equal(zhSummary.lang, 'zh-CN');
    assert.equal(zhSummary.source, 'releases.json');
    assert.match(zhSummary.headlineHighlights[0].text, /人格集市/);

    const jaStatus = updater.getStatus({ lang: 'ja' });
    assert.equal(jaStatus.summary.lang, 'ja');
    assert.equal(jaStatus.summary.source, 'releases.json');
    assert.match(jaStatus.summary.headlineHighlights[0].text, /人格マーケット|Soul Market/);
    assert.equal(requestedUrls.length, 2);

    // A fresh updater instance loads both update-cache.json and updates/releases-cache.json cleanly offline
    const freshUpdater = createUpdater({
      pluginRoot,
      dataDir,
      cacheFile: path.join(dataDir, 'update-cache.json'),
      nowFn: () => nowMs + 10_000,
      fetchImpl: async () => {
        throw new Error('Should not hit network while cache is valid');
      },
    });
    const bootedStatus = freshUpdater.getCachedStatus({ lang: 'ja' });
    assert.equal(bootedStatus.updateAvailable, true);
    assert.equal(bootedStatus.summary.source, 'releases.json');
    assert.equal(bootedStatus.summary.lang, 'ja');
    assert.equal(bootedStatus.summary.headlineHighlights.length, 4);

    // When already up to date (currentVersion === latestVersion), releases.json is NOT fetched
    const upToDateUrls = [];
    const upToDatePlugin = path.join(tmp, 'plugins', 'up-to-date');
    createFakePluginTree(upToDatePlugin, { version: '1.0.0' });
    const upToDateUpdater = createUpdater({
      pluginRoot: upToDatePlugin,
      fetchImpl: async (url) => {
        upToDateUrls.push(url);
        return mockJsonResponse({ tag_name: 'v1.0.0', body: '- Already current' });
      },
    });
    const currentStatus = await upToDateUpdater.checkForUpdates({ force: true });
    assert.equal(currentStatus.updateAvailable, false);
    assert.deepEqual(upToDateUrls, ['https://api.github.com/repos/SparkBubble/agy-soul/releases/latest']);
    assert.equal(currentStatus.summary.source, 'none');
    assert.equal(currentStatus.summary.versionsSkipped, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkForUpdates falls back from jsDelivr to GitHub Raw, and to Release body when both fail', async () => {
  const tmp = makeTempDir('agy-soul-releases-fallback-');
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    createFakePluginTree(pluginRoot, { version: '0.2.0' });

    const realManifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'releases.json'), 'utf8'));

    // Case A: jsDelivr returns 503 -> falls back cleanly to GitHub Raw
    const rawAttemptUrls = [];
    const rawFallbackUpdater = createUpdater({
      pluginRoot,
      dataDir: path.join(dataDir, 'raw-case'),
      fetchImpl: async (url) => {
        rawAttemptUrls.push(url);
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v1.0.0',
            body: '- Release body backup line',
          });
        }
        if (url === DEFAULT_RELEASES_JSDELIVR_URL) {
          return mockJsonResponse({ message: 'CDN unavailable' }, { status: 503 });
        }
        if (url === DEFAULT_RELEASES_RAW_URL) {
          return mockJsonResponse(realManifest);
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const rawStatus = await rawFallbackUpdater.checkForUpdates({ force: true, lang: 'zh-CN' });
    assert.equal(rawStatus.offline, false);
    assert.equal(rawStatus.releasesChannel, 'raw');
    assert.equal(rawStatus.summary.source, 'releases.json');
    assert.equal(rawStatus.summary.versionsSkipped, 4); // 1.0.0, 0.3.0, 0.2.2, 0.2.1
    assert.equal(rawStatus.summary.isMultiVersion, true);
    assert.equal(rawStatus.summary.headlineHighlights.length, 4);
    assert.deepEqual(rawAttemptUrls, [
      'https://api.github.com/repos/SparkBubble/agy-soul/releases/latest',
      DEFAULT_RELEASES_JSDELIVR_URL,
      DEFAULT_RELEASES_RAW_URL,
    ]);

    // Case B: Stale jsDelivr (missing 1.0.0) -> promotes fresh GitHub Raw (containing 1.0.0)
    const staleManifest = {
      schemaVersion: 1,
      releases: realManifest.releases.filter((r) => r.version !== '1.0.0'),
    };
    const staleCdnUrls = [];
    const staleCdnUpdater = createUpdater({
      pluginRoot,
      dataDir: path.join(dataDir, 'stale-cdn-case'),
      fetchImpl: async (url) => {
        staleCdnUrls.push(url);
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({ tag_name: 'v1.0.0', body: '- Body line' });
        }
        if (url === DEFAULT_RELEASES_JSDELIVR_URL) {
          return mockJsonResponse(staleManifest);
        }
        if (url === DEFAULT_RELEASES_RAW_URL) {
          return mockJsonResponse(realManifest);
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });
    const freshFromRaw = await staleCdnUpdater.checkForUpdates({ force: true, lang: 'en' });
    assert.equal(freshFromRaw.releasesChannel, 'raw');
    assert.equal(freshFromRaw.summary.source, 'releases.json');
    assert.equal(freshFromRaw.summary.groupedDetails[0].version, '1.0.0');
    assert.equal(staleCdnUrls.length, 3);

    // Case C: Both jsDelivr and GitHub Raw fail (or reject oversized / untrusted redirect) -> Fail-Open to Release body
    const bodyFallbackUpdater = createUpdater({
      pluginRoot,
      dataDir: path.join(dataDir, 'body-case'),
      maxReleasesBytes: 64,
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return mockJsonResponse({
            tag_name: 'v1.0.0',
            body: [
              '## Highlights',
              '- **Soul Market**: Discover and adopt personas',
              '- **Visual Redesign**: Modern Aux Pane & Japanese UI',
              '- **Smart Update Alerts**: Pill indicator and trilingual banner',
              '- Fourth line trimmed',
            ].join('\n'),
          });
        }
        if (url === DEFAULT_RELEASES_JSDELIVR_URL) {
          return mockJsonResponse('', {
            status: 302,
            headers: { location: 'https://evil.example.com/releases.json' },
          });
        }
        if (url === DEFAULT_RELEASES_RAW_URL) {
          // Oversized payload > 64 bytes -> rejected cleanly
          return mockJsonResponse({ schemaVersion: 1, releases: [], padding: 'x'.repeat(200) });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const bodyStatus = await bodyFallbackUpdater.checkForUpdates({ force: true, lang: 'ja' });
    assert.equal(bodyStatus.offline, false);
    assert.equal(bodyStatus.updateAvailable, true);
    assert.equal(bodyStatus.releasesChannel, 'none');
    assert.equal(bodyStatus.summary.source, 'release-body');
    assert.equal(bodyStatus.summary.versionsSkipped, 1);
    assert.deepEqual(
      bodyStatus.summary.headlineHighlights.map((h) => h.text),
      [
        'Soul Market: Discover and adopt personas',
        'Visual Redesign: Modern Aux Pane & Japanese UI',
        'Smart Update Alerts: Pill indicator and trilingual banner',
      ],
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================================
// 7. Hot-Reload Batch Marker (.update-in-progress) Coordination
// ============================================================================

test('applyUpdate holds .update-in-progress during swap, cleans up on success/rollback, and tolerates ENOENT cleanup', async () => {
  const tmp = makeTempDir('agy-soul-marker-update-');
  try {
    const pluginRoot = path.join(tmp, 'plugins', 'agy-soul');
    const dataDir = path.join(tmp, 'user-data');
    const buildParent = path.join(tmp, 'release-build');
    const releaseTree = path.join(buildParent, 'agy-soul-1.0.1');

    createFakePluginTree(pluginRoot, { version: '1.0.0', extraMarker: 'v1.0.0' });
    createFakePluginTree(releaseTree, { version: '1.0.1', extraMarker: 'v1.0.1' });
    const tarballBuf = createTarGzBuffer(buildParent, 'agy-soul-1.0.1');

    const mockFetch = async (url) => {
      if (url.endsWith('/releases/latest')) {
        return mockJsonResponse({
          tag_name: 'v1.0.1',
          tarball_url: 'https://api.github.com/repos/SparkBubble/agy-soul/tarball/v1.0.1',
        });
      }
      return mockBinaryResponse(tarballBuf);
    };

    const markerPath = path.join(pluginRoot, UPDATE_IN_PROGRESS_MARKER);
    let sawMarkerDuringSwap = false;
    let sawMarkerDuringRollbackSwap = false;

    // 1. Failed swap with clean rollback -> marker exists during swap AND is removed in finally after rollback
    const rollbackUpdater = createUpdater({
      pluginRoot,
      dataDir,
      fetchImpl: mockFetch,
      _writeOverride: (srcFile, dstFile, rel) => {
        if (fs.existsSync(markerPath)) sawMarkerDuringRollbackSwap = true;
        if (rel === 'core/marker.txt') {
          const err = new Error('Simulated mid-swap write failure');
          err.code = 'ENOSPC';
          throw err;
        }
        fs.copyFileSync(srcFile, dstFile);
      },
    });

    await assert.rejects(
      () => rollbackUpdater.applyUpdate(),
      (err) => err.code === 'ENOSPC' && err.rolledBack === true,
    );
    assert.equal(sawMarkerDuringRollbackSwap, true, '.update-in-progress must exist during swap');
    assert.equal(fs.existsSync(markerPath), false, '.update-in-progress must be removed after clean rollback');

    // 2. Successful swap -> marker exists during swap AND is removed cleanly in finally (even if already absent)
    const okUpdater = createUpdater({
      pluginRoot,
      dataDir,
      fetchImpl: mockFetch,
      _writeOverride: (srcFile, dstFile, rel) => {
        if (fs.existsSync(markerPath)) sawMarkerDuringSwap = true;
        fs.copyFileSync(srcFile, dstFile);
        if (rel === 'plugin.json' && fs.existsSync(markerPath)) {
          // Simulate external marker removal -> finally cleanup must tolerate ENOENT without failing update
          fs.unlinkSync(markerPath);
        }
      },
    });

    const res = await okUpdater.applyUpdate();
    assert.equal(res.ok, true);
    assert.equal(res.toVersion, '1.0.1');
    assert.equal(sawMarkerDuringSwap, true, '.update-in-progress must exist during file replacement');
    assert.equal(fs.existsSync(markerPath), false, '.update-in-progress must be removed after update finishes');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installCopy cleans .update-in-progress marker after in-place update and copies sidecars/soul_studio/reload.mjs', () => {
  const tmp = makeTempDir('agy-soul-marker-install-');
  try {
    const pluginsDir = path.join(tmp, 'plugins');
    const userDataDir = path.join(tmp, 'user-data');
    const targetPath = path.join(pluginsDir, 'agy-soul');
    const markerPath = path.join(targetPath, UPDATE_IN_PROGRESS_MARKER);

    // Initial install copies sidecars/soul_studio/reload.mjs via RUNTIME_ENTRIES ('sidecars')
    const first = installCopy({ pluginsDir, dataDir: userDataDir, logger: null });
    assert.equal(first.ok, true);
    assert.equal(fs.existsSync(path.join(targetPath, 'sidecars', 'soul_studio', 'reload.mjs')), true);
    assert.equal(fs.existsSync(markerPath), false);

    // In-place re-install onto existing copy directory cleans up .update-in-progress in finally
    fs.writeFileSync(markerPath, '{"stale":true}\n', 'utf8');
    const second = installCopy({ pluginsDir, dataDir: userDataDir, logger: null });
    assert.equal(second.ok, true);
    assert.equal(fs.existsSync(path.join(targetPath, 'sidecars', 'soul_studio', 'reload.mjs')), true);
    assert.equal(fs.existsSync(markerPath), false, '.update-in-progress must be removed after installCopy completes');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
