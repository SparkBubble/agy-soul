export const DEFAULT_LANGUAGE = 'en';
export const SUPPORTED_LANGUAGES = Object.freeze(['en', 'zh-CN']);

/**
 * Normalize any locale/language tag into a supported agy-soul language code:
 * - `zh` / `zh-*` / `zh_*` -> `'zh-CN'`
 * - `en` / `en-*` / `en_*` / empty / unknown -> `'en'`
 *
 * @param {unknown} lang
 * @returns {'en' | 'zh-CN'}
 */
export function normalizeLanguage(lang) {
  if (typeof lang !== 'string') return DEFAULT_LANGUAGE;
  const normalized = lang.trim().toLowerCase();
  if (!normalized) return DEFAULT_LANGUAGE;
  if (normalized === 'zh' || normalized.startsWith('zh-') || normalized.startsWith('zh_')) {
    return 'zh-CN';
  }
  if (normalized === 'en' || normalized.startsWith('en-') || normalized.startsWith('en_')) {
    return 'en';
  }
  return DEFAULT_LANGUAGE;
}

export const MESSAGES = {
  en: {
    // General & Branding
    'app.title': 'Soul Studio',
    'app.brand': 'agy-soul',
    'app.vanilla': 'Vanilla',
    'app.defaultCharName': 'Assistant',
    'app.defaultUserName': 'You',

    // Language
    'lang.label': 'Language',
    'lang.en': 'English',
    'lang.zhCN': '中文',
    'lang.toggle': '中/EN',

    // Modes
    'mode.companion': 'Companion',
    'mode.companion.full': 'Companion Mode',
    'mode.immersive': 'Immersive',
    'mode.immersive.full': 'Immersive Roleplay Mode',

    // Scopes & Sources
    'scope.conversation': 'This Chat',
    'scope.workspace': 'Project',
    'scope.global': 'Global Default',
    'scope.draft': 'New Chat Draft',
    'source.conversation': 'This Chat',
    'source.workspace': 'Project',
    'source.global': 'Global',
    'source.draft': 'Draft',
    'source.none': 'Vanilla',

    // Controls & Status
    'status.paused': 'Paused ({pair})',
    'status.active': 'Active',
    'status.vanilla': 'Inactive (Vanilla AGY)',
    'action.pause': 'Pause',
    'action.resume': 'Resume',
    'action.reanchor': 'Re-anchor Soul',
    'action.inherit': 'Inherit',
    'action.none': 'Vanilla (No Card)',
    'action.save': 'Save',
    'action.delete': 'Delete',
    'action.clone': 'Clone',
    'action.create': 'New',
    'action.preview': 'Preview Soul Prompt',

    // Tabs
    'tab.stage': 'Stage',
    'tab.library': 'Library',
    'tab.journal': 'Memory Journal',
    'tab.settings': 'Settings',

    // Host compatibility & Updates
    'compat.hostVersion': 'Host Version',
    'compat.shieldActive': '2.37.0 metadata shield active',
    'compat.safe': 'Compatible',
    'update.title': 'Plugin Updates',
    'update.check': 'Check for updates',
    'update.checking': 'Checking…',
    'update.available': 'Update available: v{version}',
    'update.upToDate': 'Up to date (v{version})',
    'update.apply': 'Update now',
    'update.updating': 'Updating…',
    'update.done': 'Updated to v{version}. Reloading…',
    'update.devRepo': 'Development git checkout — auto-update disabled',

    // Chat badges (metadata.user_markdown)
    'badge.full.init': '✨ **agy-soul** · {pair} ({mode}) · Active{extra}',
    'badge.full.switch': '✨ **agy-soul** · {pair} ({mode}) · Switched{extra}',
    'badge.full.compact': '✨ **agy-soul** · {pair} ({mode}) · Re-injected after compact{extra}',
    'badge.full.reanchor': '✨ **agy-soul** · {pair} ({mode}) · Re-anchored{extra}',
    'badge.full.recover': '✨ **agy-soul** · {pair} ({mode}) · Restored{extra}',
    'badge.full.memorySuffix': ' · with Soul Memory',
    'badge.clear.default': '🫧 **agy-soul** · Switched to vanilla assistant',
    'badge.clear.paused': '🫧 **agy-soul** · Persona paused (OOC), back to vanilla assistant',
    'badge.anchor': '⚓ **agy-soul** · {pair} · Anchor reinforced{extra}',
    'badge.anchor.reunionSuffix': ' · Reunion',
    'badge.reunion': '🕰️ **agy-soul** · {pair} · Reunion{gap}',
    'badge.reunion.gap': ' ({gap})',
    'badge.flashback': '💭 **agy-soul** · {pair} · Memory flashback{count}',
    'badge.flashback.count': ' ({count})',

    // Budget levels
    'budget.green': 'Light',
    'budget.yellow': 'Moderate',
    'budget.orange': 'Long',

    // Warnings & Errors
    'warn.missingCharacter': 'Character card "{id}" not found; fell back to no card.',
    'warn.missingUser': 'User card "{id}" not found; fell back to no card.',
    'error.invalidId': 'Invalid card ID: {id}',
    'error.cardNotFound': 'Card not found: {id}',
    'error.favoritesLimit': 'Favorites limit reached (max {max}).',
    'error.avatarTooLarge': 'Avatar file exceeds the 2MB limit.',
    'error.avatarInvalid': 'Only safe PNG, JPEG, WebP, or script-free SVG images are supported.',
  },
  'zh-CN': {
    // General & Branding
    'app.title': 'Soul Studio',
    'app.brand': 'agy-soul',
    'app.vanilla': '原版',
    'app.defaultCharName': '助手',
    'app.defaultUserName': '你',

    // Language
    'lang.label': '界面语言',
    'lang.en': 'English',
    'lang.zhCN': '中文',
    'lang.toggle': '中/EN',

    // Modes
    'mode.companion': '伴生',
    'mode.companion.full': '伴生工作模式',
    'mode.immersive': '沉浸',
    'mode.immersive.full': '沉浸扮演模式',

    // Scopes & Sources
    'scope.conversation': '当前对话',
    'scope.workspace': '当前项目',
    'scope.global': '全局默认',
    'scope.draft': '新对话预选',
    'source.conversation': '本对话',
    'source.workspace': '继承项目',
    'source.global': '继承全局',
    'source.draft': '新对话预选',
    'source.none': '原版',

    // Controls & Status
    'status.paused': '已暂停（{pair}）',
    'status.active': '已激活',
    'status.vanilla': '未激活（原版 AGY）',
    'action.pause': '暂停',
    'action.resume': '恢复',
    'action.reanchor': '巩固灵魂',
    'action.inherit': '继承上级',
    'action.none': '无卡原版',
    'action.save': '保存',
    'action.delete': '删除',
    'action.clone': '克隆',
    'action.create': '新建',
    'action.preview': '预览灵魂包',

    // Tabs
    'tab.stage': '装配',
    'tab.library': '卡片库',
    'tab.journal': '记忆手账',
    'tab.settings': '设置',

    // Host compatibility & Updates
    'compat.hostVersion': '宿主版本',
    'compat.shieldActive': '已启用 2.37.0 兼容护盾',
    'compat.safe': '兼容正常',
    'update.title': '插件更新',
    'update.check': '检查更新',
    'update.checking': '检查中…',
    'update.available': '发现新版本：v{version}',
    'update.upToDate': '已是最新版本（v{version}）',
    'update.apply': '立即更新',
    'update.updating': '正在更新…',
    'update.done': '已更新至 v{version}，正在重载…',
    'update.devRepo': '开发仓库目录，已禁用自动覆盖更新',

    // Chat badges (metadata.user_markdown)
    'badge.full.init': '✨ **agy-soul** · {pair}（{mode}）· 已激活{extra}',
    'badge.full.switch': '✨ **agy-soul** · {pair}（{mode}）· 已切换{extra}',
    'badge.full.compact': '✨ **agy-soul** · {pair}（{mode}）· 压缩后已重注{extra}',
    'badge.full.reanchor': '✨ **agy-soul** · {pair}（{mode}）· 已巩固灵魂{extra}',
    'badge.full.recover': '✨ **agy-soul** · {pair}（{mode}）· 兼容恢复已重注{extra}',
    'badge.full.memorySuffix': ' · 含灵魂记忆',
    'badge.clear.default': '🫧 **agy-soul** · 已切换为原版助手',
    'badge.clear.paused': '🫧 **agy-soul** · 已暂停扮演（OOC），回归原版助手',
    'badge.anchor': '⚓ **agy-soul** · {pair} · 已补注轻锚点{extra}',
    'badge.anchor.reunionSuffix': ' · 久别重逢',
    'badge.reunion': '🕰️ **agy-soul** · {pair} · 久别重逢{gap}',
    'badge.reunion.gap': '（{gap}）',
    'badge.flashback': '💭 **agy-soul** · {pair} · 闪回一段旧回忆{count}',
    'badge.flashback.count': '（{count} 条）',

    // Budget levels
    'budget.green': '清爽',
    'budget.yellow': '适中',
    'budget.orange': '偏长',

    // Warnings & Errors
    'warn.missingCharacter': '找不到模型人格卡 "{id}"，已自动降级为无卡。',
    'warn.missingUser': '找不到用户人格卡 "{id}"，已自动降级为无卡。',
    'error.invalidId': '无效的卡片 ID：{id}',
    'error.cardNotFound': '找不到指定卡片：{id}',
    'error.favoritesLimit': '常用搭配最多收藏 {max} 组。',
    'error.avatarTooLarge': '头像文件超过 2MB 上限。',
    'error.avatarInvalid': '仅支持安全的 PNG、JPEG、WebP 或无脚本 SVG 图片。',
  },
};

