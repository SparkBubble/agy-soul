// Zero-Enable Ephemeral CDP + Loopback HTTP/SSE Bridge for agy-soul Composer Status Bar Pill.
// Zero npm dependencies. Strictly Fail-Open, loopback-only, zero persistent CDP WebSockets,
// zero Runtime.enable / Page.enable domain activation.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { resolveAppDataDir } from '../../core/paths.mjs';
import { buildHostPillScript } from './host_pill_script.mjs';
import {
  getHeaderCaseInsensitive,
  readHttpBody,
  safeTokenEquals,
} from './http_utils.mjs';

const DEFAULT_FALLBACK_CDP_PORT = 9339;
const DEFAULT_REATTACH_INTERVAL_MS = 15_000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000;
const DEFAULT_INTENT_TTL_MS = 20_000;
const MAX_RPC_BODY_BYTES = 256 * 1024;

function isValidPort(port) {
  const n = Number(port);
  return Number.isInteger(n) && n >= 1 && n <= 65535;
}

/**
 * Validate HTTP `Host` header against loopback DNS-rebinding (`127.0.0.1` / `localhost` only).
 *
 * @param {string} hostHeader
 * @returns {boolean}
 */
export function isAllowedLoopbackHost(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  if (!raw) return false;
  const match = /^(127\.0\.0\.1|localhost)(?::(\d{1,5}))?$/.exec(raw);
  if (!match) return false;
  if (match[2] !== undefined && !isValidPort(match[2])) return false;
  return true;
}

/**
 * Validate browser `Origin` header against loopback Antigravity Hub origins.
 * Allows `https://127.0.0.1:<port>`, `http://127.0.0.1:<port>`,
 * `https://localhost:<port>`, `http://localhost:<port>` (rejects foreign/malformed origins).
 *
 * @param {string} originHeader
 * @returns {string | null} Normalized origin if allowed, else null
 */
export function isAllowedLoopbackOrigin(originHeader) {
  const raw = String(originHeader || '').trim();
  if (!raw) return null;
  const match = /^(https?):\/\/(127\.0\.0\.1|localhost)(?::([1-9]\d{0,4}))?$/i.exec(raw);
  if (!match) return null;
  if (match[3] !== undefined && !isValidPort(match[3])) return null;
  try {
    const u = new URL(raw);
    if (u.origin.toLowerCase() !== raw.toLowerCase()) return null;
    if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * Discover active Antigravity Hub HTTPS ports from `<appDataDir>/daemon/hub_*.json` (read-only).
 * Prefers the exact `hub_<lsPort>.json` when `env.ANTIGRAVITY_LS_ADDRESS` is set.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {Set<number>}
 */
export function discoverHubPorts(env = process.env) {
  const ports = new Set();
  const appDataDir = resolveAppDataDir({}, env);
  const daemonDir = path.join(appDataDir, 'daemon');
  const lsAddr = String(env?.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const lsMatch = /^(?:127\.0\.0\.1|localhost):([1-9]\d{0,4})$/i.exec(lsAddr);

  const readHubFile = (filePath) => {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (isValidPort(raw?.httpsPort)) ports.add(Number(raw.httpsPort));
    } catch {
      // Fail-open
    }
  };

  if (lsMatch && isValidPort(lsMatch[1])) {
    readHubFile(path.join(daemonDir, `hub_${lsMatch[1]}.json`));
    if (ports.size > 0) return ports;
  }

  let entries;
  try {
    entries = fs.readdirSync(daemonDir);
  } catch {
    return ports;
  }
  for (const name of entries) {
    if (!/^hub_\d+\.json$/i.test(name)) continue;
    readHubFile(path.join(daemonDir, name));
  }
  return ports;
}

function getDefaultDevToolsActivePortFiles(env = process.env) {
  const files = [];
  const explicitFile = String(env?.AGY_BROWSER_ACTIVE_PORT_FILE || '').trim();
  if (explicitFile) files.push(explicitFile);

  const home = env?.HOME || os.homedir();
  if (process.platform === 'win32') {
    const roaming = env?.APPDATA || path.join(home, 'AppData', 'Roaming');
    files.push(path.join(roaming, 'Antigravity', 'DevToolsActivePort'));
    files.push(path.join(roaming, 'antigravity', 'DevToolsActivePort'));
  } else if (process.platform === 'darwin') {
    files.push(path.join(home, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort'));
    files.push(path.join(home, 'Library', 'Application Support', 'antigravity', 'DevToolsActivePort'));
  } else {
    const xdg = env?.XDG_CONFIG_HOME || path.join(home, '.config');
    files.push(path.join(xdg, 'Antigravity', 'DevToolsActivePort'));
    files.push(path.join(xdg, 'antigravity', 'DevToolsActivePort'));
    const homeDotConfig = path.join(home, '.config');
    if (path.resolve(homeDotConfig) !== path.resolve(xdg)) {
      files.push(path.join(homeDotConfig, 'Antigravity', 'DevToolsActivePort'));
      files.push(path.join(homeDotConfig, 'antigravity', 'DevToolsActivePort'));
    }
  }
  return files;
}

function readPortFromDevToolsFile(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const firstLine = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)[0]?.trim() || '';
    const port = Number(firstLine);
    return isValidPort(port) ? port : null;
  } catch {
    return null;
  }
}

function httpGetJsonLoopback(port, pathname, timeoutMs = 1500, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host,
        port,
        path: pathname,
        method: 'GET',
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${res.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('CDP HTTP timeout')));
    req.on('error', reject);
    req.end();
  });
}

