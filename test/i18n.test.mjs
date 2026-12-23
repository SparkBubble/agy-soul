import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import {
  CJK_FONTS,
  DEFAULT_LANGUAGE,
  MESSAGES,
  SUPPORTED_LANGUAGES,
  getDictionary,
  normalizeLanguage,
  t,
} from '../core/i18n.mjs';
import { buildHostPillScript } from '../sidecars/soul_studio/host_pill_script.mjs';

const CJK_OR_KANA_REGEX = /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const INTENTIONAL_AUTONYM_KEYS = new Set(['lang.zhCN', 'lang.ja', 'lang.toggle']);

it('aligns regional font stacks and language choices in Studio and both pill surfaces', () => {
  const css = fs.readFileSync(new URL('../sidecars/soul_studio/web/styles.css', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../sidecars/soul_studio/web/index.html', import.meta.url), 'utf8');
  assert.ok(css.includes('--soul-zh: ' + CJK_FONTS['zh-CN']));
  assert.ok(css.includes('--soul-ja: ' + CJK_FONTS.ja));
  const pill = buildHostPillScript();
  for (const sheet of [css, pill]) {
    assert.ok(sheet.includes('--soul-ui: var(--font-family, var(--font-sans,'));
    assert.ok(sheet.includes('[lang|="zh"] { font-family: var(--soul-ui), var(--soul-zh), var(--soul-ja)'));
    assert.ok(sheet.includes('[lang|="ja"] { font-family: var(--soul-ui), var(--soul-ja), var(--soul-zh)'));
    assert.doesNotMatch(sheet, /--font-(?:sans|mono):/);
  }
  assert.ok(css.includes('--soul-sans: var(--soul-ui), var(--soul-cjk)'));
  assert.ok(css.includes('--soul-mono: var(--editor-font-family, var(--font-mono,'));
  assert.match(css, /:root:lang\(ja\)\s*\{\s*--soul-cjk: var\(--soul-ja\), var\(--soul-zh\)/);
  for (const lang of SUPPORTED_LANGUAGES) {
    for (const key of ['choice', 'option']) assert.ok(html.includes('data-lang-' + key + '="' + lang + '" lang="' + lang + '"'));
  }
});

function extractPlaceholders(str) {
  const found = new Set();
  for (const match of String(str).matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    found.add(match[1]);
  }
  return [...found].sort();
}

describe('core/i18n (trilingual en / zh-CN / ja)', () => {
  it('exposes frozen trilingual SUPPORTED_LANGUAGES and defaults to en', () => {
    assert.equal(DEFAULT_LANGUAGE, 'en');
    assert.deepEqual(SUPPORTED_LANGUAGES, ['en', 'zh-CN', 'ja']);
    assert.equal(Object.isFrozen(SUPPORTED_LANGUAGES), true);
  });

  it('normalizes en, zh-CN, ja/jp variants and unknown/edge values safely', () => {
    assert.equal(normalizeLanguage('en'), 'en');
    assert.equal(normalizeLanguage('en-US'), 'en');
    assert.equal(normalizeLanguage('en_GB'), 'en');
    assert.equal(normalizeLanguage('  EN-au  '), 'en');

    assert.equal(normalizeLanguage('zh'), 'zh-CN');
    assert.equal(normalizeLanguage('zh-CN'), 'zh-CN');
    assert.equal(normalizeLanguage('zh-TW'), 'zh-CN');
    assert.equal(normalizeLanguage('zh_HK'), 'zh-CN');
    assert.equal(normalizeLanguage('  ZH  '), 'zh-CN');

    assert.equal(normalizeLanguage('ja'), 'ja');
    assert.equal(normalizeLanguage('ja-JP'), 'ja');
    assert.equal(normalizeLanguage('ja_JP'), 'ja');
    assert.equal(normalizeLanguage('JA'), 'ja');
    assert.equal(normalizeLanguage('jp'), 'ja');
    assert.equal(normalizeLanguage('JP'), 'ja');
    assert.equal(normalizeLanguage('jp-JP'), 'ja');
    assert.equal(normalizeLanguage('jp_JP'), 'ja');
    assert.equal(normalizeLanguage('  ja-jp  '), 'ja');

    // Edge cases and unsupported locales default to 'en'
    assert.equal(normalizeLanguage(''), 'en');
    assert.equal(normalizeLanguage('   '), 'en');
    assert.equal(normalizeLanguage(null), 'en');
    assert.equal(normalizeLanguage(undefined), 'en');
    assert.equal(normalizeLanguage(42), 'en');
    assert.equal(normalizeLanguage({}), 'en');
    assert.equal(normalizeLanguage('fr-FR'), 'en');
    assert.equal(normalizeLanguage('ko-KR'), 'en');
    assert.equal(normalizeLanguage('japanese'), 'en');
  });

  it('maintains 100% key parity, non-empty strings, and placeholder parity across en, zh-CN, and ja', () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    const zhKeys = Object.keys(MESSAGES['zh-CN']).sort();
    const jaKeys = Object.keys(MESSAGES.ja).sort();

    assert.deepEqual(zhKeys, enKeys, 'zh-CN keys must exactly match en keys');
    assert.deepEqual(jaKeys, enKeys, 'ja keys must exactly match en keys');

    // Required v1.0.0 shared core keys are present across all 3 languages
    for (const key of [
      'lang.ja',
      'tab.market',
      'update.dismiss',
      'update.versionsSkipped',
      'update.viewDetails',
      'update.later',
    ]) {
      assert.ok(enKeys.includes(key), `Missing required key "${key}"`);
    }

    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = MESSAGES[lang];
      for (const key of enKeys) {
        const val = dict[key];
        assert.equal(typeof val, 'string', `${lang}.${key} must be a string`);
        assert.ok(val.trim().length > 0, `${lang}.${key} must be non-empty`);
      }
    }

    // Exact placeholder parity across all 3 languages
    for (const key of enKeys) {
      const enVars = extractPlaceholders(MESSAGES.en[key]);
      const zhVars = extractPlaceholders(MESSAGES['zh-CN'][key]);
      const jaVars = extractPlaceholders(MESSAGES.ja[key]);
      assert.deepEqual(zhVars, enVars, `Placeholder mismatch in zh-CN for "${key}"`);
      assert.deepEqual(jaVars, enVars, `Placeholder mismatch in ja for "${key}"`);
    }
  });

  it('has zero unintended CJK or Kana characters in MESSAGES.en', () => {
    const leaked = Object.keys(MESSAGES.en).filter(
      (key) => !INTENTIONAL_AUTONYM_KEYS.has(key) && CJK_OR_KANA_REGEX.test(MESSAGES.en[key]),
    );
    assert.deepEqual(leaked, [], `Unexpected CJK/Kana characters in MESSAGES.en: ${leaked.join(', ')}`);
  });

  it('provides natural Japanese translations and works cleanly via getDictionary() and t()', () => {
    assert.match(getDictionary('ja-JP')['delivery.pendingInject.detailSwitch'], /プロンプト全体/);
    assert.equal(getDictionary('jp')['scope.conversation'], 'このチャット');
    assert.equal(t('scope.workspace', {}, 'ja'), 'プロジェクト');
    assert.equal(t('scope.global', {}, 'ja'), 'グローバル既定');
    assert.equal(t('action.reanchor', {}, 'ja'), '魂を再固定');
    assert.equal(t('tab.journal', {}, 'ja'), '記憶');
    assert.equal(t('tab.market', {}, 'ja'), '人格マーケット');
    assert.equal(t('lang.ja', {}, 'en'), '日本語');

    // Placeholder interpolation across languages
    assert.equal(t('update.available', { version: '1.0.0' }, 'en'), 'Update available: v1.0.0');
    assert.equal(t('update.available', { version: '1.0.0' }, 'zh-CN'), '发现新版本：v1.0.0');
    assert.equal(t('update.available', { version: '1.0.0' }, 'ja'), '新バージョンあり：v1.0.0');
    assert.equal(t('update.versionsSkipped', { count: 3 }, 'en'), '3 versions');
    assert.equal(t('update.versionsSkipped', { count: 3 }, 'zh-CN'), '跨越 3 个版本');
    assert.equal(t('update.versionsSkipped', { count: 3 }, 'ja'), '3 バージョン分');

    // Missing placeholder stays verbatim; null/undefined becomes ''; unknown key returns key
    assert.equal(t('status.paused', {}, 'ja'), '一時停止中（{pair}）');
    assert.equal(t('status.paused', { pair: null }, 'ja'), '一時停止中（）');
    assert.equal(t('nonexistent.key', {}, 'ja'), 'nonexistent.key');
  });
});
