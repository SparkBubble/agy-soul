import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJsonSync } from './atomic-fs.mjs';
import { checkedPath, digest, readMemoryJson } from './memory-storage.mjs';
import { DEFAULT_PLUGIN_ROOT, getPaths } from './paths.mjs';

export function quoteCommandPath(value, platform = process.platform) {
  // Literal single-quoted arguments in POSIX shells and PowerShell.
  return "'" + value.replaceAll("'", platform === 'win32' ? "''" : "'\"'\"'") + "'";
}

// The prompt, access notice and Settings must agree even on prefixed installs.
export function soulCliCommands(pluginRoot = DEFAULT_PLUGIN_ROOT, platform = process.platform) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const command = name => 'node ' + quoteCommandPath(paths.resolve(pluginRoot, 'scripts', name), platform);
  return { card: command('card-cli.mjs'), memory: command('memory-cli.mjs') };
}

function checkFile(opts) {
  return checkedPath(getPaths(opts).dataDir, 'memory-v2', 'cli-check.json');
}

// Only suppress repeated setup instructions. This receipt grants no access.
export function hasMemoryCliCheck(opts, command = soulCliCommands().memory) {
  try {
    return readMemoryJson(checkFile(opts), null, 256)?.entry === digest(command);
  } catch {
    return false;
  }
}

export const accessGuidance = 'Read the soul skill. Stop on denial or failure outside the sandbox. If sandboxed, follow the latest Soul saved prefix hint for this script without repeating setup. Otherwise explain the sandbox block and wait for explicit user consent before requesting host approval for node plus this script alone, without arguments. A saved prefix can cover all its commands.';

export function isAccessError(code) {
  return ['EACCES', 'EPERM', 'EROFS', 'ERR_ACCESS_DENIED'].includes(code);
}

function checkCardDirectory(dir) {
  // accessSync tests OS permissions. Node can restrict writes independently.
  if (process.permission?.has('fs.write', dir) === false) {
    throw Object.assign(new Error('Card writes denied.'), { code: 'ERR_ACCESS_DENIED' });
  }
  fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
}

// The standalone command has no chat content, identity, flags or redirection.
// Do not initialize an empty profile when the host hides the real one.
export function runCliCheck(kind, opts = {}) {
  const { dataDir } = getPaths(opts);
  const reply = result => ({ exitCode: result.ok ? 0 : 1, stdout: JSON.stringify(result) + '\n' });
  try {
    if (!fs.statSync(dataDir).isDirectory()) throw new Error();
    if (kind === 'memory') {
      const runtime = checkedPath(dataDir, 'runtime');
      if (!fs.statSync(runtime).isDirectory()) throw new Error();
      fs.accessSync(runtime, fs.constants.R_OK);
      atomicWriteJsonSync(checkFile(opts), { entry: digest(soulCliCommands().memory) });
    } else {
      checkCardDirectory(dataDir);
      for (const name of ['characters', 'users']) {
        const dir = checkedPath(dataDir, name);
        const stat = fs.statSync(dir, { throwIfNoEntry: false });
        if (!stat) continue;
        if (!stat.isDirectory()) throw new Error();
        checkCardDirectory(dir);
      }
    }
    return reply({ ok: true, command: 'check', script: kind });
  } catch (err) {
    const denied = isAccessError(err.code);
    const missing = err.code === 'ENOENT';
    const code = kind.toUpperCase() + (denied ? '_ACCESS' : missing ? '_UNAVAILABLE' : '_CHECK_FAILED');
    const error = denied ? 'Soul data access denied. ' + accessGuidance
      : missing ? 'Soul data is not visible. Check the active profile. ' + accessGuidance
        : 'Cannot verify the Soul data directory. Stop and check the installation.';
    return reply({ ok: false, code, error });
  }
}
