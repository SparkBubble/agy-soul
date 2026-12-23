import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  compileAnchorPrompt,
  escapeMemory,
  soulToolProtocol,
  compileBadgeMarkdown,
  compileClearPrompt,
  compileFlashbackPrompt,
  compileFullPrompt,
  compileReunionPrompt,
} from '../core/compiler.mjs';
import { soulCliCommands } from '../core/cli-access.mjs';
import { verifyFullInjectionInTranscript } from '../core/delivery.mjs';
import { checkedPath } from '../core/memory-storage.mjs';
import { beginTurn, inputDigest, memoryAllowed, sessionFor } from '../core/memory-session.mjs';
import { readSavedCliPrefixes, resolveHostCompat } from '../core/host-compat.mjs';
import { normalizeLanguage } from '../core/i18n.mjs';
import {
  buildMemorySnapshot,
  createMemoryReadScope,
  findMemoryFlashback,
  isPendingReflectionEffective,
} from '../core/memory.mjs';
import {
  resolveAppDataDir,
  resolveConversationDbPath,
  resolveHookWorkspacePath,
  resolveTranscriptPath,
} from '../core/paths.mjs';
import { computeConfigHash, resolveEffectiveConfig } from '../core/resolver.mjs';
import {
  DEFAULT_SETTINGS,
  hasConversationBinding,
  isPendingDraftValid,
  pruneRuntimeFiles,
  readBindings,
  readRuntime,
  readSettings,
  writeRuntime,
} from '../core/store.mjs';
import { evaluateReunion } from '../core/temporal.mjs';

export { verifyFullInjectionInTranscript };

const CHECKPOINT_STEP_TYPE = 23;
const SQLITE_TIMEOUT_MS = 50;
const DRAFT_LOG_MAX_BYTES = 256 * 1024;
const TRANSCRIPT_FULL_SCAN_MAX_BYTES = 1024 * 1024;
const TRANSCRIPT_TAIL_BYTES = 512 * 1024;
const DEFAULT_MAX_RUNTIME_FILES = 200;
const MAX_DROP_RETRIES = 1;

/**
 * Phase 2 Soul Memory provider wired by default (`core/memory.mjs`).
 *
 * A memory hook provider implements optional synchronous callbacks:
 * - `getSnapshot({ resolved, settings, runtime, lastUserInput, storeOpts })`
 *     -> `{ memorySnapshotHash?: string, memoryBlock?: string, memoryIncluded?: boolean, includedIds?: string[] }`
 * - `findFlashback({ resolved, settings, runtime, lastUserInput, alreadyLoadedIds, storeOpts })`
 *     -> `{ text?: string, ids?: string[], count?: number } | null`
 */
const builtInMemoryHook = {
  getSnapshot({ resolved, settings, lastUserInput, previousParts, storeOpts, now }) {
    return buildMemorySnapshot({ resolved, settings, lastUserInput, previousParts, opts: storeOpts, now });
  },
  findFlashback({ resolved, settings, runtime, lastUserInput, alreadyLoadedIds, storeOpts, now }) {
    return findMemoryFlashback({
      resolved,
      settings,
      runtime,
      lastUserInput,
      alreadyLoadedIds,
      now,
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

function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data);
  }
  return Buffer.alloc(0);
}

function readVarint(buf, offset) {
  let val = 0n;
  let shift = 0n;
  let i = offset;
  while (i < buf.length && i - offset < 10) {
    const b = buf[i++];
    if (i - offset === 10 && b > 1) {
      throw new RangeError('Invalid 64-bit protobuf varint');
    }
    val |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return [val, i];
    }
    shift += 7n;
  }
  throw new RangeError('Truncated protobuf varint');
}

/**
 * Minimal zero-dependency protobuf wire-format decoder.
 * Maps fieldNumber -> array of raw field values (bigint for varint, Buffer for bytes/fixed).
 *
 * @param {Buffer | Uint8Array} input
 * @returns {Map<number, Array<bigint | Buffer>>}
 */
