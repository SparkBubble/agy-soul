import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  applyMacros,
  buildBadgeViewModel,
  buildSoulStudioBadgeLink,
  classifyTokenBudget,
  compileAnchorPrompt,
  compileBadgeMarkdown,
  compileClearPrompt,
  compileFlashbackPrompt,
  compileFullPrompt,
  compileFullPromptDetailed,
  compileReunionPrompt,
  computePromptTokenBreakdown,
  estimateTokens,
} from '../core/compiler.mjs';
import { resolveInstalledPluginName } from '../core/paths.mjs';
import {
  DEFAULT_LANGUAGE,
  MESSAGES,
  SUPPORTED_LANGUAGES,
  getDictionary,
  normalizeLanguage,
  t,
} from '../core/i18n.mjs';

const SAMPLE_COMPANION_RESOLVED = {
  active: true,
  paused: false,
  mode: 'companion',
  character: {
    id: 'luna-architect',
    name: '露娜',
    tagline: '搭档 {{user}} 的资深架构师',
    anchor: '露娜：干脆俏皮的架构师，称呼 {{user}} 为搭档。',
    body: '我是{{char}}，很高兴和{{user}}一起写代码。',
  },
  user: {
    id: 'traveler',
    name: '旅人',
    tagline: '偏爱简洁设计的创造者',
    body: '{{user}}喜欢零废话沟通。',
  },
  pair: {
    characterId: 'luna-architect',
    userId: 'traveler',
    body: '{{char}}和{{user}}熬夜搭过 agy-soul。',
  },
};