/**
 * Discover loopback CDP port in strict precedence order:
 * 1. `env.AGY_SOUL_CDP_PORT`
 * 2. `~/.config/Antigravity/DevToolsActivePort` (and platform equivalents)
 * 3. `~/.config/antigravity/DevToolsActivePort`
 * 4. Probe `127.0.0.1:9339` fallback
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ devToolsPortFiles?: string[], probePort?: (port: number) => Promise<boolean> }} [opts]
 * @returns {Promise<number | null>}
 */
export async function discoverCdpPort(env = process.env, opts = {}) {
  const envPortRaw = String(env?.AGY_SOUL_CDP_PORT || '').trim();
  if (envPortRaw && isValidPort(envPortRaw)) {
    return Number(envPortRaw);
  }

  const files = Array.isArray(opts.devToolsPortFiles)
    ? opts.devToolsPortFiles
    : getDefaultDevToolsActivePortFiles(env);
  for (const file of files) {
    const port = readPortFromDevToolsFile(file);
    if (port) return port;
  }

  const probe =
    typeof opts.probePort === 'function'
      ? opts.probePort
      : async (port) => {
          try {
            await httpGetJsonLoopback(port, '/json/version', 750, '127.0.0.1');
            return true;
          } catch {
            return false;
          }
        };

  if (await probe(DEFAULT_FALLBACK_CDP_PORT)) {
    return DEFAULT_FALLBACK_CDP_PORT;
  }
  return null;
}

/**
 * Query `/json/list` on a loopback CDP port.
 *
 * @param {number} port
 * @returns {Promise<Array<any>>}
 */
export async function listCdpTargets(port) {
  if (!isValidPort(port)) return [];
  const data = await httpGetJsonLoopback(port, '/json/list', 1600, '127.0.0.1');
  return Array.isArray(data) ? data : [];
}

/**
 * Filter `/json/list` targets down to Antigravity Hub top-level page targets.
 * Excludes `devtools://`, `plugin://`, `about:blank`, `data:`, and our own bridge URL.
 * When `hubPorts` (from `<appDataDir>/daemon/hub_*.json`) are discovered and match at least one
 * target, selects only targets matching those verified Hub ports.
 *
 * @param {Array<any>} targets
 * @param {{ hubPorts?: Set<number> | number[], bridgeOrigin?: string }} [opts]
 * @returns {Array<any>}
 */
export function selectHubTargets(targets = [], { hubPorts = null, bridgeOrigin = '' } = {}) {
  if (!Array.isArray(targets)) return [];
  const hubPortSet =
    hubPorts instanceof Set
      ? hubPorts
      : Array.isArray(hubPorts)
        ? new Set(hubPorts.filter(isValidPort).map(Number))
        : new Set();

  const normalizedBridgeOrigin = String(bridgeOrigin || '').replace(/\/+$/, '').toLowerCase();
  const candidates = [];

  for (const t of targets) {
    if (!t || t.type !== 'page') continue;
    const wsUrl = typeof t.webSocketDebuggerUrl === 'string' ? t.webSocketDebuggerUrl.trim() : '';
    const pageUrl = typeof t.url === 'string' ? t.url.trim() : '';
    if (!wsUrl || !pageUrl) continue;

    // Require loopback WS URL
    try {
      const wsParsed = new URL(wsUrl);
      if (wsParsed.protocol !== 'ws:' || (wsParsed.hostname !== '127.0.0.1' && wsParsed.hostname !== 'localhost')) {
        continue;
      }
    } catch {
      continue;
    }

    if (/^(?:devtools|plugin|chrome-extension|data):/i.test(pageUrl) || /^about:blank/i.test(pageUrl)) {
      continue;
    }

    let parsedPage;
    try {
      parsedPage = new URL(pageUrl);
    } catch {
      continue;
    }

    if (parsedPage.protocol !== 'https:' && parsedPage.protocol !== 'http:') continue;
    if (parsedPage.hostname !== '127.0.0.1' && parsedPage.hostname !== 'localhost') continue;
    if (!parsedPage.port || !isValidPort(parsedPage.port)) continue;
    if (normalizedBridgeOrigin && parsedPage.origin.toLowerCase() === normalizedBridgeOrigin) continue;

    const title = String(t.title || '').trim();
    if (/^(?:curtain|splash|loading\b|restarting|reconnecting)/i.test(title)) continue;

    const portNum = Number(parsedPage.port);
    const matchesHubPort = hubPortSet.size > 0 && hubPortSet.has(portNum);
    const isHttps = parsedPage.protocol === 'https:';
    candidates.push({
      target: t,
      matchesHubPort,
      score: (matchesHubPort ? 200 : 0) + (isHttps ? 100 : 40),
    });
  }

  const matched = candidates.filter((c) => c.matchesHubPort);
  if (matched.length > 0) {
    return matched.sort((a, b) => b.score - a.score).map((c) => c.target);
  }
  return candidates.sort((a, b) => b.score - a.score).map((c) => c.target);
}

