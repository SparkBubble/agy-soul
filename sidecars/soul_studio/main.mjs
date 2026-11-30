#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  classifyTokenBudget,
  compileBadgeMarkdown,
  compileFullPrompt,
  estimateTokens,
} from '../../core/compiler.mjs';
import { computeDeliveryStatus } from '../../core/host-signals.mjs';
import {
  addJournalEntry,
  buildMemorySnapshot,
  deleteJournalEntry,
  getMemoryBundle,
  isPendingReflectionEffective,
  savePairCoreMemory,
  saveSharedMemory,
  togglePinJournalEntry,
  updateJournalEntry,
} from '../../core/memory.mjs';
import {
  getDataDir,
  isSafeAvatarFilename,
  isSafeReferenceFilename,
  normalizeWorkspacePath,
  resolveTranscriptPath,
} from '../../core/paths.mjs';
import { resolveEffectiveConfig, withMemoryHash } from '../../core/resolver.mjs';
import {
  bumpReanchorToken,
  deleteCard,
  getCard,
  getPair,
  listCards,
  manageFavorite,
  readBindings,
  readRuntime,
  readSettings,
  resolveAvatarPath,
  resolveReferencePath,
  saveAvatar,
  saveCard,
  savePair,
  saveSettings,
  seedExamplesIfNeeded,
  setBindingScope,
  stageReferenceImage,
  writeBindings,
} from '../../core/store.mjs';
import { createPillBridge } from './cdp_pill_bridge.mjs';
import { installAsyncHostRoutes, installEpipeGuard } from './host_bridge.mjs';
import {
  AVATAR_MIME_BY_EXT,
  getHeaderCaseInsensitive,
  jsonResponse,
  readHttpBody,
  safeTokenEquals,
} from './http_utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WEB_DIR = path.join(__dirname, 'web');
const MAX_JSON_BODY_BYTES = 6 * 1024 * 1024; // Accommodates 2MB base64 avatars + JSON envelope

const STATIC_ROUTES = Object.freeze({
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/styles.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/app.mjs': { file: 'app.mjs', contentType: 'application/javascript; charset=utf-8' },
  '/app.js': { file: 'app.mjs', contentType: 'application/javascript; charset=utf-8' },
});

/**
 * Lightweight `/preload.js` shim served ONLY in `--dev` / standalone HTTP mode.
 * In AGY managed mode, `sidecar_sdk` serves the host preload directly.
 */
export function buildDevPreloadScript({ defaultToken = '', defaultConversationId = '', defaultWorkspacePath = '' } = {}) {
  const cfg = JSON.stringify({
    token: String(defaultToken || ''),
    conversationId: String(defaultConversationId || ''),
    workspacePath: String(defaultWorkspacePath || ''),
  });
  return `(function () {
  var cfg = ${cfg};
  var params = new URLSearchParams(window.location.search);
  var token = params.get('token') || cfg.token || '';
  var conversationId = params.get('conversationId') || cfg.conversationId || '';
  var workspacePath = params.get('workspacePath') || cfg.workspacePath || '';
  var workspaceUris = workspacePath ? ['file://' + workspacePath] : [];
  var wsListeners = new Set();

  window.addEventListener('message', function (event) {
    if (!event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'theme-change') {
      var vars = (event.data.payload && event.data.payload.cssVariables) || {};
      Object.keys(vars).forEach(function (k) {
        document.documentElement.style.setProperty(k, vars[k]);
      });
    } else if (event.data.type === 'workspace-change') {
      var list = (event.data.payload && event.data.payload.workspaceUris) || [];
      workspaceUris = Array.isArray(list) ? list.slice() : [];
      wsListeners.forEach(function (fn) { try { fn(workspaceUris.slice()); } catch (_) {} });
    }
  });

  function sidecarFetch(url, options) {
    var init = Object.assign({}, options || {});
    var headers = new Headers(init.headers || {});
    if (token && !headers.has('X-Sidecar-Token')) {
      headers.set('X-Sidecar-Token', token);
    }
    if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    init.headers = headers;
    return window.fetch(url, init);
  }

  if (!window.sidecar) {
    window.sidecar = {
      devMode: true,
      token: token,
      conversationId: conversationId,
      fetch: sidecarFetch,
      getWorkspaceUris: function () { return Promise.resolve(workspaceUris.slice()); },
      onWorkspaceChange: function (fn) {
        if (typeof fn !== 'function') return function () {};
        wsListeners.add(fn);
        return function () { wsListeners.delete(fn); };
      },
      ui: {
        toggleAuxPane: function () {}
      }
    };
  }
})();
`;
}

function classifyDomainError(err) {
  const msg = String(err?.message || 'Internal server error');
  if (err?.status && Number.isInteger(err.status)) {
    return { status: err.status, code: err.code || 'ERROR', error: msg };
  }
  if (/not found/i.test(msg)) {
    return { status: 404, code: 'NOT_FOUND', error: msg };
  }
  if (/exceeds maximum size|2mb/i.test(msg)) {
    return { status: 413, code: 'PAYLOAD_TOO_LARGE', error: msg };
  }
  if (
    /invalid|required|unsupported|unsafe|mismatch|limit reached|must be|decoded to empty|cannot be empty|empty/i.test(
      msg,
    )
  ) {
    return { status: 400, code: 'BAD_REQUEST', error: msg };
  }
  return { status: 500, code: 'INTERNAL_ERROR', error: msg };
}

function decorateCard(card) {
  if (!card) return null;
  return {
    ...card,
    avatarUrl: card.avatar ? `/api/avatar?file=${encodeURIComponent(card.avatar)}` : '',
  };
}

function listDecoratedCards(storeOpts) {
  return {
    characters: listCards('character', storeOpts).map(decorateCard),
    users: listCards('user', storeOpts).map(decorateCard),
  };
}

