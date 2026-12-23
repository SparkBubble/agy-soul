import fs from 'node:fs';
import { DEFAULT_LANGUAGE, normalizeLanguage, t } from './i18n.mjs';

const TRANSCRIPT_FULL_SCAN_MAX_BYTES = 2 * 1024 * 1024;
const TRANSCRIPT_TAIL_BYTES = 256 * 1024;
const SOUL_TAG_REGEX = /<agy_soul[\s>]/;

function parseOptionalNumber(val) {
  if (val === undefined || val === null || val === '') return Number.NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * Bounded fail-open reader for JSONL transcript files (`<= 2 MiB` full or `256 KiB` tail).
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
 * Verify whether an injected `<agy_soul` `SYSTEM_MESSAGE` landed in the transcript at or after
 * `minStepIndex`. Returns `'found'`, `'missing'`, or `'unknown'` (fail-open when transcript is
 * absent, empty, unflushed, truncated before `minStepIndex`, or when `minStepIndex < 0` on a
 * multi-turn session where scanning from step 0 could falsely match an earlier turn).
 *
 * @param {string} transcriptPath
 * @param {number} [minStepIndex=0]
 * @param {{ isMultiTurn?: boolean }} [opts]
 * @returns {'found' | 'missing' | 'unknown'}
 */
export function verifyFullInjectionInTranscript(transcriptPath, minStepIndex = 0, opts = {}) {
  try {
    const minNum = parseOptionalNumber(minStepIndex);
    const isUnknownStep = Number.isNaN(minNum) || minNum < 0;
    if (isUnknownStep && opts?.isMultiTurn) {
      return 'unknown';
    }

    const win = readTranscriptWindow(transcriptPath);
    if (!win) return 'unknown';

    const effectiveMinStep = isUnknownStep ? 0 : minNum;

    const text = win.buf.toString('utf8').replace(/^\uFEFF/, '');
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
 * Compute ground-truth persona injection delivery status by comparing desired resolved config,
 * persisted hook runtime state, and the conversation transcript log.
 *
 * @param {{ resolved?: object | null, runtime?: object | null, transcriptPath?: string, lang?: string }} [params]
 * @returns {{ state: string, tone: 'ok' | 'pending' | 'error' | 'muted', shortLabel: string, label: string, detail: string, stepIndex: number }}
 */
export function computeDeliveryStatus({
  resolved = null,
  runtime = null,
  transcriptPath = '',
  lang = DEFAULT_LANGUAGE,
} = {}) {
  const effectiveLang = normalizeLanguage(lang);
  const resActive = Boolean(resolved?.active);
  const rtActive = Boolean(runtime?.active);
  const stepIndex = Number.isInteger(runtime?.lastFullInjectStep) ? runtime.lastFullInjectStep : -1;

  if (!resActive && !rtActive) {
    return {
      state: 'inactive',
      tone: 'muted',
      shortLabel: t('delivery.inactive.short', {}, effectiveLang),
      label: t('delivery.inactive.label', {}, effectiveLang),
      detail: resolved?.paused
        ? t('delivery.inactive.detailPaused', {}, effectiveLang)
        : t('delivery.inactive.detailVanilla', {}, effectiveLang),
      stepIndex: -1,
    };
  }

  if (!resActive && rtActive) {
    return {
      state: 'pending_clear',
      tone: 'pending',
      shortLabel: t('delivery.pendingClear.short', {}, effectiveLang),
      label: t('delivery.pendingClear.label', {}, effectiveLang),
      detail: t('delivery.pendingClear.detail', {}, effectiveLang),
      stepIndex,
    };
  }

  if (resActive && (!resolved?.conversationId || resolved?.isDraft)) {
    return {
      state: 'pending_inject',
      tone: 'pending',
      shortLabel: t('delivery.draftReady.short', {}, effectiveLang),
      label: t('delivery.draftReady.label', {}, effectiveLang),
      detail: t('delivery.draftReady.detail', {}, effectiveLang),
      stepIndex: -1,
    };
  }

  const reanchorPending = (resolved?.reanchorToken || 0) > (runtime?.lastReanchorToken || 0);
  if (resActive && (!rtActive || resolved.hash !== runtime?.hash || reanchorPending)) {
    const detail = !rtActive ? 'delivery.pendingInject.detailInit'
      : resolved.hash !== runtime.hash ? 'delivery.pendingInject.detailSwitch'
      : 'delivery.pendingInject.detailReanchor';
    return {
      state: 'pending_inject',
      tone: 'pending',
      shortLabel: t('delivery.pendingInject.short', {}, effectiveLang),
      label: t('delivery.pendingInject.label', {}, effectiveLang),
      detail: t(detail, {}, effectiveLang),
      stepIndex,
    };
  }

  const isMultiTurn =
    (Number(runtime?.userTurnCount) || 0) > 1 || (Number(runtime?.lastStepCount) || 0) > 0;
  const verifyStatus = runtime?.lastFullInjectVerified
    ? 'found'
    : verifyFullInjectionInTranscript(transcriptPath, stepIndex, { isMultiTurn });

  if (verifyStatus === 'found') {
    const turnCount = runtime?.userTurnCount || 1;
    return {
      state: 'verified',
      tone: 'ok',
      shortLabel: t('delivery.verified.short', {}, effectiveLang),
      label: t('delivery.verified.label', {}, effectiveLang),
      detail:
        stepIndex >= 0
          ? t('delivery.verified.detailStep', { step: stepIndex, turns: turnCount }, effectiveLang)
          : t('delivery.verified.detailTranscript', {}, effectiveLang),
      stepIndex,
    };
  }

  if (verifyStatus === 'missing') {
    const retries = Number(runtime?.dropRetryCount) || 0;
    return {
      state: 'drop_detected',
      tone: 'error',
      shortLabel: t('delivery.dropped.short', {}, effectiveLang),
      label:
        retries >= 1
          ? t('delivery.dropped.labelExhausted', {}, effectiveLang)
          : t('delivery.dropped.labelRetrying', {}, effectiveLang),
      detail: t('delivery.dropped.detail', {}, effectiveLang),
      stepIndex,
    };
  }

  return {
    state: 'injected_unverified',
    tone: 'ok',
    shortLabel: t('delivery.unverified.short', {}, effectiveLang),
    label: t('delivery.unverified.label', {}, effectiveLang),
    detail: t('delivery.unverified.detail', {}, effectiveLang),
    stepIndex,
  };
}
