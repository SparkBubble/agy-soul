import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Coerce arbitrary Date/string/number input into a valid Date instance.
 *
 * @param {unknown} input
 * @returns {Date}
 */
export function coerceDate(input) {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? new Date() : input;
  }
  if (typeof input === 'string' || typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  return new Date();
}

/**
 * Normalize a tag list (array or comma/Chinese-comma separated string) with deduplication.
 *
 * @param {unknown} input
 * @param {{ sanitizeItem?: (raw: string) => string }} [options]
 * @returns {string[]}
 */
export function normalizeTags(input, { sanitizeItem } = {}) {
  if (Array.isArray(input)) {
    const out = [];
    const seen = new Set();
    for (const item of input) {
      const raw = String(item ?? '').trim();
      const s = typeof sanitizeItem === 'function' ? sanitizeItem(raw) : raw;
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
    return out;
  }
  if (typeof input === 'string' && input.trim()) {
    return normalizeTags(input.split(/[,，]/), { sanitizeItem });
  }
  return [];
}

/**
 * Read all UTF-8 text from stdin (returns '' immediately on TTY).
 *
 * @returns {Promise<string>}
 */
export async function readStdinUtf8() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Determine whether the given ESM module URL is the directly executed CLI entrypoint.
 *
 * @param {string} metaUrl
 * @returns {boolean}
 */
export function isDirectExecution(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    const entryReal = fs.realpathSync(path.resolve(process.argv[1]));
    const selfReal = fs.realpathSync(fileURLToPath(metaUrl));
    return entryReal === selfReal;
  } catch {
    try {
      return pathToFileURL(path.resolve(process.argv[1])).href === metaUrl;
    } catch {
      return false;
    }
  }
}

/**
 * Execute a fail-open JSON hook entrypoint when run directly as a CLI subprocess.
 *
 * @param {(payload: any) => any} handler
 * @param {string} metaUrl
 */
export function runJsonHookCli(handler, metaUrl) {
  if (!isDirectExecution(metaUrl)) return;
  (async () => {
    try {
      const raw = await readStdinUtf8();
      if (!raw || !raw.trim()) {
        process.stdout.write('{}\n');
        process.exit(0);
      }
      const payload = JSON.parse(raw);
      const output = await handler(payload);
      process.stdout.write(`${JSON.stringify(output ?? {})}\n`);
      process.exit(0);
    } catch {
      process.stdout.write('{}\n');
      process.exit(0);
    }
  })();
}
