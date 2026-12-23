import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getPaths, resolveTranscriptPath } from '../core/paths.mjs';
import { memoryOwner } from '../core/memory-storage.mjs';
import { readRuntime, saveCard, setBindingScope } from '../core/store.mjs';
import { runPreInvocation } from '../hooks/inject.mjs';
import { runStopHook } from '../hooks/reflect-signal.mjs';

export function memoryFixture(t, { pair = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, AGY_SOUL_DATA_DIR: path.join(root, 'data with spaces'),
    AGY_SOUL_BRAIN_DIR: path.join(root, 'brain'), AGY_SOUL_DB_DIR: path.join(root, 'db') };
  const opts = { env, dataDir: env.AGY_SOUL_DATA_DIR };
  const paths = getPaths(opts);
  saveCard('character', { id: 'studio', meta: { name: 'Studio' }, body: 'A collaborator' }, opts);
  saveCard('user', { id: 'reader', meta: { name: 'Reader' }, body: 'Reader' }, opts);
  const cards = { characterId: 'studio', userId: pair ? 'reader' : null };
  setBindingScope({ scope: 'global', patch: cards }, opts);
  const cwd = path.join(root, 'test workspace');
  function chat(conversationId = 'chat', workspacePath = cwd) {
    const owner = memoryOwner({ ...cards, workspacePath, conversationId }, opts);
    const file = resolveTranscriptPath(conversationId, {}, env);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const append = (...rows) => fs.appendFileSync(file, rows.map(row => JSON.stringify(row) + '\n').join(''));
    const runtime = () => readRuntime(conversationId, opts);
    const payload = { conversationId, cwd: workspacePath, invocationNum: 0, isSubagent: false, transcriptPath: file };
    let step = 0;
    let lastUserInput = '';
    function open(user, { now, overrides, row } = {}) {
      lastUserInput = user;
      append({ step_index: step, type: 'USER_INPUT', source: 'USER_EXPLICIT', status: 'DONE',
        content: '<USER_REQUEST>\n' + user + '\n</USER_REQUEST>\n<ADDITIONAL_METADATA>hidden file list</ADDITIONAL_METADATA>',
        ...row });
      const output = runPreInvocation({ ...payload, initialNumSteps: step + 1, lastUserInput, ...overrides }, { ...opts, now });
      step++;
      return output;
    }
    function close(assistant, { now, overrides, row } = {}) {
      append(
        { step_index: step++, type: 'SYSTEM_MESSAGE', content: '<agy_soul>hidden system</agy_soul>' },
        { step_index: step++, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE',
          content: 'private planning', tool_calls: [{ command: 'private command' }] },
        { step_index: step++, type: 'RUN_COMMAND', content: 'private output' },
        { step_index: step++, type: 'PLANNER_RESPONSE', source: 'MODEL', status: 'DONE',
          content: assistant, thinking: 'private reasoning', ...row },
      );
      return runStopHook({ conversationId, terminationReason: 'NO_TOOL_CALL', lastUserInput, cwd: workspacePath,
        fullyIdle: true, continuationActive: false, ...overrides }, { ...opts, now });
    }
    return { owner, file, payload, open, close, append, runtime };
  }
  return { root, opts, env, paths, cards, cwd, chat };
}
