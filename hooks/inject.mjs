import {
  compileAnchorPrompt,
  compileBadgeMarkdown,
  compileClearPrompt,
  compileFlashbackPrompt,
  compileFullPrompt,
  compileReunionPrompt,
} from '../core/compiler.mjs';
import { coerceDate, runJsonHookCli } from '../core/hook-io.mjs';
import {
  detectCompactMarker,
  detectSubagent,
  parseProtobufFields,
  readConversationDbSignals,
  scanTranscriptForCheckpoint,
  verifyFullInjectionInTranscript,
} from '../core/host-signals.mjs';
import {
  buildMemorySnapshot,
  findMemoryFlashback,
  isPendingReflectionEffective,
} from '../core/memory.mjs';
import { normalizeWorkspacePath, resolveConversationDbPath } from '../core/paths.mjs';
import { resolveEffectiveConfig, withMemoryHash } from '../core/resolver.mjs';
import {
  pruneRuntimeFiles,
  readBindings,
  readRuntime,
  readSettings,
  writeRuntime,
} from '../core/store.mjs';
import { evaluateReunion } from '../core/temporal.mjs';

export {
  detectCompactMarker,
  detectSubagent,
  parseProtobufFields,
  verifyFullInjectionInTranscript,
};

const DEFAULT_MAX_RUNTIME_FILES = 200;
const MAX_DROP_RETRIES = 1;

/**
 * Phase 2 Soul Memory provider wired by default (`core/memory.mjs`).
 */
const builtInMemoryHook = {
  getSnapshot({ resolved, settings, storeOpts }) {
    const snap = buildMemorySnapshot({ resolved, settings, opts: storeOpts });
    return {
      memorySnapshotHash: snap.memorySnapshotHash,
      memoryBlock: snap.memoryBlock,
      memoryIncluded: Boolean(snap.memoryBlock),
      includedIds: snap.includedIds,
    };
  },
  findFlashback({ resolved, settings, runtime, lastUserInput, alreadyLoadedIds, storeOpts }) {
    return findMemoryFlashback({
      resolved,
      settings,
      runtime,
      lastUserInput,
      alreadyLoadedIds,
      opts: storeOpts,
    });
  },
};

let defaultMemoryHook = builtInMemoryHook;

/**
 * Register (or clear) the default Phase 2 memory hook provider.
 *
 * @param {object | null} hook
 */
export function registerMemoryHook(hook) {
  defaultMemoryHook = hook && typeof hook === 'object' ? hook : null;
}

function resolveConvId(payload, env) {
  return String(payload?.conversationId || env?.ANTIGRAVITY_CONVERSATION_ID || '').trim();
}

function resolveDbPath(convId, payload, options, env) {
  if (typeof options?.dbPath === 'string' && options.dbPath.trim()) {
    return options.dbPath.trim();
  }
  return resolveConversationDbPath(convId, payload, env);
}

/**
 * SPIKE Contract Lock L4:
 * Build the `PreInvocation` stdout response object.
 * Defaults to `'native_collapsible'` (omits `metadata` to avoid Antigravity 2.36.0
 * `ScrubInternalFields` map-value panic); includes `metadata.user_markdown` ONLY
 * when `chatBadgeStyle === 'inline_badge'`.
 *
 * @param {{ systemMessage?: string, badgeMarkdown?: string, chatBadgeStyle?: string }} [params]
 * @returns {object}
 */
export function buildHookOutput({
  systemMessage = '',
  badgeMarkdown = '',
  chatBadgeStyle = 'native_collapsible',
} = {}) {
  if (typeof systemMessage !== 'string' || !systemMessage.trim()) {
    return {};
  }
  const msgObj = {
    systemMessage,
  };
  if (chatBadgeStyle === 'inline_badge' && typeof badgeMarkdown === 'string' && badgeMarkdown.trim()) {
    msgObj.metadata = {
      user_markdown: badgeMarkdown,
    };
  }
  return {
    injectSteps: [
      {
        systemMessage: msgObj,
      },
    ],
  };
}

function parseOptionalNumber(val) {
  if (val === undefined || val === null || val === '') return Number.NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : Number.NaN;
}

