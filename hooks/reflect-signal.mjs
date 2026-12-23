import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { finishTurn } from '../core/memory-session.mjs';
import { isPendingReflectionEffective } from '../core/memory-storage.mjs';
import {
  readBindings,
  readRuntime,
  readSettings,
  writeRuntime,
} from '../core/store.mjs';

function coerceDate(input) {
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
 * Stop Hook reflection signaler (Fail-Open, <20ms, Single-Writer on runtime/<convId>.json).
 *
 * SPIKE Contract Lock L11:
 * - Only acts when `payload.terminationReason === 'NO_TOOL_CALL' && !payload.continuationActive`.
 * - Strictly read-only on `settings.json` and `bindings.json`.
 * - Resets stale `pendingReflection` if already acknowledged via `bindings.conversations[convId].reflectionAckAt`
 *   or newer memory file mtime (`!isPendingReflectionEffective`).
 * - Increments `turnsSinceReflection`; when `>= settings.reflectionSuggestTurns`, raises
 *   `pendingReflection = true` and `pendingReflectionAt = nowIso`.
 *
 * @param {object} payload
 * @param {{ dataDir?: string, env?: Record<string, string | undefined>, now?: Date | string | number }} [options={}]
 * @returns {object}
 */
export function runStopHook(payload, options = {}) {
  try {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return {};
    }

    // Continuations are still the same user turn.
    if (payload.continuationActive || payload.isSubagent) return {};

    const env = options?.env ?? process.env;
    const convId = String(payload.conversationId || env?.ANTIGRAVITY_CONVERSATION_ID || '').trim();
    if (!convId) {
      return {};
    }

    const storeOpts = options?.dataDir !== undefined ? { dataDir: options.dataDir, env } : { env };
    const settings = readSettings(storeOpts);
    if (!settings.memoryEnabled) {
      return {};
    }

    const runtime = readRuntime(convId, storeOpts);
    if (!runtime.active) {
      return {};
    }

    const nowIso = coerceDate(options?.now).toISOString();

    if (payload.terminationReason !== 'NO_TOOL_CALL' || payload.error) {
      if (runtime.memoryTurn && !runtime.memoryTurn.closedAt) {
        writeRuntime(convId, { ...runtime, memoryTurn: null, updatedAt: nowIso }, storeOpts);
      }
      return {};
    }
    const completion = finishTurn({ runtime, payload, settings, now: nowIso, opts: storeOpts });
    if (!settings.reflectionSuggestTurns || !runtime.characterId) {
      if (completion.memoryTurn !== undefined || runtime.pendingReflection || runtime.turnsSinceReflection) {
        writeRuntime(convId, { ...runtime, ...completion, pendingReflection: false, pendingReflectionAt: '',
          turnsSinceReflection: 0, updatedAt: nowIso }, storeOpts);
      }
      return {};
    }

    // A per-chat pause also freezes opt-in reminders. Leave earlier counts
    // alone and invalidate a turn that was open when the user paused.
    if (runtime.memoryPaused || completion.memoryTurn === null) {
      if (completion.memoryTurn !== undefined) writeRuntime(convId, { ...runtime, ...completion, updatedAt: nowIso }, storeOpts);
      return {};
    }

    let turnsSinceReflection = Number.isFinite(runtime.turnsSinceReflection)
      ? runtime.turnsSinceReflection
      : 0;
    let pendingReflection = Boolean(runtime.pendingReflection);
    let pendingReflectionAt =
      typeof runtime.pendingReflectionAt === 'string' ? runtime.pendingReflectionAt : '';

    // Clear prior reflection badge if already acknowledged via Sidecar or memory save.
    if (
      pendingReflection &&
      !isPendingReflectionEffective({
        runtime,
        bindings: readBindings(storeOpts),
        characterId: runtime.characterId,
        userId: runtime.userId,
        opts: storeOpts,
      })
    ) {
      pendingReflection = false;
      pendingReflectionAt = '';
      turnsSinceReflection = 0;
    }

    turnsSinceReflection += 1;

    const suggestTurns = Number(settings.reflectionSuggestTurns) || 0;
    if (suggestTurns > 0 && turnsSinceReflection >= suggestTurns) {
      if (!pendingReflection) {
        pendingReflection = true;
        pendingReflectionAt = nowIso;
      } else if (!pendingReflectionAt) {
        pendingReflectionAt = nowIso;
      }
    }

    writeRuntime(
      convId,
      {
        ...runtime,
        ...completion,
        conversationId: convId,
        turnsSinceReflection,
        pendingReflection,
        pendingReflectionAt,
        updatedAt: nowIso,
      },
      storeOpts,
    );

    return {};
  } catch {
    // Fail-Open invariant
    return {};
  }
}

async function readStdinUtf8() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    const entryReal = fs.realpathSync(path.resolve(process.argv[1]));
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
    return entryReal === selfReal;
  } catch {
    try {
      return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
    } catch {
      return false;
    }
  }
}

async function main() {
  try {
    const raw = (await readStdinUtf8()).trim();
    if (raw) runStopHook(JSON.parse(raw));
  } catch {
    // Fail open on malformed input.
  }
  process.stdout.on('error', () => { process.exitCode = 0; });
  process.stdout.write('{}\n');
}

if (isDirectExecution()) {
  main();
}
