// Run with node docs/benchmarks/memory-continuity.mjs. Synthetic profiles only.
// Report what the hook can surface and the tools can verify. No model scoring.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoryFixture } from '../../test/memory-fixture.mjs';
import { saveCard, saveSettings, setBindingScope } from '../../core/store.mjs';
import { addJournalEntry, savePairCoreMemory, saveSharedMemory } from '../../core/memory.mjs';
import { runForegroundTool } from '../../core/memory-tools.mjs';
import { listRecords, manageRecord } from '../../core/memory-state.mjs';
import { selectContext } from '../../core/memory-context.mjs';

const cleanup = [];
const fixture = () => memoryFixture({ after: fn => cleanup.push(fn) }, { pair: true });
const report = {};
let i = 0;
let clock = Date.now() - 86_400_000;
function open(ctx, question, workspace = ctx.cwd) {
  const id = 'check_' + ++i;
  const chat = ctx.chat(id, workspace);
  clock += 1000;
  const now = new Date(clock);
  const prompt = JSON.stringify(chat.open(question, { now }));
  const command = (name, args) => runForegroundTool(name, id, {
    expectedTarget: chat.runtime().memoryTarget, ...args,
  }, { ...ctx.opts, now });
  const close = () => chat.close('Acknowledged', { now });
  return { prompt, close, owner: chat.owner, apply: (...ops) =>
    command('apply', { source: 'current-user-turn', ops }).results,
  recall: queries => command('recall', { action: 'search', queries }) };
}

function preference(text, scope = 'relationship') {
  return { op: 'add', kind: 'preference', scope, text };
}

// A counterfactual, never used by a hook. Flags were assigned before adding
// unrelated entries. The full scan belongs only in this experiment. A real
// implementation would preserve the lanes when building a bounded view.
function reserveSlots(owner, marked) {
  const all = listRecords(owner).filter(r => r.kind !== 'journal' && r.kind !== 'followup');
  const available = marked ? all.filter(r => marked.has(r.id)) : all;
  const personal = available.filter(r => r.kind === 'preference' && r.scope === 'relationship').slice(0, 2);
  const project = available.filter(r => r.kind === 'progress' && r.scope === 'project').slice(0, 2);
  const eligible = [...new Set([...personal, ...project, ...all])].slice(0, 14);
  const preview = selectContext(owner, {}, new Date(clock), eligible);
  const length = preview.map(r => r.text).join('\n\n').length;
  assert.ok(preview.length <= 14 && length <= 6400 * 0.6);
  return { contains: id => preview.some(r => r.id === id), count: preview.length, chars: length };
}

