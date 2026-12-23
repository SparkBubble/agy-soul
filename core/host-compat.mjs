import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteJsonSync, safeReadJsonSync } from './atomic-fs.mjs';
import { DEFAULT_PLUGIN_ROOT, getPaths, resolveAppDataDir } from './paths.mjs';

const SEMVER_REGEX = /(\d+\.\d+\.\d+)/;
const MAX_CLI_CONFIG_BYTES = 256 * 1024;

// Only the standard desktop installation identifies a known host profile.
// Never infer one from the conversation, working directory or Soul data path.
export function cliConfigPath(pluginRoot, home, platform = process.platform) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  if (!paths.isAbsolute(home) || !paths.isAbsolute(pluginRoot)) return '';
  const config = paths.join(home, '.gemini', 'config');
  const leaf = paths.relative(paths.join(config, 'plugins'), pluginRoot);
  return /^[a-z0-9][a-z0-9._-]{0,127}$/.test(leaf) ? paths.join(config, 'config.json') : '';
}

// A literal saved entry is a routing hint. Only AGY can evaluate the full
// policy and decide whether an actual command (including its arguments) runs.
export function matchSavedCliPrefixes(grants, commands) {
  const matches = command => {
    if (!Array.isArray(grants?.allow) || !grants.allow.includes('command(' + command + ')')) return false;
    for (const rules of [grants.deny, grants.ask]) {
      if (rules == null) continue;
      if (!Array.isArray(rules) || rules.some(rule =>
        typeof rule !== 'string' || rule === 'command(*)' || rule === 'command(node)' ||
        rule === 'command(' + command + ')' || rule.startsWith('command(' + command + ' '))) return false;
    }
    return true;
  };
  return { memory: matches(commands.memory), card: matches(commands.card) };
}

export function readSavedCliPrefixes(commands, { pluginRoot = DEFAULT_PLUGIN_ROOT, env = process.env } = {}) {
  try {
    const home = (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || os.homedir();
    const file = cliConfigPath(pluginRoot, home);
    const stat = file ? fs.lstatSync(file, { throwIfNoEntry: false }) : null;
    if (stat?.isFile() && stat.size <= MAX_CLI_CONFIG_BYTES) {
      const config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      return matchSavedCliPrefixes(config?.userSettings?.globalPermissionGrants, commands);
    }
  } catch {
    // Hidden, changing or unsupported host configuration. Keep normal setup.
  }
  return { memory: false, card: false };
}

/**
 * Normalize an arbitrary host version string into `X.Y.Z` (e.g. `'hub-2.37.0'` -> `'2.37.0'`).
 * Returns `''` if no semantic version can be extracted.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeHostVersion(raw) {
  if (typeof raw !== 'string') return '';
  const match = raw.trim().match(SEMVER_REGEX);
  return match ? match[1] : '';
}

/**
 * Determine whether `PreInvocation` `metadata.user_markdown` is safe on the given Antigravity host version.
 *
 * - Returns `false` for known affected versions (`2.37.0`–`2.40.1` / `2.37.x`–`2.40.x` on all platforms,
 *   and `2.36.0` on macOS/`darwin`, affected by `utils.ScrubInternalFields` panic on `map<string, string>`).
 * - Returns `true` for known safe versions (`2.41.1+` / `> 2.x` on all platforms, `2.36.x` on non-darwin
 *   platforms, and `2.36.1+` on darwin).
 * - Returns `null` when the version is unknown or unverified (e.g. `< 2.36.0` or unpublished `2.41.0`).
 *
 * @param {unknown} version
 * @param {{ platform?: string }} [options]
 * @returns {boolean | null}
 */
export function isMetadataUserMarkdownSafe(version, { platform = process.platform } = {}) {
  const normalized = normalizeHostVersion(version);
  if (!normalized) return null;
  const parts = normalized.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const [major, minor, patch] = parts;
  if (major > 2) {
    return true;
  }
  if (major !== 2) {
    return null;
  }
  if (minor === 36) {
    if (patch === 0 && platform === 'darwin') {
      return false;
    }
    return true;
  }
  if (minor >= 37 && minor <= 40) {
    return false;
  }
  if (minor > 41 || (minor === 41 && patch >= 1)) {
    return true;
  }
  return null;
}

function readVersionFromPackageJson(pkgPath) {
  try {
    const pkg = safeReadJsonSync(pkgPath, null);
    if (!pkg || typeof pkg !== 'object') return '';
    if (typeof pkg.version === 'string' && normalizeHostVersion(pkg.version)) {
      return pkg.version.trim();
    }
  } catch {
    // Fail-Open
  }
  return '';
}

function detectVersionFromExe(exePath, platform = process.platform) {
  if (typeof exePath !== 'string' || !exePath.trim()) return null;
  try {
    const resolvedExe = path.resolve(exePath.trim());
    let dir = path.dirname(resolvedExe);
    const seen = new Set();

    for (let depth = 0; depth < 6; depth += 1) {
      if (!dir || seen.has(dir)) break;
      seen.add(dir);

      const candidates = [
        path.join(dir, 'resources', 'app', 'package.json'),
        path.join(dir, 'package.json'),
        path.join(dir, 'version.json'),
      ];
      for (const candidate of candidates) {
        const rawVer = readVersionFromPackageJson(candidate);
        const normalized = normalizeHostVersion(rawVer);
        if (normalized) {
          return {
            version: normalized,
            rawVersion: rawVer,
            source: `exe:${path.basename(candidate)}`,
            metadataSafe: isMetadataUserMarkdownSafe(normalized, { platform }),
          };
        }
      }

      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    // Fail-Open
  }
  return null;
}

function extractVersionFromHubJson(data, filename) {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const fieldCandidates = [
      data.lsVersion,
      data.version,
      data.hostVersion,
      data.antigravityVersion,
      data.hubVersion,
      data.appVersion,
      data.ideVersion,
    ];
    for (const candidate of fieldCandidates) {
      if (typeof candidate === 'string') {
        const normalized = normalizeHostVersion(candidate);
        if (normalized) {
          return { version: normalized, rawVersion: candidate.trim() };
        }
      }
    }
  }
  if (typeof filename === 'string') {
    const normalized = normalizeHostVersion(filename);
    if (normalized) {
      return { version: normalized, rawVersion: filename };
    }
  }
  return null;
}

function extractPortFromAddress(address) {
  if (typeof address !== 'string' || !address.trim()) return '';
  const match = address.trim().match(/:(\d{1,5})$/);
  return match ? match[1] : '';
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') {
      return true;
    }
    return false;
  }
}

