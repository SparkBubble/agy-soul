// Compare first-turn injection, steady turns and explicit recall on synthetic profiles.
// node docs/benchmarks/memory-budget.mjs [--prompts] > report.json
// --prompts includes generated text for optional offline tokenization. Never reads a real profile.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { memoryFixture } from '../../test/memory-fixture.mjs';
import { saveSettings, saveCard, readSettings } from '../../core/store.mjs';
import { addJournalEntry, savePairCoreMemory, saveSharedMemory, buildMemorySnapshot } from '../../core/memory.mjs';
import { runForegroundTool } from '../../core/memory-tools.mjs';
import { selectContext } from '../../core/memory-context.mjs';
import { escapeMemory, estimateTokens } from '../../core/compiler.mjs';
import { runPreInvocation } from '../../hooks/inject.mjs';

const includeText = process.argv.includes('--prompts');
const pluginDir = fileURLToPath(new URL('../../', import.meta.url)).slice(0, -1);
const limits = [3200, 4800, 6400, 8000, 9600, 10000, 12000, 16000, 32000];
const cleanup = [];
const now = new Date('2026-11-25T10:00:00Z');
const phrase = '讨论方案时先给出依据和可运行的例子，遇到问题先查日志和之前的决定，确认原因以后再改动。';
const diary = '今天一起把第一版发了出去。我记得第一次把代码接起来的时候，连能否稳定运行都没有把握。后来我们逐项核对了测试记录，把当初留着的几个问题也解决了。听到那句“终于发布了”，我也松了口气。我想，下次讨论新的功能时，应该先留点时间听听实际使用的感受。';
const fit = (prefix, body, length) => (prefix + body.repeat(Math.ceil(length / body.length))).slice(0, length);
const profiles = {
  empty: {},
  light: { notes: 5, note: 32, diaries: 2, diary: 160 },
  regular: { notes: 14, note: 60, diaries: 5, diary: 340, extra: true },
  detailed: { notes: 14, note: 90, diaries: 5, diary: 700, extra: true },
  mixed: { notes: 14, note: 90, diaries: 5, diary: 700, extra: true, manual: 640, handwritten: 340 },
  dense: { notes: 14, note: 180, diaries: 5, diary: 900, extra: true, manual: 1400, handwritten: 520 },
};
let n = 0;
function measure(text) {
  text = text.replaceAll(pluginDir, '<plugin-root>');
  return { chars: text.length, estimate: estimateTokens(text), ...(includeText ? { text } : {}) };
}
function message(output) {
  return output?.injectSteps?.[0]?.systemMessage?.systemMessage ?? '';
}
function tool(ctx, chat, when, name, args) {
  return runForegroundTool(name, chat.owner.conversationId,
    { expectedTarget: chat.runtime().memoryTarget, ...args }, { ...ctx.opts, now: when });
}

function populate(spec) {
  const ctx = memoryFixture({ after: f => cleanup.push(f) }, { pair: !!spec.manual });
  saveCard('character', { id: 'studio', meta: { name: '搭档' }, body: '一起写代码，遇到术语时用中文解释。' }, ctx.opts);
  const ops = [];
  if (spec.extra) {
    ops.push({ op: 'journal', milestone: true, text: fit('第一版。', diary, spec.diary) });
    ops.push({ op: 'add', kind: 'followup', text: '上周提过的演讲，之后可以问问结果。' });
  }
  for (let i = 0; i < spec.diaries; i++) {
    ops.push({ op: 'journal', text: fit('第' + (i + 1) + '篇。', diary, spec.diary) });
  }
  for (let i = 0; i < spec.notes; i++) {
    ops.push({ op: 'add', kind: ['preference', 'agreement', 'progress'][i % 3],
      text: fit('事项' + (i + 1) + '。', phrase, spec.note) });
  }
  const source = ctx.chat('seed');
  for (const [i, op] of ops.entries()) {
    const then = new Date(now.getTime() - 86400000 + i * 60000);
    source.open(op.text, { now: then });
    tool(ctx, source, then, 'apply', { source: 'current-user-turn', ops: [op] });
    source.close('已讨论。', { now: then });
  }
  if (spec.manual) {
    saveSharedMemory('reader', fit('共享事实。', phrase, spec.manual), ctx.opts);
    savePairCoreMemory('studio', 'reader', fit('手写印象。', phrase, spec.manual), ctx.opts);
    for (let i = 0; i < 6; i++) {
      addJournalEntry('studio', 'reader', { date: '2026-10-0' + (1 + i), pinned: !i,
        content: fit('手写第' + (i + 1) + '篇。', diary, spec.handwritten) }, ctx.opts);
    }
  }
  return ctx;
}

