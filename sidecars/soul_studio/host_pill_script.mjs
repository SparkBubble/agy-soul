// Host-DOM Shadow-DOM Composer Status Bar Persona Pill & Quick-Switch Popover for agy-soul.
// Zero npm dependencies. Emits a self-contained classic-JS IIFE safe for `new vm.Script(...)`
// and Antigravity Hub main-frame injection via ephemeral CDP micro-loader.

import { CJK_FONTS, t } from '../../core/i18n.mjs';

function safeJsonLiteral(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export const PILL_I18N = Object.freeze({
  en: Object.freeze({
    srcDraft: 'New Chat Draft',
    srcConv: 'This Chat',
    srcWs: 'Workspace',
    srcGlobal: 'Global',
    srcNone: 'Vanilla',
    vanillaAssistant: 'Vanilla Assistant',
    vanillaShort: 'Vanilla',
    pendingReflectAria: 'Memory review reminder',
    tipPaused: 'Paused',
    tipSourcePrefix: 'Source: ',
    tipReflect: 'Memory review reminder',
    statusPaused: 'Paused (OOC)',
    reflectTag: '● Journal',
    btnResume: '▶ Resume',
    btnPause: '⏸ Pause',
    tipResume: 'Resume persona for this chat',
    tipPause: 'Pause persona for this chat (OOC)',
    tipPauseDraft: 'Available after sending the first message',
    btnReanchor: '🔄 Re-anchor',
    tipReanchor: 'Re-inject full persona package on next turn',
    tipReanchorDraft: 'Available after sending the first message',
    hintReanchored: 'Scheduled full persona re-anchor for next turn',
    secFavorites: '⭐ Favorites',
    favFallback: 'Favorite',
    secCharacter: 'Character',
    scopeDraft: 'New Chat Draft · This chat only',
    scopeConv: 'Scope: This chat',
    secUser: 'User',
    chipInherit: '↩ Inherit',
    chipVanilla: '✦ Vanilla',
    scopeNote: 'Edit workspace & global defaults in the side panel',
    errPrefix: 'Action failed: ',
    errRetry: 'Please try again',
    tier3Hint: 'Ready: click ··· → Plugins → Soul Studio at top-right (or + on 2.36) to open',
    btnEditCard: '✏️ Edit Card',
    tipEditCard: 'Edit active card in the side panel',
    btnNewCard: '➕ New Card',
    tipNewCard: 'Create a new character card in the side panel',
    btnSidePanel: '⚙ Side Panel',
    tipSidePanel: t('action.openStudio', {}, 'en'),
    accessTitle: t('memory.accessTitle', {}, 'en'),
    accessHint: t('memory.accessHint', {}, 'en'),
    accessReview: t('memory.accessReview', {}, 'en'),
    tipLangToggle: 'Switch interface language (EN / ZH / JA)',
    deliveryVanilla: 'Vanilla',
    deliveryPending: 'Pending',
    deliveryVerified: 'Verified',
    deliveryDrop: 'Dropped',
    hintPendingInject: ' · Injects on next message',
    hintPendingClear: ' · Reverts on next message',
    hintVerified: ' · Verified active',
    actionPaused: 'Persona paused (OOC)',
    actionResumed: 'Persona resumed',
    actionFavApplied: 'Applied favorite',
    actionCharInherit: 'Character reverted to inherit',
    actionCharVanilla: 'Character set to vanilla',
    actionCharSelected: 'Character: ',
    actionUserInherit: 'User reverted to inherit',
    actionUserVanilla: 'User card cleared',
    actionUserSelected: 'User: ',
    'update.ariaLabel': 'Update available',
    'update.badgeTooltip': 'Update available: v{version}',
    'update.title': 'New version v{current} → v{latest}',
    'update.titleSimple': 'New version v{latest}',
    'update.multiVersion': '({count} versions)',
    'update.breakingTag': 'Breaking',
    'update.fallbackSummary': 'A newer release is ready to install.',
    'update.apply': 'Update now',
    'update.applying': 'Updating…',
    'update.applied': 'Updated! Reloading…',
    'update.viewDetails': 'View details',
    'update.dismiss': 'Dismiss this version',
    'update.devRepoHint': 'Dev repo checkout — auto-update disabled',
    'update.failed': 'Update failed: ',
  }),
  'zh-CN': Object.freeze({
    srcDraft: '新对话预选',
    srcConv: '本对话',
    srcWs: '继承项目',
    srcGlobal: '继承全局',
    srcNone: '原版',
    vanillaAssistant: '原版助手',
    vanillaShort: '原版',
    pendingReflectAria: '记忆整理提醒',
    tipPaused: '已暂停',
    tipSourcePrefix: '来源：',
    tipReflect: '记忆整理提醒',
    statusPaused: '已暂停 (OOC)',
    reflectTag: '● 记忆整理提醒',
    btnResume: '▶ 恢复',
    btnPause: '⏸ 暂停',
    tipResume: '恢复当前对话的角色设定',
    tipPause: '临时暂停当前对话 (OOC)',
    tipPauseDraft: '发送首条消息进入对话后可暂停',
    btnReanchor: '🔄 巩固',
    tipReanchor: '在下一条消息重新载入完整提示词',
    tipReanchorDraft: '发送首条消息进入对话后可巩固',
    hintReanchored: '将在下一条消息重新载入角色设定',
    secFavorites: '⭐ 常用搭配',
    favFallback: '常用搭配',
    secCharacter: '角色卡',
    scopeDraft: '新对话预选 · 仅作用于本次对话',
    scopeConv: '作用：本对话',
    secUser: '用户卡',
    chipInherit: '↩ 继承上级',
    chipVanilla: '✦ 无卡原版',
    scopeNote: '项目/全局默认配置请在右侧半屏面板中修改',
    errPrefix: '操作失败：',
    errRetry: '请稍后重试',
    tier3Hint: '已就绪：点击右上角 ··· → Plugins → Soul Studio（2.36 点击右侧 +）即可直达',
    btnEditCard: '✏️ 编辑当前卡',
    tipEditCard: '在右侧半屏面板中编辑当前生效卡片',
    btnNewCard: '➕ 新建卡片',
    tipNewCard: '在右侧半屏面板中新建空白角色卡',
    btnSidePanel: '⚙ 半屏面板',
    tipSidePanel: t('action.openStudio', {}, 'zh-CN'),
    accessTitle: t('memory.accessTitle', {}, 'zh-CN'),
    accessHint: t('memory.accessHint', {}, 'zh-CN'),
    accessReview: t('memory.accessReview', {}, 'zh-CN'),
    tipLangToggle: '切换界面语言 (EN / 中 / 日)',
    deliveryVanilla: '原版',
    deliveryPending: '待注入',
    deliveryVerified: '已核验',
    deliveryDrop: '未落盘',
    hintPendingInject: ' · 将在下条消息注入',
    hintPendingClear: ' · 将在下条消息回归原版',
    hintVerified: ' · 当前对话已核验',
    actionPaused: '已暂停扮演 (OOC)',
    actionResumed: '已恢复灵魂扮演',
    actionFavApplied: '已切换常用搭配',
    actionCharInherit: '角色卡已恢复继承上级',
    actionCharVanilla: '已切换为无卡原版',
    actionCharSelected: '已切换角色：',
    actionUserInherit: '用户卡已恢复继承上级',
    actionUserVanilla: '已清除用户卡',
    actionUserSelected: '已切换用户：',
    'update.ariaLabel': '发现新版本',
    'update.badgeTooltip': '有新版本 v{version} 可用',
    'update.title': '有新版本 v{current} → v{latest}',
    'update.titleSimple': '有新版本 v{latest}',
    'update.multiVersion': '(含 {count} 个版本)',
    'update.breakingTag': '含破坏性变更',
    'update.fallbackSummary': '有可用更新。具体变更见发行说明。',
    'update.apply': '立即更新',
    'update.applying': '正在更新…',
    'update.applied': '已更新！正在重载…',
    'update.viewDetails': '查看详情',
    'update.dismiss': '忽略此版本',
    'update.devRepoHint': '开发仓库目录，已禁用自动更新',
    'update.failed': '更新失败：',
  }),
  ja: Object.freeze({
    srcDraft: '新規下書き',
    srcConv: 'このチャット',
    srcWs: 'プロジェクト継承',
    srcGlobal: 'グローバル継承',
    srcNone: '標準',
    vanillaAssistant: '標準アシスタント',
    vanillaShort: '標準',
    pendingReflectAria: '記憶の整理通知',
    tipPaused: '一時停止中',
    tipSourcePrefix: '適用元：',
    tipReflect: '記憶の整理通知',
    statusPaused: '一時停止中 (OOC)',
    reflectTag: '● 日記',
    btnResume: '▶ 再開',
    btnPause: '⏸ 一時停止',
    tipResume: 'このチャットのペルソナを再開',
    tipPause: 'このチャットを一時停止 (OOC)',
    tipPauseDraft: '最初のメッセージ送信後に利用できます',
    btnReanchor: '🔄 再固定',
    tipReanchor: '次のメッセージでプロンプト全体を再読み込み',
    tipReanchorDraft: '最初のメッセージ送信後に利用できます',
    hintReanchored: '次のメッセージでキャラクター設定を再読み込みします',
    secFavorites: '⭐ お気に入り',
    favFallback: 'お気に入り',
    secCharacter: 'キャラクター',
    scopeDraft: '新規下書き · このチャットのみ',
    scopeConv: '範囲：このチャット',
    secUser: 'ユーザー',
    chipInherit: '↩ 上位を継承',
    chipVanilla: '✦ カードなし',
    scopeNote: 'プロジェクト・グローバル既定は右側のサイドパネルで変更できます',
    errPrefix: '操作に失敗しました：',
    errRetry: 'しばらくしてから再試行してください',
    tier3Hint: '準備完了：右上の ··· → Plugins → Soul Studio（2.36 は右側の +）から開けます',
    btnEditCard: '✏️ カード編集',
    tipEditCard: '有効なカードをサイドパネルで編集',
    btnNewCard: '➕ 新規作成',
    tipNewCard: 'サイドパネルで新しいキャラクターカードを作成',
    btnSidePanel: '⚙ サイドパネル',
    tipSidePanel: t('action.openStudio', {}, 'ja'),
    accessTitle: t('memory.accessTitle', {}, 'ja'),
    accessHint: t('memory.accessHint', {}, 'ja'),
    accessReview: t('memory.accessReview', {}, 'ja'),
    tipLangToggle: '表示言語を切り替え (EN / 中 / 日)',
    deliveryVanilla: '標準',
    deliveryPending: '注入待ち',
    deliveryVerified: '確認完了',
    deliveryDrop: '未検出',
    hintPendingInject: ' · 次のメッセージで注入',
    hintPendingClear: ' · 次のメッセージで標準へ戻ります',
    hintVerified: ' · 適用確認済み',
    actionPaused: 'ペルソナを一時停止しました (OOC)',
    actionResumed: 'ペルソナを再開しました',
    actionFavApplied: 'お気に入りを適用しました',
    actionCharInherit: 'キャラクターを上位継承に戻しました',
    actionCharVanilla: 'キャラクターをカードなしにしました',
    actionCharSelected: 'キャラクター変更：',
    actionUserInherit: 'ユーザーを上位継承に戻しました',
    actionUserVanilla: 'ユーザーカードを解除しました',
    actionUserSelected: 'ユーザー変更：',
    'update.ariaLabel': '新バージョンあり',
    'update.badgeTooltip': '新バージョン v{version} あり',
    'update.title': '新バージョン v{current} → v{latest}',
    'update.titleSimple': '新バージョン v{latest}',
    'update.multiVersion': '({count} バージョン)',
    'update.breakingTag': '破壊的変更',
    'update.fallbackSummary': '新しいリリースをインストールできます。',
    'update.apply': '今すぐ更新',
    'update.applying': '更新中…',
    'update.applied': '更新完了！再読み込み中…',
    'update.viewDetails': '詳細を見る',
    'update.dismiss': 'このバージョンを無視',
    'update.devRepoHint': '開発リポジトリのため自動更新は無効です',
    'update.failed': '更新に失敗しました：',
  }),
});

/**
 * Build the classic-JS IIFE served at `GET /host/<capToken>/pill.js`.
 *
 * @param {{ bridgeOrigin?: string, capToken?: string, rpcToken?: string, pluginName?: string }} [params]
 * @returns {string}
 */
export function buildHostPillScript({ bridgeOrigin = '', capToken = '', rpcToken = '', pluginName = '' } = {}) {
  const cleanOrigin = String(bridgeOrigin || '').replace(/\/+$/, '');
  const cleanCap = String(capToken || '');
  const cleanRpc = String(rpcToken || '');
  const rawPluginName = typeof pluginName === 'string' && pluginName.trim() ? pluginName.trim() : 'agy-soul';
  const cleanPluginName = /^[a-z0-9][a-z0-9._-]{0,127}$/.test(rawPluginName) ? rawPluginName : 'agy-soul';
  const escapedPluginPattern = cleanPluginName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return `;(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top && window !== window.top) return;

  // Clean up any previous agy-soul pill instance before mounting fresh.
  try {
    if (typeof window.__AGY_SOUL_PILL_CLEANUP__ === 'function') {
      window.__AGY_SOUL_PILL_CLEANUP__();
    }
  } catch (_) {}

  var BRIDGE_ORIGIN = ${safeJsonLiteral(cleanOrigin)};
  var CAP_TOKEN = ${safeJsonLiteral(cleanCap)};
  var RPC_TOKEN = ${safeJsonLiteral(cleanRpc)};
  var PLUGIN_NAME = ${safeJsonLiteral(cleanPluginName)};
  var PLUGIN_PATTERN = ${safeJsonLiteral(escapedPluginPattern)};
  var BASE_URL = BRIDGE_ORIGIN + '/host/' + encodeURIComponent(CAP_TOKEN);
  var RPC_URL = BASE_URL + '/rpc';
  var EVENTS_URL = BASE_URL + '/events';
  var AVATAR_URL_PREFIX = BASE_URL + '/avatar?file=';

  var PILL_HOST_ID = 'agy-soul-pill-host';
  var PILL_HOST_ATTR = 'data-agy-soul-pill-host';
  var POPOVER_HOST_ID = 'agy-soul-pill-popover-host';
  var LOADER_SCRIPT_ID = 'agy-soul-pill-loader';
  var INHERIT_SENTINEL = '__inherit__';
  var NON_MAIN_COMPOSER_SELECTOR =
    '[data-side-panel-composer], [data-testid="side-question-tab-content"], [data-testid="subagent-tab-composer"], [data-testid="voice-dock-composer"]';
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var SAFE_AVATAR_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\\.(png|jpg|jpeg|webp|svg)$/;

  var destroyed = false;
  var eventSource = null;
  var domObserver = null;
  var syncDebounceTimer = null;
  var pathPollTimer = null;
  var deliveryPollTimer = null;
  var deliveryPollStartedAt = 0;
  var deliveryPollKey = '';
  var hintClearTimer = null;
  var lastLocationPath = String((window.location && window.location.pathname) || '');
  var DELIVERY_POLL_INTERVAL_MS = 2500;
  var DELIVERY_POLL_MAX_DURATION_MS = 180000;
  var TRANSIENT_DELIVERY_STATES = {
    pending_inject: true,
    pending_clear: true,
    injected_unverified: true,
  };

  // Map<HTMLElement footer, { host, shadow, btn, view, primary, conversationId, snapshot, loading, reqSeq }>
  var mountedPills = new Map();
  // Cache latest snapshot per conversationId (empty string = new-chat draft/no-conv)
  var snapshotCache = new Map();
  // Track pending new-chat draft for auto-claim when '' -> newConvId
  var lastPendingDraft = null;
  var hadEmptyConvPane = false;
  var knownConvIds = new Set();
  var claimingDraftKey = '';
  var activationInFlight = null;

  // Shared popover state
  var popoverHost = null;
  var popoverShadow = null;
  var popoverOpen = false;
  var popoverAnchorPill = null;
  var popoverBusy = false;
  var popoverHint = '';
  var updateUiState = {
    status: 'idle', // 'idle' | 'applying' | 'applied' | 'error'
    version: '',
    appliedVersion: '',
    message: '',
    snapshotUpdateStatus: null,
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hashColor(seed) {
    var palette = [
      '#7c3aed',
      '#2563eb',
      '#0d9488',
      '#db2777',
      '#d97706',
      '#4f46e5',
      '#059669',
      '#e11d48',
    ];
    var s = String(seed || 'soul');
    var h = 0;
    for (var i = 0; i < s.length; i += 1) {
      h = (h * 31 + s.charCodeAt(i)) >>> 0;
    }
    return palette[h % palette.length];
  }

  function firstGlyph(name, fallback) {
    var s = String(name || '').trim();
    if (!s) return fallback || '✦';
    return Array.from(s)[0] || fallback || '✦';
  }

  function safeAvatarUrl(fileName) {
    var f = String(fileName || '').trim();
    if (!SAFE_AVATAR_RE.test(f)) return '';
    return AVATAR_URL_PREFIX + encodeURIComponent(f);
  }

  var I18N = ${safeJsonLiteral(PILL_I18N)};

  function resolveLang(snap) {
    var raw =
      (snap && typeof snap.language === 'string' && snap.language) ||
      (snap && snap.settings && typeof snap.settings.language === 'string' && snap.settings.language) ||
      '';
    var norm = String(raw || '').trim().toLowerCase();
    if (
      norm === 'ja' ||
      norm.indexOf('ja-') === 0 ||
      norm.indexOf('ja_') === 0 ||
      norm === 'jp' ||
      norm.indexOf('jp-') === 0 ||
      norm.indexOf('jp_') === 0
    ) {
      return 'ja';
    }
    if (norm === 'zh' || norm.indexOf('zh-') === 0 || norm.indexOf('zh_') === 0) {
      return 'zh-CN';
    }
    return 'en';
  }

  function tr(snap, key, vars) {
    var lang = resolveLang(snap);
    var dict = I18N[lang] || I18N.en;
    var template = dict[key] || I18N.en[key] || I18N['zh-CN'][key] || I18N.ja[key] || key;
    if (!vars || typeof vars !== 'object') return template;
    return String(template).replace(/\\{([A-Za-z0-9_]+)\\}/g, function (match, name) {
      if (!Object.prototype.hasOwnProperty.call(vars, name)) return match;
      var val = vars[name];
      return val === null || val === undefined ? '' : String(val);
    });
  }

  function cleanVersionText(v) {
    return String(v == null ? '' : v).trim().replace(/^v/i, '');
  }

  function getNotifiableUpdate(snap) {
    if (!snap || typeof snap !== 'object') return null;
    var u = snap.updateStatus;
    if (!u || typeof u !== 'object') return null;
    if (u.shouldNotify !== true) return null;
    if (u.updateAvailable === false || u.dismissed === true) return null;
    var latest = cleanVersionText(u.latestVersion);
    if (updateUiState.appliedVersion && latest && updateUiState.appliedVersion === latest) {
      return null;
    }
    return u;
  }

  function applyUpdateStatusToAllSnapshots(nextUpdateStatus) {
    var cloneObj = nextUpdateStatus && typeof nextUpdateStatus === 'object'
      ? Object.assign({}, nextUpdateStatus)
      : null;
    mountedPills.forEach(function (p) {
      if (p && p.snapshot) {
        p.snapshot.updateStatus = cloneObj ? Object.assign({}, cloneObj) : null;
        renderPillEntry(p);
      }
    });
    snapshotCache.forEach(function (cached) {
      if (cached && typeof cached === 'object') {
        cached.updateStatus = cloneObj ? Object.assign({}, cloneObj) : null;
      }
    });
  }

  function sourceLabel(source, snap) {
    if (source === 'draft') return tr(snap, 'srcDraft');
    if (source === 'conversation') return tr(snap, 'srcConv');
    if (source === 'workspace') return tr(snap, 'srcWs');
    if (source === 'global') return tr(snap, 'srcGlobal');
    return tr(snap, 'srcNone');
  }

  function extractValidPendingDraft(snap) {
    if (!snap || typeof snap !== 'object') return null;
    var draft = Object.prototype.hasOwnProperty.call(snap, 'pendingDraft')
      ? snap.pendingDraft
      : (snap.bindings && snap.bindings.pendingDraft) || null;
    if (!draft || typeof draft !== 'object') return null;
    if (draft.expiresAt) {
      var expTs = Date.parse(draft.expiresAt);
      if (!isNaN(expTs) && expTs <= Date.now()) return null;
    }
    return draft;
  }

  function updateDraftTracker(snap) {
    // Other chats filter pendingDraft by their own workspace. An empty
    // result there says nothing about the selection in the blank pane.
    if (!snap || typeof snap !== 'object' || snap.conversationId) return;
    var draft = extractValidPendingDraft(snap);
    if (draft) {
      lastPendingDraft = {
        token: String(draft.token || ''),
      };
    } else if (
      Object.prototype.hasOwnProperty.call(snap, 'pendingDraft') ||
      (snap.bindings && Object.prototype.hasOwnProperty.call(snap.bindings, 'pendingDraft'))
    ) {
      lastPendingDraft = null;
    }
  }

  function buildPairTitle(resolved, snap) {
    if (!resolved) return tr(snap, 'vanillaAssistant');
    var charName = resolved.character && resolved.character.name ? String(resolved.character.name) : '';
    var userName = resolved.user && resolved.user.name ? String(resolved.user.name) : '';
    if (charName && userName) return charName + ' × ' + userName;
    if (charName) return charName;
    if (userName) return userName;
    return tr(snap, 'vanillaAssistant');
  }

  function buildCompactPillLabel(resolved, snap) {
    if (!resolved || (!resolved.active && !resolved.paused)) return tr(snap, 'vanillaShort');
    var charName = resolved.character && resolved.character.name ? String(resolved.character.name).trim() : '';
    var userName = resolved.user && resolved.user.name ? String(resolved.user.name).trim() : '';
    if (charName && userName) {
      var combined = charName + ' × ' + userName;
      return combined.length <= 9 ? combined : charName;
    }
    if (charName) return charName;
    if (userName) return userName;
    return tr(snap, 'vanillaShort');
  }

  function callRpc(action, payload) {
    return window
      .fetch(RPC_URL, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          'X-Soul-Token': RPC_TOKEN,
        },
        body: JSON.stringify({
          action: action,
          payload: payload && typeof payload === 'object' ? payload : {},
        }),
      })
      .then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && data.error) || 'HTTP ' + res.status);
          }
          return data;
        });
      });
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      if (typeof el.checkVisibility === 'function') {
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
          return false;
        }
      }
    } catch (_) {}
    try {
      var rect = el.getBoundingClientRect();
      if (rect && (rect.width > 0 || rect.height > 0)) {
        var vw = window.innerWidth || 0;
        var vh = window.innerHeight || 0;
        if (vw > 0 && vh > 0) {
          if (Math.min(rect.bottom, vh) <= Math.max(rect.top, 0)) return false;
          if (Math.min(rect.right, vw) <= Math.max(rect.left, 0)) return false;
        }
        return true;
      }
      // Fallback for synthetic/headless DOMs without layout metrics
      var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
      return true;
    } catch (_) {
      return true;
    }
  }

  function extractConversationIdFromPath() {
    try {
      var pathname = String((window.location && window.location.pathname) || '');
      var m = pathname.match(/\\/c\\/([0-9a-f-]{36})/i);
      return m ? m[1] : '';
    } catch (_) {
      return '';
    }
  }

  function extractConversationIdFromView(view) {
    if (!view || typeof view.getAttribute !== 'function') return '';
    var id = String(view.getAttribute('data-cascade-id') || '').trim();
    if (UUID_RE.test(id)) return id;
    return id && /^[A-Za-z0-9._-]{4,128}$/.test(id) ? id : '';
  }

  function findMainFooters() {
    var candidates = [];
    var seen = new Set();

    function collect(selector) {
      var nodes = document.querySelectorAll(selector);
      for (var i = 0; i < nodes.length; i += 1) {
        var el = nodes[i];
        if (!el || seen.has(el)) continue;
        if (el.closest && el.closest(NON_MAIN_COMPOSER_SELECTOR)) continue;
        if (!isElementVisible(el)) continue;
        seen.add(el);
        var view = el.closest ? el.closest('[data-testid="conversation-view"]') : null;
        var pane = (view && view.closest ? view.closest('[data-pane-id]') : null) ||
          (el.closest ? el.closest('[data-pane-id]') : null);
        candidates.push({
          footer: el,
          view: view || null,
          pane: pane || null,
          hasView: Boolean(view),
          focused: !(pane && pane.hasAttribute && pane.hasAttribute('data-pane-unfocused')),
        });
      }
    }

    collect('.agy-composer-footer > div:first-child');
    if (candidates.length === 0) {
      collect('.agy-composer-footer');
    }
    if (candidates.length === 0) {
      collect('[data-testid="agent-input-box"] footer');
    }

    if (candidates.length === 0) return [];

    var primaryIdx = -1;
    for (var j = 0; j < candidates.length; j += 1) {
      if (candidates[j].pane && candidates[j].focused) {
        primaryIdx = j;
        break;
      }
    }
    if (primaryIdx < 0) {
      for (var k = 0; k < candidates.length; k += 1) {
        if (candidates[k].hasView) {
          primaryIdx = k;
          break;
        }
      }
    }
    if (primaryIdx < 0) primaryIdx = 0;

    return candidates.map(function (item, idx) {
      item.primary = idx === primaryIdx;
      return item;
    });
  }

  function resolveConversationIdForEntry(item) {
    var fromView = extractConversationIdFromView(item.view);
    if (fromView) return fromView;
    if (!item.view && item.pane) {
      var localViews = item.pane.querySelectorAll('[data-testid="conversation-view"]');
      if (localViews.length === 1) return extractConversationIdFromView(localViews[0]);
    }
    // A sibling or hidden view can still point to the last chat. The route
    // is only a fallback for hosts with no per-view conversation marker.
    if (!item.primary || document.querySelector('[data-testid="conversation-view"][data-cascade-id]')) return '';
    return extractConversationIdFromPath();
  }

  function buildAvatarElement(card, sizePx, isVanilla) {
    var wrap = document.createElement('span');
    wrap.className = 'soul-av';
    wrap.style.width = sizePx + 'px';
    wrap.style.height = sizePx + 'px';
    wrap.style.fontSize = Math.max(9, Math.floor(sizePx * 0.6)) + 'px';

    if (isVanilla || !card) {
      wrap.classList.add('soul-av-vanilla');
      wrap.textContent = '✦';
      return wrap;
    }

    var color = hashColor(card.id || card.name || 'soul');
    wrap.style.background = color;
    var url = safeAvatarUrl(card.avatar);
    if (url) {
      var img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onerror = function () {
        try {
          img.remove();
          wrap.textContent = firstGlyph(card.name, '✦');
        } catch (_) {}
      };
      wrap.appendChild(img);
    } else {
      wrap.textContent = firstGlyph(card.name, '✦');
    }
    return wrap;
  }

  var FONT_CSS = [
    ':host { --soul-zh: ${CJK_FONTS['zh-CN']}; --soul-ja: ${CJK_FONTS.ja}; --soul-ui: var(--font-family, var(--font-sans, -apple-system)), BlinkMacSystemFont, "Segoe UI", "Noto Sans"; font-family: var(--soul-ui), var(--soul-zh), var(--soul-ja), system-ui, sans-serif; }',
    'button, input, select, textarea { font-family: inherit; }',
    '[lang|="zh"] { font-family: var(--soul-ui), var(--soul-zh), var(--soul-ja), system-ui, sans-serif; }',
    '[lang|="ja"] { font-family: var(--soul-ui), var(--soul-ja), var(--soul-zh), system-ui, sans-serif; }',
  ].join(' ');

  var PILL_CSS = [
    ':host { all: initial; display: inline-flex; align-items: center; }',
    FONT_CSS,
    '@keyframes agySoulUpdatePulse {',
    '  0%, 100% { box-shadow: 0 0 0 0 rgba(14, 165, 233, 0.55); transform: scale(1); }',
    '  50% { box-shadow: 0 0 0 4px rgba(14, 165, 233, 0); transform: scale(1.08); }',
    '}',
    '.pill-btn {',
    '  position: relative; overflow: visible;',
    '  appearance: none; box-sizing: border-box;',
    '  display: inline-flex; align-items: center; gap: 5px;',
    '  height: 24px; max-width: 168px; padding: 0 8px 0 4px;',
    '  border-radius: 999px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.28));',
    '  background: var(--secondary, rgba(127, 127, 145, 0.14));',
    '  color: var(--foreground, #e5e7eb);',
    '  font-size: 11.5px; font-weight: 500; line-height: 1.35;',
    '  cursor: pointer; user-select: none; white-space: nowrap;',
    '  transition: background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;',
    '}',
    '.pill-btn:hover {',
    '  border-color: var(--primary, rgba(139, 92, 246, 0.65));',
    '  background: var(--card, rgba(139, 92, 246, 0.14));',
    '}',
    '.pill-btn:focus-visible { outline: 2px solid var(--primary, #8b5cf6); outline-offset: 1px; }',
    '.pill-btn.is-paused { opacity: 0.72; border-style: dashed; }',
    '.pill-btn.is-vanilla { color: var(--muted-foreground, #94a3b8); }',
    '.pill-btn.has-update { border-color: color-mix(in srgb, #0ea5e9 52%, var(--border, rgba(148,163,184,0.3))); }',
    '.soul-av {',
    '  position: relative; flex-shrink: 0;',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  border-radius: 999px; overflow: hidden;',
    '  color: #ffffff; font-weight: 600; line-height: 1;',
    '}',
    '.soul-av img { width: 100%; height: 100%; object-fit: cover; display: block; }',
    '.soul-av-vanilla { background: transparent !important; color: var(--muted-foreground, #94a3b8); }',
    '.pill-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }',
    '.pill-badge {',
    '  flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;',
    '  height: 15px; padding: 0 4px; border-radius: 999px;',
    '  font-size: 10px; font-weight: 600; line-height: 1;',
    '  background: color-mix(in srgb, var(--primary, #8b5cf6) 18%, transparent);',
    '  color: var(--primary, #a78bfa);',
    '}',
    '.pill-badge.is-paused { background: rgba(148, 163, 184, 0.2); color: var(--muted-foreground, #94a3b8); }',
    '.pill-dot {',
    '  flex-shrink: 0; width: 6px; height: 6px; border-radius: 999px;',
    '  background: #f59e0b; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.25);',
    '}',
    '.pill-update-dot {',
    '  position: absolute; top: -2px; right: -2px;',
    '  width: 8px; height: 8px; border-radius: 999px; box-sizing: border-box;',
    '  background: linear-gradient(135deg, #38bdf8, #0ea5e9);',
    '  border: 1.5px solid var(--background, #18181b);',
    '  pointer-events: none;',
    '  animation: agySoulUpdatePulse 2.2s ease-in-out infinite;',
    '}',
    '@media (prefers-reduced-motion: reduce) { .pill-update-dot { animation: none; } }',
    '.pill-access-issue { flex: 0 0 13px; height: 13px; border-radius: 50%; background: #fbbf24; color: #3b2602; text-align: center; font: bold 11px/13px system-ui; }',
    '.pill-delivery-dot {',
    '  flex-shrink: 0; width: 6px; height: 6px; border-radius: 999px;',
    '  background: var(--muted-foreground, #94a3b8);',
    '}',
    '.pill-delivery-dot[data-tone="ok"] { background: #34c77b; box-shadow: 0 0 0 2px rgba(52, 199, 123, 0.22); }',
    '.pill-delivery-dot[data-tone="pending"] { background: #eab308; box-shadow: 0 0 0 2px rgba(234, 179, 8, 0.25); }',
    '.pill-delivery-dot[data-tone="error"] { background: #ef4444; box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.25); }',
  ].join('\\n');

  var POPOVER_CSS = [
    ':host { all: initial; color: var(--foreground, #e5e7eb); }',
    FONT_CSS,
    '.pop-card {',
    '  box-sizing: border-box; width: 316px; max-width: calc(100vw - 16px);',
    '  max-height: min(500px, calc(100vh - 28px));',
    '  display: flex; flex-direction: column;',
    '  border-radius: 12px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.26));',
    '  background: var(--card, var(--background, #18181b));',
    '  color: var(--foreground, #e5e7eb);',
    '  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36), 0 2px 8px rgba(0, 0, 0, 0.2);',
    '  overflow: hidden; font-size: 12px; line-height: 1.4;',
    '}',
    '.pop-update-card {',
    '  flex-shrink: 0; padding: 9px 11px;',
    '  border-bottom: 1px solid color-mix(in srgb, #0ea5e9 28%, var(--border, rgba(148, 163, 184, 0.24)));',
    '  background: linear-gradient(135deg, color-mix(in srgb, #0ea5e9 12%, var(--card, var(--background, #18181b))), color-mix(in srgb, var(--primary, #8b5cf6) 8%, var(--card, var(--background, #18181b))));',
    '  display: flex; flex-direction: column; gap: 6px;',
    '}',
    '.pop-update-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 6px; }',
    '.pop-update-title-wrap { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; min-width: 0; flex: 1; }',
    '.pop-update-spark { font-size: 12px; line-height: 1; flex-shrink: 0; }',
    '.pop-update-title { font-size: 11.5px; font-weight: 600; color: var(--foreground, #e5e7eb); line-height: 1.3; }',
    '.pop-update-multi {',
    '  display: inline-flex; align-items: center; padding: 0 5px; height: 16px; border-radius: 999px;',
    '  font-size: 10px; font-weight: 600; white-space: nowrap;',
    '  background: color-mix(in srgb, #0ea5e9 18%, transparent);',
    '  color: color-mix(in srgb, #0ea5e9 85%, var(--foreground, #e5e7eb));',
    '}',
    '.pop-update-dismiss {',
    '  appearance: none; box-sizing: border-box; flex-shrink: 0;',
    '  width: 20px; height: 20px; padding: 0; border: none; border-radius: 6px;',
    '  background: transparent; color: var(--muted-foreground, #94a3b8);',
    '  font-size: 14px; line-height: 1; cursor: pointer;',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  transition: background-color 120ms ease, color 120ms ease;',
    '}',
    '.pop-update-dismiss:hover:not(:disabled) { background: var(--secondary, rgba(148, 163, 184, 0.2)); color: var(--foreground, #e5e7eb); }',
    '.pop-update-dismiss:disabled { opacity: 0.4; cursor: not-allowed; }',
    '.pop-update-list {',
    '  margin: 0; padding: 0 0 0 14px;',
    '  display: flex; flex-direction: column; gap: 3px;',
    '  font-size: 11px; line-height: 1.38; color: var(--foreground, #e5e7eb); opacity: 0.92;',
    '}',
    '.pop-update-item { word-break: break-word; }',
    '.pop-update-ver-tag {',
    '  display: inline-block; margin-right: 4px; padding: 0 4px; border-radius: 4px;',
    '  font-size: 9.5px; font-weight: 600;',
    '  background: var(--secondary, rgba(148, 163, 184, 0.18));',
    '  color: var(--muted-foreground, #94a3b8);',
    '}',
    '.pop-update-breaking {',
    '  display: inline-block; margin-right: 4px; padding: 0 4px; border-radius: 4px;',
    '  font-size: 9.5px; font-weight: 600;',
    '  background: rgba(239, 68, 68, 0.16); color: #ef4444;',
    '}',
    '.pop-update-dev-hint { font-size: 10.5px; line-height: 1.35; color: var(--muted-foreground, #94a3b8); }',
    '.pop-update-status {',
    '  padding: 4px 7px; border-radius: 6px; font-size: 10.5px; line-height: 1.35;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.24));',
    '  background: var(--secondary, rgba(148, 163, 184, 0.12));',
    '  color: var(--foreground, #e5e7eb);',
    '}',
    '.pop-update-status[data-tone="ok"] { border-color: rgba(52, 199, 123, 0.42); background: rgba(52, 199, 123, 0.12); color: #16a34a; }',
    '.pop-update-status[data-tone="error"] { border-color: rgba(239, 68, 68, 0.42); background: rgba(239, 68, 68, 0.12); color: #ef4444; }',
    '.pop-update-actions { display: flex; align-items: center; gap: 6px; margin-top: 1px; }',
    '.pop-update-btn {',
    '  appearance: none; box-sizing: border-box;',
    '  display: inline-flex; align-items: center; justify-content: center; gap: 4px;',
    '  height: 25px; padding: 0 10px; border-radius: 7px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.28));',
    '  background: var(--card, transparent);',
    '  color: var(--foreground, #e5e7eb);',
    '  font-size: 11px; font-weight: 500; cursor: pointer; white-space: nowrap;',
    '  transition: border-color 120ms ease, background-color 120ms ease, opacity 120ms ease;',
    '}',
    '.pop-update-btn:hover:not(:disabled) { border-color: #0ea5e9; background: color-mix(in srgb, #0ea5e9 12%, transparent); }',
    '.pop-update-btn.is-primary { border-color: #0ea5e9; background: #0ea5e9; color: #ffffff; font-weight: 600; }',
    '.pop-update-btn.is-primary:hover:not(:disabled) { background: color-mix(in srgb, #0ea5e9 88%, #0284c7); border-color: #0284c7; }',
    '.pop-update-btn:disabled { opacity: 0.55; cursor: not-allowed; }',
    '.pop-header {',
    '  padding: 10px 12px; border-bottom: 1px solid var(--border, rgba(148, 163, 184, 0.18));',
    '  display: flex; flex-direction: column; gap: 8px;',
    '}',
    '.pop-status-row { display: flex; align-items: center; gap: 8px; min-width: 0; }',
    '.pop-title-col { flex: 1; min-width: 0; }',
    '.pop-title { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.pop-sub { display: flex; align-items: center; gap: 6px; margin-top: 2px; font-size: 11px; color: var(--muted-foreground, #94a3b8); }',
    '.src-pill {',
    '  display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px;',
    '  font-size: 10px; font-weight: 600;',
    '  background: var(--secondary, rgba(148, 163, 184, 0.16));',
    '  color: var(--foreground, #e5e7eb);',
    '}',
    '.delivery-pill {',
    '  display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 999px;',
    '  font-size: 10px; font-weight: 600;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.22));',
    '  background: var(--secondary, rgba(148, 163, 184, 0.12));',
    '  color: var(--muted-foreground, #94a3b8);',
    '}',
    '.delivery-pill[data-tone="ok"] { color: #34c77b; border-color: rgba(52, 199, 123, 0.4); background: rgba(52, 199, 123, 0.12); }',
    '.delivery-pill[data-tone="pending"] { color: #eab308; border-color: rgba(234, 179, 8, 0.42); background: rgba(234, 179, 8, 0.12); }',
    '.delivery-pill[data-tone="error"] { color: #ef4444; border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.12); }',
    '.pop-warn {',
    '  margin: 0 12px 6px; padding: 6px 8px; border-radius: 7px;',
    '  background: rgba(239, 68, 68, 0.12);',
    '  border: 1px solid rgba(239, 68, 68, 0.35);',
    '  color: var(--error, #ef4444); font-size: 10.5px; line-height: 1.4;',
    '}',
    '.pop-access {',
    '  display: flex; align-items: center; gap: 6px; margin: 0 12px 8px; padding: 6px 8px; border-radius: 7px;',
    '  border: 1px solid rgba(234, 179, 8, .4); background: rgba(234, 179, 8, .09);',
    '  font-size: 11px; line-height: 1.4; overflow-wrap: anywhere;',
    '}',
    '.pop-access .jump-btn { flex: 0 0 auto; }',
    '.reflect-tag { color: #f59e0b; font-weight: 500; }',
    '.lang-toggle-btn {',
    '  appearance: none; box-sizing: border-box; flex-shrink: 0;',
    '  display: inline-flex; align-items: center; gap: 1px;',
    '  height: 22px; padding: 1px 2px; border-radius: 999px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.28));',
    '  background: var(--secondary, rgba(148, 163, 184, 0.14));',
    '  color: var(--muted-foreground, #94a3b8);',
    '  font-size: 10px; font-weight: 600; line-height: 1; cursor: pointer;',
    '  transition: border-color 120ms ease, background-color 120ms ease;',
    '}',
    '.lang-toggle-btn:hover:not(:disabled) { border-color: var(--primary, #8b5cf6); }',
    '.lang-toggle-btn:disabled { opacity: 0.45; cursor: not-allowed; }',
    '.lang-seg {',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  padding: 2px 5px; border-radius: 999px;',
    '  color: var(--muted-foreground, #94a3b8);',
    '  transition: background-color 120ms ease, color 120ms ease;',
    '}',
    '.lang-seg.is-active {',
    '  background: var(--primary, #8b5cf6); color: var(--primary-foreground, #ffffff); font-weight: 700;',
    '}',
    '.lang-sep { opacity: 0.45; font-size: 9px; padding: 0 1px; }',
    '.pop-quick-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
    '.act-btn {',
    '  appearance: none; box-sizing: border-box; flex: 1; min-width: 72px;',
    '  display: inline-flex; align-items: center; justify-content: center; gap: 4px;',
    '  height: 26px; padding: 0 8px; border-radius: 7px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.24));',
    '  background: var(--secondary, rgba(148, 163, 184, 0.12));',
    '  color: var(--foreground, #e5e7eb);',
    '  font-size: 11.5px; font-weight: 500; cursor: pointer; white-space: nowrap;',
    '  transition: border-color 120ms ease, background-color 120ms ease;',
    '}',
    '.act-btn:hover:not(:disabled) { border-color: var(--primary, #8b5cf6); background: color-mix(in srgb, var(--primary, #8b5cf6) 14%, transparent); }',
    '.act-btn.is-active { border-color: var(--primary, #8b5cf6); background: color-mix(in srgb, var(--primary, #8b5cf6) 20%, transparent); color: var(--foreground, #ffffff); }',
    '.act-btn:disabled { opacity: 0.45; cursor: not-allowed; }',
    '.pop-body { padding: 10px 12px; overflow-y: auto; min-height: 0; display: flex; flex-direction: column; gap: 10px; }',
    '.sec-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; font-size: 11px; font-weight: 600; color: var(--muted-foreground, #94a3b8); }',
    '.chip-grid { display: flex; flex-wrap: wrap; gap: 5px; }',
    '.chip {',
    '  appearance: none; box-sizing: border-box; max-width: 100%;',
    '  display: inline-flex; align-items: center; gap: 5px;',
    '  height: 26px; padding: 0 8px 0 6px; border-radius: 8px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.22));',
    '  background: var(--secondary, rgba(148, 163, 184, 0.1));',
    '  color: var(--foreground, #e5e7eb);',
    '  font-size: 11.5px; cursor: pointer; white-space: nowrap; overflow: hidden;',
    '  transition: border-color 120ms ease, background-color 120ms ease;',
    '}',
    '.chip:hover:not(:disabled) { border-color: var(--primary, #8b5cf6); }',
    '.chip.is-selected { border-color: var(--primary, #8b5cf6); background: color-mix(in srgb, var(--primary, #8b5cf6) 22%, transparent); font-weight: 600; }',
    '.chip-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 118px; }',
    '.chip.is-fav { padding-left: 8px; }',
    '.soul-av {',
    '  position: relative; flex-shrink: 0;',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  border-radius: 999px; overflow: hidden;',
    '  color: #ffffff; font-weight: 600; line-height: 1;',
    '}',
    '.soul-av img { width: 100%; height: 100%; object-fit: cover; display: block; }',
    '.soul-av-vanilla { background: var(--secondary, rgba(148, 163, 184, 0.18)) !important; color: var(--muted-foreground, #94a3b8); }',
    '.pop-hint {',
    '  margin: 0 12px 8px; padding: 6px 8px; border-radius: 7px;',
    '  background: color-mix(in srgb, var(--primary, #8b5cf6) 14%, transparent);',
    '  border: 1px solid color-mix(in srgb, var(--primary, #8b5cf6) 35%, transparent);',
    '  color: var(--foreground, #e5e7eb); font-size: 11px; line-height: 1.45;',
    '}',
    '.pop-scope-note {',
    '  padding: 5px 12px 6px; font-size: 10.5px; line-height: 1.35;',
    '  color: var(--muted-foreground, #94a3b8);',
    '  border-top: 1px solid var(--border, rgba(148, 163, 184, 0.12));',
    '}',
    '.pop-footer {',
    '  padding: 8px 10px; border-top: 1px solid var(--border, rgba(148, 163, 184, 0.18));',
    '  display: flex; align-items: center; gap: 6px;',
    '  background: color-mix(in srgb, var(--secondary, rgba(148, 163, 184, 0.08)) 65%, transparent);',
    '}',
    '.jump-btn {',
    '  appearance: none; box-sizing: border-box; flex: 1;',
    '  display: inline-flex; align-items: center; justify-content: center; gap: 4px;',
    '  height: 27px; padding: 0 6px; border-radius: 7px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.22));',
    '  background: var(--card, transparent);',
    '  color: var(--foreground, #e5e7eb);',
    '  font-size: 11px; font-weight: 500; cursor: pointer; white-space: nowrap;',
    '}',
    '.jump-btn:hover { border-color: var(--primary, #8b5cf6); color: var(--primary, #a78bfa); }',
    '.jump-btn.is-primary { background: color-mix(in srgb, var(--primary, #8b5cf6) 18%, transparent); border-color: color-mix(in srgb, var(--primary, #8b5cf6) 45%, transparent); }',
  ].join('\\n');

  function renderPillEntry(entry) {
    if (!entry || !entry.btn) return;
    var btn = entry.btn;
    var snap = entry.snapshot;
    btn.setAttribute('lang', resolveLang(snap));
    var resolved = snap && snap.resolved ? snap.resolved : null;
    var mem = snap && snap.memorySummary ? snap.memorySummary : null;

    var isActive = Boolean(resolved && resolved.active);
    var isPaused = Boolean(resolved && resolved.paused);
    var isVanilla = !isActive && !isPaused;
    var primaryCard = (resolved && (resolved.character || resolved.user)) || null;
    var ds = snap && snap.deliveryStatus ? snap.deliveryStatus : null;
    var updateInfo = getNotifiableUpdate(snap);

    btn.className = 'pill-btn' +
      (isPaused ? ' is-paused' : '') +
      (isVanilla ? ' is-vanilla' : '') +
      (updateInfo ? ' has-update' : '');

    while (btn.firstChild) btn.removeChild(btn.firstChild);

    btn.appendChild(buildAvatarElement(primaryCard, 16, isVanilla));

    if (ds && (ds.tone === 'pending' || ds.tone === 'ok' || ds.tone === 'error')) {
      var deliveryDot = document.createElement('span');
      deliveryDot.className = 'pill-delivery-dot';
      deliveryDot.setAttribute('data-tone', ds.tone);
      if (ds.label) deliveryDot.setAttribute('aria-label', ds.label);
      if (ds.detail) deliveryDot.title = ds.detail;
      btn.appendChild(deliveryDot);
    }

    var labelEl = document.createElement('span');
    labelEl.className = 'pill-label';
    labelEl.textContent = buildCompactPillLabel(resolved, snap);
    btn.appendChild(labelEl);

    if (isPaused) {
      var pauseBadge = document.createElement('span');
      pauseBadge.className = 'pill-badge is-paused';
      pauseBadge.textContent = '⏸';
      btn.appendChild(pauseBadge);
    }

    if (mem && mem.pendingReflection) {
      var dot = document.createElement('span');
      dot.className = 'pill-dot';
      dot.setAttribute('aria-label', tr(snap, 'pendingReflectAria'));
      btn.appendChild(dot);
    }

    if (snap && snap.memoryAccessIssue) {
      var notice = document.createElement('span');
      notice.className = 'pill-access-issue';
      notice.setAttribute('data-testid', 'pill-memory-access');
      notice.setAttribute('aria-label', tr(snap, 'accessTitle'));
      notice.textContent = '!';
      btn.appendChild(notice);
    }

    var updateTip = '';
    if (updateInfo) {
      var updVer = cleanVersionText(updateInfo.latestVersion);
      updateTip = updVer
        ? tr(snap, 'update.badgeTooltip', { version: updVer })
        : tr(snap, 'update.ariaLabel');
      var updDot = document.createElement('span');
      updDot.className = 'pill-update-dot';
      updDot.setAttribute('data-testid', 'pill-update-dot');
      if (updVer) updDot.setAttribute('data-version', updVer);
      updDot.setAttribute('aria-label', updateTip);
      btn.appendChild(updDot);
    }

    var tipParts = ['agy-soul · ' + buildPairTitle(resolved, snap)];
    if (isPaused) tipParts.push(tr(snap, 'tipPaused'));
    tipParts.push(tr(snap, 'tipSourcePrefix') + sourceLabel(resolved && resolved.source, snap));
    if (ds && ds.label) tipParts.push(ds.label);
    if (mem && mem.pendingReflection) tipParts.push(tr(snap, 'tipReflect'));
    if (snap && snap.memoryAccessIssue) tipParts.push(tr(snap, 'accessHint'));
    if (updateTip) tipParts.push(updateTip);
    btn.title = tipParts.join(' · ');
  }

  function acceptEntrySnapshot(entry, data) {
    if (!data || destroyed || mountedPills.get(entry.footer) !== entry) return false;
    var id = entry.conversationId || '';
    if (typeof data.conversationId === 'string' && data.conversationId !== id) return false;
    // A popover mutation and its SSE refresh can finish in either order.
    var previous = entry.snapshot;
    if (previous && previous.serverBuildId === data.serverBuildId &&
        data.stateRevision < previous.stateRevision) return false;
    // A newly opened window may never have mounted the blank composer.
    // Observe its pending handoff without claiming a draft for an old chat.
    if (id && !previous && !data.resolved?.active && !data.bindings?.conversations?.[id]) {
      var pending = extractValidPendingDraft(data);
      if (pending && pending.token) entry.waitingDraftToken = pending.token;
    }
    entry.snapshot = data;
    snapshotCache.set(id, data);
    updateDraftTracker(data);
    renderPillEntry(entry);
    return true;
  }

  function fetchEntryState(entry, force) {
    if (destroyed || !entry) return Promise.resolve(null);
    var convId = entry.conversationId || '';
    if (!force && snapshotCache.has(convId)) {
      entry.snapshot = snapshotCache.get(convId);
      renderPillEntry(entry);
    }
    var seq = (entry.reqSeq || 0) + 1;
    entry.reqSeq = seq;
    entry.loading = true;
    return callRpc('state.resolve', { conversationId: convId })
      .then(function (data) {
        if (destroyed || entry.reqSeq !== seq) return null;
        entry.loading = false;
        if (!acceptEntrySnapshot(entry, data)) return null;
        if (popoverOpen && popoverAnchorPill === entry) {
          renderPopover();
        }
        reconcileDeliveryPoll(false);
        return data;
      })
      .catch(function () {
        if (entry.reqSeq === seq) entry.loading = false;
        return null;
      });
  }

  function claimDraftForEntry(entry, newConvId, draft) {
    if (destroyed || !entry || !newConvId) return Promise.resolve(null);
    var token = (draft && draft.token) || '';
    if (!token) return fetchEntryState(entry, true);
    var claimKey = newConvId + '::' + token;
    if (claimingDraftKey === claimKey) return Promise.resolve(null);
    claimingDraftKey = claimKey;
    var seq = (entry.reqSeq || 0) + 1;
    entry.reqSeq = seq;
    entry.loading = true;
    // An unseen ID may belong to an existing vanilla chat. Let its hook
    // confirm both the first input and workspace before promoting a draft.
    entry.waitingDraftToken = token;
    return callRpc('draft.claim', {
      conversationId: newConvId,
      waitForHook: true,
      expectedToken: token,
    })
      .then(function (data) {
        if (claimingDraftKey === claimKey) claimingDraftKey = '';
        if (destroyed || entry.reqSeq !== seq) return null;
        entry.loading = false;
        if (data && data.resolved) {
          if (!acceptEntrySnapshot(entry, data)) return null;
          if (data.claimed && lastPendingDraft && lastPendingDraft.token === token) lastPendingDraft = null;
          if (popoverOpen && popoverAnchorPill === entry) {
            renderPopover();
          }
          reconcileDeliveryPoll(true);
          return data;
        }
        return fetchEntryState(entry, true);
      })
      .catch(function () {
        if (claimingDraftKey === claimKey) claimingDraftKey = '';
        if (entry.reqSeq === seq) entry.loading = false;
        return fetchEntryState(entry, true);
      });
  }

  function isEntryDeliveryTransient(entry) {
    if (!entry || !entry.conversationId) return false;
    var ds = entry.snapshot && entry.snapshot.deliveryStatus;
    if (entry.waitingDraftToken) {
      var draft = extractValidPendingDraft(entry.snapshot);
      if (draft && draft.token === entry.waitingDraftToken) return true;
      entry.waitingDraftToken = '';
    }
    return Boolean(ds && ds.state && TRANSIENT_DELIVERY_STATES[ds.state]);
  }

  function stopDeliveryPoll() {
    if (deliveryPollTimer) {
      clearInterval(deliveryPollTimer);
      deliveryPollTimer = null;
    }
    deliveryPollStartedAt = 0;
    deliveryPollKey = '';
  }

  function reconcileDeliveryPoll(resetBudget) {
    if (destroyed || document.hidden) {
      stopDeliveryPoll();
      return;
    }
    var transientKeys = [];
    mountedPills.forEach(function (entry) {
      if (isEntryDeliveryTransient(entry)) {
        transientKeys.push(entry.conversationId + ':' + (entry.waitingDraftToken || entry.snapshot.deliveryStatus.state));
      }
    });
    if (transientKeys.length === 0) {
      stopDeliveryPoll();
      return;
    }
    transientKeys.sort();
    var nextKey = transientKeys.join('|');
    var now = Date.now();
    if (resetBudget || nextKey !== deliveryPollKey || !deliveryPollStartedAt) {
      deliveryPollStartedAt = now;
      deliveryPollKey = nextKey;
    }
    if (now - deliveryPollStartedAt >= DELIVERY_POLL_MAX_DURATION_MS) {
      stopDeliveryPoll();
      return;
    }
    if (deliveryPollTimer) return;
    deliveryPollTimer = setInterval(function () {
      if (destroyed) {
        stopDeliveryPoll();
        return;
      }
      if (document.hidden) return;
      var active = [];
      mountedPills.forEach(function (entry) {
        if (isEntryDeliveryTransient(entry)) active.push(entry);
      });
      if (active.length === 0 || Date.now() - deliveryPollStartedAt >= DELIVERY_POLL_MAX_DURATION_MS) {
        stopDeliveryPoll();
        return;
      }
      for (var i = 0; i < active.length; i += 1) {
        if (!active[i].loading) {
          fetchEntryState(active[i], true);
        }
      }
    }, DELIVERY_POLL_INTERVAL_MS);
  }

  function refreshAllPills(force) {
    if (force) snapshotCache.clear();
    mountedPills.forEach(function (entry) {
      fetchEntryState(entry, Boolean(force));
    });
  }

  function setPopoverHint(msg, autoClearMs) {
    popoverHint = String(msg || '');
    if (hintClearTimer) {
      clearTimeout(hintClearTimer);
      hintClearTimer = null;
    }
    if (popoverOpen) renderPopover();
    if (popoverHint && autoClearMs > 0) {
      hintClearTimer = setTimeout(function () {
        hintClearTimer = null;
        popoverHint = '';
        if (popoverOpen) renderPopover();
      }, autoClearMs);
    }
  }

  function waitForDomMatch(finderFn, timeoutMs) {
    return new Promise(function (resolve) {
      try {
        var immediate = finderFn();
        if (immediate) {
          resolve(immediate);
          return;
        }
      } catch (_) {}

      var settled = false;
      var observer = null;
      var pollTimer = null;
      var timeoutTimer = null;

      function finish(found) {
        if (settled) return;
        settled = true;
        if (observer) {
          try { observer.disconnect(); } catch (_) {}
          observer = null;
        }
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (timeoutTimer) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        resolve(found || null);
      }

      function check() {
        if (destroyed) {
          finish(null);
          return;
        }
        try {
          var hit = finderFn();
          if (hit) finish(hit);
        } catch (_) {}
      }

      if (typeof window.MutationObserver === 'function') {
        var obsRoot = document.body || document.documentElement;
        if (obsRoot) {
          try {
            observer = new window.MutationObserver(check);
            observer.observe(obsRoot, {
              childList: true,
              subtree: true,
              attributes: true,
            });
          } catch (_) {
            observer = null;
          }
        }
      }

      pollTimer = setInterval(check, 25);
      timeoutTimer = setTimeout(function () {
        check();
        finish(null);
      }, timeoutMs || 480);
    });
  }

  function dismissMenuWithEscape() {
    try {
      var target = document.activeElement || document.body || document;
      if (target && typeof target.dispatchEvent === 'function') {
        var ev = null;
        if (typeof window.KeyboardEvent === 'function') {
          ev = new window.KeyboardEvent('keydown', {
            key: 'Escape',
            code: 'Escape',
            keyCode: 27,
            bubbles: true,
            cancelable: true,
          });
        } else {
          ev = { type: 'keydown', key: 'Escape', code: 'Escape', keyCode: 27 };
        }
        target.dispatchEvent(ev);
      }
    } catch (_) {}
  }

  function triggerElementHoverAndClick(el) {
    if (!el) return;
    try {
      if (typeof el.dispatchEvent === 'function' && typeof window.MouseEvent === 'function') {
        el.dispatchEvent(new window.MouseEvent('pointerenter', { bubbles: true }));
        el.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }));
        el.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
        el.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
      }
    } catch (_) {}
    try {
      if (typeof el.click === 'function') el.click();
    } catch (_) {}
  }

  function activateSoulStudioSurface(entry) {
    if (activationInFlight) return activationInFlight;

    var soulTitleRe = /soul\\s*studio/i;
    var soulIdRe = new RegExp('(' + PLUGIN_PATTERN + '|agy-soul|soul_studio)', 'i');
    var sidecarUriRe = new RegExp('^sidecar:\\/\\/(?:' + PLUGIN_PATTERN + '|agy-soul)\\/soul_studio', 'i');
    var sidecarDataIdRe = new RegExp('^(?:' + PLUGIN_PATTERN + '|agy-soul)\\/soul_studio(?:$|[:\\/])', 'i');
    var pluginsMenuRe = /^\\s*(?:plugins|插件|プラグイン)(?:\\s*[›▸>→]|\\s*\\(\\d+\\)|\\s+\\d+)?\\s*$/i;

    var strictAuxExcluded =
      '[data-testid="conversation-view"], [data-testid="overview-panel"], [data-testid="agent-response"], [data-testid="user-message"], #' +
      POPOVER_HOST_ID +
      ', [' +
      PILL_HOST_ATTR +
      ']';
    var messageContentExcluded =
      '[data-testid="overview-panel"], [data-testid="agent-response"], [data-testid="user-message"], .agy-composer-footer, #' +
      POPOVER_HOST_ID +
      ', [' +
      PILL_HOST_ATTR +
      ']';

    function isFileLinkElement(el) {
      if (!el || typeof el.getAttribute !== 'function') return false;
      var dataUri = String(el.getAttribute('data-uri') || '').trim();
      if (/^file:\\/\\//i.test(dataUri)) return true;
      var href = String(el.getAttribute('href') || '').trim();
      if (/^file:\\/\\//i.test(href)) return true;
      return false;
    }

    function isExcludedFromAux(el) {
      return Boolean(!el || isFileLinkElement(el) || (el.closest && el.closest(strictAuxExcluded)));
    }

    function isExcludedFromChatContent(el) {
      return Boolean(!el || isFileLinkElement(el) || (el.closest && el.closest(messageContentExcluded)));
    }

    function isOutsideMenuPortalInChat(el) {
      return Boolean(
        el &&
          el.closest &&
          el.closest('[data-testid="conversation-view"]') &&
          !el.closest('[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')
      );
    }

    function matchSoulStudioElement(el, excludeAllConversationView) {
      if (!el || !isElementVisible(el)) return false;
      if (excludeAllConversationView ? isExcludedFromAux(el) : isExcludedFromChatContent(el)) return false;

      var sidecarId = String((el.getAttribute && el.getAttribute('data-sidecar-id')) || '').trim();
      if (sidecarId && sidecarDataIdRe.test(sidecarId)) return true;

      var dataUri = String((el.getAttribute && el.getAttribute('data-uri')) || '').trim();
      if (dataUri) {
        if (/^file:\\/\\//i.test(dataUri)) return false;
        if (sidecarUriRe.test(dataUri)) return true;
      }

      var href = String((el.getAttribute && el.getAttribute('href')) || '').trim();
      if (href && /sidecar/i.test(href) && soulIdRe.test(href)) return true;

      var text = String(el.textContent || '').trim();
      var aria = String((el.getAttribute && el.getAttribute('aria-label')) || '').trim();
      var title = String((el.getAttribute && el.getAttribute('title')) || '').trim();
      return soulTitleRe.test(text) || soulTitleRe.test(aria) || soulTitleRe.test(title);
    }

    function findMenuSoulStudioItem() {
      var items = document.querySelectorAll(
        '[role="menu"] [role="menuitem"], [role="menu"] [role="menuitemcheckbox"], [role="menu"] [role="menuitemradio"], [role="menu"] button, [role="menu"] a, [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [data-radix-collection-item]'
      );
      for (var i = 0; i < items.length; i += 1) {
        var el = items[i];
        if (isExcludedFromChatContent(el) || isOutsideMenuPortalInChat(el)) continue;
        if (matchSoulStudioElement(el, false)) return el;
      }
      return null;
    }

    function findPluginsSubmenuTrigger() {
      var items = document.querySelectorAll(
        '[role="menu"] [role="menuitem"], [role="menu"] button, [role="menuitem"], [data-radix-collection-item]'
      );
      for (var i = 0; i < items.length; i += 1) {
        var el = items[i];
        if (isExcludedFromChatContent(el) || isOutsideMenuPortalInChat(el) || !isElementVisible(el)) continue;
        var text = String(el.textContent || '').trim();
        var aria = String((el.getAttribute && el.getAttribute('aria-label')) || '').trim();
        var tid = String((el.getAttribute && el.getAttribute('data-testid')) || '').trim();
        if (pluginsMenuRe.test(text) || pluginsMenuRe.test(aria) || /plugins/i.test(tid)) {
          return el;
        }
      }
      return null;
    }

    function findMoreMenuButton237() {
      var roots = [];
      if (entry && entry.view && entry.view.closest) {
        var pane = entry.view.closest('[data-pane-id]');
        if (pane) roots.push(pane);
        var split = entry.view.closest('[data-testid="aux-pane-split"]');
        if (split && split !== pane) roots.push(split);
        roots.push(entry.view);
      }
      roots.push(document);

      // Exact verified Antigravity 2.37.0 selector first, then safe fallbacks
      var exactSelectors =
        '[data-testid="pane-titlebar-toolbar"] button[data-testid="titlebar-more-actions"], button[data-testid="titlebar-more-actions"], [data-testid="titlebar-more-actions"]';
      var fallbackSelectors = [
        '[data-testid="pane-titlebar-toolbar"] button[aria-haspopup="menu"]',
        '[data-testid="conversation-more-menu-button"]',
        '[data-testid="pane-more-menu-button"]',
        '[data-testid="more-options-button"]',
        'button[aria-label="More actions"]',
        'button[aria-label="More options"]',
        'button[aria-label="More"]',
        'button[aria-label="更多操作"]',
        'button[aria-label="更多"]',
        'button[aria-label="その他の操作"]',
        'button[title="More actions"]',
        'button[title="More options"]',
      ].join(', ');

      for (var pass = 0; pass < 2; pass += 1) {
        var sel = pass === 0 ? exactSelectors : fallbackSelectors;
        for (var r = 0; r < roots.length; r += 1) {
          var rootNode = roots[r];
          if (!rootNode || typeof rootNode.querySelectorAll !== 'function') continue;
          var btns = rootNode.querySelectorAll(sel);
          for (var i = 0; i < btns.length; i += 1) {
            var b = btns[i];
            if (isExcludedFromChatContent(b) || !isElementVisible(b)) continue;
            return b;
          }
        }
      }
      return null;
    }

    function findAuxAddButton236() {
      var addSelectors = [
        '[data-testid="aux-pane-add-button"]',
        '[data-testid="add-panel-button"]',
        '[data-testid*="add-tab"]',
        'button[aria-label="Add panel"]',
        'button[aria-label="New tab"]',
        'button[aria-label="Open panel"]',
        'button[aria-label="添加面板"]',
        'button[aria-label="パネルを追加"]',
        'button[title="Add panel"]',
        'button[title="添加面板"]',
      ].join(', ');
      var btns = document.querySelectorAll(addSelectors);
      for (var i = 0; i < btns.length; i += 1) {
        var b = btns[i];
        if (isExcludedFromAux(b) || !isElementVisible(b)) continue;
        return b;
      }
      return null;
    }

    var run = Promise.resolve()
      .then(function () {
        // Tier 1: Already-open Soul Studio tab in Aux Pane tab bar
        var auxTabs = document.querySelectorAll(
          '[role="tab"], [role="tablist"] button, [data-testid*="tab-bar"] button, [data-testid*="aux"] button'
        );
        for (var i = 0; i < auxTabs.length; i += 1) {
          var tabEl = auxTabs[i];
          if (matchSoulStudioElement(tabEl, true)) {
            try {
              tabEl.click();
              closePopover();
              return 'aux-tab';
            } catch (_) {}
          }
        }
        return null;
      })
      .then(function (hit) {
        if (hit) return hit;

        // Tier 2A (Antigravity 2.37.0): Top-right ··· (More) -> Plugins -> Soul Studio
        var moreBtn = findMoreMenuButton237();
        if (!moreBtn) return null;

        var moreAlreadyOpen =
          moreBtn.getAttribute && String(moreBtn.getAttribute('aria-expanded') || '').toLowerCase() === 'true';
        if (!moreAlreadyOpen) {
          try {
            moreBtn.click();
          } catch (_) {
            return null;
          }
        }

        return waitForDomMatch(function () {
          return findMenuSoulStudioItem() || findPluginsSubmenuTrigger();
        }, 480).then(function (firstMatch) {
          if (!firstMatch) {
            dismissMenuWithEscape();
            return null;
          }
          var directSoul = findMenuSoulStudioItem();
          if (directSoul) {
            try {
              directSoul.click();
              closePopover();
              return 'menu-237';
            } catch (_) {
              dismissMenuWithEscape();
              return null;
            }
          }
          // Expand Plugins submenu and wait for Soul Studio item
          triggerElementHoverAndClick(firstMatch);
          return waitForDomMatch(findMenuSoulStudioItem, 480).then(function (soulItem) {
            if (soulItem) {
              try {
                soulItem.click();
                closePopover();
                return 'menu-237';
              } catch (_) {}
            }
            dismissMenuWithEscape();
            return null;
          });
        });
      })
      .then(function (hit) {
        if (hit) return hit;

        // Tier 2B (Antigravity 2.36.0): Aux Pane + (Add panel) -> Soul Studio
        var addBtn = findAuxAddButton236();
        if (!addBtn) return null;

        try {
          addBtn.click();
        } catch (_) {
          return null;
        }

        return waitForDomMatch(findMenuSoulStudioItem, 480).then(function (soulItem) {
          if (soulItem) {
            try {
              soulItem.click();
              closePopover();
              return 'menu-236';
            } catch (_) {}
          }
          dismissMenuWithEscape();
          return null;
        });
      })
      .then(function (hit) {
        if (hit) return hit;
        // Tier 3: Fail-Open hint inside popover
        var activeSnap = (entry && entry.snapshot) || (popoverAnchorPill && popoverAnchorPill.snapshot) || null;
        setPopoverHint(tr(activeSnap, 'tier3Hint'), 6500);
        return 'hint';
      })
      .finally(function () {
        activationInFlight = null;
      });

    activationInFlight = run;
    return run;
  }

  function ensurePopoverHost() {
    if (popoverHost && popoverHost.isConnected && popoverShadow) return;
    var existing = document.getElementById(POPOVER_HOST_ID);
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    popoverHost = document.createElement('div');
    popoverHost.id = POPOVER_HOST_ID;
    popoverHost.setAttribute('translate', 'no');
    popoverHost.setAttribute('data-no-translate', 'true');
    popoverHost.setAttribute('data-ag-no-i18n', '1');
    popoverHost.style.cssText = 'position:fixed;left:-9999px;top:-9999px;z-index:2147483640;display:none;';
    popoverShadow = popoverHost.attachShadow({ mode: 'open' });

    var styleEl = document.createElement('style');
    styleEl.textContent = POPOVER_CSS;
    popoverShadow.appendChild(styleEl);

    var container = document.createElement('div');
    container.className = 'pop-root';
    popoverShadow.appendChild(container);

    (document.body || document.documentElement).appendChild(popoverHost);
  }

  function positionPopover() {
    if (!popoverOpen || !popoverHost || !popoverAnchorPill || !popoverAnchorPill.host) return;
    var rect = popoverAnchorPill.host.getBoundingClientRect();
    var vw = window.innerWidth || 1024;
    var vh = window.innerHeight || 768;
    var margin = 8;

    popoverHost.style.display = 'block';
    popoverHost.style.visibility = 'hidden';
    popoverHost.style.left = margin + 'px';
    popoverHost.style.top = margin + 'px';

    var popRect = popoverHost.getBoundingClientRect();
    var popW = popRect.width || 316;
    var popH = popRect.height || 320;

    var left = rect.left;
    if (left + popW > vw - margin) {
      left = Math.max(margin, vw - popW - margin);
    }
    if (left < margin) left = margin;

    var top = rect.top - popH - 8;
    if (top < margin) {
      top = Math.min(vh - popH - margin, rect.bottom + 8);
      if (top < margin) top = margin;
    }

    popoverHost.style.left = Math.round(left) + 'px';
    popoverHost.style.top = Math.round(top) + 'px';
    popoverHost.style.visibility = 'visible';
  }

  function closePopover() {
    popoverOpen = false;
    popoverAnchorPill = null;
    popoverHint = '';
    if (updateUiState.status !== 'applying') {
      updateUiState.status = 'idle';
      updateUiState.message = '';
      updateUiState.snapshotUpdateStatus = null;
    }
    if (popoverHost) {
      popoverHost.style.display = 'none';
    }
  }

  function openPopoverForEntry(entry) {
    ensurePopoverHost();
    if (popoverOpen && popoverAnchorPill === entry) {
      closePopover();
      return;
    }
    popoverAnchorPill = entry;
    popoverOpen = true;
    popoverHint = '';
    renderPopover();
    positionPopover();
    fetchEntryState(entry, true);
  }

  function buildMutationHint(actionLabel, data, fallbackSnap) {
    var ds = data && data.deliveryStatus ? data.deliveryStatus : null;
    var snap = data && data.resolved ? data : fallbackSnap;
    if (ds && ds.state === 'pending_inject') {
      return actionLabel + tr(snap, 'hintPendingInject');
    }
    if (ds && ds.state === 'pending_clear') {
      return actionLabel + tr(snap, 'hintPendingClear');
    }
    if (ds && ds.state === 'verified') {
      return actionLabel + tr(snap, 'hintVerified');
    }
    if (ds && ds.label) {
      return actionLabel + ' · ' + ds.label;
    }
    return actionLabel;
  }

  function runPopoverMutation(entry, promiseFactory, hintOrBuilder) {
    if (popoverBusy) return;
    var ownerId = entry.conversationId;
    popoverBusy = true;
    renderPopover();
    Promise.resolve()
      .then(promiseFactory)
      .then(function (data) {
        popoverBusy = false;
        if (entry.conversationId !== ownerId || mountedPills.get(entry.footer) !== entry) {
          if (mountedPills.get(entry.footer) === entry) fetchEntryState(entry, true);
          return;
        }
        if (data && data.resolved) {
          if (!acceptEntrySnapshot(entry, data)) return;
          if (typeof data.language === 'string' && data.language) {
            mountedPills.forEach(function (other) {
              if (other !== entry && other.snapshot) {
                other.snapshot.language = data.language;
                renderPillEntry(other);
              }
            });
          }
        } else if (data && typeof data.language === 'string' && data.language) {
          if (entry.snapshot) {
            entry.snapshot.language = data.language;
            renderPillEntry(entry);
          }
          mountedPills.forEach(function (other) {
            if (other !== entry && other.snapshot) {
              other.snapshot.language = data.language;
              renderPillEntry(other);
            }
          });
          fetchEntryState(entry, true);
        } else {
          fetchEntryState(entry, true);
        }
        var resolvedHint = typeof hintOrBuilder === 'function' ? hintOrBuilder(data) : hintOrBuilder;
        if (resolvedHint) {
          setPopoverHint(resolvedHint, 3200);
        } else if (popoverOpen) {
          renderPopover();
        }
        reconcileDeliveryPoll(true);
      })
      .catch(function (err) {
        popoverBusy = false;
        var errSnap = (entry && entry.snapshot) || null;
        setPopoverHint(tr(errSnap, 'errPrefix') + ((err && err.message) || tr(errSnap, 'errRetry')), 3500);
      });
  }

  function renderPopover() {
    if (!popoverOpen || !popoverShadow || !popoverAnchorPill) return;
    var root = popoverShadow.querySelector('.pop-root');
    if (!root) return;

    var entry = popoverAnchorPill;
    var snap = entry.snapshot || null;
    root.setAttribute('lang', resolveLang(snap));
    var resolved = (snap && snap.resolved) || null;
    var cards = (snap && snap.cards) || { characters: [], users: [] };
    var favorites = (snap && Array.isArray(snap.favorites) && snap.favorites) || [];
    var bindings = (snap && snap.bindings) || {};
    var mem = (snap && snap.memorySummary) || {};
    var convId = entry.conversationId || (snap && snap.conversationId) || '';
    var workspacePath = (snap && snap.workspacePath) || '';
    var isDraftMode = !convId;
    var convBinding = (convId && bindings.conversations && bindings.conversations[convId]) || null;
    var activeDraft = isDraftMode ? extractValidPendingDraft(snap) : null;
    var activeBinding = isDraftMode ? activeDraft : convBinding;

    var hasActiveCharOverride = Boolean(
      activeBinding && Object.prototype.hasOwnProperty.call(activeBinding, 'characterId')
    );
    var hasActiveUserOverride = Boolean(
      activeBinding && Object.prototype.hasOwnProperty.call(activeBinding, 'userId')
    );
    var isActive = Boolean(resolved && resolved.active);
    var isPaused = Boolean(resolved && resolved.paused);

    function applyCurrentScopePatch(patch) {
      if (isDraftMode) {
        return callRpc('draft.set', {
          workspacePath: workspacePath,
          patch: patch,
        });
      }
      return callRpc('binding.set', {
        scope: 'conversation',
        conversationId: convId,
        workspacePath: workspacePath,
        patch: patch,
      });
    }

    while (root.firstChild) root.removeChild(root.firstChild);

    var cardEl = document.createElement('div');
    cardEl.className = 'pop-card';

    // --- Pinned Top Update Prompt Card ---
    var liveUpdateInfo = getNotifiableUpdate(snap);
    var showActiveUpdateCard = Boolean(
      liveUpdateInfo ||
      ((updateUiState.status === 'applying' || updateUiState.status === 'applied') &&
        updateUiState.snapshotUpdateStatus)
    );
    if (showActiveUpdateCard) {
      var upd = liveUpdateInfo || updateUiState.snapshotUpdateStatus;
      var curVer = cleanVersionText(upd.currentVersion);
      var latVer = cleanVersionText(upd.latestVersion);
      var rawLatestVer = String(upd.latestVersion || latVer || '');
      if (
        updateUiState.status === 'error' &&
        updateUiState.version &&
        cleanVersionText(updateUiState.version) !== latVer
      ) {
        updateUiState.status = 'idle';
        updateUiState.version = '';
        updateUiState.message = '';
      }

      var updCard = document.createElement('div');
      updCard.className = 'pop-update-card';
      updCard.setAttribute('data-testid', 'pill-update-card');
      if (latVer) updCard.setAttribute('data-version', latVer);

      var updHead = document.createElement('div');
      updHead.className = 'pop-update-head';

      var updTitleWrap = document.createElement('div');
      updTitleWrap.className = 'pop-update-title-wrap';

      var sparkEl = document.createElement('span');
      sparkEl.className = 'pop-update-spark';
      sparkEl.setAttribute('aria-hidden', 'true');
      sparkEl.textContent = '✨';
      updTitleWrap.appendChild(sparkEl);

      var updTitleEl = document.createElement('span');
      updTitleEl.className = 'pop-update-title';
      updTitleEl.textContent = curVer && latVer
        ? tr(snap, 'update.title', { current: curVer, latest: latVer })
        : tr(snap, 'update.titleSimple', { latest: latVer || rawLatestVer });
      updTitleWrap.appendChild(updTitleEl);

      var updSummary = upd.summary && typeof upd.summary === 'object' ? upd.summary : null;
      var versionsSkipped = updSummary && typeof updSummary.versionsSkipped === 'number'
        ? updSummary.versionsSkipped
        : 0;
      if (versionsSkipped > 1) {
        var multiBadge = document.createElement('span');
        multiBadge.className = 'pop-update-multi';
        multiBadge.setAttribute('data-testid', 'pill-update-multi');
        multiBadge.textContent = tr(snap, 'update.multiVersion', { count: versionsSkipped });
        updTitleWrap.appendChild(multiBadge);
      }

      updHead.appendChild(updTitleWrap);

      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'pop-update-dismiss';
      dismissBtn.setAttribute('data-testid', 'pill-update-dismiss');
      dismissBtn.disabled = updateUiState.status === 'applying';
      var dismissLabel = tr(snap, 'update.dismiss');
      dismissBtn.title = dismissLabel;
      dismissBtn.setAttribute('aria-label', dismissLabel);
      dismissBtn.textContent = '×';
      dismissBtn.addEventListener('click', function () {
        if (updateUiState.status === 'applying') return;
        if (updateUiState.status === 'applied') {
          updateUiState.status = 'idle';
          updateUiState.message = '';
          updateUiState.snapshotUpdateStatus = null;
          renderPopover();
          return;
        }
        var prevByPill = [];
        mountedPills.forEach(function (p) {
          prevByPill.push({ pill: p, prev: p.snapshot && p.snapshot.updateStatus ? Object.assign({}, p.snapshot.updateStatus) : null });
        });
        var prevCache = [];
        snapshotCache.forEach(function (cached, key) {
          prevCache.push({ key: key, prev: cached && cached.updateStatus ? Object.assign({}, cached.updateStatus) : null });
        });

        var optimisticDismissed = Object.assign({}, upd, {
          dismissed: true,
          dismissedVersion: rawLatestVer,
          shouldNotify: false,
        });
        updateUiState.status = 'idle';
        updateUiState.message = '';
        updateUiState.snapshotUpdateStatus = null;
        applyUpdateStatusToAllSnapshots(optimisticDismissed);
        if (popoverOpen) renderPopover();

        callRpc('update.dismiss', { version: rawLatestVer })
          .then(function (res) {
            if (res && res.updateStatus) {
              applyUpdateStatusToAllSnapshots(res.updateStatus);
              if (popoverOpen) renderPopover();
            }
          })
          .catch(function (err) {
            for (var pi = 0; pi < prevByPill.length; pi += 1) {
              if (prevByPill[pi].pill && prevByPill[pi].pill.snapshot) {
                prevByPill[pi].pill.snapshot.updateStatus = prevByPill[pi].prev;
                renderPillEntry(prevByPill[pi].pill);
              }
            }
            for (var ci = 0; ci < prevCache.length; ci += 1) {
              var cSnap = snapshotCache.get(prevCache[ci].key);
              if (cSnap) cSnap.updateStatus = prevCache[ci].prev;
            }
            var errSnap = (entry && entry.snapshot) || snap;
            setPopoverHint(tr(errSnap, 'errPrefix') + ((err && err.message) || tr(errSnap, 'errRetry')), 3500);
          });
      });
      updHead.appendChild(dismissBtn);
      updCard.appendChild(updHead);

      var rawHighlights = updSummary && Array.isArray(updSummary.headlineHighlights)
        ? updSummary.headlineHighlights
        : [];
      var shownHighlights = [];
      for (var hi = 0; hi < rawHighlights.length && shownHighlights.length < 2; hi += 1) {
        var hItem = rawHighlights[hi];
        var hText = typeof hItem === 'string'
          ? hItem.trim()
          : (hItem && typeof hItem.text === 'string' ? hItem.text.trim() : '');
        if (!hText) continue;
        shownHighlights.push({
          version: hItem && typeof hItem === 'object' ? cleanVersionText(hItem.version) : '',
          text: hText,
          breaking: Boolean(hItem && typeof hItem === 'object' && hItem.breaking),
        });
      }

      var hlList = document.createElement('ul');
      hlList.className = 'pop-update-list';
      hlList.setAttribute('data-testid', 'pill-update-highlights');
      if (shownHighlights.length > 0) {
        for (var si = 0; si < shownHighlights.length; si += 1) {
          var hl = shownHighlights[si];
          var li = document.createElement('li');
          li.className = 'pop-update-item';
          if (versionsSkipped > 1 && hl.version && hl.version !== latVer) {
            var verTag = document.createElement('span');
            verTag.className = 'pop-update-ver-tag';
            verTag.textContent = 'v' + hl.version;
            li.appendChild(verTag);
          }
          if (hl.breaking) {
            var brkTag = document.createElement('span');
            brkTag.className = 'pop-update-breaking';
            brkTag.textContent = tr(snap, 'update.breakingTag');
            li.appendChild(brkTag);
          }
          var txtSpan = document.createElement('span');
          txtSpan.textContent = hl.text;
          li.appendChild(txtSpan);
          hlList.appendChild(li);
        }
      } else {
        var fallbackLi = document.createElement('li');
        fallbackLi.className = 'pop-update-item';
        fallbackLi.textContent = tr(snap, 'update.fallbackSummary');
        hlList.appendChild(fallbackLi);
      }
      updCard.appendChild(hlList);

      var canAutoUpdate = Boolean(upd.canAutoUpdate);
      if (!canAutoUpdate) {
        var devHint = document.createElement('div');
        devHint.className = 'pop-update-dev-hint';
        devHint.setAttribute('data-testid', 'pill-update-dev-hint');
        devHint.textContent = tr(snap, 'update.devRepoHint');
        updCard.appendChild(devHint);
      }

      if (updateUiState.message && updateUiState.status !== 'idle') {
        var statusEl = document.createElement('div');
        statusEl.className = 'pop-update-status';
        statusEl.setAttribute('data-testid', 'pill-update-status');
        statusEl.setAttribute(
          'data-tone',
          updateUiState.status === 'applied' ? 'ok' : (updateUiState.status === 'error' ? 'error' : 'info')
        );
        statusEl.textContent = updateUiState.message;
        updCard.appendChild(statusEl);
      }

      var updActions = document.createElement('div');
      updActions.className = 'pop-update-actions';

      if (canAutoUpdate) {
        var applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'pop-update-btn is-primary';
        applyBtn.setAttribute('data-testid', 'pill-update-apply');
        var isApplying = updateUiState.status === 'applying';
        var isApplied = updateUiState.status === 'applied';
        applyBtn.disabled = isApplying || isApplied || popoverBusy;
        applyBtn.textContent = isApplying
          ? tr(snap, 'update.applying')
          : (isApplied ? tr(snap, 'update.applied') : tr(snap, 'update.apply'));
        applyBtn.addEventListener('click', function () {
          if (updateUiState.status === 'applying' || updateUiState.status === 'applied') return;
          updateUiState.status = 'applying';
          updateUiState.version = rawLatestVer;
          updateUiState.message = tr(entry.snapshot || snap, 'update.applying');
          updateUiState.snapshotUpdateStatus = Object.assign({}, upd);
          renderPopover();

          var applyPayload = { expectedVersion: rawLatestVer };
          if (upd.latestTag) applyPayload.targetTag = String(upd.latestTag);
          callRpc('update.apply', applyPayload)
            .then(function (res) {
              updateUiState.status = 'applied';
              updateUiState.version = rawLatestVer;
              updateUiState.appliedVersion = latVer;
              updateUiState.message = tr(entry.snapshot || snap, 'update.applied');
              var nextSt = res && res.updateStatus
                ? Object.assign({}, res.updateStatus, { updateAvailable: false, shouldNotify: false })
                : Object.assign({}, upd, {
                    currentVersion: rawLatestVer || upd.currentVersion,
                    updateAvailable: false,
                    shouldNotify: false,
                  });
              applyUpdateStatusToAllSnapshots(nextSt);
              if (popoverOpen) renderPopover();
            })
            .catch(function (err) {
              var errSnap = (entry && entry.snapshot) || snap;
              updateUiState.status = 'error';
              updateUiState.version = rawLatestVer;
              updateUiState.appliedVersion = '';
              updateUiState.message = tr(errSnap, 'update.failed') + ((err && err.message) || tr(errSnap, 'errRetry'));
              if (popoverOpen) renderPopover();
            });
        });
        updActions.appendChild(applyBtn);
      }

      var detailsBtn = document.createElement('button');
      detailsBtn.type = 'button';
      detailsBtn.className = 'pop-update-btn' + (canAutoUpdate ? '' : ' is-primary');
      detailsBtn.setAttribute('data-testid', 'pill-update-details');
      detailsBtn.disabled = updateUiState.status === 'applying';
      detailsBtn.textContent = tr(snap, 'update.viewDetails');
      detailsBtn.addEventListener('click', function () {
        callRpc('studio.intent', {
          tab: 'stage',
          action: 'open_update',
          conversationId: convId,
        })
          .catch(function () {})
          .finally(function () {
            activateSoulStudioSurface(entry);
          });
      });
      updActions.appendChild(detailsBtn);

      updCard.appendChild(updActions);
      cardEl.appendChild(updCard);
    }

    // --- Header ---
    var header = document.createElement('div');
    header.className = 'pop-header';

    var statusRow = document.createElement('div');
    statusRow.className = 'pop-status-row';
    statusRow.appendChild(
      buildAvatarElement((resolved && (resolved.character || resolved.user)) || null, 28, !isActive && !isPaused)
    );

    var titleCol = document.createElement('div');
    titleCol.className = 'pop-title-col';

    var titleEl = document.createElement('div');
    titleEl.className = 'pop-title';
    titleEl.textContent = buildPairTitle(resolved, snap);
    titleCol.appendChild(titleEl);

    var subEl = document.createElement('div');
    subEl.className = 'pop-sub';
    var srcPill = document.createElement('span');
    srcPill.className = 'src-pill';
    srcPill.textContent = isDraftMode && activeDraft
      ? tr(snap, 'srcDraft')
      : sourceLabel(resolved && resolved.source, snap);
    subEl.appendChild(srcPill);

    if (!isActive) {
      var stateText = document.createElement('span');
      stateText.textContent = isPaused ? tr(snap, 'statusPaused') : tr(snap, 'vanillaAssistant');
      subEl.appendChild(stateText);
    }

    var ds = (snap && snap.deliveryStatus) || null;
    if (ds && (ds.shortLabel || ds.label)) {
      var delPill = document.createElement('span');
      delPill.className = 'delivery-pill';
      delPill.setAttribute('data-tone', ds.tone || 'muted');
      delPill.textContent = ds.shortLabel || ds.label;
      if (ds.detail || ds.label) {
        delPill.title = ds.detail || ds.label;
      }
      subEl.appendChild(delPill);
    }

    if (mem && mem.pendingReflection) {
      var refTag = document.createElement('span');
      refTag.className = 'reflect-tag';
      refTag.textContent = tr(snap, 'reflectTag');
      subEl.appendChild(refTag);
    }

    titleCol.appendChild(subEl);
    statusRow.appendChild(titleCol);

    var curLang = resolveLang(snap);
    var langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.className = 'lang-toggle-btn';
    langBtn.setAttribute('data-testid', 'pill-lang-toggle');
    langBtn.setAttribute('data-lang', curLang);
    langBtn.disabled = popoverBusy;
    langBtn.title = tr(snap, 'tipLangToggle');
    langBtn.setAttribute('aria-label', tr(snap, 'tipLangToggle'));
    var langOrder = ['en', 'zh-CN', 'ja'];
    var langLabels = { en: 'EN', 'zh-CN': '中', ja: '日' };
    for (var li = 0; li < langOrder.length; li += 1) {
      if (li > 0) {
        var langSep = document.createElement('span');
        langSep.className = 'lang-sep';
        langSep.setAttribute('aria-hidden', 'true');
        langSep.textContent = '/';
        langBtn.appendChild(langSep);
      }
      var langCode = langOrder[li];
      var langSeg = document.createElement('span');
      langSeg.className = 'lang-seg' + (curLang === langCode ? ' is-active' : '');
      langSeg.setAttribute('data-lang-opt', langCode);
      langSeg.setAttribute('lang', langCode);
      langSeg.textContent = langLabels[langCode];
      langBtn.appendChild(langSeg);
    }
    langBtn.addEventListener('click', function (ev) {
      var activeCode = resolveLang(entry.snapshot);
      var targetOpt = '';
      try {
        var t = ev && ev.target;
        if (t && typeof t.getAttribute === 'function') {
          targetOpt = String(t.getAttribute('data-lang-opt') || '');
        }
      } catch (_) {}
      var nextLang = '';
      if (targetOpt && targetOpt !== activeCode && langOrder.indexOf(targetOpt) >= 0) {
        nextLang = targetOpt;
      } else {
        var curIdx = langOrder.indexOf(activeCode);
        nextLang = langOrder[(curIdx + 1) % langOrder.length];
      }
      runPopoverMutation(entry, function () {
        return callRpc('settings.setLanguage', {
          language: nextLang,
          conversationId: convId,
          workspacePath: workspacePath,
        });
      });
    });
    statusRow.appendChild(langBtn);

    header.appendChild(statusRow);

    // Quick action buttons
    var actionsRow = document.createElement('div');
    actionsRow.className = 'pop-quick-actions';

    var pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'act-btn' + (isPaused ? ' is-active' : '');
    pauseBtn.disabled = popoverBusy || !convId;
    pauseBtn.textContent = isPaused ? tr(snap, 'btnResume') : tr(snap, 'btnPause');
    pauseBtn.title = convId ? (isPaused ? tr(snap, 'tipResume') : tr(snap, 'tipPause')) : tr(snap, 'tipPauseDraft');
    pauseBtn.addEventListener('click', function () {
      var nextPaused = !isPaused;
      runPopoverMutation(
        entry,
        function () {
          return callRpc('binding.set', {
            scope: 'conversation',
            conversationId: convId,
            workspacePath: workspacePath,
            patch: { paused: nextPaused },
          });
        },
        function (data) {
          var lbl = nextPaused ? tr(data || snap, 'actionPaused') : tr(data || snap, 'actionResumed');
          return buildMutationHint(lbl, data, snap);
        }
      );
    });
    actionsRow.appendChild(pauseBtn);

    var reanchorBtn = document.createElement('button');
    reanchorBtn.type = 'button';
    reanchorBtn.className = 'act-btn';
    reanchorBtn.disabled = popoverBusy || !convId || !isActive;
    reanchorBtn.textContent = tr(snap, 'btnReanchor');
    reanchorBtn.title = convId ? tr(snap, 'tipReanchor') : tr(snap, 'tipReanchorDraft');
    reanchorBtn.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return callRpc('conversation.reanchor', {
            conversationId: convId,
            workspacePath: workspacePath,
          });
        },
        tr(snap, 'hintReanchored')
      );
    });
    actionsRow.appendChild(reanchorBtn);

    header.appendChild(actionsRow);
    cardEl.appendChild(header);

    if (snap && snap.memoryAccessIssue) {
      var access = document.createElement('div');
      access.className = 'pop-access';
      access.setAttribute('role', 'status');
      var explanation = document.createElement('span');
      explanation.textContent = tr(snap, 'accessHint');
      access.appendChild(explanation);
      var review = document.createElement('button');
      review.type = 'button';
      review.className = 'jump-btn';
      review.setAttribute('data-testid', 'pill-check-permissions');
      review.textContent = tr(snap, 'accessReview');
      review.addEventListener('click', function () {
        callRpc('studio.intent', { tab: 'settings', action: 'open_memory_access', conversationId: convId })
          .catch(function () {})
          .finally(function () { activateSoulStudioSurface(entry); });
      });
      access.appendChild(review);
      cardEl.appendChild(access);
    }

    // --- Body ---
    var body = document.createElement('div');
    body.className = 'pop-body';

    // 1. Favorites row
    if (favorites.length > 0) {
      var favSec = document.createElement('div');
      var favHead = document.createElement('div');
      favHead.className = 'sec-head';
      favHead.textContent = tr(snap, 'secFavorites');
      favSec.appendChild(favHead);

      var favGrid = document.createElement('div');
      favGrid.className = 'chip-grid';
      for (var fi = 0; fi < favorites.length; fi += 1) {
        (function (fav) {
          var chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'chip is-fav';
          chip.disabled = popoverBusy;
          var txt = document.createElement('span');
          txt.className = 'chip-text';
          txt.textContent = fav.label || tr(snap, 'favFallback');
          chip.appendChild(txt);
          chip.addEventListener('click', function () {
            runPopoverMutation(
              entry,
              function () {
                return callRpc('favorites.apply', {
                  id: fav.id,
                  scope: isDraftMode ? 'draft' : 'conversation',
                  conversationId: convId,
                  workspacePath: workspacePath,
                });
              },
              function (data) {
                var label = fav.label || tr(data || snap, 'actionFavApplied');
                return buildMutationHint(label, data, snap);
              }
            );
          });
          favGrid.appendChild(chip);
        })(favorites[fi]);
      }
      favSec.appendChild(favGrid);
      body.appendChild(favSec);
    }

    // 2. Character cards grid
    var charSec = document.createElement('div');
    var charHead = document.createElement('div');
    charHead.className = 'sec-head';
    var charHeadLeft = document.createElement('span');
    charHeadLeft.textContent = tr(snap, 'secCharacter');
    var charHeadRight = document.createElement('span');
    charHeadRight.textContent = isDraftMode ? tr(snap, 'scopeDraft') : tr(snap, 'scopeConv');
    charHead.appendChild(charHeadLeft);
    charHead.appendChild(charHeadRight);
    charSec.appendChild(charHead);

    var charGrid = document.createElement('div');
    charGrid.className = 'chip-grid';

    var inhChar = document.createElement('button');
    inhChar.type = 'button';
    inhChar.className = 'chip' + (!hasActiveCharOverride ? ' is-selected' : '');
    inhChar.disabled = popoverBusy;
    inhChar.textContent = tr(snap, 'chipInherit');
    inhChar.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return applyCurrentScopePatch({ characterId: INHERIT_SENTINEL });
        },
        function (data) {
          return buildMutationHint(tr(data || snap, 'actionCharInherit'), data, snap);
        }
      );
    });
    charGrid.appendChild(inhChar);

    var noneChar = document.createElement('button');
    noneChar.type = 'button';
    var isExplicitNoneChar = hasActiveCharOverride && activeBinding.characterId === null;
    noneChar.className = 'chip' + (isExplicitNoneChar ? ' is-selected' : '');
    noneChar.disabled = popoverBusy;
    noneChar.textContent = tr(snap, 'chipVanilla');
    noneChar.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return applyCurrentScopePatch({ characterId: null });
        },
        function (data) {
          return buildMutationHint(tr(data || snap, 'actionCharVanilla'), data, snap);
        }
      );
    });
    charGrid.appendChild(noneChar);

    var charList = Array.isArray(cards.characters) ? cards.characters : [];
    for (var ci = 0; ci < charList.length; ci += 1) {
      (function (card) {
        var chip = document.createElement('button');
        chip.type = 'button';
        var selected = hasActiveCharOverride && activeBinding.characterId === card.id;
        chip.className = 'chip' + (selected ? ' is-selected' : '');
        chip.disabled = popoverBusy;
        chip.title = card.tagline ? card.name + ' — ' + card.tagline : card.name;
        chip.appendChild(buildAvatarElement(card, 16, false));
        var txt = document.createElement('span');
        txt.className = 'chip-text';
        txt.textContent = card.name || card.id;
        chip.appendChild(txt);
        chip.addEventListener('click', function () {
          runPopoverMutation(
            entry,
            function () {
              return applyCurrentScopePatch({ characterId: card.id });
            },
            function (data) {
              return buildMutationHint(tr(data || snap, 'actionCharSelected') + (card.name || card.id), data, snap);
            }
          );
        });
        charGrid.appendChild(chip);
      })(charList[ci]);
    }

    charSec.appendChild(charGrid);
    body.appendChild(charSec);

    // 3. User cards grid
    var userSec = document.createElement('div');
    var userHead = document.createElement('div');
    userHead.className = 'sec-head';
    userHead.textContent = tr(snap, 'secUser');
    userSec.appendChild(userHead);

    var userGrid = document.createElement('div');
    userGrid.className = 'chip-grid';

    var inhUser = document.createElement('button');
    inhUser.type = 'button';
    inhUser.className = 'chip' + (!hasActiveUserOverride ? ' is-selected' : '');
    inhUser.disabled = popoverBusy;
    inhUser.textContent = tr(snap, 'chipInherit');
    inhUser.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return applyCurrentScopePatch({ userId: INHERIT_SENTINEL });
        },
        function (data) {
          return buildMutationHint(tr(data || snap, 'actionUserInherit'), data, snap);
        }
      );
    });
    userGrid.appendChild(inhUser);

    var noneUser = document.createElement('button');
    noneUser.type = 'button';
    var isExplicitNoneUser = hasActiveUserOverride && activeBinding.userId === null;
    noneUser.className = 'chip' + (isExplicitNoneUser ? ' is-selected' : '');
    noneUser.disabled = popoverBusy;
    noneUser.textContent = tr(snap, 'chipVanilla');
    noneUser.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return applyCurrentScopePatch({ userId: null });
        },
        function (data) {
          return buildMutationHint(tr(data || snap, 'actionUserVanilla'), data, snap);
        }
      );
    });
    userGrid.appendChild(noneUser);

    var userList = Array.isArray(cards.users) ? cards.users : [];
    for (var ui = 0; ui < userList.length; ui += 1) {
      (function (card) {
        var chip = document.createElement('button');
        chip.type = 'button';
        var selected = hasActiveUserOverride && activeBinding.userId === card.id;
        chip.className = 'chip' + (selected ? ' is-selected' : '');
        chip.disabled = popoverBusy;
        chip.title = card.tagline ? card.name + ' — ' + card.tagline : card.name;
        chip.appendChild(buildAvatarElement(card, 16, false));
        var txt = document.createElement('span');
        txt.className = 'chip-text';
        txt.textContent = card.name || card.id;
        chip.appendChild(txt);
        chip.addEventListener('click', function () {
          runPopoverMutation(
            entry,
            function () {
              return applyCurrentScopePatch({ userId: card.id });
            },
            function (data) {
              return buildMutationHint(tr(data || snap, 'actionUserSelected') + (card.name || card.id), data, snap);
            }
          );
        });
        userGrid.appendChild(chip);
      })(userList[ui]);
    }

    userSec.appendChild(userGrid);
    body.appendChild(userSec);
    cardEl.appendChild(body);

    // Optional inline drop warning or status hint
    if (ds && ds.state === 'drop_detected' && ds.detail) {
      var warnEl = document.createElement('div');
      warnEl.className = 'pop-warn';
      warnEl.textContent = ds.detail;
      cardEl.appendChild(warnEl);
    }

    if (popoverHint) {
      var hintEl = document.createElement('div');
      hintEl.className = 'pop-hint';
      hintEl.textContent = popoverHint;
      cardEl.appendChild(hintEl);
    }

    // Subtle scope boundary caption
    var scopeNoteEl = document.createElement('div');
    scopeNoteEl.className = 'pop-scope-note';
    scopeNoteEl.textContent = tr(snap, 'scopeNote');
    cardEl.appendChild(scopeNoteEl);

    // --- Bottom Jump Bar ---
    var footerBar = document.createElement('div');
    footerBar.className = 'pop-footer';

    var activeEditCard = (resolved && (resolved.character || resolved.user)) || null;
    if (activeEditCard && activeEditCard.id) {
      var editKind = resolved && resolved.character ? 'character' : 'user';
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'jump-btn';
      editBtn.textContent = tr(snap, 'btnEditCard');
      editBtn.title = tr(snap, 'tipEditCard');
      editBtn.addEventListener('click', function () {
        callRpc('studio.intent', {
          tab: 'library',
          action: 'edit',
          kind: editKind,
          id: activeEditCard.id,
          conversationId: convId,
        })
          .catch(function () {})
          .finally(function () {
            activateSoulStudioSurface(entry);
          });
      });
      footerBar.appendChild(editBtn);
    }

    var newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'jump-btn';
    newBtn.textContent = tr(snap, 'btnNewCard');
    newBtn.title = tr(snap, 'tipNewCard');
    newBtn.addEventListener('click', function () {
      callRpc('studio.intent', {
        tab: 'library',
        action: 'new',
        kind: 'character',
        conversationId: convId,
      })
        .catch(function () {})
        .finally(function () {
          activateSoulStudioSurface(entry);
        });
    });
    footerBar.appendChild(newBtn);

    var openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'jump-btn is-primary';
    openBtn.textContent = tr(snap, 'btnSidePanel');
    openBtn.title = tr(snap, 'tipSidePanel');
    openBtn.addEventListener('click', function () {
      callRpc('studio.intent', {
        tab: 'stage',
        conversationId: convId,
      })
        .catch(function () {})
        .finally(function () {
          activateSoulStudioSurface(entry);
        });
    });
    footerBar.appendChild(openBtn);

    cardEl.appendChild(footerBar);
    root.appendChild(cardEl);

    positionPopover();
  }

  function removePillEntry(footer, entry) {
    entry.reqSeq++;
    if (popoverAnchorPill === entry) {
      closePopover();
    }
    try {
      if (entry && entry.host && entry.host.parentNode) {
        entry.host.parentNode.removeChild(entry.host);
      }
    } catch (_) {}
    mountedPills.delete(footer);
  }

  function mountPillIntoFooter(item) {
    var footer = item.footer;
    // Ensure zero duplicates inside the same footer
    var stale = footer.querySelectorAll(':scope > [' + PILL_HOST_ATTR + ']');
    for (var i = 0; i < stale.length; i += 1) {
      if (stale[i].parentNode) stale[i].parentNode.removeChild(stale[i]);
    }

    var host = document.createElement('div');
    host.setAttribute(PILL_HOST_ATTR, '1');
    host.setAttribute('translate', 'no');
    host.setAttribute('data-no-translate', 'true');
    host.setAttribute('data-ag-no-i18n', '1');
    host.style.cssText = 'display:inline-flex;align-items:center;vertical-align:middle;margin-left:4px;flex-shrink:0;';

    var shadow = host.attachShadow({ mode: 'open' });
    var styleEl = document.createElement('style');
    styleEl.textContent = PILL_CSS;
    shadow.appendChild(styleEl);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn is-vanilla';
    shadow.appendChild(btn);

    var convId = resolveConversationIdForEntry(item);
    var entry = {
      host: host,
      shadow: shadow,
      btn: btn,
      footer: footer,
      view: item.view,
      primary: item.primary,
      conversationId: convId,
      snapshot: snapshotCache.get(convId) || null,
      loading: false,
      reqSeq: 0,
    };

    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      openPopoverForEntry(entry);
    });

    footer.appendChild(host);
    mountedPills.set(footer, entry);
    renderPillEntry(entry);
    if (!convId) {
      hadEmptyConvPane = true;
      fetchEntryState(entry, false);
    } else if (hadEmptyConvPane && lastPendingDraft && !knownConvIds.has(convId)) {
      hadEmptyConvPane = false;
      knownConvIds.add(convId);
      claimDraftForEntry(entry, convId, lastPendingDraft);
    } else {
      hadEmptyConvPane = false;
      knownConvIds.add(convId);
      fetchEntryState(entry, false);
    }
    return entry;
  }

  function syncMount() {
    if (destroyed) return;
    var footers = findMainFooters();
    var activeSet = new Set(footers.map(function (it) { return it.footer; }));

    // Remove pills whose footers disappeared or moved out of main composer
    Array.from(mountedPills.entries()).forEach(function (pair) {
      var footer = pair[0];
      var entry = pair[1];
      if (!activeSet.has(footer) || !footer.isConnected || !entry.host.isConnected) {
        removePillEntry(footer, entry);
      }
    });

    var primaryHost = null;
    for (var i = 0; i < footers.length; i += 1) {
      var item = footers[i];
      var entry = mountedPills.get(item.footer);
      if (!entry) {
        entry = mountPillIntoFooter(item);
      } else {
        var nextConvId = resolveConversationIdForEntry(item);
        entry.view = item.view;
        entry.primary = item.primary;
        if (entry.conversationId !== nextConvId) {
          if (popoverAnchorPill === entry) closePopover();
          var prevConvId = entry.conversationId;
          var prevSnap = entry.snapshot;
          entry.conversationId = nextConvId;
          entry.waitingDraftToken = '';
          entry.snapshot = snapshotCache.get(nextConvId) || null;
          renderPillEntry(entry);
          if (!nextConvId) {
            hadEmptyConvPane = true;
            fetchEntryState(entry, true);
          } else if (!prevConvId && !knownConvIds.has(nextConvId) && (lastPendingDraft || extractValidPendingDraft(prevSnap))) {
            hadEmptyConvPane = false;
            knownConvIds.add(nextConvId);
            claimDraftForEntry(entry, nextConvId, lastPendingDraft || extractValidPendingDraft(prevSnap));
          } else {
            hadEmptyConvPane = false;
            knownConvIds.add(nextConvId);
            fetchEntryState(entry, true);
          }
        }
      }
      if (item.primary) primaryHost = entry.host;
    }

    // Keep #agy-soul-pill-host strictly unique on the primary pane
    var allHosts = document.querySelectorAll('[' + PILL_HOST_ATTR + ']');
    for (var j = 0; j < allHosts.length; j += 1) {
      var h = allHosts[j];
      if (h === primaryHost) {
        if (h.id !== PILL_HOST_ID) h.id = PILL_HOST_ID;
      } else if (h.id === PILL_HOST_ID) {
        h.removeAttribute('id');
      }
    }
  }

  function scheduleSync() {
    if (destroyed || syncDebounceTimer) return;
    syncDebounceTimer = setTimeout(function () {
      syncDebounceTimer = null;
      syncMount();
    }, 110);
  }

  function onDocumentPointerDown(ev) {
    if (!popoverOpen) return;
    var path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
    for (var i = 0; i < path.length; i += 1) {
      var node = path[i];
      if (node === popoverHost) return;
      if (popoverAnchorPill && node === popoverAnchorPill.host) return;
    }
    closePopover();
  }

  function onDocumentKeyDown(ev) {
    if (popoverOpen && ev && ev.key === 'Escape') {
      ev.stopPropagation();
      closePopover();
    }
  }

  function onWindowResize() {
    if (popoverOpen) positionPopover();
  }

  // Reuse the route check. With the pane closed only visible composers
  // with memory or a pending blank-chat selection need a status check.
  function checkComposerStatus(entry) {
    if (destroyed || document.hidden || entry.loading || entry.checking || !entry.snapshot) return;
    var snap = entry.snapshot;
    var id = entry.conversationId;
    var mem = snap.memorySummary;
    var draft = !id && snap.pendingDraft;
    if (!draft && !snap.memoryAccessIssue &&
        !(id && mem && mem.enabled && !mem.paused && snap.resolved && snap.resolved.active && snap.resolved.characterId)) return;
    entry.checking = true;
    callRpc('state.check', { conversationId: id, draftToken: draft ? draft.token : '' })
      .then(function (status) {
        if (destroyed || !status || entry.loading || entry.conversationId !== id || entry.snapshot !== snap ||
            mountedPills.get(entry.footer) !== entry) return;
        if (status.refresh) return fetchEntryState(entry, true);
        if (Boolean(status.memoryAccessIssue) === Boolean(snap.memoryAccessIssue)) return;
        snap.memoryAccessIssue = Boolean(status.memoryAccessIssue);
        renderPillEntry(entry);
        if (popoverOpen && popoverAnchorPill === entry) renderPopover();
      })
      .catch(function () {})
      .finally(function () { entry.checking = false; });
  }

  function onRouteMaybeChanged() {
    var nextPath = String((window.location && window.location.pathname) || '');
    if (nextPath !== lastLocationPath) {
      lastLocationPath = nextPath;
      scheduleSync();
    } else {
      mountedPills.forEach(checkComposerStatus);
    }
  }

  function onVisibilityChange() {
    if (destroyed) return;
    if (document.hidden) {
      stopDeliveryPoll();
      return;
    }
    var hasTransient = false;
    mountedPills.forEach(function (entry) {
      if (isEntryDeliveryTransient(entry)) {
        hasTransient = true;
        if (!entry.loading) fetchEntryState(entry, true);
      } else {
        checkComposerStatus(entry);
      }
    });
    if (hasTransient) {
      reconcileDeliveryPoll(true);
    }
  }

  function connectSse() {
    if (destroyed || typeof window.EventSource !== 'function') return;
    try {
      eventSource = new window.EventSource(EVENTS_URL);
      eventSource.onmessage = function (ev) {
        if (destroyed) return;
        try {
          var msg = JSON.parse(ev.data || '{}');
          if (msg && msg.type === 'teardown') {
            cleanup();
            return;
          }
          if (msg && msg.type === 'state-changed') {
            refreshAllPills(true);
            reconcileDeliveryPoll(true);
          }
        } catch (_) {}
      };
    } catch (_) {
      eventSource = null;
    }
  }

  function cleanup() {
    if (destroyed) return;
    destroyed = true;

    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    if (pathPollTimer) {
      clearInterval(pathPollTimer);
      pathPollTimer = null;
    }
    stopDeliveryPoll();
    if (hintClearTimer) {
      clearTimeout(hintClearTimer);
      hintClearTimer = null;
    }
    if (domObserver) {
      try { domObserver.disconnect(); } catch (_) {}
      domObserver = null;
    }
    if (eventSource) {
      try { eventSource.close(); } catch (_) {}
      eventSource = null;
    }

    document.removeEventListener('mousedown', onDocumentPointerDown, true);
    document.removeEventListener('keydown', onDocumentKeyDown, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('resize', onWindowResize);
    window.removeEventListener('popstate', onRouteMaybeChanged);
    window.removeEventListener('hashchange', onRouteMaybeChanged);

    closePopover();
    if (popoverHost && popoverHost.parentNode) {
      try { popoverHost.parentNode.removeChild(popoverHost); } catch (_) {}
    }
    popoverHost = null;
    popoverShadow = null;

    Array.from(mountedPills.entries()).forEach(function (pair) {
      removePillEntry(pair[0], pair[1]);
    });
    mountedPills.clear();
    snapshotCache.clear();
    lastPendingDraft = null;
    hadEmptyConvPane = false;
    knownConvIds.clear();
    claimingDraftKey = '';
    activationInFlight = null;
    updateUiState = {
      status: 'idle',
      version: '',
      appliedVersion: '',
      message: '',
      snapshotUpdateStatus: null,
    };

    try {
      var leftovers = document.querySelectorAll('[' + PILL_HOST_ATTR + '], #' + PILL_HOST_ID + ', #' + POPOVER_HOST_ID + ', #' + LOADER_SCRIPT_ID);
      for (var i = 0; i < leftovers.length; i += 1) {
        if (leftovers[i].parentNode) leftovers[i].parentNode.removeChild(leftovers[i]);
      }
    } catch (_) {}

    if (window.__AGY_SOUL_PILL_CLEANUP__ === cleanup) {
      try { delete window.__AGY_SOUL_PILL_CLEANUP__; } catch (_) { window.__AGY_SOUL_PILL_CLEANUP__ = undefined; }
    }
  }

  window.__AGY_SOUL_PILL_CLEANUP__ = cleanup;

  document.addEventListener('mousedown', onDocumentPointerDown, true);
  document.addEventListener('keydown', onDocumentKeyDown, true);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onWindowResize);
  window.addEventListener('popstate', onRouteMaybeChanged);
  window.addEventListener('hashchange', onRouteMaybeChanged);

  if (typeof window.MutationObserver === 'function') {
    var rootTarget = document.body || document.documentElement;
    if (rootTarget) {
      domObserver = new window.MutationObserver(function (mutations) {
        if (destroyed) return;
        for (var i = 0; i < mutations.length; i += 1) {
          var m = mutations[i];
          // Ignore our own host mutations
          if (m.target && m.target.nodeType === 1) {
            if (m.target.id === POPOVER_HOST_ID || m.target.hasAttribute(PILL_HOST_ATTR)) continue;
          }
          scheduleSync();
          break;
        }
      });
      domObserver.observe(rootTarget, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-cascade-id', 'data-pane-unfocused'],
      });
    }
  }

  pathPollTimer = setInterval(onRouteMaybeChanged, 2200);

  syncMount();
  connectSse();
})();
`;
}
