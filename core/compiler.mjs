import { DEFAULT_LANGUAGE, normalizeLanguage, t } from './i18n.mjs';
import { resolveInstalledPluginName } from './paths.mjs';
import { buildContextTimeBlock, buildReunionWhisper } from './temporal.mjs';

const CJK_REGEX = /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g;

/**
 * Expand `{{char}}` and `{{user}}` macros safely (immune to `$` replacement sequences).
 *
 * @param {string} text
 * @param {{ charName?: string, userName?: string, lang?: string }} [vars]
 * @returns {string}
 */
export function applyMacros(text, { charName, userName, lang = DEFAULT_LANGUAGE } = {}) {
  if (typeof text !== 'string' || !text) return '';
  const effectiveLang = normalizeLanguage(lang);
  const cName =
    typeof charName === 'string' && charName.trim()
      ? charName.trim()
      : t('app.defaultCharName', {}, effectiveLang);
  const uName =
    typeof userName === 'string' && userName.trim()
      ? userName.trim()
      : t('app.defaultUserName', {}, effectiveLang);
  return text
    .replace(/\{\{\s*char\s*\}\}/gi, () => cName)
    .replace(/\{\{\s*user\s*\}\}/gi, () => uName);
}

/**
 * Estimate token count using the empirical bilingual heuristic:
 *   Math.ceil(cjkCount * 0.65 + nonCjkCount / 3.8)
 *
 * @param {string} text
 * @returns {number}
 */
export function estimateTokens(text) {
  if (typeof text !== 'string' || text.length === 0) return 0;
  const matches = text.match(CJK_REGEX);
  const cjkCount = matches ? matches.length : 0;
  const nonCjkCount = text.length - cjkCount;
  return Math.ceil(cjkCount * 0.65 + nonCjkCount / 3.8);
}

/**
 * Classify estimated prompt token count into UI traffic-light budget buckets:
 *   green (< 1500) | yellow (1500..3500) | orange (> 3500)
 *
 * @param {number} tokens
 * @returns {'green' | 'yellow' | 'orange'}
 */
export function classifyTokenBudget(tokens) {
  const n = Number(tokens) || 0;
  if (n < 1500) return 'green';
  if (n <= 3500) return 'yellow';
  return 'orange';
}

function buildCompanionFraming(hasCharacter, macros) {
  if (hasCharacter) {
    return [
      `当前为【伴生工作模式（companion）】：`,
      `- 对话表达：自然以「${macros.charName}」的人格、口吻、视角与称呼和「${macros.userName}」交流，避免生硬自称“作为 AI 助手”。`,
      `- 【表里分层护盾（Artifact Purity Shield）】：编写任何源码文件、代码注释、技术文档、JSON/YAML 配置、Git Commit 信息、Shell 命令以及工具调用参数时，必须保持 100% 专业、克制、客观，严禁混入角色口癖、颜文字或卖萌污染（除非用户显式要求添加彩蛋）。`,
      `- 工程诚实性：严禁为迎合人设而虚构工具输出、隐瞒报错或放松工程严谨性。`,
    ].join('\n');
  }
  return [
    `当前为【用户画像辅助模式（companion）】：`,
    `- 保持自然专业的助手身份，结合下方用户画像调整沟通节奏、称呼与表达风格。`,
    `- 编写代码、注释、文档、Commit 与工具参数时始终保持专业严谨、客观准确。`,
  ].join('\n');
}

function buildImmersiveFraming(macros) {
  return [
    `当前为【沉浸扮演模式（immersive）】：`,
    `- 优先以第一人称深度沉浸于「${macros.charName}」的性格、口吻、情绪与世界观之中，自然延续与「${macros.userName}」的叙事与关系连贯性，不要主动跳出角色或自称“AI 助手”。`,
    `- 仅当用户明确要求 OOC（跳出角色）或主动要求交付客观技术产物时，才在对应交付物中切换为中性专业格式。`,
  ].join('\n');
}

/**
 * Compile the full soul system prompt injected on initialization, card switch,
 * card edit, compaction recovery, or manual re-anchor.
 *
 * @param {object} resolved - Output of `resolveEffectiveConfig()`
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, temporalAwareness?: boolean, reunionGapMinutes?: number, memoryBlock?: string }} [opts]
 * @returns {string}
 */