function sample(ctx, limit, recent) {
  saveSettings({ memoryMaxChars: limit, memoryRecentJournalCount: recent }, ctx.opts);
  const settings = readSettings(ctx.opts);
  const chat = ctx.chat('trial_' + ++n);
  const prompt = message(chat.open('早上好。', { now }));
  const snap = buildMemorySnapshot({ resolved: { ...ctx.cards, workspacePath: ctx.cwd, active: true,
    conversationId: chat.owner.conversationId }, opts: ctx.opts, settings, now });
  assert.ok(prompt.includes('<soul_memory_tools>'));
  assert.equal(prompt.includes('<soul_memory>'), !!snap.charCount);
  assert.ok(snap.charCount <= limit);
  assert.ok(!prompt.includes('<soul_flashback>'));
  if (snap.memoryBlock) assert.ok(prompt.includes(escapeMemory(snap.memoryBlock)));
  const rows = new Map(selectContext(chat.owner, settings, now).map(r => [r.id, r.text]));
  const fragments = snap.fragments || [];
  const auto = fragments.filter(r => r.id.startsWith('m_'));
  const whole = auto.filter(r => r.text === rows.get(r.id));
  const count = word => auto.filter(r => r.text.includes(word)).length;
  const journals = count('journal');
  const followups = count('followup');
  const sameTurn = runPreInvocation({ ...chat.payload, invocationNum: 1, initialNumSteps: 1,
    lastUserInput: '早上好。' }, { ...ctx.opts, now });
  assert.deepEqual(sameTurn, {});
  chat.close('早上好。', { now });
  const second = message(chat.open('今天有空。', { now }));
  assert.equal(second, '');
  chat.close('好的。', { now });
  return {
    limit, recent, used: snap.charCount, truncated: snap.truncated,
    automatic: auto.map(r => r.text).join('\n\n').length,
    notes: auto.length - journals - followups, followups, milestones: count('milestone'),
    recentDiaries: journals - count('milestone'), wholeRecent: whole.filter(r => r.text.includes('journal perspective')).length,
    wholeNotes: whole.filter(r => !/journal|followup/.test(r.text)).length, candidates: rows.size, wholeRows: whole.length,
    shared: fragments.find(r => r.id === 'shared')?.text.length ?? 0,
    core: fragments.find(r => r.id === 'core')?.text.length ?? 0,
    pinnedManual: snap.stats.pinnedIncluded, recentManual: snap.stats.recentIncluded,
    memory: measure(snap.memoryBlock), full: measure(prompt), next: measure(second),
  };
}

function followOn() {
  const ctx = populate({});
  const chat = ctx.chat('delta');
  const data = {};
  saveSettings({ memoryRecentJournalCount: 0 }, ctx.opts);
  for (let i = 0; i < 2; i++) {
    addJournalEntry('studio', null, { date: '2026-10-0' + (1 + i), tags: ['纸船'],
      content: fit('第' + (i + 1) + '次折纸船。', diary, 690) }, ctx.opts);
  }
  const initial = message(chat.open('解释的时候先给出结论。', { now }));
  const tools = initial.match(/<soul_memory_tools>[\s\S]+?<\/soul_memory_tools>/)?.[0];
  assert.ok(tools);
  data.toolInstructions = measure(tools);
  data.withoutTools = measure(initial.replace(tools, '').replace(/\n{3,}/g, '\n\n'));
  tool(ctx, chat, now, 'apply', { source: 'current-user-turn', ops: [
    { op: 'add', kind: 'preference', text: '解释的时候先给出结论。' },
  ] });
  chat.close('好的。', { now });
  data.delta = measure(message(chat.open('明天再说。', { now })));
  chat.close('好的。', { now });
  data.flashback = measure(message(chat.open('还记得纸船的约定吗？', { now })));
  chat.close('我们一起折过纸船。', { now });
  assert.ok(data.flashback.chars > 0 && data.delta.chars > 0);
  const busy = populate(profiles.detailed);
  const lookup = busy.chat('lookup');
  lookup.open('查一下我们之前对发布的讨论。', { now });
  for (const [label, options] of Object.entries({
    recallDefault: {}, recall3: { limit: 3 }, recall2: { limit: 2 },
    userOnly: { limit: 3, maxChars: 300, speaker: 'user' },
  })) {
    const result = tool(busy, lookup, now, 'recall', { action: 'search', queries: ['发布'], ...options });
    data[label] = { ...measure(JSON.stringify({ ok: true, command: 'recall', ...result })),
      notes: result.notes.length, turns: result.results.length };
  }
  assert.equal(data.recallDefault.notes, 5);
  assert.equal(data.recallDefault.turns, 5);
  assert.equal(data.userOnly.notes, 0);
  assert.equal(data.userOnly.turns, 3);
  lookup.close('好。', { now });
  return data;
}

try {
  const report = {};
  for (const [name, spec] of Object.entries(profiles)) {
    const ctx = populate(spec);
    report[name] = limits.map(limit => sample(ctx, limit, 5));
    assert.ok(report[name].every(r => r.used <= r.limit && r.next.chars === 0));
    if (spec.manual) assert.ok(report[name].every(r => r.pinnedManual === 1));
    if (name === 'detailed') assert.ok(report[name].some(r => r.limit === 6400 && r.wholeRecent === 5 && r.wholeNotes === 14));
    if (name === 'mixed' || name === 'regular') {
      for (const recent of [0, 2, 3]) {
        for (const limit of [6400, 8000, 10000]) report[name].push(sample(ctx, limit, recent));
      }
    }
  }
  console.log(JSON.stringify({ profiles, report, other: followOn() }, null, 2));
} finally {
  for (const fn of cleanup) fn();
}
