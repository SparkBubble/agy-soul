#!/usr/bin/env node
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildBadgeViewModel,
  classifyTokenBudget,
  compileBadgeMarkdown,
  compileFullPrompt,
  compileFullPromptDetailed,
  computePromptTokenBreakdown,
  estimateTokens,
  soulToolProtocol,
} from '../../core/compiler.mjs';
import { soulCliCommands } from '../../core/cli-access.mjs';
import { computeDeliveryStatus } from '../../core/delivery.mjs';
import {
  detectHostVersion,
  readSavedCliPrefixes,
  resolveHostCompat,
  writeHostEnvCache,
} from '../../core/host-compat.mjs';
import { normalizeLanguage } from '../../core/i18n.mjs';
import {
  MARKET_KEY_REGEX,
  adoptMarketCard,
  buildMarketExportBundle,
  fetchMarketAvatar,
  fetchMarketCardDetail,
  fetchMarketCatalog,
  importMarketUrl,
  preflightMarketUrl,
  readMarketReceipts,
  writeMarketReceipts,
} from '../../core/market.mjs';
import {
  addJournalEntry,
  buildMemorySnapshot,
  createMemoryReadScope,
  deleteJournalEntry,
  getMemoryBundle,
  getMemoryFileFingerprint,
  getPairCoreMemory,
  getSharedMemory,
  isPendingReflectionEffective,
  journalEntryRevision,
  savePairCoreMemory,
  saveSharedMemory,
  togglePinJournalEntry,
  updateJournalEntry,
} from '../../core/memory.mjs';
import {
  getDataDir,
  getPaths,
  findWorkspaceBindingEntry,
  isSafeAvatarFilename,
  isValidId,
  normalizeWorkspacePath,
  resolveTranscriptPath,
  safeConversationFilename,
  scratchConversationId,
} from '../../core/paths.mjs';
import { createMemoryAccessProbe } from './memory_access.mjs';
import { startArchivePump } from '../../core/memory-archive.mjs';
import { migrationNotice, dismissMigration } from '../../core/memory-migration.mjs';
import { memoryAllowed, sessionFor } from '../../core/memory-session.mjs';
import { hasMissingIdentity, isMemoryPair, withMemoryLock } from '../../core/memory-storage.mjs';
import { changeLibrary, editorHistory, editorHistoryStamp, editorLibrary } from '../../core/memory-studio.mjs';
import { resolveEffectiveConfig } from '../../core/resolver.mjs';
import {
  bumpReanchorToken,
  claimPendingDraft,
  clearPendingDraft,
  deleteCard,
  getCard,
  getPair,
  isPendingDraftValid,
  listCardBackups,
  listCards,
  manageFavorite,
  readBindings,
  readCardBackup,
  readRuntime,
  readSettings,
  resolveAvatarPath,
  restoreCardBackup,
  saveAvatar,
  saveCard,
  savePair,
  saveSettings,
  setBindingScope,
  setPendingDraft,
  writeBindings,
} from '../../core/store.mjs';
import { createUpdater } from '../../core/updater.mjs';
import { createPillBridge } from './cdp_pill_bridge.mjs';
import { installAsyncHostRoutes, installEpipeGuard } from './host_bridge.mjs';
import { computeRuntimeBuildId, startSelfReloadWatcher } from './reload.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PLUGIN_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_WEB_DIR = path.join(__dirname, 'web');
const MAX_JSON_BODY_BYTES = 6 * 1024 * 1024; // Accommodates 2MB base64 avatars + JSON envelope

const STATIC_ROUTES = Object.freeze({
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/styles.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/app.mjs': { file: 'app.mjs', contentType: 'application/javascript; charset=utf-8' },
  '/app.js': { file: 'app.mjs', contentType: 'application/javascript; charset=utf-8' },
});

const AVATAR_MIME_BY_EXT = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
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

function safeTokenEquals(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (!sa || !sb) return false;
  const ba = Buffer.from(sa, 'utf8');
  const bb = Buffer.from(sb, 'utf8');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function getHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(val) ? String(val[0] ?? '') : String(val ?? '');
    }
  }
  return '';
}

function jsonResponse(status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  return {
    status,
    contentType: 'application/json; charset=utf-8',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
    body,
    json: payload,
  };
}

function classifyDomainError(err) {
  const msg = String(err?.message || 'Internal server error');
  if (/^(?:MEMORY_|MIGRATION_)/.test(err?.code)) {
    const status = /STALE|CURSOR|REFERENCE|BUSY/.test(err.code) ? 409 : 400;
    return { status, code: err.code, error: msg };
  }
  if (err?.code === 'ERR_JOURNAL_CHANGED') return { status: 409, code: err.code, error: msg };
  const explicitStatus = Number.isInteger(err?.status)
    ? err.status
    : Number.isInteger(err?.statusCode)
      ? err.statusCode
      : null;
  if (explicitStatus) {
    return { status: explicitStatus, code: err.code || 'ERROR', error: msg };
  }
  if (/not found/i.test(msg)) {
    return { status: 404, code: 'NOT_FOUND', error: msg };
  }
  if (/exceeds maximum size|2mb/i.test(msg)) {
    return { status: 413, code: 'PAYLOAD_TOO_LARGE', error: msg };
  }
  if (
    /invalid|required|unsupported|unsafe|mismatch|limit reached|must be|decoded to empty|cannot be empty|empty|does not belong|not a regular file|traversal|outside/i.test(
      msg,
    )
  ) {
    return { status: 400, code: 'BAD_REQUEST', error: msg };
  }
  return { status: 500, code: 'INTERNAL_ERROR', error: msg };
}

function buildMarketSourceMeta(receipt) {
  if (!receipt || typeof receipt !== 'object') return null;
  return {
    sourceKey: typeof receipt.sourceKey === 'string' ? receipt.sourceKey : '',
    version: typeof receipt.version === 'string' ? receipt.version : '',
    lang: typeof receipt.lang === 'string' ? receipt.lang : '',
    catalogId: typeof receipt.catalogId === 'string' ? receipt.catalogId : '',
  };
}

function cardRevision(card) {
  return createHash('sha256').update(card.rawMarkdown).digest('hex');
}

// A missing note has no digest. A saved, intentionally blank note has one.
function noteRevision(text) {
  return text == null ? '' : createHash('sha256').update(text).digest('hex');
}

function checkNoteRevision(expectedRevision, text) {
  const revision = noteRevision(text);
  if (revision === expectedRevision) return null;
  return {
    ok: false,
    code: 'ERR_NOTE_CHANGED',
    error: 'The saved text changed. Review the new version before replacing it.',
    current: { text: text ?? '', revision },
  };
}

function decoratePair(pair) {
  return pair ? { ...pair, revision: noteRevision(pair.body) } : null;
}

function decorateEntry(entry) {
  return { ...entry, revision: journalEntryRevision(entry) };
}

// Revisions are only needed by the editors. Keep them out of hooks and files.
function getEditorMemory(ctx, opts) {
  const { characterId, userId } = ctx;
  const bundle = getMemoryBundle({ characterId, userId }, { ...opts, repairJournalIndex: true });
  for (const note of [bundle.shared, bundle.core]) {
    note.revision = noteRevision(note.exists ? note.content : null);
  }
  const library = editorLibrary(ctx, opts);
  const diaries = library.records.filter(row => row.kind === 'journal');
  const factChars = library.records.reduce((n, row) => n + (row.kind === 'fact' ? row.text.length : 0), 0);
  return { ...bundle, journal: bundle.journal.map(decorateEntry), library,
    stats: { ...bundle.stats, sharedChars: bundle.stats.sharedChars + factChars,
      journalCount: bundle.journal.length + diaries.length,
      pinnedCount: bundle.stats.pinnedCount + diaries.filter(r => r.milestone).length } };
}

function decorateCard(card, marketReceipts = null) {
  if (!card) return null;
  const decorated = {
    ...card,
    revision: cardRevision(card),
    avatarUrl: card.avatar ? `/api/avatar?file=${encodeURIComponent(card.avatar)}` : '',
  };
  if (card.kind === 'character') {
    const receipt = marketReceipts && typeof marketReceipts === 'object' ? marketReceipts[card.id] || null : null;
    decorated.marketSource = buildMarketSourceMeta(receipt);
  }
  return decorated;
}

function decorateMarketCard(card) {
  if (!card || typeof card !== 'object') return card;
  return {
    ...card,
    avatarProxyUrl: card.avatar?.path ? `/api/market/avatar?key=${encodeURIComponent(card.key)}` : '',
  };
}