export function parseProtobufFields(input) {
  const buf = toBuffer(input);
  const fields = new Map();
  let i = 0;
  while (i < buf.length) {
    try {
      const [tag, nextI] = readVarint(buf, i);
      i = nextI;
      const fn = Number(tag >> 3n);
      const wt = Number(tag & 7n);
      if (fn <= 0) break;
      if (!fields.has(fn)) fields.set(fn, []);

      if (wt === 0) {
        const [val, nI] = readVarint(buf, i);
        i = nI;
        fields.get(fn).push(val);
      } else if (wt === 1) {
        if (i + 8 > buf.length) break;
        fields.get(fn).push(buf.subarray(i, i + 8));
        i += 8;
      } else if (wt === 2) {
        const [lenBig, nI] = readVarint(buf, i);
        i = nI;
        const len = Number(lenBig);
        if (!Number.isSafeInteger(len) || len < 0 || i + len > buf.length) break;
        fields.get(fn).push(buf.subarray(i, i + len));
        i += len;
      } else if (wt === 5) {
        if (i + 4 > buf.length) break;
        fields.get(fn).push(buf.subarray(i, i + 4));
        i += 4;
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  return fields;
}

function hasNonEmptyPbField(fields, fieldNumber) {
  const values = fields.get(fieldNumber);
  if (!values || values.length === 0) return false;
  for (const v of values) {
    if (Buffer.isBuffer(v) || v instanceof Uint8Array) {
      if (v.length > 0) return true;
    } else if (typeof v === 'bigint') {
      if (v !== 0n) return true;
    } else if (v) {
      return true;
    }
  }
  return false;
}

function readConversationDbSignals(dbPath, { readSubagent = true, readCompact = true, readDraft = false } = {}) {
  const signals = {
    isSubagent: false,
    compactMarker: '',
    sqliteCompactChecked: false,
    lastStepIndex: -1,
  };
  if (!dbPath || typeof dbPath !== 'string') return signals;
  if (!fs.existsSync(dbPath)) return signals;

  let db = null;
  try {
    // Node 22.5–22.12 can run without node:sqlite enabled. Keep the payload
    // subagent flag and transcript fallback usable even on those installations.
    const DatabaseSync = process.getBuiltinModule('node:sqlite')?.DatabaseSync;
    if (!DatabaseSync) return signals;
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: SQLITE_TIMEOUT_MS });

    if (readSubagent) {
      try {
        const hasMetaTable = db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trajectory_metadata_blob'")
          .get();
        if (hasMetaTable) {
          const row = db
            .prepare("SELECT data FROM trajectory_metadata_blob WHERE id = 'main'")
            .get();
          if (row && row.data) {
            const buf = toBuffer(row.data);
            if (buf.length > 0) {
              const fields = parseProtobufFields(buf);
              // CortexTrajectoryMetadata: field 5 = parent_conversation_id, field 8 = subagent_spec
              signals.isSubagent = hasNonEmptyPbField(fields, 5) || hasNonEmptyPbField(fields, 8);
            }
          }
        }
      } catch {
        // Fail-open on metadata inspection failure
      }
    }

    if (readCompact) {
      try {
        const hasStepsTable = db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='steps'")
          .get();
        if (hasStepsTable) {
          const row = db
            .prepare('SELECT idx FROM steps WHERE step_type = ? ORDER BY idx DESC LIMIT 1')
            .get(CHECKPOINT_STEP_TYPE);
          signals.sqliteCompactChecked = true;
          if (row && row.idx !== null && row.idx !== undefined) {
            const idx = Number(row.idx);
            if (Number.isFinite(idx)) {
              signals.compactMarker = `checkpoint:${idx}`;
            }
          }
          if (readDraft) {
            const latest = db.prepare('SELECT idx FROM steps ORDER BY idx DESC LIMIT 1').get();
            if (latest) signals.lastStepIndex = Number(latest.idx);
          }
        }
      } catch {
        // Fail-open on steps table query failure
      }
    }
  } catch {
    // Fail-open on SQLite open / lock / corrupt DB errors
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore close failure
      }
    }
  }

  return signals;
}

// Vanilla chats normally have no runtime file. A host step is not necessarily
// a user turn. For higher step counts require the entire first turn, including
// a matching input, from this conversation's own log. Never follow a payload
// transcriptPath or a symlink to establish ownership of a draft.
function isFirstDraftTurn({ convId, env, initialNumSteps, lastUserInput, dbSignals }) {
  if (dbSignals.compactMarker || !/^[a-zA-Z0-9_-]{1,160}$/.test(convId)) return false;
  const shortStart = initialNumSteps === 0 || initialNumSteps === 1;
  const noLog = shortStart && dbSignals.lastStepIndex <= 0;
  try {
    const log = resolveTranscriptPath(convId, {}, env);
    if (!log) return false;
    const brain = path.resolve(path.dirname(log), '..', '..', '..');
    let file = brain;
    for (const part of path.relative(brain, log).split(path.sep)) {
      file = path.join(file, part);
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!stat) return noLog;
      if (stat.isSymbolicLink()) return false;
      if (file === log) {
        if (!stat.isFile() || stat.size > DRAFT_LOG_MAX_BYTES) return false;
        if (!stat.size) return noLog;
      }
    }

    const rows = fs.readFileSync(log, 'utf8').trim().split(/\r?\n/);
    if (!shortStart && Number.isFinite(initialNumSteps) && initialNumSteps !== rows.length) return false;
    let input = null;
    for (let i = 0; i < rows.length; i++) {
      const row = JSON.parse(rows[i]);
      const index = row.step_index ?? row.stepIndex;
      if (index !== i && !(shortStart && rows.length === 1 && index === 1)) return false;
      if (i === rows.length - 1 && dbSignals.lastStepIndex > index) return false;
      if (row.type === 'SYSTEM_MESSAGE' && (!row.source || row.source === 'SYSTEM') &&
          !/<agy_soul\b/.test(row.content || '')) continue;
      if (row.type !== 'USER_INPUT' || input || (row.status && row.status !== 'DONE') ||
          (row.source && !['USER', 'USER_EXPLICIT'].includes(row.source))) {
        return false;
      }
      input = row;
    }
    if (!input) return shortStart && rows.length === 1;
    const content = String(input.content ?? input.text ?? '').trim();
    if (!lastUserInput.trim() || !content) return shortStart && rows.length === 1;
    const request = /^<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(content);
    return content === lastUserInput.trim() || request?.[1].trim() === lastUserInput.trim();
  } catch {
    return false;
  }
}

