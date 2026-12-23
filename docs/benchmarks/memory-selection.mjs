// Synthetic stress test for the two bounded views and large Markdown pins.
// node docs/benchmarks/memory-selection.mjs [sample count]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoryFixture } from '../../test/memory-fixture.mjs';
import { runForegroundTool } from '../../core/memory-tools.mjs';
import { migrateMemory, previewMigration } from '../../core/memory-migration.mjs';
import { serializeJournalMd } from '../../core/memory.mjs';
import { setBindingScope, setPendingDraft } from '../../core/store.mjs';
import { runPreInvocation } from '../../hooks/inject.mjs';

const samples = Number(process.argv[2] || 40);
assert.ok(Number.isSafeInteger(samples) && samples > 0);
const script = fileURLToPath(new URL('../../hooks/inject.mjs', import.meta.url));
const summary = data => {
  const sorted = data.toSorted((a, b) => a - b);
  const p = fraction => +sorted[Math.ceil(fraction * sorted.length) - 1].toFixed(3);
  return { p50: p(.5), p95: p(.95) };
};

function run(count, long, diaries) {
  let cleanup;
  const ctx = memoryFixture({ after: fn => cleanup = fn }, { pair: true });
  try {
    const seed = ctx.chat('seed');
    seed.open('Record a preference and a project choice.');
    const apply = (...ops) => runForegroundTool('apply', 'seed', {
      expectedTarget: seed.runtime().memoryTarget, source: 'current-user-turn', ops,
    }, ctx.opts);
    apply({ op: 'add', kind: 'preference', text: 'Example first', important: true },
      { op: 'add', kind: 'progress', text: 'Handle disconnected sessions', important: true });
    const phrase = '其他话题与布局。Previous routine notes. ';
    for (let i = 0; i < count; i += 12) {
      apply(...Array.from({ length: Math.min(12, count - i) }, (_, j) => ({
        op: 'add', kind: j % 2 ? 'preference' : 'progress', text: (i + j) + phrase.repeat(long ? 21 : 2),
        tags: ['sample', '合成记录'],
      })));
    }
    seed.close('Noted.');
    if (diaries) {
      const file = path.join(ctx.paths.legacyMemoriesDir, 'pairs', 'studio__reader', 'journal.md');
      const entries = Array.from({ length: diaries }, (_, i) => ({
        id: 'j-' + i, date: new Date(Date.UTC(2026, 10, 30 - i)).toISOString().slice(0, 10),
        pinned: i === diaries - 1, content: '第' + i + '篇。' + (i === diaries - 1 ? 'LastPin。' : '') + '潮水缓缓退去。'.repeat(46),
      }));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, serializeJournalMd(entries));
      const target = { ...ctx.cards, conversationId: 'seed' };
      assert.equal(migrateMemory(target, previewMigration(target, ctx.opts), ctx.opts).journalCount, diaries);
    }
    setBindingScope({ scope: 'global', patch: { characterId: null, userId: null } }, ctx.opts);
    const folder = path.join(seed.owner.dir, 'context');
    const views = fs.readdirSync(folder).map(name => fs.statSync(path.join(folder, name)).size);
    const timings = { pre: [], process: [], sameTurn: [] };
    let initialChars;
    for (let n = -3; n < samples; n++) {
      for (const child of [false, true]) {
        const conversationId = (child ? 'cli-' : 'direct-') + (n + 3);
        setPendingDraft({ patch: ctx.cards, workspacePath: ctx.cwd }, ctx.opts);
        const payload = { conversationId, cwd: ctx.cwd, initialNumSteps: 1, invocationNum: 0,
          lastUserInput: 'Can we compare repository discovery, installation, checks, previews, synchronization, backup, ' +
            'rollbacks, indexing, permissions, feedback and regression coverage? 我们还需要梳理测试与部署流程。' };
        const start = performance.now();
        const result = child ? spawnSync(process.execPath, [script], {
          env: { ...ctx.env, ANTIGRAVITY_CONVERSATION_ID: conversationId }, encoding: 'utf8', input: JSON.stringify(payload),
        }) : runPreInvocation(payload, ctx.opts);
        if (n >= 0) timings[child ? 'process' : 'pre'].push(performance.now() - start);
        const prompt = (child ? JSON.parse(result.stdout) : result).injectSteps?.[0]?.systemMessage?.systemMessage;
        assert.ok(prompt?.includes('Example first') && prompt.includes('Handle disconnected sessions'));
        if (diaries) assert.ok(prompt.includes('LastPin'));
        initialChars = prompt.length;
        const again = performance.now();
        const output = runPreInvocation({ ...payload, invocationNum: 1 }, ctx.opts);
        if (n >= 0) timings.sameTurn.push(performance.now() - again);
        assert.deepEqual(output, {});
      }
    }
    return { count, long, diaries, views, initialChars,
      ms: Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, summary(v)])) };
  } finally {
    cleanup();
  }
}

console.log(JSON.stringify({ node: process.version, samples,
  profiles: [run(0, false, 0), run(500, false, 0), run(1000, true, 820)] }, null, 2));
