import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolveConversationDbPath } from './paths.mjs';

const CHECKPOINT_STEP_TYPE = 23;
const SQLITE_TIMEOUT_MS = 50;
const TRANSCRIPT_FULL_SCAN_MAX_BYTES = 1024 * 1024;
const TRANSCRIPT_TAIL_BYTES = 512 * 1024;
const SOUL_TAG_REGEX = /<agy_soul[\s>]/;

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

function parseOptionalNumber(val) {
  if (val === undefined || val === null || val === '') return Number.NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : Number.NaN;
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
 * Query Antigravity's read-only conversation SQLite DB for subagent metadata and compaction checkpoints.
 *
 * @param {string} dbPath
 * @param {{ readSubagent?: boolean, readCompact?: boolean }} [opts]
 * @returns {{ isSubagent: boolean, compactMarker: string }}
 */
export function readConversationDbSignals(dbPath, { readSubagent = true, readCompact = true } = {}) {
  const signals = {
    isSubagent: false,
    compactMarker: '',
  };
  if (!dbPath || typeof dbPath !== 'string') return signals;
  if (!fs.existsSync(dbPath)) return signals;

  let db = null;
  try {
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
          if (row && row.idx !== null && row.idx !== undefined) {
            const idx = Number(row.idx);
            if (Number.isFinite(idx)) {
              signals.compactMarker = `checkpoint:${idx}`;
            }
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

/**
 * Read a bounded tail (or full file if <= 1MB) of a JSONL transcript safely.
 *
 * @param {string} transcriptPath
 * @returns {{ buf: Buffer, isPartialTail: boolean } | null}
 */
export function readTranscriptWindow(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) return null;
  let fd = null;
  try {
    const stat = fs.statSync(transcriptPath);
    if (!stat.isFile() || stat.size <= 0) return null;

    if (stat.size <= TRANSCRIPT_FULL_SCAN_MAX_BYTES) {
      return {
        buf: fs.readFileSync(transcriptPath),
        isPartialTail: false,
      };
    }

    const readLen = Math.min(stat.size, TRANSCRIPT_TAIL_BYTES);
    const startOffset = stat.size - readLen;
    const buf = Buffer.allocUnsafe(readLen);
    fd = fs.openSync(transcriptPath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, readLen, startOffset);
    fs.closeSync(fd);
    fd = null;
    return {
      buf: buf.subarray(0, bytesRead),
      isPartialTail: startOffset > 0,
    };
  } catch {
    return null;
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

/**
 * Scan a JSONL transcript file for the highest SYSTEM CHECKPOINT marker.
 *
 * @param {string} transcriptPath
 * @returns {string}
 */
export function scanTranscriptForCheckpoint(transcriptPath) {
  try {
    const win = readTranscriptWindow(transcriptPath);
    if (!win || !win.buf.includes('CHECKPOINT')) return '';

    const text = win.buf.toString('utf8');
    const lines = text.split(/\r?\n/);
    const startIdx = win.isPartialTail ? 1 : 0;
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
  }
}

/**
 * Verify whether an injected `<agy_soul` `SYSTEM_MESSAGE` landed in the transcript at or after
 * `minStepIndex`. Returns `'found'`, `'missing'`, or `'unknown'` (fail-open when transcript is
 * absent, empty, unflushed, or truncated before `minStepIndex`).
 *
 * @param {string} transcriptPath
 * @param {number} [minStepIndex=0]
 * @returns {'found' | 'missing' | 'unknown'}
 */
export function verifyFullInjectionInTranscript(transcriptPath, minStepIndex = 0) {
  try {
    const win = readTranscriptWindow(transcriptPath);
    if (!win) return 'unknown';

    const minNum = parseOptionalNumber(minStepIndex);
    const effectiveMinStep = !Number.isNaN(minNum) && minNum >= 0 ? minNum : 0;

    const text = win.buf.toString('utf8');
    const lines = text.split(/\r?\n/);
    const startIdx = win.isPartialTail ? 1 : 0;

    let parsedSteps = 0;
    let minObservedStep = Infinity;
    let maxObservedStep = -1;

    for (let i = startIdx; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line || !line.trim()) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;

      const rawStep = parsed.step_index !== undefined ? parsed.step_index : parsed.stepIndex;
      const stepIdx = parseOptionalNumber(rawStep);
      if (Number.isNaN(stepIdx)) continue;

      parsedSteps += 1;
      if (stepIdx < minObservedStep) minObservedStep = stepIdx;
      if (stepIdx > maxObservedStep) maxObservedStep = stepIdx;

      if (
        stepIdx >= effectiveMinStep &&
        parsed.type === 'SYSTEM_MESSAGE' &&
        typeof parsed.content === 'string' &&
        SOUL_TAG_REGEX.test(parsed.content)
      ) {
        return 'found';
      }
    }

    if (
      parsedSteps === 0 ||
      maxObservedStep < effectiveMinStep ||
      (win.isPartialTail && minObservedStep > effectiveMinStep)
    ) {
      return 'unknown';
    }

    return 'missing';
  } catch {
    return 'unknown';
  }
}

/**
 * SPIKE Contract Lock L6:
 * Detect whether the current conversation belongs to a subagent / child worker.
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
 * Detect the latest `/compact` checkpoint marker `"checkpoint:<idx>"`.
 *
 * @param {object} payload
 * @param {{ dbPath?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {string}
 */
export function detectCompactMarker(payload, options = {}) {
  const env = options?.env ?? process.env;
  const convId = resolveConvId(payload, env);
  const dbPath = convId ? resolveDbPath(convId, payload, options, env) : '';
  const sqliteMarker = dbPath
    ? readConversationDbSignals(dbPath, { readSubagent: false, readCompact: true }).compactMarker
    : '';
  if (sqliteMarker) return sqliteMarker;
  return scanTranscriptForCheckpoint(payload?.transcriptPath);
}

/**
 * Compute the ground-truth delivery status comparing desired resolved config,
 * persisted hook runtime state, and the conversation transcript log.
 *
 * @param {{ resolved?: object | null, runtime?: object | null, transcriptPath?: string }} [params]
 * @returns {{ state: string, tone: 'ok' | 'pending' | 'error' | 'muted', shortLabel: string, label: string, detail: string, stepIndex: number }}
 */
export function computeDeliveryStatus({ resolved = null, runtime = null, transcriptPath = '' } = {}) {
  const resActive = Boolean(resolved?.active);
  const rtActive = Boolean(runtime?.active);
  const stepIndex = Number.isInteger(runtime?.lastFullInjectStep) ? runtime.lastFullInjectStep : -1;

  if (!resActive && !rtActive) {
    return {
      state: 'inactive',
      tone: 'muted',
      shortLabel: '原版',
      label: '原版 · 零注入',
      detail: resolved?.paused ? '当前对话已暂停扮演（OOC）' : '未绑定人格卡，原生零注入模式',
      stepIndex: -1,
    };
  }

  if (!resActive && rtActive) {
    return {
      state: 'pending_clear',
      tone: 'pending',
      shortLabel: '待解除',
      label: '待解除 · 下条消息回归原版',
      detail: '配置已变更，发送下一条消息时将退出扮演并恢复原版助手',
      stepIndex,
    };
  }

  if (resActive && !resolved?.conversationId) {
    return {
      state: 'pending_inject',
      tone: 'pending',
      shortLabel: '已就绪',
      label: '已就绪 · 新对话首轮生效',
      detail: '已保存默认装配，打开或新建对话发送消息时将自动注入',
      stepIndex: -1,
    };
  }

  const reanchorPending = (resolved?.reanchorToken || 0) > (runtime?.lastReanchorToken || 0);
  if (resActive && (!rtActive || resolved.hash !== runtime?.hash || reanchorPending)) {
    return {
      state: 'pending_inject',
      tone: 'pending',
      shortLabel: '待注入',
      label: '待注入 · 下条消息生效',
      detail: rtActive
        ? '卡片或模式已变更，发送下一条消息时将重注完整灵魂包'
        : '已选中人格卡，发送下一条消息时将自动注入模型上下文',
      stepIndex,
    };
  }

  const verifyStatus = runtime?.lastFullInjectVerified
    ? 'found'
    : verifyFullInjectionInTranscript(transcriptPath, stepIndex);

  if (verifyStatus === 'found') {
    const turnCount = runtime?.userTurnCount || 1;
    return {
      state: 'verified',
      tone: 'ok',
      shortLabel: '已注入',
      label: '已注入 · 已核验',
      detail:
        stepIndex >= 0
          ? `已在第 ${stepIndex} 步确认写入对话上下文（第 ${turnCount} 轮）`
          : '已在对话记录中确认人格注入生效',
      stepIndex,
    };
  }

  if (verifyStatus === 'missing') {
    const retries = Number(runtime?.dropRetryCount) || 0;
    return {
      state: 'drop_detected',
      tone: 'error',
      shortLabel: '未落盘',
      label: retries >= 1 ? '未检测到注入 · 请检查设置' : '未检测到注入 · 下轮自动重试',
      detail:
        'Hook 已执行但对话记录中未找到 <agy_soul> 系统消息，可能被宿主丢弃；请确认徽章样式为「原生折叠块」或点击「巩固灵魂」',
      stepIndex,
    };
  }

  return {
    state: 'injected_unverified',
    tone: 'ok',
    shortLabel: '已写入',
    label: '已注入 · 待核验',
    detail: 'Hook 已输出灵魂包，等待对话记录落盘后完成核验',
    stepIndex,
  };
}