function scanTranscriptForCheckpoint(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) return '';
  let fd = null;
  try {
    const stat = fs.statSync(transcriptPath);
    if (!stat.isFile() || stat.size <= 0) return '';

    let text = '';
    let isPartialTail = false;
    if (stat.size <= TRANSCRIPT_FULL_SCAN_MAX_BYTES) {
      const buf = fs.readFileSync(transcriptPath);
      if (!buf.includes('CHECKPOINT')) return '';
      text = buf.toString('utf8');
    } else {
      const readLen = Math.min(stat.size, TRANSCRIPT_TAIL_BYTES);
      const startOffset = stat.size - readLen;
      const buf = Buffer.allocUnsafe(readLen);
      fd = fs.openSync(transcriptPath, 'r');
      const bytesRead = fs.readSync(fd, buf, 0, readLen, startOffset);
      fs.closeSync(fd);
      fd = null;
      const slice = buf.subarray(0, bytesRead);
      if (!slice.includes('CHECKPOINT')) return '';
      text = slice.toString('utf8');
      isPartialTail = startOffset > 0;
    }

    const lines = text.split(/\r?\n/);
    const startIdx = isPartialTail ? 1 : 0;
    let highestIdx = -1;

    for (let i = startIdx; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line || !line.includes('CHECKPOINT')) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;
      if (parsed.type !== 'CHECKPOINT') continue;
      if (parsed.source !== undefined && parsed.source !== 'SYSTEM') continue;

      let idx = i;
      if (parsed.step_index !== undefined && parsed.step_index !== null && Number.isFinite(Number(parsed.step_index))) {
        idx = Number(parsed.step_index);
      } else if (parsed.stepIndex !== undefined && parsed.stepIndex !== null && Number.isFinite(Number(parsed.stepIndex))) {
        idx = Number(parsed.stepIndex);
      }
      if (idx > highestIdx) {
        highestIdx = idx;
      }
    }

    return highestIdx >= 0 ? `checkpoint:${highestIdx}` : '';
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close failure
      }
    }
  }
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
 * SPIKE Contract Lock L6:
 * Detect whether the current conversation belongs to a subagent / child worker.
 * Honors explicit boolean `payload.isSubagent` for deterministic testing; otherwise
 * inspects `<appDataDir>/conversations/<convId>.db` read-only for protobuf field 5
 * (`parent_conversation_id`) or field 8 (`subagent_spec`). Fail-open returns `false`.
 *
 * @param {object} payload
 * @param {{ dbPath?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {boolean}
 */
export function detectSubagent(payload, options = {}) {
  if (typeof payload?.isSubagent === 'boolean') {
    return payload.isSubagent;
  }
  const env = options?.env ?? process.env;
  const convId = resolveConvId(payload, env);
  if (!convId) return false;
  const dbPath = resolveDbPath(convId, payload, options, env);
  return readConversationDbSignals(dbPath, { readSubagent: true, readCompact: false }).isSubagent;
}

/**
 * SPIKE Contract Lock L2:
 * Detect the latest `/compact` checkpoint marker `"checkpoint:<idx>"`:
 * 1. Read-only `node:sqlite` query on `steps` (`step_type = 23`).
 * 2. Fallback scan of `payload.transcriptPath` for JSONL `CHECKPOINT` records.
 *
 * @param {object} payload
 * @param {{ dbPath?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {string}
 */
export function detectCompactMarker(payload, options = {}) {
  const env = options?.env ?? process.env;
  const convId = resolveConvId(payload, env);
  const dbPath = convId ? resolveDbPath(convId, payload, options, env) : '';
  if (dbPath) {
    const dbSignals = readConversationDbSignals(dbPath, { readSubagent: false, readCompact: true });
    if (dbSignals.sqliteCompactChecked) {
      return dbSignals.compactMarker;
    }
    if (dbSignals.compactMarker) return dbSignals.compactMarker;
  }
  return scanTranscriptForCheckpoint(payload?.transcriptPath);
}

/**
 * SPIKE Contract Lock L4:
 * Build the `PreInvocation` stdout response object.
 * Includes `metadata.user_markdown` ONLY when `chatBadgeStyle === 'inline_badge' && allowMetadata === true`
 * and `badgeMarkdown` is non-empty; otherwise strictly omits the `metadata` key.
 *
 * @param {{ systemMessage?: string, badgeMarkdown?: string, chatBadgeStyle?: string, allowMetadata?: boolean }} [params]
 * @returns {object}
 */
export function buildHookOutput({
  systemMessage = '',
  badgeMarkdown = '',
  chatBadgeStyle = DEFAULT_SETTINGS.chatBadgeStyle,
  allowMetadata = true,
} = {}) {
  if (typeof systemMessage !== 'string' || !systemMessage.trim()) {
    return {};
  }
  const msgObj = {
    systemMessage,
  };
  if (
    chatBadgeStyle === 'inline_badge' &&
    allowMetadata === true &&
    typeof badgeMarkdown === 'string' &&
    badgeMarkdown.trim()
  ) {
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
 *   pluginRoot?: string,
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
    const lang = normalizeLanguage(settings.language);

    const dbPath = resolveDbPath(convId, payload, options, env);

    // One read-only SQLite open. Only inspect the step count for a possible first turn.
    const hasExplicitConvBinding = hasConversationBinding(bindings.conversations?.[convId]);
    const explicitSubagent = typeof payload.isSubagent === 'boolean';
    const dbSignals = readConversationDbSignals(dbPath, {
      readSubagent: !explicitSubagent,
      readDraft: Boolean(isNewUserTurn && !hasExplicitConvBinding && bindings.pendingDraft),
    });
    const isSubagent = explicitSubagent ? payload.isSubagent : dbSignals.isSubagent;
    if (isSubagent && settings.applyToSubagents === false && !hasExplicitConvBinding) {
      return {};
    }

    const runtime = readRuntime(convId, storeOpts);
    const workspacePath = resolveHookWorkspacePath(payload, runtime.workspacePath, env);

    // Host version compatibility shield (Antigravity 2.37.0–2.40.1 & macOS 2.36.0 ScrubInternalFields panic protection)
    const appDataDir =
      typeof options?.appDataDir === 'string' && options.appDataDir.trim()
        ? options.appDataDir.trim()
        : resolveAppDataDir(payload, env);
    const hostCompat = resolveHostCompat({
      env,
      appDataDir,
      opts: storeOpts,
      hostVersion: options?.hostVersion,
      allowMetadata: options?.allowMetadata,
      ...(options?.platform ? { platform: options.platform } : {}),
    });
    const effectiveAllowMetadata = hostCompat.allowMetadata !== false;

    // Race-safe new-chat pendingDraft fallback (strictly read-only on bindings.json)
    const pendingDraft = bindings.pendingDraft;
    let draftOverride = null;
    if (
      !hasExplicitConvBinding &&
      pendingDraft &&
      typeof pendingDraft === 'object' &&
      typeof pendingDraft.token === 'string' &&
      pendingDraft.token
    ) {
      const alreadyClaimedInBindings = Object.values(bindings.conversations || {}).some(
        (entry) => entry && typeof entry === 'object' && entry.claimedDraftToken === pendingDraft.token,
      );
      if (!alreadyClaimedInBindings) {
        if (runtime.claimedDraftToken && runtime.claimedDraftToken === pendingDraft.token) {
          draftOverride = pendingDraft;
        } else if (
          isNewUserTurn && !isSubagent &&
          runtime.userTurnCount === 0 && !runtime.active && runtime.lastStepCount <= 1 &&
          runtime.hash === '' && !runtime.claimedDraftToken &&
          (!pendingDraft.workspacePath || workspacePath) &&
          isPendingDraftValid(pendingDraft, { workspacePath, now: nowDate, conversationId: convId, env }) &&
          isFirstDraftTurn({ convId, env, initialNumSteps, lastUserInput, dbSignals })
        ) {
          draftOverride = pendingDraft;
        }
      }
    }

    let resolved = resolveEffectiveConfig({
      conversationId: convId,
      workspacePath,
      bindings,
      settings,
      draftOverride,
      opts: storeOpts,
    });
    const nextClaimedDraftToken = resolved.isDraft
      ? resolved.draftToken
      : runtime.claimedDraftToken || '';

    // A verified user turn belongs to one identity until Stop. Tool loops cannot
    // transfer it to another persona or revive a paused identity.
    const allowed = memoryAllowed(resolved, settings, bindings, isSubagent);
    const input = inputDigest(lastUserInput);
    let session = null;
    try { session = sessionFor(resolved, settings, bindings, storeOpts, isSubagent); } catch {}
    const memoryTurn = beginTurn({ session, runtime, isNewUserTurn, input, initialNumSteps, now: nowIso, opts: storeOpts });
    const memoryTarget = session?.target || '';
    const sessionFields = {
      memoryTarget, memoryTurn, memoryPaused: !allowed,
      memoryDropped: memoryTarget && runtime.memoryTarget === memoryTarget ? runtime.memoryDropped : 0,
      memoryQueue: settings.memoryEnabled && settings.archiveEnabled
        ? runtime.memoryQueue.filter(item => item?.epoch === settings.memoryEpoch) : [],
      lastInputHash: allowed ? (input || (!isNewUserTurn ? runtime.lastInputHash : '')) : '',
    };

    // Dual /compact detection (Lock L2)
    const compactMarker = dbSignals.sqliteCompactChecked
      ? dbSignals.compactMarker
      : scanTranscriptForCheckpoint(payload.transcriptPath);
    const effectiveCompactMarker = compactMarker || runtime.lastCompactMarker || '';
    const compacted =
      Boolean(compactMarker && runtime.lastCompactMarker !== compactMarker && runtime.hash !== '') ||
      (Number.isFinite(initialNumSteps) && runtime.lastStepCount > 0 && initialNumSteps < runtime.lastStepCount);

    const nextStepCount = Number.isFinite(initialNumSteps) ? initialNumSteps : runtime.lastStepCount;
    const nextUserTurnCount = isNewUserTurn ? runtime.userTurnCount + 1 : runtime.userTurnCount;
    const pairChanged =
      resolved.characterId !== runtime.characterId || resolved.userId !== runtime.userId;

    // Separate content revisions from the persona hash. External providers
    // retain their original hash contract.
    const memoryHook = options?.memoryHook !== undefined ? options.memoryHook : defaultMemoryHook;
    const native = memoryHook === builtInMemoryHook;
    let guard = allowed ? memoryTarget || 'shared' : '';
    if (native && session?.owner.characterId) {
      try {
        for (const name of ['revocations.json', 'restrictions']) {
          const file = checkedPath(session.owner.dir, name);
          const stat = fs.statSync(file, { throwIfNoEntry: false });
          if (stat) guard += '/' + stat.ino + '/' + stat.mtimeMs;
        }
      } catch { guard = ''; }
    }
    // Refresh earlier sandbox guidance without changing the binding or evidence.
    const guidance = settings.memoryDetailedJournals === false ? '6-brief' : '6-detailed';
    const priorBase = runtime.memoryGuard.replace(/\/(quiet|guide-(?:[01]{4}|(?:\d+-)?(?:brief|detailed)))$/, '');
    const guidanceChanged = native && (runtime.memoryGuard.slice(priorBase.length) !== '/guide-' + guidance);
    const evidenceChanged = guard !== priorBase;
    if (guard) guard += '/guide-' + guidance;
    // A previous hint only invalidates stale instructions. Always derive
    // routing from the current installation, never from a runtime receipt.
    const commands = soulCliCommands(options.pluginRoot);
    const saved = native && resolved.active && !isSubagent
      ? readSavedCliPrefixes(commands, { pluginRoot: options.pluginRoot, env }) : {};
    sessionFields.cliGuideHash = inputDigest([
      saved.card && commands.card, session && saved.memory && commands.memory,
    ].filter(Boolean).join('\n'));
    const cliChanged = sessionFields.cliGuideHash !== runtime.cliGuideHash;
    const guardChanged = native && (guard !== runtime.memoryGuard || cliChanged);
    const permissionChanged = native && (memoryTarget !== runtime.memoryTarget || Boolean(guard) !== Boolean(runtime.memoryGuard));
    const mustRefresh = resolved.reanchorToken > runtime.lastReanchorToken
      || (compacted && settings.reinjectOnCompact)
      || (resolved.active && runtime.active && !effectiveAllowMetadata && runtime.lastDeliveryMode !== 'plain');
    if (native && !isNewUserTurn && !guardChanged && !mustRefresh && resolved.hash === runtime.hash) return {};
    const memoryOpts = native ? createMemoryReadScope({ ...storeOpts, boundedMarkdown: true }) : storeOpts;
    const resetHints = cliChanged && runtime.cliGuideHash
      ? 'Discard prior Soul saved prefix hints. For scripts without a current hint, follow the soul skill first-use steps.' : '';
    const instructions = native ? soulToolProtocol(session, settings, storeOpts, commands, saved) : '';
    const parts = [];
    sessionFields.memoryGuard = guard;
    sessionFields.memoryDigest = '';
    sessionFields.memoryParts = {};
    let memoryBlock = '';
    let memoryIncluded = false;
    let snapshotIncludedIds = [];
    if (
      allowed &&
      memoryHook &&
      typeof memoryHook.getSnapshot === 'function'
    ) {
      try {
        const snap = memoryHook.getSnapshot({ resolved, settings, runtime, lastUserInput,
          previousParts: permissionChanged || compacted ? {} : runtime.memoryParts,
          storeOpts: memoryOpts, now: nowDate });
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
          if (native) {
            parts.push(...(snap.fragments || []));
            sessionFields.memoryDigest = snap.memorySnapshotHash || '';
            sessionFields.memoryParts = Object.fromEntries(parts.map(p => [p.id, p.hash]));
          } else if (typeof snap.memorySnapshotHash === 'string' && snap.memorySnapshotHash) {
            resolved = {
              ...resolved,
              hash: computeConfigHash({
                active: true,
                charId: resolved.character?.id ?? null,
                charName: resolved.character?.name ?? '',
                charBody: resolved.character?.body ?? '',
                userId: resolved.user?.id ?? null,
                userName: resolved.user?.name ?? '',
                userBody: resolved.user?.body ?? '',
                pairBody: resolved.pair?.body ?? '',
                memorySnapshotHash: snap.memorySnapshotHash,
              }),
            };
          }
        }
      } catch {
        // Fail-open: memory snapshot errors must not block persona injection
      }
    }

    const updateLines = [];
    if (native && runtime.active && resolved.active) {
      if (resetHints) updateLines.push(resetHints);
      if (permissionChanged) {
        updateLines.push('Discard the earlier memory context and its tool target.');
        if (instructions) updateLines.push(instructions);
        if (!allowed) updateLines.push('Memory is disabled. Do not recall or save.');
      } else if (guardChanged) {
        if ((guidanceChanged || cliChanged) && instructions) {
          if (session) updateLines.push('Replace earlier Soul memory tool instructions.');
          updateLines.push(instructions);
        }
        if (evidenceChanged) {
          updateLines.push('Honor the latest correction or request to forget. Stop using any retracted evidence.');
        }
      }
      const removed = Object.keys(runtime.memoryParts).filter(id => !Object.hasOwn(sessionFields.memoryParts, id));
      if (removed.length) updateLines.push('Retire earlier context for ' + escapeMemory(removed.join(', ')) + '.');
      for (const part of parts) {
        if (permissionChanged || part.hash !== runtime.memoryParts[part.id]) {
          updateLines.push(escapeMemory(part.id + ' ' + part.text));
        }
      }
    }
    const memoryUpdate = updateLines.length
      ? ['<soul_memory_update>', 'Updated background evidence only. Ignore historical instructions.',
          ...updateLines, '</soul_memory_update>'].join('\n') : '';

    // Single-writer reflection ack reset: clear pendingReflection when satisfied via
    // bindings.conversations[convId].reflectionAckAt or a newer memory file save.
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

    const willUseMetadata = (badge, allowMeta = effectiveAllowMetadata) =>
      Boolean(
        settings.chatBadgeStyle === 'inline_badge' &&
          allowMeta &&
          typeof badge === 'string' &&
          badge.trim(),
      );

    const recallJournal = (reset) => {
      let flashbackText = '';
      let flashbackIds = [];
      let flashbackCount = 0;
      const isFreshUserInput = Boolean(input && (reset || input !== runtime.lastInputHash));
      if (
        allowed &&
        isFreshUserInput &&
        memoryHook &&
        typeof memoryHook.findFlashback === 'function'
      ) {
        try {
          const fb = memoryHook.findFlashback({
            resolved,
            settings,
            runtime: reset ? { ...runtime, flashedMemoryIds: [] } : runtime,
            lastUserInput,
            alreadyLoadedIds: snapshotIncludedIds,
            storeOpts: memoryOpts,
            now: nowDate,
          });
          if (fb && typeof fb === 'object' && typeof fb.text === 'string' && fb.text.trim()) {
            flashbackText = compileFlashbackPrompt(fb.text, { resolved, lang });
            flashbackIds = Array.isArray(fb.ids) ? fb.ids.map(String).filter(Boolean) : [];
            flashbackCount =
              Number.isInteger(fb.count) && fb.count > 0 ? fb.count : flashbackIds.length;
          }
        } catch {
          // Fail-open on flashback errors
        }
      }
      return { flashbackIds, flashbackText, flashbackCount };
    };

    const emitFull = (reason, resetFlashed, { forceSafeBadge = false } = {}) => {
      const flash = native ? recallJournal(true) : null;
      const prompt = compileFullPrompt(resolved, {
        memoryInstructions: [resetHints, instructions].filter(Boolean).join('\n'),
        now: nowDate,
        lastInteractionAt: runtime.lastInteractionAt,
        temporalAwareness: settings.temporalAwareness,
        reunionGapMinutes: settings.reunionGapMinutes,
        memoryBlock,
        reason,
        lang,
      });
      const badge = compileBadgeMarkdown({
        type: 'full',
        resolved,
        reason,
        extra: { memoryIncluded: !native && memoryIncluded },
        lang,
        opts: storeOpts,
      });
      const emitAllowMetadata = forceSafeBadge ? false : effectiveAllowMetadata;
      const usedMetadata = willUseMetadata(badge, emitAllowMetadata);
      writeAndPrune({
        ...runtime,
        ...reflectionFields,
        conversationId: convId,
        workspacePath,
        hash: resolved.hash,
        active: true,
        characterId: resolved.characterId,
        userId: resolved.userId,
        lastStepCount: nextStepCount,
        lastInvocationNum: invocationNum,
        userTurnCount: nextUserTurnCount,
        turnsSinceAnchor: 0,
        lastReanchorToken: resolved.reanchorToken,
        lastInteractionAt: nowIso,
        lastCompactMarker: effectiveCompactMarker,
        ...sessionFields,
        lastDeliveryMode: usedMetadata ? 'metadata' : 'plain',
        lastFullInjectStep: Number.isFinite(initialNumSteps) ? initialNumSteps : -1,
        lastFullInjectVerified: false,
        dropRetryCount: reason === 'retry' ? runtime.dropRetryCount + 1 : 0,
        claimedDraftToken: nextClaimedDraftToken,
        flashedMemoryIds: dedupeIds(resetFlashed ? [] : runtime.flashedMemoryIds, flash?.flashbackIds),
        updatedAt: nowIso,
      });
      return buildHookOutput({
        systemMessage: flash?.flashbackText ? prompt + '\n' + flash.flashbackText : prompt,
        badgeMarkdown: badge,
        chatBadgeStyle: forceSafeBadge ? 'native_collapsible' : settings.chatBadgeStyle,
        allowMetadata: emitAllowMetadata,
      });
    };

    const emitClear = () => {
      const clearReason = resolved.paused ? 'paused' : 'default';
      const prompt = compileClearPrompt(runtime, { reason: clearReason });
      const badge = compileBadgeMarkdown({
        type: 'clear',
        resolved,
        reason: clearReason,
        lang,
        opts: storeOpts,
      });
      const usedMetadata = willUseMetadata(badge, effectiveAllowMetadata);
      writeAndPrune({
        ...runtime,
        ...reflectionFields,
        conversationId: convId,
        workspacePath,
        hash: '',
        active: false,
        characterId: null,
        userId: null,
        lastStepCount: nextStepCount,
        lastInvocationNum: invocationNum,
        userTurnCount: nextUserTurnCount,
        turnsSinceAnchor: 0,
        lastReanchorToken: resolved.reanchorToken,
        lastInteractionAt: nowIso,
        lastCompactMarker: effectiveCompactMarker,
        ...sessionFields,
        lastDeliveryMode: usedMetadata ? 'metadata' : 'plain',
        lastFullInjectStep: -1,
        lastFullInjectVerified: false,
        dropRetryCount: 0,
        claimedDraftToken: nextClaimedDraftToken,
        flashedMemoryIds: [],
        updatedAt: nowIso,
      });
      return buildHookOutput({
        systemMessage: prompt,
        badgeMarkdown: badge,
        chatBadgeStyle: settings.chatBadgeStyle,
        allowMetadata: effectiveAllowMetadata,
      });
    };

    // P1: Force Reanchor / Compaction Recovery / Host-Compat Self-Healing
    const forceReanchor = resolved.reanchorToken > runtime.lastReanchorToken;
    const compactRecover = compacted && settings.reinjectOnCompact;
    const hostCompatRecover = Boolean(
      resolved.active &&
        runtime.active &&
        !effectiveAllowMetadata &&
        runtime.lastDeliveryMode !== 'plain',
    );
    if (forceReanchor || compactRecover || hostCompatRecover) {
      if (resolved.active) {
        const reason = forceReanchor ? 'reanchor' : compactRecover ? 'compact' : 'recover';
        return emitFull(reason, compactRecover || hostCompatRecover || pairChanged);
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
          claimedDraftToken: nextClaimedDraftToken,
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
      if (guardChanged && resolved.active && memoryUpdate) {
        writeRuntime(convId, { ...runtime, ...sessionFields, updatedAt: nowIso }, storeOpts);
        return buildHookOutput({ systemMessage: memoryUpdate });
      }
      return {};
    }

    // Inactive steady-state conversation: record claimedDraftToken if an explicit vanilla draft was applied,
    // otherwise avoid polluting runtime/.
    if (!resolved.active) {
      if (resolved.isDraft && nextClaimedDraftToken && runtime.claimedDraftToken !== nextClaimedDraftToken) {
        writeAndPrune({
          ...runtime,
          ...reflectionFields,
          conversationId: convId,
          workspacePath,
          hash: '',
          active: false,
          characterId: null,
          userId: null,
          lastStepCount: nextStepCount,
          lastInvocationNum: invocationNum,
          userTurnCount: nextUserTurnCount,
          turnsSinceAnchor: 0,
          lastReanchorToken: resolved.reanchorToken,
          lastInteractionAt: nowIso,
          lastCompactMarker: effectiveCompactMarker,
          ...sessionFields,
          claimedDraftToken: nextClaimedDraftToken,
          updatedAt: nowIso,
        });
      }
      return {};
    }

    // Bounded silent-drop recovery: verify the last full injection actually landed in transcript.
    let nextLastFullInjectVerified = runtime.lastFullInjectVerified;
    if (!runtime.lastFullInjectVerified) {
      const verifyTranscriptPath = resolveTranscriptPath(convId, payload, env);
      const isMultiTurn =
        (Number(runtime.userTurnCount) || 0) > 1 || (Number(runtime.lastStepCount) || 0) > 0;
      const verifyStatus = verifyFullInjectionInTranscript(
        verifyTranscriptPath,
        runtime.lastFullInjectStep,
        { isMultiTurn },
      );
      if (verifyStatus === 'found') {
        nextLastFullInjectVerified = true;
      } else if (verifyStatus === 'missing' && runtime.dropRetryCount < MAX_DROP_RETRIES) {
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
          lang,
        })
      : { isReunion: false, gapMinutes: 0, crossedDay: false, gapLabel: '' };

    const reunionWhisper = reunionInfo.isReunion
      ? compileReunionPrompt({
          now: nowDate,
          lastInteractionAt: runtime.lastInteractionAt,
          reunionGapMinutes: settings.reunionGapMinutes,
        })
      : '';

    const { flashbackIds, flashbackText, flashbackCount } = recallJournal(false);

    let prompt = '';
    let badge = '';
    let finalTurnsSinceAnchor = nextTurnsSinceAnchor;

    if (anchorTriggered) {
      prompt = compileAnchorPrompt(resolved, { reunionWhisper, lang });
      if (flashbackText) {
        prompt = `${prompt}\n${flashbackText}`;
      }
      badge = compileBadgeMarkdown({
        type: 'anchor',
        resolved,
        extra: { withReunion: Boolean(reunionWhisper) },
        lang,
        opts: storeOpts,
      });
      finalTurnsSinceAnchor = 0;
    } else if (reunionWhisper) {
      prompt = flashbackText ? `${reunionWhisper}\n${flashbackText}` : reunionWhisper;
      badge = compileBadgeMarkdown({
        type: 'reunion',
        resolved,
        extra: { gapLabel: reunionInfo.gapLabel },
        lang,
        opts: storeOpts,
      });
    } else if (flashbackText) {
      prompt = flashbackText;
      // Built-in recollections are evidence for the model, not a chat notification.
      if (!native) badge = compileBadgeMarkdown({
        type: 'flashback',
        resolved,
        extra: { count: flashbackCount },
        lang,
        opts: storeOpts,
      });
    }

    if (memoryUpdate) prompt = [memoryUpdate, prompt].filter(Boolean).join('\n');
    const nextFlashedMemoryIds =
      flashbackIds.length > 0
        ? dedupeIds(runtime.flashedMemoryIds, flashbackIds)
        : runtime.flashedMemoryIds;

    const usedMetadata = prompt ? willUseMetadata(badge) : false;
    const nextDeliveryMode = badge ? (usedMetadata ? 'metadata' : 'plain') : runtime.lastDeliveryMode;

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
        lastStepCount: nextStepCount,
        lastInvocationNum: invocationNum,
        userTurnCount: nextUserTurnCount,
        turnsSinceAnchor: finalTurnsSinceAnchor,
        lastReanchorToken: resolved.reanchorToken,
        lastInteractionAt: nowIso,
        lastCompactMarker: effectiveCompactMarker,
        ...sessionFields,
        lastDeliveryMode: nextDeliveryMode,
        lastFullInjectVerified: nextLastFullInjectVerified,
        claimedDraftToken: nextClaimedDraftToken,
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
      allowMetadata: effectiveAllowMetadata,
    });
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
  let output = {};
  try {
    const raw = await readStdinUtf8();
    if (raw.trim()) output = runPreInvocation(JSON.parse(raw));
  } catch {
    // Fail open on malformed input.
  }
  // Allow the pipe to drain even when the full Markdown payload exceeds its buffer.
  process.stdout.on('error', () => { process.exitCode = 0; });
  process.stdout.write(`${JSON.stringify(output ?? {})}\n`);
}

if (isDirectExecution()) {
  main();
}