function detectVersionFromDaemonDir(appDataDir, lsAddress = '', platform = process.platform) {
  if (typeof appDataDir !== 'string' || !appDataDir.trim()) return null;
  try {
    const daemonDir = path.join(path.resolve(appDataDir.trim()), 'daemon');

    // 1. Exact match via ANTIGRAVITY_LS_ADDRESS port (e.g. localhost:41519 -> hub_41519.json)
    const lsPort = extractPortFromAddress(lsAddress);
    if (lsPort) {
      const exactName = `hub_${lsPort}.json`;
      const exactPath = path.join(daemonDir, exactName);
      const exactData = safeReadJsonSync(exactPath, null);
      const extracted = extractVersionFromHubJson(exactData, exactName);
      if (extracted) {
        return {
          version: extracted.version,
          rawVersion: extracted.rawVersion,
          source: `daemon:${exactName}`,
          metadataSafe: isMetadataUserMarkdownSafe(extracted.version, { platform }),
        };
      }
    }

    // 2. Fallback scan of hub_*.json: prefer live PID (newest mtime), then files without PID;
    //    never trust stale files whose recorded PID is dead (e.g. leftover older Antigravity versions).
    let entries;
    try {
      entries = fs.readdirSync(daemonDir);
    } catch {
      return null;
    }

    const hubFiles = [];
    for (const name of entries) {
      if (!name.startsWith('hub_') || !name.endsWith('.json')) continue;
      const fullPath = path.join(daemonDir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          hubFiles.push({ name, fullPath, mtimeMs: stat.mtimeMs });
        }
      } catch {
        // Ignore transient daemon files
      }
    }

    hubFiles.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));

    let noPidFallback = null;
    for (const file of hubFiles) {
      const data = safeReadJsonSync(file.fullPath, null);
      const extracted = extractVersionFromHubJson(data, file.name);
      if (!extracted) continue;

      const pidState = isPidAlive(data?.pid);
      if (pidState === true) {
        return {
          version: extracted.version,
          rawVersion: extracted.rawVersion,
          source: `daemon:${file.name}`,
          metadataSafe: isMetadataUserMarkdownSafe(extracted.version, { platform }),
        };
      }
      if (pidState === null && !noPidFallback) {
        noPidFallback = {
          version: extracted.version,
          rawVersion: extracted.rawVersion,
          source: `daemon:${file.name}`,
          metadataSafe: isMetadataUserMarkdownSafe(extracted.version, { platform }),
        };
      }
      // pidState === false -> stale dead daemon file; skip!
    }

    if (noPidFallback) {
      return noPidFallback;
    }
  } catch {
    // Fail-Open
  }
  return null;
}

