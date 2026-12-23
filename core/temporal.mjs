import { DEFAULT_LANGUAGE, normalizeLanguage } from './i18n.mjs';

const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Coerce a Date, ISO string, or epoch millisecond number into a valid Date (or null).
 *
 * @param {Date | string | number | null | undefined} input
 * @returns {Date | null}
 */
function toDate(input) {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'string' || typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Map a local hour (0-23) to one of the 7 English time bands:
 *   late night 00-05 | early morning 05-08 | morning 08-12 | noon 12-14 |
 *   afternoon 14-18 | evening 18-20 | night 20-24
 *
 * @param {number} hour
 * @returns {string}
 */
export function getTimePeriod(hour) {
  const n = Number(hour);
  const h = Number.isFinite(n) ? ((Math.floor(n) % 24) + 24) % 24 : 0;
  if (h < 5) return 'late night';
  if (h < 8) return 'early morning';
  if (h < 12) return 'morning';
  if (h < 14) return 'noon';
  if (h < 18) return 'afternoon';
  if (h < 20) return 'evening';
  return 'night';
}

// Calendar labels in prompts and journal metadata use the machine's local day.
// Stored timestamps remain UTC so evidence can still be ordered unambiguously.
export function formatLocalDate(value = new Date()) {
  const d = toDate(value);
  if (!d) return '';
  const yyyy = String(d.getFullYear()).padStart(4, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return [yyyy, mo, dd].join('-');
}

/**
 * Format a Date into compact local ISO-date + weekday + time + period:
 * e.g. `2026-11-29 Sun 01:35 (late night)`.
 * Including the ISO date lets the model align `[YYYY-MM-DD]` journal entries accurately.
 *
 * @param {Date | string | number} [now=new Date()]
 * @returns {string}
 */
export function formatLocalTime(now = new Date()) {
  const d = toDate(now) ?? new Date();
  const weekday = WEEKDAYS_EN[d.getDay()];
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const period = getTimePeriod(d.getHours());
  return `${formatLocalDate(d)} ${weekday} ${hh}:${mm} (${period})`;
}

/**
 * Format an elapsed duration in minutes as a natural phrase.
 * Defaults to English (used inside injected prompts); pass `'zh-CN'` or `'ja'` for localized UI badges.
 *
 * @param {number} gapMinutes
 * @param {string} [lang='en']
 * @returns {string}
 */
export function formatGapLabel(gapMinutes, lang = DEFAULT_LANGUAGE) {
  if (!Number.isFinite(gapMinutes) || gapMinutes < 1) return '';
  const minsTotal = Math.floor(gapMinutes);
  const normalized = normalizeLanguage(lang);

  if (minsTotal < 60) {
    if (normalized === 'zh-CN') return `约 ${minsTotal} 分钟`;
    if (normalized === 'ja') return `約 ${minsTotal} 分`;
    return `~${minsTotal} min`;
  }
  if (minsTotal < 24 * 60) {
    const hours = Math.floor(minsTotal / 60);
    const remMins = minsTotal % 60;
    if (normalized === 'zh-CN') {
      if (remMins < 10) return `约 ${hours} 小时`;
      return `约 ${hours} 小时 ${remMins} 分钟`;
    }
    if (normalized === 'ja') {
      if (remMins < 10) return `約 ${hours} 時間`;
      return `約 ${hours} 時間 ${remMins} 分`;
    }
    const hourUnit = hours === 1 ? 'hour' : 'hours';
    if (remMins < 10) return `~${hours} ${hourUnit}`;
    return `~${hours} ${hourUnit} ${remMins} min`;
  }
  if (minsTotal < 7 * 24 * 60) {
    const days = Math.floor(minsTotal / (24 * 60));
    const remHours = Math.floor((minsTotal % (24 * 60)) / 60);
    if (normalized === 'zh-CN') {
      if (remHours === 0) return `约 ${days} 天`;
      return `约 ${days} 天 ${remHours} 小时`;
    }
    if (normalized === 'ja') {
      if (remHours === 0) return `約 ${days} 日`;
      return `約 ${days} 日 ${remHours} 時間`;
    }
    const dayUnit = days === 1 ? 'day' : 'days';
    if (remHours === 0) return `~${days} ${dayUnit}`;
    const hourUnit = remHours === 1 ? 'hour' : 'hours';
    return `~${days} ${dayUnit} ${remHours} ${hourUnit}`;
  }
  const days = Math.round(minsTotal / (24 * 60));
  if (normalized === 'zh-CN') return `约 ${days} 天`;
  if (normalized === 'ja') return `約 ${days} 日`;
  return `~${days} days`;
}

/**
 * Evaluate whether enough silence has passed since lastInteractionAt to trigger a reunion whisper.
 * Rule: isReunion = gapMinutes >= reunionGapMinutes || (crossedDay && gapMinutes >= 120)
 *
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, reunionGapMinutes?: number, lang?: string }} [params]
 * @returns {{ isReunion: boolean, gapMinutes: number, crossedDay: boolean, gapLabel: string }}
 */
export function evaluateReunion({
  now = new Date(),
  lastInteractionAt = null,
  reunionGapMinutes = 240,
  lang = DEFAULT_LANGUAGE,
} = {}) {
  if (!lastInteractionAt) {
    return { isReunion: false, gapMinutes: 0, crossedDay: false, gapLabel: '' };
  }

  const nowDate = toDate(now);
  const lastDate = toDate(lastInteractionAt);
  if (!nowDate || !lastDate) {
    return { isReunion: false, gapMinutes: 0, crossedDay: false, gapLabel: '' };
  }

  const diffMs = nowDate.getTime() - lastDate.getTime();
  if (diffMs <= 0) {
    return { isReunion: false, gapMinutes: 0, crossedDay: false, gapLabel: '' };
  }

  const gapMinutes = Math.floor(diffMs / 60000);
  const crossedDay =
    nowDate.getFullYear() !== lastDate.getFullYear() ||
    nowDate.getMonth() !== lastDate.getMonth() ||
    nowDate.getDate() !== lastDate.getDate();

  const thresholdNum = Number(reunionGapMinutes);
  const threshold = Number.isFinite(thresholdNum) && thresholdNum > 0 ? thresholdNum : 240;
  const isReunion = gapMinutes >= threshold || (crossedDay && gapMinutes >= 120);

  return {
    isReunion,
    gapMinutes,
    crossedDay,
    gapLabel: formatGapLabel(gapMinutes, lang),
  };
}

/**
 * Build the 1-line `<context_time>` block appended to full soul prompt compilations.
 *
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, reunionGapMinutes?: number }} [params]
 * @returns {string}
 */
export function buildContextTimeBlock({ now = new Date(), lastInteractionAt = null, reunionGapMinutes = 240 } = {}) {
  const timeStr = formatLocalTime(now);
  const reunion = evaluateReunion({ now, lastInteractionAt, reunionGapMinutes, lang: 'en' });

  let detail = `Local time: ${timeStr}`;
  if (reunion.isReunion && reunion.gapLabel) {
    detail += `; ${reunion.gapLabel} since last interaction${reunion.crossedDay ? ' (crossed day)' : ''}`;
    return `<context_time>${detail}. Let time awareness and the gap color your tone only when natural; never announce timestamps mechanically.</context_time>`;
  }
  return `<context_time>${detail}. Let time awareness color your tone only when natural; never announce the clock mechanically.</context_time>`;
}

/**
 * Build a lightweight 1-line reunion whisper for steady-state turns after a long absence,
 * graduating the cue by elapsed gap (same-day hours / crossed day / multi-day).
 * Returns empty string if reunion conditions are not met.
 *
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, reunionGapMinutes?: number }} [params]
 * @returns {string}
 */
export function buildReunionWhisper({ now = new Date(), lastInteractionAt = null, reunionGapMinutes = 240 } = {}) {
  const reunion = evaluateReunion({ now, lastInteractionAt, reunionGapMinutes, lang: 'en' });
  if (!reunion.isReunion) return '';

  const timeStr = formatLocalTime(now);
  const crossNote = reunion.crossedDay ? ' (crossed day)' : '';

  let cue;
  if (reunion.gapMinutes >= 48 * 60) {
    cue = 'It has been several days—if the moment fits, acknowledge the reunion briefly in character without announcing exact timestamps.';
  } else if (reunion.crossedDay || reunion.gapMinutes >= 12 * 60) {
    cue = 'A new day has passed—if the moment fits, acknowledge the gap lightly in character without announcing exact timestamps.';
  } else {
    cue = 'If the moment fits, reflect the pause lightly in character without announcing exact timestamps.';
  }

  return `<context_time>Local time: ${timeStr}; ${reunion.gapLabel} since last interaction${crossNote}. ${cue}</context_time>`;
}
