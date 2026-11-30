// Soul Studio — Vanilla Frontend (Zero dependencies, zero build step)
(() => {
'use strict';
window.__AGY_SOUL_STUDIO_BOOTED__ = true;

const INHERIT_SENTINEL = '__inherit__';
const POLL_INTERVAL_MS = 3000;
const WORKSPACE_URI_TIMEOUT_MS = 250;
const API_TIMEOUT_MS = 10000;
const MAX_FAVORITES = 12;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const CJK_REGEX = /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g;

const AVATAR_PALETTE = [
  '#4f6ef7',
  '#8b5cf6',
  '#ec4899',
  '#10b981',
  '#f59e0b',
  '#06b6d4',
  '#6366f1',
  '#ef4444',
];

const SKELETON_CHARACTER = `我是{{char}}，……（一句话交代身份或气质）

### 性格与说话方式
- 核心性格与表达口吻：
- 称呼{{user}}的方式：

### 相处默契
- 一起工作或聊天时希望保持的节奏与边界：`;

const SKELETON_USER = `我是{{user}}，……（简短介绍自己的身份、领域或当下在忙的事）

### 沟通偏好
- 喜欢的回复节奏、深度与称呼方式：
- 希望角色记住的习惯或雷区：`;

const SOURCE_LABELS = {
  conversation: '本对话',
  workspace: '继承项目',
  global: '继承全局',
  none: '原版',
};

const BUDGET_LABELS = {
  green: '清爽',
  yellow: '适中',
  orange: '偏长',
};

const REFLECTION_COPY_PROMPT =
  '请结合我们刚才的对话，用你的第一人称口吻把值得记住的瞬间或约定写进你的日记本；如果有新的长期认识，也顺手更新一下核心印象或我的基础事实。';

const state = {
  activeTab: 'stage',
  conversationId: '',
  workspacePath: '',
  scope: 'conversation',
  bootstrap: null,
  pairDraft: '',
  pairDirty: false,
  pairKey: '',
  libKind: 'character',
  libSearch: '',
  editor: {
    kind: 'character',
    id: '',
    isNew: false,
    rawMode: false,
    name: '',
    tagline: '',
    defaultMode: 'companion',
    anchor: '',
    tagsText: '',
    avatar: '',
    avatarUrl: '',
    body: '',
    rawMarkdown: '',
    dirty: false,
    confirmDelete: false,
  },
  aiGen: {
    open: false,
    prompt: '',
    refFilePath: '',
    refFileName: '',
    refUrl: '',
    sending: false,
    statusText: '直接说出你的想法或上传图片，无需手填繁琐表单',
    manualExpanded: true,
  },
  journal: {
    subview: 'journal', // 'journal' | 'core' | 'shared'
    manualTarget: false,
    characterId: '',
    userId: '',
    bundle: null,
    pendingReflection: false,
    sharedDraft: '',
    sharedDirty: false,
    coreDraft: '',
    coreDirty: false,
    tagFilter: 'all', // 'all' | '__pinned__' | <tag>
    showAddForm: false,
    editingId: '',
    confirmDeleteId: '',
    loading: false,
  },
  lastPreviewPrompt: '',
  toastTimer: null,
  syncTimer: null,
  syncing: false,
  pendingResync: false,
  consumingIntent: false,
  pillReattaching: false,
  workspaceReady: false,
  bootstrapError: '',
};

// ---------------- DOM Helpers ----------------
const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function estimateTokensClient(text) {
  if (!text) return 0;
  const matches = text.match(CJK_REGEX);
  const cjk = matches ? matches.length : 0;
  const nonCjk = text.length - cjk;
  return Math.ceil(cjk * 0.65 + nonCjk / 3.8);
}

function hashColor(seed) {
  const s = String(seed || 'soul');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

function initialsOf(name, fallback = '✦') {
  const clean = String(name || '').trim();
  if (!clean) return fallback;
  return Array.from(clean)[0].toUpperCase();
}

function avatarVersionedUrl(card) {
  if (!card?.avatarUrl) return '';
  const v = card.updatedAt ? `&v=${encodeURIComponent(card.updatedAt)}` : '';
  return `${card.avatarUrl}${v}`;
}

function renderAvatarCircleHtml(card, fallbackText = '✦', extraClass = '') {
  if (!card) {
    return `<span class="avatar-circle is-vanilla ${extraClass}">${escapeHtml(fallbackText)}</span>`;
  }
  const url = avatarVersionedUrl(card);
  if (url) {
    return `<span class="avatar-circle ${extraClass}"><img src="${escapeHtml(url)}" alt="${escapeHtml(card.name)}" /></span>`;
  }
  const bg = hashColor(card.id || card.name);
  const glyph = initialsOf(card.name, fallbackText);
  return `<span class="avatar-circle ${extraClass}" style="background:${bg}">${escapeHtml(glyph)}</span>`;
}

function shortPathName(p) {
  if (!p) return '';
  const parts = String(p).replace(/[/\\]+$/, '').split(/[/\\]/);
  return parts[parts.length - 1] || p;
}

function uriToPath(uri) {
  if (typeof uri !== 'string' || !uri.trim()) return '';
  const trimmed = uri.trim();
  if (!trimmed.startsWith('file://')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    let pathname = decodeURIComponent(parsed.pathname || '');
    if (/^\/[A-Za-z]:\//.test(pathname)) {
      pathname = pathname.slice(1);
    }
    return pathname;
  } catch {
    return '';
  }
}

function showToast(message, isError = false) {
  const el = $('studio-toast');
  if (!el) return;
  el.textContent = String(message || '');
  el.classList.toggle('is-error', Boolean(isError));
  el.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.hidden = true;
  }, isError ? 3400 : 2100);
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

// ---------------- Host Theme Synchronization ----------------
function parseColorToRgb(colorStr) {
  if (!colorStr) return null;
  const s = colorStr.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(s);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  return null;
}

function syncThemeFromHost() {
  const root = document.documentElement;
  const computed = getComputedStyle(root).getPropertyValue('--background').trim();
  const rgb = parseColorToRgb(computed);
  if (rgb) {
    const [r, g, b] = rgb.map((v) => v / 255);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    root.dataset.theme = luminance > 0.45 ? 'light' : 'dark';
    return;
  }
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    root.dataset.theme = 'light';
  } else {
    root.dataset.theme = 'dark';
  }
}

function installThemeObserver() {
  syncThemeFromHost();
  const observer = new MutationObserver(() => syncThemeFromHost());
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  });
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener?.('change', syncThemeFromHost);
  }
}

// ---------------- Sidecar Context & Authenticated POST ----------------
function readUiToken() {
  const params = new URLSearchParams(window.location.search);
  return params.get('token') || window.sidecar?.token || window.__SIDECAR_BOOT__?.token || '';
}

function readActiveConversationId() {
  const params = new URLSearchParams(window.location.search);
  return String(window.sidecar?.conversationId || params.get('conversationId') || '').trim();
}

let workspaceProbePromise = null;

function applyWorkspaceUris(uris, { refreshIfChanged = false } = {}) {
  state.workspaceReady = true;
  const nextWs = Array.isArray(uris) && uris.length > 0 ? uriToPath(uris[0]) : '';
  const changed = Boolean(nextWs && nextWs !== state.workspacePath);
  if (changed) {
    state.workspacePath = nextWs;
    if (refreshIfChanged && isPaneVisible()) {
      if (state.syncing) {
        state.pendingResync = true;
      } else {
        void fetchBootstrap({ silent: true });
      }
    }
  }
  return nextWs;
}

function startWorkspaceProbe() {
  if (workspaceProbePromise) return workspaceProbePromise;
  if (typeof window.sidecar?.getWorkspaceUris !== 'function') {
    state.workspaceReady = true;
    workspaceProbePromise = Promise.resolve('');
    return workspaceProbePromise;
  }
  workspaceProbePromise = Promise.resolve()
    .then(() => window.sidecar.getWorkspaceUris())
    .then((uris) => applyWorkspaceUris(uris, { refreshIfChanged: Boolean(state.bootstrap) }))
    .catch(() => {
      state.workspaceReady = true;
      return '';
    });
  return workspaceProbePromise;
}

