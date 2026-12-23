import fs from 'node:fs';
import { boundaryTag, inputDigest, MAX_LOG_WINDOW, transcriptFile } from './memory-session.mjs';
import { digest } from './memory-storage.mjs';

// Only accept complete, positively identified visible messages. The host log can
// contain private reasoning, command results, hidden reminders and injected text.
const INTERNAL = /<\/?(?:additional_metadata|system_message|system_reminder|user_request|user_settings|think(?:ing)?|tool_call|tool_output|agy_soul(?:_\w+)?|soul_protocol|soul_memory(?:_\w+)?|conversation_summary|hidden_context|developer_message|system_instruction|character_persona|user_persona)\b/i;
const MAX_TURN_BYTES = 512 * 1024;

export function redactSecrets(text) {
  return text
    .replace(/-----BEGIN [^-]{0,50}PRIVATE KEY-----[\s\S]*?(?:-----END [^-]{0,50}PRIVATE KEY-----|$)/gi, '[redacted]')
    .replace(/\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-|AKIA|AIza)[a-z0-9_-]{16,}\b/gi, '[redacted]')
    .replace(/(\bauthorization\b["']?\s*[:=]\s*["']?(?:basic|bearer)\s+)[^\s,;"']+/gi, '$1[redacted]')
    .replace(/(\bbearer\s+)[^\s,;"']{8,}/gi, '$1[redacted]')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)[^/\s@]+@/gi, '$1[redacted]@')
    .replace(/(\b(?:token|refresh[_-]?token|client[_-]?secret|private[_-]?key)\b["']?\s*[:=]\s*["']?)[^\s"';,&]{6,}/gi, '$1[redacted]')
    .replace(/(\b(?:api[_-]?key|password|passwd|access[_-]?token|secret[_-]?key)\b["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"';,&]+)/gi, '$1[redacted]')
    .replace(/(\bauthorization\b["']?\s*[:=]\s*["']?)(?!(?:basic|bearer)\s+)[^\s"';,]{6,}/gi, '$1[redacted]');
}

function visible(row) {
  const user = row.type === 'USER_INPUT';
  if (!user && row.type !== 'PLANNER_RESPONSE') return '';
  if (row.status !== 'DONE' || row.source !== (user ? 'USER_EXPLICIT' : 'MODEL')
    || typeof row.content !== 'string' || row.hidden || row.is_internal || row.is_summary
    || row.is_hidden || row.is_background || row.is_subagent || row.internal || row.tool_call
    || row.isHidden || row.isBackground || row.isSubagent || row.isInternal || row.isSummary || row.toolCall
    || (row.toolCalls && (!Array.isArray(row.toolCalls) || row.toolCalls.length))
    || (row.tool_calls && (!Array.isArray(row.tool_calls) || row.tool_calls.length))
    || (row.channel && !/^(?:final|user)$/i.test(row.channel))
    || (row.visibility && !/^(?:public|visible|user_visible)$/i.test(row.visibility))) return '';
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
    if (end.delta && digest(bytes.subarray(start.size - pos, end.size - pos)) !== end.delta) return null;
    const rows = [];
    const cut = pos ? bytes.indexOf(10) : -1;
    if (pos && cut < 0) return null;
    let begin = cut + 1;
    while (begin < bytes.length) {
      const nl = bytes.indexOf(10, begin);
      const finish = nl < 0 ? bytes.length : nl;
      const line = bytes.toString('utf8', begin, finish).trim();
      if (line) {
        try {
          const row = JSON.parse(line);
          if (!Number.isSafeInteger(row.step_index) || !row.type) return null;
          rows.push({ row, begin: pos + begin, end: pos + finish });
        } catch {
          if (nl >= 0 || pos + begin < end.size) return null;
        }
      }
      begin = finish + 1;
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
  // Counts can include checkpoints and system steps. Bind to the last user
  // visible at Pre, or the first appended user if the log had not flushed.
  // A repeated input earlier in the file must never select a completed turn.
  const pre = turn.start.size;
  const stop = turn.end.size;
  const before = rows.findLastIndex(r => r.end <= pre && r.row.type === 'USER_INPUT');
  const after = rows.findIndex(r => r.end > pre && r.row.type === 'USER_INPUT');
  const candidates = [before, after].filter(index => {
    if (index < 0) return false;
    const { row, begin, end } = rows[index];
    if (begin >= stop || inputDigest(visible(row)) !== turn.input) return false;
    if (end <= pre && rows.slice(index + 1).some(r => r.end <= pre && r.row.type === 'PLANNER_RESPONSE')) return false;
    const countMatches = !turn.noStep && (row.step_index === turn.step || row.step_index === turn.step - 1);
    const anchored = pre > 0 && ((end <= pre && pre - end <= 2) || begin === pre);
    return countMatches || anchored;
  });
  if (candidates.length !== 1) return null;
  const index = candidates[0];
  const request = rows[index].row;
  const at = Date.parse(request.created_at);
  const opened = Date.parse(turn.startedAt);
  const closed = Date.parse(turn.closedAt);
  if (Number.isFinite(at) && (at < opened - 120_000 || at > closed + 5_000)) return null;
  let last = request.step_index;
  let reply = null;
  for (let i = index + 1; i < rows.length; i++) {
    const { row, begin } = rows[i];
    if (row.type === 'USER_INPUT') break;
    // An answer begun after Stop is accepted only if the log itself dates it
    // inside this turn. Never let an appended row replace a finished answer.
    if (begin >= stop) {
      if (reply || row.type !== 'PLANNER_RESPONSE') break;
      const timestamp = Date.parse(row.created_at);
      if (!Number.isFinite(timestamp) || timestamp < opened || timestamp > closed) break;
    }
    if (row.step_index <= last || row.status === 'CLEARED') return null;
    last = row.step_index;
    if (row.type === 'PLANNER_RESPONSE') reply = row;
  }
  const user = visible(request);
  const assistant = reply && visible(reply);
  if (!user || !assistant || Buffer.byteLength(user) + Buffer.byteLength(assistant) > MAX_TURN_BYTES) return null;
  const replyTime = Date.parse(reply.created_at);
  if (Number.isFinite(replyTime) && (replyTime > closed + 5_000 || replyTime < (Number.isFinite(at) ? at : opened - 5000))) return null;
  const saved = { user: redactSecrets(user), assistant: redactSecrets(assistant) };
  return {
    ref: turn.ref, prior: turn.prior, segment: turn.segment, conversationId,
    step: request.step_index, replyStep: reply.step_index,
    startedAt: turn.startedAt, closedAt: turn.closedAt,
    ...saved, redacted: user !== saved.user || assistant !== saved.assistant,
    revision: digest(JSON.stringify(saved)).slice(0, 24),
  };
}