/**
 * Detect the running Antigravity host version using zero-dependency, Fail-Open local probes.
 * Priority:
 *  1. `env.ANTIGRAVITY_LS_VERSION`
 *  2. `env.ANTIGRAVITY_AGENTAPI_EXE` adjacent `package.json` / `version.json`
 *  3. `<appDataDir>/daemon/hub_<port>.json` (matching `env.ANTIGRAVITY_LS_ADDRESS`) -> live-PID `hub_*.json`
 *
 * @param {{ env?: Record<string, string | undefined>, appDataDir?: string, platform?: string }} [params]
 * @returns {{ version: string, rawVersion: string, source: string, metadataSafe: boolean | null }}
 */
export function detectHostVersion({ env = process.env, appDataDir = '', platform = process.platform } = {}) {
  try {
    const safeEnv = env && typeof env === 'object' ? env : {};

    // 1. env.ANTIGRAVITY_LS_VERSION
    if (typeof safeEnv.ANTIGRAVITY_LS_VERSION === 'string' && safeEnv.ANTIGRAVITY_LS_VERSION.trim()) {
      const rawVersion = safeEnv.ANTIGRAVITY_LS_VERSION.trim();
      const version = normalizeHostVersion(rawVersion);
      if (version) {
        return {
          version,
          rawVersion,
          source: 'env:ANTIGRAVITY_LS_VERSION',
          metadataSafe: isMetadataUserMarkdownSafe(version, { platform }),
        };
      }
    }

    // 2. env.ANTIGRAVITY_AGENTAPI_EXE adjacent package.json / version.json
    if (typeof safeEnv.ANTIGRAVITY_AGENTAPI_EXE === 'string' && safeEnv.ANTIGRAVITY_AGENTAPI_EXE.trim()) {
      const fromExe = detectVersionFromExe(safeEnv.ANTIGRAVITY_AGENTAPI_EXE, platform);
      if (fromExe) {
        return fromExe;
      }
    }

    // 3. <appDataDir>/daemon/hub_*.json (honors ANTIGRAVITY_APP_DATA_DIR & ANTIGRAVITY_LS_ADDRESS)
    const effectiveAppDataDir =
      typeof appDataDir === 'string' && appDataDir.trim()
        ? appDataDir.trim()
        : typeof safeEnv.ANTIGRAVITY_APP_DATA_DIR === 'string' && safeEnv.ANTIGRAVITY_APP_DATA_DIR.trim()
          ? safeEnv.ANTIGRAVITY_APP_DATA_DIR.trim()
          : resolveAppDataDir({}, safeEnv);
    const fromDaemon = detectVersionFromDaemonDir(
      effectiveAppDataDir,
      safeEnv.ANTIGRAVITY_LS_ADDRESS || '',
      platform,
    );
    if (fromDaemon) {
      return fromDaemon;
    }
  } catch {
    // Fail-Open invariant
  }

  return {
    version: '',
    rawVersion: '',
    source: 'unknown',
    metadataSafe: null,
  };
}

/**
 * Atomically persist detected host version metadata to `<dataDir>/host-env.json` (Sidecar writer).
 *
 * @param {{ version?: string, rawVersion?: string, source?: string, metadataSafe?: boolean | null, detectedAt?: string }} info
 * @param {object} [opts]
 * @returns {{ version: string, rawVersion: string, source: string, metadataSafe: boolean | null, detectedAt: string }}
 */