try {
  const ctx = fixture();
  const workspaceB = path.join(ctx.root, 'workspace B');
  const personal = 'Show me a working example first';
  const privateDecision = 'Keep the offline queue because connections drop';
  const projectReason = 'connections drop';
  const entry = open(ctx, personal + '. ' + privateDecision + '.');
  const [prior, decision] = entry.apply(preference(personal),
    { op: 'add', kind: 'progress', text: privateDecision, scope: 'project' });
  entry.close();

  // The cue is deliberately identical to part of the decision. Check whether
  // a long stretch of unrelated information changes recall on a new chat.
  report.continuity = [];
  report.reservedLanes = [];
  const marked = new Set([prior.id, decision.id]);
  let filled = 0;
  for (const count of [0, 12, 14, 60, 80, 500]) {
    while (filled < count) {
      const batch = Array.from({ length: Math.min(count - filled, 10) },
        () => preference('An unrelated preference number ' + ++filled + '.'));
      const noise = open(ctx, batch.map(op => op.text).join(' '));
      noise.apply(...batch);
      noise.close();
    }
    const another = open(ctx, 'Help with a new component', workspaceB);
    const cross = another.recall([projectReason]);
    assert.ok(!another.prompt.includes(projectReason));
    assert.equal(cross.notes.length + cross.results.length, 0);
    const paired = another.recall(['working example']).notes;
    assert.ok(paired.some(r => r.text === personal && !r.sources.length));
    another.close();
    const same = open(ctx, 'Continue work on the offline queue');
    const search = same.recall(['offline queue']);
    const row = { newerFacts: count, profileInOtherWorkspace: another.prompt.includes(personal),
      reasonInSameWorkspace: same.prompt.includes(projectReason),
      targetedRecallProfile: paired.some(r => r.text === personal),
      targetedRecallDecision: search.notes.some(r => r.text === privateDecision),
      decisionInOtherWorkspace: another.prompt.includes(projectReason) };
    assert.ok(row.targetedRecallDecision);
    assert.ok(row.profileInOtherWorkspace, 'Lost a longstanding preference after ' + count + ' notes');
    assert.ok(row.reasonInSameWorkspace, 'Lost a project decision after ' + count + ' notes');
    report.continuity.push(row);
    const ordinary = reserveSlots(same.owner);
    const selected = reserveSlots(same.owner, marked);
    const selectedAway = reserveSlots(another.owner, marked);
    assert.equal(selectedAway.contains(decision.id), false);
    report.reservedLanes.push({
      newerFacts: count, unmarkedPreference: ordinary.contains(prior.id), unmarkedProject: ordinary.contains(decision.id),
      markedPreferenceAway: selectedAway.contains(prior.id), markedProject: selected.contains(decision.id),
      markedProjectAway: selectedAway.contains(decision.id), slotsUsed: selected.count, chars: selected.chars,
    });
    same.close();
  }

  // Do not mistake a small reservation for a guarantee of durable memory.
  const compete = open(ctx, 'Two more durable preferences and two more project decisions.');
  for (const saved of compete.apply(preference('Use consistent naming'), preference('Explain diagrams in words'),
    { op: 'add', kind: 'progress', text: 'Use a small release checklist', scope: 'project' },
    { op: 'add', kind: 'progress', text: 'Ship the Web version first', scope: 'project' })) {
    marked.add(saved.id);
  }
  // Add ordinary rows so that the unreserved tail cannot save the original pair.
  compete.apply(...Array.from({ length: 12 }, (_, n) => preference('Ordinary note ' + n)));
  compete.close();
  const contend = open(ctx, 'Do you remember?');
  const limitedSlots = reserveSlots(contend.owner, marked);
  report.whenThreeItemsCompeteForTwoSlots = {
    oldPreference: limitedSlots.contains(prior.id), oldDecision: limitedSlots.contains(decision.id),
  };
  contend.close();

  const amend = open(ctx, 'I know this now. Start with the tradeoffs.');
  amend.apply({ op: 'replace', id: prior.id, ifRevision: prior.revision, text: 'Start with the tradeoffs.' });
  amend.close();
  const revised = open(ctx, 'Help me review this component', workspaceB);
  assert.match(revised.prompt, /Start with the tradeoffs/);
  assert.equal(revised.recall(['working example']).notes.length, 0);
  report.correction = { newPreferenceSurface: true, oldPreferenceInNotes: false };
  revised.close();

  // Give only one user card a manual shared fact, plus a private manual note.
  saveSharedMemory('reader', 'Shared technical background', ctx.opts);
  savePairCoreMemory('studio', 'reader', 'Only between us', ctx.opts);
  const other = open(ctx, 'Another project', workspaceB);
  assert.ok(other.prompt.includes('Shared technical background') && other.prompt.includes('Only between us'));
  other.close();
  saveCard('character', { id: 'another', meta: { name: 'Another' }, body: 'Assistant' }, ctx.opts);
  setBindingScope({ scope: 'global', patch: { characterId: 'another' } }, ctx.opts);
  const changed = open(ctx, 'Another character');
  report.otherCharacter = { shared: changed.prompt.includes('Shared technical background'),
    manualImpression: changed.prompt.includes('Only between us'), automaticPreference: changed.prompt.includes('Start with the tradeoffs') };
  assert.deepEqual(report.otherCharacter, { shared: true, manualImpression: false, automaticPreference: false });
  changed.close();

  // Compare two ways of changing a preference. Only replace is an explicit correction.
  const second = fixture();
  const first = open(second, 'Use compact answers');
  first.apply(preference('Use compact answers'));
  first.close();
  const later = open(second, 'Use detailed answers');
  later.apply(preference('Use detailed answers'));
  later.close();
  const reflects = open(second, 'Help me again');
  report.addInsteadOfReplace = { includesOriginal: reflects.prompt.includes('Use compact answers'),
    includesLatest: reflects.prompt.includes('Use detailed answers') };
  reflects.close();

  // Simulate a delayed tool retry after the operator has removed its result.
  const third = fixture();
  const ongoing = open(third, 'Learning a new language');
  const op = preference('Learning a new language');
  const [saved] = ongoing.apply(op);
  manageRecord(ongoing.owner, { op: 'forget', id: saved.id, ifRevision: saved.revision }, third.opts);
  let answer;
  try { [answer] = ongoing.apply(op); } catch (err) { answer = { code: err.code }; }
  report.deletionAndRetry = { replayed: answer.replayed, status: answer.status, error: answer.code,
    stored: listRecords(ongoing.owner).some(item => item.id === saved.id) };
  assert.equal(report.deletionAndRetry.stored, false);
  ongoing.close();

  // Closing off a chat copy must still allow ordinary memory notes.
  const fourth = fixture();
  saveSettings({ archiveEnabled: false }, fourth.opts);
  const a = open(fourth, 'Use a single paragraph');
  a.apply(preference('Use a single paragraph'));
  a.close();
  const b = open(fourth, 'Can you explain this?');
  const found = b.recall(['single paragraph']);
  report.archiveOff = { copies: found.results.length, notes: found.notes.length };
  assert.deepEqual(report.archiveOff, { copies: 0, notes: 1 });
  b.close();

  // One slider appears in Studio. Measure eligibility with ample character
  // budget and deterministic labels so keyword flashbacks cannot inflate it.
  const journals = fixture();
  const seed = open(journals, 'A collection of journal markers');
  const journalOps = Array.from({ length: 9 }, (_, n) => ({ op: 'journal', text: 'AutoMarker' + n }));
  seed.apply(...journalOps);
  seed.close();
  for (let n = 0; n < 9; n++) {
    addJournalEntry('studio', 'reader', { content: 'ManualMarker' + n }, journals.opts);
  }
  report.recentSlider = [];
  for (const count of [0, 1, 3, 5, 8, 30]) {
    saveSettings({ memoryRecentJournalCount: count, memoryMaxChars: 12000 },
      journals.opts);
    const snapshot = open(journals, 'Hello again');
    const occurrences = prefix => new Set(snapshot.prompt.match(new RegExp(prefix + '\\d+', 'g')) || []).size;
    const visible = { count, automatic: occurrences('AutoMarker'), manual: occurrences('ManualMarker') };
    report.recentSlider.push(visible);
    assert.equal(visible.automatic, Math.min(count, journalOps.length));
    assert.equal(visible.manual, visible.automatic);
    snapshot.close();
  }

  // Cross-project content depends on scope, including a journal about work.
  const scopes = fixture();
  const origin = open(scopes, 'We picked a local queue for offline use. Later we celebrated.');
  origin.apply({ op: 'journal', text: 'DefaultScopeMarker' },
    { op: 'journal', text: 'ProjectScopeMarker', scope: 'project' },
    { op: 'journal', text: 'StoryScopeMarker', scope: 'story' });
  origin.close();
  const away = open(scopes, 'A fresh start', path.join(scopes.root, 'different project'));
  report.journalInDifferentWorkspace = {
    default: away.prompt.includes('DefaultScopeMarker'), project: away.prompt.includes('ProjectScopeMarker'),
    story: away.prompt.includes('StoryScopeMarker'), originalTurns: away.recall(['celebrated']).results.length,
  };
  assert.equal(report.journalInDifferentWorkspace.project, false);
  assert.equal(report.journalInDifferentWorkspace.story, false);
  assert.equal(report.journalInDifferentWorkspace.originalTurns, 0);
  away.close();

  // A long-lived first-person log and a front-of-mind followup have different clocks.
  // A busy visit sees the cue but skips it. Later the character mentions it once.
  const checkins = fixture();
  const base = open(checkins, 'I just took up photography.');
  const [reminder] = base.apply({ op: 'add', kind: 'followup', duration: 'recent', text: 'PhotographyCheckin' },
    { op: 'journal', text: 'FirstCelebrationMarker', milestone: true });
  base.close();
  const check = (delayHours, question, mention = false) => {
    clock += delayHours * 3600_000;
    const chat = open(checkins, question);
    const seen = chat.prompt.includes('PhotographyCheckin');
    if (mention) chat.apply({ op: 'mentioned', id: reminder.id, ifRevision: reminder.revision });
    chat.close();
    return seen;
  };
  const soon = check(1, 'A short visit');
  const urgent = check(6, 'Fix an urgent outage');
  const relaxed = check(1, 'I have a little time now', true);
  const nextDay = check(24, 'A quiet afternoon');
  const nextWeek = check(7 * 24, 'I am back');
  const afterExpiry = check(31 * 24, 'Some time later');
  report.checkinVisible = { soon, urgent, relaxed, nextDay, nextWeek, afterExpiry };
  assert.deepEqual(report.checkinVisible, { soon: false, urgent: true, relaxed: true,
    nextDay: false, nextWeek: true, afterExpiry: false });
  const more = open(checkins, 'Other experiences');
  more.apply(...journalOps);
  more.close();
  clock += 365 * 86_400_000;
  const anniversary = open(checkins, 'We did it again!');
  report.anniversaryWithOnlyOneMilestone = anniversary.prompt.includes('FirstCelebrationMarker');
  assert.equal(report.anniversaryWithOnlyOneMilestone, true);
  anniversary.close();

  // A successfully acknowledged exclusion keeps the turn out of the archive.
  const skip = fixture();
  const hidden = open(skip, 'NoArchiveMarker');
  hidden.apply({ op: 'exclude' });
  hidden.close();
  const inspect = open(skip, 'Next day');
  const excluded = inspect.recall(['NoArchiveMarker']);
  report.excludedTurn = { copies: excluded.results.length, notes: excluded.notes.length };
  assert.deepEqual(report.excludedTurn, { copies: 0, notes: 0 });
  inspect.close();

  // A rejected foreground exclusion and the Sidecar's ability to copy a
  // completed turn are independent. Only synthetic text is used in this probe.
  const limited = fixture();
  const noWrite = limited.chat('limited');
  noWrite.open('Please do not remember SyntheticMarker');
  const project = fileURLToPath(new URL('../../', import.meta.url));
  const restricted = spawnSync(process.execPath, [process.allowedNodeEnvironmentFlags.has('--permission')
    ? '--permission' : '--experimental-permission', '--allow-fs-read=' + project,
    '--allow-fs-read=' + limited.opts.dataDir, path.join(project, 'scripts', 'memory-cli.mjs'),
    'apply', '--conv', 'limited', '--stdin', '--json'], {
    input: JSON.stringify({ source: 'current-user-turn', expectedTarget: noWrite.runtime().memoryTarget,
      ops: [{ op: 'exclude' }] }),
    cwd: limited.root, env: { ...limited.env, ANTIGRAVITY_CONVERSATION_ID: 'limited' }, encoding: 'utf8',
  });
  assert.ok(restricted.stdout, restricted.stderr);
  const denied = JSON.parse(restricted.stdout);
  assert.equal(denied.ok, false);
  noWrite.close('Synthetic reply');
  const verify = open(limited, 'Check the archive');
  report.exclusionWithoutWriteAccess = { code: denied.code, copies: verify.recall(['SyntheticMarker']).results.length };
  verify.close();

  // Free-form Markdown can overlap with a card and an automatic correction.
  const overlap = fixture();
  const original = 'SummarizeBeforeTheExample';
  saveCard('user', { id: 'reader', meta: { name: 'Reader' }, body: original }, overlap.opts);
  saveSharedMemory('reader', original, overlap.opts);
  savePairCoreMemory('studio', 'reader', original, overlap.opts);
  const before = open(overlap, 'I am used to an introductory summary.');
  const [style] = before.apply(preference(original));
  before.close();
  const during = open(overlap, 'Please start with a worked example from now on');
  during.apply({ op: 'replace', id: style.id, ifRevision: style.revision, text: 'NowLeadWithExamples' });
  during.close();
  const after = open(overlap, 'Explain a queue');
  report.sameTextInFourPlaces = {
    originalMentionsBeforeCorrection: during.prompt.split(original).length - 1,
    originalMentionsAfterCorrection: after.prompt.split(original).length - 1,
    currentAutomaticPreference: after.prompt.includes('NowLeadWithExamples'),
  };
  after.close();

  // The protection against missing earlier messages is exact text retrieval.
  // Only the short variants in the second query were supplied by this probe.
  const archive = fixture();
  clock = Date.now() - 86_400_000;
  const plan = open(archive, '我们决定做离线队列，因为山里经常没信号。发版后一起吃香蕉蛋糕。');
  plan.close();
  const witness = open(archive, '当初为什么要支持断网提交？');
  const read = queries => witness.recall(queries).results.length;
  report.historyOnly = {
    inPrompt: witness.prompt.includes('山里经常没信号'),
    paraphrase: read(['当初为什么要支持断网提交']),
    shorterAlternatives: read(['离线', '断网', '重试']),
    exactDetail: read(['香蕉蛋糕']),
  };
  witness.close();

  console.log(JSON.stringify(report, null, 2));
} finally {
  for (const remove of cleanup) remove();
}
