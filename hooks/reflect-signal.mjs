import { coerceDate, runJsonHookCli } from '../core/hook-io.mjs';
import { isPendingReflectionEffective } from '../core/memory.mjs';
import {
  readBindings,
  readRuntime,
  readSettings,
  writeRuntime,
} from '../core/store.mjs';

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

    // Lock L11 guard: act only on clean turn completion without continuation.
    if (payload.terminationReason !== 'NO_TOOL_CALL' || Boolean(payload.continuationActive)) {
      return {};
    }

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

    const bindings = readBindings(storeOpts);
    const nowIso = coerceDate(options?.now).toISOString();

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
        bindings,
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

runJsonHookCli(runStopHook, import.meta.url);
