import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildContextTimeBlock,
  buildReunionWhisper,
  evaluateReunion,
  formatGapLabel,
  formatLocalTime,
  getTimePeriod,
} from '../core/temporal.mjs';

describe('core/temporal', () => {
  it('maps all 24 hours to the exact 7 English time bands', () => {
    const expected = [
      'late night', 'late night', 'late night', 'late night', 'late night', // 0..4
      'early morning', 'early morning', 'early morning',                     // 5..7
      'morning', 'morning', 'morning', 'morning',                            // 8..11
      'noon', 'noon',                                                        // 12..13
      'afternoon', 'afternoon', 'afternoon', 'afternoon',                    // 14..17
      'evening', 'evening',                                                  // 18..19
      'night', 'night', 'night', 'night',                                    // 20..23
    ];
    for (let h = 0; h < 24; h += 1) {
      assert.equal(getTimePeriod(h), expected[h], `hour ${h}`);
    }
    assert.equal(getTimePeriod(24), 'late night');
    assert.equal(getTimePeriod(-1), 'night');
  });

  it('formats local time with ISO date, weekday, padded HH:MM, and period', () => {
    // Construct local Date: Sunday 2026-11-29 01:35
    const d = new Date(2026, 10, 29, 1, 35, 0);
    assert.equal(formatLocalTime(d), '2026-11-29 Sun 01:35 (late night)');

    const d2 = new Date(2026, 10, 30, 18, 5, 0);
    assert.equal(formatLocalTime(d2), '2026-11-30 Mon 18:05 (evening)');
  });

  it('evaluates reunion threshold for same-day and cross-day boundaries accurately', () => {
    // No lastInteractionAt -> not reunion
    assert.equal(evaluateReunion({ now: new Date(2026, 10, 29, 10, 0), lastInteractionAt: null }).isReunion, false);

    // Future lastInteractionAt (clock skew) -> not reunion
    assert.equal(
      evaluateReunion({ now: new Date(2026, 10, 29, 10, 0), lastInteractionAt: new Date(2026, 10, 29, 11, 0) }).isReunion,
      false,
    );

    // Same day, 239 minutes (< 240) -> false
    const rShort = evaluateReunion({
      now: new Date(2026, 10, 29, 14, 59),
      lastInteractionAt: new Date(2026, 10, 29, 11, 0),
      reunionGapMinutes: 240,
    });
    assert.equal(rShort.isReunion, false);
    assert.equal(rShort.crossedDay, false);
    assert.equal(rShort.gapMinutes, 239);

    // Same day, exactly 240 minutes (>= 240) -> true
    const rExact = evaluateReunion({
      now: new Date(2026, 10, 29, 15, 0),
      lastInteractionAt: new Date(2026, 10, 29, 11, 0),
      reunionGapMinutes: 240,
    });
    assert.equal(rExact.isReunion, true);
    assert.equal(rExact.gapMinutes, 240);
    assert.equal(rExact.gapLabel, '~4 hours');

    // Localized Chinese and Japanese gapLabel for UI badges
    const rExactZh = evaluateReunion({
      now: new Date(2026, 10, 29, 15, 0),
      lastInteractionAt: new Date(2026, 10, 29, 11, 0),
      reunionGapMinutes: 240,
      lang: 'zh-CN',
    });
    assert.equal(rExactZh.gapLabel, '约 4 小时');

    const rExactJa = evaluateReunion({
      now: new Date(2026, 10, 29, 15, 0),
      lastInteractionAt: new Date(2026, 10, 29, 11, 0),
      reunionGapMinutes: 240,
      lang: 'ja',
    });
    assert.equal(rExactJa.gapLabel, '約 4 時間');

    const rExactJaJp = evaluateReunion({
      now: new Date(2026, 10, 29, 15, 0),
      lastInteractionAt: new Date(2026, 10, 29, 11, 0),
      reunionGapMinutes: 240,
      lang: 'ja-JP',
    });
    assert.equal(rExactJaJp.gapLabel, '約 4 時間');

    // Crossed day, 119 minutes (23:01 -> 01:00 next day) -> false
    const rCrossShort = evaluateReunion({
      now: new Date(2026, 10, 30, 1, 0),
      lastInteractionAt: new Date(2026, 10, 29, 23, 1),
      reunionGapMinutes: 240,
    });
    assert.equal(rCrossShort.crossedDay, true);
    assert.equal(rCrossShort.isReunion, false);

    // Crossed day, 120 minutes (23:00 -> 01:00 next day) -> true despite < 240
    const rCrossExact = evaluateReunion({
      now: new Date(2026, 10, 30, 1, 0),
      lastInteractionAt: new Date(2026, 10, 29, 23, 0),
      reunionGapMinutes: 240,
    });
    assert.equal(rCrossExact.crossedDay, true);
    assert.equal(rCrossExact.isReunion, true);
    assert.equal(rCrossExact.gapMinutes, 120);
  });

  it('formats trilingual gap labels and generates English context_time blocks and graduated reunion whispers', () => {
    assert.equal(formatGapLabel(45), '~45 min');
    assert.equal(formatGapLabel(150), '~2 hours 30 min');
    assert.equal(formatGapLabel(48 * 60), '~2 days');
    assert.equal(formatGapLabel(45, 'zh-CN'), '约 45 分钟');
    assert.equal(formatGapLabel(150, 'zh-CN'), '约 2 小时 30 分钟');
    assert.equal(formatGapLabel(48 * 60, 'zh-CN'), '约 2 天');
    assert.equal(formatGapLabel(45, 'ja'), '約 45 分');
    assert.equal(formatGapLabel(120, 'ja'), '約 2 時間');
    assert.equal(formatGapLabel(150, 'ja'), '約 2 時間 30 分');
    assert.equal(formatGapLabel(48 * 60, 'ja'), '約 2 日');
    assert.equal(formatGapLabel(48 * 60 + 180, 'ja'), '約 2 日 3 時間');
    assert.equal(formatGapLabel(10 * 24 * 60, 'ja'), '約 10 日');

    const now = new Date(2026, 10, 29, 21, 10);
    const recent = new Date(2026, 10, 29, 20, 30);
    const sameDayGap = new Date(2026, 10, 29, 15, 0);
    const nextDayGap = new Date(2026, 10, 28, 20, 0);
    const multiDayGap = new Date(2026, 10, 25, 20, 0);

    const blockRecent = buildContextTimeBlock({ now, lastInteractionAt: recent });
    assert.ok(blockRecent.startsWith('<context_time>'));
    assert.ok(blockRecent.includes('2026-11-29 Sun 21:10 (night)'));
    assert.ok(blockRecent.includes('never announce the clock mechanically'));
    assert.equal(blockRecent.includes('since last interaction'), false);

    const blockOld = buildContextTimeBlock({ now, lastInteractionAt: nextDayGap });
    assert.ok(blockOld.includes('since last interaction'));
    assert.ok(blockOld.includes('(crossed day)'));

    assert.equal(buildReunionWhisper({ now, lastInteractionAt: recent }), '');

    const whisperSameDay = buildReunionWhisper({ now, lastInteractionAt: sameDayGap });
    assert.ok(whisperSameDay.startsWith('<context_time>'));
    assert.ok(whisperSameDay.includes('reflect the pause lightly'));
    assert.equal(whisperSameDay.includes('\n'), false);

    const whisperNextDay = buildReunionWhisper({ now, lastInteractionAt: nextDayGap });
    assert.ok(whisperNextDay.includes('A new day has passed'));
    assert.ok(whisperNextDay.includes('(crossed day)'));
    assert.equal(whisperNextDay.includes('\n'), false);

    const whisperMultiDay = buildReunionWhisper({ now, lastInteractionAt: multiDayGap });
    assert.ok(whisperMultiDay.includes('It has been several days'));
    assert.equal(whisperMultiDay.includes('\n'), false);
  });
});