export function writeHostEnvCache(info, opts = {}) {
  const paths = getPaths(opts);
  const platform = opts?.platform || process.platform;
  const rawVersion =
    typeof info?.rawVersion === 'string' && info.rawVersion.trim()
      ? info.rawVersion.trim()
      : typeof info?.version === 'string'
        ? info.version.trim()
        : '';
  const version = normalizeHostVersion(info?.version || rawVersion);
  const metadataSafe = version
    ? isMetadataUserMarkdownSafe(version, { platform })
    : typeof info?.metadataSafe === 'boolean'
      ? info.metadataSafe
      : null;

  const payload = {
    version,
    rawVersion,
    source: typeof info?.source === 'string' && info.source.trim() ? info.source.trim() : 'unknown',
    metadataSafe,
    detectedAt:
      typeof info?.detectedAt === 'string' && info.detectedAt.trim()
        ? info.detectedAt.trim()
        : new Date().toISOString(),
  };

  atomicWriteJsonSync(paths.hostEnvFile, payload);
  return payload;
}

/**
 * Fail-Open read of `<dataDir>/host-env.json` (Hook / Sidecar read-only consumer).
 * Returns `null` if the file does not exist or cannot be parsed.
 *
 * @param {object} [opts]
 * @param {{ platform?: string }} [options]
 * @returns {{ version: string, rawVersion: string, source: string, metadataSafe: boolean | null, detectedAt: string } | null}
 */
export function readHostEnvCache(opts = {}, { platform = opts?.platform || process.platform } = {}) {
  try {
    const paths = getPaths(opts);
    const raw = safeReadJsonSync(paths.hostEnvFile, null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }
    const rawVersion =
      typeof raw.rawVersion === 'string' && raw.rawVersion.trim()
        ? raw.rawVersion.trim()
        : typeof raw.version === 'string'
          ? raw.version.trim()
          : '';
    const version = normalizeHostVersion(raw.version || rawVersion);
    if (!version && !rawVersion) {
      return null;
    }
    return {
      version,
      rawVersion,
      source: typeof raw.source === 'string' && raw.source.trim() ? raw.source.trim() : 'cache',
      metadataSafe: version
        ? isMetadataUserMarkdownSafe(version, { platform })
        : typeof raw.metadataSafe === 'boolean'
          ? raw.metadataSafe
          : null,
      detectedAt: typeof raw.detectedAt === 'string' ? raw.detectedAt : '',
    };
  } catch {
    return null;
  }
}

/**
 * Resolve effective host compatibility policy for `PreInvocation` metadata delivery.
 *
 * Precedence for host version:
 *  1. Explicit `hostVersion` override (deterministic tests)
 *  2. Live detection via `detectHostVersion({ env, appDataDir, platform })`
 *  3. Cached `<dataDir>/host-env.json` via `readHostEnvCache(opts, { platform })`
 *
 * Policy for `allowMetadata`:
 *  - If `allowMetadata` is explicitly a boolean, use it directly.
 *  - Else if `metadataSafe === false`, return `false` (shield active).
 *  - Else return `true`.
 *
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   appDataDir?: string,
 *   opts?: object,
 *   hostVersion?: string,
 *   allowMetadata?: boolean,
 *   platform?: string,
 * }} [params]
 * @returns {{ version: string, rawVersion: string, source: string, metadataSafe: boolean | null, allowMetadata: boolean }}
 */
export function resolveHostCompat({
  env = process.env,
  appDataDir = '',
  opts = {},
  hostVersion,
  allowMetadata,
  platform = process.platform,
} = {}) {
  let detected;

  if (typeof hostVersion === 'string' && hostVersion.trim()) {
    const rawVersion = hostVersion.trim();
    const version = normalizeHostVersion(rawVersion);
    detected = {
      version,
      rawVersion,
      source: 'override',
      metadataSafe: isMetadataUserMarkdownSafe(version, { platform }),
    };
  } else {
    const live = detectHostVersion({ env, appDataDir, platform });
    if (live.version) {
      detected = live;
    } else {
      const cached = readHostEnvCache(opts, { platform });
      if (cached && cached.version) {
        detected = {
          version: cached.version,
          rawVersion: cached.rawVersion,
          source: 'cache',
          metadataSafe: cached.metadataSafe,
        };
      } else {
        detected = live;
      }
    }
  }

  const effectiveAllowMetadata =
    typeof allowMetadata === 'boolean' ? allowMetadata : detected.metadataSafe !== false;

  return {
    version: detected.version,
    rawVersion: detected.rawVersion,
    source: detected.source,
    metadataSafe: detected.metadataSafe,
    allowMetadata: effectiveAllowMetadata,
  };
}
