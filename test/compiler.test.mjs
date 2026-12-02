import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  applyMacros,
  buildSoulStudioBadgeLink,
  classifyTokenBudget,
  compileAnchorPrompt,
  compileBadgeMarkdown,
  compileClearPrompt,
  compileFullPrompt,
  compileReunionPrompt,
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
    assert.equal(applyMacros('{{char}} -> {{user}}'), 'Assistant -> You');
    assert.equal(applyMacros('{{char}} -> {{user}}', { lang: 'zh-CN' }), '助手 -> 你');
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

  it('compiles companion full prompt with Artifact Purity Shield (A1), macros, pair, memory slot, and context_time', () => {
    assert.equal(compileFullPrompt({ active: false }), '');

    const prompt = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      now: new Date(2026, 10, 29, 1, 35),
      temporalAwareness: true,
      memoryBlock: '记住搭档喜欢零依赖架构。',
    });

    assert.ok(prompt.includes('<agy_soul mode="companion">'));
    assert.ok(prompt.includes('Artifact Purity Shield'));
    assert.ok(prompt.includes('Git Commit'));
    assert.ok(prompt.includes('我是露娜，很高兴和旅人一起写代码。'));
    assert.ok(prompt.includes('旅人喜欢零废话沟通。'));
    assert.ok(prompt.includes('露娜和旅人熬夜搭过 agy-soul。'));
    assert.equal(prompt.includes('{{char}}'), false);
    assert.equal(prompt.includes('{{user}}'), false);
    assert.ok(prompt.includes('<soul_memory>\n记住搭档喜欢零依赖架构。\n</soul_memory>'));
    assert.ok(prompt.includes('<context_time>当前本地时间：周日 01:35（深夜）'));

    // Without temporalAwareness -> no <context_time>
    const noTime = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, { temporalAwareness: false });
    assert.equal(noTime.includes('<context_time>'), false);

    // Pre-tagged <soul_memory> block is not double-wrapped
    const preWrapped = compileFullPrompt(SAMPLE_COMPANION_RESOLVED, {
      temporalAwareness: false,
      memoryBlock: '<soul_memory version="2">inner</soul_memory>',
    });
    assert.equal(preWrapped.match(/<soul_memory/g).length, 1);
  });

  it('compiles immersive mode prompt with deep roleplay framing', () => {
    const immersive = {
      ...SAMPLE_COMPANION_RESOLVED,
      mode: 'immersive',
    };
    const prompt = compileFullPrompt(immersive, { temporalAwareness: false });
    assert.ok(prompt.includes('<agy_soul mode="immersive">'));
    assert.ok(prompt.includes('沉浸扮演模式'));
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
    assert.ok(userOnlyPrompt.includes('<user_persona name="旅人">'));
    assert.equal(userOnlyPrompt.includes('<character_persona'), false);
    assert.ok(compileAnchorPrompt(userOnly).includes('用户画像：旅人'));
  });

  it('compiles clear, anchor (with 260-char cap and fallback), and reunion prompts', () => {
    const clear = compileClearPrompt({ characterId: 'luna-architect' });
    assert.ok(clear.includes('<agy_soul_clear>'));
    assert.ok(clear.includes('原版助手'));

    // Preferred card.anchor with macro expansion + optional reunion whisper
    const whisper = compileReunionPrompt({
      now: new Date(2026, 10, 29, 15, 0),
      lastInteractionAt: new Date(2026, 10, 29, 10, 0),
    });
    assert.ok(whisper.includes('<context_time>'));

    const anchor1 = compileAnchorPrompt(SAMPLE_COMPANION_RESOLVED, { reunionWhisper: whisper });
    assert.ok(anchor1.includes('露娜：干脆俏皮的架构师，称呼 旅人 为搭档。'));
    assert.ok(anchor1.includes(whisper));

    // Fallback when card.anchor is empty + strict 260-char cap
    const longResolved = {
      active: true,
      mode: 'companion',
      character: {
        id: 'verbose',
        name: '长篇角色',
        tagline: '副标题'.repeat(20),
        anchor: '',
        body: '正文内容'.repeat(200),
      },
      user: null,
    };
    const anchor2 = compileAnchorPrompt(longResolved);
    const innerMatch = /<agy_soul_anchor>请自然保持人格基调：([\s\S]*)<\/agy_soul_anchor>/.exec(anchor2);
    assert.ok(innerMatch);
    assert.ok(innerMatch[1].length <= 260, `Expected <= 260 chars, got ${innerMatch[1].length}`);
    assert.ok(innerMatch[1].endsWith('…'));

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
    // English default badges
    assert.ok(
      compileBadgeMarkdown({ type: 'full', resolved: SAMPLE_COMPANION_RESOLVED, reason: 'init' }).includes(
        '露娜 × 旅人 (Companion) · Active',
      ),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'compact',
        extra: { memoryIncluded: true },
      }).includes('Re-injected after compact · with Soul Memory'),
    );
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
        'Anchor reinforced · Reunion',
      ),
    );
    assert.ok(
      compileBadgeMarkdown({ type: 'reunion', resolved: SAMPLE_COMPANION_RESOLVED, extra: { gapLabel: '5 hours' } }).includes(
        'Reunion (5 hours)',
      ),
    );
    assert.ok(
      compileBadgeMarkdown({ type: 'flashback', resolved: SAMPLE_COMPANION_RESOLVED, extra: { count: 2 } }).includes(
        'Memory flashback (2)',
      ),
    );

    // Chinese ('zh-CN') badges
    assert.ok(
      compileBadgeMarkdown({
        type: 'full',
        resolved: SAMPLE_COMPANION_RESOLVED,
        reason: 'init',
        lang: 'zh-CN',
      }).includes('露娜 × 旅人（伴生）· 已激活'),
    );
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
      }).includes('已补注轻锚点 · 久别重逢'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'reunion',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { gapLabel: '约 5 小时' },
        lang: 'zh-CN',
      }).includes('久别重逢（约 5 小时）'),
    );
    assert.ok(
      compileBadgeMarkdown({
        type: 'flashback',
        resolved: SAMPLE_COMPANION_RESOLVED,
        extra: { count: 2 },
        lang: 'zh-CN',
      }).includes('闪回一段旧回忆（2 条）'),
    );

    // normalizeLanguage, dictionary parity, and default 'en' behavior
    assert.equal(DEFAULT_LANGUAGE, 'en');
    assert.deepEqual(SUPPORTED_LANGUAGES, ['en', 'zh-CN']);
    assert.equal(normalizeLanguage(''), 'en');
    assert.equal(normalizeLanguage(null), 'en');
    assert.equal(normalizeLanguage('en'), 'en');
    assert.equal(normalizeLanguage('en-US'), 'en');
    assert.equal(normalizeLanguage('zh'), 'zh-CN');
    assert.equal(normalizeLanguage('zh-CN'), 'zh-CN');
    assert.equal(normalizeLanguage('zh_TW'), 'zh-CN');
    assert.equal(normalizeLanguage('fr-FR'), 'en');

    assert.equal(t('mode.companion'), 'Companion');
    assert.equal(t('mode.companion', {}, 'zh-CN'), '伴生');
    assert.equal(t('source.draft'), 'Draft');
    assert.equal(t('source.draft', {}, 'zh-CN'), '新对话预选');
    assert.equal(t('scope.draft'), 'New Chat Draft');
    assert.equal(t('scope.draft', {}, 'zh-CN'), '新对话预选');
    assert.equal(t('unknown.key'), 'unknown.key');
    assert.equal(getDictionary()['app.brand'], 'agy-soul');
    assert.equal(getDictionary('zh-CN')['mode.companion'], '伴生');
    assert.equal(getDictionary('en-US')['mode.companion'], 'Companion');

    // Full key parity between 'en' and 'zh-CN'
    const enKeys = Object.keys(MESSAGES.en).sort();
    const zhKeys = Object.keys(MESSAGES['zh-CN']).sort();
    assert.deepEqual(enKeys, zhKeys);

    // Zero unintended CJK leakage in MESSAGES.en (only intentional lang.zhCN & lang.toggle)
    const intentionalCjkKeys = new Set(['lang.zhCN', 'lang.toggle']);
    const leakedEnKeys = enKeys.filter(
      (k) => !intentionalCjkKeys.has(k) && /[\u4e00-\u9fff]/.test(MESSAGES.en[k]),
    );
    assert.deepEqual(leakedEnKeys, [], `Unexpected CJK in MESSAGES.en: ${leakedEnKeys.join(', ')}`);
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
});