/**
 * Create the modular Soul Studio controller shared by:
 * - `SidecarApp` (managed AGY mode)
 * - `node:http` fallback server (`--dev` mode)
 * - `handleStudioRequest` / `inject()` (deterministic unit tests)
 *
 * Clean extension hook: pass `extraPostRoutes` (or register routes onto `postRoutes`)
 * in Stage 4B to mount `/api/memory/get` and `/api/memory/save`.
 *
 * @param {{ dataDir?: string, env?: Record<string, string | undefined>, token?: string, webDir?: string, defaultConversationId?: string, defaultWorkspacePath?: string, serveDevPreload?: boolean, pillBridge?: any, extraPostRoutes?: Record<string, Function> }} [opts]
 */
export function createStudioController(opts = {}) {
  const env = opts.env ?? process.env;
  const storeOpts = {
    ...(opts.dataDir ? { dataDir: opts.dataDir } : {}),
    env,
  };
  const webDir = opts.webDir ? path.resolve(opts.webDir) : DEFAULT_WEB_DIR;
  const requiredToken =
    opts.token !== undefined ? String(opts.token || '') : String(env?.ANTIGRAVITY_SIDECAR_UI_TOKEN || '');
  const defaultConversationId = String(opts.defaultConversationId || '');
  const defaultWorkspacePath = normalizeWorkspacePath(opts.defaultWorkspacePath || '');
  const serveDevPreload = Boolean(opts.serveDevPreload);
  let activePillBridge = opts.pillBridge ?? null;

  let seededOnce = false;

  function buildFallbackPillStatus(settings) {
    const enabled = settings?.composerPillEnabled !== false;
    return {
      enabled,
      state: enabled ? 'standby' : 'disabled',
      bridgeUrl: '',
      cdpPort: null,
      targetCount: 0,
      connectedClients: 0,
      lastError: '',
      lastAttachAt: null,
    };
  }

  function getCurrentPillStatus(settings = readSettings(storeOpts)) {
    if (activePillBridge && typeof activePillBridge.getStatus === 'function') {
      try {
        const status = activePillBridge.getStatus();
        if (status && typeof status === 'object') return status;
      } catch {
        // Fall back safely when bridge status lookup throws
      }
    }
    return buildFallbackPillStatus(settings);
  }

  function notifyPillBridge(route, detail = {}) {
    try {
      activePillBridge?.notifyStateChanged?.({ route, ...detail });
    } catch {
      // Fail-open: never fail Studio API writes when bridge notification throws
    }
  }

  function ensureSeededOnce() {
    if (seededOnce) return;
    seedExamplesIfNeeded(storeOpts);
    seededOnce = true;
  }

  function recordReflectionAck(conversationId) {
    const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
    if (!convId) return readBindings(storeOpts);
    const bindings = readBindings(storeOpts);
    const prev = bindings.conversations[convId] ? { ...bindings.conversations[convId] } : {};
    const nowIso = new Date().toISOString();
    prev.reflectionAckAt = nowIso;
    prev.updatedAt = nowIso;
    bindings.conversations[convId] = prev;
    return writeBindings(bindings, storeOpts);
  }

  function resolveMemoryContext(body = {}) {
    const convId =
      body?.conversationId === undefined
        ? defaultConversationId
        : typeof body.conversationId === 'string'
          ? body.conversationId.trim()
          : '';
    const runtime = convId ? readRuntime(convId, storeOpts) : null;
    const wsPath = normalizeWorkspacePath(
      (typeof body?.workspacePath === 'string' && body.workspacePath.trim()
        ? body.workspacePath.trim()
        : '') ||
        runtime?.workspacePath ||
        defaultWorkspacePath,
    );
    const settings = readSettings(storeOpts);
    const bindings = readBindings(storeOpts);
    const resolved = resolveEffectiveConfig({
      conversationId: convId,
      workspacePath: wsPath,
      bindings,
      settings,
      opts: storeOpts,
    });
    const characterId =
      body?.characterId !== undefined
        ? typeof body.characterId === 'string' && body.characterId.trim()
          ? body.characterId.trim()
          : null
        : resolved.characterId;
    const userId =
      body?.userId !== undefined
        ? typeof body.userId === 'string' && body.userId.trim()
          ? body.userId.trim()
          : null
        : resolved.userId;

    return { convId, wsPath, runtime, settings, bindings, resolved, characterId, userId };
  }

  function compilePromptBundle({
    resolved,
    settings,
    runtime,
    temporalAwareness = settings.temporalAwareness,
    includeMemory = true,
  }) {
    const effectiveSettings = includeMemory === false ? { ...settings, memoryEnabled: false } : settings;
    const memorySnapshot = resolved.active
      ? buildMemorySnapshot({ resolved, settings: effectiveSettings, opts: storeOpts })
      : {
          enabled: Boolean(effectiveSettings.memoryEnabled),
          memoryBlock: '',
          memorySnapshotHash: '',
          includedIds: [],
          charCount: 0,
          truncated: false,
          stats: {
            sharedIncluded: false,
            coreIncluded: false,
            pinnedIncluded: 0,
            recentIncluded: 0,
          },
        };

    const effectiveResolved = withMemoryHash(resolved, memorySnapshot.memorySnapshotHash);
    const promptText = effectiveResolved.active
      ? compileFullPrompt(effectiveResolved, {
          lastInteractionAt: runtime?.lastInteractionAt || null,
          temporalAwareness,
          reunionGapMinutes: settings.reunionGapMinutes,
          memoryBlock: memorySnapshot.memoryBlock || '',
        })
      : '';
    const charCount = promptText.length;
    const estimatedTokens = estimateTokens(promptText);
    const tokenLevel = classifyTokenBudget(estimatedTokens);
    const badgeMarkdown = effectiveResolved.active
      ? compileBadgeMarkdown({
          type: 'full',
          resolved: effectiveResolved,
          reason: 'init',
          extra: { memoryIncluded: Boolean(memorySnapshot.memoryBlock) },
          lang: settings.language,
        })
      : compileBadgeMarkdown({
          type: 'clear',
          resolved: effectiveResolved,
          reason: effectiveResolved.paused ? 'paused' : 'default',
          lang: settings.language,
        });

    return {
      resolved: effectiveResolved,
      memorySnapshot,
      promptText,
      charCount,
      estimatedTokens,
      tokenLevel,
      badgeMarkdown,
    };
  }

  function buildBootstrapSnapshot({ conversationId, workspacePath = '' } = {}) {
    const convId =
      conversationId === undefined
        ? defaultConversationId
        : typeof conversationId === 'string'
          ? conversationId.trim()
          : '';
    const runtime = convId ? readRuntime(convId, storeOpts) : null;
    const effWorkspacePath = normalizeWorkspacePath(
      (typeof workspacePath === 'string' && workspacePath.trim() ? workspacePath.trim() : '') ||
        runtime?.workspacePath ||
        defaultWorkspacePath,
    );

    const settings = readSettings(storeOpts);
    const bindings = readBindings(storeOpts);
    const baseResolved = resolveEffectiveConfig({
      conversationId: convId,
      workspacePath: effWorkspacePath,
      bindings,
      settings,
      opts: storeOpts,
    });

    const compiled = compilePromptBundle({
      resolved: baseResolved,
      settings,
      runtime,
    });
    const resolved = compiled.resolved;
    const transcriptPath = convId ? resolveTranscriptPath(convId, {}, env) : '';
    const deliveryStatus = computeDeliveryStatus({
      resolved,
      runtime,
      transcriptPath,
    });

    const decoratedResolved = {
      ...resolved,
      character: decorateCard(resolved.character),
      user: decorateCard(resolved.user),
    };

    const cards = listDecoratedCards(storeOpts);
    const memoryBundle = getMemoryBundle(
      { characterId: resolved.characterId, userId: resolved.userId },
      storeOpts,
    );
    const pendingReflection = isPendingReflectionEffective({
      runtime,
      bindings,
      characterId: resolved.characterId,
      userId: resolved.userId,
      opts: storeOpts,
    });

    const pillStatus = getCurrentPillStatus(settings);
    let hasPendingIntent = false;
    try {
      hasPendingIntent = Boolean(activePillBridge?.peekIntent?.());
    } catch {
      hasPendingIntent = false;
    }

    return {
      ok: true,
      conversationId: convId,
      workspacePath: effWorkspacePath,
      resolved: decoratedResolved,
      deliveryStatus,
      bindings,
      runtime,
      cards,
      pair: resolved.pair,
      favorites: bindings.favorites,
      settings,
      pillStatus,
      hasPendingIntent,
      dataDir: getDataDir(storeOpts),
      charCount: compiled.charCount,
      estimatedTokens: compiled.estimatedTokens,
      tokenLevel: compiled.tokenLevel,
      badgeMarkdown: compiled.badgeMarkdown,
      previewMetrics: {
        charCount: compiled.charCount,
        estimatedTokens: compiled.estimatedTokens,
        tokenLevel: compiled.tokenLevel,
      },
      memorySummary: {
        enabled: Boolean(settings.memoryEnabled),
        phase2Ready: true,
        pendingReflection: Boolean(pendingReflection),
        sharedChars: memoryBundle.stats?.sharedChars ?? 0,
        coreChars: memoryBundle.stats?.coreChars ?? 0,
        journalCount: memoryBundle.stats?.journalCount ?? 0,
        pinnedCount: memoryBundle.stats?.pinnedCount ?? 0,
        latestUpdatedAt: memoryBundle.stats?.latestUpdatedAt ?? '',
      },
    };
  }

  function buildPreview(payload = {}) {
    const settings = readSettings(storeOpts);
    const bindings = readBindings(storeOpts);
    const convId =
      payload.conversationId === undefined
        ? defaultConversationId
        : typeof payload.conversationId === 'string'
          ? payload.conversationId.trim()
          : '';
    const runtime = convId ? readRuntime(convId, storeOpts) : null;
    const wsPath = normalizeWorkspacePath(payload.workspacePath || runtime?.workspacePath || '');

    const hasExplicitOverrides =
      payload.characterId !== undefined ||
      payload.userId !== undefined ||
      payload.mode !== undefined ||
      payload.pairBody !== undefined;

    let baseResolved;
    if (hasExplicitOverrides) {
      const inheritedResolved = convId || wsPath
        ? resolveEffectiveConfig({
            conversationId: convId,
            workspacePath: wsPath,
            bindings,
            settings,
            opts: storeOpts,
          })
        : null;

      const charId =
        payload.characterId !== undefined
          ? payload.characterId || null
          : inheritedResolved?.characterId ?? null;
      const userId =
        payload.userId !== undefined ? payload.userId || null : inheritedResolved?.userId ?? null;

      const character = typeof charId === 'string' && charId ? getCard('character', charId, storeOpts) : null;
      const user = typeof userId === 'string' && userId ? getCard('user', userId, storeOpts) : null;
      const mode = character
        ? payload.mode === 'immersive' || payload.mode === 'companion'
          ? payload.mode
          : payload.mode === null
            ? character.defaultMode || 'companion'
            : inheritedResolved?.mode && payload.characterId === undefined
              ? inheritedResolved.mode
              : character.defaultMode || 'companion'
        : 'companion';

      let pair = null;
      if (character && user) {
        if (typeof payload.pairBody === 'string') {
          pair = { characterId: character.id, userId: user.id, body: payload.pairBody };
        } else {
          pair = getPair(character.id, user.id, storeOpts);
        }
      }

      const active = Boolean(character || user);
      baseResolved = {
        active,
        paused: false,
        conversationId: convId,
        workspacePath: wsPath,
        characterId: character?.id ?? null,
        userId: user?.id ?? null,
        mode,
        character,
        user,
        pair,
        source: 'preview',
        sources: { character: 'preview', user: 'preview', mode: 'preview' },
        warnings: [],
      };
    } else {
      baseResolved = resolveEffectiveConfig({
        conversationId: convId,
        workspacePath: wsPath || defaultWorkspacePath,
        bindings,
        settings,
        opts: storeOpts,
      });
    }

    const temporalAwareness =
      typeof payload.includeTemporal === 'boolean'
        ? payload.includeTemporal
        : settings.temporalAwareness;

    const compiled = compilePromptBundle({
      resolved: baseResolved,
      settings,
      runtime,
      temporalAwareness,
      includeMemory: payload.includeMemory !== false,
    });

    return {
      ok: true,
      active: compiled.resolved.active,
      paused: Boolean(compiled.resolved.paused),
      promptText: compiled.promptText,
      charCount: compiled.charCount,
      estimatedTokens: compiled.estimatedTokens,
      tokenLevel: compiled.tokenLevel,
      badgeMarkdown: compiled.badgeMarkdown,
      memorySnapshot: {
        enabled: compiled.memorySnapshot.enabled,
        charCount: compiled.memorySnapshot.charCount,
        includedIds: compiled.memorySnapshot.includedIds,
        truncated: compiled.memorySnapshot.truncated,
        memorySnapshotHash: compiled.memorySnapshot.memorySnapshotHash,
        stats: compiled.memorySnapshot.stats,
      },
      resolved: {
        ...compiled.resolved,
        character: decorateCard(compiled.resolved.character),
        user: decorateCard(compiled.resolved.user),
      },
    };
  }

  /**
   * Declarative POST route map.
   * Stage 4B adds `/api/memory/get` and `/api/memory/save` right here.
   *
   * @type {Map<string, (body: any) => Promise<any> | any>}
   */
  const postRoutes = new Map([
    [
      '/api/bootstrap',
      (body = {}) => {
        ensureSeededOnce();
        return buildBootstrapSnapshot({
          conversationId: body.conversationId,
          workspacePath: body.workspacePath,
        });
      },
    ],
    [
      '/api/binding/set',
      (body = {}) => {
        if (!body || typeof body !== 'object') {
          throw Object.assign(new Error('Request body must be a JSON object'), { status: 400 });
        }
        setBindingScope(
          {
            scope: body.scope,
            conversationId: body.conversationId,
            workspacePath: body.workspacePath,
            patch: body.patch,
          },
          storeOpts,
        );
        notifyPillBridge('/api/binding/set', {
          scope: body.scope,
          conversationId: body.conversationId || '',
        });
        return buildBootstrapSnapshot({
          conversationId: body.conversationId,
          workspacePath: body.workspacePath,
        });
      },
    ],
    [
      '/api/conversation/reanchor',
      (body = {}) => {
        const convId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
        if (!convId) {
          throw Object.assign(new Error('conversationId is required for reanchor'), { status: 400 });
        }
        const res = bumpReanchorToken(convId, storeOpts);
        notifyPillBridge('/api/conversation/reanchor', { conversationId: convId });
        const snapshot = buildBootstrapSnapshot({
          conversationId: convId,
          workspacePath: body.workspacePath,
        });
        return {
          ...snapshot,
          reanchorToken: res.reanchorToken,
        };
      },
    ],
    [
      '/api/favorites/save',
      (body = {}) => {
        const result = manageFavorite(
          {
            action: body?.action,
            favorite: body?.favorite,
            id: body?.id,
            scope: body?.scope,
            conversationId: body?.conversationId,
            workspacePath: body?.workspacePath,
          },
          storeOpts,
        );
        notifyPillBridge('/api/favorites/save', {
          action: body?.action,
          conversationId: body?.conversationId || '',
        });
        const snapshot = buildBootstrapSnapshot({
          conversationId: body?.conversationId,
          workspacePath: body?.workspacePath,
        });
        return {
          ...snapshot,
          action: body?.action,
          ...(result.favorite ? { favorite: result.favorite } : {}),
          ...(typeof result.deleted === 'boolean' ? { deleted: result.deleted } : {}),
        };
      },
    ],
    [
      '/api/cards/get',
      (body = {}) => {
        const kind = body?.kind;
        const id = body?.id;
        if (kind !== 'character' && kind !== 'user') {
          throw Object.assign(new Error(`Invalid card kind: ${String(kind)}`), { status: 400 });
        }
        if (typeof id !== 'string' || !id.trim()) {
          throw Object.assign(new Error('Card id is required'), { status: 400 });
        }
        const card = getCard(kind, id.trim(), storeOpts);
        if (!card) {
          throw Object.assign(new Error(`Card not found: ${kind}/${id}`), { status: 404 });
        }
        return {
          ok: true,
          card: decorateCard(card),
          rawMarkdown: card.rawMarkdown,
        };
      },
    ],
    [
      '/api/cards/save',
      (body = {}) => {
        const kind = body?.kind;
        const saved = saveCard(
          kind,
          {
            id: body?.id,
            rawMarkdown: body?.rawMarkdown,
            meta: body?.meta,
            body: body?.body,
            createNew: Boolean(body?.createNew),
          },
          storeOpts,
        );
        notifyPillBridge('/api/cards/save', { kind, id: saved.id });
        return {
          ok: true,
          card: decorateCard(saved),
          cards: listDecoratedCards(storeOpts),
        };
      },
    ],
    [
      '/api/cards/delete',
      (body = {}) => {
        const kind = body?.kind;
        const id = body?.id;
        const result = deleteCard(kind, id, storeOpts);
        notifyPillBridge('/api/cards/delete', { kind, id });
        return {
          ok: true,
          deleted: result.deleted,
          removedAvatar: result.removedAvatar,
          prunedBindings: result.prunedBindings,
          cards: listDecoratedCards(storeOpts),
          bindings: readBindings(storeOpts),
        };
      },
    ],
    [
      '/api/pair/save',
      (body = {}) => {
        const pair = savePair(body?.characterId, body?.userId, body?.body ?? '', storeOpts);
        notifyPillBridge('/api/pair/save', {
          characterId: pair.characterId,
          userId: pair.userId,
        });
        return {
          ok: true,
          pair,
        };
      },
    ],
    [
      '/api/avatar/upload',
      (body = {}) => {
        const result = saveAvatar(
          {
            kind: body?.kind,
            id: body?.id,
            mimeType: body?.mimeType ?? '',
            base64: body?.base64,
          },
          storeOpts,
        );
        notifyPillBridge('/api/avatar/upload', { kind: body?.kind, id: body?.id });
        return {
          ok: true,
          fileName: result.fileName,
          mimeType: result.mimeType,
          size: result.size,
          url: `/api/avatar?file=${encodeURIComponent(result.fileName)}`,
          card: decorateCard(result.card),
          cards: listDecoratedCards(storeOpts),
        };
      },
    ],
    [
      '/api/cards/stage-reference',
      (body = {}) => {
        const result = stageReferenceImage(
          {
            mimeType: body?.mimeType ?? '',
            base64: body?.base64,
          },
          storeOpts,
        );
        return {
          ok: true,
          fileName: result.fileName,
          filePath: result.filePath,
          mimeType: result.mimeType,
          size: result.size,
          url: `/api/reference?file=${encodeURIComponent(result.fileName)}`,
        };
      },
    ],
    [
      '/api/preview',
      (body = {}) => buildPreview(body),
    ],
    [
      '/api/settings/save',
      async (body = {}) => {
        if (!body || typeof body !== 'object' || !body.patch || typeof body.patch !== 'object' || Array.isArray(body.patch)) {
          throw Object.assign(new Error('patch object is required'), { status: 400 });
        }
        const settings = saveSettings(body.patch, storeOpts);
        if (Object.prototype.hasOwnProperty.call(body.patch, 'composerPillEnabled')) {
          try {
            await activePillBridge?.setEnabled?.(Boolean(settings.composerPillEnabled));
          } catch {
            // Fail-open: settings are saved even if live CDP pill toggle fails
          }
        }
        notifyPillBridge('/api/settings/save');
        return {
          ok: true,
          settings,
          pillStatus: getCurrentPillStatus(settings),
        };
      },
    ],
    [
      '/api/pill/status',
      async (body = {}) => {
        const action =
          body?.action === undefined || body?.action === null || body?.action === ''
            ? 'status'
            : String(body.action).trim();
        if (action !== 'status' && action !== 'reattach') {
          throw Object.assign(new Error(`Invalid pill action: ${action}`), { status: 400 });
        }
        const settings = readSettings(storeOpts);
        let pillStatus = null;
        if (activePillBridge) {
          pillStatus =
            action === 'reattach'
              ? await activePillBridge.reattach?.()
              : activePillBridge.getStatus?.();
        }
        return {
          ok: true,
          pillStatus: pillStatus && typeof pillStatus === 'object' ? pillStatus : buildFallbackPillStatus(settings),
        };
      },
    ],
    [
      '/api/intent/consume',
      () => {
        let intent = null;
        try {
          intent = activePillBridge?.consumeIntent?.() ?? null;
        } catch {
          intent = null;
        }
        return {
          ok: true,
          intent,
        };
      },
    ],
    [
      '/api/memory/get',
      (body = {}) => {
        const ctx = resolveMemoryContext(body);
        const bundle = getMemoryBundle(
          { characterId: ctx.characterId, userId: ctx.userId },
          storeOpts,
        );
        const pendingReflection = isPendingReflectionEffective({
          runtime: ctx.runtime,
          bindings: ctx.bindings,
          characterId: ctx.characterId,
          userId: ctx.userId,
          opts: storeOpts,
        });
        return {
          ok: true,
          bundle,
          pendingReflection: Boolean(pendingReflection),
        };
      },
    ],
    [
      '/api/memory/save',
      (body = {}) => {
        const target = typeof body?.target === 'string' ? body.target.trim() : '';
        const allowedTargets = new Set([
          'shared',
          'core',
          'journal_add',
          'journal_update',
          'journal_delete',
          'journal_pin',
          'ack_reflection',
        ]);
        if (!allowedTargets.has(target)) {
          throw Object.assign(new Error(`Invalid memory save target: ${String(target)}`), {
            status: 400,
          });
        }

        const ctx = resolveMemoryContext(body);
        let actionResult = null;

        if (target === 'shared') {
          if (!ctx.userId) {
            throw Object.assign(new Error('userId is required for shared memory'), { status: 400 });
          }
          actionResult = saveSharedMemory(ctx.userId, String(body.content ?? ''), storeOpts);
        } else if (target === 'core') {
          if (!ctx.characterId || !ctx.userId) {
            throw Object.assign(new Error('characterId and userId are required for core memory'), {
              status: 400,
            });
          }
          actionResult = savePairCoreMemory(
            ctx.characterId,
            ctx.userId,
            String(body.content ?? ''),
            storeOpts,
          );
        } else if (target === 'journal_add') {
          if (!ctx.characterId || !ctx.userId) {
            throw Object.assign(
              new Error('characterId and userId are required for journal entries'),
              { status: 400 },
            );
          }
          actionResult = addJournalEntry(
            ctx.characterId,
            ctx.userId,
            {
              content: String(body.content ?? ''),
              ...(body.date !== undefined ? { date: body.date } : {}),
              pinned: Boolean(body.pinned),
              tags: body.tags ?? [],
              conv: typeof body.conv === 'string' ? body.conv : ctx.convId,
            },
            storeOpts,
          );
        } else if (target === 'journal_update') {
          if (!ctx.characterId || !ctx.userId) {
            throw Object.assign(
              new Error('characterId and userId are required for journal entries'),
              { status: 400 },
            );
          }
          const entryId = typeof body.id === 'string' ? body.id.trim() : '';
          if (!entryId) {
            throw Object.assign(new Error('id is required for journal_update'), { status: 400 });
          }
          const patch =
            body.patch && typeof body.patch === 'object' && !Array.isArray(body.patch)
              ? body.patch
              : {
                  ...(body.content !== undefined ? { content: body.content } : {}),
                  ...(body.date !== undefined ? { date: body.date } : {}),
                  ...(body.pinned !== undefined ? { pinned: Boolean(body.pinned) } : {}),
                  ...(body.tags !== undefined ? { tags: body.tags } : {}),
                  ...(body.conv !== undefined ? { conv: body.conv } : {}),
                };
          actionResult = updateJournalEntry(ctx.characterId, ctx.userId, entryId, patch, storeOpts);
        } else if (target === 'journal_delete') {
          if (!ctx.characterId || !ctx.userId) {
            throw Object.assign(
              new Error('characterId and userId are required for journal entries'),
              { status: 400 },
            );
          }
          const entryId = typeof body.id === 'string' ? body.id.trim() : '';
          if (!entryId) {
            throw Object.assign(new Error('id is required for journal_delete'), { status: 400 });
          }
          actionResult = deleteJournalEntry(ctx.characterId, ctx.userId, entryId, storeOpts);
        } else if (target === 'journal_pin') {
          if (!ctx.characterId || !ctx.userId) {
            throw Object.assign(
              new Error('characterId and userId are required for journal entries'),
              { status: 400 },
            );
          }
          const entryId = typeof body.id === 'string' ? body.id.trim() : '';
          if (!entryId) {
            throw Object.assign(new Error('id is required for journal_pin'), { status: 400 });
          }
          actionResult = togglePinJournalEntry(
            ctx.characterId,
            ctx.userId,
            entryId,
            typeof body.pinned === 'boolean' ? body.pinned : undefined,
            storeOpts,
          );
        }

        // Single-writer invariant: record reflectionAckAt in bindings.json (NEVER write runtime/)
        const updatedBindings = ctx.convId ? recordReflectionAck(ctx.convId) : ctx.bindings;

        const bundle = getMemoryBundle(
          { characterId: ctx.characterId, userId: ctx.userId },
          storeOpts,
        );
        const pendingReflection = isPendingReflectionEffective({
          runtime: ctx.runtime,
          bindings: updatedBindings,
          characterId: ctx.characterId,
          userId: ctx.userId,
          opts: storeOpts,
        });
        const preview = buildPreview({
          conversationId: ctx.convId,
          workspacePath: ctx.wsPath,
        });
        notifyPillBridge('/api/memory/save', { target, conversationId: ctx.convId });

        return {
          ok: true,
          target,
          ...(actionResult?.entry ? { entry: actionResult.entry } : {}),
          ...(typeof actionResult?.deleted === 'boolean' ? { deleted: actionResult.deleted } : {}),
          bundle,
          pendingReflection: Boolean(pendingReflection),
          previewMeta: {
            charCount: preview.charCount,
            estimatedTokens: preview.estimatedTokens,
            tokenLevel: preview.tokenLevel,
            memoryChars: preview.memorySnapshot?.charCount ?? 0,
            memoryTruncated: Boolean(preview.memorySnapshot?.truncated),
            memorySnapshotHash: preview.memorySnapshot?.memorySnapshotHash ?? '',
          },
        };
      },
    ],
  ]);

  if (opts.extraPostRoutes && typeof opts.extraPostRoutes === 'object') {
    for (const [routePath, handler] of Object.entries(opts.extraPostRoutes)) {
      if (typeof handler === 'function') {
        postRoutes.set(routePath, handler);
      }
    }
  }

  function handleStatic(pathname) {
    const entry = STATIC_ROUTES[pathname];
    if (!entry) return null;
    const fullPath = path.join(webDir, entry.file);
    try {
      const content = fs.readFileSync(fullPath, 'utf8');
      return {
        status: 200,
        contentType: entry.contentType,
        headers: {
          'Content-Type': entry.contentType,
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        },
        body: content,
      };
    } catch {
      return jsonResponse(404, { ok: false, error: `Static asset not found: ${entry.file}`, code: 'NOT_FOUND' });
    }
  }

  function serveSafeImageFile(fileName, { validateName, resolvePath, label }) {
    const rawName = typeof fileName === 'string' ? fileName : '';
    if (!rawName || !validateName(rawName)) {
      return jsonResponse(400, {
        ok: false,
        error: `Invalid ${label} filename`,
        code: 'INVALID_AVATAR',
      });
    }
    const resolvedPath = resolvePath(rawName, storeOpts);
    if (!resolvedPath) {
      return jsonResponse(400, {
        ok: false,
        error: `${label} path rejected`,
        code: 'INVALID_AVATAR',
      });
    }
    const stat = fs.statSync(resolvedPath, { throwIfNoEntry: false });
    if (!stat || !stat.isFile()) {
      return jsonResponse(404, {
        ok: false,
        error: `${label} file not found`,
        code: 'NOT_FOUND',
      });
    }
    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = AVATAR_MIME_BY_EXT[ext];
    if (!contentType) {
      return jsonResponse(400, {
        ok: false,
        error: `Unsupported ${label} file extension`,
        code: 'INVALID_AVATAR',
      });
    }
    let buf;
    try {
      buf = fs.readFileSync(resolvedPath);
    } catch {
      return jsonResponse(404, {
        ok: false,
        error: `${label} file not found`,
        code: 'NOT_FOUND',
      });
    }
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (ext === '.svg') {
      headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
    }
    return {
      status: 200,
      contentType,
      headers,
      body: buf,
    };
  }

  function handleAvatar(fileName) {
    return serveSafeImageFile(fileName, {
      validateName: isSafeAvatarFilename,
      resolvePath: resolveAvatarPath,
      label: 'Avatar',
    });
  }

  function handleReference(fileName) {
    return serveSafeImageFile(fileName, {
      validateName: isSafeReferenceFilename,
      resolvePath: resolveReferencePath,
      label: 'Reference',
    });
  }

  async function dispatchPost(routePath, body) {
    const handler = postRoutes.get(routePath);
    if (!handler) {
      return jsonResponse(404, { ok: false, error: `Unknown route: ${routePath}`, code: 'NOT_FOUND' });
    }
    try {
      const result = await handler(body ?? {});
      return jsonResponse(200, result);
    } catch (err) {
      const mapped = classifyDomainError(err);
      return jsonResponse(mapped.status, {
        ok: false,
        error: mapped.error,
        code: mapped.code,
      });
    }
  }

  async function handleRequest(req = {}) {
    const method = String(req.method || 'GET').toUpperCase();
    const rawUrl = String(req.url || req.path || '/');
    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
    } catch {
      return jsonResponse(400, { ok: false, error: 'Malformed request URL', code: 'BAD_REQUEST' });
    }

    const pathname = parsedUrl.pathname;

    // GET routes: static assets, optional dev /preload.js, and safe read-only /api/avatar
    if (method === 'GET' || method === 'HEAD') {
      if (serveDevPreload && pathname === '/preload.js') {
        const script = buildDevPreloadScript({
          defaultToken: requiredToken,
          defaultConversationId,
          defaultWorkspacePath,
        });
        return {
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
          },
          body: method === 'HEAD' ? '' : script,
        };
      }

      if (pathname === '/api/avatar' || pathname === '/api/reference') {
        const fileParam =
          req.query && typeof req.query.file === 'string'
            ? req.query.file
            : parsedUrl.searchParams.get('file') || '';
        const res = pathname === '/api/reference' ? handleReference(fileParam) : handleAvatar(fileParam);
        if (method === 'HEAD') {
          return { ...res, body: '' };
        }
        return res;
      }

      const staticRes = handleStatic(pathname);
      if (staticRes) {
        return method === 'HEAD' ? { ...staticRes, body: '' } : staticRes;
      }

      if (postRoutes.has(pathname)) {
        return jsonResponse(
          405,
          { ok: false, error: `Method ${method} not allowed on ${pathname}; use POST`, code: 'METHOD_NOT_ALLOWED' },
          { Allow: 'POST' },
        );
      }

      return jsonResponse(404, { ok: false, error: `Not found: ${pathname}`, code: 'NOT_FOUND' });
    }

    if (method !== 'POST') {
      return jsonResponse(405, { ok: false, error: `Method ${method} not allowed`, code: 'METHOD_NOT_ALLOWED' });
    }

    // Enforce X-Sidecar-Token on ALL POST /api/* routes when a token is configured
    if (pathname.startsWith('/api/') && requiredToken) {
      const provided = getHeaderCaseInsensitive(req.headers, 'x-sidecar-token');
      if (!provided) {
        return jsonResponse(401, {
          ok: false,
          error: 'Missing X-Sidecar-Token header',
          code: 'UNAUTHORIZED',
        });
      }
      if (!safeTokenEquals(provided, requiredToken)) {
        return jsonResponse(403, {
          ok: false,
          error: 'Invalid X-Sidecar-Token header',
          code: 'FORBIDDEN',
        });
      }
    }

    if (!postRoutes.has(pathname)) {
      return jsonResponse(404, { ok: false, error: `Unknown endpoint: ${pathname}`, code: 'NOT_FOUND' });
    }

    let bodyObj = {};
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
        const rawStr = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
        if (Buffer.byteLength(rawStr, 'utf8') > MAX_JSON_BODY_BYTES) {
          return jsonResponse(413, { ok: false, error: 'Request body too large', code: 'PAYLOAD_TOO_LARGE' });
        }
        if (rawStr.trim()) {
          try {
            bodyObj = JSON.parse(rawStr);
          } catch {
            return jsonResponse(400, { ok: false, error: 'Invalid JSON request body', code: 'INVALID_JSON' });
          }
        }
      } else if (typeof req.body === 'object') {
        bodyObj = req.body;
      } else {
        return jsonResponse(400, { ok: false, error: 'Request body must be a JSON object', code: 'BAD_REQUEST' });
      }
    }

    return dispatchPost(pathname, bodyObj);
  }

  return {
    postRoutes,
    handleStatic,
    handleAvatar,
    handleReference,
    dispatchPost,
    handleRequest,
    buildBootstrapSnapshot,
    storeOpts,
    setPillBridge(bridge) {
      activePillBridge = bridge ?? null;
    },
    getPillBridge() {
      return activePillBridge;
    },
  };
}

