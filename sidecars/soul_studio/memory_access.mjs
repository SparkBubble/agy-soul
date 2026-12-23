import fs from 'node:fs';
import { transcriptFile } from '../../core/memory-session.mjs';
import { digest } from '../../core/memory-storage.mjs';

// An unrestricted Sidecar cannot test the host terminal's file permissions.
// Look for a matched foreground CLI call/result, never a pasted error in chat.
// Return only an opaque notice key. No tool arguments or output leave this scan.
function scan(file, size, id, target, memoryCliCommand) {
  const n = Math.min(size, 96 * 1024);
  const buf = Buffer.alloc(n);
  const fd = fs.openSync(file, 'r');
  try {
    if (fs.readSync(fd, buf, 0, n, size - n) !== n) return '';
  } finally { fs.closeSync(fd); }
  const lines = buf.toString('utf8').split('\n');
  const resolved = new Set();
  for (let i = lines.length - 1; i > 0; i--) {
    if (!lines[i].includes('GENERIC') || !lines[i - 1].includes('memory-cli.mjs')) continue;
    try {
      const result = JSON.parse(lines[i]);
      const call = JSON.parse(lines[i - 1]);
      if (call.type !== 'PLANNER_RESPONSE' || call.source !== 'MODEL' || call.status !== 'DONE'
        || call.tool_calls?.length !== 1 || call.tool_calls[0].name !== 'run_command'
        || result.type !== 'GENERIC' || result.source !== 'MODEL' || result.status !== 'DONE'
        || !Number.isSafeInteger(call.step_index) || result.step_index !== call.step_index + 1) continue;
      const args = call.tool_calls[0].args;
      const command = args?.CommandLine;
      const output = result.content;
      if (typeof command !== 'string' || typeof output !== 'string') continue;
      // The setup check has no identity arguments. Match only this installed
      // entry point in the current chat. A check cannot clear a failed write.
      if (command.trim() === memoryCliCommand) {
        if (result.exit_code === 0 && output.includes('{"ok":true,"command":"check"')) resolved.add('check');
        if (!resolved.has('check') && result.exit_code === 1 &&
            /\{"ok":false,"code":"MEMORY_(ACCESS|UNAVAILABLE)"/.test(output)) {
          return digest(id + '/check/' + result.step_index).slice(0, 16);
        }
        continue;
      }
      if (command.match(/"expectedTarget"\s*:\s*"([a-f0-9]{32})"/)?.[1] !== target) continue;
      const match = command.match(/^\s*node\s+(?:['"][^\r\n]+[\\/]memory-cli\.mjs['"]|\S*[\\/]memory-cli\.mjs)\s+(apply|recall)\s+--conv\s+['"]?([\w-]+)['"]?\s+(?:--stdin\s+--json|--json\s+--stdin)\b/);
      if (!match || match[2] !== id || resolved.has(match[1])) continue;
      const ok = result.exit_code === 0 && output.includes('{"ok":true,"command":"' + match[1] + '"');
      // Track actual operation results in either execution mode. A completed
      // read says nothing about the ability to write.
      if (ok) {
        if (match[1] === 'apply') return '';
        resolved.add('check');
        resolved.add('recall');
      }
      if (result.exit_code !== 1) continue;
      const code = output.match(/\{"ok":false,"code":"(MEMORY_ACCESS|MEMORY_UNAVAILABLE|MEMORY_INACTIVE)"/)?.[1];
      // The pane has the runtime for this exact target, but the terminal may
      // only see the plugin mount. Do not depend on a localized host warning.
      if (code && (code !== 'MEMORY_INACTIVE' || /sandbox/i.test(output))) {
        return digest(target + '/' + match[1] + '/' + result.step_index).slice(0, 16);
      }
    } catch { /* A partial line, unknown format or invalid row is not a signal. */ }
  }
  return '';
}

// A split view may have multiple visible composers. Cache only stat stamps and notice IDs.
export function createMemoryAccessProbe(opts, memoryCliCommand) {
  const checks = new Map();
  return (runtime, settings, bindings) => {
    const id = runtime?.conversationId;
    const target = runtime?.memoryTarget;
    if (!runtime?.active || !id || !/^[a-f0-9]{32}$/.test(target) || !settings.memoryEnabled
      || bindings.conversations?.[id]?.memoryPaused) return '';
    try {
      const file = transcriptFile(id, opts);
      const stat = file && fs.statSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile()) return '';
      const stamp = [target, stat.ino, stat.size, stat.mtimeMs].join('/');
      const previous = checks.get(id);
      if (previous?.stamp === stamp) return previous.notice;
      const notice = scan(file, stat.size, id, target, memoryCliCommand);
      checks.delete(id);
      checks.set(id, { stamp, notice });
      if (checks.size > 8) checks.delete(checks.keys().next().value);
      return notice;
    } catch { return ''; }
  };
}