function listDecoratedCards(storeOpts, readReceiptsFn = readMarketReceipts) {
  let receiptsMap = {};
  try {
    receiptsMap = readReceiptsFn(storeOpts)?.receipts || {};
  } catch {
    receiptsMap = {};
  }
  return {
    characters: listCards('character', storeOpts).map((c) => decorateCard(c, receiptsMap)),
    users: listCards('user', storeOpts).map((u) => decorateCard(u)),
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
  const resolvedPluginRoot = opts.pluginRoot ? path.resolve(String(opts.pluginRoot)) : DEFAULT_PLUGIN_ROOT;
  const cliCommands = soulCliCommands(resolvedPluginRoot);
  function previewToolProtocol(scope, settings, bindings) {
    if (!scope.active) return '';
    const saved = readSavedCliPrefixes(cliCommands, { pluginRoot: resolvedPluginRoot, env });
    return soulToolProtocol(sessionFor(scope, settings, bindings, storeOpts), settings, storeOpts, cliCommands, saved);
  }
  const serverBuildId =
    typeof opts.serverBuildId === 'string' && opts.serverBuildId.trim()
      ? opts.serverBuildId.trim()
      : `${computeRuntimeBuildId(resolvedPluginRoot)}-${randomBytes(4).toString('hex')}`;
  const requiredToken =
    opts.token !== undefined ? String(opts.token || '') : String(env?.ANTIGRAVITY_SIDECAR_UI_TOKEN || '');
  const defaultConversationId = String(opts.defaultConversationId || '');
  const defaultWorkspacePath = normalizeWorkspacePath(opts.defaultWorkspacePath || '');
  const serveDevPreload = Boolean(opts.serveDevPreload);
  const hostVersionOverride = opts.hostVersion;
  const allowMetadataOverride = opts.allowMetadata;
  const platformOverride = typeof opts.platform === 'string' && opts.platform.trim() ? opts.platform.trim() : undefined;
  const appDataDirOverride = typeof opts.appDataDir === 'string' ? opts.appDataDir : '';
  const onSelfRestart = typeof opts.onSelfRestart === 'function' ? opts.onSelfRestart : null;
  const marketFetchImpl = typeof opts.marketFetchImpl === 'function' ? opts.marketFetchImpl : undefined;
  const marketImpl = opts.marketImpl && typeof opts.marketImpl === 'object' ? opts.marketImpl : null;
  const marketApi = {
    fetchMarketCatalog:
      typeof marketImpl?.fetchMarketCatalog === 'function' ? marketImpl.fetchMarketCatalog : fetchMarketCatalog,
    fetchMarketCardDetail:
      typeof marketImpl?.fetchMarketCardDetail === 'function' ? marketImpl.fetchMarketCardDetail : fetchMarketCardDetail,
    fetchMarketAvatar:
      typeof marketImpl?.fetchMarketAvatar === 'function' ? marketImpl.fetchMarketAvatar : fetchMarketAvatar,
    adoptMarketCard:
      typeof marketImpl?.adoptMarketCard === 'function' ? marketImpl.adoptMarketCard : adoptMarketCard,
    preflightMarketUrl:
      typeof marketImpl?.preflightMarketUrl === 'function' ? marketImpl.preflightMarketUrl : preflightMarketUrl,
    importMarketUrl:
      typeof marketImpl?.importMarketUrl === 'function' ? marketImpl.importMarketUrl : importMarketUrl,
    readMarketReceipts:
      typeof marketImpl?.readMarketReceipts === 'function' ? marketImpl.readMarketReceipts : readMarketReceipts,
    buildMarketExportBundle:
      typeof marketImpl?.buildMarketExportBundle === 'function'
        ? marketImpl.buildMarketExportBundle
        : buildMarketExportBundle,
  };
  let activePillBridge = opts.pillBridge ?? null;
  let activeUpdater =
    opts.updater !== undefined
      ? opts.updater
      : (() => {
          try {
            const resolvedDataDir = getDataDir(storeOpts);
            const u = createUpdater({
              ...(opts.pluginRoot ? { pluginRoot: opts.pluginRoot } : {}),
              dataDir: resolvedDataDir,
              cacheFile: path.join(resolvedDataDir, 'update-cache.json'),
              env,
            });
            try {
              u.recoverPendingUpdate?.();
            } catch {
              // Fail-open: never block Soul Studio startup if boot recovery encounters an error
            }
            return u;
          } catch {
            return null;
          }
        })();

  // Studio edits can overlap CLI edits or direct Markdown changes. Use the
  // exact source the editor opened, not a frontmatter date or file mtime.
  function checkCardRevision(body) {
    if (typeof body?.expectedRevision !== 'string') return null;
    const current = getCard(body.kind, body.id, storeOpts);
    if (current && cardRevision(current) === body.expectedRevision) return null;
    return {
      ok: false,
      code: 'ERR_CARD_CHANGED',
      error: 'The card changed on disk. Review the current version before saving.',
      current: decorateCard(current, getMarketReceiptsMap()),
    };
  }

  function getMarketReceiptsMap() {
    try {
      return marketApi.readMarketReceipts(storeOpts)?.receipts || {};
    } catch {
      return {};
    }
  }

  function enrichUpdateStatus(rawStatus, settings = readSettings(storeOpts)) {
    if (!rawStatus || typeof rawStatus !== 'object') return null;
    const lang = normalizeLanguage(settings?.language);
    const dismissedVersion =
      typeof settings?.dismissedUpdateVersion === 'string' ? settings.dismissedUpdateVersion.trim() : '';
    const dismissed = Boolean(
      rawStatus.updateAvailable && rawStatus.latestVersion && dismissedVersion === rawStatus.latestVersion,
    );
    const shouldNotify = Boolean(rawStatus.updateAvailable && !dismissed);
    let summary = rawStatus.summary && typeof rawStatus.summary === 'object' ? rawStatus.summary : null;
    if (activeUpdater && typeof activeUpdater.getUpdateSummary === 'function') {
      try {
        const freshSummary = activeUpdater.getUpdateSummary(lang);
        if (freshSummary && typeof freshSummary === 'object') {
          summary = freshSummary;
        }
      } catch {
        // Fail-open: keep existing summary if updater summary lookup throws
      }
    }
    return {
      ...rawStatus,
      dismissedVersion,
      dismissed,
      shouldNotify,
      summary,
    };
  }

  function getCurrentUpdateStatus(settings = readSettings(storeOpts)) {
    if (activeUpdater && typeof activeUpdater.getCachedStatus === 'function') {
      try {
        const lang = normalizeLanguage(settings?.language);
        const status = activeUpdater.getCachedStatus({ lang });
        if (status && typeof status === 'object') {
          return enrichUpdateStatus(status, { ...settings, language: lang });
        }
      } catch {
        // Fail-open: never block bootstrap if updater status lookup throws
      }
    }
    return null;
  }

  async function runBackgroundUpdateCheck() {
    if (!activeUpdater || typeof activeUpdater.checkForUpdates !== 'function') {
      return null;
    }
    try {
      const rawSettings = readSettings(storeOpts);
      const settings = {
        ...rawSettings,
        language: normalizeLanguage(rawSettings?.language),
      };
      const prevStatus = getCurrentUpdateStatus(settings);
      const rawStatus = await activeUpdater.checkForUpdates({
        force: false, revalidate: true, lang: settings.language,
      });
      // Dismissals or language changes made during the request take precedence.
      const nextStatus = enrichUpdateStatus(rawStatus);
      const changed =
        Boolean(nextStatus?.updateAvailable) !== Boolean(prevStatus?.updateAvailable) ||
        (nextStatus?.latestVersion || '') !== (prevStatus?.latestVersion || '') ||
        Boolean(nextStatus?.shouldNotify) !== Boolean(prevStatus?.shouldNotify) ||
        nextStatus?.releasesFetchedAt !== prevStatus?.releasesFetchedAt;
      if (changed && nextStatus && !nextStatus.offline) {
        bumpStateRevision();
        notifyPillBridge('/api/update/check', {
          updateAvailable: Boolean(nextStatus.updateAvailable),
          latestVersion: nextStatus.latestVersion || null,
        });
      }
      return nextStatus;
    } catch {
      return null;
    }
  }

  let stateRevision = 1;
  let lastDiskFingerprint = '';

  const MAX_WORKSPACE_CACHE = 500;
  /** @type {Map<string, string>} */
  const workspaceByConv = new Map();
  const initialWorkspace = scratchConversationId(defaultWorkspacePath, env) ? '' : defaultWorkspacePath;
  let lastKnownWorkspacePath = initialWorkspace;
  // A confirmed blank pane owns its project (null means no project). Reading
  // another conversation, including its runtime, must never change that choice.
  let blankWorkspacePath;

  function statTag(filePath) {
    try {
      const st = fs.statSync(filePath, { throwIfNoEntry: false });
      return st ? `${Math.trunc(st.mtimeMs)}:${st.size}` : '0';
    } catch {
      return '0';
    }
  }

  function dirFilesTag(dirPath) {
    try {
      const dirSt = fs.statSync(dirPath, { throwIfNoEntry: false });
      if (!dirSt || !dirSt.isDirectory()) return '0';
      const names = fs.readdirSync(dirPath).filter((n) => n.endsWith('.md')).sort();
      const parts = [String(Math.trunc(dirSt.mtimeMs))];
      for (const name of names) {
        parts.push(`${name}=${statTag(path.join(dirPath, name))}`);
      }
      return parts.join(',');
    } catch {
      return '0';
    }
  }

  function computeExternalFingerprintRaw() {
    try {
      const paths = getPaths(storeOpts);
      return [
        statTag(paths.bindingsFile),
        statTag(paths.settingsFile),
        dirFilesTag(paths.charactersDir),
        dirFilesTag(paths.usersDir),
        statTag(paths.pairsDir),
        statTag(paths.marketReceiptsFile),
      ].join('|');
    } catch {
      return '';
    }
  }

  const accessProbe = createMemoryAccessProbe(storeOpts, cliCommands.memory);
  function memoryAccessIssue(runtime, settings, bindings) {
    const notice = accessProbe(runtime, settings, bindings);
    if (!notice) return '';
    // A new selection or pause can precede the next hook by an entire turn.
    // Do not attribute the preceding identity's failure to the current one.
    try {
      const { conversationId, workspacePath } = runtime;
      const draft = bindings.pendingDraft;
      const draftOverride = draft?.token === runtime.claimedDraftToken ? draft : null;
      const resolved = resolveEffectiveConfig({ conversationId, workspacePath, draftOverride, settings, bindings, opts: storeOpts });
      return sessionFor(resolved, settings, bindings, storeOpts)?.target === runtime.memoryTarget ? notice : '';
    } catch { return ''; }
  }

  // The composer can remain visible with Studio closed. Share the panel's
  // cached probe without assembling cards, previews, memory text or update data.
  function readComposerStatus({ conversationId = '', draftToken = '' } = {}) {
    if (!conversationId) {
      const draft = draftToken && readChatBindings('', null).pendingDraft;
      return { refresh: Boolean(draftToken && (draft?.token !== draftToken || !isPendingDraftValid(draft))) };
    }
    if (!/^[a-zA-Z0-9_-]{1,160}$/.test(conversationId)) return { memoryAccessIssue: false };
    const runtime = readRuntime(conversationId, storeOpts);
    if (!runtime.active || !runtime.memoryTarget) return { memoryAccessIssue: false };
    return { memoryAccessIssue: Boolean(memoryAccessIssue(runtime, readSettings(storeOpts), readBindings(storeOpts))) };
  }

  function computeConversationDeliveryFingerprint(convId, runtime = null) {
    if (!convId) return '';
    try {
      const paths = getPaths(storeOpts);
      const rtFile = path.join(paths.runtimeDir, safeConversationFilename(convId));
      const rtTag = statTag(rtFile);
      let trTag = '';
      if (runtime?.active && !runtime?.lastFullInjectVerified) {
        const trPath = resolveTranscriptPath(convId, {}, env);
        if (trPath) trTag = statTag(trPath);
      }
      // The hook can replace the runtime between readRuntime and stat. Tie
      // this poll to the exact receipt used to render the delivery status.
      return [rtTag, trTag, runtime?.hash, runtime?.lastReanchorToken,
        runtime?.lastFullInjectStep, runtime?.lastFullInjectVerified, runtime?.active].join('|');
    } catch {
      return '';
    }
  }

  function syncExternalFingerprint() {
    const fp = computeExternalFingerprintRaw();
    if (!lastDiskFingerprint) {
      lastDiskFingerprint = fp;
      return;
    }
    if (fp && fp !== lastDiskFingerprint) {
      lastDiskFingerprint = fp;
      stateRevision += 1;
    }
  }

  function bumpStateRevision() {
    lastDiskFingerprint = computeExternalFingerprintRaw();
    stateRevision += 1;
    return stateRevision;
  }

  function getStateRevision() {
    syncExternalFingerprint();
    return stateRevision;
  }

  function rememberWorkspace(convId, rawWs) {
    const ws = normalizeWorkspacePath(typeof rawWs === 'string' ? rawWs : '');
    if (!ws) return '';
    const cid = typeof convId === 'string' ? convId.trim() : '';
    const scratchId = scratchConversationId(ws, env);
    if (scratchId && scratchId !== cid) return '';
    if (cid) {
      if (workspaceByConv.has(cid)) {
        workspaceByConv.delete(cid);
      }
      workspaceByConv.set(cid, ws);
      while (workspaceByConv.size > MAX_WORKSPACE_CACHE) {
        const oldestKey = workspaceByConv.keys().next().value;
        if (oldestKey === undefined) break;
        workspaceByConv.delete(oldestKey);
      }
    }
    return ws;
  }

  function resolveEffectiveWorkspacePath(convId, rawWs, runtime = null) {
    // Only a confirmed empty list on a blank pane clears the fallback.
    // A pill without workspace information still inherits the pane's choice.
    if (!convId && rawWs === null) {
      blankWorkspacePath = null;
      return null;
    }
    const explicit = rememberWorkspace(convId, rawWs);
    if (explicit) {
      if (!convId) blankWorkspacePath = explicit;
      else if (!scratchConversationId(explicit, env)) lastKnownWorkspacePath = explicit;
      return explicit;
    }
    if (!convId) return blankWorkspacePath === undefined ? lastKnownWorkspacePath : blankWorkspacePath;
    const fromRuntime = rememberWorkspace(convId, runtime?.workspacePath || '');
    if (fromRuntime) return fromRuntime;
    const cid = typeof convId === 'string' ? convId.trim() : '';
    if (cid && workspaceByConv.has(cid)) {
      const cached = workspaceByConv.get(cid);
      workspaceByConv.delete(cid);
      workspaceByConv.set(cid, cached);
      return cached;
    }
    return initialWorkspace;
  }

  function refreshHostEnvCache() {
    const platOpts = platformOverride ? { platform: platformOverride } : {};
    try {
      if (typeof hostVersionOverride === 'string' && hostVersionOverride.trim()) {
        const compat = resolveHostCompat({
          env,
          appDataDir: appDataDirOverride,
          opts: storeOpts,
          hostVersion: hostVersionOverride,
          allowMetadata: allowMetadataOverride,
          ...platOpts,
        });
        if (compat.version) {
          writeHostEnvCache(compat, { ...storeOpts, ...platOpts });
        }
        return compat;
      }
      const detected = detectHostVersion({ env, appDataDir: appDataDirOverride, ...platOpts });
      if (detected.version) {
        writeHostEnvCache(detected, { ...storeOpts, ...platOpts });
      }
      return detected;
    } catch {
      return { version: '', rawVersion: '', source: 'unknown', metadataSafe: null };
    }
  }

  function getHostCompat(settings = readSettings(storeOpts)) {
    const compat = resolveHostCompat({
      env,
      appDataDir: appDataDirOverride,
      opts: storeOpts,
      hostVersion: hostVersionOverride,
      allowMetadata: allowMetadataOverride,
      ...(platformOverride ? { platform: platformOverride } : {}),
    });
    const configuredStyle =
      settings?.chatBadgeStyle === 'native_collapsible' ? 'native_collapsible' : 'inline_badge';
    const degraded = configuredStyle === 'inline_badge' && compat.allowMetadata === false;
    const effectiveChatBadgeStyle = degraded ? 'native_collapsible' : configuredStyle;
    return {
      version: compat.version,
      rawVersion: compat.rawVersion,
      source: compat.source,
      metadataSafe: compat.metadataSafe,
      allowMetadata: compat.allowMetadata,
      effectiveChatBadgeStyle,
      degraded,
    };
  }

  // Initialize disk fingerprint and host version cache (Fail-Open)
  lastDiskFingerprint = computeExternalFingerprintRaw();
  if (opts.refreshHostEnv !== false) {
    refreshHostEnvCache();
  }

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
      activePillBridge?.notifyStateChanged?.({
        route,
        stateRevision,
        ...detail,
      });
    } catch {
      // Fail-open: never fail Studio API writes when bridge notification throws
    }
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
    const wsPath = resolveEffectiveWorkspacePath(convId, body?.workspacePath, runtime);
    const settings = readSettings(storeOpts);
    const bindings = readBindings(storeOpts);
    const rawDraft = bindings.pendingDraft ?? null;
    const activeDraft =
      !convId && rawDraft && isPendingDraftValid(rawDraft, { workspacePath: wsPath, env }) ? rawDraft : null;
    const resolved = resolveEffectiveConfig({
      conversationId: convId,
      workspacePath: wsPath,
      bindings,
      settings,
      draftOverride: activeDraft,
      opts: storeOpts,
    });
    if (['characterId', 'userId'].some(key => body?.[key] != null && body[key] !== '' && !isValidId(body[key]))) {
      throw Object.assign(new Error('Invalid memory card ID.'), { status: 400 });
    }
    if (hasMissingIdentity(resolved) && body?.characterId === undefined && body?.userId === undefined) {
      throw Object.assign(new Error('An assigned card is missing. Select a memory owner.'), { status: 400 });
    }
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

  // The host may leave the blank pane mounted and create a separate view for
  // the new chat. That pane never observes the ID transition. Check only
  // recent, changed runtime descriptors and require the exact hook receipt.
  let checkedDraftDirectory = '';
  function readChatBindings(convId, runtime) {
    const bindings = readBindings(storeOpts);
    const draft = bindings.pendingDraft;
    if (!draft?.token) return bindings;
    try {
      let receipt = runtime;
      if (!convId) {
        if (!isPendingDraftValid(draft)) return bindings;
        const { runtimeDir } = getPaths(storeOpts);
        const changedAt = fs.statSync(runtimeDir).mtimeMs;
        const stamp = draft.token + '/' + changedAt;
        if (stamp === checkedDraftDirectory) return bindings;
        const recent = [];
        for (const name of fs.readdirSync(runtimeDir)) {
          if (!/^[a-zA-Z0-9_-]{1,160}\.json$/.test(name)) continue;
          const stat = fs.lstatSync(path.join(runtimeDir, name), { throwIfNoEntry: false });
          if (stat?.isFile() && stat.size <= 512 * 1024 && stat.mtimeMs + 2000 >= Date.parse(draft.updatedAt)) {
            recent.push({ id: name.slice(0, -5), mtime: stat.mtimeMs });
          }
        }
        for (const { id } of recent.sort((a, b) => b.mtime - a.mtime).slice(0, 8)) {
          const rt = readRuntime(id, storeOpts);
          if (rt.claimedDraftToken !== draft.token || rt.conversationId !== id) continue;
          if (receipt) return bindings;
          receipt = rt;
        }
        // A rename in the same filesystem tick can leave mtime unchanged.
        // Cache a miss only after that tick has safely passed. No extra poll.
        if (!receipt && Date.now() - changedAt > 2000) checkedDraftDirectory = stamp;
      }
      if (receipt?.claimedDraftToken !== draft.token) return bindings;
      const conversationId = convId || receipt.conversationId;
      const result = claimPendingDraft({
        conversationId, workspacePath: receipt.workspacePath, expectedToken: draft.token, waitForHook: true,
      }, storeOpts);
      if (result.claimed) {
        bumpStateRevision();
        notifyPillBridge('/api/draft/claim', { conversationId });
      }
      return result.bindings;
    } catch {
      return bindings;
    }
  }

  function buildBootstrapSnapshot({ conversationId, workspacePath = '' } = {}) {
    const convId =
      conversationId === undefined
        ? defaultConversationId
        : typeof conversationId === 'string'
          ? conversationId.trim()
          : '';
    const runtime = convId ? readRuntime(convId, storeOpts) : null;
    const deliveryFingerprint = computeConversationDeliveryFingerprint(convId, runtime);
    const effWorkspacePath = resolveEffectiveWorkspacePath(convId, workspacePath, runtime);

    const rawSettings = readSettings(storeOpts);
    const settings = {
      ...rawSettings,
      language: normalizeLanguage(rawSettings?.language),
    };
    const bindings = readChatBindings(convId, runtime);

    const rawDraft = bindings.pendingDraft ?? null;
    const activeDraft =
      rawDraft && isPendingDraftValid(rawDraft, { workspacePath: effWorkspacePath, conversationId: convId, env }) ? rawDraft : null;
    const draftOverride = convId ? null : activeDraft;

    let resolved = resolveEffectiveConfig({
      conversationId: convId,
      workspacePath: effWorkspacePath,
      bindings,
      settings,
      draftOverride,
      opts: storeOpts,
    });

    const memoryOpts = createMemoryReadScope({ ...storeOpts, boundedMarkdown: true });
    const canRemember = memoryAllowed(resolved, settings, bindings);
    // Never use the pane's last unrelated workspace for another chat's archive.
    const memoryScope = { ...resolved, workspacePath: runtime?.workspacePath ?? effWorkspacePath };
    const memorySnapshot = buildMemorySnapshot({ resolved: memoryScope, settings: { ...settings, memoryEnabled: canRemember }, opts: memoryOpts });
    const memoryInstructions = previewToolProtocol(memoryScope, settings, bindings);

    const marketReceipts = getMarketReceiptsMap();
    const decoratedResolved = {
      ...resolved,
      character: decorateCard(resolved.character, marketReceipts),
      user: decorateCard(resolved.user),
    };

    const cards = listDecoratedCards(storeOpts, marketApi.readMarketReceipts);
    const compiled = compileFullPromptDetailed(resolved, {
      lastInteractionAt: runtime?.lastInteractionAt || null,
      temporalAwareness: settings.temporalAwareness,
      reunionGapMinutes: settings.reunionGapMinutes,
      memoryInstructions,
      memoryBlock: memorySnapshot.memoryBlock || '',
      lang: settings.language,
    });
    const charCount = compiled.charCount;
    const estimatedTokens = compiled.estimatedTokens;
    const tokenLevel = compiled.tokenLevel;
    const tokenBreakdown = compiled.tokenBreakdown;
    const badgeParams = resolved.active
      ? {
          type: 'full',
          resolved,
          reason: 'init',
          lang: settings.language,
          opts: storeOpts,
        }
      : {
          type: 'clear',
          resolved,
          reason: resolved.paused ? 'paused' : 'default',
          lang: settings.language,
          opts: storeOpts,
        };
    const badgeMarkdown = compileBadgeMarkdown(badgeParams);

    const memoryBundle = getMemoryBundle(
      hasMissingIdentity(resolved) ? {} : { characterId: resolved.characterId, userId: resolved.userId },
      memoryOpts,
    );
    const pendingReflection = canRemember && settings.reflectionSuggestTurns > 0 && isPendingReflectionEffective({
      runtime,
      bindings,
      characterId: resolved.characterId,
      userId: resolved.userId,
      opts: storeOpts,
    });

    const pillStatus = getCurrentPillStatus(settings);
    const hostCompat = getHostCompat(settings);
    const deliveryStatus = computeDeliveryStatus({
      resolved,
      runtime,
      transcriptPath: convId ? resolveTranscriptPath(convId, {}, env) : '',
      lang: settings.language,
    });
    const updateStatus = getCurrentUpdateStatus(settings);
    const currentRevision = getStateRevision();
    let hasPendingIntent = false;
    try {
      hasPendingIntent = Boolean(activePillBridge?.peekIntent?.());
    } catch {
      hasPendingIntent = false;
    }

    return {
      ok: true,
      serverBuildId,
      stateRevision: currentRevision,
      deliveryFingerprint,
      memoryFingerprint: getMemoryFileFingerprint(resolved, storeOpts),
      conversationId: convId,
      workspacePath: effWorkspacePath || '',
      resolved: decoratedResolved,
      bindings,
      workspaceBindingKey: findWorkspaceBindingEntry(bindings.workspaces, effWorkspacePath)?.key || '',
      pendingDraft: activeDraft,
      runtime,
      cards,
      pair: decoratePair(resolved.pair),
      favorites: bindings.favorites,
      settings,
      hostCompat,
      deliveryStatus,
      updateStatus,
      pillStatus,
      hasPendingIntent,
      dataDir: getDataDir(storeOpts),
      cliCommands,
      memoryAccessIssue: memoryAccessIssue(runtime, settings, bindings),
      charCount,
      estimatedTokens,
      tokenLevel,
      tokenBreakdown,
      badgeMarkdown,
      previewMetrics: {
        charCount,
        estimatedTokens,
        tokenLevel,
        tokenBreakdown,
      },
      memorySummary: {
        enabled: Boolean(settings.memoryEnabled),
        ...(memoryBundle.legacyPair ? { legacyPair: memoryBundle.legacyPair } : {}),
        migration: hasMissingIdentity(resolved) ? null : migrationNotice(resolved, storeOpts),
        paused: Boolean(bindings.conversations?.[convId]?.memoryPaused),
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
    const rawSettings = readSettings(storeOpts);
    const settings = {
      ...rawSettings,
      language: normalizeLanguage(rawSettings?.language),
    };
    const bindings = readBindings(storeOpts);
    const convId =
      payload.conversationId === undefined
        ? defaultConversationId
        : typeof payload.conversationId === 'string'
          ? payload.conversationId.trim()
          : '';
    const runtime = convId ? readRuntime(convId, storeOpts) : null;
    const wsPath = resolveEffectiveWorkspacePath(convId, payload.workspacePath, runtime);
    const rawDraft = bindings.pendingDraft ?? null;
    const activeDraft =
      !convId && rawDraft && isPendingDraftValid(rawDraft, { workspacePath: wsPath, env }) ? rawDraft : null;

    const hasExplicitOverrides =
      payload.characterId !== undefined ||
      payload.userId !== undefined ||
      payload.pairBody !== undefined;

    let resolved;
    if (hasExplicitOverrides) {
      const baseResolved = convId || wsPath || activeDraft
        ? resolveEffectiveConfig({
            conversationId: convId,
            workspacePath: wsPath,
            bindings,
            settings,
            draftOverride: activeDraft,
            opts: storeOpts,
          })
        : null;

      const charId =
        payload.characterId !== undefined
          ? payload.characterId || null
          : baseResolved?.characterId ?? null;
      const userId =
        payload.userId !== undefined ? payload.userId || null : baseResolved?.userId ?? null;

      const character = typeof charId === 'string' && charId ? getCard('character', charId, storeOpts) : null;
      const user = typeof userId === 'string' && userId ? getCard('user', userId, storeOpts) : null;
      let pair = null;
      if (character && user) {
        if (typeof payload.pairBody === 'string') {
          pair = { characterId: character.id, userId: user.id, body: payload.pairBody };
        } else {
          pair = getPair(character.id, user.id, storeOpts);
        }
      }

      const active = Boolean(character || user);
      resolved = {
        active,
        paused: false,
        conversationId: convId,
        workspacePath: wsPath,
        characterId: character?.id ?? null,
        userId: user?.id ?? null,
        character,
        user,
        pair,
        source: 'preview',
        sources: { character: 'preview', user: 'preview' },
        warnings: [],
      };
    } else {
      resolved = resolveEffectiveConfig({
        conversationId: convId,
        workspacePath: wsPath || '',
        bindings,
        settings,
        draftOverride: activeDraft,
        opts: storeOpts,
      });
    }

    const temporalAwareness =
      typeof payload.includeTemporal === 'boolean'
        ? payload.includeTemporal
        : settings.temporalAwareness;

    const previewSettings = { ...settings,
      memoryEnabled: payload.includeMemory !== false && memoryAllowed(resolved, settings, bindings) };
    const memoryScope = { ...resolved, workspacePath: runtime?.workspacePath ?? wsPath };
    const memorySnapshot = buildMemorySnapshot({
      resolved: memoryScope, settings: previewSettings, opts: { ...storeOpts, boundedMarkdown: true },
    });
    const memoryInstructions = previewToolProtocol(memoryScope, previewSettings, bindings);

    const compiled = compileFullPromptDetailed(resolved, {
      lastInteractionAt: runtime?.lastInteractionAt || null,
      temporalAwareness,
      reunionGapMinutes: settings.reunionGapMinutes,
      memoryInstructions,
      memoryBlock: memorySnapshot.memoryBlock || '',
      lang: settings.language,
    });
    const promptText = compiled.prompt;
    const charCount = compiled.charCount;
    const estimatedTokens = compiled.estimatedTokens;
    const tokenLevel = compiled.tokenLevel;
    const tokenBreakdown = compiled.tokenBreakdown;
    const deliveryStatus = computeDeliveryStatus({
      resolved,
      runtime,
      transcriptPath: convId ? resolveTranscriptPath(convId, {}, env) : '',
      lang: settings.language,
    });
    const badgeParams = resolved.active
      ? {
          type: 'full',
          resolved,
          reason: 'init',
          lang: settings.language,
          opts: storeOpts,
        }
      : {
          type: 'clear',
          resolved,
          reason: resolved.paused ? 'paused' : 'default',
          lang: settings.language,
          opts: storeOpts,
        };
    const badgeMarkdown = compileBadgeMarkdown(badgeParams);
    const rawBadgeView = buildBadgeViewModel(badgeParams);
    const badgeView = {
      ...rawBadgeView,
      avatars: rawBadgeView.avatars.map((item) => ({
        kind: item.kind,
        name: item.name,
        avatarUrl: item.avatar ? `/api/avatar?file=${encodeURIComponent(item.avatar)}` : '',
      })),
    };
    const marketReceipts = getMarketReceiptsMap();

    return {
      ok: true,
      active: resolved.active,
      paused: Boolean(resolved.paused),
      promptText,
      charCount,
      estimatedTokens,
      tokenLevel,
      tokenBreakdown,
      deliveryStatus,
      badgeMarkdown,
      badgeView,
      memorySnapshot: {
        enabled: memorySnapshot.enabled,
        charCount: memorySnapshot.charCount,
        includedIds: memorySnapshot.includedIds,
        truncated: memorySnapshot.truncated,
        memorySnapshotHash: memorySnapshot.memorySnapshotHash,
        stats: memorySnapshot.stats,
      },
      resolved: {
        ...resolved,
        character: decorateCard(resolved.character, marketReceipts),
        user: decorateCard(resolved.user),
      },
    };
  }

  /**
   * Declarative POST route map.
   *
   * @type {Map<string, (body: any) => Promise<any> | any>}
   */
  const postRoutes = new Map([
    [
      '/api/bootstrap',
      (body = {}) => {
        const previous = blankWorkspacePath;
        const snapshot = buildBootstrapSnapshot({
          conversationId: body.conversationId,
          workspacePath: body.workspacePath,
        });
        if (!snapshot.conversationId && previous !== blankWorkspacePath) {
          notifyPillBridge('/api/bootstrap');
        }
        return snapshot;
      },
    ],
    [
      '/api/sync/status',
      (body = {}) => {
        const convId =
          body?.conversationId === undefined
            ? defaultConversationId
            : typeof body.conversationId === 'string'
              ? body.conversationId.trim()
              : '';
        const runtime = convId ? readRuntime(convId, storeOpts) : null;
        const effWs = resolveEffectiveWorkspacePath(convId, body?.workspacePath, runtime);
        const bindings = readChatBindings(convId, runtime);
        const settings = readSettings(storeOpts);
        const hasPendingDraft = Boolean(
          bindings.pendingDraft && isPendingDraftValid(bindings.pendingDraft, { workspacePath: effWs, conversationId: convId, env }),
        );
        let hasPendingIntent = false;
        try {
          hasPendingIntent = Boolean(activePillBridge?.peekIntent?.());
        } catch {
          hasPendingIntent = false;
        }
        const updateStatus = getCurrentUpdateStatus(settings);
        return {
          ok: true,
          serverBuildId,
          stateRevision: getStateRevision(),
          deliveryFingerprint: computeConversationDeliveryFingerprint(convId, runtime),
          memoryAccessIssue: memoryAccessIssue(runtime, settings, bindings),
          memoryFingerprint: body.memoryTarget ? getMemoryFileFingerprint(body.memoryTarget, storeOpts) : '',
          historyStamp: body.historyKey ? editorHistoryStamp({
            convId, runtime, wsPath: effWs, characterId: body.memoryTarget?.characterId, userId: body.memoryTarget?.userId,
          }, body.historyKey, storeOpts) : '',
          hasPendingIntent,
          hasPendingDraft,
          updateStatus,
        };
      },
    ],
    [
      '/api/binding/set',
      (body = {}) => {
        if (!body || typeof body !== 'object') {
          throw Object.assign(new Error('Request body must be a JSON object'), { status: 400 });
        }
        const convId = typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
        if (typeof body.workspacePath === 'string' && body.workspacePath.trim()) {
          rememberWorkspace(convId, body.workspacePath);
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
        bumpStateRevision();
        notifyPillBridge('/api/binding/set', {
          scope: body.scope,
          conversationId: convId,
        });
        return buildBootstrapSnapshot({
          conversationId: body.conversationId,
          workspacePath: body.workspacePath,
        });
      },
    ],
    [
      '/api/draft/set',
      (body = {}) => {
        if (!body || typeof body !== 'object' || !body.patch || typeof body.patch !== 'object' || Array.isArray(body.patch)) {
          throw Object.assign(new Error('patch object is required'), { status: 400 });
        }
        const effWs = resolveEffectiveWorkspacePath('', body.workspacePath);
        // The last send may have completed in a different window before the
        // blank pane's next refresh. Settle that receipt before editing again.
        readChatBindings('', null);
        const res = setPendingDraft(
          {
            patch: body.patch,
            workspacePath: effWs,
            ...(body.ttlMs !== undefined ? { ttlMs: body.ttlMs } : {}),
          },
          storeOpts,
        );
        bumpStateRevision();
        notifyPillBridge('/api/draft/set', { workspacePath: effWs });
        const snapshot = buildBootstrapSnapshot({
          conversationId: typeof body.conversationId === 'string' ? body.conversationId.trim() : '',
          workspacePath: effWs,
        });
        return {
          ...snapshot,
          draft: res.draft,
        };
      },
    ],
    [
      '/api/draft/clear',
      (body = {}) => {
        const effWs = resolveEffectiveWorkspacePath('', body?.workspacePath);
        readChatBindings('', null);
        const res = clearPendingDraft(storeOpts);
        bumpStateRevision();
        notifyPillBridge('/api/draft/clear', { workspacePath: effWs });
        const snapshot = buildBootstrapSnapshot({
          conversationId: typeof body?.conversationId === 'string' ? body.conversationId.trim() : '',
          workspacePath: effWs,
        });
        return {
          ...snapshot,
          cleared: Boolean(res.cleared),
        };
      },
    ],
    [
      '/api/draft/claim',
      (body = {}) => {
        const convId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
        if (!convId) {
          throw Object.assign(new Error('conversationId is required for draft claim'), { status: 400 });
        }
        const runtime = readRuntime(convId, storeOpts);
        const effWs = resolveEffectiveWorkspacePath(convId, body?.workspacePath, runtime);
        const res = claimPendingDraft(
          {
            conversationId: convId,
            workspacePath: effWs,
            expectedToken: body?.expectedToken,
            waitForHook: body?.waitForHook === true,
            allowOverwrite: Boolean(body?.allowOverwrite),
          },
          storeOpts,
        );
        if (res.claimed) {
          bumpStateRevision();
          notifyPillBridge('/api/draft/claim', { conversationId: convId, workspacePath: effWs });
        }
        const snapshot = buildBootstrapSnapshot({
          conversationId: convId,
          workspacePath: effWs,
        });
        return {
          ...snapshot,
          claimed: Boolean(res.claimed),
          claimedDraft: res.draft ?? null,
        };
      },
    ],
    [
      '/api/conversation/reanchor',
      (body = {}) => {
        const convId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
        if (!convId) {
          throw Object.assign(new Error('conversationId is required for reanchor'), { status: 400 });
        }
        if (typeof body?.workspacePath === 'string' && body.workspacePath.trim()) {
          rememberWorkspace(convId, body.workspacePath);
        }
        const res = bumpReanchorToken(convId, storeOpts);
        bumpStateRevision();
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
        const convId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
        const effWs = resolveEffectiveWorkspacePath(convId, body?.workspacePath);
        if (body?.action === 'apply' && (body?.scope === 'draft' || (!body?.scope && !convId))) {
          const targetId = String(body?.id || body?.favorite?.id || '').trim();
          const bindings = readChatBindings('', null);
          const found = bindings.favorites.find((f) => f.id === targetId);
          if (!found) {
            throw Object.assign(new Error(`Favorite not found: ${targetId}`), { status: 404 });
          }
          setPendingDraft(
            {
              patch: {
                characterId: found.characterId ?? null,
                userId: found.userId ?? null,
              },
              workspacePath: effWs,
            },
            storeOpts,
          );
          bumpStateRevision();
          notifyPillBridge('/api/favorites/save', {
            action: 'apply',
            scope: 'draft',
            conversationId: convId,
          });
          const snapshot = buildBootstrapSnapshot({
            conversationId: convId,
            workspacePath: effWs,
          });
          return {
            ...snapshot,
            action: 'apply',
            favorite: found,
            scope: 'draft',
          };
        }

        const result = manageFavorite(
          {
            action: body?.action,
            favorite: body?.favorite,
            id: body?.id,
            scope: body?.scope,
            conversationId: body?.conversationId,
            workspacePath: body?.workspacePath || (body?.scope === 'workspace' ? effWs : ''),
          },
          storeOpts,
        );
        bumpStateRevision();
        notifyPillBridge('/api/favorites/save', {
          action: body?.action,
          conversationId: convId,
        });
        const snapshot = buildBootstrapSnapshot({
          conversationId: body?.conversationId,
          workspacePath: body?.workspacePath || effWs,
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
          card: decorateCard(card, getMarketReceiptsMap()),
          rawMarkdown: card.rawMarkdown,
        };
      },
    ],
    [
      '/api/cards/save',
      (body = {}) => {
        const conflict = !body?.createNew && checkCardRevision(body);
        if (conflict) return conflict;
        const kind = body?.kind;
        const saved = saveCard(
          kind,
          {
            id: body?.id,
            rawMarkdown: body?.rawMarkdown,
            meta: body?.meta,
            body: body?.body,
            createNew: Boolean(body?.createNew),
            copyOf: body?.copyOf,
            backupBeforeEdit: true,
          },
          storeOpts,
        );
        bumpStateRevision();
        notifyPillBridge('/api/cards/save', { kind, id: saved.id });
        const marketReceipts = getMarketReceiptsMap();
        return {
          ok: true,
          stateRevision,
          card: decorateCard(saved, marketReceipts),
          cards: listDecoratedCards(storeOpts, marketApi.readMarketReceipts),
        };
      },
    ],
    [
      '/api/cards/delete',
      (body = {}) => {
        const conflict = checkCardRevision(body);
        if (conflict) return conflict;
        const kind = body?.kind;
        const id = body?.id;
        const result = deleteCard(kind, id, storeOpts);
        if (kind === 'character' && result.deleted) {
          const doc = marketApi.readMarketReceipts(storeOpts);
          if (Object.hasOwn(doc.receipts, id)) {
            delete doc.receipts[id];
            writeMarketReceipts(doc, storeOpts);
          }
        }
        bumpStateRevision();
        notifyPillBridge('/api/cards/delete', { kind, id });
        return {
          ok: true,
          stateRevision,
          deleted: result.deleted,
          removedAvatar: result.removedAvatar,
          prunedBindings: result.prunedBindings,
          cards: listDecoratedCards(storeOpts, marketApi.readMarketReceipts),
          bindings: readBindings(storeOpts),
        };
      },
    ],
    [
      '/api/cards/backups',
      (body = {}) => {
        const kind = body?.kind;
        const rawId = typeof body?.id === 'string' ? body.id.trim() : '';
        if (kind !== 'character' && kind !== 'user') {
          throw Object.assign(new Error(`Invalid card kind: ${String(kind)}`), { status: 400 });
        }
        if (!rawId || !isValidId(rawId)) {
          throw Object.assign(new Error(`Invalid card id: ${String(body?.id ?? '')}`), { status: 400 });
        }
        const backups = listCardBackups(kind, rawId, storeOpts).map((entry) => ({
          fileName: entry.fileName,
          size: entry.size,
          mtimeMs: entry.mtimeMs,
          createdAt: new Date(entry.mtimeMs).toISOString(),
        }));
        let preview = null;
        if (typeof body?.previewFile === 'string' && body.previewFile.trim()) {
          const snap = readCardBackup(kind, rawId, body.previewFile.trim(), storeOpts);
          const marketReceipts = getMarketReceiptsMap();
          preview = {
            kind: snap.kind,
            id: snap.id,
            fileName: snap.fileName,
            size: snap.size,
            mtimeMs: snap.mtimeMs,
            createdAt: new Date(snap.mtimeMs).toISOString(),
            rawMarkdown: snap.rawMarkdown,
            card: decorateCard(snap.card, marketReceipts),
          };
        }
        return {
          ok: true,
          kind,
          id: rawId,
          backups,
          preview,
        };
      },
    ],
    [
      '/api/cards/restore',
      (body = {}) => {
        const kind = body?.kind;
        const rawId = typeof body?.id === 'string' ? body.id.trim() : '';
        const fileName = typeof body?.fileName === 'string' ? body.fileName.trim() : '';
        if (kind !== 'character' && kind !== 'user') {
          throw Object.assign(new Error(`Invalid card kind: ${String(kind)}`), { status: 400 });
        }
        if (!rawId || !isValidId(rawId)) {
          throw Object.assign(new Error(`Invalid card id: ${String(body?.id ?? '')}`), { status: 400 });
        }
        if (!fileName) {
          throw Object.assign(new Error('Backup fileName is required'), { status: 400 });
        }
        const conflict = checkCardRevision(body);
        if (conflict) return conflict;
        const restored = restoreCardBackup(kind, rawId, fileName, storeOpts);
        bumpStateRevision();
        notifyPillBridge('/api/cards/restore', { kind, id: rawId, restoredFrom: restored.restoredFrom });
        const marketReceipts = getMarketReceiptsMap();
        const bootstrap = buildBootstrapSnapshot({
          conversationId: body?.conversationId,
          workspacePath: body?.workspacePath,
        });
        return {
          ok: true,
          stateRevision,
          card: decorateCard(restored.card, marketReceipts),
          backedUpCurrent: restored.backedUpCurrent
            ? {
                fileName: restored.backedUpCurrent.fileName,
                bytes: restored.backedUpCurrent.bytes,
                createdAt: restored.backedUpCurrent.createdAt,
              }
            : null,
          restoredFrom: restored.restoredFrom,
          bootstrap,
        };
      },
    ],
    [
      '/api/cards/export-bundle',
      (body = {}) => {
        const kind = body?.kind;
        const rawId = typeof body?.id === 'string' ? body.id.trim() : '';
        if (kind !== 'character' && kind !== 'user') {
          throw Object.assign(new Error(`Invalid card kind: ${String(kind)}`), { status: 400 });
        }
        if (!rawId || !isValidId(rawId)) {
          throw Object.assign(new Error(`Invalid card id: ${String(body?.id ?? '')}`), { status: 400 });
        }
        const card = getCard(kind, rawId, storeOpts);
        if (!card) {
          throw Object.assign(new Error(`Card not found: ${kind}/${rawId}`), { status: 404 });
        }
        const requestedLang = typeof body?.lang === 'string' && body.lang.trim() ? body.lang.trim() : '';
        const bundle = marketApi.buildMarketExportBundle(card, {
          lang: requestedLang,
          ...(typeof body?.category === 'string' ? { category: body.category } : {}),
          ...(typeof body?.version === 'string' ? { version: body.version } : {}),
          ...(typeof body?.license === 'string' ? { license: body.license } : {}),
          ...(typeof body?.authorName === 'string' ? { authorName: body.authorName } : {}),
          ...(typeof body?.authorGithub === 'string' ? { authorGithub: body.authorGithub } : {}),
          ...(typeof body?.avatarCredit === 'string' ? { avatarCredit: body.avatarCredit } : {}),
          ...(typeof body?.avatarCreditNote === 'string' ? { avatarCreditNote: body.avatarCreditNote } : {}),
        });
        return {
          ok: true,
          bundle,
        };
      },
    ],
    [
      '/api/pair/save',
      (body = {}) => {
        if (typeof body?.expectedRevision === 'string') {
          const current = getPair(body.characterId, body.userId, storeOpts);
          const conflict = checkNoteRevision(body.expectedRevision, current?.body);
          if (conflict) return conflict;
        }
        const pair = savePair(body?.characterId, body?.userId, body?.body ?? '', storeOpts);
        bumpStateRevision();
        notifyPillBridge('/api/pair/save', {
          characterId: pair.characterId,
          userId: pair.userId,
        });
        return {
          ok: true,
          stateRevision,
          pair: decoratePair(pair),
        };
      },
    ],
    [
      '/api/avatar/upload',
      (body = {}) => {
        const conflict = checkCardRevision(body);
        if (conflict) return conflict;
        const result = saveAvatar(
          {
            kind: body?.kind,
            id: body?.id,
            mimeType: body?.mimeType ?? '',
            base64: body?.base64,
          },
          storeOpts,
        );
        bumpStateRevision();
        notifyPillBridge('/api/avatar/upload', { kind: body?.kind, id: body?.id });
        const marketReceipts = getMarketReceiptsMap();
        return {
          ok: true,
          stateRevision,
          fileName: result.fileName,
          mimeType: result.mimeType,
          size: result.size,
          url: `/api/avatar?file=${encodeURIComponent(result.fileName)}`,
          card: decorateCard(result.card, marketReceipts),
          cards: listDecoratedCards(storeOpts, marketApi.readMarketReceipts),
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
        const normalizedPatch = Object.prototype.hasOwnProperty.call(body.patch, 'language')
          ? { ...body.patch, language: normalizeLanguage(body.patch.language) }
          : body.patch;
        const saved = saveSettings(normalizedPatch, storeOpts);
        const settings = {
          ...saved,
          language: normalizeLanguage(saved?.language),
        };
        if (Object.prototype.hasOwnProperty.call(normalizedPatch, 'composerPillEnabled')) {
          try {
            await activePillBridge?.setEnabled?.(Boolean(settings.composerPillEnabled));
          } catch {
            // Fail-open: settings are saved even if live CDP pill toggle fails
          }
        }
        bumpStateRevision();
        notifyPillBridge('/api/settings/save', { language: settings.language });
        return {
          ok: true,
          stateRevision,
          settings,
          hostCompat: getHostCompat(settings),
          pillStatus: getCurrentPillStatus(settings),
          updateStatus: getCurrentUpdateStatus(settings),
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
      '/api/memory/migration-dismiss',
      (body = {}) => {
        const ctx = resolveMemoryContext(body);
        dismissMigration(ctx.resolved, body.key, storeOpts);
        bumpStateRevision();
        return { ok: true, stateRevision };
      },
    ],
    [
      '/api/memory/history',
      (body = {}) => {
        const ctx = resolveMemoryContext(body);
        return { ok: true, libraryKey: body.libraryKey, ...editorHistory(ctx, body, storeOpts) };
      },
    ],
    [
      '/api/memory/change',
      (body = {}) => {
        const ctx = resolveMemoryContext(body);
        const result = changeLibrary(ctx, body, storeOpts);
        bumpStateRevision();
        return { ok: true, target: body.action, result, stateRevision, bundle: getEditorMemory(ctx, storeOpts),
          memoryFingerprint: getMemoryFileFingerprint(ctx, storeOpts) };
      },
    ],
    [
      '/api/memory/get',
      (body = {}) => {
        const ctx = resolveMemoryContext(body);
        const bundle = getEditorMemory(ctx, storeOpts);
        const pendingReflection = ctx.settings.reflectionSuggestTurns > 0 &&
          memoryAllowed(ctx.resolved, ctx.settings, ctx.bindings) && isPendingReflectionEffective({
          runtime: ctx.runtime,
          bindings: ctx.bindings,
          characterId: ctx.resolved.characterId,
          userId: ctx.resolved.userId,
          opts: storeOpts,
        });
        return {
          ok: true,
          bundle,
          memoryFingerprint: getMemoryFileFingerprint(ctx, storeOpts),
          pendingReflection: Boolean(pendingReflection),
        };
      },
    ],
    [
      '/api/memory/save',
      (body = {}) => withMemoryLock(storeOpts, () => {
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
        const editOpts = { ...storeOpts, expectedRevision: body.expectedRevision };
        if ((target === 'shared' || target === 'core') && typeof body.expectedRevision === 'string') {
          const current = target === 'shared'
            ? getSharedMemory(ctx.userId, storeOpts)
            : getPairCoreMemory(ctx.characterId, ctx.userId, storeOpts);
          const conflict = checkNoteRevision(body.expectedRevision, current.exists ? current.content : null);
          if (conflict) return conflict;
        }
        let actionResult = null;

        if (target === 'shared') {
          if (!ctx.userId) {
            throw Object.assign(new Error('userId is required for shared memory'), { status: 400 });
          }
          actionResult = saveSharedMemory(ctx.userId, String(body.content ?? ''), storeOpts);
        } else if (target === 'core') {
          if (!isMemoryPair(ctx.characterId, ctx.userId)) {
            throw Object.assign(new Error('characterId is required for core memory'), {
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
          if (!isMemoryPair(ctx.characterId, ctx.userId)) {
            throw Object.assign(
              new Error('characterId is required for journal entries'),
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
          if (!isMemoryPair(ctx.characterId, ctx.userId)) {
            throw Object.assign(
              new Error('characterId is required for journal entries'),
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
          actionResult = updateJournalEntry(ctx.characterId, ctx.userId, entryId, patch, editOpts);
        } else if (target === 'journal_delete') {
          if (!isMemoryPair(ctx.characterId, ctx.userId)) {
            throw Object.assign(
              new Error('characterId is required for journal entries'),
              { status: 400 },
            );
          }
          const entryId = typeof body.id === 'string' ? body.id.trim() : '';
          if (!entryId) {
            throw Object.assign(new Error('id is required for journal_delete'), { status: 400 });
          }
          actionResult = deleteJournalEntry(ctx.characterId, ctx.userId, entryId, editOpts);
        } else if (target === 'journal_pin') {
          if (!isMemoryPair(ctx.characterId, ctx.userId)) {
            throw Object.assign(
              new Error('characterId is required for journal entries'),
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
            editOpts,
          );
        }

        // Browsing a different pair must not dismiss the active conversation's reminder.
        const activeTarget = ctx.userId === ctx.resolved.userId &&
          (target === 'shared' || ctx.characterId === ctx.resolved.characterId);
        const updatedBindings = ctx.convId && activeTarget ? recordReflectionAck(ctx.convId) : ctx.bindings;

        const bundle = getEditorMemory(ctx, storeOpts);
        const pendingReflection = ctx.settings.reflectionSuggestTurns > 0 &&
          memoryAllowed(ctx.resolved, ctx.settings, ctx.bindings) && isPendingReflectionEffective({
          runtime: ctx.runtime,
          bindings: updatedBindings,
          characterId: ctx.resolved.characterId,
          userId: ctx.resolved.userId,
          opts: storeOpts,
        });
        const preview = buildPreview({
          conversationId: ctx.convId,
          workspacePath: ctx.wsPath,
        });
        bumpStateRevision();
        notifyPillBridge('/api/memory/save', { target, conversationId: ctx.convId });

        return {
          ok: true,
          stateRevision,
          target,
          ...(actionResult?.entry ? { entry: decorateEntry(actionResult.entry) } : {}),
          ...(typeof actionResult?.deleted === 'boolean' ? { deleted: actionResult.deleted } : {}),
          bundle,
          memoryFingerprint: getMemoryFileFingerprint(ctx, storeOpts),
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
      }),
    ],
    [
      '/api/update/status',
      () => {
        if (!activeUpdater) {
          throw Object.assign(new Error('Updater unavailable'), { status: 503, code: 'UPDATER_UNAVAILABLE' });
        }
        const settings = readSettings(storeOpts);
        const status = getCurrentUpdateStatus(settings);
        return {
          ok: true,
          status,
          updateStatus: status,
        };
      },
    ],
    [
      '/api/update/check',
      async (body = {}) => {
        if (!activeUpdater) {
          throw Object.assign(new Error('Updater unavailable'), { status: 503, code: 'UPDATER_UNAVAILABLE' });
        }
        const rawSettings = readSettings(storeOpts);
        const settings = {
          ...rawSettings,
          language: normalizeLanguage(rawSettings?.language),
        };
        const force = body?.force !== false;
        const rawStatus = await activeUpdater.checkForUpdates({ force, lang: settings.language });
        const status = enrichUpdateStatus(rawStatus);
        bumpStateRevision();
        notifyPillBridge('/api/update/check', {
          updateAvailable: Boolean(status?.updateAvailable),
          latestVersion: status?.latestVersion || null,
        });
        return {
          ok: true,
          stateRevision,
          status,
          updateStatus: status,
        };
      },
    ],
    [
      '/api/update/apply',
      async (body = {}) => {
        if (!activeUpdater) {
          throw Object.assign(new Error('Updater unavailable'), { status: 503, code: 'UPDATER_UNAVAILABLE' });
        }
        const result = await activeUpdater.applyUpdate({
          expectedVersion: typeof body?.expectedVersion === 'string' ? body.expectedVersion.trim() : undefined,
          targetTag: typeof body?.targetTag === 'string' ? body.targetTag.trim() : undefined,
        });
        const settings = readSettings(storeOpts);
        const status = getCurrentUpdateStatus(settings);
        bumpStateRevision();
        notifyPillBridge('/api/update/apply', {
          updated: Boolean(result?.updated),
          toVersion: result?.toVersion || null,
        });
        if (result?.updated && result?.willRestart && onSelfRestart) {
          const timer = setTimeout(() => {
            try {
              onSelfRestart(result);
            } catch {
              // Ignore self-restart callback errors
            }
          }, Number.isInteger(opts.selfRestartDelayMs) && opts.selfRestartDelayMs >= 0 ? opts.selfRestartDelayMs : 350);
          timer.unref?.();
        }
        return {
          ...result,
          ok: true,
          stateRevision,
          status,
          updateStatus: status,
        };
      },
    ],
    [
      '/api/update/dismiss',
      (body = {}) => {
        const currentStatus = getCurrentUpdateStatus();
        let nextDismissed = '';
        if (body?.clear === true || body?.version === '' || body?.version === null) {
          nextDismissed = '';
        } else if (typeof body?.version === 'string' && body.version.trim()) {
          nextDismissed = body.version.trim();
        } else if (currentStatus?.latestVersion) {
          nextDismissed = String(currentStatus.latestVersion).trim();
        } else {
          throw Object.assign(new Error('version is required to dismiss update'), { status: 400 });
        }
        const saved = saveSettings({ dismissedUpdateVersion: nextDismissed }, storeOpts);
        const settings = {
          ...saved,
          language: normalizeLanguage(saved?.language),
        };
        const updateStatus = getCurrentUpdateStatus(settings);
        bumpStateRevision();
        notifyPillBridge('/api/update/dismiss', {
          dismissedUpdateVersion: settings.dismissedUpdateVersion,
        });
        return {
          ok: true,
          stateRevision,
          settings,
          updateStatus,
        };
      },
    ],
    [
      '/api/market/catalog',
      async (body = {}) => {
        const settings = readSettings(storeOpts);
        const result = await marketApi.fetchMarketCatalog({
          ...storeOpts,
          forceRefresh: Boolean(body?.forceRefresh),
          customFeeds: Array.isArray(settings?.marketCustomFeeds) ? settings.marketCustomFeeds : [],
          ...(marketFetchImpl ? { fetchImpl: marketFetchImpl } : {}),
        });
        const cards = Array.isArray(result?.cards) ? result.cards.map(decorateMarketCard) : [];
        const catalog =
          result?.catalog && typeof result.catalog === 'object'
            ? { ...result.catalog, cards }
            : null;
        return {
          ...result,
          cards,
          catalog,
          receipts: getMarketReceiptsMap(),
        };
      },
    ],
    [
      '/api/market/card-detail',
      async (body = {}) => {
        const key = typeof body?.key === 'string' ? body.key.trim() : '';
        if (!key || !MARKET_KEY_REGEX.test(key)) {
          throw Object.assign(new Error(`Invalid market card key: "${String(body?.key ?? '')}"`), {
            status: 400,
            code: 'ERR_INVALID_MARKET_KEY',
          });
        }
        const settings = readSettings(storeOpts);
        const uiLang = normalizeLanguage(settings?.language);
        const result = await marketApi.fetchMarketCardDetail(
          {
            key,
            ...(typeof body?.lang === 'string' && body.lang.trim() ? { lang: body.lang.trim() } : {}),
            uiLang,
            forceRefresh: Boolean(body?.forceRefresh),
            ...(marketFetchImpl ? { fetchImpl: marketFetchImpl } : {}),
          },
          storeOpts,
        );
        if (!result?.ok) {
          if (result?.code === 'ERR_CARD_NOT_FOUND') {
            throw Object.assign(new Error(result.error || `Market card not found: ${key}`), {
              status: 404,
              code: 'ERR_CARD_NOT_FOUND',
            });
          }
          if (
            result?.code === 'ERR_INVALID_MARKET_KEY' ||
            result?.code === 'ERR_INVALID_ASSET_PATH' ||
            result?.code === 'ERR_VARIANT_NOT_FOUND' ||
            result?.code === 'ERR_SHA256_MISMATCH'
          ) {
            throw Object.assign(new Error(result.error || 'Invalid market card request'), {
              status: 400,
              code: result.code,
            });
          }
          return {
            ...result,
            ok: false,
            avatarProxyUrl: '',
            languages: [],
            parsed: null,
          };
        }
        const decoratedCard = decorateMarketCard(result.card);
        return {
          ...result,
          card: decoratedCard,
          languages: result.availableLanguages || decoratedCard?.languages || [],
          parsed: {
            meta: result.meta || {},
            body: result.body || '',
          },
          avatarProxyUrl: decoratedCard?.avatarProxyUrl || '',
        };
      },
    ],
    [
      '/api/market/adopt',
      async (body = {}) => {
        const key = typeof body?.key === 'string' ? body.key.trim() : '';
        if (!key || !MARKET_KEY_REGEX.test(key)) {
          throw Object.assign(new Error(`Invalid market card key: "${String(body?.key ?? '')}"`), {
            status: 400,
            code: 'ERR_INVALID_MARKET_KEY',
          });
        }
        const convId =
          body?.conversationId === undefined
            ? defaultConversationId
            : typeof body.conversationId === 'string'
              ? body.conversationId.trim()
              : '';
        const runtime = convId ? readRuntime(convId, storeOpts) : null;
        const effWs = resolveEffectiveWorkspacePath(convId, body?.workspacePath, runtime);
        const settings = readSettings(storeOpts);
        const uiLang = normalizeLanguage(settings?.language);

        if (!convId && body?.bindNow) readChatBindings('', null);
        const result = await marketApi.adoptMarketCard(
          {
            key,
            expectedPreviewId: body.expectedPreviewId,
            ...(typeof body?.lang === 'string' && body.lang.trim() ? { lang: body.lang.trim() } : {}),
            uiLang,
            conflictStrategy: typeof body?.conflictStrategy === 'string' ? body.conflictStrategy.trim() : '',
            copyId: typeof body?.copyId === 'string' ? body.copyId.trim() : '',
            bindNow: Boolean(body?.bindNow),
            conversationId: convId,
            workspacePath: effWs,
            forceRefresh: Boolean(body?.forceRefresh),
            ...(marketFetchImpl ? { fetchImpl: marketFetchImpl } : {}),
          },
          storeOpts,
        );

        if (result?.ok) {
          bumpStateRevision();
          notifyPillBridge('/api/market/adopt', {
            localId: result.localId,
            bindNow: Boolean(body?.bindNow),
            conversationId: convId,
          });
          const bootstrap = buildBootstrapSnapshot({
            conversationId: convId,
            workspacePath: effWs,
          });
          const marketReceipts = getMarketReceiptsMap();
          return {
            ...result,
            card: decorateCard(result.card, marketReceipts),
            stateRevision,
            bootstrap,
          };
        }

        if (result?.conflict) {
          return {
            ...result,
            message:
              result.message ||
              `Local card "${result.localId}" already exists (${result.reason || 'conflict'})`,
          };
        }

        if (
          result?.code === 'ERR_INVALID_CONFLICT_STRATEGY' ||
          result?.code === 'ERR_INVALID_COPY_ID' ||
          result?.code === 'ERR_COPY_ID_EXISTS' ||
          result?.code === 'ERR_INVALID_MARKET_KEY'
        ) {
          throw Object.assign(new Error(result.error || 'Invalid adopt request'), {
            status: 400,
            code: result.code,
          });
        }
        if (result?.code === 'ERR_CARD_NOT_FOUND') {
          throw Object.assign(new Error(result.error || `Market card not found: ${key}`), {
            status: 404,
            code: result.code,
          });
        }
        return result || { ok: false, error: 'Failed to adopt market card', code: 'ERR_ADOPT_FAILED' };
      },
    ],
    [
      '/api/market/import-url',
      async (body = {}) => {
        const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
        if (!rawUrl) {
          throw Object.assign(new Error('url is required'), { status: 400, code: 'ERR_INVALID_URL' });
        }
        const rawAction = body?.action === undefined || body?.action === '' ? 'preflight' : String(body.action).trim();
        if (rawAction !== 'preflight' && rawAction !== 'import') {
          throw Object.assign(new Error(`Invalid import action: "${rawAction}" (expected "preflight" or "import")`), {
            status: 400,
            code: 'BAD_REQUEST',
          });
        }

        const settings = readSettings(storeOpts);
        const uiLang = normalizeLanguage(settings?.language);
        const lang = typeof body?.lang === 'string' && body.lang.trim() ? body.lang.trim() : undefined;

        const throwIfUrlValidationError = (res) => {
          if (!res || res.ok || res.conflict || res.blocked) return;
          if (res.code === 'ERR_PAYLOAD_TOO_LARGE') {
            throw Object.assign(new Error(res.error || 'Remote payload too large'), {
              status: 413,
              code: res.code,
            });
          }
          if (
            res.code === 'ERR_UNTRUSTED_HOST' ||
            res.code === 'ERR_HTTPS_REQUIRED' ||
            res.code === 'ERR_UNSAFE_URL' ||
            res.code === 'ERR_INVALID_URL' ||
            res.code === 'ERR_UNSUPPORTED_URL' ||
            res.code === 'ERR_INVALID_CARD_MARKDOWN' ||
            res.code === 'ERR_INVALID_CARD_ID' ||
            res.code === 'ERR_INVALID_META_JSON' ||
            res.code === 'ERR_INVALID_AVATAR' ||
            res.code === 'ERR_UNSAFE_AVATAR' ||
            res.code === 'ERR_INVALID_CONFLICT_STRATEGY' ||
            res.code === 'ERR_INVALID_COPY_ID' ||
            res.code === 'ERR_COPY_ID_EXISTS'
          ) {
            throw Object.assign(new Error(res.error || 'Invalid import URL'), {
              status: 400,
              code: res.code,
            });
          }
        };

        if (rawAction === 'import') {
          const convId =
            body?.conversationId === undefined
              ? defaultConversationId
              : typeof body.conversationId === 'string'
                ? body.conversationId.trim()
                : '';
          const runtime = convId ? readRuntime(convId, storeOpts) : null;
          const effWs = resolveEffectiveWorkspacePath(convId, body?.workspacePath, runtime);
          if (!convId && body?.bindNow) readChatBindings('', null);
          const result = await marketApi.importMarketUrl(
            {
              url: rawUrl,
              expectedPreviewId: body.expectedPreviewId,
              ...(lang ? { lang } : {}),
              uiLang,
              conflictStrategy: typeof body?.conflictStrategy === 'string' ? body.conflictStrategy.trim() : '',
              copyId: typeof body?.copyId === 'string' ? body.copyId.trim() : '',
              bindNow: Boolean(body?.bindNow),
              allowRiskyImport: Boolean(body?.allowRiskyImport),
              conversationId: convId,
              workspacePath: effWs,
              ...(marketFetchImpl ? { fetchImpl: marketFetchImpl } : {}),
            },
            storeOpts,
          );
          if (result?.ok) {
            bumpStateRevision();
            notifyPillBridge('/api/market/import-url', {
              localId: result.localId,
              bindNow: Boolean(body?.bindNow),
              conversationId: convId,
            });
            const bootstrap = buildBootstrapSnapshot({
              conversationId: convId,
              workspacePath: effWs,
            });
            const marketReceipts = getMarketReceiptsMap();
            return {
              ...result,
              card: decorateCard(result.card, marketReceipts),
              stateRevision,
              bootstrap,
            };
          }
          if (result?.conflict) {
            return {
              ...result,
              message:
                result.message ||
                `Local card "${result.localId}" already exists (${result.reason || 'conflict'})`,
            };
          }
          if (result?.blocked) {
            return result;
          }
          throwIfUrlValidationError(result);
          return result;
        }

        const preflight = await marketApi.preflightMarketUrl(
          {
            url: rawUrl,
            ...(lang ? { lang } : {}),
            uiLang,
            ...(marketFetchImpl ? { fetchImpl: marketFetchImpl } : {}),
          },
          storeOpts,
        );
        throwIfUrlValidationError(preflight);
        return preflight;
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

  function handleAvatar(fileName) {
    const rawName = typeof fileName === 'string' ? fileName : '';
    if (!rawName || !isSafeAvatarFilename(rawName)) {
      return jsonResponse(400, {
        ok: false,
        error: 'Invalid avatar filename',
        code: 'INVALID_AVATAR',
      });
    }
    const resolvedPath = resolveAvatarPath(rawName, storeOpts);
    if (!resolvedPath) {
      return jsonResponse(400, {
        ok: false,
        error: 'Avatar path rejected',
        code: 'INVALID_AVATAR',
      });
    }
    const stat = fs.statSync(resolvedPath, { throwIfNoEntry: false });
    if (!stat || !stat.isFile()) {
      return jsonResponse(404, {
        ok: false,
        error: 'Avatar file not found',
        code: 'NOT_FOUND',
      });
    }
    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = AVATAR_MIME_BY_EXT[ext];
    if (!contentType) {
      return jsonResponse(400, {
        ok: false,
        error: 'Unsupported avatar file extension',
        code: 'INVALID_AVATAR',
      });
    }
    let buf;
    try {
      buf = fs.readFileSync(resolvedPath);
    } catch {
      return jsonResponse(404, {
        ok: false,
        error: 'Avatar file not found',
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

  async function handleMarketAvatar(keyParam) {
    const rawKey = typeof keyParam === 'string' ? keyParam.trim() : '';
    if (!rawKey || !MARKET_KEY_REGEX.test(rawKey)) {
      return jsonResponse(400, {
        ok: false,
        error: 'Invalid market card key',
        code: 'ERR_INVALID_MARKET_KEY',
      });
    }
    let res;
    try {
      res = await marketApi.fetchMarketAvatar(
        {
          key: rawKey,
          ...(marketFetchImpl ? { fetchImpl: marketFetchImpl } : {}),
        },
        storeOpts,
      );
    } catch (err) {
      const mapped = classifyDomainError(err);
      return jsonResponse(mapped.status, {
        ok: false,
        error: mapped.error,
        code: mapped.code,
      });
    }
    if (!res || !res.ok || !res.buffer) {
      const code = res?.code || 'NOT_FOUND';
      const status =
        code === 'ERR_INVALID_MARKET_KEY' ||
        code === 'ERR_INVALID_ASSET_PATH' ||
        code === 'ERR_INVALID_AVATAR' ||
        code === 'ERR_UNSAFE_AVATAR' ||
        code === 'ERR_SHA256_MISMATCH'
          ? 400
          : code === 'ERR_PAYLOAD_TOO_LARGE'
            ? 413
            : code === 'ERR_CARD_NOT_FOUND' || code === 'ERR_NO_AVATAR'
              ? 404
              : 502;
      return jsonResponse(status, {
        ok: false,
        error: res?.error || 'Market avatar unavailable',
        code,
      });
    }
    const contentType = res.mime || 'application/octet-stream';
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    };
    return {
      status: 200,
      contentType,
      headers,
      body: res.buffer,
    };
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

      if (pathname === '/api/avatar') {
        const fileParam =
          req.query && typeof req.query.file === 'string'
            ? req.query.file
            : parsedUrl.searchParams.get('file') || '';
        const res = handleAvatar(fileParam);
        if (method === 'HEAD') {
          return { ...res, body: '' };
        }
        return res;
      }

      if (pathname === '/api/market/avatar') {
        const keyParam =
          req.query && typeof req.query.key === 'string'
            ? req.query.key
            : parsedUrl.searchParams.get('key') || '';
        const res = await handleMarketAvatar(keyParam);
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
    handleMarketAvatar,
    dispatchPost,
    handleRequest,
    buildBootstrapSnapshot,
    readComposerStatus,
    getUpdateStatus: () => getCurrentUpdateStatus(),
    runBackgroundUpdateCheck,
    serverBuildId,
    getStateRevision,
    getHostCompat,
    refreshHostEnvCache,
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

function readHttpBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      total += chunk.length;
      if (total > maxBytes) {
        rejected = true;
        reject(Object.assign(new Error('Request body too large'), { status: 413, code: 'PAYLOAD_TOO_LARGE' }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!rejected) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!rejected) reject(err);
    });
  });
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
  pluginRoot = DEFAULT_PLUGIN_ROOT,
  webDir = DEFAULT_WEB_DIR,
  execFileImpl,
  pillBridge,
  createPillBridgeImpl = createPillBridge,
  updater,
  marketFetchImpl,
  marketImpl,
  onSelfRestart,
  selfRestartDelayMs = 350,
  disableSelfReload = false,
  selfReloadPollMs,
  selfReloadSettleMs,
  startSelfReloadWatcherImpl = startSelfReloadWatcher,
  disableAutoUpdateCheck = false,
  autoUpdateCheckDelayMs = 2_000,
  autoUpdateRetryDelayMs = 60_000,
  autoUpdateCheckIntervalMs = 30 * 60 * 1000,
  serverBuildId,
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

  const resolvedPluginRoot = path.resolve(String(pluginRoot || DEFAULT_PLUGIN_ROOT));
  let activePillBridge = null;
  let stopSelfReloadWatcher = null;
  let stopArchive = null;
  let autoUpdateTimer = null;
  let autoUpdateStopped = false;
  let detachSignals = null;
  let restartScheduled = false;

  const stopReloadWatcher = () => {
    if (typeof stopSelfReloadWatcher !== 'function') return;
    const stopFn = stopSelfReloadWatcher;
    stopSelfReloadWatcher = null;
    try {
      stopFn();
    } catch {
      // Ignore reload watcher shutdown errors
    }
  };

  const stopAutoUpdateTimers = () => {
    stopArchive?.();
    stopArchive = null;
    autoUpdateStopped = true;
    clearTimeout(autoUpdateTimer);
    autoUpdateTimer = null;
  };

  const triggerManagedSelfRestart = (result) => {
    if (restartScheduled) return;
    restartScheduled = true;
    stopReloadWatcher();
    stopAutoUpdateTimers();
    detachSignals?.();
    detachSignals = null;
    if (typeof onSelfRestart === 'function') {
      onSelfRestart(result);
      return;
    }
    const finishExit = () => {
      try {
        processRef?.exit?.(0);
      } catch {
        // Ignore exit errors in test harnesses
      }
    };
    try {
      const stopRes = activePillBridge?.stop?.();
      if (stopRes && typeof stopRes.finally === 'function') {
        stopRes.catch(() => {}).finally(finishExit);
        return;
      }
    } catch {
      // Ignore bridge shutdown errors before restart
    }
    finishExit();
  };

  const controller = createStudioController({
    dataDir,
    pluginRoot: resolvedPluginRoot,
    env,
    token: uiToken,
    webDir,
    serveDevPreload: false,
    ...(serverBuildId !== undefined ? { serverBuildId } : {}),
    ...(updater !== undefined ? { updater } : {}),
    ...(marketFetchImpl !== undefined ? { marketFetchImpl } : {}),
    ...(marketImpl !== undefined ? { marketImpl } : {}),
    onSelfRestart: triggerManagedSelfRestart,
    selfRestartDelayMs,
  });

  const initialSettings = readSettings(controller.storeOpts);
  const initialPillEnabled = initialSettings.composerPillEnabled !== false;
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
    '/api/market/avatar',
    async (data = {}) => toSdkResponse(Response, await controller.handleMarketAvatar(data?.key)),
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

  const isDevGitCheckout = fs.existsSync(path.join(resolvedPluginRoot, '.git'));
  if (!disableSelfReload && !isDevGitCheckout && typeof startSelfReloadWatcherImpl === 'function') {
    try {
      stopSelfReloadWatcher = startSelfReloadWatcherImpl(
        resolvedPluginRoot,
        (changeInfo) => {
          triggerManagedSelfRestart({
            reason: changeInfo?.reason || 'plugin_files_changed',
            ...(changeInfo && typeof changeInfo === 'object' ? changeInfo : {}),
          });
        },
        {
          ...(selfReloadPollMs !== undefined ? { pollMs: selfReloadPollMs } : {}),
          ...(selfReloadSettleMs !== undefined ? { settleMs: selfReloadSettleMs } : {}),
        },
      );
    } catch {
      stopSelfReloadWatcher = null;
    }
  }

  const stopManagedResources = () => {
    stopReloadWatcher();
    stopAutoUpdateTimers();
    if (activePillBridge) {
      try {
        const stopRes = activePillBridge.stop?.();
        if (stopRes && typeof stopRes.catch === 'function') {
          stopRes.catch(() => {});
        }
      } catch {
        // Ignore shutdown errors
      }
    }
  };

  if (processRef && typeof processRef.once === 'function') {
    processRef.once('SIGINT', stopManagedResources);
    processRef.once('SIGTERM', stopManagedResources);
    detachSignals = () => {
      processRef.off?.('SIGINT', stopManagedResources);
      processRef.off?.('SIGTERM', stopManagedResources);
    };
  }

  if (activePillBridge) {
    try {
      const startRes = activePillBridge.start?.();
      if (startRes && typeof startRes.catch === 'function') {
        startRes.catch(() => {});
      }
    } catch {
      // Fail-open: never delay or fail sidecar startup
    }
  }

  stopArchive = startArchivePump({ dataDir, env });

  if (!disableAutoUpdateCheck && typeof controller.runBackgroundUpdateCheck === 'function') {
    // Schedule after completion so a slow network cannot stack checks. Allow
    // one early retry per interval when neither release endpoint was reachable.
    const periodic = Number.isFinite(autoUpdateCheckIntervalMs) && autoUpdateCheckIntervalMs > 0;
    const schedule = (delay, retry = false) => {
      if (autoUpdateStopped) return;
      autoUpdateTimer = setTimeout(async () => {
        const status = await controller.runBackgroundUpdateCheck();
        if (!periodic || autoUpdateStopped) return;
        const failed = !status || status.offline || (status.rateLimited && !status.checkedViaWeb);
        if (failed && !retry && autoUpdateRetryDelayMs > 0 && autoUpdateRetryDelayMs < autoUpdateCheckIntervalMs) {
          schedule(autoUpdateRetryDelayMs, true);
        } else {
          schedule(autoUpdateCheckIntervalMs);
        }
      }, delay);
      autoUpdateTimer.unref?.();
    };
    if (Number.isFinite(autoUpdateCheckDelayMs) && autoUpdateCheckDelayMs >= 0) {
      schedule(autoUpdateCheckDelayMs);
    } else if (periodic) {
      schedule(autoUpdateCheckIntervalMs);
    }
  }

  const origClose = typeof app.close === 'function' ? app.close.bind(app) : null;
  app.close = async () => {
    stopReloadWatcher();
    stopAutoUpdateTimers();
    detachSignals?.();
    detachSignals = null;
    try {
      await activePillBridge?.stop?.();
    } catch {
      // Ignore cleanup errors
    }
    if (origClose) {
      return origClose();
    }
  };
  app.triggerManagedSelfRestart = triggerManagedSelfRestart;

  try {
    await ready;
  } catch (err) {
    stopReloadWatcher();
    stopAutoUpdateTimers();
    detachSignals?.();
    detachSignals = null;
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
  const args = {
    dev: false,
    port: 4731,
    host: '127.0.0.1',
    dataDir: '',
    token: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dev') {
      args.dev = true;
    } else if (arg === '--port' && argv[i + 1]) {
      args.port = Number(argv[++i]);
    } else if (arg.startsWith('--port=')) {
      args.port = Number(arg.slice('--port='.length));
    } else if (arg === '--host' && argv[i + 1]) {
      args.host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      args.host = arg.slice('--host='.length);
    } else if (arg === '--data-dir' && argv[i + 1]) {
      args.dataDir = argv[++i];
    } else if (arg.startsWith('--data-dir=')) {
      args.dataDir = arg.slice('--data-dir='.length);
    } else if (arg === '--token' && argv[i + 1]) {
      args.token = argv[++i];
    } else if (arg.startsWith('--token=')) {
      args.token = arg.slice('--token='.length);
    }
  }
  return args;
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
