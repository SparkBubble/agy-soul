import fs from 'node:fs';
import { boundaryTag, inputDigest, transcriptFile } from './memory-session.mjs';
import { digest } from './memory-storage.mjs';

// Only accept complete, positively identified visible messages. The host log can
// contain private reasoning, command results, hidden reminders and injected text.
const INTERNAL = /<\/?(?:additional_metadata|system_message|system_reminder|user_request|user_settings|think(?:ing)?|tool_call|tool_output|agy_soul(?:_\w+)?|soul_protocol|soul_memory|conversation_summary|hidden_context)\b/i;
const MAX_LOG_WINDOW = 2 * 1024 * 1024;
const MAX_TURN_BYTES = 512 * 1024;

export function redactSecrets(text) {
  return text
    .replace(/-----BEGIN [^-]{0,50}PRIVATE KEY-----[\s\S]*?(?:-----END [^-]{0,50}PRIVATE KEY-----|$)/gi, '[redacted]')
    .replace(/\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-|AKIA|AIza)[a-z0-9_-]{16,}\b/gi, '[redacted]')
    .replace(/\b(Bearer\s+)[^\s,;"']{8,}/gi, '$1[redacted]')
    .replace(/(\b(?:api[_-]?key|password|access[_-]?token|secret[_-]?key|authorization)\b["']?\s*[:=]\s*["']?)[^\s"';,]{6,}/gi, '$1[redacted]');
}

function visible(row) {
  const user = row.type === 'USER_INPUT';
  if (!user && row.type !== 'PLANNER_RESPONSE') return '';
  if (row.status !== 'DONE' || row.source !== (user ? 'USER_EXPLICIT' : 'MODEL')
    || typeof row.content !== 'string' || row.hidden || row.is_internal || row.is_summary
    || row.tool_calls?.length || row.tool_call || row.visibility === 'HIDDEN') return '';
  let text = row.content.trim();
  if (user && text.includes('<USER_REQUEST>')) {
    const split = text.split('<USER_REQUEST>');
    if (split.length !== 2) return '';
    const parts = split[1].split('</USER_REQUEST>');
    if (parts.length !== 2) return '';
    text = parts[0].trim();
  }
  return INTERNAL.test(text) ? '' : text;
}

function readWindow(file, turn) {
  const { start, end } = turn;
  if (!Number.isSafeInteger(start?.size) || !Number.isSafeInteger(end?.size)
    || start.size < 0 || end.size < start.size || end.size - start.size > MAX_LOG_WINDOW) return null;
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size < end.size || boundaryTag(fd, end.size) !== end.tag
      || (start.size && boundaryTag(fd, start.size) !== start.tag)) return null;
    const pos = Math.max(0, start.size - MAX_TURN_BYTES);
    // A log flush may trail Stop. The next user row is still a hard boundary.
    const len = Math.min(stat.size, end.size + MAX_TURN_BYTES) - pos;
    const bytes = Buffer.alloc(len);
    if (fs.readSync(fd, bytes, 0, len, pos) !== len) return null;
    const lines = bytes.toString('utf8').split('\n');
    if (pos) lines.shift();
    const rows = [];
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      try {
        const row = JSON.parse(lines[i]);
        if (!Number.isSafeInteger(row.step_index) || !row.type) return null;
        rows.push(row);
      } catch {
        if (i < lines.length - 1) return null;
      }
    }
    return rows;
  } finally {
    fs.closeSync(fd);
  }
}

export function extractVisibleTurn(conversationId, turn, opts = {}) {
  const file = transcriptFile(conversationId, opts, turn.file);
  if (!file || !fs.existsSync(file)) return null;
  const rows = readWindow(file, turn);
  if (!rows) return null;
  // Depending on host build the just-appended USER_INPUT may or may not be
  // included in initialNumSteps. A repeated sentence alone is never proof.
  const matches = rows.filter(row => row.type === 'USER_INPUT'
    && (row.step_index === turn.step || row.step_index === turn.step - 1)
    && inputDigest(visible(row)) === turn.input);
  if (matches.length !== 1) return null;
  const request = matches[0];
  const at = Date.parse(request.created_at);
  if (Number.isFinite(at) && (at < Date.parse(turn.startedAt) - 120_000 || at > Date.parse(turn.closedAt) + 5_000)) return null;
  let last = request.step_index;
  let reply = null;
  for (let i = rows.indexOf(request) + 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.type === 'USER_INPUT') break;
    if (row.step_index <= last || row.status === 'CLEARED') return null;
    last = row.step_index;
    if (row.type === 'PLANNER_RESPONSE') reply = row;
  }
  const user = visible(request);
  const assistant = reply && visible(reply);
  if (!user || !assistant || Buffer.byteLength(user) + Buffer.byteLength(assistant) > MAX_TURN_BYTES) return null;
  const replyTime = Date.parse(reply.created_at);
  if (Number.isFinite(replyTime) && (replyTime > Date.parse(turn.closedAt) + 5_000 || replyTime < at)) return null;
  const saved = { user: redactSecrets(user), assistant: redactSecrets(assistant) };
  return {
    ref: turn.ref, prior: turn.prior, segment: turn.segment, conversationId,
    step: request.step_index, replyStep: reply.step_index,
    startedAt: turn.startedAt, closedAt: turn.closedAt,
    ...saved, redacted: user !== saved.user || assistant !== saved.assistant,
    revision: digest(JSON.stringify(saved)).slice(0, 24),
  };
}