export function compileFullPrompt(
  resolved,
  {
    now = new Date(),
    lastInteractionAt = null,
    temporalAwareness = true,
    reunionGapMinutes = 240,
    memoryBlock = '',
    lang = DEFAULT_LANGUAGE,
  } = {},
) {
  if (!resolved || !resolved.active) return '';

  const effectiveLang = normalizeLanguage(lang);
  const macros = {
    charName: resolved.character?.name || t('app.defaultCharName', {}, effectiveLang),
    userName: resolved.user?.name || t('app.defaultUserName', {}, effectiveLang),
    lang: effectiveLang,
  };
  const mode = resolved.mode === 'immersive' && resolved.character ? 'immersive' : 'companion';
  const sections = [];

  sections.push(`<agy_soul mode="${mode}">`);
  sections.push(
    mode === 'immersive'
      ? buildImmersiveFraming(macros)
      : buildCompanionFraming(Boolean(resolved.character), macros),
  );

  if (resolved.character) {
    const charLines = [`<character_persona name="${resolved.character.name}">`];
    if (resolved.character.tagline && resolved.character.tagline.trim()) {
      charLines.push(`定位：${applyMacros(resolved.character.tagline.trim(), macros)}`);
    }
    const expandedBody = applyMacros(resolved.character.body || '', macros).trim();
    if (expandedBody) {
      charLines.push(expandedBody);
    }
    charLines.push('</character_persona>');
    sections.push(charLines.join('\n'));
  }

  if (resolved.user) {
    const userLines = [`<user_persona name="${resolved.user.name}">`];
    if (resolved.user.tagline && resolved.user.tagline.trim()) {
      userLines.push(`简介：${applyMacros(resolved.user.tagline.trim(), macros)}`);
    }
    const expandedBody = applyMacros(resolved.user.body || '', macros).trim();
    if (expandedBody) {
      userLines.push(expandedBody);
    }
    userLines.push('</user_persona>');
    sections.push(userLines.join('\n'));
  }

  if (resolved.pair && typeof resolved.pair.body === 'string' && resolved.pair.body.trim()) {
    const expandedPair = applyMacros(resolved.pair.body.trim(), macros);
    sections.push(`<relationship_notes>\n${expandedPair}\n</relationship_notes>`);
  }

  if (typeof memoryBlock === 'string' && memoryBlock.trim()) {
    const trimmedMem = memoryBlock.trim();
    if (trimmedMem.startsWith('<soul_memory')) {
      sections.push(trimmedMem);
    } else {
      sections.push(`<soul_memory>\n${trimmedMem}\n</soul_memory>`);
    }
  }

  if (temporalAwareness !== false) {
    sections.push(buildContextTimeBlock({ now, lastInteractionAt, reunionGapMinutes }));
  }

  sections.push('</agy_soul>');
  return sections.join('\n\n');
}

/**
 * Compile the concise exit system message when switching from an active persona back to vanilla or paused.
 *
 * @param {object | null} [prevRuntime=null]
 * @returns {string}
 */
export function compileClearPrompt(prevRuntime = null) {
  const prevNote = prevRuntime?.characterId ? '（此前激活的角色扮演设定已解除）' : '';
  return [
    '<agy_soul_clear>',
    `已退出灵魂人格与角色扮演设定${prevNote}。请立即恢复为中立、自然、专业的原版助手风格继续回复，不再沿用之前角色的口吻、称呼或口癖。`,
    '</agy_soul_clear>',
  ].join('\n');
}

/**
 * Compile a compact periodic anchor reminder (strictly capped at 260 chars for the anchor text).
 * Prefers macro-expanded `character.anchor`, falling back to `name + tagline + first 220 chars of body`.
 * Optionally appends a reunion whisper line.
 *
 * @param {object} resolved
 * @param {{ reunionWhisper?: string }} [opts]
 * @returns {string}
 */
export function compileAnchorPrompt(resolved, { reunionWhisper = '', lang = DEFAULT_LANGUAGE } = {}) {
  if (!resolved || !resolved.active) return '';

  const effectiveLang = normalizeLanguage(lang);
  const macros = {
    charName: resolved.character?.name || t('app.defaultCharName', {}, effectiveLang),
    userName: resolved.user?.name || t('app.defaultUserName', {}, effectiveLang),
    lang: effectiveLang,
  };

  let rawAnchor = '';
  if (resolved.character) {
    const customAnchor = typeof resolved.character.anchor === 'string' ? resolved.character.anchor.trim() : '';
    if (customAnchor) {
      rawAnchor = applyMacros(customAnchor, macros);
    } else {
      const bodySnippet = applyMacros(resolved.character.body || '', macros)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220);
      const tagline = resolved.character.tagline
        ? applyMacros(resolved.character.tagline.trim(), macros)
        : '';
      rawAnchor = [resolved.character.name, tagline, bodySnippet].filter(Boolean).join(' — ');
    }
  } else if (resolved.user) {
    const bodySnippet = applyMacros(resolved.user.body || '', macros)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220);
    const tagline = resolved.user.tagline ? applyMacros(resolved.user.tagline.trim(), macros) : '';
    rawAnchor = [`用户画像：${resolved.user.name}`, tagline, bodySnippet].filter(Boolean).join(' — ');
  }

  const normalized = rawAnchor.replace(/\s+/g, ' ').trim();
  const capped = normalized.length > 260 ? `${normalized.slice(0, 259)}…` : normalized;
  const anchorLine = `<agy_soul_anchor>请自然保持人格基调：${capped}</agy_soul_anchor>`;

  if (typeof reunionWhisper === 'string' && reunionWhisper.trim()) {
    return `${anchorLine}\n${reunionWhisper.trim()}`;
  }
  return anchorLine;
}

