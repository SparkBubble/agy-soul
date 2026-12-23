// Production storage, retrieval and hook timing with disposable synthetic data.
// node docs/benchmarks/memory-runtime.mjs --turns=18250 --bytes=2089 --samples=20
// Optional: --chat=20 --no-index --varied --diaries=365 --baseline=/path/to/extracted/v1.0.3
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: Object.fromEntries(
  ['turns', 'bytes', 'samples', 'chat', 'baseline', 'no-index', 'varied', 'diaries'].map(key => [key, { type: ['no-index', 'varied'].includes(key) ? 'boolean' : 'string' }]),
) });
const count = Number(values.turns ?? 18_250);
const bytes = Number(values.bytes ?? 2089);
const samples = Number(values.samples ?? 20);
const chatLength = Number(values.chat ?? 20);
const diaries = Number(values.diaries ?? 0);
assert.ok(Number.isSafeInteger(diaries) && diaries >= 0 && diaries <= Math.min(count, 1000));
for (const n of [count, bytes, samples, chatLength]) assert.ok(Number.isSafeInteger(n) && n > 0);
assert.ok(bytes >= 256 && bytes <= 500_000);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'));
const source = fileURLToPath(new URL('../../', import.meta.url));
const work = path.join(root, 'project');
const conversationId = 'active-bench';
const nth = (data, p) => +[...data].sort((a, b) => a - b)[Math.ceil(data.length * p) - 1].toFixed(3);
const summary = data => ({ p50: nth(data, .5), p95: nth(data, .95) });
const time = fn => {
  const start = performance.now();
  const output = fn();
  return { ms: performance.now() - start, output };
};

function sandbox(name) {
  const env = { ...process.env, AGY_SOUL_DATA_DIR: path.join(root, name, 'data'),
    AGY_SOUL_DB_DIR: path.join(root, name, 'db'), AGY_SOUL_BRAIN_DIR: path.join(root, name, 'brain'),
    ANTIGRAVITY_CONVERSATION_ID: conversationId, HOME: path.join(root, name, 'home') };
  for (const key of ['AGY_SOUL_DB_DIR', 'AGY_SOUL_BRAIN_DIR', 'HOME']) fs.mkdirSync(env[key], { recursive: true });
  return env;
}