// ------------------------------------------------ Ephemeral Loopback WebSocket (Node 22 WebSocket)

/**
 * Minimal loopback CDP WebSocket client using Node's built-in `WebSocket`.
 * Strictly zero `Runtime.enable` / `Page.enable`, designed for single-shot
 * ephemeral `Runtime.evaluate` followed by immediate close.
 */
export class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;

    ws.addEventListener('message', (event) => {
      const text = typeof event.data === 'string' ? event.data : String(event.data ?? '');
      this._dispatch(text);
    });

    const onEnd = () => {
      if (this.closed) return;
      this.closed = true;
      for (const { reject } of this.pending.values()) {
        reject(new Error('CDP socket closed'));
      }
      this.pending.clear();
    };

    ws.addEventListener('close', onEnd);
    ws.addEventListener('error', onEnd);
  }

  _dispatch(text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (msg.id != null && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error.message || 'CDP error'));
      else entry.resolve(msg.result);
    }
  }

  static connect(wsUrl, timeoutMs = 2800) {
    let u;
    try {
      u = new URL(wsUrl);
    } catch (err) {
      return Promise.reject(err);
    }
    if (u.protocol !== 'ws:' || (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost')) {
      return Promise.reject(new Error(`Refusing non-loopback CDP WebSocket URL: ${wsUrl}`));
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);

      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          // Ignore close errors during failed connect
        }
        reject(err);
      };

      const timer = setTimeout(() => fail(new Error(`CDP WebSocket timeout: ${wsUrl}`)), timeoutMs);

      const onOpen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('error', onError);
        ws.removeEventListener('close', onPrematureClose);
        resolve(new CdpSession(ws));
      };

      const onError = (ev) => fail(ev?.error || new Error(`CDP WebSocket error: ${wsUrl}`));
      const onPrematureClose = () => fail(new Error('CDP socket closed during handshake'));

      ws.addEventListener('open', onOpen);
      ws.addEventListener('error', onError);
      ws.addEventListener('close', onPrematureClose);
    });
  }

  send(method, params = {}, timeoutMs = 4000) {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP session closed'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async evaluate(expression, { returnByValue = true, awaitPromise = false, timeoutMs = 4000 } = {}) {
    const res = await this.send(
      'Runtime.evaluate',
      {
        expression,
        returnByValue,
        awaitPromise,
        userGesture: true,
      },
      timeoutMs,
    );
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'CDP evaluate failed');
    }
    return returnByValue ? res?.result?.value : res?.result;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const { reject } of this.pending.values()) {
      reject(new Error('CDP session closed'));
    }
    this.pending.clear();
    try {
      this.ws.close(1000, 'done');
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Ephemeral 1-shot `Runtime.evaluate`: opens raw loopback WS, executes expression
 * with ZERO `Runtime.enable` / `Page.enable`, and immediately closes WS in `finally`.
 *
 * @param {string} wsUrl
 * @param {string} expression
 * @param {object} [opts]
 */
export async function evaluateTargetEphemeral(wsUrl, expression, opts = {}) {
  const session = await CdpSession.connect(wsUrl, opts.connectTimeoutMs || 2800);
  try {
    return await session.evaluate(expression, opts);
  } finally {
    session.close();
  }
}

/**
 * Build the tiny idempotent host micro-loader expression sent over ephemeral `Runtime.evaluate`.
 * Tears down any older pill and loads `${bridgeOrigin}/host/${capToken}/pill.js`.
 *
 * @param {{ bridgeOrigin: string, capToken: string }} params
 * @returns {string}
 */
export function buildMicroLoaderExpression({ bridgeOrigin, capToken }) {
  const scriptUrl = `${String(bridgeOrigin || '').replace(/\/+$/, '')}/host/${encodeURIComponent(String(capToken || ''))}/pill.js`;
  const urlLit = JSON.stringify(scriptUrl);
  return `(function(){try{if(window.top&&window!==window.top)return false;try{if(typeof window.__AGY_SOUL_PILL_CLEANUP__==='function')window.__AGY_SOUL_PILL_CLEANUP__();}catch(_){}var old=document.getElementById('agy-soul-pill-loader');if(old&&old.parentNode)old.parentNode.removeChild(old);var u=${urlLit}+'?t='+Date.now();var h=document.head||document.documentElement;if(!h)return false;var s=document.createElement('script');s.id='agy-soul-pill-loader';s.async=true;s.src=u;s.onerror=function(){try{s.remove();}catch(_){}try{fetch(u,{mode:'cors',credentials:'omit'}).then(function(r){return r.ok?r.text():'';}).then(function(c){if(c)(0,eval)(c);}).catch(function(){});}catch(_){}};h.appendChild(s);return true;}catch(_){return false;}})()`;
}

const CLEANUP_EXPRESSION = `(function(){try{if(typeof window.__AGY_SOUL_PILL_CLEANUP__==='function'){window.__AGY_SOUL_PILL_CLEANUP__();return true;}return false;}catch(_){return false;}})()`;

function compactCardForPill(card) {
  if (!card || typeof card !== 'object') return null;
  return {
    id: String(card.id || ''),
    kind: String(card.kind || ''),
    name: String(card.name || card.id || ''),
    tagline: String(card.tagline || ''),
    avatar: String(card.avatar || ''),
    ...(card.kind === 'character' ? { defaultMode: card.defaultMode === 'immersive' ? 'immersive' : 'companion' } : {}),
    tags: Array.isArray(card.tags) ? card.tags : [],
    updatedAt: String(card.updatedAt || ''),
  };
}

function buildCompactStateSnapshot(snapshot) {
  const resolved = snapshot?.resolved
    ? {
        active: Boolean(snapshot.resolved.active),
        paused: Boolean(snapshot.resolved.paused),
        conversationId: String(snapshot.resolved.conversationId || ''),
        workspacePath: String(snapshot.resolved.workspacePath || ''),
        characterId: snapshot.resolved.characterId ?? null,
        userId: snapshot.resolved.userId ?? null,
        mode: snapshot.resolved.mode === 'immersive' ? 'immersive' : 'companion',
        source: String(snapshot.resolved.source || 'none'),
        sources: snapshot.resolved.sources || { character: 'none', user: 'none', mode: 'none' },
        character: compactCardForPill(snapshot.resolved.character),
        user: compactCardForPill(snapshot.resolved.user),
      }
    : null;

  return {
    ok: true,
    conversationId: String(snapshot?.conversationId || ''),
    workspacePath: String(snapshot?.workspacePath || ''),
    resolved,
    deliveryStatus: snapshot?.deliveryStatus || null,
    favorites: Array.isArray(snapshot?.favorites) ? snapshot.favorites : [],
    cards: {
      characters: Array.isArray(snapshot?.cards?.characters)
        ? snapshot.cards.characters.map(compactCardForPill).filter(Boolean)
        : [],
      users: Array.isArray(snapshot?.cards?.users)
        ? snapshot.cards.users.map(compactCardForPill).filter(Boolean)
        : [],
    },
    bindings: snapshot?.bindings || { version: 1, global: {}, workspaces: {}, conversations: {}, favorites: [] },
    memorySummary: snapshot?.memorySummary || { enabled: false, pendingReflection: false },
  };
}

/**
 * Create the agy-soul composer status bar pill bridge (loopback HTTP/SSE + ephemeral CDP).
 *
 * @param {{
 *   controller: any,
 *   env?: Record<string, string | undefined>,
 *   enabled?: boolean,
 *   onIntent?: ((intent: any) => void) | null,
 *   cdpDeps?: {
 *     discoverCdpPort?: () => Promise<number | null>,
 *     listTargets?: (port: number) => Promise<Array<any>>,
 *     evaluateTarget?: (wsUrl: string, expression: string, opts?: object) => Promise<any>,
 *     discoverHubPorts?: () => Set<number> | number[],
 *     devToolsPortFiles?: string[],
 *     reattachIntervalMs?: number,
 *     heartbeatIntervalMs?: number,
 *     intentTtlMs?: number,
 *     now?: () => number,
 *   } | null,
 * }} [options]
 */
export function createPillBridge({
  controller,
  env = process.env,
  enabled = true,
  onIntent = null,
  cdpDeps = null,
} = {}) {
  const deps = cdpDeps && typeof cdpDeps === 'object' ? cdpDeps : {};
  const nowFn = typeof deps.now === 'function' ? deps.now : () => Date.now();
  const reattachIntervalMs =
    Number.isInteger(deps.reattachIntervalMs) && deps.reattachIntervalMs >= 50
      ? deps.reattachIntervalMs
      : DEFAULT_REATTACH_INTERVAL_MS;
  const heartbeatIntervalMs =
    Number.isInteger(deps.heartbeatIntervalMs) && deps.heartbeatIntervalMs >= 100
      ? deps.heartbeatIntervalMs
      : DEFAULT_HEARTBEAT_INTERVAL_MS;
  const intentTtlMs =
    Number.isInteger(deps.intentTtlMs) && deps.intentTtlMs >= 1
      ? deps.intentTtlMs
      : DEFAULT_INTENT_TTL_MS;

  // Per-boot 256-bit random capability & RPC tokens (never reuse ANTIGRAVITY_SIDECAR_UI_TOKEN)
  const capToken = crypto.randomBytes(32).toString('hex');
  const rpcToken = crypto.randomBytes(32).toString('hex');

  let isEnabled = Boolean(enabled);
  let state = isEnabled ? 'standby' : 'disabled';
  let server = null;
  let bridgeUrl = '';
  let cdpPort = null;
  let targetCount = 0;
  let lastError = '';
  let lastAttachAt = null;
  let lastTargetWsUrls = [];

  let reattachTimer = null;
  let heartbeatTimer = null;
  let attachInFlight = null;
  let pendingIntent = null; // { intent, expiresAt }

  /** @type {Set<http.ServerResponse>} */
  const sseClients = new Set();

  function getStatus() {
    return {
      enabled: isEnabled,
      state,
      bridgeUrl,
      cdpPort,
      targetCount,
      connectedClients: sseClients.size,
      lastError,
      lastAttachAt,
    };
  }

  function buildCorsHeaders(verifiedOrigin) {
    const headers = {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Soul-Token',
      'Access-Control-Allow-Private-Network': 'true',
      Vary: 'Origin',
    };
    if (verifiedOrigin) {
      headers['Access-Control-Allow-Origin'] = verifiedOrigin;
    }
    return headers;
  }

  function sendJson(res, status, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    });
    res.end(body);
  }

  function broadcastSse(payload) {
    if (sseClients.size === 0) return;
    const frame = `data: ${JSON.stringify(payload)}\n\n`;
    for (const clientRes of Array.from(sseClients)) {
      try {
        if (!clientRes.writableEnded && !clientRes.destroyed) {
          clientRes.write(frame);
        } else {
          sseClients.delete(clientRes);
        }
      } catch {
        sseClients.delete(clientRes);
      }
    }
  }

  function notifyStateChanged(detail = {}) {
    const extra = detail && typeof detail === 'object' && !Array.isArray(detail) ? detail : {};
    broadcastSse({
      type: 'state-changed',
      ...extra,
      ts: nowFn(),
    });
  }

  function setIntent(intent = {}) {
    const createdAt = nowFn();
    const normalized = {
      tab: typeof intent?.tab === 'string' && intent.tab.trim() ? intent.tab.trim() : 'stage',
      action: typeof intent?.action === 'string' ? intent.action.trim() : '',
      kind: intent?.kind === 'character' || intent?.kind === 'user' ? intent.kind : '',
      id: typeof intent?.id === 'string' ? intent.id.trim() : '',
      conversationId: typeof intent?.conversationId === 'string' ? intent.conversationId.trim() : '',
      createdAt,
    };
    pendingIntent = {
      intent: normalized,
      expiresAt: createdAt + intentTtlMs,
    };
    if (typeof onIntent === 'function') {
      try {
        onIntent({ ...normalized });
      } catch {
        // Isolate callback error
      }
    }
    return { ...normalized };
  }

  function peekIntent() {
    if (!pendingIntent) return null;
    if (nowFn() >= pendingIntent.expiresAt) {
      pendingIntent = null;
      return null;
    }
    return { ...pendingIntent.intent };
  }

  function consumeIntent() {
    const current = peekIntent();
    pendingIntent = null;
    return current;
  }

  async function handleRpcAction(action, payload = {}) {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};

    if (action === 'ping') {
      return { status: 200, json: { ok: true } };
    }

    if (action === 'state.resolve') {
      if (!controller || typeof controller.buildBootstrapSnapshot !== 'function') {
        return { status: 500, json: { ok: false, error: 'Controller unavailable', code: 'INTERNAL_ERROR' } };
      }
      const snapshot = controller.buildBootstrapSnapshot({
        conversationId: data.conversationId ?? '',
        workspacePath: data.workspacePath || '',
      });
      return { status: 200, json: buildCompactStateSnapshot(snapshot) };
    }

    if (action === 'binding.set') {
      if (!controller || typeof controller.dispatchPost !== 'function') {
        return { status: 500, json: { ok: false, error: 'Controller unavailable', code: 'INTERNAL_ERROR' } };
      }
      const res = await controller.dispatchPost('/api/binding/set', data);
      if (res.status === 200) {
        notifyStateChanged({
          action: 'binding.set',
          conversationId: typeof data.conversationId === 'string' ? data.conversationId : '',
        });
        return { status: 200, json: buildCompactStateSnapshot(res.json) };
      }
      return { status: res.status || 400, json: res.json || { ok: false, error: 'binding.set failed' } };
    }

    if (action === 'favorites.apply') {
      if (!controller || typeof controller.dispatchPost !== 'function') {
        return { status: 500, json: { ok: false, error: 'Controller unavailable', code: 'INTERNAL_ERROR' } };
      }
      const res = await controller.dispatchPost('/api/favorites/save', {
        ...data,
        action: 'apply',
      });
      if (res.status === 200) {
        notifyStateChanged({
          action: 'favorites.apply',
          conversationId: typeof data.conversationId === 'string' ? data.conversationId : '',
        });
        return { status: 200, json: buildCompactStateSnapshot(res.json) };
      }
      return { status: res.status || 400, json: res.json || { ok: false, error: 'favorites.apply failed' } };
    }

    if (action === 'conversation.reanchor') {
      if (!controller || typeof controller.dispatchPost !== 'function') {
        return { status: 500, json: { ok: false, error: 'Controller unavailable', code: 'INTERNAL_ERROR' } };
      }
      const res = await controller.dispatchPost('/api/conversation/reanchor', data);
      if (res.status === 200) {
        notifyStateChanged({
          action: 'conversation.reanchor',
          conversationId: typeof data.conversationId === 'string' ? data.conversationId : '',
        });
        const compact = buildCompactStateSnapshot(res.json);
        return {
          status: 200,
          json: {
            ...compact,
            ...(res.json?.reanchorToken !== undefined ? { reanchorToken: res.json.reanchorToken } : {}),
          },
        };
      }
      return { status: res.status || 400, json: res.json || { ok: false, error: 'conversation.reanchor failed' } };
    }

    if (action === 'studio.intent') {
      const intent = setIntent(data);
      return { status: 200, json: { ok: true, intent } };
    }

    return {
      status: 400,
      json: { ok: false, error: `Unknown RPC action: ${String(action)}`, code: 'UNKNOWN_ACTION' },
    };
  }

  async function handleHttpRequest(req, res) {
    // 1. Loopback DNS-rebinding Host guard
    const hostHeader = getHeaderCaseInsensitive(req.headers, 'host');
    if (!isAllowedLoopbackHost(hostHeader)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden Host header', code: 'FORBIDDEN_HOST' });
      return;
    }

    // 2. Verified loopback Hub Origin allowlist (when Origin header is present)
    const rawOrigin = getHeaderCaseInsensitive(req.headers, 'origin');
    let verifiedOrigin = null;
    if (rawOrigin) {
      verifiedOrigin = isAllowedLoopbackOrigin(rawOrigin);
      if (!verifiedOrigin) {
        sendJson(res, 403, { ok: false, error: 'Forbidden Origin header', code: 'FORBIDDEN_ORIGIN' });
        return;
      }
    }
    const corsHeaders = buildCorsHeaders(verifiedOrigin);

    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      sendJson(res, 400, { ok: false, error: 'Malformed URL', code: 'BAD_REQUEST' }, corsHeaders);
      return;
    }

    // 3. Per-boot 256-bit capToken path gate: /host/<capToken>/<route>
    const pathMatch = /^\/host\/([^/]+)\/([a-zA-Z0-9._-]+)$/.exec(parsedUrl.pathname);
    if (!pathMatch) {
      sendJson(res, 404, { ok: false, error: 'Not found', code: 'NOT_FOUND' }, corsHeaders);
      return;
    }
    let providedCap = '';
    try {
      providedCap = decodeURIComponent(pathMatch[1]);
    } catch {
      sendJson(res, 404, { ok: false, error: 'Not found', code: 'NOT_FOUND' }, corsHeaders);
      return;
    }
    if (!safeTokenEquals(providedCap, capToken)) {
      sendJson(res, 404, { ok: false, error: 'Not found', code: 'NOT_FOUND' }, corsHeaders);
      return;
    }

    const subRoute = pathMatch[2];
    const method = String(req.method || 'GET').toUpperCase();

    // 4. CORS + PNA preflight
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        ...corsHeaders,
        'Access-Control-Max-Age': '600',
      });
      res.end();
      return;
    }

    // Endpoint 1: GET /host/<capToken>/pill.js
    if (subRoute === 'pill.js') {
      if (method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' }, {
          ...corsHeaders,
          Allow: 'GET, OPTIONS',
        });
        return;
      }
      const script = buildHostPillScript({
        bridgeOrigin: bridgeUrl,
        capToken,
        rpcToken,
      });
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...corsHeaders,
      });
      res.end(script);
      return;
    }

    // Endpoint 2: GET /host/<capToken>/events (SSE)
    if (subRoute === 'events') {
      if (method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' }, {
          ...corsHeaders,
          Allow: 'GET, OPTIONS',
        });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        ...corsHeaders,
      });
      res.flushHeaders?.();
      sseClients.add(res);
      if (isEnabled) {
        state = 'active';
        lastError = '';
      }
      try {
        res.write(`: connected\n\n`);
      } catch {
        sseClients.delete(res);
        return;
      }
      const onDisconnect = () => {
        sseClients.delete(res);
      };
      req.once('close', onDisconnect);
      res.once('close', onDisconnect);
      res.once('error', onDisconnect);
      return;
    }

    // Endpoint 3: GET /host/<capToken>/avatar?file=<safeName>
    if (subRoute === 'avatar') {
      if (method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' }, {
          ...corsHeaders,
          Allow: 'GET, OPTIONS',
        });
        return;
      }
      if (!controller || typeof controller.handleAvatar !== 'function') {
        sendJson(res, 500, { ok: false, error: 'Controller unavailable', code: 'INTERNAL_ERROR' }, corsHeaders);
        return;
      }
      const fileName = parsedUrl.searchParams.get('file') || '';
      const out = controller.handleAvatar(fileName);
      const headers = {
        ...(out.headers || {}),
        ...corsHeaders,
        'Cross-Origin-Resource-Policy': 'cross-origin',
      };
      if (!headers['Content-Type'] && out.contentType) {
        headers['Content-Type'] = out.contentType;
      }
      res.writeHead(out.status || 200, headers);
      res.end(out.body ?? '');
      return;
    }

    // Endpoint 4: POST /host/<capToken>/rpc
    if (subRoute === 'rpc') {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' }, {
          ...corsHeaders,
          Allow: 'POST, OPTIONS',
        });
        return;
      }

      // Separate rpcToken header check
      const providedRpc = getHeaderCaseInsensitive(req.headers, 'x-soul-token');
      if (!providedRpc) {
        sendJson(res, 401, { ok: false, error: 'Missing X-Soul-Token header', code: 'UNAUTHORIZED' }, corsHeaders);
        return;
      }
      if (!safeTokenEquals(providedRpc, rpcToken)) {
        sendJson(res, 403, { ok: false, error: 'Invalid X-Soul-Token header', code: 'FORBIDDEN' }, corsHeaders);
        return;
      }

      let rawBody = '';
      try {
        rawBody = (await readHttpBody(req, MAX_RPC_BODY_BYTES)).toString('utf8');
      } catch (err) {
        sendJson(
          res,
          err?.status || 400,
          { ok: false, error: err?.message || 'Failed to read body', code: err?.code || 'BAD_REQUEST' },
          corsHeaders,
        );
        return;
      }

      let bodyObj;
      try {
        bodyObj = rawBody.trim() ? JSON.parse(rawBody) : {};
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid JSON body', code: 'INVALID_JSON' }, corsHeaders);
        return;
      }

      if (!bodyObj || typeof bodyObj !== 'object' || Array.isArray(bodyObj)) {
        sendJson(res, 400, { ok: false, error: 'Body must be a JSON object', code: 'BAD_REQUEST' }, corsHeaders);
        return;
      }

      const result = await handleRpcAction(bodyObj.action, bodyObj.payload);
      sendJson(res, result.status, result.json, corsHeaders);
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found', code: 'NOT_FOUND' }, corsHeaders);
  }

  async function ensureServerRunning() {
    if (server && server.listening && bridgeUrl) {
      return bridgeUrl;
    }
    const srv = http.createServer((req, res) => {
      Promise.resolve(handleHttpRequest(req, res)).catch((err) => {
        try {
          if (!res.headersSent) {
            sendJson(res, 500, {
              ok: false,
              error: err?.message || 'Internal bridge error',
              code: 'INTERNAL_ERROR',
            });
          } else if (!res.writableEnded) {
            res.end();
          }
        } catch {
          // Ignore broken pipe
        }
      });
    });

    await new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        srv.off('error', reject);
        resolve();
      });
    });

    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    server = srv;
    bridgeUrl = `http://127.0.0.1:${port}`;

    if (!heartbeatTimer) {
      heartbeatTimer = setInterval(() => {
        for (const clientRes of Array.from(sseClients)) {
          try {
            if (!clientRes.writableEnded && !clientRes.destroyed) {
              clientRes.write(': heartbeat\n\n');
            } else {
              sseClients.delete(clientRes);
            }
          } catch {
            sseClients.delete(clientRes);
          }
        }
      }, heartbeatIntervalMs);
      heartbeatTimer.unref?.();
    }

    return bridgeUrl;
  }

  async function closeServerCleanly() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    for (const clientRes of Array.from(sseClients)) {
      try {
        clientRes.end();
      } catch {
        // Ignore
      }
      sseClients.delete(clientRes);
    }
    const srv = server;
    server = null;
    bridgeUrl = '';
    if (!srv || !srv.listening) return;

    await new Promise((resolve) => {
      try {
        srv.close(() => resolve());
        srv.closeAllConnections?.();
      } catch {
        resolve();
      }
    });
  }

  async function resolveHubPortsSafe() {
    try {
      if (typeof deps.discoverHubPorts === 'function') {
        const res = await deps.discoverHubPorts();
        return res instanceof Set ? res : new Set(Array.isArray(res) ? res : []);
      }
      return discoverHubPorts(env);
    } catch {
      return new Set();
    }
  }

  async function discoverPortSafe() {
    if (typeof deps.discoverCdpPort === 'function') {
      return deps.discoverCdpPort();
    }
    return discoverCdpPort(env, {
      ...(Array.isArray(deps.devToolsPortFiles) ? { devToolsPortFiles: deps.devToolsPortFiles } : {}),
    });
  }

  async function listTargetsSafe(port) {
    if (typeof deps.listTargets === 'function') {
      return deps.listTargets(port);
    }
    return listCdpTargets(port);
  }

  async function evaluateSafe(wsUrl, expression) {
    if (typeof deps.evaluateTarget === 'function') {
      return deps.evaluateTarget(wsUrl, expression);
    }
    return evaluateTargetEphemeral(wsUrl, expression);
  }

  async function attachOnce() {
    if (!isEnabled || !bridgeUrl) {
      return getStatus();
    }
    if (attachInFlight) {
      return attachInFlight;
    }

    attachInFlight = (async () => {
      try {
        const port = await discoverPortSafe();
        if (!port || !isValidPort(port)) {
          cdpPort = null;
          targetCount = 0;
          if (sseClients.size === 0) {
            state = isEnabled ? 'standby' : 'disabled';
          }
          lastError = '';
          return getStatus();
        }

        cdpPort = Number(port);
        let rawTargets;
        try {
          rawTargets = await listTargetsSafe(cdpPort);
        } catch {
          // CDP port not reachable right now -> quiet standby
          targetCount = 0;
          if (sseClients.size === 0) {
            state = isEnabled ? 'standby' : 'disabled';
          }
          lastError = '';
          return getStatus();
        }

        const hubPorts = await resolveHubPortsSafe();
        const hubTargets = selectHubTargets(rawTargets, { hubPorts, bridgeOrigin: bridgeUrl });
        targetCount = hubTargets.length;

        if (hubTargets.length === 0) {
          if (sseClients.size === 0) {
            state = isEnabled ? 'standby' : 'disabled';
          }
          lastError = '';
          return getStatus();
        }

        const loaderExpr = buildMicroLoaderExpression({ bridgeOrigin: bridgeUrl, capToken });
        let mountedCount = 0;
        let evalErrMsg = '';
        const attachedWsUrls = [];

        for (const target of hubTargets) {
          if (!isEnabled) break;
          try {
            await evaluateSafe(target.webSocketDebuggerUrl, loaderExpr);
            mountedCount += 1;
            attachedWsUrls.push(target.webSocketDebuggerUrl);
          } catch (err) {
            evalErrMsg = String(err?.message || 'CDP evaluate failed');
          }
        }

        if (!isEnabled) {
          state = 'disabled';
          return getStatus();
        }

        if (mountedCount > 0) {
          lastTargetWsUrls = attachedWsUrls;
          lastAttachAt = new Date(nowFn()).toISOString();
          lastError = '';
          state = 'active';
        } else if (sseClients.size > 0) {
          state = 'active';
          lastError = '';
        } else {
          state = 'standby';
          lastError = evalErrMsg;
        }
      } catch (err) {
        if (isEnabled && sseClients.size === 0) {
          state = 'standby';
          lastError = String(err?.message || '');
        }
      } finally {
        attachInFlight = null;
      }
      return getStatus();
    })();

    return attachInFlight;
  }

  async function runEphemeralCdpCleanup() {
    const urls = new Set(lastTargetWsUrls);
    try {
      const port = cdpPort || (await discoverPortSafe());
      if (port && isValidPort(port)) {
        const rawTargets = await listTargetsSafe(port);
        const hubPorts = await resolveHubPortsSafe();
        const hubTargets = selectHubTargets(rawTargets, { hubPorts, bridgeOrigin: bridgeUrl });
        for (const t of hubTargets) {
          if (t?.webSocketDebuggerUrl) urls.add(t.webSocketDebuggerUrl);
        }
      }
    } catch {
      // Fail-open cleanup
    }

    await Promise.all(
      Array.from(urls).map(async (wsUrl) => {
        try {
          await evaluateSafe(wsUrl, CLEANUP_EXPRESSION);
        } catch {
          // Fail-open
        }
      }),
    );
    lastTargetWsUrls = [];
  }

  function startWatcher() {
    if (reattachTimer) return;
    reattachTimer = setInterval(() => {
      if (!isEnabled || sseClients.size > 0 || !bridgeUrl) return;
      void attachOnce();
    }, reattachIntervalMs);
    reattachTimer.unref?.();
  }

  function stopWatcher() {
    if (reattachTimer) {
      clearInterval(reattachTimer);
      reattachTimer = null;
    }
  }

  async function start() {
    if (!isEnabled) {
      state = 'disabled';
      return getStatus();
    }
    try {
      await ensureServerRunning();
    } catch (err) {
      state = 'error';
      lastError = String(err?.message || 'Failed to start loopback pill bridge');
      return getStatus();
    }
    startWatcher();
    await attachOnce();
    return getStatus();
  }

  async function stop() {
    stopWatcher();
    // Broadcast teardown to all connected SSE pills first
    broadcastSse({ type: 'teardown', ts: nowFn() });

    const hadCdpActivity = Boolean(cdpPort || lastTargetWsUrls.length > 0 || sseClients.size > 0);
    if (hadCdpActivity) {
      await runEphemeralCdpCleanup();
    }

    await closeServerCleanly();
    targetCount = 0;
    lastError = '';
    state = 'disabled';
    return getStatus();
  }

  async function setEnabled(nextEnabled) {
    const want = Boolean(nextEnabled);
    isEnabled = want;
    if (want) {
      return start();
    }
    return stop();
  }

  async function reattach() {
    if (!isEnabled) {
      state = 'disabled';
      return getStatus();
    }
    try {
      await ensureServerRunning();
    } catch (err) {
      state = 'error';
      lastError = String(err?.message || 'Failed to start loopback pill bridge');
      return getStatus();
    }
    startWatcher();
    return attachOnce();
  }

  return {
    start,
    stop,
    setEnabled,
    reattach,
    getStatus,
    notifyStateChanged,
    setIntent,
    consumeIntent,
    peekIntent,
  };
}