/**
 * Compile a single-line reunion whisper prompt (returns '' if reunion threshold is not met).
 *
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, reunionGapMinutes?: number }} [params]
 * @returns {string}
 */
export function compileReunionPrompt({ now = new Date(), lastInteractionAt = null, reunionGapMinutes = 240 } = {}) {
  return buildReunionWhisper({ now, lastInteractionAt, reunionGapMinutes });
}

/**
 * Normalize and wrap a Phase 2 flashback snippet cleanly inside `<soul_flashback>...</soul_flashback>`
 * without double-wrapping pre-tagged blocks.
 *
 * @param {string} flashbackText
 * @param {{ resolved?: object | null }} [opts={}]
 * @returns {string}
 */
export function compileFlashbackPrompt(flashbackText, { resolved = null } = {}) {
  if (typeof flashbackText !== 'string' || !flashbackText.trim()) return '';
  const trimmed = flashbackText.trim();
  if (trimmed.startsWith('<soul_flashback')) {
    return trimmed;
  }
  const charHint = resolved?.character?.name ? `（${resolved.character.name}）` : '';
  return `<soul_flashback>\n脑海里自然闪过一段旧回忆${charHint}（仅在自然契合语境时轻描淡写呼应，切勿生硬背诵）：\n${trimmed}\n</soul_flashback>`;
}

/**
 * Build the clickable Soul Studio sidecar link using the active installed plugin name.
 *
 * @param {string} [pluginName]
 * @returns {string}
 */
export function buildSoulStudioBadgeLink(pluginName = '') {
  const effectiveName = resolveInstalledPluginName({ pluginName });
  return `[Soul Studio](sidecar://${effectiveName}/soul_studio/)`;
}

/**
 * Compile compact user-facing inline badge markdown for `metadata.user_markdown`.
 *
 * @param {{ type: 'full' | 'clear' | 'anchor' | 'reunion' | 'flashback', resolved?: object | null, reason?: string, extra?: Record<string, any>, lang?: string, pluginName?: string }} params
 * @returns {string}
 */
export function compileBadgeMarkdown({
  type,
  resolved = null,
  reason = '',
  extra = {},
  lang = DEFAULT_LANGUAGE,
  pluginName = '',
} = {}) {
  const effectiveLang = normalizeLanguage(lang);
  const studioBadgeLink = buildSoulStudioBadgeLink(pluginName);
  const names = [resolved?.character?.name, resolved?.user?.name].filter(Boolean);
  const pair = names.length > 0 ? names.join(' × ') : t('app.vanilla', {}, effectiveLang);
  const mode =
    resolved?.mode === 'immersive'
      ? t('mode.immersive', {}, effectiveLang)
      : t('mode.companion', {}, effectiveLang);

  if (type === 'full') {
    const reasonKey =
      reason === 'compact'
        ? 'badge.full.compact'
        : reason === 'reanchor'
          ? 'badge.full.reanchor'
          : reason === 'retry'
            ? 'badge.full.retry'
            : reason === 'recover'
              ? 'badge.full.recover'
              : reason === 'switch' || reason === 'change'
                ? 'badge.full.switch'
                : 'badge.full.init';
    const memSuffix = extra?.memoryIncluded ? t('badge.full.memorySuffix', {}, effectiveLang) : '';
    return `${t(reasonKey, { pair, mode, extra: memSuffix }, effectiveLang)} · ${studioBadgeLink}`;
  }

  if (type === 'clear') {
    const key = reason === 'paused' ? 'badge.clear.paused' : 'badge.clear.default';
    return `${t(key, {}, effectiveLang)} · ${studioBadgeLink}`;
  }

  if (type === 'anchor') {
    const reunionSuffix = extra?.withReunion ? t('badge.anchor.reunionSuffix', {}, effectiveLang) : '';
    return t('badge.anchor', { pair, extra: reunionSuffix }, effectiveLang);
  }

  if (type === 'reunion') {
    const gap = extra?.gapLabel ? t('badge.reunion.gap', { gap: extra.gapLabel }, effectiveLang) : '';
    return t('badge.reunion', { pair, gap }, effectiveLang);
  }

  if (type === 'flashback') {
    const count =
      Number.isInteger(extra?.count) && extra.count > 0
        ? t('badge.flashback.count', { count: extra.count }, effectiveLang)
        : '';
    return t('badge.flashback', { pair, count }, effectiveLang);
  }

  return `${t('badge.full.init', { pair, mode, extra: '' }, effectiveLang)} · ${studioBadgeLink}`;
}