function dedupeIds(existing, incoming) {
  const seen = new Set(Array.isArray(existing) ? existing.map(String).filter(Boolean) : []);
  const out = [...seen];
  if (Array.isArray(incoming)) {
    for (const raw of incoming) {
      const id = String(raw || '').trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

/**
 * Core PreInvocation Hook state machine (Fail-Open, Single-Writer on runtime/<convId>.json).
 *
 * @param {object} payload - PreInvocation JSON payload
 * @param {{
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   now?: Date | string | number,
 *   dbPath?: string,
 *   maxRuntimeFiles?: number,
 *   memoryHook?: { getSnapshot?: Function, findFlashback?: Function } | null,
 * }} [options]
 * @returns {object}
 */
export function runPreInvocation(payload, options = {}) {
  try {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return {};
    }

    const env = options?.env ?? process.env;
    const storeOpts = options?.dataDir !== undefined ? { dataDir: options.dataDir, env } : { env };
    const convId = resolveConvId(payload, env);
    if (!convId) {
      return {};
    }

    const maxRuntimeFiles =
      Number.isInteger(options?.maxRuntimeFiles) && options.maxRuntimeFiles >= 0
        ? options.maxRuntimeFiles
        : DEFAULT_MAX_RUNTIME_FILES;
    const nowDate = coerceDate(options?.now);
    const nowIso = nowDate.toISOString();

    const invNumRaw = parseOptionalNumber(payload.invocationNum);
    const isNewUserTurn = Number.isNaN(invNumRaw) ? true : invNumRaw === 0;
    const invocationNum = Number.isNaN(invNumRaw) ? 0 : invNumRaw;
    const initialNumSteps = parseOptionalNumber(payload.initialNumSteps);
    const lastUserInput = typeof payload.lastUserInput === 'string' ? payload.lastUserInput : '';

    // Strictly read-only on settings.json & bindings.json (Single-Writer invariant).
    const settings = readSettings(storeOpts);
    const bindings = readBindings(storeOpts);
    const lang = settings.language || 'zh-CN';

    const dbPath = resolveDbPath(convId, payload, options, env);

    // Subagent Guard (Lock L6) — single read-only SQLite open fetches both subagent & compact signals.
    let isSubagent = false;
    let sqliteCompactMarker = '';
    let dbInspectedForCompact = false;

    if (typeof payload.isSubagent === 'boolean') {
      isSubagent = payload.isSubagent;
    } else {
      const dbSignals = readConversationDbSignals(dbPath, { readSubagent: true, readCompact: true });
      isSubagent = dbSignals.isSubagent;
      sqliteCompactMarker = dbSignals.compactMarker;
      dbInspectedForCompact = true;
    }

    const hasExplicitConvBinding = Boolean(
      bindings.conversations &&
      Object.prototype.hasOwnProperty.call(bindings.conversations, convId) &&
      bindings.conversations[convId] &&
      typeof bindings.conversations[convId] === 'object',
    );

    if (isSubagent && settings.applyToSubagents === false && !hasExplicitConvBinding) {
      return {};
    }

    const runtime = readRuntime(convId, storeOpts);
    const firstWorkspacePath = Array.isArray(payload.workspacePaths) ? payload.workspacePaths[0] : '';
    const workspacePath = normalizeWorkspacePath(
      payload.cwd || firstWorkspacePath || runtime.workspacePath || '',
    );

    let resolved = resolveEffectiveConfig({
      conversationId: convId,
      workspacePath,
      bindings,
      settings,
      opts: storeOpts,
    });

    // Phase 2 memory snapshot + hash binding
    const memoryHook = options?.memoryHook !== undefined ? options.memoryHook : defaultMemoryHook;
    let memoryBlock = '';
    let memoryIncluded = false;
    let snapshotIncludedIds = [];
    if (
      resolved.active &&
      settings.memoryEnabled !== false &&
      memoryHook &&
      typeof memoryHook.getSnapshot === 'function'
    ) {
      try {
        const snap = memoryHook.getSnapshot({ resolved, settings, runtime, storeOpts });
        if (snap && typeof snap === 'object') {
          if (typeof snap.memoryBlock === 'string' && snap.memoryBlock.trim()) {
            memoryBlock = snap.memoryBlock;
            memoryIncluded = snap.memoryIncluded !== undefined ? Boolean(snap.memoryIncluded) : true;
          } else if (typeof snap.memoryIncluded === 'boolean') {
            memoryIncluded = snap.memoryIncluded;
          }
          if (Array.isArray(snap.includedIds)) {
            snapshotIncludedIds = snap.includedIds.map(String).filter(Boolean);
          }
          if (typeof snap.memorySnapshotHash === 'string' && snap.memorySnapshotHash) {
            resolved = withMemoryHash(resolved, snap.memorySnapshotHash);
          }
        }
      } catch {
        // Fail-open: memory snapshot errors must not block persona injection
      }
    }

    // Dual /compact detection (Lock L2)
    if (!dbInspectedForCompact) {
      sqliteCompactMarker = readConversationDbSignals(dbPath, {
        readSubagent: false,
        readCompact: true,
      }).compactMarker;
    }
    const compactMarker = sqliteCompactMarker || scanTranscriptForCheckpoint(payload.transcriptPath);
    const effectiveCompactMarker = compactMarker || runtime.lastCompactMarker || '';
    const compacted =
      Boolean(compactMarker && runtime.lastCompactMarker !== compactMarker && runtime.hash !== '') ||
      (Number.isFinite(initialNumSteps) && runtime.lastStepCount > 0 && initialNumSteps < runtime.lastStepCount);

    const nextStepCount = Number.isFinite(initialNumSteps) ? initialNumSteps : runtime.lastStepCount;
    const nextUserTurnCount = isNewUserTurn ? runtime.userTurnCount + 1 : runtime.userTurnCount;
    const nextLastUserInput = lastUserInput || runtime.lastUserInput;
    const pairChanged =
      resolved.characterId !== runtime.characterId || resolved.userId !== runtime.userId;

    // Single-writer reflection ack reset
    const reflectionCleared = Boolean(
      runtime.pendingReflection &&
      !isPendingReflectionEffective({
        runtime,
        bindings,
        characterId: resolved.characterId ?? runtime.characterId,
        userId: resolved.userId ?? runtime.userId,
        opts: storeOpts,
      }),
    );
    const reflectionFields = reflectionCleared
      ? {
          pendingReflection: false,
          pendingReflectionAt: '',
          turnsSinceReflection: 0,
        }
      : {
          pendingReflection: runtime.pendingReflection,
          pendingReflectionAt: runtime.pendingReflectionAt || '',
          turnsSinceReflection: runtime.turnsSinceReflection,
        };

    const writeAndPrune = (nextState) => {
      writeRuntime(convId, nextState, storeOpts);
      pruneRuntimeFiles(storeOpts, maxRuntimeFiles);
    };

    const emitFull = (reason, resetFlashed, { forceSafeBadge = false } = {}) => {
      const prompt = compileFullPrompt(resolved, {
        now: nowDate,
        lastInteractionAt: runtime.lastInteractionAt,
        temporalAwareness: settings.temporalAwareness,
        reunionGapMinutes: settings.reunionGapMinutes,
        memoryBlock,
      });
      const badge = compileBadgeMarkdown({
        type: 'full',
        resolved,
        reason,
        extra: { memoryIncluded },
        lang,
      });
      writeAndPrune({
        ...runtime,
        ...reflectionFields,
        conversationId: convId,
        workspacePath,
        hash: resolved.hash,
        active: true,
        characterId: resolved.characterId,
        userId: resolved.userId,
        mode: resolved.mode,
        lastStepCount: nextStepCount,
        lastInvocationNum: invocationNum,
        userTurnCount: nextUserTurnCount,
        turnsSinceAnchor: 0,
        lastReanchorToken: resolved.reanchorToken,
        lastInteractionAt: nowIso,
        lastCompactMarker: effectiveCompactMarker,
        lastUserInput: nextLastUserInput,
        lastFullInjectStep: Number.isFinite(initialNumSteps) ? initialNumSteps : -1,
        lastFullInjectVerified: false,
        dropRetryCount: reason === 'retry' ? runtime.dropRetryCount + 1 : 0,
        flashedMemoryIds: resetFlashed ? [] : runtime.flashedMemoryIds,
        updatedAt: nowIso,
      });
      return buildHookOutput({
        systemMessage: prompt,
        badgeMarkdown: badge,
        chatBadgeStyle: forceSafeBadge ? 'native_collapsible' : settings.chatBadgeStyle,
      });
    };

    const emitClear = () => {
      const prompt = compileClearPrompt(runtime);
      const badge = compileBadgeMarkdown({
        type: 'clear',
        resolved,
        reason: resolved.paused ? 'paused' : 'default',
        lang,
      });
      writeAndPrune({
        ...runtime,
        ...reflectionFields,
        conversationId: convId,
        workspacePath,
        hash: '',
        active: false,
        characterId: null,
        userId: null,
        mode: 'companion',
        lastStepCount: nextStepCount,
        lastInvocationNum: invocationNum,
        userTurnCount: nextUserTurnCount,
        turnsSinceAnchor: 0,
        lastReanchorToken: resolved.reanchorToken,
        lastInteractionAt: nowIso,
        lastCompactMarker: effectiveCompactMarker,
        lastUserInput: nextLastUserInput,
        lastFullInjectStep: -1,
        lastFullInjectVerified: false,
        dropRetryCount: 0,
        flashedMemoryIds: [],
        updatedAt: nowIso,
      });
      return buildHookOutput({
        systemMessage: prompt,
        badgeMarkdown: badge,
        chatBadgeStyle: settings.chatBadgeStyle,
      });
    };

    // P1: Force Reanchor / Compaction Recovery
    const forceReanchor = resolved.reanchorToken > runtime.lastReanchorToken;
    const compactRecover = compacted && settings.reinjectOnCompact;
    if (forceReanchor || compactRecover) {
      if (resolved.active) {
        const reason = forceReanchor ? 'reanchor' : 'compact';
        return emitFull(reason, compactRecover || pairChanged);
      }
      if (runtime.active) {
        return emitClear();
      }
      if (
        runtime.updatedAt !== null &&
        (resolved.reanchorToken !== runtime.lastReanchorToken ||
          effectiveCompactMarker !== runtime.lastCompactMarker)
      ) {
        writeAndPrune({
          ...runtime,
          conversationId: convId,
          workspacePath,
          lastStepCount: nextStepCount,
          lastInvocationNum: invocationNum,
          lastReanchorToken: resolved.reanchorToken,
          lastCompactMarker: effectiveCompactMarker,
          updatedAt: nowIso,
        });
      }
      return {};
    }

    // P2: Fingerprint Changed
    if (resolved.hash !== runtime.hash) {
      if (resolved.active) {
        const reason = runtime.active ? 'switch' : 'init';
        return emitFull(reason, pairChanged);
      }
      if (runtime.active) {
        return emitClear();
      }
      return {};
    }

    // P3: Steady State (resolved.hash === runtime.hash)
    // Lock L1: Same-turn tool loop MUST return {} with ZERO disk write.
    if (!isNewUserTurn) {
      return {};
    }

    if (!resolved.active) {
      return {};
    }

    // Bounded silent-drop recovery: verify the last full injection actually landed in transcript.
    let nextLastFullInjectVerified = runtime.lastFullInjectVerified;
    if (!runtime.lastFullInjectVerified && runtime.dropRetryCount < MAX_DROP_RETRIES) {
      const verifyStatus = verifyFullInjectionInTranscript(
        payload.transcriptPath,
        runtime.lastFullInjectStep,
      );
      if (verifyStatus === 'found') {
        nextLastFullInjectVerified = true;
      } else if (verifyStatus === 'missing') {
        return emitFull('retry', false, { forceSafeBadge: true });
      }
    }

    const nextTurnsSinceAnchor = runtime.turnsSinceAnchor + 1;
    const anchorTriggered =
      settings.periodicAnchorTurns > 0 && nextTurnsSinceAnchor >= settings.periodicAnchorTurns;

    const reunionInfo = settings.temporalAwareness
      ? evaluateReunion({
          now: nowDate,
          lastInteractionAt: runtime.lastInteractionAt,
          reunionGapMinutes: settings.reunionGapMinutes,
        })
      : { isReunion: false, gapMinutes: 0, crossedDay: false, gapLabel: '' };

    const reunionWhisper = reunionInfo.isReunion
      ? compileReunionPrompt({
          now: nowDate,
          lastInteractionAt: runtime.lastInteractionAt,
          reunionGapMinutes: settings.reunionGapMinutes,
        })
      : '';

    // Phase 2 steady-state memory flashback (guarded by Lock L11 & snapshot/flashed dedupe)
    let flashbackText = '';
    let flashbackIds = [];
    let flashbackCount = 0;
    const isFreshUserInput = Boolean(lastUserInput && lastUserInput !== runtime.lastUserInput);
    if (
      settings.memoryEnabled &&
      settings.memoryFlashbackEnabled &&
      isFreshUserInput &&
      memoryHook &&
      typeof memoryHook.findFlashback === 'function'
    ) {
      try {
        const fb = memoryHook.findFlashback({
          resolved,
          settings,
          runtime,
          lastUserInput,
          alreadyLoadedIds: snapshotIncludedIds,
          storeOpts,
        });
        if (fb && typeof fb === 'object' && typeof fb.text === 'string' && fb.text.trim()) {
          flashbackText = compileFlashbackPrompt(fb.text, { resolved });
          flashbackIds = Array.isArray(fb.ids) ? fb.ids.map(String).filter(Boolean) : [];
          flashbackCount =
            Number.isInteger(fb.count) && fb.count > 0 ? fb.count : flashbackIds.length;
        }
      } catch {
        // Fail-open on flashback errors
      }
    }

    let prompt = '';
    let badge = '';
    let finalTurnsSinceAnchor = nextTurnsSinceAnchor;

    if (anchorTriggered) {
      prompt = compileAnchorPrompt(resolved, { reunionWhisper });
      if (flashbackText) {
        prompt = `${prompt}\n${flashbackText}`;
      }
      badge = compileBadgeMarkdown({
        type: 'anchor',
        resolved,
        extra: { withReunion: Boolean(reunionWhisper) },
        lang,
      });
      finalTurnsSinceAnchor = 0;
    } else if (reunionWhisper) {
      prompt = flashbackText ? `${reunionWhisper}\n${flashbackText}` : reunionWhisper;
      badge = compileBadgeMarkdown({
        type: 'reunion',
        resolved,
        extra: { gapLabel: reunionInfo.gapLabel },
        lang,
      });
    } else if (flashbackText) {
      prompt = flashbackText;
      badge = compileBadgeMarkdown({
        type: 'flashback',
        resolved,
        extra: { count: flashbackCount },
        lang,
      });
    }

    const nextFlashedMemoryIds =
      flashbackIds.length > 0
        ? dedupeIds(runtime.flashedMemoryIds, flashbackIds)
        : runtime.flashedMemoryIds;

    writeRuntime(
      convId,
      {
        ...runtime,
        ...reflectionFields,
        conversationId: convId,
        workspacePath,
        hash: resolved.hash,
        active: true,
        characterId: resolved.characterId,
        userId: resolved.userId,
        mode: resolved.mode,
        lastStepCount: nextStepCount,
        lastInvocationNum: invocationNum,
        userTurnCount: nextUserTurnCount,
        turnsSinceAnchor: finalTurnsSinceAnchor,
        lastReanchorToken: resolved.reanchorToken,
        lastInteractionAt: nowIso,
        lastCompactMarker: effectiveCompactMarker,
        lastUserInput: nextLastUserInput,
        lastFullInjectVerified: nextLastFullInjectVerified,
        flashedMemoryIds: nextFlashedMemoryIds,
        updatedAt: nowIso,
      },
      storeOpts,
    );

    if (!prompt) {
      return {};
    }

    return buildHookOutput({
      systemMessage: prompt,
      badgeMarkdown: badge,
      chatBadgeStyle: settings.chatBadgeStyle,
    });
  } catch {
    // Fail-Open invariant
    return {};
  }
}

runJsonHookCli(runPreInvocation, import.meta.url);