/**
 * Stateless in-process request handler helper for deterministic tests.
 *
 * @param {{ method?: string, url?: string, path?: string, query?: Record<string, string>, headers?: Record<string, string>, body?: any }} req
 * @param {object} [opts]
 */
export async function handleStudioRequest(req, opts = {}) {
  const controller = createStudioController(opts);
  return controller.handleRequest(req);
}

/**
 * Create a zero-dependency `node:http` Soul Studio server with an in-process `inject()` helper.
 * Used for both `--dev` local preview and automated API tests.
 *
 * @param {object} [opts]
 */
export function createStudioServer(opts = {}) {
  const controller = createStudioController({
    serveDevPreload: true,
    ...opts,
  });

  const server = http.createServer(async (req, res) => {
    try {
      let body = undefined;
      if (req.method && req.method.toUpperCase() === 'POST') {
        try {
          body = await readHttpBody(req, MAX_JSON_BODY_BYTES);
        } catch (err) {
          const status = err?.status || 400;
          const payload = JSON.stringify({
            ok: false,
            error: err?.message || 'Failed to read request body',
            code: err?.code || 'BAD_REQUEST',
          });
          res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(payload);
          return;
        }
      }

      const out = await controller.handleRequest({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      });

      const headers = { ...(out.headers || {}) };
      if (!headers['Content-Type'] && out.contentType) {
        headers['Content-Type'] = out.contentType;
      }
      res.writeHead(out.status || 200, headers);
      res.end(out.body ?? '');
    } catch (err) {
      const payload = JSON.stringify({
        ok: false,
        error: err?.message || 'Internal server error',
        code: 'INTERNAL_ERROR',
      });
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(payload);
    }
  });

  function inject(req) {
    return controller.handleRequest(req);
  }

  function listen(port = 0, host = '127.0.0.1') {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({
          host,
          port: actualPort,
          url: `http://${host}:${actualPort}/`,
        });
      });
    });
  }

  function close() {
    return new Promise((resolve, reject) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  return {
    server,
    controller,
    inject,
    listen,
    close,
  };
}

function toSdkResponse(ResponseCtor, res) {
  const opts = {
    status: res.status || 200,
    contentType: res.contentType || res.headers?.['Content-Type'] || 'application/octet-stream',
    headers: res.headers || {},
  };
  if (typeof ResponseCtor === 'function') {
    return new ResponseCtor(res.body ?? '', opts);
  }
  return {
    status: opts.status,
    contentType: opts.contentType,
    headers: opts.headers,
    body: res.body ?? '',
  };
}

/**
 * Start Soul Studio inside Google Antigravity's managed sidecar runtime.
 * Contract Locks L9 & L10:
 * - Dynamic `await import('sidecar_sdk')` ONLY (never top-level static import).
 * - Refuse to start when `ANTIGRAVITY_SIDECAR_UI_TOKEN` is missing or blank.
 * - Call `installAsyncHostRoutes(app)` immediately after `app.run()`.
 *
 * @param {{ loadSdk?: () => Promise<any>, env?: Record<string, string | undefined>, dataDir?: string, webDir?: string, execFileImpl?: Function, pillBridge?: any, createPillBridgeImpl?: Function, processRef?: any }} [options]
 */
export async function startManagedSidecar({
  loadSdk = () => import('sidecar_sdk'),
  env = process.env,
  dataDir,
  webDir = DEFAULT_WEB_DIR,
  execFileImpl,
  pillBridge,
  createPillBridgeImpl = createPillBridge,
  processRef = process,
} = {}) {
  const uiToken = String(env?.ANTIGRAVITY_SIDECAR_UI_TOKEN || '').trim();
  if (!uiToken) {
    const err = new Error(
      '[agy-soul] Refusing to start Soul Studio in managed mode: ANTIGRAVITY_SIDECAR_UI_TOKEN is missing or blank.',
    );
    err.code = 'MISSING_UI_TOKEN';
    throw err;
  }

  const sdk = await loadSdk();
  const { SidecarApp, Response } = sdk;
  const app = new SidecarApp();
  const controller = createStudioController({
    dataDir,
    env,
    token: uiToken,
    webDir,
    serveDevPreload: false,
  });

  const initialSettings = readSettings(controller.storeOpts);
  const initialPillEnabled = initialSettings.composerPillEnabled !== false;
  let activePillBridge = null;
  if (pillBridge !== undefined) {
    activePillBridge = pillBridge;
  } else if (typeof createPillBridgeImpl === 'function') {
    try {
      activePillBridge = createPillBridgeImpl({
        controller,
        env,
        enabled: initialPillEnabled,
      });
    } catch {
      activePillBridge = null;
    }
  }
  if (activePillBridge) {
    controller.setPillBridge(activePillBridge);
    app.pillBridge = activePillBridge;
  }

  for (const pagePath of ['/', '/index.html']) {
    app.page(pagePath, () => toSdkResponse(Response, controller.handleStatic(pagePath)));
  }

  for (const routePath of ['/styles.css', '/app.mjs', '/app.js']) {
    app.api(
      routePath,
      () => toSdkResponse(Response, controller.handleStatic(routePath)),
      'GET',
    );
  }

  app.api(
    '/api/avatar',
    (data = {}) => toSdkResponse(Response, controller.handleAvatar(data?.file)),
    'GET',
  );

  app.api(
    '/api/reference',
    (data = {}) => toSdkResponse(Response, controller.handleReference(data?.file)),
    'GET',
  );

  for (const routePath of controller.postRoutes.keys()) {
    app.api(
      routePath,
      async (data) => {
        const bodyObj = data && typeof data === 'object' ? { ...data } : {};
        if (bodyObj.conversationId === undefined && app.config?.conversationId) {
          bodyObj.conversationId = app.config.conversationId;
        }
        const res = await controller.dispatchPost(routePath, bodyObj);
        if (res.status === 200 && res.json !== undefined) {
          return res.json;
        }
        return toSdkResponse(Response, res);
      },
      'POST',
    );
  }

  const ready = app.run();
  installAsyncHostRoutes(app, { env, ...(execFileImpl ? { execFileImpl } : {}) });

  let detachSignals = null;
  if (activePillBridge) {
    const stopBridge = () => {
      try {
        const stopRes = activePillBridge.stop?.();
        if (stopRes && typeof stopRes.catch === 'function') {
          stopRes.catch(() => {});
        }
      } catch {
        // Ignore shutdown errors
      }
    };
    if (processRef && typeof processRef.once === 'function') {
      processRef.once('SIGINT', stopBridge);
      processRef.once('SIGTERM', stopBridge);
      detachSignals = () => {
        processRef.off?.('SIGINT', stopBridge);
        processRef.off?.('SIGTERM', stopBridge);
      };
    }
    try {
      const startRes = activePillBridge.start?.();
      if (startRes && typeof startRes.catch === 'function') {
        startRes.catch(() => {});
      }
    } catch {
      // Fail-open: never delay or fail sidecar startup
    }
  }

  try {
    await ready;
  } catch (err) {
    detachSignals?.();
    try {
      await activePillBridge?.stop?.();
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
  return app;
}

function parseCliArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: false,
    options: {
      dev: { type: 'boolean', default: false },
      port: { type: 'string' },
      host: { type: 'string' },
      'data-dir': { type: 'string' },
      token: { type: 'string' },
    },
  });
  return {
    dev: Boolean(values.dev),
    port: values.port !== undefined ? Number(values.port) : 4731,
    host: typeof values.host === 'string' && values.host ? values.host : '127.0.0.1',
    dataDir: typeof values['data-dir'] === 'string' ? values['data-dir'] : '',
    token: typeof values.token === 'string' ? values.token : '',
  };
}

