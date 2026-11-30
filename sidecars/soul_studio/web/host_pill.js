;(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top && window !== window.top) return;

  var cfg = window.__AGY_SOUL_PILL_CFG__ || {};
  try {
    delete window.__AGY_SOUL_PILL_CFG__;
  } catch (_) {
    window.__AGY_SOUL_PILL_CFG__ = undefined;
  }

  // Clean up any previous agy-soul pill instance before mounting fresh.
  try {
    if (typeof window.__AGY_SOUL_PILL_CLEANUP__ === 'function') {
      window.__AGY_SOUL_PILL_CLEANUP__();
    }
  } catch (_) {}

  var BRIDGE_ORIGIN = String(cfg.bridgeOrigin || '').replace(/\/+$/, '');
  var CAP_TOKEN = String(cfg.capToken || '');
  var RPC_TOKEN = String(cfg.rpcToken || '');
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
  var SAFE_AVATAR_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.(png|jpg|jpeg|webp|svg)$/;

  var destroyed = false;
  var eventSource = null;
  var domObserver = null;
  var syncDebounceTimer = null;
  var pathPollTimer = null;
  var hintClearTimer = null;
  var lastLocationPath = String((window.location && window.location.pathname) || '');

  // Map<HTMLElement footer, { host, shadow, btn, view, primary, conversationId, snapshot, loading, reqSeq }>
  var mountedPills = new Map();
  // Cache latest snapshot per conversationId (empty string = global/no-conv)
  var snapshotCache = new Map();

  // Shared popover state
  var popoverHost = null;
  var popoverShadow = null;
  var popoverOpen = false;
  var popoverAnchorPill = null;
  var popoverBusy = false;
  var popoverHint = '';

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

  function sourceLabel(source) {
    if (source === 'conversation') return '本对话';
    if (source === 'workspace') return '项目';
    if (source === 'global') return '全局';
    return '原版';
  }

  function buildPairTitle(resolved) {
    if (!resolved) return '原版助手';
    var charName = resolved.character && resolved.character.name ? String(resolved.character.name) : '';
    var userName = resolved.user && resolved.user.name ? String(resolved.user.name) : '';
    if (charName && userName) return charName + ' × ' + userName;
    if (charName) return charName;
    if (userName) return userName;
    return '原版助手';
  }

  function buildCompactPillLabel(resolved) {
    if (!resolved || (!resolved.active && !resolved.paused)) return '原版';
    var charName = resolved.character && resolved.character.name ? String(resolved.character.name).trim() : '';
    var userName = resolved.user && resolved.user.name ? String(resolved.user.name).trim() : '';
    if (charName && userName) {
      var combined = charName + ' × ' + userName;
      return combined.length <= 9 ? combined : charName;
    }
    if (charName) return charName;
    if (userName) return userName;
    return '原版';
  }

  function buildMutationHint(actionLabel, data) {
    var ds = data && data.deliveryStatus ? data.deliveryStatus : null;
    if (ds && ds.state === 'pending_inject') {
      return actionLabel + ' · 将在下条消息注入';
    }
    if (ds && ds.state === 'pending_clear') {
      return actionLabel + ' · 将在下条消息回归原版';
    }
    if (ds && ds.state === 'verified') {
      return actionLabel + ' · 当前对话已核验';
    }
    if (ds && ds.label) {
      return actionLabel + ' · ' + ds.label;
    }
    return actionLabel;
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
      var m = pathname.match(/\/c\/([0-9a-f-]{36})/i);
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
    if (item.primary) {
      var activeView = document.querySelector('[data-testid="conversation-view"][data-cascade-id]');
      var fromActive = extractConversationIdFromView(activeView);
      if (fromActive) return fromActive;
      var fromPath = extractConversationIdFromPath();
      if (fromPath) return fromPath;
    }
    return '';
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

  var PILL_CSS = [
    ':host { all: initial; display: inline-flex; align-items: center; font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif); }',
    '.pill-btn {',
    '  appearance: none; box-sizing: border-box;',
    '  display: inline-flex; align-items: center; gap: 5px;',
    '  height: 24px; max-width: 176px; padding: 0 8px 0 4px;',
    '  border-radius: 999px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.28));',
    '  background: var(--secondary, rgba(127, 127, 145, 0.14));',
    '  color: var(--foreground, #e5e7eb);',
    '  font-size: 11.5px; font-weight: 500; line-height: 1;',
    '  cursor: pointer; user-select: none; white-space: nowrap;',
    '  transition: background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;',
    '}',
    '.pill-btn:hover {',
    '  border-color: var(--primary, rgba(139, 92, 246, 0.65));',
    '  background: var(--card, rgba(139, 92, 246, 0.14));',
    '}',
    '.pill-btn:focus-visible { outline: 2px solid var(--primary, #8b5cf6); outline-offset: 1px; }',
    '.pill-btn.is-immersive { border-color: color-mix(in srgb, var(--primary, #8b5cf6) 55%, var(--border, rgba(148,163,184,0.3))); }',
    '.pill-btn.is-paused { opacity: 0.72; border-style: dashed; }',
    '.pill-btn.is-vanilla { color: var(--muted-foreground, #94a3b8); }',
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
    '.pill-status-dot { flex-shrink: 0; width: 6px; height: 6px; border-radius: 999px; background: #94a3b8; }',
    '.pill-status-dot[data-tone="ok"] { background: #10b981; box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.22); }',
    '.pill-status-dot[data-tone="pending"] { background: #f59e0b; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.24); }',
    '.pill-status-dot[data-tone="error"] { background: #ef4444; box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.28); }',
    '.pill-dot {',
    '  flex-shrink: 0; width: 6px; height: 6px; border-radius: 999px;',
    '  background: #f59e0b; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.25);',
    '}',
  ].join('\n');

  var POPOVER_CSS = [
    ':host { all: initial; font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif); color: var(--foreground, #e5e7eb); }',
    '.pop-card {',
    '  box-sizing: border-box; width: 320px; max-width: calc(100vw - 16px);',
    '  max-height: min(468px, calc(100vh - 28px));',
    '  display: flex; flex-direction: column;',
    '  border-radius: 12px;',
    '  border: 1px solid var(--border, rgba(148, 163, 184, 0.26));',
    '  background: var(--card, var(--background, #18181b));',
    '  color: var(--foreground, #e5e7eb);',
    '  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36), 0 2px 8px rgba(0, 0, 0, 0.2);',
    '  overflow: hidden; font-size: 12px; line-height: 1.4;',
    '}',
    '.pop-header {',
    '  padding: 10px 12px; border-bottom: 1px solid var(--border, rgba(148, 163, 184, 0.18));',
    '  display: flex; flex-direction: column; gap: 8px;',
    '}',
    '.pop-status-row { display: flex; align-items: center; gap: 8px; min-width: 0; }',
    '.pop-title-col { flex: 1; min-width: 0; }',
    '.pop-title { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.pop-sub { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 2px; font-size: 11px; color: var(--muted-foreground, #94a3b8); }',
    '.src-pill {',
    '  display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px;',
    '  font-size: 10px; font-weight: 600;',
    '  background: var(--secondary, rgba(148, 163, 184, 0.16));',
    '  color: var(--foreground, #e5e7eb);',
    '}',
    '.deliv-pill {',
    '  display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 999px;',
    '  font-size: 10px; font-weight: 600;',
    '  background: var(--secondary, rgba(148, 163, 184, 0.14));',
    '  color: var(--muted-foreground, #94a3b8);',
    '}',
    '.deliv-pill[data-tone="ok"] { background: rgba(16, 185, 129, 0.16); color: #34d399; }',
    '.deliv-pill[data-tone="pending"] { background: rgba(245, 158, 11, 0.16); color: #fbbf24; }',
    '.deliv-pill[data-tone="error"] { background: rgba(239, 68, 68, 0.18); color: #f87171; }',
    '.reflect-tag { color: #f59e0b; font-weight: 500; }',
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
    '.pop-body { padding: 10px 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }',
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
  ].join('\n');

  function renderPillEntry(entry) {
    if (!entry || !entry.btn) return;
    var btn = entry.btn;
    var snap = entry.snapshot;
    var resolved = snap && snap.resolved ? snap.resolved : null;
    var ds = snap && snap.deliveryStatus ? snap.deliveryStatus : null;
    var mem = snap && snap.memorySummary ? snap.memorySummary : null;

    var isActive = Boolean(resolved && resolved.active);
    var isPaused = Boolean(resolved && resolved.paused);
    var isImmersive = Boolean(isActive && resolved.mode === 'immersive');
    var isVanilla = !isActive && !isPaused;
    var primaryCard = (resolved && (resolved.character || resolved.user)) || null;

    btn.className = 'pill-btn' +
      (isImmersive ? ' is-immersive' : '') +
      (isPaused ? ' is-paused' : '') +
      (isVanilla ? ' is-vanilla' : '');

    while (btn.firstChild) btn.removeChild(btn.firstChild);

    btn.appendChild(buildAvatarElement(primaryCard, 16, isVanilla));

    if (ds && (ds.tone === 'ok' || ds.tone === 'pending' || ds.tone === 'error')) {
      var stDot = document.createElement('span');
      stDot.className = 'pill-status-dot';
      stDot.setAttribute('data-tone', ds.tone);
      stDot.setAttribute('aria-label', ds.label || ds.shortLabel || '');
      btn.appendChild(stDot);
    }

    var labelEl = document.createElement('span');
    labelEl.className = 'pill-label';
    labelEl.textContent = buildCompactPillLabel(resolved);
    btn.appendChild(labelEl);

    if (isPaused) {
      var pauseBadge = document.createElement('span');
      pauseBadge.className = 'pill-badge is-paused';
      pauseBadge.textContent = '⏸';
      btn.appendChild(pauseBadge);
    } else if (isActive) {
      var modeBadge = document.createElement('span');
      modeBadge.className = 'pill-badge';
      modeBadge.textContent = isImmersive ? '沉' : '伴';
      btn.appendChild(modeBadge);
    }

    if (mem && mem.pendingReflection) {
      var dot = document.createElement('span');
      dot.className = 'pill-dot';
      dot.setAttribute('aria-label', '有待记录的记忆反思');
      btn.appendChild(dot);
    }

    var tipParts = ['agy-soul · ' + buildPairTitle(resolved)];
    if (isPaused) tipParts.push('已暂停');
    else if (isActive) tipParts.push(isImmersive ? '沉浸模式' : '伴生模式');
    if (ds && ds.label) tipParts.push(ds.label);
    tipParts.push('来源：' + sourceLabel(resolved && resolved.source));
    if (mem && mem.pendingReflection) tipParts.push('有待整理的记忆手账');
    btn.title = tipParts.join(' · ');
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
        entry.snapshot = data;
        snapshotCache.set(convId, data);
        renderPillEntry(entry);
        if (popoverOpen && popoverAnchorPill === entry) {
          renderPopover();
        }
        return data;
      })
      .catch(function () {
        if (entry.reqSeq === seq) entry.loading = false;
        return null;
      });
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

  function activateSoulStudioSurface() {
    var soulTitleRe = /soul\s*studio/i;
    var soulIdRe = /(agy-soul|soul_studio)/i;
    var sidecarUriRe = /^sidecar:\/\/agy-soul\/soul_studio/i;
    var excludedContainers =
      '[data-testid="conversation-view"], [data-testid="agent-response"], [data-testid="user-message"], #' +
      POPOVER_HOST_ID;

    function isExcluded(el) {
      return Boolean(el && el.closest && el.closest(excludedContainers));
    }

    function matchElement(el) {
      if (!el || isExcluded(el) || !isElementVisible(el)) return false;
      var sidecarId = String((el.getAttribute && el.getAttribute('data-sidecar-id')) || '').trim();
      if (sidecarId && /^agy-soul\/soul_studio(?:$|[:/])/i.test(sidecarId)) return true;

      var dataUri = String((el.getAttribute && el.getAttribute('data-uri')) || '').trim();
      if (dataUri) {
        if (/^file:\/\//i.test(dataUri)) return false;
        if (sidecarUriRe.test(dataUri)) return true;
      }

      var href = String((el.getAttribute && el.getAttribute('href')) || '').trim();
      if (href && /sidecar/i.test(href) && soulIdRe.test(href)) return true;

      var text = String(el.textContent || '').trim();
      var aria = String((el.getAttribute && el.getAttribute('aria-label')) || '');
      var title = String((el.getAttribute && el.getAttribute('title')) || '');
      return soulTitleRe.test(text) || soulTitleRe.test(aria) || soulTitleRe.test(title);
    }

    // Already-open or pinned Soul Studio tab in Aux Pane tab bar
    var auxTabs = document.querySelectorAll(
      '[role="tab"], [role="tablist"] button, [data-testid*="tab-bar"] button, [data-testid*="aux"] button'
    );
    for (var i = 0; i < auxTabs.length; i += 1) {
      var tabEl = auxTabs[i];
      if (matchElement(tabEl)) {
        try {
          tabEl.click();
          closePopover();
          return 'aux-tab';
        } catch (_) {}
      }
    }

    // Fallback inline status hint inside the popover
    setPopoverHint('已就绪：点击右侧面板的 Soul Studio 即可直达', 6000);
    return 'hint';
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
    var popW = popRect.width || 320;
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

  function runPopoverMutation(entry, promiseFactory, hintOrBuilder) {
    if (popoverBusy) return;
    popoverBusy = true;
    renderPopover();
    Promise.resolve()
      .then(promiseFactory)
      .then(function (data) {
        popoverBusy = false;
        if (data && data.resolved) {
          var convId = entry.conversationId || '';
          entry.snapshot = data;
          snapshotCache.set(convId, data);
          renderPillEntry(entry);
        } else {
          fetchEntryState(entry, true);
        }
        var resolvedHint =
          typeof hintOrBuilder === 'function' ? hintOrBuilder(data) : hintOrBuilder;
        if (resolvedHint) {
          setPopoverHint(resolvedHint, 3200);
        } else if (popoverOpen) {
          renderPopover();
        }
      })
      .catch(function (err) {
        popoverBusy = false;
        setPopoverHint('操作失败：' + ((err && err.message) || '请稍后重试'), 3500);
      });
  }

  function renderPopover() {
    if (!popoverOpen || !popoverShadow || !popoverAnchorPill) return;
    var root = popoverShadow.querySelector('.pop-root');
    if (!root) return;

    var entry = popoverAnchorPill;
    var snap = entry.snapshot || null;
    var resolved = (snap && snap.resolved) || null;
    var ds = (snap && snap.deliveryStatus) || null;
    var cards = (snap && snap.cards) || { characters: [], users: [] };
    var favorites = (snap && Array.isArray(snap.favorites) && snap.favorites) || [];
    var bindings = (snap && snap.bindings) || {};
    var mem = (snap && snap.memorySummary) || {};
    var convId = entry.conversationId || (snap && snap.conversationId) || '';
    var workspacePath = (snap && snap.workspacePath) || '';
    var activeScope = convId ? 'conversation' : 'global';
    var convBinding = (convId && bindings.conversations && bindings.conversations[convId]) || null;

    var hasConvCharOverride = Boolean(convBinding && Object.prototype.hasOwnProperty.call(convBinding, 'characterId'));
    var hasConvUserOverride = Boolean(convBinding && Object.prototype.hasOwnProperty.call(convBinding, 'userId'));
    var currentCharId = resolved ? resolved.characterId : null;
    var currentUserId = resolved ? resolved.userId : null;
    var isActive = Boolean(resolved && resolved.active);
    var isPaused = Boolean(resolved && resolved.paused);
    var isImmersive = Boolean(resolved && resolved.mode === 'immersive');

    while (root.firstChild) root.removeChild(root.firstChild);

    var cardEl = document.createElement('div');
    cardEl.className = 'pop-card';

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
    titleEl.textContent = buildPairTitle(resolved);
    titleCol.appendChild(titleEl);

    var subEl = document.createElement('div');
    subEl.className = 'pop-sub';
    var srcPill = document.createElement('span');
    srcPill.className = 'src-pill';
    srcPill.textContent = sourceLabel(resolved && resolved.source);
    subEl.appendChild(srcPill);

    var stateText = document.createElement('span');
    stateText.textContent = isPaused
      ? '已暂停 (OOC)'
      : isActive
        ? (isImmersive ? '沉浸扮演' : '伴生工作')
        : '原版助手';
    subEl.appendChild(stateText);

    if (ds && ds.label) {
      var delivEl = document.createElement('span');
      delivEl.className = 'deliv-pill';
      delivEl.setAttribute('data-tone', ds.tone || 'muted');
      delivEl.textContent = ds.label;
      if (ds.detail) delivEl.title = ds.detail;
      subEl.appendChild(delivEl);
    }

    if (mem && mem.pendingReflection) {
      var refTag = document.createElement('span');
      refTag.className = 'reflect-tag';
      refTag.textContent = '● 待反思';
      subEl.appendChild(refTag);
    }

    titleCol.appendChild(subEl);
    statusRow.appendChild(titleCol);
    header.appendChild(statusRow);

    // Quick action buttons
    var actionsRow = document.createElement('div');
    actionsRow.className = 'pop-quick-actions';

    var modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'act-btn' + (isImmersive ? ' is-active' : '');
    modeBtn.disabled = popoverBusy || !currentCharId;
    modeBtn.textContent = isImmersive ? '🎭 沉浸' : '🤝 伴生';
    modeBtn.title = isImmersive ? '切换为伴生工作模式' : '切换为沉浸扮演模式';
    modeBtn.addEventListener('click', function () {
      var nextMode = isImmersive ? 'companion' : 'immersive';
      runPopoverMutation(
        entry,
        function () {
          return callRpc('binding.set', {
            scope: activeScope,
            conversationId: convId,
            workspacePath: workspacePath,
            patch: { mode: nextMode },
          });
        },
        function (data) {
          return buildMutationHint(
            '已切换为' + (nextMode === 'immersive' ? '沉浸' : '伴生') + '模式',
            data
          );
        }
      );
    });
    actionsRow.appendChild(modeBtn);

    var pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'act-btn' + (isPaused ? ' is-active' : '');
    pauseBtn.disabled = popoverBusy || !convId;
    pauseBtn.textContent = isPaused ? '▶ 恢复' : '⏸ 暂停';
    pauseBtn.title = convId ? (isPaused ? '恢复当前对话灵魂扮演' : '临时暂停当前对话 (OOC)') : '进入具体对话后可暂停';
    pauseBtn.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return callRpc('binding.set', {
            scope: 'conversation',
            conversationId: convId,
            workspacePath: workspacePath,
            patch: { paused: !isPaused },
          });
        },
        function (data) {
          return buildMutationHint(!isPaused ? '已暂停扮演（OOC）' : '已恢复灵魂扮演', data);
        }
      );
    });
    actionsRow.appendChild(pauseBtn);

    var reanchorBtn = document.createElement('button');
    reanchorBtn.type = 'button';
    reanchorBtn.className = 'act-btn';
    reanchorBtn.disabled = popoverBusy || !convId || !isActive;
    reanchorBtn.textContent = '🔄 巩固';
    reanchorBtn.title = convId ? '在下一轮重新注入完整灵魂包' : '进入具体对话后可巩固';
    reanchorBtn.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return callRpc('conversation.reanchor', {
            conversationId: convId,
            workspacePath: workspacePath,
          });
        },
        '已安排下一轮重新巩固灵魂'
      );
    });
    actionsRow.appendChild(reanchorBtn);

    header.appendChild(actionsRow);
    cardEl.appendChild(header);

    // --- Body ---
    var body = document.createElement('div');
    body.className = 'pop-body';

    // 1. Favorites row
    if (favorites.length > 0) {
      var favSec = document.createElement('div');
      var favHead = document.createElement('div');
      favHead.className = 'sec-head';
      favHead.textContent = '⭐ 常用搭配';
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
          txt.textContent = fav.label || '常用搭配';
          chip.appendChild(txt);
          chip.addEventListener('click', function () {
            runPopoverMutation(
              entry,
              function () {
                return callRpc('favorites.apply', {
                  id: fav.id,
                  scope: activeScope,
                  conversationId: convId,
                  workspacePath: workspacePath,
                });
              },
              function (data) {
                return buildMutationHint('已应用「' + (fav.label || '常用搭配') + '」', data);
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
    charHeadLeft.textContent = '角色卡';
    var charHeadRight = document.createElement('span');
    charHeadRight.textContent = activeScope === 'conversation' ? '作用：本对话' : '作用：全局';
    charHead.appendChild(charHeadLeft);
    charHead.appendChild(charHeadRight);
    charSec.appendChild(charHead);

    var charGrid = document.createElement('div');
    charGrid.className = 'chip-grid';

    if (activeScope === 'conversation') {
      var inhChar = document.createElement('button');
      inhChar.type = 'button';
      inhChar.className = 'chip' + (!hasConvCharOverride ? ' is-selected' : '');
      inhChar.disabled = popoverBusy;
      inhChar.textContent = '↩ 继承上级';
      inhChar.addEventListener('click', function () {
        runPopoverMutation(
          entry,
          function () {
            return callRpc('binding.set', {
              scope: 'conversation',
              conversationId: convId,
              workspacePath: workspacePath,
              patch: { characterId: INHERIT_SENTINEL },
            });
          },
          function (data) {
            return buildMutationHint('角色卡已恢复继承上级', data);
          }
        );
      });
      charGrid.appendChild(inhChar);
    }

    var noneChar = document.createElement('button');
    noneChar.type = 'button';
    var isExplicitNoneChar = activeScope === 'conversation'
      ? (hasConvCharOverride && convBinding.characterId === null)
      : !currentCharId;
    noneChar.className = 'chip' + (isExplicitNoneChar ? ' is-selected' : '');
    noneChar.disabled = popoverBusy;
    noneChar.textContent = '✦ 无卡原版';
    noneChar.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return callRpc('binding.set', {
            scope: activeScope,
            conversationId: convId,
            workspacePath: workspacePath,
            patch: { characterId: null },
          });
        },
        function (data) {
          return buildMutationHint('已切换为无卡原版', data);
        }
      );
    });
    charGrid.appendChild(noneChar);

    var charList = Array.isArray(cards.characters) ? cards.characters : [];
    for (var ci = 0; ci < charList.length; ci += 1) {
      (function (card) {
        var chip = document.createElement('button');
        chip.type = 'button';
        var selected = activeScope === 'conversation'
          ? (hasConvCharOverride && convBinding.characterId === card.id)
          : currentCharId === card.id;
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
              return callRpc('binding.set', {
                scope: activeScope,
                conversationId: convId,
                workspacePath: workspacePath,
                patch: { characterId: card.id },
              });
            },
            function (data) {
              return buildMutationHint('已选择「' + (card.name || card.id) + '」', data);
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
    userHead.textContent = '用户卡';
    userSec.appendChild(userHead);

    var userGrid = document.createElement('div');
    userGrid.className = 'chip-grid';

    if (activeScope === 'conversation') {
      var inhUser = document.createElement('button');
      inhUser.type = 'button';
      inhUser.className = 'chip' + (!hasConvUserOverride ? ' is-selected' : '');
      inhUser.disabled = popoverBusy;
      inhUser.textContent = '↩ 继承上级';
      inhUser.addEventListener('click', function () {
        runPopoverMutation(
          entry,
          function () {
            return callRpc('binding.set', {
              scope: 'conversation',
              conversationId: convId,
              workspacePath: workspacePath,
              patch: { userId: INHERIT_SENTINEL },
            });
          },
          function (data) {
            return buildMutationHint('用户卡已恢复继承上级', data);
          }
        );
      });
      userGrid.appendChild(inhUser);
    }

    var noneUser = document.createElement('button');
    noneUser.type = 'button';
    var isExplicitNoneUser = activeScope === 'conversation'
      ? (hasConvUserOverride && convBinding.userId === null)
      : !currentUserId;
    noneUser.className = 'chip' + (isExplicitNoneUser ? ' is-selected' : '');
    noneUser.disabled = popoverBusy;
    noneUser.textContent = '✦ 无卡原版';
    noneUser.addEventListener('click', function () {
      runPopoverMutation(
        entry,
        function () {
          return callRpc('binding.set', {
            scope: activeScope,
            conversationId: convId,
            workspacePath: workspacePath,
            patch: { userId: null },
          });
        },
        function (data) {
          return buildMutationHint('已清除用户卡', data);
        }
      );
    });
    userGrid.appendChild(noneUser);

    var userList = Array.isArray(cards.users) ? cards.users : [];
    for (var ui = 0; ui < userList.length; ui += 1) {
      (function (card) {
        var chip = document.createElement('button');
        chip.type = 'button';
        var selected = activeScope === 'conversation'
          ? (hasConvUserOverride && convBinding.userId === card.id)
          : currentUserId === card.id;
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
              return callRpc('binding.set', {
                scope: activeScope,
                conversationId: convId,
                workspacePath: workspacePath,
                patch: { userId: card.id },
              });
            },
            function (data) {
              return buildMutationHint('已选择用户卡「' + (card.name || card.id) + '」', data);
            }
          );
        });
        userGrid.appendChild(chip);
      })(userList[ui]);
    }

    userSec.appendChild(userGrid);
    body.appendChild(userSec);
    cardEl.appendChild(body);

    // Optional inline status hint
    if (popoverHint) {
      var hintEl = document.createElement('div');
      hintEl.className = 'pop-hint';
      hintEl.textContent = popoverHint;
      cardEl.appendChild(hintEl);
    }

    // --- Bottom Jump Bar ---
    var footerBar = document.createElement('div');
    footerBar.className = 'pop-footer';

    var activeEditCard = (resolved && (resolved.character || resolved.user)) || null;
    if (activeEditCard && activeEditCard.id) {
      var editKind = resolved && resolved.character ? 'character' : 'user';
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'jump-btn';
      editBtn.textContent = '✏️ 修改当前卡';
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
            activateSoulStudioSurface();
          });
      });
      footerBar.appendChild(editBtn);
    }

    var newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'jump-btn';
    newBtn.textContent = '✨ AI 造卡';
    newBtn.addEventListener('click', function () {
      callRpc('studio.intent', {
        tab: 'library',
        action: 'ai-new',
        kind: 'character',
        conversationId: convId,
      })
        .catch(function () {})
        .finally(function () {
          activateSoulStudioSurface();
        });
    });
    footerBar.appendChild(newBtn);

    var openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'jump-btn is-primary';
    openBtn.textContent = '打开侧栏';
    openBtn.addEventListener('click', function () {
      callRpc('studio.intent', {
        tab: 'stage',
        conversationId: convId,
      })
        .catch(function () {})
        .finally(function () {
          activateSoulStudioSurface();
        });
    });
    footerBar.appendChild(openBtn);

    cardEl.appendChild(footerBar);
    root.appendChild(cardEl);

    positionPopover();
  }

  function removePillEntry(footer, entry) {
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
    fetchEntryState(entry, false);
    return entry;
  }

  function syncMount() {
    if (destroyed) return;
    var footers = findMainFooters();
    var activeSet = new Set(footers.map(function (it) { return it.footer; }));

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
          entry.conversationId = nextConvId;
          entry.snapshot = snapshotCache.get(nextConvId) || null;
          renderPillEntry(entry);
          fetchEntryState(entry, true);
        }
      }
      if (item.primary) primaryHost = entry.host;
    }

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

  function onRouteMaybeChanged() {
    var nextPath = String((window.location && window.location.pathname) || '');
    if (nextPath !== lastLocationPath) {
      lastLocationPath = nextPath;
      scheduleSync();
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