describe('core/compiler & core/i18n', () => {
  it('expands {{char}} and {{user}} macros safely with defaults and $ escaping', () => {
    assert.equal(
      applyMacros('Hi {{user}}, I am {{char}} ({{ CHAR }} / {{ User }})', { charName: '露娜', userName: '旅人' }),
      'Hi 旅人, I am 露娜 (露娜 / 旅人)',
    );
    assert.equal(applyMacros('{{char}} -> {{user}}'), 'Assistant -> the user');
    assert.equal(applyMacros('{{char}} -> {{user}}', { lang: 'zh-CN' }), '助手 -> 用户');
    assert.equal(applyMacros('{{char}} -> {{user}}', { lang: 'ja' }), 'アシスタント -> ユーザー');
    // Immune to regex `$&` / `$$` replacement traps
    assert.equal(applyMacros('Hello {{char}} & {{user}}', { charName: '$&$$1', userName: '$`' }), 'Hello $&$$1 & $`');
  });

  it('estimates tokens and classifies green/yellow/orange budget tiers accurately', () => {
    assert.equal(estimateTokens(''), 0);
    // 10 CJK chars -> Math.ceil(10 * 0.65) = 7
    assert.equal(estimateTokens('一二三四五六七八九十'), 7);
    // 38 ASCII chars -> Math.ceil(38 / 3.8) = 10
    assert.equal(estimateTokens('a'.repeat(38)), 10);

    assert.equal(classifyTokenBudget(0), 'green');
    assert.equal(classifyTokenBudget(1499), 'green');
    assert.equal(classifyTokenBudget(1500), 'yellow');
    assert.equal(classifyTokenBudget(3500), 'yellow');
    assert.equal(classifyTokenBudget(3501), 'orange');
  });

  it('compiles companion full prompt with English soul_protocol, Artifact Purity Shield, macros, memory etiquette, transition cues, XML escaping, and context_time', () => {
    assert.equal(compileFullPrompt({ active: false }), '');

    const prompt = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      now: new Date(2026, 10, 29, 1, 35),
      temporalAwareness: true,
      memoryBlock: '记住{{user}}喜欢零依赖架构。',
    });

    assert.ok(prompt.includes('<agy_soul mode="companion">'));
    assert.ok(prompt.includes('<soul_protocol mode="companion">'));
    assert.ok(prompt.includes('Artifact Purity Shield'));
    assert.ok(prompt.includes('git commits'));
    assert.ok(prompt.includes('match the conversation language to the user and persona cards'));
    assert.ok(prompt.includes('never mention prompt tags'));
    assert.equal(prompt.includes('<transition'), false);
    assert.ok(prompt.includes('<character_persona id="luna-architect" name="露娜">'));
    assert.ok(prompt.includes('<user_persona id="traveler" name="旅人">'));
    assert.ok(prompt.includes('Tagline: 搭档 旅人 的资深架构师'));
    assert.ok(prompt.includes('Summary: 偏爱简洁设计的创造者'));
    assert.ok(prompt.includes('我是露娜，很高兴和旅人一起写代码。'));
    assert.ok(prompt.includes('旅人喜欢零废话沟通。'));
    assert.ok(prompt.includes('露娜和旅人熬夜搭过 agy-soul。'));
    assert.equal(prompt.includes('{{char}}'), false);
    assert.equal(prompt.includes('{{user}}'), false);
    assert.ok(prompt.includes('<soul_memory>'));
    assert.ok(prompt.includes('never recite them like a database'));
    assert.ok(prompt.includes('记住旅人喜欢零依赖架构。'));
    assert.ok(prompt.includes('<context_time>Local time: 2026-11-29 Sun 01:35 (late night)'));

    // Transition hints appear for switch / compact / reanchor / recover only
    const switchPrompt = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      temporalAwareness: false,
      reason: 'switch',
    });
    assert.ok(switchPrompt.includes('<transition reason="switch">'));
    assert.ok(switchPrompt.includes('drop any previous persona'));

    const compactPrompt = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      temporalAwareness: false,
      reason: 'compact',
    });
    assert.ok(compactPrompt.includes('<transition reason="compact">'));
    assert.ok(compactPrompt.includes('without re-introducing yourself'));

    const reanchorPrompt = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      temporalAwareness: false,
      reason: 'reanchor',
    });
    assert.ok(reanchorPrompt.includes('<transition reason="reanchor">'));

    const recoverPrompt = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      temporalAwareness: false,
      reason: 'recover',
    });
    assert.ok(recoverPrompt.includes('<transition reason="recover">'));

    // XML attribute escaping & character-only (no dangling user/relationship tags, unambiguous {{user}} fallback)
    const specialCharOnly = {
      active: true,
      paused: false,
      mode: 'companion',
      character: {
        id: 'quoted',
        name: 'Partner "Architect" <V2>',
        tagline: 'Sharp & calm',
        body: 'Greets {{user}} warmly.',
      },
      user: null,
      pair: null,
    };
    const escapedPrompt = compileFullPrompt(specialCharOnly, { temporalAwareness: false });
    assert.ok(escapedPrompt.includes('<character_persona id="quoted" name="Partner &quot;Architect&quot; &lt;V2&gt;">'));
    assert.ok(escapedPrompt.includes('when interacting with the user, following <character_persona>. This section is'));
    assert.ok(escapedPrompt.includes('Greets the user warmly.'));
    assert.equal(escapedPrompt.includes('<user_persona>'), false);
    assert.equal(escapedPrompt.includes('<relationship_notes>'), false);
    assert.equal(escapedPrompt.includes('with "You"'), false);

    // Without temporalAwareness -> no <context_time>
    const noTime = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, { temporalAwareness: false });
    assert.equal(noTime.includes('<context_time>'), false);

    // Pre-tagged <soul_memory> block is not double-wrapped and still expands macros
    const preWrapped = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      temporalAwareness: false,
      memoryBlock: '<soul_memory version="2">{{char}} remembers {{user}}</soul_memory>',
    });
    assert.equal(preWrapped.match(/<soul_memory/g).length, 1);
    assert.ok(preWrapped.includes('露娜 remembers 旅人'));

    // Explicit XML escaping for persona id attributes and clean omission when id is empty
    const escapedIdsPrompt = compileFullPrompt(
      {
        active: true,
        paused: false,
        mode: 'companion',
        character: {
          id: 'char-61442dd4&"<>',
          name: 'Sample Char',
          body: 'Hello.',
        },
        user: {
          id: 'user-"x"&<y>',
          name: 'Sample User',
          body: 'Hi.',
        },
        pair: null,
      },
      { temporalAwareness: false },
    );
    assert.ok(
      escapedIdsPrompt.includes('<character_persona id="char-61442dd4&amp;&quot;&lt;&gt;" name="Sample Char">'),
    );
    assert.ok(
      escapedIdsPrompt.includes('<user_persona id="user-&quot;x&quot;&amp;&lt;y&gt;" name="Sample User">'),
    );

    const missingIdsPrompt = compileFullPrompt(
      {
        active: true,
        paused: false,
        mode: 'companion',
        character: { id: '   ', name: 'NoIdChar', body: 'Body.' },
        user: { name: 'NoIdUser', body: 'User.' },
        pair: null,
      },
      { temporalAwareness: false },
    );
    assert.ok(missingIdsPrompt.includes('<character_persona name="NoIdChar">'));
    assert.ok(missingIdsPrompt.includes('<user_persona name="NoIdUser">'));
    assert.equal(missingIdsPrompt.includes(' id='), false);
  });

  it('compiles immersive mode prompt with card-first deep roleplay protocol', () => {
    const immersive = {
      ...SAMPLE_COMPANION_RESOLVED,
      mode: 'immersive',
    };
    const prompt = compileFullPrompt(immersive, { temporalAwareness: false });
    assert.ok(prompt.includes('<agy_soul mode="immersive">'));
    assert.ok(prompt.includes('<soul_protocol mode="immersive">'));
    assert.ok(prompt.includes('Deep Immersion & Precedence'));
    assert.ok(prompt.includes('do not speak or act on behalf of the user'));
    assert.equal(prompt.includes('Artifact Purity Shield'), false);

    // User-only persona (no character card) compiles cleanly in companion mode
    const userOnly = {
      active: true,
      paused: false,
      mode: 'companion',
      character: null,
      user: SAMPLE_COMPANION_RESOLVED.user,
      pair: null,
    };
    const userOnlyPrompt = compileFullPrompt(userOnly, { temporalAwareness: false });
    assert.ok(userOnlyPrompt.includes('<agy_soul mode="companion">'));
    assert.ok(userOnlyPrompt.includes('User-Aware Assistance'));
    assert.ok(userOnlyPrompt.includes('<user_persona id="traveler" name="旅人">'));
    assert.equal(userOnlyPrompt.includes('<character_persona'), false);
    assert.ok(compileAnchorPrompt(userOnly).includes('User profile: 旅人'));
  });

  it('compiles clear (paused vs default), anchor (markdown-cleaned & 260-char soft cap), reunion, and flashback prompts', () => {
    const clearDefault = compileClearPrompt({ characterId: 'luna-architect' });
    assert.ok(clearDefault.includes('<agy_soul_clear reason="default">'));
    assert.ok(clearDefault.includes('active character deactivated'));
    assert.ok(clearDefault.includes('without announcing or explaining'));

    const clearPaused = compileClearPrompt({ characterId: 'luna-architect' }, { reason: 'paused' });
    assert.ok(clearPaused.includes('<agy_soul_clear reason="paused">'));
    assert.ok(clearPaused.includes('temporarily paused (OOC)'));

    // Preferred card.anchor with macro expansion + optional reunion whisper
    const whisper = compileReunionPrompt({
      now: new Date(2026, 10, 29, 15, 0),
      lastInteractionAt: new Date(2026, 10, 29, 10, 0),
    });
    assert.ok(whisper.includes('<context_time>'));

    const anchor1 = compileAnchorPrompt(SAMPLE_COMPANION_RESOLVED, { reunionWhisper: whisper });
    assert.ok(anchor1.includes('<agy_soul_anchor mode="companion">'));
    assert.ok(anchor1.includes('露娜：干脆俏皮的架构师，称呼 旅人 为搭档。'));
    assert.ok(anchor1.includes(whisper));

    // Immersive anchor carries immersive mode tag
    const immersiveAnchor = compileAnchorPrompt({ ...SAMPLE_COMPANION_RESOLVED, mode: 'immersive' });
    assert.ok(immersiveAnchor.includes('<agy_soul_anchor mode="immersive">'));

    // Fallback when card.anchor is empty: strips markdown & respects strict 260-char cap
    const longResolved = {
      active: true,
      mode: 'companion',
      character: {
        id: 'verbose',
        name: '长篇角色',
        tagline: '**副标题**'.repeat(10),
        anchor: '',
        body: '# 标题\n- **要点**：这是正文内容。\n'.repeat(50),
      },
      user: null,
    };
    const anchor2 = compileAnchorPrompt(longResolved);
    const innerMatch = /<agy_soul_anchor mode="companion">[^:]+: ([\s\S]*)<\/agy_soul_anchor>/.exec(anchor2);
    assert.ok(innerMatch);
    assert.ok(innerMatch[1].length <= 260, `Expected <= 260 chars, got ${innerMatch[1].length}`);
    assert.ok(innerMatch[1].endsWith('…'));
    assert.equal(innerMatch[1].includes('**'), false);
    assert.equal(innerMatch[1].includes('# '), false);

    // Flashback macro expansion (both raw and pre-tagged)
    const fbRaw = compileFlashbackPrompt('{{char}}还记得和{{user}}的约定。', { resolved: SAMPLE_COMPANION_RESOLVED });
    assert.ok(fbRaw.startsWith('<soul_flashback>'));
    assert.ok(fbRaw.includes('(露娜)'));
    assert.ok(fbRaw.includes('露娜还记得和旅人的约定。'));

    const fbPre = compileFlashbackPrompt('<soul_flashback>\n- {{char}}与{{user}}\n</soul_flashback>', {
      resolved: SAMPLE_COMPANION_RESOLVED,
    });
    assert.equal(fbPre.match(/<soul_flashback>/g).length, 1);
    assert.ok(fbPre.includes('露娜与旅人'));

    // Non-reunion returns ''
    assert.equal(
      compileReunionPrompt({
        now: new Date(2026, 10, 29, 10, 30),
        lastInteractionAt: new Date(2026, 10, 29, 10, 0),
      }),
      '',
    );
  });

  it('compiles user_markdown badges for all 5 types and resolves bilingual i18n keys (en default + zh-CN)', () => {
    const assertSingleLine = (badge) => {
      assert.equal(badge.includes('\n'), false, 'badge markdown must stay single-line');
      assert.equal(badge.includes('\r'), false, 'badge markdown must stay single-line');
    };

    // English default badges (A+B Fusion pill markup)
    const enInit = compileBadgeMarkdown({ type: 'full', resolved: SAMPLE_COMPANION_RESOLVED, reason: 'init' });
    assertSingleLine(enInit);
    assert.ok(enInit.includes('露娜 × 旅人'));
    assert.ok(enInit.includes('>Companion<'));
    assert.ok(enInit.includes('>Active<'));
    assert.ok(enInit.includes('[Soul Studio](sidecar://agy-soul/soul_studio/)'));

    const enCompact = compileBadgeMarkdown({
      type: 'full',
      resolved: SAMPLE_COMPANION_RESOLVED,
      reason: 'compact',
      extra: { memoryIncluded: true },
    });
    assertSingleLine(enCompact);
    assert.ok(enCompact.includes('Re-injected after compact · with Soul Memory'));

    assert.ok(
      compileBadgeMarkdown({ type: 'full', resolved: SAMPLE_COMPANION_RESOLVED, reason: 'reanchor' }).includes(
        'Re-anchored',
      ),
    );
    assert.ok(
      compileBadgeMarkdown({ type: 'full', resolved: SAMPLE_COMPANION_RESOLVED, reason: 'recover' }).includes(
        'Restored',
      ),
    );
    assert.ok(compileBadgeMarkdown({ type: 'clear', reason: 'paused' }).includes('Persona paused (OOC)'));
    assert.ok(compileBadgeMarkdown({ type: 'clear' }).includes('Switched to vanilla assistant'));
    assert.ok(
      compileBadgeMarkdown({ type: 'anchor', resolved: SAMPLE_COMPANION_RESOLVED, extra: { withReunion: true } }).includes(
        '⚓ Anchor reinforced · Reunion',
      ),
    );
    assert.ok(
      compileBadgeMarkdown({ type: 'reunion', resolved: SAMPLE_COMPANION_RESOLVED, extra: { gapLabel: '5 hours' } }).includes(
        '🕰️ Reunion (5 hours)',
      ),
    );
    assert.ok(
      compileBadgeMarkdown({ type: 'flashback', resolved: SAMPLE_COMPANION_RESOLVED, extra: { count: 2 } }).includes(
        '💭 Memory flashback (2)',
      ),
    );

    // Chinese ('zh-CN') badges
    const zhInit = compileBadgeMarkdown({
      type: 'full',
      resolved: SAMPLE_COMPANION_RESOLVED,
      reason: 'init',
      lang: 'zh-CN',
    });
    assertSingleLine(zhInit);
    assert.ok(zhInit.includes('露娜 × 旅人'));
    assert.ok(zhInit.includes('>伴生<'));
    assert.ok(zhInit.includes('>已激活<'));

    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'compact',
        extra: { memoryIncluded: true },
        lang: 'zh-CN',
      }).includes('压缩后已重注 · 含灵魂记忆'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'reanchor',
        lang: 'zh-CN',
      }).includes('已巩固灵魂'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'recover',
        lang: 'zh-CN',
      }).includes('兼容恢复已重注'),
    );
    assert.ok(compileBadgeMarkdown({ type: 'clear', reason: 'paused', lang: 'zh-CN' }).includes('已暂停扮演'));
    assert.ok(compileBadgeMarkdown({ type: 'clear', lang: 'zh-CN' }).includes('已切换为原版助手'));
    assert.ok(
      compileBadgeMarkdown({
        type: 'anchor',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { withReunion: true },
        lang: 'zh-CN',
      }).includes('⚓ 已补注轻锚点 · 久别重逢'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'reunion',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { gapLabel: '约 5 小时' },
        lang: 'zh-CN',
      }).includes('🕰️ 久别重逢（约 5 小时）'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'flashback',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { count: 2 },
        lang: 'zh-CN',
      }).includes('💭 闪回一段旧回忆（2 条）'),
    );

    // Japanese ('ja') badges
    const jaInit = compileBadgeMarkdown({
      type: 'full',
      resolved: SAMPLE_COMPANION_RESOLVED,
      reason: 'init',
      lang: 'ja',
    });
    assertSingleLine(jaInit);
    assert.ok(jaInit.includes('露娜 × 旅人'));
    assert.ok(jaInit.includes('>相棒<'));
    assert.ok(jaInit.includes('>有効化<'));

    const jaSwitch = compileBadgeMarkdown({
      type: 'full',
      resolved: { ...SAMPLE_COMPANION_RESOLVED, mode: 'immersive' },
      reason: 'switch',
      lang: 'ja-JP',
    });
    assert.ok(jaSwitch.includes('>没入<'));
    assert.ok(jaSwitch.includes('>切り替え完了<'));

    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'compact',
        extra: { memoryIncluded: true },
        lang: 'ja',
      }).includes('圧縮後に再注入 · 思い出記憶つき'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'reanchor',
        lang: 'ja',
      }).includes('魂を再固定'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'recover',
        lang: 'ja',
      }).includes('互換復旧で再注入'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'retry',
        lang: 'ja',
      }).includes('安全に再注入'),
    );
    assert.ok(compileBadgeMarkdown({ type: 'clear', reason: 'paused', lang: 'ja' }).includes('ペルソナ一時停止'));
    assert.ok(compileBadgeMarkdown({ type: 'clear', lang: 'ja' }).includes('標準アシスタントに戻しました'));
    assert.ok(
      compileBadgeMarkdown({
        type: 'anchor',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { withReunion: true },
        lang: 'ja',
      }).includes('⚓ アンカー補強済み · 久しぶりの再会'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'reunion',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { gapLabel: '約 5 時間' },
        lang: 'ja',
      }).includes('🕰️ 久しぶりの再会（約 5 時間）'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'flashback',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { count: 2 },
        lang: 'ja',
      }).includes('💭 記憶フラッシュバック（2 件）'),
    );

    // normalizeLanguage, dictionary parity, and default 'en' behavior
    assert.equal(DEFAULT_LANGUAGE, 'en');
    assert.deepEqual(SUPPORTED_LANGUAGES, ['en', 'zh-CN', 'ja']);
    assert.equal(normalizeLanguage(''), 'en');
    assert.equal(normalizeLanguage(null), 'en');
    assert.equal(normalizeLanguage('en'), 'en');
    assert.equal(normalizeLanguage('en-US'), 'en');
    assert.equal(normalizeLanguage('zh'), 'zh-CN');
    assert.equal(normalizeLanguage('zh-CN'), 'zh-CN');
    assert.equal(normalizeLanguage('zh_TW'), 'zh-CN');
    assert.equal(normalizeLanguage('ja'), 'ja');
    assert.equal(normalizeLanguage('ja-JP'), 'ja');
    assert.equal(normalizeLanguage('jp'), 'ja');
    assert.equal(normalizeLanguage('fr-FR'), 'en');

    assert.equal(t('mode.companion'), 'Companion');
    assert.equal(t('mode.companion', {}, 'zh-CN'), '伴生');
    assert.equal(t('mode.companion', {}, 'ja'), '相棒');
    assert.equal(t('source.draft'), 'Draft');
    assert.equal(t('source.draft', {}, 'zh-CN'), '新对话预选');
    assert.equal(t('source.draft', {}, 'ja'), '新規下書き');
    assert.equal(t('scope.draft'), 'New Chat Draft');
    assert.equal(t('scope.draft', {}, 'zh-CN'), '新对话预选');
    assert.equal(t('scope.draft', {}, 'ja'), '新規チャット下書き');
    assert.equal(t('unknown.key'), 'unknown.key');
    assert.equal(getDictionary()['app.brand'], 'agy-soul');
    assert.equal(getDictionary('zh-CN')['mode.companion'], '伴生');
    assert.equal(getDictionary('ja')['mode.companion'], '相棒');
    assert.equal(getDictionary('en-US')['mode.companion'], 'Companion');

    // Full key parity across 'en', 'zh-CN', and 'ja'
    const enKeys = Object.keys(MESSAGES.en).sort();
    const zhKeys = Object.keys(MESSAGES['zh-CN']).sort();
    const jaKeys = Object.keys(MESSAGES.ja).sort();
    assert.deepEqual(enKeys, zhKeys);
    assert.deepEqual(enKeys, jaKeys);

    // Zero unintended CJK/Kana leakage in MESSAGES.en (only intentional native autonyms)
    const intentionalCjkKeys = new Set(['lang.zhCN', 'lang.ja', 'lang.toggle']);
    const leakedEnKeys = enKeys.filter(
      (k) =>
        !intentionalCjkKeys.has(k) &&
        /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(MESSAGES.en[k]),
    );
    assert.deepEqual(leakedEnKeys, [], `Unexpected CJK in MESSAGES.en: ${leakedEnKeys.join(', ')}`);
  });

  it('computes accurate per-section tokenBreakdown via computePromptTokenBreakdown and compileFullPromptDetailed', () => {
    // Inactive / null config returns all zeros
    assert.deepEqual(computePromptTokenBreakdown(null), {
      protocol: 0,
      character: 0,
      user: 0,
      pair: 0,
      memory: 0,
      total: 0,
    });
    assert.deepEqual(computePromptTokenBreakdown({ active: false }), {
      protocol: 0,
      character: 0,
      user: 0,
      pair: 0,
      memory: 0,
      total: 0,
    });
    const inactiveDetailed = compileFullPromptDetailed({ active: false });
    assert.equal(inactiveDetailed.prompt, '');
    assert.equal(inactiveDetailed.charCount, 0);
    assert.equal(inactiveDetailed.estimatedTokens, 0);
    assert.equal(inactiveDetailed.tokenLevel, 'green');
    assert.equal(inactiveDetailed.tokenBreakdown.total, 0);

    // Full companion prompt with character + user + pair + memory + temporal
    const fixedNow = new Date(2026, 10, 29, 1, 35);
    const opts = {
      now: fixedNow,
      temporalAwareness: true,
      memoryBlock: '记住{{user}}喜欢零依赖架构。',
    };
    const prompt = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, opts);
    const breakdown = computePromptTokenBreakdown(SAMPLE_COMPANION_RESOLVED, opts);
    const detailed = compileFullPromptDetailed(SAMPLE_COMPANION_RESOLVED, opts);

    assert.equal(detailed.prompt, prompt);
    assert.equal(detailed.charCount, prompt.length);
    assert.equal(detailed.estimatedTokens, estimateTokens(prompt));
    assert.equal(detailed.tokenLevel, classifyTokenBudget(detailed.estimatedTokens));
    assert.deepEqual(detailed.tokenBreakdown, breakdown);

    // Every bucket is exact estimateTokens() of its compiled XML block
    const charMatch = /^<character_persona\b[\s\S]*?^<\/character_persona>/m.exec(prompt);
    const userMatch = /^<user_persona\b[\s\S]*?^<\/user_persona>/m.exec(prompt);
    const pairMatch = /^<relationship_notes>[\s\S]*?^<\/relationship_notes>/m.exec(prompt);
    const memMatch = /^<soul_memory>[\s\S]*?^<\/soul_memory>/m.exec(prompt);
    assert.ok(charMatch && userMatch && pairMatch && memMatch);

    assert.equal(breakdown.character, estimateTokens(charMatch[0]));
    assert.equal(breakdown.user, estimateTokens(userMatch[0]));
    assert.equal(breakdown.pair, estimateTokens(pairMatch[0]));
    assert.equal(breakdown.memory, estimateTokens(memMatch[0]));
    assert.ok(breakdown.protocol > 0);
    assert.equal(breakdown.total, estimateTokens(prompt));

    // Character-only config zeros out user, pair, and memory cleanly
    const charOnlyBreakdown = computePromptTokenBreakdown(
      {
        active: true,
        paused: false,
        mode: 'immersive',
        character: SAMPLE_COMPANION_RESOLVED.character,
        user: null,
        pair: null,
      },
      { temporalAwareness: false, reason: 'switch' },
    );
    assert.ok(charOnlyBreakdown.protocol > 0);
    assert.ok(charOnlyBreakdown.character > 0);
    assert.equal(charOnlyBreakdown.user, 0);
    assert.equal(charOnlyBreakdown.pair, 0);
    assert.equal(charOnlyBreakdown.memory, 0);
    assert.ok(charOnlyBreakdown.total >= charOnlyBreakdown.protocol + charOnlyBreakdown.character - 2);

    // User-only config zeros out character, pair, and memory cleanly
    const userOnlyBreakdown = computePromptTokenBreakdown(
      {
        active: true,
        paused: false,
        mode: 'companion',
        character: null,
        user: SAMPLE_COMPANION_RESOLVED.user,
        pair: null,
      },
      { temporalAwareness: false },
    );
    assert.ok(userOnlyBreakdown.protocol > 0);
    assert.equal(userOnlyBreakdown.character, 0);
    assert.ok(userOnlyBreakdown.user > 0);
    assert.equal(userOnlyBreakdown.pair, 0);
    assert.equal(userOnlyBreakdown.memory, 0);
  });

  it('resolves installed pluginName dynamically for scoped installs in badges and paths', () => {
    assert.equal(buildSoulStudioBadgeLink(), '[Soul Studio](sidecar://agy-soul/soul_studio/)');
    assert.equal(
      buildSoulStudioBadgeLink('sparkbubble--agy-soul'),
      '[Soul Studio](sidecar://sparkbubble--agy-soul/soul_studio/)',
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        pluginName: 'sparkbubble--agy-soul',
      }).includes('[Soul Studio](sidecar://sparkbubble--agy-soul/soul_studio/)'),
    );

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-name-'));
    try {
      fs.writeFileSync(path.join(tmpRoot, 'plugin.json'), JSON.stringify({ name: 'sparkbubble--agy-soul' }), 'utf8');
      assert.equal(resolveInstalledPluginName({ pluginRoot: tmpRoot }), 'sparkbubble--agy-soul');
      assert.equal(resolveInstalledPluginName({ pluginRoot: path.join(tmpRoot, 'missing') }), 'agy-soul');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('renders A+B fusion avatars, dual overlap, tagline row with truncation, initial fallback, and HTML/MD escaping', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-badge-'));
    const avatarsDir = path.join(tmpDir, 'avatars');
    fs.mkdirSync(avatarsDir, { recursive: true });
    const charAvatarPath = path.join(avatarsDir, 'character-star.png');
    const userAvatarPath = path.join(avatarsDir, 'user-pilot.webp');
    fs.writeFileSync(charAvatarPath, Buffer.from([137, 80, 78, 71]));
    fs.writeFileSync(userAvatarPath, Buffer.from([82, 73, 70, 70]));
    const opts = { dataDir: tmpDir };

    try {
      // 1. Single character avatar + tagline -> 2-line pill-card (border-radius:14px, padding-left:26px)
      const single = compileBadgeMarkdown({
        type: 'full',
        resolved: {
          active: true,
          mode: 'companion',
          character: {
            id: 'star',
            name: 'Star',
            avatar: 'character-star.png',
            tagline: 'Cheerful coding partner',
          },
          user: null,
        },
        lang: 'en',
        opts,
      });
      assert.ok(single.includes(pathToFileURL(charAvatarPath).href));
      assert.ok(single.includes('border-radius:14px'));
      assert.ok(single.includes('padding-left:26px'));
      assert.ok(single.includes('Cheerful coding partner'));
      assert.equal(single.includes('margin-left:-6px'), false);

      // 2. Dual character + user avatars -> overlapping avatars + padding-left:40px
      const dual = compileBadgeMarkdown({
        type: 'full',
        resolved: {
          active: true,
          mode: 'immersive',
          character: {
            id: 'star',
            name: 'Star',
            avatar: 'character-star.png',
            tagline: 'Dual partner line',
          },
          user: {
            id: 'pilot',
            name: 'Pilot',
            avatar: 'user-pilot.webp',
          },
        },
        lang: 'en',
        opts,
      });
      assert.ok(dual.includes(pathToFileURL(charAvatarPath).href));
      assert.ok(dual.includes(pathToFileURL(userAvatarPath).href));
      assert.ok(dual.includes('margin-left:-6px'));
      assert.ok(dual.includes('padding-left:40px'));

      // 3. Missing avatar file on disk -> circular initial fallback (uppercase ASCII)
      const fallback = compileBadgeMarkdown({
        type: 'full',
        resolved: {
          active: true,
          mode: 'companion',
          character: { id: 'missing', name: 'nova', avatar: 'character-missing.png', tagline: '' },
          user: null,
        },
        lang: 'en',
        opts,
      });
      assert.equal(fallback.includes('<img'), false);
      assert.ok(fallback.includes('border-radius:9999px'));
      assert.ok(fallback.includes('>N<'));

      // 4. User-only tagline fallback & truncation past 96 code points
      const longTagline = `A${'🌟'.repeat(110)}`;
      const vmUserOnly = buildBadgeViewModel({
        type: 'full',
        resolved: {
          active: true,
          mode: 'companion',
          character: null,
          user: { id: 'pilot', name: 'Pilot', tagline: longTagline },
        },
        lang: 'en',
        opts,
      });
      assert.equal([...vmUserOnly.description].length, 97); // 96 code points + '…'
      assert.ok(vmUserOnly.description.endsWith('…'));

      // 5. HTML & Markdown escaping in card name and tagline
      const escaped = compileBadgeMarkdown({
        type: 'full',
        resolved: {
          active: true,
          mode: 'companion',
          character: {
            id: 'safe',
            name: '<script>alert("x")</script> & *Hero*',
            tagline: 'Line1\nLine2 _italic_ [link](https://example.com) `code` ~strike~',
          },
          user: null,
        },
        lang: 'en',
        opts,
      });
      assert.equal(escaped.includes('\n'), false);
      assert.equal(escaped.includes('<script>'), false);
      assert.ok(escaped.includes('&lt;script&gt;'));
      assert.ok(escaped.includes('&amp;'));
      assert.ok(escaped.includes('\\*Hero\\*'));
      assert.ok(escaped.includes('Line1 Line2 \\_italic\\_ \\[link\\](https://example.com) \\`code\\` \\~strike\\~'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