const isMain = (() => {
  try {
    return (
      Boolean(process.argv[1]) &&
      fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
})();

if (isMain) {
  installEpipeGuard();
  const cli = parseCliArgs(process.argv.slice(2));

  if (cli.dev) {
    const devToken = cli.token || process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '';
    const studio = createStudioServer({
      dataDir: cli.dataDir || undefined,
      token: devToken,
      serveDevPreload: true,
    });
    const port = Number.isInteger(cli.port) && cli.port >= 0 && cli.port <= 65535 ? cli.port : 4731;
    studio
      .listen(port, cli.host)
      .then(({ url }) => {
        console.log(`[agy-soul] Soul Studio (--dev) listening at ${url}`);
        console.log(`[agy-soul] Data directory: ${getDataDir(studio.controller.storeOpts)}`);
      })
      .catch((err) => {
        console.error('[agy-soul] Failed to start dev server:', err);
        process.exit(1);
      });

    for (const sig of ['SIGINT', 'SIGTERM']) {
      process.once(sig, () => {
        void studio.close().finally(() => process.exit(0));
      });
    }
  } else if (process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
    startManagedSidecar({
      dataDir: cli.dataDir || undefined,
    }).catch((err) => {
      console.error(err?.message || err);
      process.exit(1);
    });
  } else {
    console.error(
      '[agy-soul] No ANTIGRAVITY_SIDECAR_WEB_PORT detected. Run with `--dev [--port 4731] [--data-dir <path>]` for standalone development.',
    );
    process.exit(1);
  }
}
