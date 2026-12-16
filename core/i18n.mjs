export const DEFAULT_LANGUAGE = 'en';
export const SUPPORTED_LANGUAGES = Object.freeze(['en', 'zh-CN', 'ja']);

/**
 * Normalize any locale/language tag into a supported agy-soul language code:
 * - `ja` / `ja-*` / `ja_*` / `jp` / `jp-*` / `jp_*` -> `'ja'`
 * - `zh` / `zh-*` / `zh_*` -> `'zh-CN'`
 * - `en` / `en-*` / `en_*` / empty / unknown -> `'en'`
 *
 * @param {unknown} lang
 * @returns {'en' | 'zh-CN' | 'ja'}
 */
export function normalizeLanguage(lang) {
  if (typeof lang !== 'string') return DEFAULT_LANGUAGE;
  const normalized = lang.trim().toLowerCase();
  if (!normalized) return DEFAULT_LANGUAGE;
  if (
    normalized === 'ja' ||
    normalized.startsWith('ja-') ||
    normalized.startsWith('ja_') ||
    normalized === 'jp' ||
    normalized.startsWith('jp-') ||
    normalized.startsWith('jp_')
  ) {
    return 'ja';
  }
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
    'app.defaultUserName': 'the user',

    // Language
    'lang.label': 'Language',
    'lang.en': 'English',
    'lang.zhCN': '中文',
    'lang.ja': '日本語',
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
    'action.openStudio': 'Open Soul Studio to manage defaults, memory and the panel theme',

    // Tabs
    'tab.stage': 'Stage',
    'tab.library': 'Library',
    'tab.market': 'Soul Market',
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
    'update.dismiss': 'Dismiss this version',
    'update.versionsSkipped': '{count} versions',
    'update.viewDetails': 'View details',
    'update.later': 'Later',

    // Chat badges (metadata.user_markdown)
    'badge.full.init': '✨ **agy-soul** · {pair} ({mode}) · Active{extra}',
    'badge.full.switch': '✨ **agy-soul** · {pair} ({mode}) · Switched{extra}',
    'badge.full.compact': '✨ **agy-soul** · {pair} ({mode}) · Re-injected after compact{extra}',
    'badge.full.reanchor': '✨ **agy-soul** · {pair} ({mode}) · Re-anchored{extra}',
    'badge.full.recover': '✨ **agy-soul** · {pair} ({mode}) · Restored{extra}',
    'badge.full.retry': '♻️ **agy-soul** · {pair} ({mode}) · Restored safely{extra}',
    'badge.full.memorySuffix': ' · with Soul Memory',
    'badge.clear.default': '🫧 **agy-soul** · Switched to vanilla assistant',
    'badge.clear.paused': '🫧 **agy-soul** · Persona paused (OOC), back to vanilla assistant',
    'badge.anchor': '⚓ **agy-soul** · {pair} · Anchor reinforced{extra}',
    'badge.anchor.reunionSuffix': ' · Reunion',
    'badge.reunion': '🕰️ **agy-soul** · {pair} · Reunion{gap}',
    'badge.reunion.gap': ' ({gap})',
    'badge.flashback': '💭 **agy-soul** · {pair} · Memory flashback{count}',
    'badge.flashback.count': ' ({count})',

    // Delivery feedback status
    'delivery.inactive.short': 'Vanilla',
    'delivery.inactive.label': 'Vanilla · Zero Inject',
    'delivery.inactive.detailPaused': 'Persona is currently paused (OOC) for this chat',
    'delivery.inactive.detailVanilla': 'No persona card bound; vanilla zero-inject mode',
    'delivery.pendingClear.short': 'Clearing',
    'delivery.pendingClear.label': 'Pending · Vanilla next turn',
    'delivery.pendingClear.detail': 'Settings changed; next message exits persona and restores vanilla',
    'delivery.draftReady.short': 'Ready',
    'delivery.draftReady.label': 'Ready · Next chat turn 1',
    'delivery.draftReady.detail': 'Pre-selected for new chat; auto-injects on your first message',
    'delivery.pendingInject.short': 'Pending',
    'delivery.pendingInject.label': 'Pending · Next message',
    'delivery.pendingInject.detailSwitch': 'Cards or mode changed; full soul package injects on next message',
    'delivery.pendingInject.detailInit': 'Persona selected; injects into model context on next message',
    'delivery.verified.short': 'Injected',
    'delivery.verified.label': 'Injected · Verified',
    'delivery.verified.detailStep': 'Verified in conversation context at step {step} (turn {turns})',
    'delivery.verified.detailTranscript': 'Verified active persona injection in conversation transcript',
    'delivery.dropped.short': 'Dropped',
    'delivery.dropped.labelExhausted': 'Not detected · Check settings',
    'delivery.dropped.labelRetrying': 'Not detected · Retrying next',
    'delivery.dropped.detail':
      'Hook ran but <agy_soul> system message was not found in transcript; ensure Chat Badge Style is Native Collapsible or click Re-anchor',
    'delivery.unverified.short': 'Sent',
    'delivery.unverified.label': 'Injected · Verifying',
    'delivery.unverified.detail': 'Hook emitted soul package; awaiting transcript flush to verify',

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
    'app.defaultUserName': '用户',

    // Language
    'lang.label': '界面语言',
    'lang.en': 'English',
    'lang.zhCN': '中文',
    'lang.ja': '日本語',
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
    'action.openStudio': '打开 Soul Studio，管理默认选卡、记忆和面板配色',

    // Tabs
    'tab.stage': '装配',
    'tab.library': '卡片库',
    'tab.market': '人格集市',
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
    'update.dismiss': '忽略此版本',
    'update.versionsSkipped': '跨越 {count} 个版本',
    'update.viewDetails': '查看详情',
    'update.later': '稍后',

    // Chat badges (metadata.user_markdown)
    'badge.full.init': '✨ **agy-soul** · {pair}（{mode}）· 已激活{extra}',
    'badge.full.switch': '✨ **agy-soul** · {pair}（{mode}）· 已切换{extra}',
    'badge.full.compact': '✨ **agy-soul** · {pair}（{mode}）· 压缩后已重注{extra}',
    'badge.full.reanchor': '✨ **agy-soul** · {pair}（{mode}）· 已巩固灵魂{extra}',
    'badge.full.recover': '✨ **agy-soul** · {pair}（{mode}）· 兼容恢复已重注{extra}',
    'badge.full.retry': '♻️ **agy-soul** · {pair}（{mode}）· 已安全重注{extra}',
    'badge.full.memorySuffix': ' · 含灵魂记忆',
    'badge.clear.default': '🫧 **agy-soul** · 已切换为原版助手',
    'badge.clear.paused': '🫧 **agy-soul** · 已暂停扮演（OOC），回归原版助手',
    'badge.anchor': '⚓ **agy-soul** · {pair} · 已补注轻锚点{extra}',
    'badge.anchor.reunionSuffix': ' · 久别重逢',
    'badge.reunion': '🕰️ **agy-soul** · {pair} · 久别重逢{gap}',
    'badge.reunion.gap': '（{gap}）',
    'badge.flashback': '💭 **agy-soul** · {pair} · 闪回一段旧回忆{count}',
    'badge.flashback.count': '（{count} 条）',

    // Delivery feedback status
    'delivery.inactive.short': '原版',
    'delivery.inactive.label': '原版 · 零注入',
    'delivery.inactive.detailPaused': '当前对话已暂停扮演（OOC）',
    'delivery.inactive.detailVanilla': '未绑定人格卡，原生零注入模式',
    'delivery.pendingClear.short': '待解除',
    'delivery.pendingClear.label': '待解除 · 下条消息回归原版',
    'delivery.pendingClear.detail': '配置已变更，发送下一条消息时将退出扮演并恢复原版助手',
    'delivery.draftReady.short': '已就绪',
    'delivery.draftReady.label': '已就绪 · 新对话首轮生效',
    'delivery.draftReady.detail': '已保存预选配置，打开或发送首条消息时将自动注入',
    'delivery.pendingInject.short': '待注入',
    'delivery.pendingInject.label': '待注入 · 下条消息生效',
    'delivery.pendingInject.detailSwitch': '卡片或模式已变更，发送下一条消息时将重注完整灵魂包',
    'delivery.pendingInject.detailInit': '已选中人格卡，发送下一条消息时将自动注入模型上下文',
    'delivery.verified.short': '已注入',
    'delivery.verified.label': '已注入 · 已核验',
    'delivery.verified.detailStep': '已在第 {step} 步确认写入对话上下文（第 {turns} 轮）',
    'delivery.verified.detailTranscript': '已在对话记录中确认人格注入生效',
    'delivery.dropped.short': '未落盘',
    'delivery.dropped.labelExhausted': '未检测到注入 · 请检查设置',
    'delivery.dropped.labelRetrying': '未检测到注入 · 下轮自动重试',
    'delivery.dropped.detail':
      'Hook 已执行但对话记录中未找到 <agy_soul> 系统消息，可能被宿主丢弃；请确认徽章样式为「原生折叠块」或点击「巩固灵魂」',
    'delivery.unverified.short': '已写入',
    'delivery.unverified.label': '已注入 · 待核验',
    'delivery.unverified.detail': 'Hook 已输出灵魂包，等待对话记录落盘后完成核验',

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
  ja: {
    // General & Branding
    'app.title': 'Soul Studio',
    'app.brand': 'agy-soul',
    'app.vanilla': '標準',
    'app.defaultCharName': 'アシスタント',
    'app.defaultUserName': 'ユーザー',

    // Language
    'lang.label': '表示言語',
    'lang.en': 'English',
    'lang.zhCN': '中文',
    'lang.ja': '日本語',
    'lang.toggle': '中/EN',

    // Modes
    'mode.companion': '相棒',
    'mode.companion.full': '相棒モード',
    'mode.immersive': '没入',
    'mode.immersive.full': '没入モード',

    // Scopes & Sources
    'scope.conversation': 'このチャット',
    'scope.workspace': 'プロジェクト',
    'scope.global': 'グローバル既定',
    'scope.draft': '新規チャット下書き',
    'source.conversation': 'このチャット',
    'source.workspace': 'プロジェクト継承',
    'source.global': 'グローバル継承',
    'source.draft': '新規下書き',
    'source.none': '標準',

    // Controls & Status
    'status.paused': '一時停止中（{pair}）',
    'status.active': '有効',
    'status.vanilla': '未設定（標準 AGY）',
    'action.pause': '一時停止',
    'action.resume': '再開',
    'action.reanchor': '魂を再固定',
    'action.inherit': '上位を継承',
    'action.none': '標準（カードなし）',
    'action.save': '保存',
    'action.delete': '削除',
    'action.clone': '複製',
    'action.create': '新規作成',
    'action.preview': 'プロンプトを確認',
    'action.openStudio': 'Soul Studio を開いて既定のカード、思い出、パネルの配色を管理',

    // Tabs
    'tab.stage': 'ステージ',
    'tab.library': 'カード庫',
    'tab.market': '人格マーケット',
    'tab.journal': '思い出手帳',
    'tab.settings': '設定',

    // Host compatibility & Updates
    'compat.hostVersion': 'ホストバージョン',
    'compat.shieldActive': '2.37.0 メタデータ保護が有効',
    'compat.safe': '互換性OK',
    'update.title': 'プラグイン更新',
    'update.check': '更新を確認',
    'update.checking': '確認中…',
    'update.available': '新バージョンあり：v{version}',
    'update.upToDate': '最新バージョンです（v{version}）',
    'update.apply': '今すぐ更新',
    'update.updating': '更新中…',
    'update.done': 'v{version} に更新しました。再読み込み中…',
    'update.devRepo': '開発用 Git リポジトリのため自動更新は無効です',
    'update.dismiss': 'このバージョンを無視',
    'update.versionsSkipped': '{count} バージョン分',
    'update.viewDetails': '詳細を見る',
    'update.later': 'あとで',

    // Chat badges (metadata.user_markdown)
    'badge.full.init': '✨ **agy-soul** · {pair}（{mode}）· 有効化{extra}',
    'badge.full.switch': '✨ **agy-soul** · {pair}（{mode}）· 切り替え完了{extra}',
    'badge.full.compact': '✨ **agy-soul** · {pair}（{mode}）· 圧縮後に再注入{extra}',
    'badge.full.reanchor': '✨ **agy-soul** · {pair}（{mode}）· 魂を再固定{extra}',
    'badge.full.recover': '✨ **agy-soul** · {pair}（{mode}）· 互換復旧で再注入{extra}',
    'badge.full.retry': '♻️ **agy-soul** · {pair}（{mode}）· 安全に再注入{extra}',
    'badge.full.memorySuffix': ' · 思い出記憶つき',
    'badge.clear.default': '🫧 **agy-soul** · 標準アシスタントに戻しました',
    'badge.clear.paused': '🫧 **agy-soul** · ペルソナ一時停止（OOC）・標準アシスタントに戻しました',
    'badge.anchor': '⚓ **agy-soul** · {pair} · アンカー補強済み{extra}',
    'badge.anchor.reunionSuffix': ' · 久しぶりの再会',
    'badge.reunion': '🕰️ **agy-soul** · {pair} · 久しぶりの再会{gap}',
    'badge.reunion.gap': '（{gap}）',
    'badge.flashback': '💭 **agy-soul** · {pair} · 記憶フラッシュバック{count}',
    'badge.flashback.count': '（{count} 件）',

    // Delivery feedback status
    'delivery.inactive.short': '標準',
    'delivery.inactive.label': '標準 · 注入なし',
    'delivery.inactive.detailPaused': 'このチャットではペルソナを一時停止中（OOC）です',
    'delivery.inactive.detailVanilla': 'カード未設定のため、標準モード（注入なし）で動作中',
    'delivery.pendingClear.short': '解除待ち',
    'delivery.pendingClear.label': '解除待ち · 次の発言で標準へ',
    'delivery.pendingClear.detail': '設定が変更されました。次のメッセージ送信時に標準アシスタントへ戻ります',
    'delivery.draftReady.short': '準備完了',
    'delivery.draftReady.label': '準備完了 · 新規チャット初回に適用',
    'delivery.draftReady.detail': '新規チャット用に予約済みです。最初のメッセージ送信時に自動注入されます',
    'delivery.pendingInject.short': '注入待ち',
    'delivery.pendingInject.label': '注入待ち · 次の発言で反映',
    'delivery.pendingInject.detailSwitch': 'カードまたはモードが変更されました。次のメッセージ送信時に魂パックを再注入します',
    'delivery.pendingInject.detailInit': 'ペルソナを選択しました。次のメッセージ送信時にコンテキストへ自動注入されます',
    'delivery.verified.short': '注入済み',
    'delivery.verified.label': '注入済み · 確認完了',
    'delivery.verified.detailStep': 'ステップ {step} で会話コンテキストへの書き込みを確認済み（{turns} ターン目）',
    'delivery.verified.detailTranscript': '会話ログでペルソナ注入の適用を確認済みです',
    'delivery.dropped.short': '未検出',
    'delivery.dropped.labelExhausted': '注入未検出 · 設定を確認',
    'delivery.dropped.labelRetrying': '注入未検出 · 次回自動リトライ',
    'delivery.dropped.detail':
      'Hook は実行されましたが会話ログに <agy_soul> が見つかりませんでした。バッジ表示を「ネイティブ折りたたみ」にするか「魂を再固定」を押してください',
    'delivery.unverified.short': '送信済み',
    'delivery.unverified.label': '注入済み · 確認中',
    'delivery.unverified.detail': 'Hook が魂パックを出力しました。会話ログの反映を待って確認します',

    // Budget levels
    'budget.green': '軽やか',
    'budget.yellow': '標準',
    'budget.orange': '長め',

    // Warnings & Errors
    'warn.missingCharacter': 'キャラクターカード「{id}」が見つからないため、カードなしに切り替えました。',
    'warn.missingUser': 'ユーザーカード「{id}」が見つからないため、カードなしに切り替えました。',
    'error.invalidId': '無効なカード ID です：{id}',
    'error.cardNotFound': 'カードが見つかりません：{id}',
    'error.favoritesLimit': 'お気に入りは最大 {max} 件まで登録できます。',
    'error.avatarTooLarge': 'アバター画像は 2MB 以下にしてください。',
    'error.avatarInvalid': '安全な PNG・JPEG・WebP・スクリプトなしの SVG 画像のみ対応しています。',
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
 * Defaults to `'en'` and falls back: `dict[key]` -> `MESSAGES.en[key]` -> `MESSAGES['zh-CN'][key]` -> `MESSAGES.ja[key]` -> `key`.
 *
 * @param {string} key
 * @param {Record<string, string | number | null | undefined>} [vars={}]
 * @param {string} [lang='en']
 * @returns {string}
 */
export function t(key, vars = {}, lang = DEFAULT_LANGUAGE) {
  const normalized = normalizeLanguage(lang);
  const dict = MESSAGES[normalized] ?? MESSAGES[DEFAULT_LANGUAGE];
  const template = dict[key] ?? MESSAGES.en[key] ?? MESSAGES['zh-CN'][key] ?? MESSAGES.ja[key] ?? key;
  if (!vars || typeof vars !== 'object') return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) return match;
    const val = vars[name];
    return val === null || val === undefined ? '' : String(val);
  });
}
