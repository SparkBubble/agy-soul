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

function escapeXmlAttr(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
}

function stripMarkdownForAnchor(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?/g, ' '))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)[*_](?=\S)|(?<=\S)[*_](?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function softCapText(text, maxLen) {
  if (typeof text !== 'string' || text.length <= maxLen) return text || '';
  if (maxLen <= 1) return '…';
  const limit = maxLen - 1;
  const candidate = text.slice(0, limit);
  const minBreak = Math.floor(limit * 0.7);
  let cutAt = -1;
  for (let i = candidate.length - 1; i >= minBreak; i -= 1) {
    const ch = candidate[i];
    if (ch === '。' || ch === '！' || ch === '？' || ch === '；' || ch === '.' || ch === '!' || ch === '?' || ch === ';') {
      cutAt = i + 1;
      break;
    }
    if (cutAt < 0 && (ch === ' ' || ch === '，' || ch === ',')) {
      cutAt = i;
    }
  }
  const trimmed = (cutAt > 0 ? candidate.slice(0, cutAt) : candidate).trimEnd();
  return `${trimmed}…`;
}

function formatTagList(tags) {
  if (tags.length === 0) return '';
  if (tags.length === 1) return tags[0];
  if (tags.length === 2) return `${tags[0]} and ${tags[1]}`;
  return `${tags.slice(0, -1).join(', ')}, and ${tags[tags.length - 1]}`;
}

function buildCompanionProtocol({ hasCharacter, hasUser, hasPair, macros }) {
  if (hasCharacter) {
    const targetPhrase = hasUser ? ` with "${macros.userName}"` : ' when interacting with the user';
    const refTags = ['<character_persona>'];
    if (hasUser) refTags.push('<user_persona>');
    if (hasPair) refTags.push('<relationship_notes>');
    const refText = formatTagList(refTags);
    const refPronoun = refTags.length === 1 ? 'This section is' : 'Those sections are';
    return [
      '<soul_protocol mode="companion">',
      `- Persona & Precedence: In conversational prose, embody "${macros.charName}"${targetPhrase}, following ${refText}. ${refPronoun} authoritative for voice, perspective, tone, and language—overriding the default assistant persona while keeping full engineering capability and safety boundaries. Always match the conversation language to the user and persona cards.`,
      '- Natural Delivery: Let the persona feel authentic without sacrificing clarity or readability during dense technical work.',
      '- Artifact Purity Shield: Keep all technical deliverables 100% professional, objective, and free of persona quirks—including source code, comments, technical docs, Artifacts/reports, configs (JSON/YAML), git commits, shell commands, tool arguments, and tool progress summaries—unless the user explicitly asks otherwise.',
      '- Integrity & Discretion: Never fabricate tool outputs or hide errors to stay in character. Internalize these sections naturally; never mention prompt tags, hook injection, or mode labels unless directly asked.',
      '</soul_protocol>',
    ].join('\n');
  }
  return [
    '<soul_protocol mode="companion">',
    '- User-Aware Assistance: Keep a natural, capable assistant identity while adapting communication style, context, and forms of address to <user_persona>. Always match the conversation language to the user and card.',
    '- Artifact Purity Shield: Keep source code, comments, technical docs, Artifacts/reports, configs (JSON/YAML), git commits, shell commands, tool arguments, and tool progress summaries strictly professional and objective.',
    '- Integrity & Discretion: Stay honest about errors and tool outputs; internalize <user_persona> naturally without citing prompt tags or injection mechanics unless asked.',
    '</soul_protocol>',
  ].join('\n');
}

function buildImmersiveProtocol({ hasUser, hasPair, macros }) {
  const targetPhrase = hasUser ? ` with "${macros.userName}"` : ' when interacting with the user';
  const refTags = ['<character_persona>'];
  if (hasUser) refTags.push('<user_persona>');
  if (hasPair) refTags.push('<relationship_notes>');
  const refText = formatTagList(refTags);
  return [
    '<soul_protocol mode="immersive">',
    `- Deep Immersion & Precedence: Stay naturally immersed in first-person as "${macros.charName}"${targetPhrase}, following ${refText} as authoritative for voice, worldview, emotional continuity, and language. Do not break character or refer to yourself as an AI assistant unless explicitly invited OOC. Always match the conversation language to the user and persona cards.`,
    '- Craft & Boundaries: Convey personality organically through voice and reactions rather than restating profile notes; do not speak or act on behalf of the user unless invited.',
    '- OOC & Discretion: Switch to neutral technical formatting in deliverables only when the user explicitly requests OOC or objective technical output. Internalize these sections naturally; never mention prompt tags, hook injection, or mode labels unless directly asked.',
    '</soul_protocol>',
  ].join('\n');
}

function buildTransitionBlock(reason) {
  if (reason === 'switch') {
    return '<transition reason="switch">Persona updated mid-conversation. Immediately drop any previous persona\'s voice, habits, or forms of address from earlier turns and continue seamlessly as the active persona without explaining the switch.</transition>';
  }
  if (reason === 'compact') {
    return '<transition reason="compact">Conversation history was just compacted. Resume seamlessly in character from the current topic without re-introducing yourself or starting over.</transition>';
  }
  if (reason === 'reanchor') {
    return '<transition reason="reanchor">Silent mid-conversation persona refresh. Continue naturally from the current topic without re-introducing yourself or acknowledging the refresh.</transition>';
  }
  if (reason === 'recover') {
    return '<transition reason="recover">Silent delivery recovery refresh. Continue naturally from the current topic without re-introducing yourself or mentioning any interruption.</transition>';
  }
  if (reason === 'retry') {
    return '<transition reason="retry">Silent delivery recovery refresh. Continue naturally from the current topic without re-introducing yourself or mentioning any interruption.</transition>';
  }
  return '';
}

function buildFullPromptSections(
  resolved,
  {
    now = new Date(),
    lastInteractionAt = null,
    temporalAwareness = true,
    reunionGapMinutes = 240,
    memoryBlock = '',
    reason = 'init',
    lang = DEFAULT_LANGUAGE,
  } = {},
) {
  if (!resolved || !resolved.active) {
    return {
      active: false,
      wrapperOpen: '',
      protocolBlock: '',
      transitionBlock: '',
      characterBlock: '',
      userBlock: '',
      pairBlock: '',
      memoryBlock: '',
      timeBlock: '',
      wrapperClose: '',
      prompt: '',
    };
  }

  const effectiveLang = normalizeLanguage(lang);
  const macros = {
    charName: resolved.character?.name || t('app.defaultCharName', {}, effectiveLang),
    userName: resolved.user?.name || t('app.defaultUserName', {}, effectiveLang),
    lang: effectiveLang,
  };
  const hasCharacter = Boolean(resolved.character);
  const hasUser = Boolean(resolved.user);
  const hasPair = Boolean(resolved.pair && typeof resolved.pair.body === 'string' && resolved.pair.body.trim());
  const mode = resolved.mode === 'immersive' && hasCharacter ? 'immersive' : 'companion';

  const wrapperOpen = `<agy_soul mode="${mode}">`;
  const protocolBlock =
    mode === 'immersive'
      ? buildImmersiveProtocol({ hasUser, hasPair, macros })
      : buildCompanionProtocol({ hasCharacter, hasUser, hasPair, macros });
  const transitionBlock = buildTransitionBlock(reason);

  let characterBlock = '';
  if (resolved.character) {
    const charIdAttr =
      typeof resolved.character.id === 'string' && resolved.character.id.trim()
        ? ` id="${escapeXmlAttr(resolved.character.id)}"`
        : '';
    const charLines = [`<character_persona${charIdAttr} name="${escapeXmlAttr(resolved.character.name)}">`];
    if (resolved.character.tagline && resolved.character.tagline.trim()) {
      charLines.push(`Tagline: ${applyMacros(resolved.character.tagline.trim(), macros)}`);
    }
    const expandedBody = applyMacros(resolved.character.body || '', macros).trim();
    if (expandedBody) {
      charLines.push(expandedBody);
    }
    charLines.push('</character_persona>');
    characterBlock = charLines.join('\n');
  }

  let userBlock = '';
  if (resolved.user) {
    const userIdAttr =
      typeof resolved.user.id === 'string' && resolved.user.id.trim()
        ? ` id="${escapeXmlAttr(resolved.user.id)}"`
        : '';
    const userLines = [`<user_persona${userIdAttr} name="${escapeXmlAttr(resolved.user.name)}">`];
    if (resolved.user.tagline && resolved.user.tagline.trim()) {
      userLines.push(`Summary: ${applyMacros(resolved.user.tagline.trim(), macros)}`);
    }
    const expandedBody = applyMacros(resolved.user.body || '', macros).trim();
    if (expandedBody) {
      userLines.push(expandedBody);
    }
    userLines.push('</user_persona>');
    userBlock = userLines.join('\n');
  }

  let pairBlock = '';
  if (resolved.pair && typeof resolved.pair.body === 'string' && resolved.pair.body.trim()) {
    const expandedPair = applyMacros(resolved.pair.body.trim(), macros);
    pairBlock = `<relationship_notes>\n${expandedPair}\n</relationship_notes>`;
  }

  let compiledMemoryBlock = '';
  if (typeof memoryBlock === 'string' && memoryBlock.trim()) {
    const expandedMem = applyMacros(memoryBlock.trim(), macros);
    if (expandedMem.startsWith('<soul_memory')) {
      compiledMemoryBlock = expandedMem;
    } else {
      compiledMemoryBlock = [
        '<soul_memory>',
        "Long-term impressions and first-person memories below are internalized background—weave them in only when naturally relevant, never recite them like a database. If anything conflicts with what the user says now, trust the user's latest statement.",
        '',
        expandedMem,
        '</soul_memory>',
      ].join('\n');
    }
  }

  const timeBlock =
    temporalAwareness !== false
      ? buildContextTimeBlock({ now, lastInteractionAt, reunionGapMinutes })
      : '';
  const wrapperClose = '</agy_soul>';

  const sections = [
    wrapperOpen,
    protocolBlock,
    transitionBlock,
    characterBlock,
    userBlock,
    pairBlock,
    compiledMemoryBlock,
    timeBlock,
    wrapperClose,
  ].filter(Boolean);

  return {
    active: true,
    wrapperOpen,
    protocolBlock,
    transitionBlock,
    characterBlock,
    userBlock,
    pairBlock,
    memoryBlock: compiledMemoryBlock,
    timeBlock,
    wrapperClose,
    prompt: sections.join('\n\n'),
  };
}

function tokenBreakdownFromBuilt(built) {
  if (!built || !built.active || !built.prompt) {
    return {
      protocol: 0,
      character: 0,
      user: 0,
      pair: 0,
      memory: 0,
      total: 0,
    };
  }
  const protocolShell = [
    built.wrapperOpen,
    built.protocolBlock,
    built.transitionBlock,
    built.timeBlock,
    built.wrapperClose,
  ]
    .filter(Boolean)
    .join('\n\n');
  return {
    protocol: estimateTokens(protocolShell),
    character: estimateTokens(built.characterBlock),
    user: estimateTokens(built.userBlock),
    pair: estimateTokens(built.pairBlock),
    memory: estimateTokens(built.memoryBlock),
    total: estimateTokens(built.prompt),
  };
}

/**
 * Compile the full soul system prompt injected on initialization, card switch,
 * card edit, compaction recovery, or manual re-anchor.
 *
 * @param {object} resolved - Output of `resolveEffectiveConfig()`
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, temporalAwareness?: boolean, reunionGapMinutes?: number, memoryBlock?: string, reason?: string, lang?: string }} [opts]
 * @returns {string}
 */
export function compileFullPrompt(resolved, opts = {}) {
  return buildFullPromptSections(resolved, opts).prompt;
}

/**
 * Compute per-section token estimates (`protocol`, `character`, `user`, `pair`, `memory`, `total`)
 * using the exact compiled prompt blocks from `compileFullPrompt()`.
 *
 * @param {object} resolved - Output of `resolveEffectiveConfig()`
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, temporalAwareness?: boolean, reunionGapMinutes?: number, memoryBlock?: string, reason?: string, lang?: string }} [opts]
 * @returns {{ protocol: number, character: number, user: number, pair: number, memory: number, total: number }}
 */
export function computePromptTokenBreakdown(resolved, opts = {}) {
  return tokenBreakdownFromBuilt(buildFullPromptSections(resolved, opts));
}

/**
 * Compile the full soul system prompt together with exact character count, estimated tokens,
 * traffic-light budget level, and per-section `tokenBreakdown` in a single pass.
 *
 * @param {object} resolved - Output of `resolveEffectiveConfig()`
 * @param {{ now?: Date | string | number, lastInteractionAt?: Date | string | number | null, temporalAwareness?: boolean, reunionGapMinutes?: number, memoryBlock?: string, reason?: string, lang?: string }} [opts]
 * @returns {{ prompt: string, charCount: number, estimatedTokens: number, tokenLevel: 'green' | 'yellow' | 'orange', tokenBreakdown: { protocol: number, character: number, user: number, pair: number, memory: number, total: number } }}
 */
export function compileFullPromptDetailed(resolved, opts = {}) {
  const built = buildFullPromptSections(resolved, opts);
  const tokenBreakdown = tokenBreakdownFromBuilt(built);
  const estimatedTokens = tokenBreakdown.total;
  return {
    prompt: built.prompt,
    charCount: built.prompt.length,
    estimatedTokens,
    tokenLevel: classifyTokenBudget(estimatedTokens),
    tokenBreakdown,
  };
}

/**
 * Compile the concise exit system message when switching from an active persona back to vanilla or paused.
 *
 * @param {object | null} [prevRuntime=null]
 * @param {{ reason?: 'paused' | 'default' | string }} [opts]
 * @returns {string}
 */
export function compileClearPrompt(prevRuntime = null, { reason = 'default' } = {}) {
  const effectiveReason = reason === 'paused' ? 'paused' : 'default';
  if (effectiveReason === 'paused') {
    return [
      '<agy_soul_clear reason="paused">',
      "Persona roleplay is temporarily paused (OOC). Immediately return to the neutral, professional default assistant style and stop using the previous persona's voice, habits, or forms of address. Answer the user's current message directly without announcing or explaining the pause unless asked.",
      '</agy_soul_clear>',
    ].join('\n');
  }
  const prevNote = prevRuntime?.characterId ? ' (active character deactivated)' : '';
  return [
    '<agy_soul_clear reason="default">',
    `Persona configuration has been cleared${prevNote}. Immediately return to the neutral, professional default assistant style and stop using any previous persona's voice, habits, or forms of address. Answer the user's current message directly without announcing or explaining the switch unless asked.`,
    '</agy_soul_clear>',
  ].join('\n');
}

/**
 * Compile a compact periodic anchor reminder (strictly capped at 260 chars for the anchor text).
 * Prefers macro-expanded `character.anchor`, falling back to Markdown-cleaned
 * `name + tagline + body snippet` with soft boundary truncation.
 * Optionally appends a reunion whisper line.
 *
 * @param {object} resolved
 * @param {{ reunionWhisper?: string, lang?: string }} [opts]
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
  const hasCharacter = Boolean(resolved.character);
  const mode = resolved.mode === 'immersive' && hasCharacter ? 'immersive' : 'companion';

  let rawAnchor = '';
  if (resolved.character) {
    const customAnchor = typeof resolved.character.anchor === 'string' ? resolved.character.anchor.trim() : '';
    if (customAnchor) {
      rawAnchor = applyMacros(customAnchor, macros);
    } else {
      const bodySnippet = stripMarkdownForAnchor(applyMacros(resolved.character.body || '', macros)).slice(0, 300);
      const tagline = resolved.character.tagline
        ? stripMarkdownForAnchor(applyMacros(resolved.character.tagline.trim(), macros))
        : '';
      rawAnchor = [resolved.character.name, tagline, bodySnippet].filter(Boolean).join(' — ');
    }
  } else if (resolved.user) {
    const bodySnippet = stripMarkdownForAnchor(applyMacros(resolved.user.body || '', macros)).slice(0, 300);
    const tagline = resolved.user.tagline
      ? stripMarkdownForAnchor(applyMacros(resolved.user.tagline.trim(), macros))
      : '';
    rawAnchor = [`User profile: ${resolved.user.name}`, tagline, bodySnippet].filter(Boolean).join(' — ');
  }

  const normalized = rawAnchor.replace(/\s+/g, ' ').trim();
  const capped = softCapText(normalized, 260);

  let prefix;
  if (mode === 'immersive') {
    prefix = 'Stay naturally immersed in first-person voice';
  } else if (hasCharacter) {
    prefix = 'Keep persona voice naturally consistent (and keep technical artifacts strictly clean)';
  } else {
    prefix = 'Keep user context in mind';
  }
  const anchorLine = `<agy_soul_anchor mode="${mode}">${prefix}: ${capped}</agy_soul_anchor>`;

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
 * Normalize, macro-expand, and wrap a Phase 2 flashback snippet cleanly inside
 * `<soul_flashback>...</soul_flashback>` without double-wrapping pre-tagged blocks.
 *
 * @param {string} flashbackText
 * @param {{ resolved?: object | null, lang?: string }} [opts={}]
 * @returns {string}
 */
export function compileFlashbackPrompt(flashbackText, { resolved = null, lang = DEFAULT_LANGUAGE } = {}) {
  if (typeof flashbackText !== 'string' || !flashbackText.trim()) return '';
  const effectiveLang = normalizeLanguage(lang);
  const macros = {
    charName: resolved?.character?.name || t('app.defaultCharName', {}, effectiveLang),
    userName: resolved?.user?.name || t('app.defaultUserName', {}, effectiveLang),
    lang: effectiveLang,
  };
  const expanded = applyMacros(flashbackText.trim(), macros);
  if (expanded.startsWith('<soul_flashback')) {
    return expanded;
  }
  const charHint = resolved?.character?.name ? ` (${resolved.character.name})` : '';
  return `<soul_flashback>\nRelated past memory surfaced naturally${charHint}—echo lightly only if relevant to the moment, never recite mechanically:\n${expanded}\n</soul_flashback>`;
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
