import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  addJournalEntry,
  buildMemorySnapshot,
  createMemoryReadScope,
  deleteJournalEntry,
  findMemoryFlashback,
  generateEntryId,
  getMemoryBundle,
  getPairCoreMemory,
  getSharedMemory,
  isPendingReflectionEffective,
  listJournalEntries,
  parseJournalMd,
  savePairCoreMemory,
  saveSharedMemory,
  serializeJournalMd,
  togglePinJournalEntry,
  updateJournalEntry,
} from '../core/memory.mjs';
import { DEFAULT_SETTINGS, ensureDataStore } from '../core/store.mjs';

describe('core/memory', () => {
  let tmpDir;
  let opts;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-memory-'));
    opts = { dataDir: tmpDir };
    ensureDataStore(opts);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('generates entry IDs matching m_YYYYMMDD_HHMM_<4hex>', () => {
    const fixed = new Date(2026, 10, 29, 1, 35);
    const id1 = generateEntryId(fixed);
    const id2 = generateEntryId(fixed);
    assert.match(id1, /^m_20261129_0135_[0-9a-f]{4}$/);
    assert.match(id2, /^m_20261129_0135_[0-9a-f]{4}$/);
  });

  it('preserves explicit journal IDs and computes the same position-based fallback for older entries', () => {
    const raw = [
      '<!-- soul-entry id="fixed" date="2026-12-13" -->', 'newer',
      '<!-- soul-entry date="2026-12-13" -->', 'older',
    ].join('\n');
    assert.deepEqual(parseJournalMd(raw).map(entry => entry.id), ['fixed', 'm_legacy_23b13da1']);
  });

  it('parses and serializes journal.md round-trip, sanitizing header attrs while preserving multi-line body', () => {
    const rawEntries = [
      {
        id: 'm_20261129_0135_a1b2',
        date: '2026-11-29',
        pinned: true,
        tags: ['agy-soul', '设计', 'evil-->"tag\nline'],
        conv: 'conv"123-->456\n789',
        content: [
          '凌晨一点半和搭档一起定下了 agy-soul 的纯 Markdown 设计。',
          '',
          '---',
          '',
          '- 不加多余依赖',
          '- 正文允许自由使用 "引号" 和 --> 箭头',
        ].join('\n'),
      },
      {
        id: 'm_20261128_2010_cafe',
        date: '2026-11-28',
        pinned: false,
        tags: [],
        conv: '',
        content: '简短的一条记录。',
      },
    ];

    const serialized = serializeJournalMd(rawEntries);
    const headerLines = serialized.split('\n').filter((l) => l.startsWith('<!-- soul-entry'));
    assert.equal(headerLines.length, 2);
    // Header line must not break HTML comment with injected `-->`, `"`, or newline
    assert.equal(headerLines[0].split('-->').length, 2);
    assert.doesNotMatch(headerLines[0], /evil-->/);

    const parsed = parseJournalMd(serialized);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].id, 'm_20261129_0135_a1b2');
    assert.equal(parsed[0].date, '2026-11-29');
    assert.equal(parsed[0].pinned, true);
    assert.equal(parsed[0].tags[0], 'agy-soul');
    assert.equal(parsed[0].tags[1], '设计');
    assert.ok(parsed[0].content.includes('---'));
    assert.ok(parsed[0].content.includes('"引号" 和 --> 箭头'));
    assert.equal(parsed[1].id, 'm_20261128_2010_cafe');
    assert.equal(parsed[1].pinned, false);
    assert.deepEqual(parsed[1].tags, []);
    assert.equal(parsed[1].content, '简短的一条记录。');

    // Empty / invalid input fails open
    assert.deepEqual(parseJournalMd(''), []);
    assert.deepEqual(parseJournalMd('preamble without headers'), []);
    assert.equal(serializeJournalMd([]), '');
  });

  it('supports shared and pair core memory CRUD with strict ID & path traversal validation', () => {
    const emptyShared = getSharedMemory('traveler', opts);
    assert.equal(emptyShared.exists, false);
    assert.equal(emptyShared.content, '');
    assert.equal(emptyShared.updatedAt, null);

    const savedShared = saveSharedMemory('traveler', '后端工程师，偏爱零依赖极简设计。', opts);
    assert.equal(savedShared.userId, 'traveler');
    assert.ok(savedShared.updatedAt);
    assert.ok(savedShared.filePath.endsWith(path.join('memory-v2', 'shared', 'traveler.md')));

    const loadedShared = getSharedMemory('traveler', opts);
    assert.equal(loadedShared.exists, true);
    assert.equal(loadedShared.content, '后端工程师，偏爱零依赖极简设计。');

    // Pair core memory is strictly isolated per characterId__userId
    const savedCoreLuna = savePairCoreMemory('luna', 'traveler', '和搭档一起打磨 agy-soul。', opts);
    const savedCoreSora = savePairCoreMemory('sora', 'traveler', '雨夜常客，喜喝热乌龙。', opts);
    assert.notEqual(savedCoreLuna.filePath, savedCoreSora.filePath);
    assert.equal(getPairCoreMemory('luna', 'traveler', opts).content, '和搭档一起打磨 agy-soul。');
    assert.equal(getPairCoreMemory('sora', 'traveler', opts).content, '雨夜常客，喜喝热乌龙。');

    // Reject path traversal & invalid IDs on write; fail-open on read
    assert.throws(() => saveSharedMemory('../escape', 'bad', opts));
    assert.throws(() => saveSharedMemory('UPPER_CASE', 'bad', opts));
    assert.throws(() => savePairCoreMemory('../bad', 'traveler', 'bad', opts));
    assert.throws(() => savePairCoreMemory('luna', '../bad', 'bad', opts));
    assert.equal(getSharedMemory('../escape', opts).exists, false);
    assert.equal(getPairCoreMemory('../bad', 'traveler', opts).exists, false);
  });

  it('limits a journal read scope to the selected pair and never uses it as a write base', () => {
    const scope = createMemoryReadScope(opts);
    const load = (characterId, userId, context = scope) => getMemoryBundle({ characterId, userId }, context).journal;
    const args = ['first', 'reader'];
    addJournalEntry(...args, { content: 'Original' }, opts);
    assert.equal(load(...args).length, 1);
    addJournalEntry(...args, { content: 'Another writer' }, opts);
    assert.equal(load(...args).length, 1, 'one response should see one snapshot');
    addJournalEntry(...args, { content: 'Latest' }, scope);
    assert.equal(load(...args, createMemoryReadScope(opts)).length, 3);
    assert.deepEqual(load('other', 'reader'), []);
    assert.deepEqual(load('first', 'other'), []);
    assert.equal(load(...args).length, 3);
  });

  it('supports journal add, reverse-chronological ordering, update, togglePin, delete, and pair isolation', () => {
    const eOld = addJournalEntry(
      'luna',
      'traveler',
      { content: '第一天认识。', date: '2026-11-20', tags: ['初见'], conv: 'c1' },
      opts,
    ).entry;
    const eMid1 = addJournalEntry(
      'luna',
      'traveler',
      { content: '同一天早些时候写下的笔记。', date: '2026-11-29', tags: '设计,架构', conv: 'c2' },
      opts,
    ).entry;
    const eMid2 = addJournalEntry(
      'luna',
      'traveler',
      { content: '同一天更晚时候写下的新笔记。', date: '2026-11-29', pinned: true, tags: ['agy-soul'], conv: 'c3' },
      opts,
    ).entry;
    // Different character pair must stay completely isolated
    addJournalEntry('sora', 'traveler', { content: '茶馆里的秘密日记。', date: '2026-11-29' }, opts);

    const lunaList = listJournalEntries('luna', 'traveler', opts);
    assert.equal(lunaList.length, 3);
    assert.equal(lunaList[2].writtenAt, eOld.writtenAt);
    assert.ok(Number.isFinite(Date.parse(eOld.writtenAt)));
    assert.equal(lunaList[2].date, '2026-11-20');
    // Reverse chronological by date, newest-first within same day
    assert.deepEqual(
      lunaList.map((e) => e.id),
      [eMid2.id, eMid1.id, eOld.id],
    );
    assert.deepEqual(lunaList[1].tags, ['设计', '架构']);

    const soraList = listJournalEntries('sora', 'traveler', opts);
    assert.equal(soraList.length, 1);
    assert.equal(soraList[0].content, '茶馆里的秘密日记。');

    // Update entry
    const updated = updateJournalEntry(
      'luna',
      'traveler',
      eOld.id,
      { content: '第一天认识，聊得很投机。', tags: ['初见', '里程碑'], date: '2026-11-30' },
      opts,
    );
    assert.equal(updated.entry.content, '第一天认识，聊得很投机。');
    assert.deepEqual(updated.entry.tags, ['初见', '里程碑']);
    // Moving date to 2026-11-30 moves it to top
    assert.equal(updated.entries[0].id, eOld.id);

    // Toggle pin (both toggle and explicit boolean)
    const toggledOn = togglePinJournalEntry('luna', 'traveler', eMid1.id, opts);
    assert.equal(toggledOn.entry.pinned, true);
    const toggledOff = togglePinJournalEntry('luna', 'traveler', eMid1.id, false, opts);
    assert.equal(toggledOff.entry.pinned, false);
    const toggledBack = togglePinJournalEntry('luna', 'traveler', eMid1.id, undefined, opts);
    assert.equal(toggledBack.entry.pinned, true);

    // Delete entry
    const delRes = deleteJournalEntry('luna', 'traveler', eMid1.id, opts);
    assert.equal(delRes.deleted, true);
    assert.equal(delRes.entries.length, 2);
    const delMissing = deleteJournalEntry('luna', 'traveler', 'm_missing', opts);
    assert.equal(delMissing.deleted, false);

    // Reject empty content or missing ID on update
    assert.throws(() => addJournalEntry('luna', 'traveler', { content: '   ' }, opts));
    assert.throws(() => updateJournalEntry('luna', 'traveler', 'm_missing', { content: 'x' }, opts));

    // Bundle stats
    saveSharedMemory('traveler', '用户基础事实', opts);
    savePairCoreMemory('luna', 'traveler', '核心印象内容', opts);
    const bundle = getMemoryBundle({ characterId: 'luna', userId: 'traveler' }, opts);
    assert.equal(bundle.shared.exists, true);
    assert.equal(bundle.core.exists, true);
    assert.equal(bundle.stats.sharedChars, '用户基础事实'.length);
    assert.equal(bundle.stats.coreChars, '核心印象内容'.length);
    assert.equal(bundle.stats.journalCount, 2);
    assert.equal(bundle.stats.pinnedCount, 1);
    assert.ok(bundle.stats.latestUpdatedAt);
  });

  it('evaluates isPendingReflectionEffective cleanly under single-writer ack and memory mtime rules', () => {
    const tPending = '2026-11-29T02:00:00.000Z';
    const tBefore = '2026-11-29T01:55:00.000Z';
    const tAfter = '2026-11-29T02:05:00.000Z';

    // Not pending -> false
    assert.equal(
      isPendingReflectionEffective({
        runtime: { conversationId: 'c1', pendingReflection: false, pendingReflectionAt: tPending },
        bindings: { conversations: {} },
        characterId: 'luna',
        userId: 'traveler',
        opts,
      }),
      false,
    );

    // Pending with no ack and no newer memory -> true
    assert.equal(
      isPendingReflectionEffective({
        runtime: { conversationId: 'c1', pendingReflection: true, pendingReflectionAt: tPending },
        bindings: { conversations: {} },
        characterId: 'luna',
        userId: 'traveler',
        opts,
      }),
      true,
    );

    // Ack older than pendingReflectionAt -> still true
    assert.equal(
      isPendingReflectionEffective({
        runtime: { conversationId: 'c1', pendingReflection: true, pendingReflectionAt: tPending },
        bindings: { conversations: { c1: { reflectionAckAt: tBefore } } },
        characterId: 'luna',
        userId: 'traveler',
        opts,
      }),
      true,
    );

    // Ack >= pendingReflectionAt -> false
    assert.equal(
      isPendingReflectionEffective({
        runtime: { conversationId: 'c1', pendingReflection: true, pendingReflectionAt: tPending },
        bindings: { conversations: { c1: { reflectionAckAt: tAfter } } },
        characterId: 'luna',
        userId: 'traveler',
        opts,
      }),
      false,
    );

    // Saving memory after pendingReflectionAt clears effective pending even without reflectionAckAt
    saveSharedMemory('traveler', '刚刚写入的新事实', opts);
    assert.equal(
      isPendingReflectionEffective({
        runtime: { conversationId: 'c1', pendingReflection: true, pendingReflectionAt: '2020-01-01T00:00:00.000Z' },
        bindings: { conversations: {} },
        characterId: 'luna',
        userId: 'traveler',
        opts,
      }),
      false,
    );

    // Memory older than pendingReflectionAt does NOT clear pending
    const sharedPath = getSharedMemory('traveler', opts).filePath;
    const oldDate = new Date('2025-01-01T00:00:00.000Z');
    fs.utimesSync(sharedPath, oldDate, oldDate);
    assert.equal(
      isPendingReflectionEffective({
        runtime: { conversationId: 'c1', pendingReflection: true, pendingReflectionAt: tPending },
        bindings: { conversations: {} },
        characterId: 'luna',
        userId: 'traveler',
        opts,
      }),
      true,
    );
  });

  it('builds budget-capped memory snapshots respecting 35%/35% caps, pinned-first priority, and clean entry boundaries', () => {
    const resolved = {
      active: true,
      characterId: 'luna',
      userId: 'traveler',
      character: { id: 'luna', name: '露娜' },
      user: { id: 'traveler', name: '旅人' },
    };

    // Disabled -> empty
    const disabledSnap = buildMemorySnapshot({
      resolved,
      settings: { ...DEFAULT_SETTINGS, memoryEnabled: false },
      opts,
    });
    assert.equal(disabledSnap.enabled, false);
    assert.equal(disabledSnap.memoryBlock, '');
    assert.equal(disabledSnap.memorySnapshotHash, '');

    // Oversized shared + core + multiple pinned & recent entries under tight 600-char budget
    saveSharedMemory('traveler', '共享事实。'.repeat(120), opts); // 600 chars > 35% of 600 (210)
    savePairCoreMemory('luna', 'traveler', '核心印象。'.repeat(120), opts); // 600 chars > 35% of 600 (210)

    const pinnedEntry = addJournalEntry(
      'luna',
      'traveler',
      { content: '置顶约定：周日不熬夜。', date: '2026-11-10', pinned: true, tags: ['约定'] },
      opts,
    ).entry;
    const recent1 = addJournalEntry(
      'luna',
      'traveler',
      { content: '最近日记一：完成内存引擎。', date: '2026-11-29' },
      opts,
    ).entry;
    const recent2 = addJournalEntry(
      'luna',
      'traveler',
      { content: '最近日记二：这是一段故意写得很长很长的内容，用来验证预算不足时绝不会被拦腰截断半句话。'.repeat(3), date: '2026-11-28' },
      opts,
    ).entry;

    const snap = buildMemorySnapshot({
      resolved,
      settings: { ...DEFAULT_SETTINGS, memoryMaxChars: 600, memoryRecentJournalCount: 5 },
      opts,
    });

    assert.equal(snap.enabled, true);
    assert.equal(snap.truncated, true);
    assert.ok(snap.charCount <= 600, `Expected <= 600 chars, got ${snap.charCount}`);
    assert.equal(snap.charCount, snap.memoryBlock.length);
    assert.ok(snap.memorySnapshotHash.length === 64);
    assert.equal(snap.stats.sharedIncluded, true);
    assert.equal(snap.stats.coreIncluded, true);
    assert.equal(snap.stats.pinnedIncluded, 1);
    assert.equal(snap.stats.recentIncluded, 1);
    assert.deepEqual(snap.includedIds, [pinnedEntry.id, recent1.id]);
    // recent2 did NOT fit -> completely omitted rather than chopped mid-sentence!
    assert.equal(snap.memoryBlock.includes('最近日记二'), false);
    assert.equal(snap.memoryBlock.includes(recent2.content.slice(0, 10)), false);

    // Pinned entry appears before recent entry in block, with clean English section headers
    assert.ok(snap.memoryBlock.includes('### Shared User Facts'));
    assert.ok(snap.memoryBlock.includes('### Core Impressions & Agreements'));
    assert.ok(snap.memoryBlock.includes('### First-Person Journal'));
    assert.ok(
      snap.memoryBlock.indexOf('置顶约定') < snap.memoryBlock.indexOf('最近日记一'),
    );

    // Updating memory changes memorySnapshotHash deterministically
    const hashBefore = snap.memorySnapshotHash;
    addJournalEntry('luna', 'traveler', { content: '新的置顶。', date: '2026-11-30', pinned: true }, opts);
    const snap2 = buildMemorySnapshot({
      resolved,
      settings: { ...DEFAULT_SETTINGS, memoryMaxChars: 3200, memoryRecentJournalCount: 5 },
      opts,
    });
    assert.notEqual(snap2.memorySnapshotHash, hashBefore);
  });

  it('counts one short CJK word once and accepts an unambiguous cue in an explicit recall question', () => {
    const resolved = { active: true, characterId: 'studio', userId: null };
    const match = lastUserInput => findMemoryFlashback({ resolved, lastUserInput, opts });
    addJournalEntry('studio', null, { content: '一起在天文馆看过流星，买了门票。' }, opts);
    addJournalEntry('studio', null, { content: 'カモミールを選んだ。' }, opts);
    assert.equal(match('给天文馆设计一张海报。'), null);
    assert.equal(match('カモミールの産地はどこですか'), null);
    assert.match(match('还记得那座天文馆吗？').text, /流星/);
    assert.match(match('上次流星在哪里？').text, /天文馆/);
    assert.match(match('天文馆还有门票吗？').text, /天文馆/);
    addJournalEntry('studio', null, { content: '第一次独自去看流星。' }, opts);
    assert.equal(match('上次流星在哪里？'), null);
    addJournalEntry('studio', null, { content: '我喜欢散步时听歌。' }, opts);
    assert.match(match('散步时适合听什么？').text, /听歌/);
    assert.equal(match('この本を読んだっけ？'), null);
  });

  it('uses a unique paraphrase only in shared questions or with independent evidence', () => {
    const resolved = { active: true, characterId: 'studio' };
    const match = (lastUserInput, extra) => findMemoryFlashback({ resolved, lastUserInput, opts, ...extra });
    const add = (content, tags) => addJournalEntry('studio', null, { content, tags }, opts).entry;
    const early = add('约定在日出前到码头。');
    add('月报最后一段保留读者来信。');
    add('Our codeword for changing topics was violet.');
    add('地図を持って歌を歌った。');
    add('先检查旧文件。', ['蓝色抽屉']);
    assert.equal(match('给太阳升起的场景配一张图片'), null);
    assert.equal(match('每个月总结有哪些模板？'), null);
    assert.equal(match('Add a signal to the transport module.'), null);
    assert.equal(match('地図はありますか？'), null);
    assert.equal(match('何を歌うんだっけ？'), null);
    assert.equal(match('我们为什么没有买那把机械的？'), null);
    assert.match(match('太阳升起时我们去哪儿？').text, /到码头/);
    assert.equal(match('太阳升起时我们去哪儿？', { alreadyLoadedIds: [early.id] }), null);
    assert.match(match('每月小结的收尾有哪些内容？').text, /读者来信/);
    assert.match(match('What was our cue for a different topic?').text, /violet/);
    assert.match(match('何を持つ、何を歌うんだっけ？').text, /地図/);
    assert.match(match('还记得蓝色抽屉吗？').text, /旧文件/);
    add('参加了海边的日出活动。');
    assert.equal(match('太阳升起时我们去哪儿？'), null);
  });

  it('centers a paraphrase on evidence even late in a long handwritten journal', () => {
    const resolved = { active: true, characterId: 'studio' };
    addJournalEntry('studio', null, { content: '长篇。'.repeat(400) + '日落时去西桥。' }, opts);
    const hit = findMemoryFlashback({ resolved, lastUserInput: '太阳下山后我们准备去哪儿？', opts });
    assert.match(hit.text, /西桥/);
    assert.ok(hit.text.length < 800);
  });

  it('retrieves zero-dep flashbacks by tag (+3) and >=2 keywords (+1), excludes loaded/flashed IDs, and caps at 2', () => {
    const resolved = {
      active: true,
      characterId: 'luna',
      userId: 'traveler',
      character: { id: 'luna', name: '露娜' },
      user: { id: 'traveler', name: '旅人' },
    };

    const eLoaded = addJournalEntry(
      'luna',
      'traveler',
      { content: '已经在快照里的架构日记。', date: '2026-11-29', tags: ['sqlite'] },
      opts,
    ).entry;
    const eTagMatch = addJournalEntry(
      'luna',
      'traveler',
      { content: '那晚我们一起调了数据库读取速度。', date: '2026-11-20', tags: ['sqlite', '性能'] },
      opts,
    ).entry;
    const eKeywordMatch = addJournalEntry(
      'luna',
      'traveler',
      { content: '讨论了缓存命中率和索引优化方案，避免重复查询。', date: '2026-11-18', tags: ['数据库'] },
      opts,
    ).entry;
    const eThirdMatch = addJournalEntry(
      'luna',
      'traveler',
      { content: '之前也试过 sqlite 缓存策略。', date: '2026-11-15', tags: ['sqlite'] },
      opts,
    ).entry;
    addJournalEntry(
      'luna',
      'traveler',
      { content: '去楼下买了拿铁咖啡。', date: '2026-11-10', tags: ['日常'] },
      opts,
    );

    // Exact tag match + keyword match -> returns top 2, excludes alreadyLoadedIds
    const fb1 = findMemoryFlashback({
      resolved,
      settings: DEFAULT_SETTINGS,
      runtime: { flashedMemoryIds: [] },
      lastUserInput: '帮我看看 sqlite 的缓存优化和性能',
      alreadyLoadedIds: [eLoaded.id],
      opts,
    });
    assert.ok(fb1);
    assert.equal(fb1.count, 2);
    assert.equal(fb1.entries.length, 2);
    assert.equal(fb1.ids.includes(eLoaded.id), false);
    assert.equal(fb1.ids[0], eTagMatch.id); // highest score (2 tag matches + keywords)
    assert.ok(fb1.text.startsWith('<soul_flashback>'));
    assert.ok(fb1.text.includes('Related memories from past journal entries'));
    assert.ok(fb1.text.endsWith('</soul_flashback>'));

    // Once those IDs are in runtime.flashedMemoryIds, they will NOT flash again
    const fb2 = findMemoryFlashback({
      resolved,
      settings: DEFAULT_SETTINGS,
      runtime: { flashedMemoryIds: fb1.ids },
      lastUserInput: '帮我看看 sqlite 的缓存优化和性能',
      alreadyLoadedIds: [eLoaded.id],
      opts,
    });
    assert.ok(fb2);
    assert.equal(fb2.ids.includes(eTagMatch.id), false);
    assert.equal(fb2.ids.includes(fb1.ids[1]), false);
    // Remaining qualifying entry (either eKeywordMatch or eThirdMatch) flashes once
    assert.ok(fb2.ids.includes(eKeywordMatch.id) || fb2.ids.includes(eThirdMatch.id));

    // Only 1 weak keyword hit without tag match -> below threshold -> null
    const fbLow = findMemoryFlashback({
      resolved,
      settings: DEFAULT_SETTINGS,
      runtime: { flashedMemoryIds: [] },
      lastUserInput: '今天去买了一杯拿铁',
      alreadyLoadedIds: [],
      opts,
    });
    assert.equal(fbLow, null);

    // 2 distinct Chinese bigrams ("拿铁" + "咖啡") without tag match -> qualifies!
    const fbTwoKeywords = findMemoryFlashback({
      resolved,
      settings: DEFAULT_SETTINGS,
      runtime: { flashedMemoryIds: [] },
      lastUserInput: '楼下那家拿铁咖啡还开着吗',
      alreadyLoadedIds: [],
      opts,
    });
    assert.ok(fbTwoKeywords);
    assert.equal(fbTwoKeywords.count, 1);
    assert.match(fbTwoKeywords.text, /拿铁咖啡/);

    // A retired per-feature switch cannot override the active memory setting.
    assert.ok(findMemoryFlashback({ resolved, settings: { ...DEFAULT_SETTINGS, memoryFlashbackEnabled: false },
      runtime: { flashedMemoryIds: [] }, lastUserInput: '楼下那家拿铁咖啡还开着吗', alreadyLoadedIds: [], opts }));
    const fbDisabled = findMemoryFlashback({
      resolved,
      settings: { ...DEFAULT_SETTINGS, memoryEnabled: false },
      runtime: { flashedMemoryIds: [] },
      lastUserInput: '楼下那家拿铁咖啡还开着吗',
      alreadyLoadedIds: [],
      opts,
    });
    assert.equal(fbDisabled, null);
  });
});
