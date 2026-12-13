/**
 * Zero-dependency runtime build fingerprint & post-update self-reload watcher
 * for Soul Studio (`sidecars/soul_studio`).
 *
 * Watches only installed runtime files (`plugin.json`, `core/*.mjs`,
 * `sidecars/soul_studio/*.{mjs,json}`, `sidecars/soul_studio/web/*.{html,css,mjs}`),
 * ignores retired `*.old.*` files, pauses while `.update-in-progress` is held
 * during batch replacements, and fires once after changes settle.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const UPDATE_IN_PROGRESS_MARKER = '.update-in-progress';

const RETIRED_FILE_PATTERN = /\.old\./;

const WATCHED_SUBDIRS = Object.freeze([
  Object.freeze({ relDir: 'core', extRe: /\.mjs$/ }),
  Object.freeze({ relDir: path.join('sidecars', 'soul_studio'), extRe: /\.(?:mjs|json)$/ }),
  Object.freeze({ relDir: path.join('sidecars', 'soul_studio', 'web'), extRe: /\.(?:html|css|mjs)$/ }),
]);

function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Collect deterministic `[posixRelPath, mtimeMs, size]` tuples for runtime files.
 *
 * When `strict = true` (used by the live watcher):
 * - Returns `null` if `.update-in-progress` exists.
 * - Returns `null` if `plugin.json` is missing or any transient I/O error occurs.
 * When `strict = false` (used by `computeRuntimeBuildId`):
 * - Fail-open: skips missing paths or unreadable entries cleanly.
 *
 * @param {string} absPluginRoot
 * @param {typeof fs} activeFs
 * @param {{ strict?: boolean }} [options]
 * @returns {Array<[string, number, number]> | null}
 */
function collectRuntimeFileStats(absPluginRoot, activeFs, { strict = false } = {}) {
  const entries = [];

  if (strict) {
    try {
      if (activeFs.existsSync(path.join(absPluginRoot, UPDATE_IN_PROGRESS_MARKER))) {
        return null;
      }
    } catch {
      return null;
    }
  }

  const manifestPath = path.join(absPluginRoot, 'plugin.json');
  try {
    const st = activeFs.statSync(manifestPath);
    if (!st || !st.isFile()) {
      if (strict) return null;
    } else {
      entries.push(['plugin.json', st.mtimeMs, st.size]);
    }
  } catch {
    if (strict) return null;
  }

  for (const { relDir, extRe } of WATCHED_SUBDIRS) {
    const dirPath = path.join(absPluginRoot, relDir);
    let names;
    try {
      names = activeFs.readdirSync(dirPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        continue;
      }
      if (strict) return null;
      continue;
    }

    const filtered = names
      .filter((name) => typeof name === 'string' && extRe.test(name) && !RETIRED_FILE_PATTERN.test(name))
      .sort(compareAscii);

    const posixPrefix = relDir.replace(/\\/g, '/');
    for (const name of filtered) {
      const fullPath = path.join(dirPath, name);
      try {
        const st = activeFs.statSync(fullPath);
        if (!st || !st.isFile()) continue;
        entries.push([`${posixPrefix}/${name}`, st.mtimeMs, st.size]);
      } catch {
        if (strict) return null;
      }
    }
  }

  return entries;
}

/**
 * Compute a deterministic short build fingerprint from `plugin.json` (`version`)
 * plus mtime & size of watched runtime files. Ignores `*.old.*` retired files
 * and missing paths (Fail-Open).
 *
 * @param {string} pluginRoot
 * @param {{ fsImpl?: typeof fs }} [options]
 * @returns {string}
 */
export function computeRuntimeBuildId(pluginRoot, { fsImpl = fs } = {}) {
  const activeFs = fsImpl || fs;
  const absPluginRoot = pluginRoot ? path.resolve(String(pluginRoot)) : '';
  let version = '0.0.0';

  if (absPluginRoot) {
    try {
      const raw = activeFs.readFileSync(path.join(absPluginRoot, 'plugin.json'), 'utf8');
      const parsed = JSON.parse(raw);
      if (typeof parsed?.version === 'string' && parsed.version.trim()) {
        version = parsed.version.trim();
      }
    } catch {
      // Fail-open when plugin.json is absent or malformed
    }
  }

  const files = absPluginRoot
    ? collectRuntimeFileStats(absPluginRoot, activeFs, { strict: false }) || []
    : [];

  const shortHash = createHash('sha256')
    .update(JSON.stringify({ version, files }))
    .digest('hex')
    .slice(0, 12);

  return `${version}-${shortHash}`;
}

/**
 * Poll installed runtime files and invoke `onChanged` once after changes settle.
 * Pauses and resets `pending` whenever `.update-in-progress` exists.
 *
 * @param {string} pluginRoot
 * @param {(info: { reason: 'plugin_files_changed', previous: string, current: string }) => void} onChanged
 * @param {{ pollMs?: number, settleMs?: number, enabled?: boolean, fsImpl?: typeof fs, nowFn?: () => number }} [options]
 * @returns {() => void}
 */
export function startSelfReloadWatcher(
  pluginRoot,
  onChanged,
  { pollMs = 1000, settleMs = 1500, enabled = true, fsImpl = fs, nowFn = () => Date.now() } = {},
) {
  if (!enabled || typeof onChanged !== 'function' || !pluginRoot) {
    return () => {};
  }

  const activeFs = fsImpl || fs;
  const absPluginRoot = path.resolve(String(pluginRoot));
  const effectivePollMs = Math.max(10, Number.isFinite(Number(pollMs)) ? Math.floor(Number(pollMs)) : 1000);
  const effectiveSettleMs = Math.max(0, Number.isFinite(Number(settleMs)) ? Math.floor(Number(settleMs)) : 1500);

  const takeSnapshot = () => {
    try {
      const stats = collectRuntimeFileStats(absPluginRoot, activeFs, { strict: true });
      if (stats === null) return null;
      return createHash('sha256').update(JSON.stringify(stats)).digest('hex').slice(0, 16);
    } catch {
      return null;
    }
  };

  let baseline = takeSnapshot();
  let pending = null;
  let changedAt = 0;
  let stopped = false;
  let timer = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const tick = () => {
    if (stopped) return;
    const current = takeSnapshot();
    if (current === null) {
      pending = null;
      return;
    }
    if (baseline === null) {
      baseline = current;
      pending = null;
      return;
    }
    if (current === baseline) {
      pending = null;
      return;
    }
    const now = nowFn();
    if (current !== pending) {
      pending = current;
      changedAt = now;
      return;
    }
    if (now - changedAt < effectiveSettleMs) {
      return;
    }
    stop();
    try {
      onChanged({
        reason: 'plugin_files_changed',
        previous: baseline,
        current,
      });
    } catch {
      // Fail-open: never crash watcher timer callback
    }
  };

  timer = setInterval(tick, effectivePollMs);
  timer.unref?.();
  return stop;
}