async function createBench(dir, env) {
  const load = file => import(pathToFileURL(path.join(dir, file)));
  const { runPreInvocation } = await load('hooks/inject.mjs');
  const { runStopHook } = await load('hooks/reflect-signal.mjs');
  const { readRuntime, saveCard, setBindingScope } = await load('core/store.mjs');
  const { resolveTranscriptPath } = await load('core/paths.mjs');
  const opts = { env, dataDir: env.AGY_SOUL_DATA_DIR };
  const cards = { characterId: 'writer', userId: 'reader' };
  for (const kind of ['character', 'user']) {
    const id = cards[kind + 'Id'];
    saveCard(kind, { id, meta: { name: id }, body: 'A short card for measuring hook costs.' }, opts);
  }
  setBindingScope({ scope: 'global', patch: cards }, opts);
  const cli = (file, args, input) => {
    const result = spawnSync(process.execPath, [path.join(dir, file), ...args],
      { cwd: work, input: JSON.stringify(input), env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const transcriptPath = resolveTranscriptPath(conversationId, {}, env);
  fs.mkdirSync(path.dirname(transcriptPath), { recursive: true });
  const log = row => fs.appendFileSync(transcriptPath, JSON.stringify({ ...row, status: 'DONE' }) + '\n');
  const measurements = { pre: [], stop: [], sameTurn: [], preProcess: [], stopProcess: [] };
  const payload = { conversationId, cwd: work, isSubagent: false, transcriptPath };
  let step = 0;
  let initialChars = 0;
  function open() {
    const text = 'Small independent question ' + step;
    log({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: text, step_index: step++ });
    Object.assign(payload, { lastUserInput: text, initialNumSteps: step, invocationNum: 0 });
  }
  function reply() {
    log({ type: 'PLANNER_RESPONSE', source: 'MODEL', step_index: step++, content: 'Example answer. '.repeat(120) });
    return { ...payload, continuationActive: false, fullyIdle: true, terminationReason: 'NO_TOOL_CALL' };
  }
  function measure(record, processMode) {
    open();
    const pre = time(() => processMode ? cli('hooks/inject.mjs', [], payload) : runPreInvocation(payload, opts));
    if (!initialChars) initialChars = pre.output?.injectSteps?.[0]?.systemMessage?.systemMessage?.length || 0;
    const again = time(() => runPreInvocation({ ...payload, invocationNum: 1 }, opts));
    assert.deepEqual(again.output, {});
    const end = reply();
    const stop = time(() => processMode ? cli('hooks/reflect-signal.mjs', [], end) : runStopHook(end, opts));
    assert.deepEqual(stop.output, {});
    if (record) {
      measurements[processMode ? 'preProcess' : 'pre'].push(pre.ms);
      measurements[processMode ? 'stopProcess' : 'stop'].push(stop.ms);
      measurements.sameTurn.push(again.ms);
    }
  }
  return { measure, cards, opts, open, cli,
    pre: () => runPreInvocation(payload, opts), runtime: () => readRuntime(conversationId, opts),
    report: () => ({ initialChars, ms: Object.fromEntries(Object.entries(measurements).map(([k, v]) => [k, summary(v)])) }) };
}

function folderSize(dir) {
  const total = { logical: 0, allocated: 0, files: 0 };
  for (const rel of fs.readdirSync(dir, { recursive: true })) {
    const info = fs.statSync(path.join(dir, rel));
    if (!info.isFile()) continue;
    total.files++;
    total.logical += info.size;
    total.allocated += (info.blocks || 0) * 512;
  }
  return total;
}

try {
  fs.mkdirSync(work);
  const env = sandbox('candidate');
  Object.assign(process.env, env);
  const { digest, memoryOwner } = await import('../../core/memory-storage.mjs');
  const { archiveStats, appendArchive, searchArchive, flushArchiveQueue } = await import('../../core/memory-archive.mjs');
  const { applyMemory } = await import('../../core/memory-state.mjs');
  const { supportsHistoryIndex } = await import('../../core/memory-search.mjs');
  const bench = await createBench(source, env);
  const baseline = values.baseline ? await createBench(path.resolve(values.baseline), sandbox('base')) : null;
  const opts = { ...bench.opts, sqlite: !values['no-index'] };
  const owner = memoryOwner({ ...bench.cards, conversationId, workspacePath: work }, opts);
  const prefix = 'A test project. 这是独立保存实验。前回の約束を覚えています。 A short function returns the projected value. ';
  const filler = prefix.repeat(Math.ceil(bytes / Buffer.byteLength(prefix)) + 1);
  // The repeated filler is a lower bound for a lexical index. Add a second
  // workload with a wider vocabulary and fresh filenames, dates and identifiers.
  const topics = ['会话', '写真', '配置', '缓存', '偏好', '发布', '记录', '文章', '归档', '文档', '菜单', '样式'];
  const verbs = ['add', 'extract', 'restore', 'replace', 'verify', 'normalize', 'cache', 'test', 'clear', 'import'];
  const objects = ['Preference', 'Transcript', 'Binding', 'Workspace', 'Library', 'Snapshot', 'Preview', 'Reminder'];
  function varied(i, len) {
    const parts = [];
    let length = 0;
    for (let n = 0; length < len; n++) {
      const key = digest(i + '/' + n);
      const pick = (list, offset) => list[parseInt(key.slice(offset, offset + 2), 16) % list.length];
      const topic = pick(topics, 0);
      const name = pick(verbs, 2) + pick(objects, 4);
      const part = '今天整理了' + topic + '，复查了' + pick(topics, 6) + '。' + prefix +
        ' Try ' + name + '(data, opts) in src/' + name + '-' + key.slice(8, 18) + '.mjs line ' +
        parseInt(key.slice(20, 23), 16) + '. Case ' + key.slice(24, 34) + ' passed. ';
      parts.push(part);
      length += Buffer.byteLength(part);
    }
    return parts.join('');
  }
  const diaryTurns = [];
  const baseTime = Date.now() - (count + 1) * 60_000;
  let segment, prior, chatId;
  const rare = '海岸灯塔';
  const batch = [];
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    const j = i % chatLength;
    if (!j) {
      chatId = 'chat-' + i;
      segment = digest(chatId).slice(0, 20);
      prior = '';
    }
    const step = j * 5;
    const user = 'Question ' + i + ' about component_' + digest('item' + i).slice(0, 18) + (i ? ' 示例' : ' ' + rare);
    const ref = 't_' + segment + '_' + (step + 1) + '_' + digest(user).slice(0, 12);
    const answer = 'Rewrote tests for ' + digest(user).slice(0, 40) + ' with logs ' + i + '. ';
    const need = bytes - Buffer.byteLength(user + answer);
    const assistant = answer + Buffer.from(values.varied ? varied(i, need) : filler).subarray(0, need).toString('utf8').replace(/\uFFFD$/, '.');
    const stamp = baseTime + i * 60_000;
    batch.push({ ref, prior, segment, step, replyStep: step + 4, conversationId: chatId, user, assistant,
      startedAt: new Date(stamp).toISOString(), closedAt: new Date(stamp + 10_000).toISOString(),
      redacted: false, revision: digest(JSON.stringify({ user, assistant })).slice(0, 24) });
    if (Math.floor((i + 1) * diaries / count) > Math.floor(i * diaries / count)) diaryTurns.push(batch.at(-1));
    prior = ref;
    if (batch.length >= 1024 || batch.length * bytes >= 4 * 1024 * 1024 || i === count - 1) {
      assert.equal(appendArchive(owner, batch, opts), batch.length);
      batch.length = 0;
    }
  }
  const buildMs = Math.round(performance.now() - start);
  const stats = archiveStats(owner);
  assert.equal(stats.count, count);
  const diskBeforeNotes = folderSize(path.join(opts.dataDir, 'memory-v2'));
  const writes = [];
  for (const turn of diaryTurns) {
    const session = { owner, turn: { ...turn, start: {} }, target: 'bench', archive: true };
    const op = { op: 'journal', scope: 'project', milestone: writes.length % 30 === 0, tags: ['sample'],
      text: 'Today I remembered ' + turn.user + '. ' + turn.assistant.slice(0, 220) };
    writes.push(time(() => applyMemory(session, { expectedTarget: 'bench', source: 'current-user-turn', ops: [op] },
      { ...opts, now: turn.closedAt })).ms);
  }
  assert.equal(writes.length, diaries);
  const disk = folderSize(path.join(opts.dataDir, 'memory-v2'));
  const indexed = opts.sqlite && supportsHistoryIndex();
  const sample = (action, queries) => {
    const latencies = [];
    for (let i = 0; i <= samples; i++) {
      const { ms, output } = time(() => searchArchive(owner, { action, queries }, opts));
      if (i) latencies.push(ms);
      if (queries?.[0] === rare && indexed) assert.equal(output.results.length, 1, JSON.stringify({ stats, output }));
      if (action === 'recent') assert.equal(output.results.length, Math.min(count, 5));
    }
    return summary(latencies);
  };
  const readMs = { recent: sample('recent'), rare: sample('search', [rare]), common: sample('search', ['独立保存']) };
  let pages = 0;
  const complete = time(() => {
    let cursor;
    do {
      const page = searchArchive(owner, { action: 'search', queries: [rare], cursor }, opts);
      pages++;
      if (page.results.length) return page.results[0].user;
      cursor = page.nextCursor;
    } while (cursor);
  });
  assert.ok(complete.output?.includes(rare));
  const archiveWrites = [];
  for (let i = -3; i < samples; ++i) {
    const runs = [bench, baseline].filter(Boolean);
    if (i % 2) runs.reverse();
    for (const run of runs) {
      run.measure(i >= 0, false);
      run.measure(i >= 0, true);
    }
    const write = time(() => flushArchiveQueue(opts));
    assert.equal(write.output.added, 2);
    if (i >= 0) archiveWrites.push(write.ms);
  }
  bench.open();
  bench.pre();
  const target = bench.runtime().memoryTarget;
  assert.ok(target);
  const queryMs = [];
  if (!values['no-index']) for (let i = 0; i < samples; i++) {
    const { ms, output } = time(() => bench.cli('scripts/memory-cli.mjs', ['recall','--conv',conversationId,'--stdin','--json'],
      { expectedTarget: target, action: 'search', queries: [rare] }));
    assert.ok(output.ok);
    if (indexed) assert.equal(output.results.length, 1);
    queryMs.push(ms);
  }
  console.log(JSON.stringify({ node: process.version, platform: process.platform, count, bytes, samples, chatLength, indexed, buildMs,
    varied: Boolean(values.varied), diaries, diaryWriteMs: writes.length ? summary(writes) : null,
    archivePairMs: summary(archiveWrites), diskBeforeNotes,
    archiveBytes: stats.bytes, indexBytes: stats.indexBytes, disk, readMs, firstTurn: { pages, ms: +complete.ms.toFixed(3) }, peakRSSKiB: process.resourceUsage().maxRSS,
    cliMs: queryMs.length ? summary(queryMs) : null, candidate: bench.report(), baseline: baseline?.report() }, null, 2));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