async function readActiveWorkspacePath({ timeoutMs = WORKSPACE_URI_TIMEOUT_MS } = {}) {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('workspacePath');
  if (fromQuery && fromQuery.trim()) return fromQuery.trim();
  if (state.workspaceReady) {
    return state.workspacePath || state.bootstrap?.workspacePath || '';
  }
  if (timeoutMs <= 0) {
    void startWorkspaceProbe();
    return state.workspacePath || state.bootstrap?.workspacePath || '';
  }
  let timerId = null;
  try {
    const resolved = await Promise.race([
      startWorkspaceProbe(),
      new Promise((resolve) => {
        timerId = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (typeof resolved === 'string' && resolved) return resolved;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
  return state.workspacePath || state.bootstrap?.workspacePath || '';
}

async function postApi(route, payload = {}, { timeoutMs = API_TIMEOUT_MS } = {}) {
  const token = readUiToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { 'X-Sidecar-Token': token } : {}),
  };
  const controller = typeof AbortController === 'function' && timeoutMs > 0 ? new AbortController() : null;
  const init = {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    ...(controller ? { signal: controller.signal } : {}),
  };
  let timerId = null;
  if (controller) {
    timerId = setTimeout(() => controller.abort(), timeoutMs);
  }
  let res;
  try {
    res =
      typeof window.sidecar?.fetch === 'function'
        ? await window.sidecar.fetch(route, init)
        : await window.fetch(route, init);
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('请求超时，请点击重试');
    }
    throw err;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `请求失败 (${res.status})`);
  }
  return data;
}

function renderBootstrapError() {
  const stripEl = $('bootstrap-error-strip');
  const textEl = $('bootstrap-error-text');
  const msg = state.bootstrapError || '';
  if (!msg) {
    if (stripEl) stripEl.hidden = true;
    if (textEl) textEl.textContent = '';
    return;
  }
  if (textEl) textEl.textContent = `同步失败：${msg}`;
  if (stripEl) stripEl.hidden = false;
  if (!state.bootstrap) {
    const nameEl = $('header-pair-name');
    const pillEl = $('header-source-pill');
    const subEl = $('header-subline');
    if (nameEl) nameEl.textContent = '同步失败';
    if (pillEl) {
      pillEl.textContent = '未连接';
      pillEl.classList.add('is-paused');
    }
    if (subEl) subEl.textContent = msg;
  }
}

// ---------------- Data Loading & Synchronization ----------------
function applyBootstrapData(data, { preservePairDraft = true } = {}) {
  state.bootstrapError = '';
  renderBootstrapError();
  state.bootstrap = data;
  if (data.conversationId) {
    state.conversationId = data.conversationId;
  }
  if (data.workspacePath) {
    state.workspacePath = data.workspacePath;
  }

  // Pick sensible default scope if current one isn't available
  if (state.scope === 'conversation' && !state.conversationId) {
    state.scope = state.workspacePath ? 'workspace' : 'global';
  } else if (state.scope === 'workspace' && !state.workspacePath) {
    state.scope = state.conversationId ? 'conversation' : 'global';
  }

  // Sync pair draft only when active pair changes or user hasn't edited
  const nextPairKey =
    data.resolved?.characterId && data.resolved?.userId
      ? `${data.resolved.characterId}__${data.resolved.userId}`
      : '';
  if (nextPairKey !== state.pairKey || !preservePairDraft || !state.pairDirty) {
    state.pairKey = nextPairKey;
    state.pairDraft = data.pair?.body || '';
    state.pairDirty = false;
  }

  // Sync journal target & pendingReflection dot
  const j = state.journal;
  const prevTargetKey = `${j.characterId}__${j.userId}`;
  j.pendingReflection = Boolean(data.memorySummary?.pendingReflection);
  if (!j.manualTarget) {
    j.characterId = data.resolved?.characterId || '';
    j.userId = data.resolved?.userId || '';
  }
  const nextTargetKey = `${j.characterId}__${j.userId}`;

  renderHeader();
  renderStageTab();
  renderLibraryList();
  renderJournalTab();
  renderSettingsTab();

  if (state.activeTab === 'journal' && (nextTargetKey !== prevTargetKey || !j.bundle)) {
    void fetchMemoryBundle({ silent: true, preserveDrafts: nextTargetKey === prevTargetKey });
  }

  // Initialize library editor selection on first load if empty
  if (!state.editor.id && !state.editor.isNew) {
    const list = getCardsByKind(state.libKind);
    if (list.length > 0) {
      loadCardIntoEditor(state.libKind, list[0]);
    } else {
      startNewCardEditor(state.libKind);
    }
  }

  if (data.hasPendingIntent) {
    void consumePendingIntent();
  }
}

async function fetchBootstrap({ silent = false } = {}) {
  if (state.syncing) return;
  state.syncing = true;
  if (!state.bootstrap && !silent) {
    const nameEl = $('header-pair-name');
    const subEl = $('header-subline');
    if (nameEl) nameEl.textContent = '加载中…';
    if (subEl) subEl.textContent = '正在同步当前会话状态';
  }
  try {
    const convId = readActiveConversationId();
    const wsPath = await readActiveWorkspacePath({
      timeoutMs: state.bootstrap ? 100 : WORKSPACE_URI_TIMEOUT_MS,
    });
    state.conversationId = convId;
    if (wsPath) state.workspacePath = wsPath;
    const data = await postApi('/api/bootstrap', {
      conversationId: convId,
      workspacePath: state.workspacePath,
    });
    applyBootstrapData(data, { preservePairDraft: true });
  } catch (err) {
    const message = err?.message || '同步当前会话状态失败';
    state.bootstrapError = message;
    renderBootstrapError();
    if (!silent) showToast(message, true);
  } finally {
    state.syncing = false;
    if (state.pendingResync) {
      state.pendingResync = false;
      if (isPaneVisible()) void fetchBootstrap({ silent: true });
    }
  }
}

function isPaneVisible() {
  return !document.hidden && window.innerWidth > 0 && window.innerHeight > 0;
}

async function applyStudioIntent(intent) {
  if (!intent || typeof intent !== 'object') return;
  const tab = typeof intent.tab === 'string' ? intent.tab.trim() : '';
  const action = typeof intent.action === 'string' ? intent.action.trim() : '';

  if (tab === 'library') {
    const kind = intent.kind === 'user' ? 'user' : 'character';
    if (action === 'new' || action === 'ai-new') {
      state.libKind = kind;
      switchTab('library');
      startNewCardEditor(kind, { aiFirst: true });
      return;
    }
    if (action === 'edit') {
      state.libKind = kind;
      switchTab('library');
      const targetId = typeof intent.id === 'string' ? intent.id.trim() : '';
      const cards = getCardsByKind(kind);
      const found = targetId ? cards.find((c) => c.id === targetId) : null;
      if (found) {
        loadCardIntoEditor(kind, found);
        $('field-card-body')?.focus();
      } else if (targetId) {
        try {
          const res = await postApi('/api/cards/get', { kind, id: targetId });
          if (res?.card) {
            loadCardIntoEditor(kind, res.card);
            $('field-card-body')?.focus();
          } else {
            renderLibraryList();
          }
        } catch {
          renderLibraryList();
        }
      } else {
        renderLibraryList();
      }
      return;
    }
    if (intent.kind === 'character' || intent.kind === 'user') {
      state.libKind = intent.kind;
    }
    switchTab('library');
    renderLibraryList();
    return;
  }

  if (tab === 'journal') {
    if (intent.subview === 'journal' || intent.subview === 'core' || intent.subview === 'shared') {
      state.journal.subview = intent.subview;
    }
    switchTab('journal');
    renderJournalTab();
    return;
  }

  if (tab === 'settings') {
    switchTab('settings');
    return;
  }

  if (tab === 'stage') {
    switchTab('stage');
  }
}

async function consumePendingIntent() {
  if (state.consumingIntent) return null;
  state.consumingIntent = true;
  try {
    const res = await postApi('/api/intent/consume', {});
    if (res?.intent && typeof res.intent === 'object') {
      await applyStudioIntent(res.intent);
      return res.intent;
    }
    return null;
  } catch {
    return null;
  } finally {
    state.consumingIntent = false;
  }
}

async function checkConversationSync() {
  if (!isPaneVisible()) return;
  if (!state.bootstrap) {
    await fetchBootstrap({ silent: true });
    return;
  }
  const currentConv = readActiveConversationId();
  const currentWs = await readActiveWorkspacePath({
    timeoutMs: state.workspaceReady ? 100 : 0,
  });
  if (currentConv !== state.conversationId || (currentWs && currentWs !== state.workspacePath)) {
    state.conversationId = currentConv;
    if (currentWs) state.workspacePath = currentWs;
    if (currentConv && state.scope !== 'conversation') {
      state.scope = 'conversation';
    }
    await fetchBootstrap({ silent: true });
    return;
  }
  await consumePendingIntent();
}

function startContextSyncLoop() {
  if (state.syncTimer) return;
  if (typeof window.sidecar?.onWorkspaceChange === 'function') {
    window.sidecar.onWorkspaceChange((uris) => {
      applyWorkspaceUris(uris, { refreshIfChanged: Boolean(state.bootstrap) });
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (isPaneVisible()) void checkConversationSync();
  });
  window.addEventListener('focus', () => {
    if (isPaneVisible()) void checkConversationSync();
  });
  window.addEventListener('resize', () => {
    if (isPaneVisible()) void checkConversationSync();
  });

  state.syncTimer = setInterval(() => {
    if (!isPaneVisible()) return;
    void checkConversationSync();
  }, POLL_INTERVAL_MS);
}

// ---------------- Rendering: Sticky Header Console ----------------
function renderHeader() {
  const data = state.bootstrap;
  if (!data) return;
  const resolved = data.resolved || {};
  const paused = Boolean(resolved.paused);
  const charCard = resolved.character || null;
  const userCard = resolved.user || null;

  // Dual avatar / monogram
  const avatarHost = $('header-avatars');
  const pausedCls = paused ? 'is-paused' : '';
  if (charCard && userCard) {
    avatarHost.innerHTML =
      renderAvatarCircleHtml(charCard, '角', pausedCls) +
      renderAvatarCircleHtml(userCard, '我', pausedCls);
  } else if (charCard) {
    avatarHost.innerHTML = renderAvatarCircleHtml(charCard, '角', pausedCls);
  } else if (userCard) {
    avatarHost.innerHTML = renderAvatarCircleHtml(userCard, '我', pausedCls);
  } else {
    avatarHost.innerHTML = renderAvatarCircleHtml(null, '✦', '');
  }

  // Title + source pill + live delivery pill
  const names = [charCard?.name, userCard?.name].filter(Boolean);
  const pairLabel = names.length > 0 ? names.join(' × ') : '原版 AGY';
  $('header-pair-name').textContent = paused ? `已暂停（${pairLabel}）` : pairLabel;

  const sourcePill = $('header-source-pill');
  if (paused) {
    sourcePill.textContent = '已暂停';
    sourcePill.classList.add('is-paused');
  } else {
    sourcePill.textContent = SOURCE_LABELS[resolved.source] || '原版';
    sourcePill.classList.remove('is-paused');
  }

  const ds = data.deliveryStatus || {
    state: resolved.active ? 'pending_inject' : 'inactive',
    tone: resolved.active ? 'pending' : 'muted',
    label: resolved.active ? '待注入 · 下条消息生效' : '原版 · 零注入',
    detail: '',
  };
  const deliveryPill = $('header-delivery-pill');
  if (deliveryPill) {
    deliveryPill.textContent = ds.label || '原版 · 零注入';
    deliveryPill.dataset.tone = ds.tone || 'muted';
    deliveryPill.title = ds.detail || ds.label || '';
  }

  // Subline
  const subParts = [];
  if (resolved.active) {
    subParts.push(resolved.mode === 'immersive' ? '沉浸扮演模式' : '伴生工作模式');
  } else if (paused) {
    subParts.push('暂停中（OOC），下条消息将回归原版');
  } else {
    subParts.push('零注入原生模式');
  }
  if (state.conversationId) {
    subParts.push(`会话 ${state.conversationId.slice(0, 8)}`);
  } else {
    subParts.push('未绑定具体对话');
  }
  $('header-subline').textContent = subParts.join(' · ');

  // Live token gauge pill
  const tokens = Number(data.estimatedTokens || 0);
  const chars = Number(data.charCount || 0);
  const level = data.tokenLevel || 'green';
  const dot = $('header-token-dot');
  dot.dataset.level = level;
  $('header-token-text').textContent = `${tokens} tok`;
  $('btn-open-preview').title = `完整灵魂包约 ${tokens} tokens（${chars} 字 · ${BUDGET_LABELS[level] || '清爽'}）— 点击预览`;

  // Quick mode buttons
  const hasChar = Boolean(charCard);
  const btnComp = $('btn-mode-companion');
  const btnImm = $('btn-mode-immersive');
  btnComp.disabled = !hasChar;
  btnImm.disabled = !hasChar;
  btnComp.classList.toggle('is-active', hasChar && resolved.mode !== 'immersive');
  btnImm.classList.toggle('is-active', hasChar && resolved.mode === 'immersive');

  // Pause & Reanchor buttons
  const hasConv = Boolean(state.conversationId);
  const btnPause = $('btn-toggle-pause');
  btnPause.disabled = !hasConv;
  btnPause.classList.toggle('is-active-warn', paused);
  $('pause-btn-label').textContent = paused ? '▶ 恢复' : '⏸ 暂停';

  const btnReanchor = $('btn-reanchor');
  btnReanchor.disabled = !hasConv || !resolved.active;

  // Warnings
  const warnings = Array.isArray(resolved.warnings) ? [...resolved.warnings] : [];
  if (ds.state === 'drop_detected' && ds.detail) {
    warnings.push({ message: ds.detail });
  }
  const warnEl = $('warning-strip');
  if (warnings.length > 0) {
    warnEl.hidden = false;
    warnEl.textContent = warnings.map((w) => w.message).join('；');
  } else {
    warnEl.hidden = true;
    warnEl.textContent = '';
  }

  // Phase 2 reflection indicator dot on 记忆手账 tab
  const dotEl = $('journal-tab-dot');
  if (dotEl) {
    dotEl.hidden = !state.journal.pendingReflection;
  }
}

// ---------------- Rendering: Stage Tab ----------------
function getCardsByKind(kind) {
  const cards = state.bootstrap?.cards;
  if (!cards) return [];
  return kind === 'character' ? cards.characters || [] : cards.users || [];
}

function getScopeEntry(scope) {
  const bindings = state.bootstrap?.bindings;
  if (!bindings) return {};
  if (scope === 'global') return bindings.global || {};
  if (scope === 'workspace') {
    return (state.workspacePath && bindings.workspaces?.[state.workspacePath]) || {};
  }
  return (state.conversationId && bindings.conversations?.[state.conversationId]) || {};
}

function getSelectedFieldValue(scope, key) {
  const entry = getScopeEntry(scope);
  if (scope === 'global') {
    return entry[key] ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(entry, key) && entry[key] !== undefined) {
    return entry[key];
  }
  return INHERIT_SENTINEL;
}

function getParentPreviewName(scope, kind) {
  const key = kind === 'character' ? 'characterId' : 'userId';
  const bindings = state.bootstrap?.bindings;
  if (!bindings) return '无卡原版';

  let id = null;
  if (scope === 'conversation') {
    const ws = state.workspacePath ? bindings.workspaces?.[state.workspacePath] : null;
    if (ws && Object.prototype.hasOwnProperty.call(ws, key) && ws[key] !== undefined) {
      id = ws[key];
    } else {
      id = bindings.global?.[key] ?? null;
    }
  } else if (scope === 'workspace') {
    id = bindings.global?.[key] ?? null;
  }

  if (!id) return '无卡原版';
  const card = getCardsByKind(kind).find((c) => c.id === id);
  return card ? card.name : id;
}

function renderFavoritesBar() {
  const host = $('favorites-bar');
  const favorites = state.bootstrap?.favorites || [];
  const resolved = state.bootstrap?.resolved || {};

  $('btn-start-add-favorite').disabled = favorites.length >= MAX_FAVORITES;

  if (favorites.length === 0) {
    host.innerHTML = `<div class="fav-empty">暂无常用搭配。选好心仪组合后点击「⭐ 收藏当前」即可一键切换。</div>`;
    return;
  }

  host.innerHTML = favorites
    .map((fav) => {
      const isCurrent =
        (fav.characterId || null) === (resolved.characterId || null) &&
        (fav.userId || null) === (resolved.userId || null) &&
        (!fav.mode || fav.mode === resolved.mode);
      const modeTag =
        fav.mode === 'immersive' ? '沉浸' : fav.mode === 'companion' ? '伴生' : '';
      return `
        <div class="fav-pill ${isCurrent ? 'is-current' : ''}">
          <button type="button" class="fav-apply-btn" data-fav-apply="${escapeHtml(fav.id)}" title="应用搭配：${escapeHtml(fav.label)}">
            <span>${escapeHtml(fav.label)}</span>
            ${modeTag ? `<span class="fav-mode-tag">${modeTag}</span>` : ''}
          </button>
          <button type="button" class="fav-del-btn" data-fav-delete="${escapeHtml(fav.id)}" aria-label="移除收藏 ${escapeHtml(fav.label)}" title="移除收藏">×</button>
        </div>
      `;
    })
    .join('');
}

function renderStageGrid(kind, containerId) {
  const container = $(containerId);
  const key = kind === 'character' ? 'characterId' : 'userId';
  const selectedVal = getSelectedFieldValue(state.scope, key);
  const cards = getCardsByKind(kind);
  const tiles = [];

  if (state.scope !== 'global') {
    const parentName = getParentPreviewName(state.scope, kind);
    const isSel = selectedVal === INHERIT_SENTINEL;
    tiles.push(`
      <button type="button" class="persona-tile is-special ${isSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="${INHERIT_SENTINEL}">
        ${isSel ? '<span class="tile-check">✓</span>' : ''}
        <div class="tile-head">
          <span class="avatar-circle is-vanilla">↳</span>
          <div class="tile-title-col">
            <div class="tile-name">继承上级</div>
          </div>
        </div>
        <div class="tile-tagline">当前继承：${escapeHtml(parentName)}</div>
      </button>
    `);
  }

  const isNoneSel = selectedVal === null;
  tiles.push(`
    <button type="button" class="persona-tile is-special ${isNoneSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="__none__">
      ${isNoneSel ? '<span class="tile-check">✓</span>' : ''}
      <div class="tile-head">
        <span class="avatar-circle is-vanilla">∅</span>
        <div class="tile-title-col">
          <div class="tile-name">无卡原版</div>
        </div>
      </div>
      <div class="tile-tagline">${kind === 'character' ? '不使用模型人格扮演' : '不附带用户画像'}</div>
    </button>
  `);

  for (const card of cards) {
    const isSel = selectedVal === card.id;
    const modePill =
      kind === 'character'
        ? `<span class="mini-pill">${card.defaultMode === 'immersive' ? '沉浸' : '伴生'}</span>`
        : '';
    tiles.push(`
      <button type="button" class="persona-tile ${isSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="${escapeHtml(card.id)}">
        ${isSel ? '<span class="tile-check">✓</span>' : ''}
        <div class="tile-head">
          ${renderAvatarCircleHtml(card, kind === 'character' ? '角' : '我')}
          <div class="tile-title-col">
            <div class="tile-name">${escapeHtml(card.name)}</div>
            ${modePill ? `<div class="tile-badge-row">${modePill}</div>` : ''}
          </div>
        </div>
        <div class="tile-tagline">${escapeHtml(card.tagline || '纯自由 Markdown 人格卡')}</div>
      </button>
    `);
  }

  container.innerHTML = tiles.join('');
}

function renderStageTab() {
  if (!state.bootstrap) return;
  renderFavoritesBar();

  // Scope selector state
  const scopeButtons = document.querySelectorAll('#scope-selector .seg-btn');
  for (const btn of scopeButtons) {
    const s = btn.dataset.scope;
    btn.classList.toggle('is-active', s === state.scope);
    if (s === 'conversation') btn.disabled = !state.conversationId;
    if (s === 'workspace') btn.disabled = !state.workspacePath;
  }

  const hintEl = $('scope-context-hint');
  const captionEl = $('scope-caption');
  if (state.scope === 'conversation') {
    hintEl.textContent = state.conversationId ? `ID: ${state.conversationId.slice(0, 12)}` : '未检测对话';
    captionEl.textContent = '仅作用于当前对话，可单独覆盖项目或全局设置。';
  } else if (state.scope === 'workspace') {
    hintEl.textContent = shortPathName(state.workspacePath) || '未检测项目';
    captionEl.textContent = '作用于当前工作区项目内的所有对话（未单独覆盖的对话将自动继承）。';
  } else {
    hintEl.textContent = '所有项目默认';
    captionEl.textContent = '全局默认灵魂组合；子代理默认受防误染保护隔离。';
  }

  // Scope status hints
  const charVal = getSelectedFieldValue(state.scope, 'characterId');
  const userVal = getSelectedFieldValue(state.scope, 'userId');
  $('char-scope-status').textContent =
    charVal === INHERIT_SENTINEL ? '继承上级' : charVal === null ? '无卡' : '已指定';
  $('user-scope-status').textContent =
    userVal === INHERIT_SENTINEL ? '继承上级' : userVal === null ? '无卡' : '已指定';

  renderStageGrid('character', 'stage-character-grid');
  renderStageGrid('user', 'stage-user-grid');

  // Pair relationship notes section
  const resolved = state.bootstrap.resolved || {};
  const hasPair = Boolean(resolved.character && resolved.user);
  $('pair-empty-hint').hidden = hasPair;
  $('pair-editor-active').hidden = !hasPair;
  if (hasPair) {
    const label = `${resolved.character.name} × ${resolved.user.name}`;
    $('pair-summary-badge').textContent = state.pairDraft.trim() ? '已写备注' : '空白';
    $('pair-active-label').textContent = label;
    const input = $('pair-body-input');
    if (document.activeElement !== input && input.value !== state.pairDraft) {
      input.value = state.pairDraft;
    }
    $('pair-save-status').textContent = state.pairDirty
      ? '有未保存更改'
      : state.bootstrap.pair?.updatedAt
        ? '已保存'
        : '尚未创建关系备注';
  } else {
    $('pair-summary-badge').textContent = '需选双卡';
  }
}

// ---------------- Rendering: Library Tab ----------------
function renderLibraryList() {
  const kindBtns = document.querySelectorAll('[data-lib-kind]');
  for (const btn of kindBtns) {
    btn.classList.toggle('is-active', btn.dataset.libKind === state.libKind);
  }

  const listEl = $('lib-card-list');
  const cards = getCardsByKind(state.libKind);
  const q = state.libSearch.trim().toLowerCase();
  const filtered = q
    ? cards.filter((c) => {
        const hay = `${c.name} ${c.id} ${c.tagline} ${(c.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
    : cards;

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="fav-empty">${q ? '没有匹配的卡片。' : '还没有此类卡片，点击「+ 新建」开始创作。'}</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((card) => {
      const isSelected = !state.editor.isNew && state.editor.kind === state.libKind && state.editor.id === card.id;
      const modePill =
        state.libKind === 'character'
          ? `<span class="mini-pill">${card.defaultMode === 'immersive' ? '沉浸' : '伴生'}</span>`
          : '';
      return `
        <button type="button" class="lib-item ${isSelected ? 'is-selected' : ''}" data-lib-select="${escapeHtml(card.id)}">
          ${renderAvatarCircleHtml(card, state.libKind === 'character' ? '角' : '我')}
          <div class="lib-item-main">
            <div class="lib-item-title">
              <span>${escapeHtml(card.name)}</span>
              ${modePill}
            </div>
            <div class="lib-item-sub">${escapeHtml(card.tagline || card.id)}</div>
          </div>
        </button>
      `;
    })
    .join('');
}

function renderAiGenPanel() {
  const ai = state.aiGen;
  const cardEl = $('ai-gen-card');
  const toggleBar = $('manual-editor-toggle-bar');
  const manualBody = $('manual-editor-body');
  if (!cardEl || !manualBody) return;

  cardEl.hidden = !ai.open;
  $('ai-gen-kind-label').textContent = state.editor.kind === 'character' ? '模型人格卡' : '用户人格卡';
  const promptInput = $('ai-gen-prompt');
  if (document.activeElement !== promptInput && promptInput.value !== ai.prompt) {
    promptInput.value = ai.prompt;
  }

  const hasRef = Boolean(ai.refFilePath);
  $('ai-ref-preview-wrap').hidden = !hasRef;
  if (hasRef) {
    $('ai-ref-preview-img').src = ai.refUrl;
    $('ai-ref-filename').textContent = ai.refFileName || 'reference';
  }
  $('btn-ai-gen-submit').disabled = ai.sending;
  $('btn-ai-gen-submit').textContent = ai.sending ? '发送中…' : '✨ 发给 Gemini 生成';
  $('ai-gen-status').textContent = ai.statusText || '直接说出你的想法或上传图片，无需手填繁琐表单';

  if (toggleBar) {
    toggleBar.hidden = !ai.open;
  }
  const expanded = !ai.open || ai.manualExpanded;
  manualBody.hidden = !expanded;
  if ($('btn-toggle-manual-editor')) {
    $('btn-toggle-manual-editor').textContent = expanded
      ? '收起手动表单 ▴'
      : '手动填写表单 / 原始 .md ▾';
  }
}

function loadCardIntoEditor(kind, card) {
  state.aiGen.open = false;
  state.aiGen.manualExpanded = true;
  state.editor = {
    kind,
    id: card.id,
    isNew: false,
    rawMode: false,
    name: card.name || '',
    tagline: card.tagline || '',
    defaultMode: card.defaultMode === 'immersive' ? 'immersive' : 'companion',
    anchor: card.anchor || '',
    tagsText: Array.isArray(card.tags) ? card.tags.join(', ') : '',
    avatar: card.avatar || '',
    avatarUrl: card.avatarUrl || '',
    updatedAt: card.updatedAt || '',
    body: card.body || '',
    rawMarkdown: card.rawMarkdown || '',
    dirty: false,
    confirmDelete: false,
  };
  renderEditorForm();
  renderLibraryList();
}

function startNewCardEditor(kind, { aiFirst = true } = {}) {
  state.aiGen.open = true;
  state.aiGen.manualExpanded = !aiFirst;
  state.aiGen.prompt = '';
  state.aiGen.refFilePath = '';
  state.aiGen.refFileName = '';
  state.aiGen.refUrl = '';
  state.aiGen.sending = false;
  state.aiGen.statusText = '直接说出你的想法或上传图片，无需手填繁琐表单';
  state.editor = {
    kind,
    id: '',
    isNew: true,
    rawMode: false,
    name: '',
    tagline: '',
    defaultMode: 'companion',
    anchor: '',
    tagsText: '',
    avatar: '',
    avatarUrl: '',
    updatedAt: '',
    body: '',
    rawMarkdown: '',
    dirty: false,
    confirmDelete: false,
  };
  renderEditorForm();
  renderLibraryList();
  if (aiFirst) {
    $('ai-gen-prompt')?.focus();
  } else {
    $('field-card-name')?.focus();
  }
}

function updateEditorMetrics() {
  const ed = state.editor;
  const body = ed.body || '';
  const tokens = estimateTokensClient(body);
  $('editor-body-metric').textContent = `${body.length} 字 · ~${tokens} tok`;
  $('editor-raw-metric').textContent = `${(ed.rawMarkdown || '').length} 字`;
  $('btn-insert-skeleton').hidden = Boolean(body.trim());
  $('editor-dirty-dot').hidden = !ed.dirty;
  $('editor-save-status').textContent = ed.dirty
    ? '有未保存更改（Ctrl/Cmd + S 保存）'
    : ed.isNew
      ? '填写后点击「保存卡片」创建'
      : '已同步到本地 .md 文件';
}

function renderEditorForm() {
  const ed = state.editor;
  const isChar = ed.kind === 'character';

  $('editor-kind-tag').textContent = isChar ? '模型人格卡' : '用户人格卡';
  $('editor-id-label').textContent = ed.isNew ? '新建（保存自动生成 ID）' : ed.id;

  // Buttons state
  const rawBtn = $('btn-editor-raw-toggle');
  rawBtn.classList.toggle('is-active', ed.rawMode);
  rawBtn.disabled = ed.isNew;
  $('btn-editor-ai-refine').disabled = ed.isNew;
  $('btn-editor-clone').disabled = ed.isNew;
  $('btn-editor-delete').disabled = ed.isNew;
  renderAiGenPanel();

  // Inline delete confirm
  const confirmEl = $('editor-delete-confirm');
  confirmEl.hidden = !ed.confirmDelete || ed.isNew;
  $('editor-delete-confirm-text').textContent = `确认永久删除「${ed.name || ed.id}」并清理相关绑定？`;

  // Structured vs Raw toggle
  $('editor-structured-view').hidden = ed.rawMode;
  $('editor-raw-view').hidden = !ed.rawMode;

  // Avatar preview
  const previewCard = ed.name || ed.avatar ? { id: ed.id || ed.name, name: ed.name || '新', avatarUrl: ed.avatarUrl, updatedAt: ed.updatedAt } : null;
  $('editor-avatar-preview').innerHTML = renderAvatarCircleHtml(previewCard, isChar ? '角' : '我');
  $('btn-clear-avatar').hidden = !ed.avatar;
  const uploadInput = $('input-avatar-file');
  uploadInput.disabled = ed.isNew;
  $('label-avatar-upload').classList.toggle('is-disabled', ed.isNew);
  $('avatar-upload-hint').textContent = ed.isNew
    ? '请先保存卡片，再上传本地头像（≤ 2MB）'
    : '支持 PNG / JPG / WebP / 无脚本 SVG（≤ 2MB）';

  // Character-only fields
  $('field-default-mode-wrap').hidden = !isChar;
  $('field-anchor-wrap').hidden = !isChar;

  // Field values
  $('field-card-name').value = ed.name;
  $('field-card-tagline').value = ed.tagline;
  $('field-card-default-mode').value = ed.defaultMode;
  $('field-card-anchor').value = ed.anchor;
  $('field-card-tags').value = ed.tagsText;
  $('field-card-body').value = ed.body;
  $('field-card-raw').value = ed.rawMarkdown;

  updateEditorMetrics();
}

// ---------------- Rendering: Journal Tab (Phase 2) ----------------
function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseTagsCsv(raw) {
  return String(raw || '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function getCardName(kind, id) {
  if (!id) return '';
  const found = getCardsByKind(kind).find((c) => c.id === id);
  return found ? found.name : id;
}

function applyMemoryResponse(res, { preserveDrafts = false } = {}) {
  const j = state.journal;
  if (res.bundle) {
    j.bundle = res.bundle;
    if (!preserveDrafts || !j.sharedDirty) {
      j.sharedDraft = res.bundle.shared?.content || '';
      j.sharedDirty = false;
    }
    if (!preserveDrafts || !j.coreDirty) {
      j.coreDraft = res.bundle.core?.content || '';
      j.coreDirty = false;
    }
  }
  if (typeof res.pendingReflection === 'boolean') {
    j.pendingReflection = res.pendingReflection;
    if (state.bootstrap?.memorySummary) {
      state.bootstrap.memorySummary.pendingReflection = res.pendingReflection;
    }
  }
  if (res.previewMeta && state.bootstrap) {
    state.bootstrap.charCount = res.previewMeta.charCount;
    state.bootstrap.estimatedTokens = res.previewMeta.estimatedTokens;
    state.bootstrap.tokenLevel = res.previewMeta.tokenLevel;
  }
  renderHeader();
  renderJournalTab();
}

async function fetchMemoryBundle({ silent = false, preserveDrafts = true } = {}) {
  const j = state.journal;
  if (j.loading) return;
  j.loading = true;
  try {
    const res = await postApi('/api/memory/get', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId || null,
      userId: j.userId || null,
    });
    applyMemoryResponse(res, { preserveDrafts });
  } catch (err) {
    if (!silent) showToast(err.message || '读取记忆手账失败', true);
  } finally {
    j.loading = false;
  }
}

function renderJournalSelectors() {
  const j = state.journal;
  const chars = getCardsByKind('character');
  const users = getCardsByKind('user');
  const resolved = state.bootstrap?.resolved || {};

  const charSel = $('mem-select-char');
  const userSel = $('mem-select-user');
  if (!charSel || !userSel) return;

  const charOptions = [
    `<option value="">（未选角色）</option>`,
    ...chars.map(
      (c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`,
    ),
  ];
  const userOptions = [
    `<option value="">（未选用户）</option>`,
    ...users.map(
      (u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`,
    ),
  ];

  charSel.innerHTML = charOptions.join('');
  userSel.innerHTML = userOptions.join('');
  charSel.value = j.characterId || '';
  userSel.value = j.userId || '';

  const activeDiffers =
    (j.characterId || '') !== (resolved.characterId || '') ||
    (j.userId || '') !== (resolved.userId || '');
  $('btn-mem-follow-active').hidden = !j.manualTarget || !activeDiffers;
}

function renderJournalEntries() {
  const j = state.journal;
  const entries = Array.isArray(j.bundle?.journal) ? j.bundle.journal : [];

  // Build unique tags for filter pills
  const tagSet = new Set();
  for (const entry of entries) {
    if (Array.isArray(entry.tags)) {
      for (const tg of entry.tags) {
        if (tg) tagSet.add(tg);
      }
    }
  }
  const allTags = [...tagSet].sort((a, b) => a.localeCompare(b));
  if (j.tagFilter !== 'all' && j.tagFilter !== '__pinned__' && !tagSet.has(j.tagFilter)) {
    j.tagFilter = 'all';
  }

  const pinnedCount = entries.filter((e) => e.pinned).length;
  $('mem-journal-count-label').textContent = `共 ${entries.length} 条日记${pinnedCount > 0 ? ` · 📌 ${pinnedCount} 条置顶` : ''}`;

  const tagBar = $('journal-tag-bar');
  const filterPills = [
    `<button type="button" class="tag-filter-pill ${j.tagFilter === 'all' ? 'is-active' : ''}" data-journal-tag="all">全部 (${entries.length})</button>`,
    `<button type="button" class="tag-filter-pill ${j.tagFilter === '__pinned__' ? 'is-active' : ''}" data-journal-tag="__pinned__">📌 置顶 (${pinnedCount})</button>`,
    ...allTags.map(
      (tg) =>
        `<button type="button" class="tag-filter-pill ${j.tagFilter === tg ? 'is-active' : ''}" data-journal-tag="${escapeHtml(tg)}">#${escapeHtml(tg)}</button>`,
    ),
  ];
  tagBar.innerHTML = filterPills.join('');

  const filtered = entries.filter((entry) => {
    if (j.tagFilter === 'all') return true;
    if (j.tagFilter === '__pinned__') return Boolean(entry.pinned);
    return Array.isArray(entry.tags) && entry.tags.includes(j.tagFilter);
  });

  const listEl = $('journal-entry-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="fav-empty">${
      entries.length === 0
        ? '这本第一人称日记还是空白的。可以在对话里说「写进你的日记」，或点右上角「+ 写一条日记」。'
        : '当前筛选条件下没有匹配的日记条目。'
    }</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((entry) => {
      const safeId = escapeHtml(entry.id);
      const isEditing = j.editingId === entry.id;
      const isConfirmDel = j.confirmDeleteId === entry.id;
      const tagsHtml = Array.isArray(entry.tags) && entry.tags.length > 0
        ? `<div class="journal-tags-row">${entry.tags
            .map((tg) => `<span class="mini-pill">#${escapeHtml(tg)}</span>`)
            .join('')}</div>`
        : '';

      if (isEditing) {
        const tagsStr = Array.isArray(entry.tags) ? entry.tags.join(', ') : '';
        return `
          <article class="journal-card ${entry.pinned ? 'is-pinned' : ''}" data-journal-card="${safeId}">
            <div class="editor-mini-bar">
              <span class="mini-label">编辑日记 · ${safeId}</span>
            </div>
            <textarea class="md-textarea md-textarea-sm" data-edit-content="${safeId}" rows="4">${escapeHtml(entry.content)}</textarea>
            <div class="journal-meta-grid">
              <label class="form-field">
                <span class="field-label">日期</span>
                <input type="date" class="input-control" data-edit-date="${safeId}" value="${escapeHtml(entry.date || todayIsoDate())}" />
              </label>
              <label class="form-field">
                <span class="field-label">标签</span>
                <input type="text" class="input-control" data-edit-tags="${safeId}" value="${escapeHtml(tagsStr)}" placeholder="逗号分隔" />
              </label>
            </div>
            <div class="editor-footer">
              <label class="inline-check">
                <input type="checkbox" data-edit-pinned="${safeId}" ${entry.pinned ? 'checked' : ''} />
                <span>📌 置顶</span>
              </label>
              <div class="inline-confirm-actions">
                <button type="button" class="btn-ghost btn-xs" data-journal-edit-cancel="${safeId}">取消</button>
                <button type="button" class="btn-primary btn-xs" data-journal-edit-save="${safeId}">保存</button>
              </div>
            </div>
          </article>
        `;
      }

      const confirmHtml = isConfirmDel
        ? `
          <div class="inline-confirm">
            <span class="inline-confirm-text">确认删除这条日记？</span>
            <div class="inline-confirm-actions">
              <button type="button" class="btn-danger btn-xs" data-journal-del-confirm="${safeId}">确认删除</button>
              <button type="button" class="btn-ghost btn-xs" data-journal-del-cancel="${safeId}">取消</button>
            </div>
          </div>
        `
        : '';

      return `
        <article class="journal-card ${entry.pinned ? 'is-pinned' : ''}" data-journal-card="${safeId}">
          <div class="journal-card-head">
            <div class="journal-card-meta">
              ${entry.pinned ? '<span class="journal-pin-badge">📌 置顶</span>' : ''}
              <span class="journal-date">${escapeHtml(entry.date || '')}</span>
            </div>
            <div class="journal-card-actions">
              <button type="button" class="btn-ghost btn-xs" data-journal-pin="${safeId}" title="${entry.pinned ? '取消置顶' : '置顶该条目'}">
                ${entry.pinned ? '取消置顶' : '📌 置顶'}
              </button>
              <button type="button" class="btn-ghost btn-xs" data-journal-edit="${safeId}">编辑</button>
              <button type="button" class="btn-ghost btn-xs btn-danger-text" data-journal-del="${safeId}">删除</button>
            </div>
          </div>
          ${confirmHtml}
          <p class="journal-card-body">${escapeHtml(entry.content)}</p>
          ${tagsHtml}
        </article>
      `;
    })
    .join('');
}

function updateMemoryTextMetrics() {
  const j = state.journal;
  const sharedLen = (j.sharedDraft || '').length;
  const coreLen = (j.coreDraft || '').length;
  $('mem-shared-metric').textContent = `${sharedLen} 字 · ~${estimateTokensClient(j.sharedDraft)} tok`;
  $('mem-core-metric').textContent = `${coreLen} 字 · ~${estimateTokensClient(j.coreDraft)} tok`;
  $('mem-shared-status').textContent = j.sharedDirty
    ? '有未保存更改（Ctrl/Cmd + S 保存）'
    : '所有角色共享同一份用户基础事实';
  $('mem-core-status').textContent = j.coreDirty
    ? '有未保存更改（Ctrl/Cmd + S 保存）'
    : '按角色 × 用户严格隔离保存';
}

function renderJournalTab() {
  if (!state.bootstrap) return;
  const j = state.journal;

  // Reflection banner
  $('journal-reflection-banner').hidden = !j.pendingReflection;

  // Target pair selectors
  renderJournalSelectors();

  // Stats line
  const stats = j.bundle?.stats;
  const memEnabled = state.bootstrap.settings?.memoryEnabled !== false;
  if (!memEnabled) {
    $('mem-stats-line').textContent = '灵魂记忆注入当前在「设置」中已关闭（仍可在此编辑手账）';
  } else if (stats) {
    $('mem-stats-line').textContent = `基础事实 ${stats.sharedChars} 字 · 核心印象 ${stats.coreChars} 字 · 日记 ${stats.journalCount} 条（置顶 ${stats.pinnedCount}）`;
  } else {
    $('mem-stats-line').textContent = '选择角色或用户查看对应记忆档案';
  }

  // Subview pills & panels
  document.querySelectorAll('#journal-subview-bar [data-mem-subview]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.memSubview === j.subview);
  });
  $('mem-view-journal').hidden = j.subview !== 'journal';
  $('mem-view-core').hidden = j.subview !== 'core';
  $('mem-view-shared').hidden = j.subview !== 'shared';

  const hasPair = Boolean(j.characterId && j.userId);
  const hasUser = Boolean(j.userId);
  const charName = getCardName('character', j.characterId);
  const userName = getCardName('user', j.userId);

  // Journal subview
  $('mem-journal-empty-pair').hidden = hasPair;
  $('mem-journal-active').hidden = !hasPair;
  $('journal-add-form').hidden = !j.showAddForm || !hasPair;
  if (hasPair) {
    renderJournalEntries();
  }

  // Core subview
  $('mem-core-empty-pair').hidden = hasPair;
  $('mem-core-active').hidden = !hasPair;
  if (hasPair) {
    $('mem-core-pair-label').textContent = `${charName} 对 ${userName} 的核心印象（建议 ≤ 1000 字）`;
    const coreInput = $('mem-core-input');
    if (document.activeElement !== coreInput && coreInput.value !== j.coreDraft) {
      coreInput.value = j.coreDraft;
    }
  }

  // Shared subview
  $('mem-shared-empty-user').hidden = hasUser;
  $('mem-shared-active').hidden = !hasUser;
  if (hasUser) {
    $('mem-shared-user-label').textContent = `${userName} 的跨角色共享基础事实（建议 ≤ 800 字）`;
    const sharedInput = $('mem-shared-input');
    if (document.activeElement !== sharedInput && sharedInput.value !== j.sharedDraft) {
      sharedInput.value = j.sharedDraft;
    }
  }

  updateMemoryTextMetrics();
}

// ---------------- Rendering: Settings Tab ----------------
function renderPillStatus() {
  const settings = state.bootstrap?.settings;
  const pillEnabled = settings?.composerPillEnabled !== false;
  const status = state.bootstrap?.pillStatus || {
    enabled: pillEnabled,
    state: pillEnabled ? 'standby' : 'disabled',
    cdpPort: null,
    targetCount: 0,
    connectedClients: 0,
    lastError: '',
  };

  const toggleEl = $('setting-composer-pill');
  if (toggleEl) toggleEl.checked = pillEnabled;

  const badgeEl = $('pill-status-badge');
  const detailEl = $('pill-status-detail');
  const reattachBtn = $('btn-pill-reattach');

  const rawState = !pillEnabled || status.enabled === false ? 'disabled' : status.state || 'standby';
  let badgeText = '待机（未检测到 CDP）';
  let detailText = '';

  if (rawState === 'active') {
    badgeText = status.cdpPort ? `已挂载（端口 ${status.cdpPort}）` : '已挂载';
    if (status.targetCount > 0) {
      detailText = `已连接 ${status.targetCount} 个宿主窗口`;
    }
  } else if (rawState === 'disabled') {
    badgeText = '已关闭';
  } else if (rawState === 'error') {
    badgeText = '异常';
    detailText = status.lastError ? String(status.lastError) : 'CDP 连接异常，可点击重新连接';
  } else {
    badgeText = '待机（未检测到 CDP）';
    if (status.lastError) {
      detailText = String(status.lastError);
    }
  }

  if (badgeEl) {
    badgeEl.dataset.state = rawState;
    badgeEl.textContent = badgeText;
    badgeEl.title = detailText || badgeText;
  }
  if (detailEl) {
    detailEl.textContent = detailText;
    detailEl.hidden = !detailText;
  }
  if (reattachBtn) {
    reattachBtn.disabled = !pillEnabled || state.pillReattaching;
    reattachBtn.textContent = state.pillReattaching ? '连接中…' : '重新连接';
  }
}

async function refreshPillStatus({ action = 'status', silent = true } = {}) {
  if (action === 'reattach') {
    if (state.pillReattaching) return;
    state.pillReattaching = true;
    renderPillStatus();
  }
  try {
    const res = await postApi('/api/pill/status', { action });
    if (state.bootstrap && res?.pillStatus) {
      state.bootstrap.pillStatus = res.pillStatus;
    }
    renderPillStatus();
    if (!silent) {
      const st = res?.pillStatus;
      if (st?.state === 'active') {
        showToast(st.cdpPort ? `已重新挂载状态栏胶囊（端口 ${st.cdpPort}）` : '已重新挂载状态栏胶囊');
      } else if (st?.state === 'disabled') {
        showToast('对话框状态栏胶囊已关闭');
      } else if (st?.state === 'error') {
        showToast(st.lastError || '状态栏胶囊连接异常', true);
      } else {
        showToast('未检测到可用 CDP 端口，当前处于待机');
      }
    }
  } catch (err) {
    if (!silent) showToast(err.message || '刷新胶囊状态失败', true);
  } finally {
    if (action === 'reattach') {
      state.pillReattaching = false;
      renderPillStatus();
    }
  }
}

function renderSettingsTab() {
  const settings = state.bootstrap?.settings;
  if (!settings) return;

  const isInlineBadge = settings.chatBadgeStyle === 'inline_badge';
  $('btn-badge-inline').classList.toggle('is-active', isInlineBadge);
  $('btn-badge-native').classList.toggle('is-active', !isInlineBadge);
  const badgeWarning = $('badge-inline-warning');
  if (badgeWarning) {
    badgeWarning.hidden = !isInlineBadge;
  }

  renderPillStatus();

  $('setting-reinject-compact').checked = Boolean(settings.reinjectOnCompact);
  const anchorInput = $('setting-periodic-anchor');
  if (document.activeElement !== anchorInput) {
    anchorInput.value = String(settings.periodicAnchorTurns ?? 0);
  }

  $('setting-temporal-awareness').checked = Boolean(settings.temporalAwareness);
  const gapInput = $('setting-reunion-gap');
  if (document.activeElement !== gapInput) {
    gapInput.value = String(settings.reunionGapMinutes ?? 240);
  }
  $('setting-reunion-row').style.opacity = settings.temporalAwareness ? '1' : '0.5';
  gapInput.disabled = !settings.temporalAwareness;

  $('setting-apply-subagents').checked = Boolean(settings.applyToSubagents);
  $('setting-data-dir').textContent = state.bootstrap?.dataDir || '~/.gemini/config/agy-soul';

  // Phase 2 Memory Preferences
  const memEnabled = settings.memoryEnabled !== false;
  $('setting-memory-enabled').checked = memEnabled;
  const maxCharsInput = $('setting-memory-max-chars');
  if (document.activeElement !== maxCharsInput) {
    maxCharsInput.value = String(settings.memoryMaxChars ?? 3200);
  }
  const recentInput = $('setting-memory-recent-count');
  if (document.activeElement !== recentInput) {
    recentInput.value = String(settings.memoryRecentJournalCount ?? 5);
  }
  const flashbackInput = $('setting-memory-flashback');
  flashbackInput.checked = settings.memoryFlashbackEnabled !== false;
  const reflectInput = $('setting-reflection-turns');
  if (document.activeElement !== reflectInput) {
    reflectInput.value = String(settings.reflectionSuggestTurns ?? 10);
  }

  $('setting-memory-subcontrols').style.opacity = memEnabled ? '1' : '0.5';
  maxCharsInput.disabled = !memEnabled;
  recentInput.disabled = !memEnabled;
  flashbackInput.disabled = !memEnabled;
  reflectInput.disabled = !memEnabled;
}

// ---------------- User Actions ----------------
async function setBinding(scope, patch) {
  const data = await postApi('/api/binding/set', {
    scope,
    conversationId: state.conversationId,
    workspacePath: state.workspacePath,
    patch,
  });
  applyBootstrapData(data, { preservePairDraft: true });
}

function describeBindingFeedback(scope, kind, rawVal, chosenName) {
  const data = state.bootstrap;
  const resolved = data?.resolved || {};
  const ds = data?.deliveryStatus || {};
  const effectiveSource = resolved.sources?.[kind];

  if (
    (scope === 'global' && (state.conversationId || state.workspacePath) && effectiveSource && effectiveSource !== 'global' && effectiveSource !== 'none') ||
    (scope === 'workspace' && state.conversationId && effectiveSource === 'conversation')
  ) {
    const scopeLabel = scope === 'global' ? '全局默认' : '项目默认';
    return `已保存至${scopeLabel}（当前对话已单独覆盖，暂未影响本对话）`;
  }

  let subject;
  if (rawVal === INHERIT_SENTINEL) {
    subject = '已恢复继承上级';
  } else if (rawVal === '__none__') {
    subject = kind === 'character' ? '已切换为无卡原版' : '已清除用户卡';
  } else {
    subject = `已选择「${chosenName || rawVal}」`;
  }

  if (ds.state === 'pending_inject') return `${subject} · 将在下条消息注入`;
  if (ds.state === 'pending_clear') return `${subject} · 将在下条消息回归原版`;
  if (ds.state === 'verified') return `${subject} · 当前对话已核验`;
  if (!state.conversationId) return `${subject} · 新对话首轮生效`;
  return `${subject}${ds.label ? ` · ${ds.label}` : ''}`;
}

async function handleModeSwitch(mode) {
  const targetScope = state.conversationId
    ? 'conversation'
    : state.scope === 'workspace' && state.workspacePath
      ? 'workspace'
      : 'global';
  try {
    await setBinding(targetScope, { mode });
    const ds = state.bootstrap?.deliveryStatus;
    const timing = ds?.state === 'pending_inject' ? ' · 将在下条消息注入' : '';
    showToast(`已切换为${mode === 'immersive' ? '沉浸扮演' : '伴生工作'}模式${timing}`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handlePauseToggle() {
  if (!state.conversationId) return;
  const nextPaused = !state.bootstrap?.resolved?.paused;
  try {
    await setBinding('conversation', { paused: nextPaused });
    const ds = state.bootstrap?.deliveryStatus;
    const timing =
      ds?.state === 'pending_clear'
        ? ' · 将在下条消息回归原版'
        : ds?.state === 'pending_inject'
          ? ' · 将在下条消息重注'
          : '';
    showToast((nextPaused ? '已暂停本对话扮演（OOC）' : '已恢复灵魂扮演') + timing);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleReanchor() {
  if (!state.conversationId) return;
  try {
    const data = await postApi('/api/conversation/reanchor', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
    });
    applyBootstrapData(data, { preservePairDraft: true });
    showToast('已标记巩固，下条消息将重注完整灵魂包');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function openPreviewModal() {
  const modal = $('preview-modal');
  modal.hidden = false;
  $('preview-modal-metrics').textContent = '正在实时编译预览…';
  try {
    const res = await postApi('/api/preview', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
    });
    state.lastPreviewPrompt = res.promptText || '';
    const levelLabel = BUDGET_LABELS[res.tokenLevel] || '清爽';
    $('preview-modal-metrics').textContent = `${res.charCount} 字 · ~${res.estimatedTokens} tokens（${levelLabel}）`;
    $('preview-badge-text').textContent = res.badgeMarkdown || '—';
    $('preview-prompt-text').textContent =
      res.promptText || '当前处于无卡原版或暂停状态，不会注入系统提示词。';
  } catch (err) {
    $('preview-modal-metrics').textContent = '预览失败';
    $('preview-prompt-text').textContent = err.message;
  }
}

function closePreviewModal() {
  $('preview-modal').hidden = true;
}

async function handleSavePair() {
  const resolved = state.bootstrap?.resolved;
  if (!resolved?.characterId || !resolved?.userId) return;
  try {
    const res = await postApi('/api/pair/save', {
      characterId: resolved.characterId,
      userId: resolved.userId,
      body: state.pairDraft,
    });
    state.pairDirty = false;
    state.bootstrap.pair = res.pair;
    await fetchBootstrap({ silent: true });
    showToast('关系备注已保存');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleSelectLibraryCard(id) {
  try {
    const res = await postApi('/api/cards/get', { kind: state.libKind, id });
    loadCardIntoEditor(state.libKind, res.card);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleSaveCard() {
  const ed = state.editor;
  try {
    let payload;
    if (ed.rawMode && !ed.isNew) {
      payload = {
        kind: ed.kind,
        id: ed.id,
        rawMarkdown: ed.rawMarkdown,
      };
    } else {
      const name = ed.name.trim();
      if (!name) {
        showToast('请填写卡片名称', true);
        $('field-card-name')?.focus();
        return;
      }
      const meta = {
        name,
        tagline: ed.tagline.trim(),
        avatar: ed.avatar,
        tags: ed.tagsText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (ed.kind === 'character') {
        meta.defaultMode = ed.defaultMode === 'immersive' ? 'immersive' : 'companion';
        meta.anchor = ed.anchor.trim();
      }
      payload = {
        kind: ed.kind,
        ...(ed.isNew ? { createNew: true } : { id: ed.id }),
        meta,
        body: ed.body,
      };
    }

    const res = await postApi('/api/cards/save', payload);
    loadCardIntoEditor(ed.kind, res.card);
    await fetchBootstrap({ silent: true });
    showToast('卡片已原子保存');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleCloneCard() {
  const ed = state.editor;
  if (ed.isNew) return;
  try {
    const meta = {
      name: `${ed.name || ed.id} (副本)`,
      tagline: ed.tagline,
      avatar: '',
      tags: ed.tagsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
    if (ed.kind === 'character') {
      meta.defaultMode = ed.defaultMode;
      meta.anchor = ed.anchor;
    }
    const res = await postApi('/api/cards/save', {
      kind: ed.kind,
      createNew: true,
      meta,
      body: ed.body,
    });
    loadCardIntoEditor(ed.kind, res.card);
    await fetchBootstrap({ silent: true });
    showToast(`已克隆为「${res.card.name}」`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleConfirmDeleteCard() {
  const ed = state.editor;
  if (ed.isNew || !ed.id) return;
  try {
    await postApi('/api/cards/delete', { kind: ed.kind, id: ed.id });
    state.editor.confirmDelete = false;
    await fetchBootstrap({ silent: true });
    const remaining = getCardsByKind(state.libKind);
    if (remaining.length > 0) {
      loadCardIntoEditor(state.libKind, remaining[0]);
    } else {
      startNewCardEditor(state.libKind);
    }
    showToast('卡片已删除并清理关联绑定');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleAvatarUpload(file) {
  const ed = state.editor;
  if (!file || ed.isNew || !ed.id) return;
  if (file.size > MAX_AVATAR_BYTES) {
    showToast('头像文件超过 2MB 上限', true);
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const dataUrl = String(reader.result || '');
      const res = await postApi('/api/avatar/upload', {
        kind: ed.kind,
        id: ed.id,
        mimeType: file.type || '',
        base64: dataUrl,
      });
      state.editor.avatar = res.fileName;
      state.editor.avatarUrl = res.url;
      state.editor.updatedAt = res.card?.updatedAt || new Date().toISOString();
      state.editor.rawMarkdown = res.card?.rawMarkdown || state.editor.rawMarkdown;
      renderEditorForm();
      await fetchBootstrap({ silent: true });
      showToast('头像已更新');
    } catch (err) {
      showToast(err.message, true);
    }
  };
  reader.readAsDataURL(file);
}

async function handleClearAvatar() {
  const ed = state.editor;
  if (ed.isNew || !ed.id || !ed.avatar) return;
  ed.avatar = '';
  ed.avatarUrl = '';
  ed.dirty = true;
  renderEditorForm();
  await handleSaveCard();
}

async function handleAiRefUpload(file) {
  if (!file) return;
  if (file.size > MAX_AVATAR_BYTES) {
    showToast('参考图超过 2MB 上限', true);
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const res = await postApi('/api/cards/stage-reference', {
        mimeType: file.type || '',
        base64: String(reader.result || ''),
      });
      state.aiGen.refFilePath = res.filePath || '';
      state.aiGen.refFileName = res.fileName || file.name || 'reference';
      state.aiGen.refUrl = res.url || '';
      state.aiGen.statusText = '参考图已就绪，点击「发给 Gemini 生成」即可看图写卡并设为头像';
      renderAiGenPanel();
      showToast('参考图已暂存');
    } catch (err) {
      showToast(err.message, true);
    }
  };
  reader.readAsDataURL(file);
}

function buildAiGenerateInstruction() {
  const ai = state.aiGen;
  const ed = state.editor;
  const kind = ed.kind === 'user' ? 'user' : 'character';
  const isUpdate = !ed.isNew && Boolean(ed.id);
  const autoBind = Boolean($('ai-gen-autobind')?.checked) && Boolean(state.conversationId);
  const idea = ai.prompt.trim();

  const lines = [
    isUpdate
      ? `请使用 agy-soul 技能（skills/soul/SKILL.md）帮我润色/更新现有的${kind === 'character' ? '角色卡' : '用户卡'}（id: \`${ed.id}\`，当前名称：「${ed.name || ed.id}」）。`
      : `请使用 agy-soul 技能（skills/soul/SKILL.md）帮我生成一张新的${kind === 'character' ? '角色卡' : '用户卡'}。`,
  ];
  if (idea) {
    lines.push(`我的想法 / 要求：${idea}`);
  }
  if (ai.refFilePath) {
    lines.push(
      `请先用 read_file 查看这张参考图，提取人物气质、视觉特征、口吻与人设细节：\`${ai.refFilePath}\``,
    );
  }
  const cmdFlags = [
    `--kind ${kind}`,
    ...(isUpdate ? [`--id "${ed.id}"`] : ['--name "<角色/用户名称>"']),
    '--tagline "<一句话标语>"',
    ...(kind === 'character' ? ['--mode companion', '--anchor "<一句话轻锚点>"'] : []),
    '--tags "<逗号分隔标签>"',
    ...(ai.refFilePath ? [`--avatar-file "${ai.refFilePath}"`] : []),
    ...(autoBind ? [`--bind conversation --conv "${state.conversationId}"`] : []),
  ];
  lines.push(
    `完成后请通过 \`node scripts/card-cli.mjs save ${cmdFlags.join(' ')} --stdin\` 原子保存纯自由 Markdown 正文（可自由使用 {{char}} 与 {{user}} 宏）。`,
  );
  return lines.join('\n\n');
}

async function handleAiGenerateCard() {
  const ai = state.aiGen;
  if (ai.sending) return;
  if (!ai.prompt.trim() && !ai.refFilePath) {
    showToast('请先输入想法或附加一张参考图', true);
    $('ai-gen-prompt')?.focus();
    return;
  }

  const instruction = buildAiGenerateInstruction();
  ai.sending = true;
  ai.statusText = '正在发送给 Gemini…';
  renderAiGenPanel();

  try {
    if (state.conversationId) {
      await postApi('/_sidecar/send-message', {
        conversationId: state.conversationId,
        message: instruction,
      });
    } else {
      await postApi('/_sidecar/new-conversation', {
        message: instruction,
      });
    }
    ai.statusText = '已发给 Gemini！生成落盘后卡片库会自动刷新';
    showToast('已发给 Gemini，生成完成后将自动同步到卡片库');
  } catch {
    const copied = await copyText(instruction);
    ai.statusText = copied
      ? '未能直连当前对话，已复制生成指令到剪贴板，请直接粘贴发送'
      : '未能直连当前对话，请在聊天框中描述想法或图片让 Gemini 生成';
    showToast(copied ? '未能直连对话，已复制生成指令，请粘贴到聊天框发送' : '发送失败', !copied);
  } finally {
    ai.sending = false;
    renderAiGenPanel();
  }
}

async function saveSettingsPatch(patch) {
  try {
    const res = await postApi('/api/settings/save', { patch });
    if (state.bootstrap) {
      state.bootstrap.settings = res.settings;
      if (res.pillStatus) {
        state.bootstrap.pillStatus = res.pillStatus;
      }
    }
    renderSettingsTab();
    await fetchBootstrap({ silent: true });
    showToast('设置已保存');
  } catch (err) {
    showToast(err.message, true);
  }
}

function insertTextAtCursor(textarea, text) {
  if (!textarea) return;
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  textarea.value = before + text + after;
  const cursor = start + text.length;
  textarea.focus();
  textarea.setSelectionRange(cursor, cursor);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const active = panel.dataset.panel === tabName;
    panel.hidden = !active;
    panel.classList.toggle('is-active', active);
  });
  if (tabName === 'journal') {
    void fetchMemoryBundle({ silent: true, preserveDrafts: true });
  } else if (tabName === 'settings') {
    void refreshPillStatus({ action: 'status', silent: true });
  }
}

async function handleSaveSharedMemory() {
  const j = state.journal;
  if (!j.userId) return;
  try {
    const res = await postApi('/api/memory/save', {
      target: 'shared',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId || null,
      userId: j.userId,
      content: j.sharedDraft,
    });
    j.sharedDirty = false;
    applyMemoryResponse(res, { preserveDrafts: false });
    showToast('用户基础事实已保存');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleSaveCoreMemory() {
  const j = state.journal;
  if (!j.characterId || !j.userId) return;
  try {
    const res = await postApi('/api/memory/save', {
      target: 'core',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId,
      userId: j.userId,
      content: j.coreDraft,
    });
    j.coreDirty = false;
    applyMemoryResponse(res, { preserveDrafts: false });
    showToast('核心印象已保存');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleAddJournalEntry() {
  const j = state.journal;
  if (!j.characterId || !j.userId) return;
  const content = $('journal-add-content').value.trim();
  if (!content) {
    showToast('请先写下日记内容', true);
    $('journal-add-content')?.focus();
    return;
  }
  const date = $('journal-add-date').value || todayIsoDate();
  const tags = parseTagsCsv($('journal-add-tags').value);
  const pinned = Boolean($('journal-add-pinned').checked);
  try {
    const res = await postApi('/api/memory/save', {
      target: 'journal_add',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId,
      userId: j.userId,
      content,
      date,
      tags,
      pinned,
    });
    j.showAddForm = false;
    $('journal-add-content').value = '';
    $('journal-add-tags').value = '';
    $('journal-add-pinned').checked = false;
    applyMemoryResponse(res, { preserveDrafts: true });
    showToast('已记入第一人称日记本');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDismissReflection() {
  const j = state.journal;
  try {
    const res = await postApi('/api/memory/save', {
      target: 'ack_reflection',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId || null,
      userId: j.userId || null,
    });
    applyMemoryResponse(res, { preserveDrafts: true });
    showToast('已暂时收起整理提醒');
  } catch (err) {
    showToast(err.message, true);
  }
}

// ---------------- Event Wiring ----------------
function bindEvents() {
  // Tabs
  document.querySelector('.tab-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (btn && btn.dataset.tab) {
      switchTab(btn.dataset.tab);
    }
  });

  // Bootstrap error retry
  $('btn-retry-bootstrap').addEventListener('click', () => {
    state.bootstrapError = '';
    renderBootstrapError();
    void fetchBootstrap({ silent: false });
  });

  // Top Status Console Actions
  $('btn-open-preview').addEventListener('click', () => void openPreviewModal());
  $('btn-close-preview').addEventListener('click', closePreviewModal);
  $('btn-done-preview').addEventListener('click', closePreviewModal);
  $('preview-modal').addEventListener('click', (e) => {
    if (e.target === $('preview-modal')) closePreviewModal();
  });
  $('btn-copy-preview').addEventListener('click', async () => {
    if (!state.lastPreviewPrompt) {
      showToast('当前没有可复制的提示词');
      return;
    }
    const ok = await copyText(state.lastPreviewPrompt);
    showToast(ok ? '已复制完整灵魂包提示词' : '复制失败', !ok);
  });

  $('btn-mode-companion').addEventListener('click', () => void handleModeSwitch('companion'));
  $('btn-mode-immersive').addEventListener('click', () => void handleModeSwitch('immersive'));
  $('btn-toggle-pause').addEventListener('click', () => void handlePauseToggle());
  $('btn-reanchor').addEventListener('click', () => void handleReanchor());

  // Favorites Quick Bar (A5)
  $('btn-start-add-favorite').addEventListener('click', () => {
    const resolved = state.bootstrap?.resolved || {};
    const names = [resolved.character?.name, resolved.user?.name].filter(Boolean);
    const bar = $('favorite-add-bar');
    const input = $('input-favorite-label');
    input.value = names.length > 0 ? names.join(' × ') : '原版 AGY';
    bar.hidden = false;
    input.focus();
    input.select();
  });
  $('btn-cancel-add-favorite').addEventListener('click', () => {
    $('favorite-add-bar').hidden = true;
  });
  const submitFavorite = async () => {
    const label = $('input-favorite-label').value.trim();
    const resolved = state.bootstrap?.resolved || {};
    if (!label) {
      showToast('请输入搭配名称', true);
      return;
    }
    try {
      const data = await postApi('/api/favorites/save', {
        action: 'add',
        conversationId: state.conversationId,
        workspacePath: state.workspacePath,
        favorite: {
          label,
          characterId: resolved.characterId ?? null,
          userId: resolved.userId ?? null,
          mode: resolved.characterId ? resolved.mode : null,
        },
      });
      $('favorite-add-bar').hidden = true;
      applyBootstrapData(data, { preservePairDraft: true });
      showToast(`已收藏「${label}」`);
    } catch (err) {
      showToast(err.message, true);
    }
  };
  $('btn-confirm-add-favorite').addEventListener('click', () => void submitFavorite());
  $('input-favorite-label').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitFavorite();
    } else if (e.key === 'Escape') {
      $('favorite-add-bar').hidden = true;
    }
  });

  $('favorites-bar').addEventListener('click', async (e) => {
    const applyBtn = e.target.closest('[data-fav-apply]');
    if (applyBtn) {
      try {
        const data = await postApi('/api/favorites/save', {
          action: 'apply',
          id: applyBtn.dataset.favApply,
          scope: state.scope,
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
        });
        applyBootstrapData(data, { preservePairDraft: true });
        const ds = state.bootstrap?.deliveryStatus;
        const timing =
          ds?.state === 'pending_inject'
            ? ' · 将在下条消息注入'
            : ds?.state === 'pending_clear'
              ? ' · 将在下条消息回归原版'
              : '';
        showToast(`已应用常用搭配${timing}`);
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }
    const delBtn = e.target.closest('[data-fav-delete]');
    if (delBtn) {
      try {
        const data = await postApi('/api/favorites/save', {
          action: 'delete',
          id: delBtn.dataset.favDelete,
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
        });
        applyBootstrapData(data, { preservePairDraft: true });
        showToast('已移除收藏');
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  // Scope Selector
  $('scope-selector').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scope]');
    if (!btn || btn.disabled) return;
    state.scope = btn.dataset.scope;
    renderStageTab();
  });

  // Stage Persona Tile Selection
  const handleStageGridClick = async (e) => {
    const tile = e.target.closest('.persona-tile');
    if (!tile || tile.classList.contains('is-saving')) return;
    const kind = tile.dataset.bindKind;
    const rawVal = tile.dataset.bindValue;
    const field = kind === 'character' ? 'characterId' : 'userId';
    const val = rawVal === '__none__' ? null : rawVal;
    const chosenName = tile.querySelector('.tile-name')?.textContent?.trim() || '';
    tile.classList.add('is-saving');
    try {
      await setBinding(state.scope, { [field]: val });
      showToast(describeBindingFeedback(state.scope, kind, rawVal, chosenName));
    } catch (err) {
      showToast(err.message, true);
    } finally {
      tile.classList.remove('is-saving');
    }
  };
  $('stage-character-grid').addEventListener('click', (e) => void handleStageGridClick(e));
  $('stage-user-grid').addEventListener('click', (e) => void handleStageGridClick(e));

  // Pair Relationship Notes
  $('pair-body-input').addEventListener('input', (e) => {
    state.pairDraft = e.target.value;
    state.pairDirty = true;
    $('pair-save-status').textContent = '有未保存更改';
  });
  $('btn-save-pair').addEventListener('click', () => void handleSavePair());

  // Macro Insert Buttons (shared by Pair & Card editors)
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-insert-text]');
    if (!chip) return;
    const target = chip.dataset.insertTarget === 'pair' ? $('pair-body-input') : $('field-card-body');
    insertTextAtCursor(target, chip.dataset.insertText);
  });

  // Library Kind Switch & Search & New
  document.querySelectorAll('[data-lib-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextKind = btn.dataset.libKind;
      if (nextKind === state.libKind) return;
      state.libKind = nextKind;
      const list = getCardsByKind(nextKind);
      if (list.length > 0) {
        loadCardIntoEditor(nextKind, list[0]);
      } else {
        startNewCardEditor(nextKind);
      }
    });
  });

  $('lib-search-input').addEventListener('input', (e) => {
    state.libSearch = e.target.value;
    renderLibraryList();
  });

  $('btn-lib-new').addEventListener('click', () => startNewCardEditor(state.libKind, { aiFirst: true }));

  $('lib-card-list').addEventListener('click', (e) => {
    const item = e.target.closest('[data-lib-select]');
    if (!item) return;
    void handleSelectLibraryCard(item.dataset.libSelect);
  });

  // AI-Native Card Generator & Refine Controls
  $('btn-editor-ai-refine').addEventListener('click', () => {
    if (state.editor.isNew) return;
    state.aiGen.open = true;
    state.aiGen.manualExpanded = true;
    state.aiGen.prompt = `请帮我润色/调整「${state.editor.name || state.editor.id}」（id: ${state.editor.id}）：`;
    state.aiGen.statusText = '补充修改要求（或附带新参考图）后发给 Gemini';
    renderAiGenPanel();
    $('ai-gen-prompt')?.focus();
  });
  $('btn-toggle-manual-editor').addEventListener('click', () => {
    state.aiGen.manualExpanded = !state.aiGen.manualExpanded;
    renderAiGenPanel();
    if (state.aiGen.manualExpanded && state.editor.isNew) {
      $('field-card-name')?.focus();
    }
  });
  $('ai-gen-prompt').addEventListener('input', (e) => {
    state.aiGen.prompt = e.target.value;
  });
  $('input-ai-ref-image').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleAiRefUpload(file);
  });
  $('btn-ai-ref-clear').addEventListener('click', () => {
    state.aiGen.refFilePath = '';
    state.aiGen.refFileName = '';
    state.aiGen.refUrl = '';
    state.aiGen.statusText = '直接说出你的想法或上传图片，无需手填繁琐表单';
    renderAiGenPanel();
  });
  $('btn-ai-gen-submit').addEventListener('click', () => void handleAiGenerateCard());

  // Editor Toolbar Actions
  $('btn-editor-raw-toggle').addEventListener('click', () => {
    if (state.editor.isNew) return;
    if (state.editor.dirty) {
      showToast('请先保存当前更改，再切换源码 / 表单视图', true);
      return;
    }
    state.editor.rawMode = !state.editor.rawMode;
    renderEditorForm();
  });
  $('btn-editor-clone').addEventListener('click', () => void handleCloneCard());
  $('btn-editor-delete').addEventListener('click', () => {
    if (state.editor.isNew) return;
    state.editor.confirmDelete = !state.editor.confirmDelete;
    renderEditorForm();
  });
  $('btn-cancel-delete').addEventListener('click', () => {
    state.editor.confirmDelete = false;
    renderEditorForm();
  });
  $('btn-confirm-delete').addEventListener('click', () => void handleConfirmDeleteCard());

  // Avatar Upload & Clear
  $('input-avatar-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleAvatarUpload(file);
  });
  $('btn-clear-avatar').addEventListener('click', () => void handleClearAvatar());

  // Structured Editor Fields (update draft without re-rendering textarea!)
  $('field-card-name').addEventListener('input', (e) => {
    state.editor.name = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-tagline').addEventListener('input', (e) => {
    state.editor.tagline = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-default-mode').addEventListener('change', (e) => {
    state.editor.defaultMode = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-anchor').addEventListener('input', (e) => {
    state.editor.anchor = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-tags').addEventListener('input', (e) => {
    state.editor.tagsText = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-body').addEventListener('input', (e) => {
    state.editor.body = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-raw').addEventListener('input', (e) => {
    state.editor.rawMarkdown = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });

  // Optional Inspiration Skeleton (only visible when body is empty)
  $('btn-insert-skeleton').addEventListener('click', () => {
    const skeleton = state.editor.kind === 'character' ? SKELETON_CHARACTER : SKELETON_USER;
    const ta = $('field-card-body');
    ta.value = skeleton;
    state.editor.body = skeleton;
    state.editor.dirty = true;
    updateEditorMetrics();
    ta.focus();
  });

  $('btn-save-card').addEventListener('click', () => void handleSaveCard());

  // Global Ctrl/Cmd + S shortcut inside Library, Stage pair, and Journal editors
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      if (state.activeTab === 'library') {
        e.preventDefault();
        void handleSaveCard();
      } else if (state.activeTab === 'stage' && state.pairDirty) {
        e.preventDefault();
        void handleSavePair();
      } else if (state.activeTab === 'journal') {
        if (state.journal.subview === 'shared' && state.journal.sharedDirty) {
          e.preventDefault();
          void handleSaveSharedMemory();
        } else if (state.journal.subview === 'core' && state.journal.coreDirty) {
          e.preventDefault();
          void handleSaveCoreMemory();
        }
      }
    } else if (e.key === 'Escape' && !$('preview-modal').hidden) {
      closePreviewModal();
    }
  });

  // Journal Tab Controls (Phase 2)
  $('btn-copy-reflection-prompt').addEventListener('click', async () => {
    const ok = await copyText(REFLECTION_COPY_PROMPT);
    showToast(ok ? '已复制整理指令，粘贴发给角色即可记事' : '复制失败', !ok);
  });
  $('btn-dismiss-reflection').addEventListener('click', () => void handleDismissReflection());

  $('mem-select-char').addEventListener('change', (e) => {
    state.journal.manualTarget = true;
    state.journal.characterId = e.target.value;
    state.journal.editingId = '';
    state.journal.confirmDeleteId = '';
    state.journal.coreDirty = false;
    void fetchMemoryBundle({ silent: false, preserveDrafts: false });
  });
  $('mem-select-user').addEventListener('change', (e) => {
    state.journal.manualTarget = true;
    state.journal.userId = e.target.value;
    state.journal.editingId = '';
    state.journal.confirmDeleteId = '';
    state.journal.sharedDirty = false;
    state.journal.coreDirty = false;
    void fetchMemoryBundle({ silent: false, preserveDrafts: false });
  });
  $('btn-mem-follow-active').addEventListener('click', () => {
    const resolved = state.bootstrap?.resolved || {};
    state.journal.manualTarget = false;
    state.journal.characterId = resolved.characterId || '';
    state.journal.userId = resolved.userId || '';
    state.journal.editingId = '';
    state.journal.confirmDeleteId = '';
    state.journal.sharedDirty = false;
    state.journal.coreDirty = false;
    void fetchMemoryBundle({ silent: false, preserveDrafts: false });
  });

  $('journal-subview-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mem-subview]');
    if (!btn) return;
    state.journal.subview = btn.dataset.memSubview;
    renderJournalTab();
  });

  $('btn-journal-new-toggle').addEventListener('click', () => {
    state.journal.showAddForm = !state.journal.showAddForm;
    if (state.journal.showAddForm) {
      $('journal-add-date').value = todayIsoDate();
    }
    renderJournalTab();
    if (state.journal.showAddForm) {
      $('journal-add-content')?.focus();
    }
  });
  $('btn-journal-add-cancel').addEventListener('click', () => {
    state.journal.showAddForm = false;
    renderJournalTab();
  });
  $('btn-journal-add-save').addEventListener('click', () => void handleAddJournalEntry());

  $('journal-tag-bar').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-journal-tag]');
    if (!pill) return;
    state.journal.tagFilter = pill.dataset.journalTag;
    renderJournalEntries();
  });

  $('journal-entry-list').addEventListener('click', async (e) => {
    const j = state.journal;
    const pinBtn = e.target.closest('[data-journal-pin]');
    if (pinBtn) {
      try {
        const res = await postApi('/api/memory/save', {
          target: 'journal_pin',
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
          characterId: j.characterId,
          userId: j.userId,
          id: pinBtn.dataset.journalPin,
        });
        applyMemoryResponse(res, { preserveDrafts: true });
        showToast(res.entry?.pinned ? '已置顶该条日记' : '已取消置顶');
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }

    const editBtn = e.target.closest('[data-journal-edit]');
    if (editBtn) {
      j.editingId = editBtn.dataset.journalEdit;
      j.confirmDeleteId = '';
      renderJournalEntries();
      return;
    }

    const cancelEditBtn = e.target.closest('[data-journal-edit-cancel]');
    if (cancelEditBtn) {
      j.editingId = '';
      renderJournalEntries();
      return;
    }

    const saveEditBtn = e.target.closest('[data-journal-edit-save]');
    if (saveEditBtn) {
      const id = saveEditBtn.dataset.journalEditSave;
      const card = saveEditBtn.closest('.journal-card');
      const content = card?.querySelector('[data-edit-content]')?.value?.trim() || '';
      const date = card?.querySelector('[data-edit-date]')?.value || todayIsoDate();
      const tags = parseTagsCsv(card?.querySelector('[data-edit-tags]')?.value || '');
      const pinned = Boolean(card?.querySelector('[data-edit-pinned]')?.checked);
      if (!content) {
        showToast('日记内容不能为空', true);
        return;
      }
      try {
        const res = await postApi('/api/memory/save', {
          target: 'journal_update',
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
          characterId: j.characterId,
          userId: j.userId,
          id,
          patch: { content, date, tags, pinned },
        });
        j.editingId = '';
        applyMemoryResponse(res, { preserveDrafts: true });
        showToast('日记已更新');
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }

    const delBtn = e.target.closest('[data-journal-del]');
    if (delBtn) {
      const targetId = delBtn.dataset.journalDel;
      j.confirmDeleteId = j.confirmDeleteId === targetId ? '' : targetId;
      j.editingId = '';
      renderJournalEntries();
      return;
    }

    const cancelDelBtn = e.target.closest('[data-journal-del-cancel]');
    if (cancelDelBtn) {
      j.confirmDeleteId = '';
      renderJournalEntries();
      return;
    }

    const confirmDelBtn = e.target.closest('[data-journal-del-confirm]');
    if (confirmDelBtn) {
      try {
        const res = await postApi('/api/memory/save', {
          target: 'journal_delete',
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
          characterId: j.characterId,
          userId: j.userId,
          id: confirmDelBtn.dataset.journalDelConfirm,
        });
        j.confirmDeleteId = '';
        applyMemoryResponse(res, { preserveDrafts: true });
        showToast('日记已删除');
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  $('mem-core-input').addEventListener('input', (e) => {
    state.journal.coreDraft = e.target.value;
    state.journal.coreDirty = true;
    updateMemoryTextMetrics();
  });
  $('btn-mem-core-save').addEventListener('click', () => void handleSaveCoreMemory());

  $('mem-shared-input').addEventListener('input', (e) => {
    state.journal.sharedDraft = e.target.value;
    state.journal.sharedDirty = true;
    updateMemoryTextMetrics();
  });
  $('btn-mem-shared-save').addEventListener('click', () => void handleSaveSharedMemory());

  // Settings Tab Controls
  $('btn-badge-inline').addEventListener('click', () =>
    void saveSettingsPatch({ chatBadgeStyle: 'inline_badge' }),
  );
  $('btn-badge-native').addEventListener('click', () =>
    void saveSettingsPatch({ chatBadgeStyle: 'native_collapsible' }),
  );
  $('setting-composer-pill').addEventListener('change', (e) =>
    void saveSettingsPatch({ composerPillEnabled: Boolean(e.target.checked) }),
  );
  $('btn-pill-reattach').addEventListener('click', () =>
    void refreshPillStatus({ action: 'reattach', silent: false }),
  );
  $('setting-reinject-compact').addEventListener('change', (e) =>
    void saveSettingsPatch({ reinjectOnCompact: Boolean(e.target.checked) }),
  );
  $('setting-periodic-anchor').addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
    e.target.value = String(n);
    void saveSettingsPatch({ periodicAnchorTurns: n });
  });
  $('setting-temporal-awareness').addEventListener('change', (e) =>
    void saveSettingsPatch({ temporalAwareness: Boolean(e.target.checked) }),
  );
  $('setting-reunion-gap').addEventListener('change', (e) => {
    const n = Math.max(1, Math.min(10080, parseInt(e.target.value, 10) || 240));
    e.target.value = String(n);
    void saveSettingsPatch({ reunionGapMinutes: n });
  });
  $('setting-apply-subagents').addEventListener('change', (e) =>
    void saveSettingsPatch({ applyToSubagents: Boolean(e.target.checked) }),
  );
  $('setting-memory-enabled').addEventListener('change', (e) =>
    void saveSettingsPatch({ memoryEnabled: Boolean(e.target.checked) }),
  );
  $('setting-memory-max-chars').addEventListener('change', (e) => {
    const n = Math.max(200, Math.min(12000, parseInt(e.target.value, 10) || 3200));
    e.target.value = String(n);
    void saveSettingsPatch({ memoryMaxChars: n });
  });
  $('setting-memory-recent-count').addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(30, parseInt(e.target.value, 10) || 0));
    e.target.value = String(n);
    void saveSettingsPatch({ memoryRecentJournalCount: n });
  });
  $('setting-memory-flashback').addEventListener('change', (e) =>
    void saveSettingsPatch({ memoryFlashbackEnabled: Boolean(e.target.checked) }),
  );
  $('setting-reflection-turns').addEventListener('change', (e) => {
    const n = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 10));
    e.target.value = String(n);
    void saveSettingsPatch({ reflectionSuggestTurns: n });
  });
  $('btn-copy-datadir').addEventListener('click', async () => {
    const dir = state.bootstrap?.dataDir || '';
    if (!dir) return;
    const ok = await copyText(dir);
    showToast(ok ? '已复制数据目录路径' : '复制失败', !ok);
  });
}

// ---------------- Boot ----------------
async function boot() {
  try {
    installThemeObserver();
    bindEvents();
    startContextSyncLoop();
    await fetchBootstrap();
  } catch (err) {
    state.bootstrapError = err?.message || '界面初始化失败';
    renderBootstrapError();
  }
}

void boot();
})();