/**
 * Return the dictionary object for a language (defaulting to `'en'`).
 *
 * @param {string} [lang='en']
 * @returns {Record<string, string>}
 */
export function getDictionary(lang = DEFAULT_LANGUAGE) {
  const normalized = normalizeLanguage(lang);
  return MESSAGES[normalized] ?? MESSAGES[DEFAULT_LANGUAGE];
}

/**
 * Translate a message key and substitute `{var}` placeholders.
 * Defaults to `'en'` and falls back: `dict[key]` -> `MESSAGES.en[key]` -> `MESSAGES['zh-CN'][key]` -> `key`.
 *
 * @param {string} key
 * @param {Record<string, string | number | null | undefined>} [vars={}]
 * @param {string} [lang='en']
 * @returns {string}
 */
export function t(key, vars = {}, lang = DEFAULT_LANGUAGE) {
  const normalized = normalizeLanguage(lang);
  const dict = MESSAGES[normalized] ?? MESSAGES[DEFAULT_LANGUAGE];
  const template = dict[key] ?? MESSAGES.en[key] ?? MESSAGES['zh-CN'][key] ?? key;
  if (!vars || typeof vars !== 'object') return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) return match;
    const val = vars[name];
    return val === null || val === undefined ? '' : String(val);
  });
}
