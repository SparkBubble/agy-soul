import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import vm from 'node:vm';

import { compileBadgeMarkdown } from '../core/compiler.mjs';
import { resolveTranscriptPath } from '../core/paths.mjs';
import { runPreInvocation } from '../hooks/inject.mjs';
import {
  DEFAULT_SETTINGS,
  manageFavorite,
  readBindings,
  readSettings,
  saveAvatar,
  saveCard,
  saveSettings,
} from '../core/store.mjs';
import {
  buildCompactStateSnapshot,
  buildMicroLoaderExpression,
  createPillBridge,
  discoverCdpPort,
  discoverHubPorts,
  evaluateTargetEphemeral,
  isAllowedLoopbackHost,
  isAllowedLoopbackOrigin,
  selectHubTargets,
} from '../sidecars/soul_studio/cdp_pill_bridge.mjs';
import { PILL_I18N, buildHostPillScript } from '../sidecars/soul_studio/host_pill_script.mjs';
import { createStudioController } from '../sidecars/soul_studio/main.mjs';

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_SVG_BASE64 = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#8b5cf6"/></svg>',
  'utf8',
).toString('base64');

function createFixtureCards(dataDir) {
  const character = saveCard(
    'character',
    {
      id: 'example-character',
      meta: {
        name: 'Fixture Companion',
        tagline: 'Calm coding partner for pill bridge tests',
        anchor: 'Stay concise and helpful.',
      },
      body: 'You are a calm coding companion for automated pill bridge verification.',
    },
    { dataDir },
  );
  const user = saveCard(
    'user',
    {
      id: 'example-user',
      meta: {
        name: 'Fixture User',
        tagline: 'Developer profile for pill bridge tests',
      },
      body: 'Prefers clear, direct engineering feedback.',
    },
    { dataDir },
  );
  return { character, user };
}

function rawHttpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // non-JSON
          }
          resolve({ status: res.statusCode, headers: res.headers, body: buf, text, json });
        });
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function openSseClient({ port, path: reqPath, origin = 'https://127.0.0.1:44444' }) {
  return new Promise((resolve, reject) => {
    const events = [];
    const waiters = [];
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'GET',
        path: reqPath,
        headers: { Origin: origin },
      },
      (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const dataLine = block
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (dataLine) {
              try {
                const parsed = JSON.parse(dataLine.slice(5).trim());
                events.push(parsed);
                while (waiters.length > 0) {
                  const w = waiters.shift();
                  w(parsed);
                }
              } catch {
                // ignore
              }
            }
          }
        });
        resolve({
          status: res.statusCode,
          headers: res.headers,
          events,
          waitForEvent: (predicate, timeoutMs = 2000) => {
            const found = events.find(predicate);
            if (found) return Promise.resolve(found);
            return new Promise((resEv, rejEv) => {
              const timer = setTimeout(() => rejEv(new Error('SSE event timeout')), timeoutMs);
              const check = (ev) => {
                if (predicate(ev)) {
                  clearTimeout(timer);
                  resEv(ev);
                } else {
                  waiters.push(check);
                }
              };
              waiters.push(check);
            });
          },
          close: () => {
            try { res.destroy(); } catch {}
            try { req.destroy(); } catch {}
          },
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function extractBridgeTokensFromLoader(expr) {
  const m = /\/host\/([a-f0-9]{64})\/pill\.js/.exec(String(expr || ''));
  return m ? m[1] : '';
}

function extractRpcTokenFromPillScript(script) {
  const m = /var RPC_TOKEN = "([a-f0-9]{64})";/.exec(String(script || ''));
  return m ? m[1] : '';
}

describe('Option A+B: store setting, compiler badge link, CDP pill bridge & host Shadow-DOM pill', () => {
  let tmpDir;
  let activeBridges;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-pill-'));
    activeBridges = [];
  });

  afterEach(async () => {
    for (const b of activeBridges) {
      try {
        await b.stop();
      } catch {
        // ignore
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('defaults composerPillEnabled to true and normalizes safely in core/store.mjs', () => {
    assert.equal(DEFAULT_SETTINGS.composerPillEnabled, true);
    assert.equal(readSettings({ dataDir: tmpDir }).composerPillEnabled, true);

    const off = saveSettings({ composerPillEnabled: false }, { dataDir: tmpDir });
    assert.equal(off.composerPillEnabled, false);
    assert.equal(readSettings({ dataDir: tmpDir }).composerPillEnabled, false);

    // Non-boolean values fall back to default cleanly
    const bad = saveSettings({ composerPillEnabled: 'nope' }, { dataDir: tmpDir });
    assert.equal(bad.composerPillEnabled, true);
  });

  it('appends concise [Soul Studio](sidecar://agy-soul/soul_studio/) link on full and clear badges only', () => {
    const resolved = {
      active: true,
      character: { id: 'example-character', name: '示例角色' },
      user: { id: 'example-user', name: '示例用户' },
    };
    const link = '[Soul Studio](sidecar://agy-soul/soul_studio/)';

    for (const reason of ['init', 'switch', 'compact', 'reanchor']) {
      const badge = compileBadgeMarkdown({ type: 'full', resolved, reason });
      assert.ok(badge.includes(link), `full/${reason} badge should include Soul Studio link`);
    }
    for (const reason of ['default', 'paused']) {
      const badge = compileBadgeMarkdown({ type: 'clear', reason });
      assert.ok(badge.includes(link), `clear/${reason} badge should include Soul Studio link`);
    }

    // Compact mid-turn badges stay minimal
    assert.equal(compileBadgeMarkdown({ type: 'anchor', resolved }).includes(link), false);
    assert.equal(compileBadgeMarkdown({ type: 'reunion', resolved, extra: { gapLabel: '5h' } }).includes(link), false);
    assert.equal(compileBadgeMarkdown({ type: 'flashback', resolved, extra: { count: 1 } }).includes(link), false);
  });

  it('validates Host/Origin allowlists, CDP port discovery, Hub daemon ports, and target filtering', async () => {
    // Host DNS-rebinding guard
    assert.equal(isAllowedLoopbackHost('127.0.0.1:43210'), true);
    assert.equal(isAllowedLoopbackHost('localhost:3000'), true);
    assert.equal(isAllowedLoopbackHost('127.0.0.1'), true);
    assert.equal(isAllowedLoopbackHost('evil.com:43210'), false);
    assert.equal(isAllowedLoopbackHost('127.0.0.1.evil.com'), false);
    assert.equal(isAllowedLoopbackHost(''), false);

    // Origin allowlist
    assert.equal(isAllowedLoopbackOrigin('https://127.0.0.1:44444'), 'https://127.0.0.1:44444');
    assert.equal(isAllowedLoopbackOrigin('http://localhost:8080'), 'http://localhost:8080');
    assert.equal(isAllowedLoopbackOrigin('https://evil.example'), null);
    assert.equal(isAllowedLoopbackOrigin('http://192.168.1.5:3000'), null);
    assert.equal(isAllowedLoopbackOrigin('null'), null);
    assert.equal(isAllowedLoopbackOrigin('https://127.0.0.1.attacker.com:443'), null);

    // DevToolsActivePort discovery & precedence
    const activePortFile = path.join(tmpDir, 'DevToolsActivePort');
    fs.writeFileSync(activePortFile, '36139\n/devtools/browser/abc\n', 'utf8');

    assert.equal(
      await discoverCdpPort({ AGY_SOUL_CDP_PORT: '9222' }, { devToolsPortFiles: [activePortFile], probePort: async () => false }),
      9222,
    );
    assert.equal(
      await discoverCdpPort({}, { devToolsPortFiles: [activePortFile], probePort: async (p) => p === 36139 }),
      36139,
    );
    assert.equal(
      await discoverCdpPort({}, { devToolsPortFiles: [activePortFile], probePort: async (p) => p === 9339 }),
      9339,
    );
    assert.equal(
      await discoverCdpPort({}, { devToolsPortFiles: [path.join(tmpDir, 'missing')], probePort: async (p) => p === 9339 }),
      9339,
    );
    assert.equal(
      await discoverCdpPort({}, { devToolsPortFiles: [path.join(tmpDir, 'missing')], probePort: async () => false }),
      null,
    );

    // Hub daemon discovery + target filtering
    const fakeAppData = path.join(tmpDir, 'appdata');
    const daemonDir = path.join(fakeAppData, 'daemon');
    fs.mkdirSync(daemonDir, { recursive: true });
    fs.writeFileSync(path.join(daemonDir, 'hub_50001.json'), JSON.stringify({ httpPort: 50001, httpsPort: 44888 }), 'utf8');
    const hubPorts = discoverHubPorts({
      PLUGIN_DATA: path.join(fakeAppData, 'plugins', 'agy-soul'),
      ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:50001',
    });
    assert.equal(hubPorts.has(44888), true);

    const targets = [
      { id: 'dt', type: 'page', url: 'devtools://devtools/bundled/inspector.html', webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/dt' },
      { id: 'pl', type: 'page', url: 'plugin://agy-soul/index.html', webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/pl' },
      { id: 'bl', type: 'page', url: 'about:blank', webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/bl' },
      { id: 'wk', type: 'service_worker', url: 'https://127.0.0.1:44888/sw.js', webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/wk' },
      { id: 'other', type: 'page', url: 'http://127.0.0.1:41111/', webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/other' },
      { id: 'hub', type: 'page', url: 'https://127.0.0.1:44888/c/11111111-1111-1111-1111-111111111111', title: 'Antigravity', webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/hub' },
    ];
    const selected = selectHubTargets(targets, { hubPorts, bridgeOrigin: 'http://127.0.0.1:49999' });
    assert.deepEqual(selected.map((t) => t.id), ['hub']);
  });

  it('executes single-shot ephemeral Runtime.evaluate over raw RFC-6455 loopback WS with zero Runtime.enable and immediate close', async () => {
    const receivedMethods = [];
    let socketClosed = false;

    const wsServer = net.createServer((socket) => {
      let upgraded = false;
      let buf = Buffer.alloc(0);
      socket.on('close', () => {
        socketClosed = true;
      });
      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        if (!upgraded) {
          const idx = buf.indexOf('\r\n\r\n');
          if (idx < 0) return;
          const head = buf.subarray(0, idx).toString('latin1');
          buf = buf.subarray(idx + 4);
          const keyMatch = /Sec-WebSocket-Key:\s*([^\r\n]+)/i.exec(head);
          assert.ok(keyMatch, 'Expected Sec-WebSocket-Key');
          const accept = crypto
            .createHash('sha1')
            .update(`${keyMatch[1].trim()}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
            .digest('base64');
          socket.write(
            `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
          );
          upgraded = true;
        }

        // Decode masked client frames
        while (buf.length >= 2) {
          const opcode = buf[0] & 0x0f;
          const masked = (buf[1] & 0x80) !== 0;
          let len = buf[1] & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            off = 4;
          }
          const maskLen = masked ? 4 : 0;
          if (buf.length < off + maskLen + len) return;
          const payload = Buffer.allocUnsafe(len);
          const mask = masked ? buf.subarray(off, off + 4) : null;
          for (let i = 0; i < len; i += 1) {
            payload[i] = masked ? buf[off + 4 + i] ^ mask[i & 3] : buf[off + i];
          }
          buf = buf.subarray(off + maskLen + len);

          if (opcode === 0x08) {
            socket.end();
            return;
          }
          if (opcode === 0x01) {
            const msg = JSON.parse(payload.toString('utf8'));
            receivedMethods.push(msg.method);
            const respStr = JSON.stringify({
              id: msg.id,
              result: { result: { type: 'string', value: `eval-ok:${msg.params.expression.slice(0, 12)}` } },
            });
            const respPayload = Buffer.from(respStr, 'utf8');
            const frameHead =
              respPayload.length < 126
                ? Buffer.from([0x81, respPayload.length])
                : Buffer.from([0x81, 126, (respPayload.length >> 8) & 0xff, respPayload.length & 0xff]);
            socket.write(Buffer.concat([frameHead, respPayload]));
          }
        }
      });
    });

    await new Promise((r) => wsServer.listen(0, '127.0.0.1', r));
    const wsPort = wsServer.address().port;

    try {
      const value = await evaluateTargetEphemeral(
        `ws://127.0.0.1:${wsPort}/devtools/page/hub1`,
        'window.__ping__ = 42',
      );
      assert.equal(value, 'eval-ok:window.__pin');
      assert.deepEqual(receivedMethods, ['Runtime.evaluate']);
      assert.equal(receivedMethods.includes('Runtime.enable'), false);
      assert.equal(receivedMethods.includes('Page.enable'), false);

      // Give immediate close frame a tiny tick to arrive
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(socketClosed, true);
    } finally {
      await new Promise((r) => wsServer.close(r));
    }
  });

  it('enforces security guards, CORS/PNA, avatar serving, SSE sync, RPC actions, and intent TTL', async () => {
    createFixtureCards(tmpDir);
    const pngRes = saveAvatar({ kind: 'character', id: 'example-character', base64: VALID_PNG_BASE64 }, { dataDir: tmpDir });
    const svgRes = saveAvatar({ kind: 'user', id: 'example-user', base64: VALID_SVG_BASE64 }, { dataDir: tmpDir });
    const favAdded = manageFavorite(
      {
        action: 'add',
        favorite: { id: 'fav_pair', label: '示例角色 × 示例用户', characterId: 'example-character', userId: 'example-user', mode: 'immersive' },
      },
      { dataDir: tmpDir },
    );

    const uiSecret = 'super-secret-sidecar-ui-token-must-never-leak';
    const controller = createStudioController({ dataDir: tmpDir, token: uiSecret });

    let fakeNow = 1_700_000_000_000;
    const evalLog = [];
    const seenIntents = [];

    const bridge = createPillBridge({
      controller,
      env: { ANTIGRAVITY_SIDECAR_UI_TOKEN: uiSecret },
      enabled: true,
      onIntent: (intent) => seenIntents.push(intent),
      cdpDeps: {
        now: () => fakeNow,
        intentTtlMs: 20_000,
        discoverCdpPort: async () => 36139,
        discoverHubPorts: () => new Set([44444]),
        listTargets: async () => [
          {
            id: 'hub-1',
            type: 'page',
            url: 'https://127.0.0.1:44444/c/11111111-1111-1111-1111-111111111111',
            title: 'Antigravity',
            webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/hub-1',
          },
        ],
        evaluateTarget: async (wsUrl, expression) => {
          evalLog.push({ wsUrl, expression });
          return true;
        },
      },
    });
    activeBridges.push(bridge);

    const st = await bridge.start();
    assert.equal(st.enabled, true);
    assert.equal(st.state, 'active');
    assert.equal(st.cdpPort, 36139);
    assert.equal(st.targetCount, 1);
    assert.ok(st.bridgeUrl.startsWith('http://127.0.0.1:'));
    assert.ok(st.lastAttachAt);
    assert.equal(evalLog.length, 1);

    const capToken = extractBridgeTokensFromLoader(evalLog[0].expression);
    assert.equal(capToken.length, 64);
    assert.notEqual(capToken, uiSecret);

    const bridgePort = Number(new URL(st.bridgeUrl).port);
    const hubOrigin = 'https://127.0.0.1:44444';

    // 1. Security: DNS rebinding Host guard -> 403
    const badHost = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/pill.js`,
      headers: { Host: 'attacker.evil:443' },
    });
    assert.equal(badHost.status, 403);

    // 2. Security: Foreign Origin -> 403
    const badOrigin = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/pill.js`,
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(badOrigin.status, 403);

    // 3. Security: Wrong capToken -> 404
    const wrongCap = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${'0'.repeat(64)}/pill.js`,
      headers: { Origin: hubOrigin },
    });
    assert.equal(wrongCap.status, 404);

    // 4. CORS + PNA preflight OPTIONS -> 204
    const optRes = await rawHttpRequest({
      port: bridgePort,
      method: 'OPTIONS',
      path: `/host/${capToken}/rpc`,
      headers: {
        Origin: hubOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, x-soul-token',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers['access-control-allow-origin'], hubOrigin);
    assert.equal(optRes.headers['access-control-allow-private-network'], 'true');
    assert.match(optRes.headers['access-control-allow-headers'], /X-Soul-Token/i);
    assert.equal(optRes.headers['vary'], 'Origin');

    // 5. GET pill.js -> parses cleanly with vm.Script, zero leakage of ANTIGRAVITY_SIDECAR_UI_TOKEN
    const pillRes = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/pill.js`,
      headers: { Origin: hubOrigin },
    });
    assert.equal(pillRes.status, 200);
    assert.match(pillRes.headers['content-type'], /application\/javascript/);
    assert.equal(pillRes.headers['cache-control'], 'no-store');
    assert.equal(pillRes.text.includes(uiSecret), false);
    assert.doesNotThrow(() => new vm.Script(pillRes.text));

    const rpcToken = extractRpcTokenFromPillScript(pillRes.text);
    assert.equal(rpcToken.length, 64);
    assert.notEqual(rpcToken, capToken);
    assert.notEqual(rpcToken, uiSecret);

    // 6. Avatar endpoint: PNG + SVG with CSP sandbox + traversal rejection
    const avPng = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/avatar?file=${encodeURIComponent(pngRes.fileName)}`,
      headers: { Origin: hubOrigin },
    });
    assert.equal(avPng.status, 200);
    assert.equal(avPng.headers['content-type'], 'image/png');
    assert.equal(avPng.headers['access-control-allow-origin'], hubOrigin);

    const avSvg = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/avatar?file=${encodeURIComponent(svgRes.fileName)}`,
      headers: { Origin: hubOrigin },
    });
    assert.equal(avSvg.status, 200);
    assert.equal(avSvg.headers['content-type'], 'image/svg+xml');
    assert.equal(avSvg.headers['content-security-policy'], "default-src 'none'; sandbox");

    const avBad = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/avatar?file=..%2Fbindings.json`,
      headers: { Origin: hubOrigin },
    });
    assert.equal(avBad.status, 400);

    // 7. RPC auth: missing token -> 401, wrong token -> 403
    const noTok = await rawHttpRequest({
      port: bridgePort,
      method: 'POST',
      path: `/host/${capToken}/rpc`,
      headers: { Origin: hubOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ping' }),
    });
    assert.equal(noTok.status, 401);

    const badTok = await rawHttpRequest({
      port: bridgePort,
      method: 'POST',
      path: `/host/${capToken}/rpc`,
      headers: { Origin: hubOrigin, 'Content-Type': 'application/json', 'X-Soul-Token': 'wrong' },
      body: JSON.stringify({ action: 'ping' }),
    });
    assert.equal(badTok.status, 403);

    const rpcCall = (action, payload = {}) =>
      rawHttpRequest({
        port: bridgePort,
        method: 'POST',
        path: `/host/${capToken}/rpc`,
        headers: { Origin: hubOrigin, 'Content-Type': 'application/json', 'X-Soul-Token': rpcToken },
        body: JSON.stringify({ action, payload }),
      });

    // 8. Connect SSE client and verify connectedClients tracking + state-changed broadcasts
    const sse = await openSseClient({ port: bridgePort, path: `/host/${capToken}/events`, origin: hubOrigin });
    assert.equal(sse.status, 200);
    assert.match(sse.headers['content-type'], /text\/event-stream/);
    assert.equal(bridge.getStatus().connectedClients, 1);

    // ping
    const pingRes = await rpcCall('ping');
    assert.equal(pingRes.status, 200);
    assert.equal(pingRes.json.ok, true);

    // state.resolve
    const convId = '11111111-1111-1111-1111-111111111111';
    const stateRes = await rpcCall('state.resolve', { conversationId: convId });
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.ok, true);
    assert.equal(stateRes.json.conversationId, convId);
    assert.equal(typeof stateRes.json.stateRevision, 'number');
    assert.equal(Object.prototype.hasOwnProperty.call(stateRes.json, 'pendingDraft'), true);
    assert.equal(typeof stateRes.json.isDraft, 'boolean');
    assert.equal(Object.prototype.hasOwnProperty.call(stateRes.json, 'hostCompat'), true);
    assert.ok(Array.isArray(stateRes.json.cards.characters));
    assert.equal(stateRes.json.cards.characters.length, 1);
    assert.equal(stateRes.json.favorites.length, 1);

    // Strict current-session-only scope lockdown: global & workspace MUST be rejected with 400 SCOPE_FORBIDDEN
    const beforeBindings = readBindings({ dataDir: tmpDir });
    const forbidGlobalBind = await rpcCall('binding.set', {
      scope: 'global',
      patch: { characterId: 'example-character' },
    });
    assert.equal(forbidGlobalBind.status, 400);
    assert.equal(forbidGlobalBind.json.ok, false);
    assert.equal(forbidGlobalBind.json.code, 'SCOPE_FORBIDDEN');

    const forbidWorkspaceBind = await rpcCall('binding.set', {
      scope: 'workspace',
      workspacePath: '/tmp/ws-forbidden',
      patch: { characterId: 'example-character' },
    });
    assert.equal(forbidWorkspaceBind.status, 400);
    assert.equal(forbidWorkspaceBind.json.ok, false);
    assert.equal(forbidWorkspaceBind.json.code, 'SCOPE_FORBIDDEN');

    const emptyConvBind = await rpcCall('binding.set', {
      scope: 'conversation',
      conversationId: '',
      patch: { characterId: 'example-character' },
    });
    assert.equal(emptyConvBind.status, 400);
    assert.equal(emptyConvBind.json.ok, false);
    assert.equal(emptyConvBind.json.code, 'CONVERSATION_REQUIRED');

    const forbidGlobalFav = await rpcCall('favorites.apply', {
      id: favAdded.favorite.id,
      scope: 'global',
    });
    assert.equal(forbidGlobalFav.status, 400);
    assert.equal(forbidGlobalFav.json.ok, false);
    assert.equal(forbidGlobalFav.json.code, 'SCOPE_FORBIDDEN');

    const forbidWorkspaceFav = await rpcCall('favorites.apply', {
      id: favAdded.favorite.id,
      scope: 'workspace',
      workspacePath: '/tmp/ws-forbidden',
    });
    assert.equal(forbidWorkspaceFav.status, 400);
    assert.equal(forbidWorkspaceFav.json.ok, false);
    assert.equal(forbidWorkspaceFav.json.code, 'SCOPE_FORBIDDEN');

    const afterForbiddenBindings = readBindings({ dataDir: tmpDir });
    assert.deepEqual(afterForbiddenBindings.global, beforeBindings.global);
    assert.deepEqual(afterForbiddenBindings.workspaces, beforeBindings.workspaces);

    // binding.set -> mutates bindings + broadcasts SSE state-changed
    const evBindPromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'binding.set');
    const bindRes = await rpcCall('binding.set', {
      scope: 'conversation',
      conversationId: convId,
      patch: { characterId: 'example-character' },
    });
    assert.equal(bindRes.status, 200);
    assert.equal(bindRes.json.resolved.characterId, 'example-character');
    assert.equal(bindRes.json.resolved.source, 'conversation');
    const evBind = await evBindPromise;
    assert.equal(evBind.conversationId, convId);

    // favorites.apply -> updates bindings + broadcasts SSE state-changed
    const evFavPromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'favorites.apply');
    const favRes = await rpcCall('favorites.apply', {
      id: favAdded.favorite.id,
      scope: 'conversation',
      conversationId: convId,
    });
    assert.equal(favRes.status, 200);
    assert.equal(favRes.json.resolved.mode, undefined);
    assert.doesNotMatch(JSON.stringify(favRes.json), /"(?:mode|defaultMode)":/);
    assert.equal(favRes.json.resolved.userId, 'example-user');
    await evFavPromise;

    // conversation.reanchor -> increments reanchorToken + broadcasts SSE state-changed
    const evRePromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'conversation.reanchor');
    const reRes = await rpcCall('conversation.reanchor', { conversationId: convId });
    assert.equal(reRes.status, 200);
    assert.equal(reRes.json.reanchorToken, 1);
    assert.equal(readBindings({ dataDir: tmpDir }).conversations[convId].reanchorToken, 1);
    await evRePromise;

    // studio.intent -> peek (non-destructive), consume (once), and 20s TTL expiry
    const intRes = await rpcCall('studio.intent', {
      tab: 'library',
      action: 'edit',
      kind: 'character',
      id: 'example-character',
      conversationId: convId,
    });
    assert.equal(intRes.status, 200);
    assert.equal(seenIntents.length, 1);
    assert.equal(bridge.peekIntent()?.id, 'example-character');
    assert.equal(bridge.peekIntent()?.action, 'edit');
    const consumed = bridge.consumeIntent();
    assert.equal(consumed?.id, 'example-character');
    assert.equal(bridge.consumeIntent(), null);

    // TTL expiry check
    bridge.setIntent({ tab: 'library', action: 'new', kind: 'character' });
    assert.ok(bridge.peekIntent());
    fakeNow += 20_001;
    assert.equal(bridge.peekIntent(), null);
    assert.equal(bridge.consumeIntent(), null);

    // stop() -> broadcasts SSE teardown + runs CDP cleanup + sets disabled
    const teardownPromise = sse.waitForEvent((e) => e.type === 'teardown');
    const stopped = await bridge.stop();
    await teardownPromise;
    sse.close();

    assert.equal(stopped.state, 'disabled');
    assert.equal(stopped.bridgeUrl, '');
    assert.equal(stopped.connectedClients, 0);
    assert.ok(
      evalLog.some((e) => e.expression.includes('__AGY_SOUL_PILL_CLEANUP__')),
      'stop() should invoke ephemeral CDP cleanup expression',
    );
  });

  it('fails open to standby when CDP is unreachable and supports live setEnabled / reattach / watcher gating', async () => {
    const controller = createStudioController({ dataDir: tmpDir });
    let cdpAvailable = false;
    let attachCalls = 0;

    const bridge = createPillBridge({
      controller,
      enabled: true,
      cdpDeps: {
        reattachIntervalMs: 60,
        discoverCdpPort: async () => (cdpAvailable ? 36139 : null),
        discoverHubPorts: () => new Set([44444]),
        listTargets: async () => [
          {
            id: 'hub-live',
            type: 'page',
            url: 'https://127.0.0.1:44444/',
            webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/hub-live',
          },
        ],
        evaluateTarget: async (_wsUrl, expr) => {
          if (expr.includes('pill.js')) attachCalls += 1;
          return true;
        },
      },
    });
    activeBridges.push(bridge);

    const st1 = await bridge.start();
    assert.equal(st1.state, 'standby');
    assert.equal(st1.cdpPort, null);
    assert.equal(attachCalls, 0);

    // Become reachable -> reattach() transitions to active
    cdpAvailable = true;
    const st2 = await bridge.reattach();
    assert.equal(st2.state, 'active');
    assert.equal(st2.cdpPort, 36139);
    assert.equal(st2.targetCount, 1);
    assert.equal(attachCalls, 1);

    // Connect an SSE client -> watcher MUST NOT re-attach while connectedClients > 0
    const bridgePort = Number(new URL(st2.bridgeUrl).port);
    const pillScriptCheck = buildMicroLoaderExpression({ bridgeOrigin: st2.bridgeUrl, capToken: 'a'.repeat(64) });
    assert.ok(pillScriptCheck.includes('__AGY_SOUL_PILL_CLEANUP__'));

    // Grab live capToken by triggering a single probe capture or connecting after capturing expression
    let capturedExpr = '';
    const bridge2 = createPillBridge({
      controller,
      enabled: true,
      cdpDeps: {
        reattachIntervalMs: 60,
        discoverCdpPort: async () => 36139,
        discoverHubPorts: () => new Set([44444]),
        listTargets: async () => [
          {
            id: 'hub-watch',
            type: 'page',
            url: 'https://127.0.0.1:44444/',
            webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/hub-watch',
          },
        ],
        evaluateTarget: async (_wsUrl, expr) => {
          if (expr.includes('pill.js')) {
            capturedExpr = expr;
            bridge2AttachCalls += 1;
          }
          return true;
        },
      },
    });
    let bridge2AttachCalls = 0;
    activeBridges.push(bridge2);
    const b2St = await bridge2.start();
    assert.equal(bridge2AttachCalls, 1);
    const b2Port = Number(new URL(b2St.bridgeUrl).port);
    const b2Cap = extractBridgeTokensFromLoader(capturedExpr);
    const sseWatch = await openSseClient({ port: b2Port, path: `/host/${b2Cap}/events` });
    assert.equal(bridge2.getStatus().connectedClients, 1);
    const countWhileConnected = bridge2AttachCalls;
    await new Promise((r) => setTimeout(r, 160));
    assert.equal(bridge2AttachCalls, countWhileConnected, 'Watcher must NOT re-attach while SSE client is connected');
    sseWatch.close();
    await new Promise((r) => setTimeout(r, 160));
    assert.ok(bridge2AttachCalls > countWhileConnected, 'Watcher should re-attach when connectedClients drops to 0');
    await bridge2.stop();

    // Toggle off via setEnabled(false) -> disabled
    const stOff = await bridge.setEnabled(false);
    assert.equal(stOff.enabled, false);
    assert.equal(stOff.state, 'disabled');
    assert.equal(stOff.bridgeUrl, '');

    // Toggle back on via setEnabled(true) -> active again on new port
    const stOn = await bridge.setEnabled(true);
    assert.equal(stOn.enabled, true);
    assert.equal(stOn.state, 'active');
    assert.ok(stOn.bridgeUrl.startsWith('http://127.0.0.1:'));
    assert.ok(attachCalls >= 2);

    // Ensure old port is actually closed
    await assert.rejects(() => rawHttpRequest({ port: bridgePort, path: '/' }));
  });

  it('supports draft.set, draft.clear, draft.claim, and draft-scope favorites.apply without mutating global/workspace', async () => {
    createFixtureCards(tmpDir);
    const favAdded = manageFavorite(
      {
        action: 'add',
        favorite: {
          id: 'fav_draft',
          label: '草稿搭配',
          characterId: 'example-character',
          userId: 'example-user',
        },
      },
      { dataDir: tmpDir },
    );

    const env = { AGY_SOUL_DATA_DIR: tmpDir, AGY_SOUL_DB_DIR: path.join(tmpDir, 'db'),
      AGY_SOUL_BRAIN_DIR: path.join(tmpDir, 'brain') };
    const opts = { dataDir: tmpDir, env, appDataDir: tmpDir };
    const controller = createStudioController(opts);
    let capturedExpr = '';
    const bridge = createPillBridge({
      controller,
      enabled: true,
      cdpDeps: {
        discoverCdpPort: async () => 36139,
        discoverHubPorts: () => new Set([44444]),
        listTargets: async () => [
          {
            id: 'hub-draft',
            type: 'page',
            url: 'https://127.0.0.1:44444/',
            webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/hub-draft',
          },
        ],
        evaluateTarget: async (_wsUrl, expr) => {
          if (expr.includes('pill.js')) capturedExpr = expr;
          return true;
        },
      },
    });
    activeBridges.push(bridge);

    const st = await bridge.start();
    const bridgePort = Number(new URL(st.bridgeUrl).port);
    const hubOrigin = 'https://127.0.0.1:44444';
    const capToken = extractBridgeTokensFromLoader(capturedExpr);
    const pillRes = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/pill.js`,
      headers: { Origin: hubOrigin },
    });
    const rpcToken = extractRpcTokenFromPillScript(pillRes.text);
    const rpcCall = (action, payload = {}) =>
      rawHttpRequest({
        port: bridgePort,
        method: 'POST',
        path: `/host/${capToken}/rpc`,
        headers: { Origin: hubOrigin, 'Content-Type': 'application/json', 'X-Soul-Token': rpcToken },
        body: JSON.stringify({ action, payload }),
      });

    const sse = await openSseClient({ port: bridgePort, path: `/host/${capToken}/events`, origin: hubOrigin });
    try {
      const initialBindings = readBindings({ dataDir: tmpDir });

      // 1. draft.set -> writes pendingDraft + broadcasts SSE state-changed + keeps global/workspace clean
      const evDraftSetPromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'draft.set');
      const draftSetRes = await rpcCall('draft.set', {
        workspacePath: '/tmp/ws-draft',
        patch: { characterId: 'example-character' },
      });
      assert.equal(draftSetRes.status, 200);
      assert.equal(draftSetRes.json.ok, true);
      assert.equal(draftSetRes.json.isDraft, true);
      assert.equal(draftSetRes.json.pendingDraft?.characterId, 'example-character');
      assert.equal(draftSetRes.json.resolved?.characterId, 'example-character');
      assert.equal(draftSetRes.json.resolved?.source, 'draft');
      await evDraftSetPromise;

      let currentBindings = readBindings({ dataDir: tmpDir });
      assert.deepEqual(currentBindings.global, initialBindings.global);
      assert.deepEqual(currentBindings.workspaces, initialBindings.workspaces);

      // 2. draft.clear -> clears pendingDraft + broadcasts SSE state-changed
      const evDraftClearPromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'draft.clear');
      const draftClearRes = await rpcCall('draft.clear', { workspacePath: '/tmp/ws-draft' });
      assert.equal(draftClearRes.status, 200);
      assert.equal(draftClearRes.json.pendingDraft, null);
      assert.equal(draftClearRes.json.isDraft, false);
      await evDraftClearPromise;

      // 3. favorites.apply with scope: 'draft' (or empty conversationId) -> routes to /api/draft/set, NEVER mutates global/workspace
      const evFavDraftPromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'favorites.apply');
      const favDraftRes = await rpcCall('favorites.apply', {
        id: favAdded.favorite.id,
        scope: 'draft',
        conversationId: '',
        workspacePath: '/tmp/ws-draft',
      });
      assert.equal(favDraftRes.status, 200);
      assert.equal(favDraftRes.json.isDraft, true);
      assert.equal(favDraftRes.json.pendingDraft?.characterId, 'example-character');
      assert.equal(favDraftRes.json.pendingDraft?.userId, 'example-user');
      assert.equal(favDraftRes.json.pendingDraft?.mode, undefined);
      await evFavDraftPromise;

      currentBindings = readBindings({ dataDir: tmpDir });
      assert.deepEqual(currentBindings.global, initialBindings.global);
      assert.deepEqual(currentBindings.workspaces, initialBindings.workspaces);

      // 4. draft.claim -> promotes pendingDraft into conversation scope + clears pendingDraft + broadcasts SSE
      const newConvId = '22222222-2222-2222-2222-222222222222';
      const expectedToken = favDraftRes.json.pendingDraft.token;
      assert.deepEqual((await rpcCall('state.check', { draftToken: expectedToken })).json,
        { ok: true, refresh: false, memoryAccessIssue: false });
      // An early ID alone cannot consume the token. Nor can an older pill
      // opening a vanilla conversation that has host history but no runtime.
      const early = await rpcCall('draft.claim', { conversationId: newConvId, expectedToken, waitForHook: true });
      assert.equal(early.json.claimed, false);
      assert.equal(early.json.pendingDraft.token, expectedToken);
      const oldLog = resolveTranscriptPath('previous', {}, env);
      fs.mkdirSync(path.dirname(oldLog), { recursive: true });
      fs.writeFileSync(oldLog, '{"type":"PLANNER_RESPONSE","step_index":1}\n');
      const old = await rpcCall('draft.claim', { conversationId: 'previous', expectedToken });
      assert.equal(old.json.claimed, false);
      assert.equal(readBindings(opts).conversations.previous, undefined);
      const first = runPreInvocation({
        conversationId: newConvId, cwd: '/tmp/ws-draft', initialNumSteps: 1, invocationNum: 0, lastUserInput: 'Hi',
      }, opts).injectSteps[0].systemMessage.systemMessage;
      assert.match(first, /<character_persona id="example-character"/);
      assert.match(first, /<user_persona id="example-user"/);
      assert.equal(readBindings(opts).pendingDraft.token, expectedToken);

      const evClaimPromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'draft.claim');
      const claimRes = await rpcCall('draft.claim', {
        conversationId: newConvId,
        waitForHook: true,
        expectedToken,
      });
      assert.equal(claimRes.status, 200);
      assert.equal(claimRes.json.claimed, true);
      assert.deepEqual((await rpcCall('state.check', { draftToken: expectedToken })).json,
        { ok: true, refresh: true, memoryAccessIssue: false });
      assert.equal(claimRes.json.pendingDraft, null);
      assert.equal(claimRes.json.resolved?.characterId, 'example-character');
      assert.equal(claimRes.json.resolved?.userId, 'example-user');
      assert.equal(claimRes.json.resolved?.mode, undefined);
      assert.equal(claimRes.json.resolved?.source, 'conversation');
      await evClaimPromise;

      currentBindings = readBindings({ dataDir: tmpDir });
      assert.equal(currentBindings.pendingDraft, null);
      assert.equal(currentBindings.conversations[newConvId]?.characterId, 'example-character');
      assert.equal(currentBindings.conversations[newConvId]?.userId, 'example-user');
      assert.deepEqual(currentBindings.global, initialBindings.global);
      assert.deepEqual(currentBindings.workspaces, initialBindings.workspaces);
    } finally {
      sse.close();
      await bridge.stop();
    }
  });

  function createSyntheticHubDom({ pathname = '/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', fetchHandler } = {}) {
    let escapeDispatches = 0;

    function matchSimpleSelector(node, rawSel) {
      let s = String(rawSel || '').trim();
      if (!s || node.nodeType !== 1) return false;
      if (s === '*') return true;

      // Extract attribute selectors [...]
      const attrChecks = [];
      s = s.replace(/\[([^\]=^$*]+)(?:([*^$]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_m, k, op, v1, v2, v3) => {
        attrChecks.push({ key: k.trim(), op: op || '', val: v1 ?? v2 ?? v3 ?? '' });
        return '';
      });

      // Extract pseudo-classes like :first-child (handled separately if needed)
      let firstChildOnly = false;
      if (s.includes(':first-child')) {
        firstChildOnly = true;
        s = s.replace(/:first-child/g, '');
      }

      // Extract #id
      const idMatch = /#([A-Za-z0-9_-]+)/.exec(s);
      if (idMatch) {
        if (node.id !== idMatch[1]) return false;
        s = s.replace(idMatch[0], '');
      }

      // Extract .classes
      const classes = [];
      s = s.replace(/\.([A-Za-z0-9_-]+)/g, (_m, c) => {
        classes.push(c);
        return '';
      });
      if (classes.length > 0) {
        const nodeClasses = new Set(String(node.className || '').split(/\s+/).filter(Boolean));
        for (const c of classes) {
          if (!nodeClasses.has(c)) return false;
        }
      }

      // Remaining tag name
      const tag = s.trim();
      if (tag && node.tagName !== tag.toUpperCase()) return false;

      if (firstChildOnly) {
        if (!node.parentNode || node.parentNode.children[0] !== node) return false;
      }

      for (const ac of attrChecks) {
        if (!ac.op) {
          if (!node.hasAttribute(ac.key)) return false;
        } else {
          const actual = node.getAttribute(ac.key);
          if (actual === null) return false;
          if (ac.op === '=' && actual !== ac.val) return false;
          if (ac.op === '*=' && !actual.includes(ac.val)) return false;
          if (ac.op === '^=' && !actual.startsWith(ac.val)) return false;
          if (ac.op === '$=' && !actual.endsWith(ac.val)) return false;
        }
      }
      return true;
    }

    function matchSingleComplexSelector(node, selector, scopeNode = null) {
      const cleaned = String(selector || '').trim();
      if (!cleaned) return false;
      if (cleaned.startsWith(':scope >')) {
        const rest = cleaned.slice(':scope >'.length).trim();
        return node.parentNode === scopeNode && matchSimpleSelector(node, rest);
      }

      // Tokenize by combinators ('>' or whitespace) while preserving attribute brackets
      const tokens = [];
      let cur = '';
      let inBracket = 0;
      let inQuote = '';
      for (let i = 0; i < cleaned.length; i += 1) {
        const ch = cleaned[i];
        if (inQuote) {
          cur += ch;
          if (ch === inQuote) inQuote = '';
        } else if (ch === '"' || ch === "'") {
          inQuote = ch;
          cur += ch;
        } else if (ch === '[') {
          inBracket += 1;
          cur += ch;
        } else if (ch === ']') {
          inBracket = Math.max(0, inBracket - 1);
          cur += ch;
        } else if (inBracket === 0 && ch === '>') {
          if (cur.trim()) tokens.push(cur.trim());
          tokens.push('>');
          cur = '';
        } else if (inBracket === 0 && /\s/.test(ch)) {
          if (cur.trim()) {
            tokens.push(cur.trim());
            cur = '';
          }
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) tokens.push(cur.trim());
      if (tokens.length === 0) return false;

      function matchFromEnd(el, idx) {
        const part = tokens[idx];
        if (!matchSimpleSelector(el, part)) return false;
        if (idx === 0) return true;
        if (tokens[idx - 1] === '>') {
          return Boolean(el.parentNode && matchFromEnd(el.parentNode, idx - 2));
        }
        let anc = el.parentNode;
        while (anc) {
          if (matchFromEnd(anc, idx - 1)) return true;
          anc = anc.parentNode;
        }
        return false;
      }

      return matchFromEnd(node, tokens.length - 1);
    }

    function splitSelectorList(sel) {
      const parts = [];
      let cur = '';
      let inBracket = 0;
      let inQuote = '';
      for (let i = 0; i < sel.length; i += 1) {
        const ch = sel[i];
        if (inQuote) {
          cur += ch;
          if (ch === inQuote) inQuote = '';
        } else if (ch === '"' || ch === "'") {
          inQuote = ch;
          cur += ch;
        } else if (ch === '[') {
          inBracket += 1;
          cur += ch;
        } else if (ch === ']') {
          inBracket = Math.max(0, inBracket - 1);
          cur += ch;
        } else if (inBracket === 0 && ch === ',') {
          if (cur.trim()) parts.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) parts.push(cur.trim());
      return parts;
    }

    class FakeNode {
      constructor(tag) {
        this.tagName = String(tag || 'DIV').toUpperCase();
        this.nodeType = 1;
        this.children = [];
        this.parentNode = null;
        this.attrs = new Map();
        this.style = { cssText: '' };
        this.listeners = new Map();
        this.shadowRoot = null;
        this._text = '';
        this.className = '';
        this.disabled = false;
        this.title = '';
        this.type = '';
        this.src = '';
        this.alt = '';
        this.decoding = '';
        this.referrerPolicy = '';
        this.clicked = 0;
      }
      get id() { return this.attrs.get('id') || ''; }
      set id(v) { this.attrs.set('id', String(v)); }
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === docRoot) return true;
          cur = cur.parentNode;
        }
        return false;
      }
      get firstChild() { return this.children[0] || null; }
      get textContent() {
        if (this.children.length === 0) return this._text;
        return this._text + this.children.map((c) => c.textContent).join('');
      }
      set textContent(v) {
        this.children = [];
        this._text = String(v ?? '');
      }
      get classList() {
        const self = this;
        return {
          add(c) {
            const set = new Set(String(self.className || '').split(/\s+/).filter(Boolean));
            set.add(c);
            self.className = Array.from(set).join(' ');
          },
        };
      }
      setAttribute(k, v) { this.attrs.set(String(k), String(v)); }
      getAttribute(k) {
        const key = String(k);
        if (this.attrs.has(key)) return this.attrs.get(key);
        if (key === 'title' && this.title) return this.title;
        return null;
      }
      hasAttribute(k) { return this.attrs.has(String(k)) || (String(k) === 'title' && Boolean(this.title)); }
      removeAttribute(k) { this.attrs.delete(String(k)); }
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      }
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      }
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      }
      attachShadow() {
        this.shadowRoot = new FakeNode('#shadow-root');
        this.shadowRoot.host = this;
        return this.shadowRoot;
      }
      addEventListener(ev, fn) {
        if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
        this.listeners.get(ev).add(fn);
      }
      removeEventListener(ev, fn) {
        this.listeners.get(ev)?.delete(fn);
      }
      dispatchEvent(ev) {
        if (ev && ev.type === 'keydown' && ev.key === 'Escape') {
          escapeDispatches += 1;
        }
        for (const fn of this.listeners.get(ev?.type) || []) {
          fn(ev);
        }
        return true;
      }
      click() {
        this.clicked += 1;
        for (const fn of this.listeners.get('click') || []) {
          fn({ preventDefault() {}, stopPropagation() {} });
        }
      }
      getBoundingClientRect() {
        return { left: 120, top: 680, right: 240, bottom: 704, width: 120, height: 24 };
      }
      checkVisibility() { return true; }
      matches(sel) {
        for (const part of splitSelectorList(String(sel))) {
          if (matchSingleComplexSelector(this, part, null)) return true;
        }
        return false;
      }
      closest(sel) {
        let cur = this;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      }
      querySelectorAll(sel) {
        const parts = splitSelectorList(String(sel));
        const out = [];
        const walk = (node) => {
          for (const child of node.children) {
            if (parts.some((p) => matchSingleComplexSelector(child, p, this))) {
              out.push(child);
            }
            walk(child);
          }
        };
        walk(this);
        return out;
      }
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      }
    }

    const docRoot = new FakeNode('HTML');
    const body = new FakeNode('BODY');
    docRoot.appendChild(body);

    const rpcCalls = [];
    let esInstance = null;

    const fakeDoc = {
      documentElement: docRoot,
      body,
      activeElement: body,
      createElement: (tag) => new FakeNode(tag),
      getElementById: (id) => {
        const find = (n) => {
          if (n.id === id) return n;
          for (const c of n.children) {
            const hit = find(c);
            if (hit) return hit;
          }
          return null;
        };
        return find(docRoot);
      },
      querySelectorAll: (sel) => docRoot.querySelectorAll(sel),
      querySelector: (sel) => docRoot.querySelector(sel),
      addEventListener: (ev, fn) => docRoot.addEventListener(ev, fn),
      removeEventListener: (ev, fn) => docRoot.removeEventListener(ev, fn),
      dispatchEvent: (ev) => docRoot.dispatchEvent(ev),
    };

    const fakeWin = {
      document: fakeDoc,
      location: { pathname },
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
      KeyboardEvent: class FakeKeyboardEvent {
        constructor(type, init = {}) {
          this.type = type;
          this.key = init.key || '';
          this.code = init.code || '';
          this.keyCode = init.keyCode || 0;
        }
      },
      MouseEvent: class FakeMouseEvent {
        constructor(type, init = {}) {
          this.type = type;
          this.bubbles = Boolean(init.bubbles);
        }
      },
      fetch: async (url, init) => {
        const parsed = JSON.parse(init.body);
        rpcCalls.push({ url, headers: init.headers, body: parsed });
        if (typeof fetchHandler === 'function') {
          return fetchHandler(parsed, url, init);
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
      EventSource: class FakeEventSource {
        constructor(url) {
          this.url = url;
          this.closed = false;
          esInstance = this;
        }
        close() {
          this.closed = true;
        }
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };
    fakeWin.top = fakeWin;
    fakeWin.window = fakeWin;

    const findButtons = (node, acc = []) => {
      for (const c of node.children) {
        if (c.tagName === 'BUTTON') acc.push(c);
        findButtons(c, acc);
      }
      return acc;
    };

    return {
      FakeNode,
      docRoot,
      body,
      fakeDoc,
      fakeWin,
      rpcCalls,
      findButtons,
      getEventSource: () => esInstance,
      getEscapeCount: () => escapeDispatches,
      runScript() {
        const script = buildHostPillScript({
          bridgeOrigin: 'http://127.0.0.1:45555',
          capToken: 'c'.repeat(64),
          rpcToken: 'r'.repeat(64),
        });
        assert.equal(script.includes('plugin-sidebar-item'), false, 'Left sidebar plugin-sidebar-item must be completely removed');
        const compiled = new vm.Script(script);
        compiled.runInContext(vm.createContext(fakeWin));
      },
    };
  }

  it('keeps the focused blank composer separate from another open conversation on refresh', async t => {
    const otherId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const dom = createSyntheticHubDom({
      pathname: '/c/' + otherId,
      fetchHandler: async ({ payload }) => {
        const conversationId = payload.conversationId || '';
        const draft = { token: 'blank', characterId: 'guide', userId: 'author' };
        return { ok: true, status: 200, json: async () => ({
          ok: true, conversationId, language: 'en', stateRevision: 1,
          pendingDraft: conversationId ? null : draft,
          resolved: conversationId ? { active: false } : { ...draft, active: true, source: 'draft',
            character: { name: 'Guide' }, user: { name: 'Author' } },
        }) };
      },
    });
    const { FakeNode, body, fakeWin, fakeDoc, rpcCalls } = dom;
    const addPane = id => {
      const pane = new FakeNode('DIV');
      pane.setAttribute('data-pane-id', id || 'new');
      if (id) pane.setAttribute('data-pane-unfocused', '');
      const view = new FakeNode('DIV');
      view.setAttribute('data-testid', 'conversation-view');
      if (id) view.setAttribute('data-cascade-id', id);
      const footer = new FakeNode('DIV');
      footer.className = 'agy-composer-footer';
      footer.appendChild(new FakeNode('DIV'));
      view.appendChild(footer);
      pane.appendChild(view);
      body.appendChild(pane);
    };
    addPane(otherId);
    addPane('');
    dom.runScript();
    t.after(() => fakeWin.__AGY_SOUL_PILL_CLEANUP__?.());
    const tick = () => new Promise(resolve => setImmediate(resolve));
    await tick();
    for (const route of ['/api/settings/save', '/api/cards/save', '/api/update/check']) {
      dom.getEventSource().onmessage({ data: JSON.stringify({ type: 'state-changed', route }) });
      await tick();
      const ids = rpcCalls.slice(-2).map(c => c.body.payload.conversationId);
      assert.deepEqual(ids.sort(), ['', otherId]);
      const btn = fakeDoc.getElementById('agy-soul-pill-host').shadowRoot.children.find(c => c.tagName === 'BUTTON');
      assert.match(btn.title, /Guide.*Author/);
    }
  });

  it('follows the first hook in a detached conversation window and ignores a stale refresh', async t => {
    const conversationId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const waiting = {
      conversationId, stateRevision: 6, pendingDraft: { token: 'pending-first', characterId: 'guide' },
      resolved: { active: false }, deliveryStatus: { state: 'inactive' },
    };
    const delivered = {
      conversationId, stateRevision: 7, pendingDraft: null,
      resolved: { active: true, source: 'conversation', characterId: 'guide', character: { name: 'Guide' } },
      deliveryStatus: { state: 'verified' },
    };
    let result = waiting;
    const dom = createSyntheticHubDom({
      fetchHandler: async () => ({ ok: true, status: 200, json: async () => result }),
    });
    const { FakeNode, body, fakeDoc, fakeWin, rpcCalls } = dom;
    const timers = new Map();
    fakeWin.setInterval = (fn, ms) => { timers.set(ms, fn); return ms; };
    fakeWin.clearInterval = ms => timers.delete(ms);
    const view = new FakeNode('DIV');
    view.setAttribute('data-testid', 'conversation-view');
    view.setAttribute('data-cascade-id', conversationId);
    const footer = new FakeNode('DIV');
    footer.className = 'agy-composer-footer';
    footer.appendChild(new FakeNode('DIV'));
    view.appendChild(footer);
    body.appendChild(view);
    const tick = () => new Promise(resolve => setImmediate(resolve));
    dom.runScript();
    t.after(() => fakeWin.__AGY_SOUL_PILL_CLEANUP__?.());
    await tick();
    const btn = fakeDoc.getElementById('agy-soul-pill-host').shadowRoot.children.find(c => c.tagName === 'BUTTON');
    assert.doesNotMatch(btn.title, /Guide/);
    assert.ok(timers.has(2500));
    result = delivered;
    timers.get(2500)();
    await tick();
    assert.match(btn.title, /Guide/);
    assert.equal(timers.has(2500), false);
    result = waiting;
    dom.getEventSource().onmessage({ data: JSON.stringify({ type: 'state-changed', route: '/api/settings/save' }) });
    await tick();
    assert.match(btn.title, /Guide/);
    assert.ok(rpcCalls.every(c => c.body.action === 'state.resolve'));
  });

  it('reports memory access separately from hook delivery with Studio closed and follows a successful retry', async t => {
    const timers = new Map();
    const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    let alert = false;
    const card = { id: 'guide', name: 'Guide' };
    const dom = createSyntheticHubDom({
      fetchHandler: async ({ action }) => ({
        ok: true, status: 200,
        json: async () => action === 'state.resolve' ? {
          ok: true, language: 'zh-CN', conversationId: id,
          resolved: { active: true, characterId: card.id, character: card },
          cards: { characters: [card], users: [] }, favorites: [],
          deliveryStatus: { state: 'verified', tone: 'ok', label: 'Verified' },
          memoryAccessIssue: alert, memorySummary: { enabled: true },
        } : { ok: true, memoryAccessIssue: alert },
      }),
    });
    const { FakeNode, body, fakeWin, fakeDoc, rpcCalls, findButtons } = dom;
    const view = new FakeNode('DIV');
    view.setAttribute('data-testid', 'conversation-view');
    view.setAttribute('data-cascade-id', id);
    const footer = new FakeNode('DIV');
    footer.className = 'agy-composer-footer';
    footer.appendChild(new FakeNode('DIV'));
    view.appendChild(footer);
    body.appendChild(view);
    fakeWin.setInterval = (fn, ms) => { timers.set(ms, fn); return ms; };
    fakeWin.clearInterval = ms => timers.delete(ms);
    t.after(() => fakeWin.__AGY_SOUL_PILL_CLEANUP__?.());
    const tick = () => new Promise(resolve => setImmediate(resolve));
    dom.runScript();
    await tick();
    const pill = findButtons(fakeDoc.getElementById('agy-soul-pill-host').shadowRoot)[0];
    const status = () => pill.children.find(c => c.className === 'pill-access-issue');
    assert.ok(!status());
    alert = true;
    timers.get(2200)();
    await tick();
    assert.equal(status().getAttribute('aria-label'), PILL_I18N['zh-CN'].accessTitle);
    assert.ok(pill.title.includes(PILL_I18N['zh-CN'].accessHint));
    assert.equal(pill.children.filter(c => c.className === 'pill-delivery-dot')[0].getAttribute('data-tone'), 'ok');
    assert.deepEqual(rpcCalls.map(c => c.body.action), ['state.resolve', 'state.check']);
    pill.click();
    await tick();
    const pop = fakeDoc.getElementById('agy-soul-pill-popover-host').shadowRoot;
    const access = () => findButtons(pop).find(b => b.getAttribute('data-testid') === 'pill-check-permissions');
    assert.equal(access().textContent, PILL_I18N['zh-CN'].accessReview);
    alert = false;
    timers.get(2200)();
    await tick();
    assert.ok(!status() && !access());
    assert.ok(!pill.title.includes(PILL_I18N['zh-CN'].accessHint));
    alert = true;
    timers.get(2200)();
    await tick();
    access().click();
    await tick();
    assert.deepEqual(rpcCalls.find(c => c.body.action === 'studio.intent').body.payload,
      { tab: 'settings', action: 'open_memory_access', conversationId: id });
  });

  it('mounts Shadow-DOM pill cleanly, avoids side-panel & decoys, clicks Tier 1 Aux tab, and cleans up', async () => {
    const dom = createSyntheticHubDom({
      pathname: '/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              stateRevision: 3,
              conversationId: parsed.payload.conversationId,
              workspacePath: '',
              pendingDraft: null,
              isDraft: false,
              hostCompat: { version: '2.37.0', metadataSafe: false, degraded: false },
              resolved: {
                active: true,
                paused: false,
                source: 'conversation',
                characterId: 'xss-char',
                userId: null,
                character: { id: 'xss-char', name: '<img onerror=alert(1)>露娜', avatar: '' },
                user: null,
              },
              favorites: [],
              cards: {
                characters: [{ id: 'xss-char', name: '<img onerror=alert(1)>露娜', avatar: '' }],
                users: [],
              },
              bindings: { conversations: { [parsed.payload.conversationId]: { characterId: 'xss-char' } } },
              memorySummary: { pendingReflection: true },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    const { FakeNode, body, fakeDoc, fakeWin, rpcCalls, findButtons } = dom;

    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');

    // Decoys inside agent-response
    const agentResp = new FakeNode('DIV');
    agentResp.setAttribute('data-testid', 'agent-response');
    const chatTabList = new FakeNode('DIV');
    chatTabList.setAttribute('role', 'tablist');
    const decoyFileBtn = new FakeNode('BUTTON');
    decoyFileBtn.setAttribute('role', 'tab');
    decoyFileBtn.setAttribute('data-uri', 'file:///workspace/agy-soul/docs/PLAN.md');
    decoyFileBtn.textContent = 'PLAN.md';
    const decoyChatSoulBtn = new FakeNode('BUTTON');
    decoyChatSoulBtn.setAttribute('role', 'tab');
    decoyChatSoulBtn.setAttribute('title', 'Soul Studio');
    decoyChatSoulBtn.textContent = 'Soul Studio';
    chatTabList.appendChild(decoyFileBtn);
    chatTabList.appendChild(decoyChatSoulBtn);
    agentResp.appendChild(chatTabList);
    convView.appendChild(agentResp);

    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    const mainFooterLeft = new FakeNode('DIV');
    mainFooter.appendChild(mainFooterLeft);
    convView.appendChild(mainFooter);
    body.appendChild(convView);

    // Aux Pane tablist with both a file:// decoy AND a real already-open Soul Studio tab (Tier 1)
    const auxTabList = new FakeNode('DIV');
    auxTabList.setAttribute('role', 'tablist');
    const auxFileTab = new FakeNode('BUTTON');
    auxFileTab.setAttribute('role', 'tab');
    auxFileTab.setAttribute('data-uri', 'file:///workspace/agy-soul/README.md');
    auxFileTab.textContent = 'README.md';
    const auxSoulTab = new FakeNode('BUTTON');
    auxSoulTab.setAttribute('role', 'tab');
    auxSoulTab.setAttribute('data-sidecar-id', 'agy-soul/soul_studio');
    auxSoulTab.textContent = 'Soul Studio';
    auxTabList.appendChild(auxFileTab);
    auxTabList.appendChild(auxSoulTab);
    body.appendChild(auxTabList);

    // Side-panel composer (must be IGNORED!)
    const sidePanel = new FakeNode('DIV');
    sidePanel.setAttribute('data-side-panel-composer', '1');
    const sideFooter = new FakeNode('DIV');
    sideFooter.className = 'agy-composer-footer';
    sideFooter.appendChild(new FakeNode('DIV'));
    sidePanel.appendChild(sideFooter);
    body.appendChild(sidePanel);

    dom.runScript();
    await new Promise((r) => setTimeout(r, 30));

    const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
    assert.ok(pillHost, 'Expected #agy-soul-pill-host mounted in main footer');
    assert.equal(pillHost.parentNode, mainFooterLeft);
    assert.equal(sideFooter.children[0].children.length, 0, 'Side-panel composer must NOT get a pill');
    assert.equal(pillHost.getAttribute('translate'), 'no');
    assert.equal(pillHost.getAttribute('data-no-translate'), 'true');
    assert.equal(pillHost.getAttribute('data-ag-no-i18n'), '1');

    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].body.action, 'state.resolve');
    assert.equal(rpcCalls[0].body.payload.conversationId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    assert.equal(rpcCalls[0].headers['X-Soul-Token'], 'r'.repeat(64));

    const btn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
    assert.ok(btn);
    assert.ok(btn.textContent.includes('<img onerror=alert(1)>露娜'));
    assert.doesNotMatch(btn.textContent, /Imm|Cmp/);
    assert.ok(btn.children.some((c) => c.className === 'pill-dot'));

    // Click pill -> opens popover -> click "⚙ Side Panel" -> Tier 1 clicks already-open Aux Soul Studio tab
    btn.click();
    const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
    assert.ok(popHost && popHost.shadowRoot);
    const popButtons = findButtons(popHost.shadowRoot);
    assert.ok(popButtons.every((b) => !/Immersive|Companion/.test(b.textContent)));
    const editBtn = popButtons.find((b) => b.textContent.includes('Edit Card'));
    const addBtn = popButtons.find((b) => b.textContent.includes('New Card'));
    const openStudioBtn = popButtons.find((b) => b.textContent.includes('Side Panel'));
    assert.ok(editBtn, 'Expected ✏️ Edit Card jump button');
    assert.ok(addBtn, 'Expected ＋ New Card jump button');
    assert.ok(openStudioBtn, 'Expected ⚙ Side Panel jump button');
    openStudioBtn.click();
    await new Promise((r) => setTimeout(r, 40));

    assert.ok(rpcCalls.some((c) => c.body.action === 'studio.intent' && c.body.payload.tab === 'stage'));
    assert.equal(decoyFileBtn.clicked, 0, 'Must NEVER click file:// link button inside agent-response');
    assert.equal(decoyChatSoulBtn.clicked, 0, 'Must NEVER click chat "Soul Studio" button inside agent-response');
    assert.equal(auxFileTab.clicked, 0, 'Must NEVER click file:// Aux tab mentioning agy-soul');
    assert.equal(auxSoulTab.clicked, 1, 'Tier 1 must focus already-open Aux Pane Soul Studio tab');

    // Clean teardown
    fakeWin.__AGY_SOUL_PILL_CLEANUP__();
    assert.equal(fakeDoc.getElementById('agy-soul-pill-host'), null);
    assert.equal(fakeDoc.getElementById('agy-soul-pill-popover-host'), null);
    assert.equal(dom.getEventSource().closed, true);
    assert.equal(fakeWin.__AGY_SOUL_PILL_CLEANUP__, undefined);
  });

  it('operates in new-chat draft mode when conversationId is empty and auto-claims on "" -> newConvId', async (t) => {
    let pendingDraft = null;
    let receivedClaim = false;
    const dom = createSyntheticHubDom({
      pathname: '/',
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve' && !receivedClaim) {
          const cid = parsed.payload.conversationId || '';
          const isDraft = !cid && Boolean(pendingDraft);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              stateRevision: 1,
              conversationId: cid,
              workspacePath: '/tmp/ws-new',
              pendingDraft,
              isDraft,
              resolved: {
                active: Boolean(pendingDraft?.characterId),
                paused: false,
                source: isDraft ? 'draft' : 'none',
                characterId: pendingDraft?.characterId || null,
                userId: pendingDraft?.userId || null,
                character: pendingDraft?.characterId ? { id: pendingDraft.characterId, name: '露娜', avatar: '' } : null,
                user: null,
              },
              favorites: [{ id: 'fav_1', label: '露娜组合', characterId: 'luna', userId: null }],
              cards: {
                characters: [{ id: 'luna', name: '露娜', avatar: '' }],
                users: [],
              },
              bindings: { global: {}, workspaces: {}, conversations: {}, pendingDraft },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        if (parsed.action === 'draft.set') {
          pendingDraft = {
            token: 'draft_abc123',
            workspacePath: parsed.payload.workspacePath || '/tmp/ws-new',
            ...(pendingDraft || {}),
            ...(parsed.payload.patch || {}),
          };
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              stateRevision: 2,
              conversationId: '',
              workspacePath: '/tmp/ws-new',
              pendingDraft,
              isDraft: true,
              resolved: {
                active: Boolean(pendingDraft.characterId),
                paused: false,
                source: 'draft',
                characterId: pendingDraft.characterId || null,
                userId: null,
                character: pendingDraft.characterId ? { id: pendingDraft.characterId, name: '露娜', avatar: '' } : null,
                user: null,
              },
              favorites: [{ id: 'fav_1', label: '露娜组合', characterId: 'luna', userId: null }],
              cards: { characters: [{ id: 'luna', name: '露娜', avatar: '' }], users: [] },
              bindings: { global: {}, workspaces: {}, conversations: {}, pendingDraft },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        if (parsed.action === 'favorites.apply') {
          pendingDraft = {
            token: 'draft_fav456',
            workspacePath: parsed.payload.workspacePath || '/tmp/ws-new',
            characterId: 'luna',
            userId: null,
          };
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              stateRevision: 3,
              conversationId: '',
              workspacePath: '/tmp/ws-new',
              pendingDraft,
              isDraft: true,
              resolved: {
                active: true,
                paused: false,
                source: 'draft',
                characterId: 'luna',
                userId: null,
                character: { id: 'luna', name: '露娜', avatar: '' },
                user: null,
              },
              favorites: [{ id: 'fav_1', label: '露娜组合', characterId: 'luna', userId: null }],
              cards: { characters: [{ id: 'luna', name: '露娜', avatar: '' }], users: [] },
              bindings: { global: {}, workspaces: {}, conversations: {}, pendingDraft },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        if (parsed.action === 'draft.claim') {
          receivedClaim = true;
          return { ok: true, status: 200, json: async () => ({
            ok: true, claimed: false, pendingDraft, conversationId: parsed.payload.conversationId,
            resolved: { active: false }, deliveryStatus: { state: 'inactive' },
          }) };
        }
        if (parsed.action === 'state.resolve' && receivedClaim) {
          receivedClaim = false;
          const claimedConv = parsed.payload.conversationId;
          const prev = pendingDraft;
          pendingDraft = null;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              claimed: true,
              stateRevision: 4,
              conversationId: claimedConv,
              workspacePath: '/tmp/ws-new',
              pendingDraft: null,
              isDraft: false,
              resolved: {
                active: true,
                paused: false,
                source: 'conversation',
                characterId: prev?.characterId || 'luna',
                userId: null,
                character: { id: 'luna', name: '露娜', avatar: '' },
                user: null,
              },
              favorites: [],
              cards: { characters: [{ id: 'luna', name: '露娜', avatar: '' }], users: [] },
              bindings: { global: {}, workspaces: {}, conversations: { [claimedConv]: { characterId: 'luna' } }, pendingDraft: null },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    const { FakeNode, body, fakeDoc, fakeWin, rpcCalls, findButtons } = dom;

    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    mainFooter.appendChild(new FakeNode('DIV'));
    convView.appendChild(mainFooter);
    body.appendChild(convView);

    // Expose route popstate listener so we can simulate '' -> newConvId transition
    t.after(() => fakeWin.__AGY_SOUL_PILL_CLEANUP__?.());
    const winListeners = new Map();
    fakeWin.addEventListener = (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    };

    const timers = new Map();
    fakeWin.setInterval = (fn, ms) => { timers.set(ms, fn); return ms; };
    fakeWin.clearInterval = id => timers.delete(id);
    dom.runScript();
    await new Promise((r) => setTimeout(r, 30));

    const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
    const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
    pillBtn.click();
    await new Promise((r) => setTimeout(r, 30));

    const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
    assert.ok(popHost.shadowRoot.textContent.includes('New Chat Draft · This chat only'));
    const popBtns = findButtons(popHost.shadowRoot);
    const pauseBtn = popBtns.find((b) => b.textContent.includes('Pause'));
    const reanchorBtn = popBtns.find((b) => b.textContent.includes('Re-anchor'));
    assert.equal(pauseBtn.disabled, true, 'Pause must be disabled before conversationId exists');
    assert.equal(reanchorBtn.disabled, true, 'Reanchor must be disabled before conversationId exists');
    const inhBtn = popBtns.find((b) => b.textContent.includes('Inherit'));
    assert.ok(inhBtn && inhBtn.className.includes('is-selected'), 'Inherit chip should be selected by default in draft mode');

    // Click character chip -> must call draft.set (NEVER binding.set with global/workspace)
    const lunaBtn = popBtns.find((b) => b.textContent.includes('露娜') && !b.textContent.includes('组合'));
    assert.ok(lunaBtn);
    lunaBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(rpcCalls.some((c) => c.body.action === 'draft.set' && c.body.payload.patch?.characterId === 'luna'));
    assert.equal(
      rpcCalls.some((c) => c.body.action === 'binding.set' && (c.body.payload.scope === 'global' || c.body.payload.scope === 'workspace')),
      false,
      'Pill must NEVER send binding.set for global or workspace scope',
    );

    // Click favorite chip -> must call favorites.apply with scope: 'draft'
    const popBtns2 = findButtons(popHost.shadowRoot);
    const favBtn = popBtns2.find((b) => b.textContent.includes('露娜组合'));
    assert.ok(favBtn);
    favBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(rpcCalls.some((c) => c.body.action === 'favorites.apply' && c.body.payload.scope === 'draft'));

    // Simulate user sending message #1 -> same composer pane gets data-cascade-id + URL changes '' -> newConvId
    const newConvId = '33333333-4444-5555-6666-777777777777';
    convView.setAttribute('data-cascade-id', newConvId);
    fakeWin.location.pathname = `/c/${newConvId}`;
    for (const fn of winListeners.get('popstate') || []) fn();
    await new Promise((r) => setTimeout(r, 180));

    const claimCall = rpcCalls.find((c) => c.body.action === 'draft.claim');
    assert.ok(claimCall, 'Expected automatic draft.claim RPC on "" -> newConvId transition');
    assert.equal(claimCall.body.payload.conversationId, newConvId);
    assert.equal(claimCall.body.payload.expectedToken, 'draft_fav456');
    assert.equal(claimCall.body.payload.waitForHook, true);
    assert.equal(claimCall.body.payload.workspacePath, undefined);
    assert.equal(pendingDraft.token, 'draft_fav456');
    // The sidecar promotes the hook's claim on the next bounded status poll.
    assert.ok(timers.has(2500));
    timers.get(2500)();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(timers.has(2500), false);
    assert.ok(pillBtn.textContent.includes('露娜'));

    // A blank pane can also transition back to an existing chat without sending.
    pendingDraft = { token: 'another-draft', workspacePath: '/tmp/ws-new', characterId: 'luna' };
    convView.setAttribute('data-cascade-id', '');
    fakeWin.location.pathname = '/';
    for (const fn of winListeners.get('popstate') || []) fn();
    await new Promise((r) => setTimeout(r, 180));
    convView.setAttribute('data-cascade-id', newConvId);
    fakeWin.location.pathname = `/c/${newConvId}`;
    for (const fn of winListeners.get('popstate') || []) fn();
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(rpcCalls.filter((c) => c.body.action === 'draft.claim').length, 1);
    assert.equal(pendingDraft?.token, 'another-draft');

    fakeWin.__AGY_SOUL_PILL_CLEANUP__();
  });

  it('activates Soul Studio via Tier 2A (Antigravity 2.37.0 ··· -> Plugins -> Soul Studio) while ignoring overview-panel & chat decoys', async () => {
    const dom = createSyntheticHubDom({
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              conversationId: parsed.payload.conversationId,
              workspacePath: '',
              resolved: { active: false, paused: false, source: 'none', characterId: null, userId: null, character: null, user: null },
              favorites: [],
              cards: { characters: [], users: [] },
              bindings: { conversations: {} },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    const { FakeNode, body, fakeDoc, fakeWin, findButtons } = dom;

    const splitPane = new FakeNode('DIV');
    splitPane.setAttribute('data-testid', 'aux-pane-split');
    const pane = new FakeNode('DIV');
    pane.setAttribute('data-pane-id', 'pane-1');

    // Verified 2.37.0 header toolbar with button[data-testid="titlebar-more-actions"]
    const toolbar = new FakeNode('DIV');
    toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
    const moreBtn = new FakeNode('BUTTON');
    moreBtn.setAttribute('data-testid', 'titlebar-more-actions');
    moreBtn.setAttribute('aria-label', 'More actions');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.setAttribute('aria-expanded', 'false');
    toolbar.appendChild(moreBtn);
    pane.appendChild(toolbar);

    // Floating overview-panel decoy containing "Plugins" & "Soul Studio" text (must NEVER be clicked!)
    const overviewPanel = new FakeNode('DIV');
    overviewPanel.setAttribute('data-testid', 'overview-panel');
    const overviewPluginsDecoy = new FakeNode('BUTTON');
    overviewPluginsDecoy.setAttribute('role', 'menuitem');
    overviewPluginsDecoy.textContent = 'Plugins';
    const overviewSoulDecoy = new FakeNode('BUTTON');
    overviewSoulDecoy.setAttribute('role', 'menuitem');
    overviewSoulDecoy.textContent = 'Soul Studio';
    overviewPanel.appendChild(overviewPluginsDecoy);
    overviewPanel.appendChild(overviewSoulDecoy);
    splitPane.appendChild(overviewPanel);

    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    mainFooter.appendChild(new FakeNode('DIV'));
    convView.appendChild(mainFooter);
    pane.appendChild(convView);
    splitPane.appendChild(pane);
    body.appendChild(splitPane);

    // Wire 2.37.0 Base UI menu cascade: clicking ··· mounts menu -> hovering/clicking Plugins mounts submenu -> Soul Studio
    let pluginsMenuItem = null;
    let soulStudioMenuItem = null;
    moreBtn.addEventListener('click', () => {
      moreBtn.setAttribute('aria-expanded', 'true');
      setTimeout(() => {
        const menuPortal = new FakeNode('DIV');
        menuPortal.setAttribute('role', 'menu');
        pluginsMenuItem = new FakeNode('DIV');
        pluginsMenuItem.setAttribute('role', 'menuitem');
        pluginsMenuItem.setAttribute('aria-haspopup', 'menu');
        pluginsMenuItem.textContent = 'Plugins ›';
        pluginsMenuItem.addEventListener('click', () => {
          setTimeout(() => {
            const subMenu = new FakeNode('DIV');
            subMenu.setAttribute('role', 'menu');
            soulStudioMenuItem = new FakeNode('DIV');
            soulStudioMenuItem.setAttribute('role', 'menuitem');
            soulStudioMenuItem.textContent = 'Soul Studio';
            subMenu.appendChild(soulStudioMenuItem);
            body.appendChild(subMenu);
          }, 15);
        });
        menuPortal.appendChild(pluginsMenuItem);
        body.appendChild(menuPortal);
      }, 15);
    });

    dom.runScript();
    await new Promise((r) => setTimeout(r, 30));

    const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
    const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
    pillBtn.click();
    const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
    const openBtn = findButtons(popHost.shadowRoot).find((b) => b.textContent.includes('Side Panel'));
    openBtn.click();

    await new Promise((r) => setTimeout(r, 160));

    assert.equal(moreBtn.clicked, 1, 'Tier 2A must click 2.37.0 titlebar-more-actions button');
    assert.ok(pluginsMenuItem && pluginsMenuItem.clicked === 1, 'Tier 2A must expand Plugins submenu');
    assert.ok(soulStudioMenuItem && soulStudioMenuItem.clicked === 1, 'Tier 2A must click Soul Studio menuitem');
    assert.equal(overviewPluginsDecoy.clicked, 0, 'Must NEVER click Plugins inside overview-panel');
    assert.equal(overviewSoulDecoy.clicked, 0, 'Must NEVER click Soul Studio inside overview-panel');
    assert.equal(popHost.style.display, 'none', 'Popover should close after successful Tier 2A activation');

    fakeWin.__AGY_SOUL_PILL_CLEANUP__();
  });

  it('falls back to Tier 2B (Antigravity 2.36.0 + -> Soul Studio) when 2.37.0 More button is absent', async () => {
    const dom = createSyntheticHubDom({
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              conversationId: parsed.payload.conversationId,
              workspacePath: '',
              resolved: { active: false, paused: false, source: 'none', characterId: null, userId: null, character: null, user: null },
              favorites: [],
              cards: { characters: [], users: [] },
              bindings: { conversations: {} },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    const { FakeNode, body, fakeDoc, fakeWin, findButtons } = dom;

    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    mainFooter.appendChild(new FakeNode('DIV'));
    convView.appendChild(mainFooter);
    body.appendChild(convView);

    // 2.36.0 Aux Pane + (Add panel) button
    const addPanelBtn = new FakeNode('BUTTON');
    addPanelBtn.setAttribute('data-testid', 'aux-pane-add-button');
    addPanelBtn.setAttribute('aria-label', 'Add panel');
    body.appendChild(addPanelBtn);

    let soulMenuItem = null;
    addPanelBtn.addEventListener('click', () => {
      setTimeout(() => {
        const menu = new FakeNode('DIV');
        menu.setAttribute('role', 'menu');
        soulMenuItem = new FakeNode('BUTTON');
        soulMenuItem.setAttribute('role', 'menuitem');
        soulMenuItem.textContent = 'Soul Studio';
        menu.appendChild(soulMenuItem);
        body.appendChild(menu);
      }, 15);
    });

    dom.runScript();
    await new Promise((r) => setTimeout(r, 30));

    const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
    const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
    pillBtn.click();
    const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
    const openBtn = findButtons(popHost.shadowRoot).find((b) => b.textContent.includes('Side Panel'));
    openBtn.click();

    await new Promise((r) => setTimeout(r, 140));

    assert.equal(addPanelBtn.clicked, 1, 'Tier 2B must click 2.36.0 Add panel (+) button');
    assert.ok(soulMenuItem && soulMenuItem.clicked === 1, 'Tier 2B must click Soul Studio menuitem');
    assert.equal(popHost.style.display, 'none', 'Popover should close after successful Tier 2B activation');

    fakeWin.__AGY_SOUL_PILL_CLEANUP__();
  });

  it('dismisses unmatched open menu with Escape and falls back to Tier 3 Fail-Open hint', async () => {
    const dom = createSyntheticHubDom({
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              conversationId: parsed.payload.conversationId,
              workspacePath: '',
              resolved: { active: false, paused: false, source: 'none', characterId: null, userId: null, character: null, user: null },
              favorites: [],
              cards: { characters: [], users: [] },
              bindings: { conversations: {} },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    const { FakeNode, body, fakeDoc, fakeWin, findButtons } = dom;

    const toolbar = new FakeNode('DIV');
    toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
    const moreBtn = new FakeNode('BUTTON');
    moreBtn.setAttribute('data-testid', 'titlebar-more-actions');
    moreBtn.setAttribute('aria-label', 'More actions');
    toolbar.appendChild(moreBtn);
    body.appendChild(toolbar);

    // Clicking ··· opens a menu that has NO Plugins and NO Soul Studio item
    moreBtn.addEventListener('click', () => {
      const menu = new FakeNode('DIV');
      menu.setAttribute('role', 'menu');
      const otherItem = new FakeNode('DIV');
      otherItem.setAttribute('role', 'menuitem');
      otherItem.textContent = 'Rename conversation';
      menu.appendChild(otherItem);
      body.appendChild(menu);
    });

    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    mainFooter.appendChild(new FakeNode('DIV'));
    convView.appendChild(mainFooter);
    body.appendChild(convView);

    dom.runScript();
    await new Promise((r) => setTimeout(r, 30));

    const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
    const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
    pillBtn.click();
    const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
    const openBtn = findButtons(popHost.shadowRoot).find((b) => b.textContent.includes('Side Panel'));
    openBtn.click();

    await new Promise((r) => setTimeout(r, 620));

    assert.equal(moreBtn.clicked, 1);
    assert.ok(dom.getEscapeCount() >= 1, 'Must dispatch Escape to dismiss unmatched intermediate menu');
    assert.ok(
      popHost.shadowRoot.textContent.includes('Ready: click ··· → Plugins → Soul Studio at top-right (or + on 2.36) to open'),
      'Tier 3 must show clear Fail-Open hint inside popover',
    );

    fakeWin.__AGY_SOUL_PILL_CLEANUP__();
  });

  it('renders complete English i18n labels, draft copy, scope note, and Tier 3 hint when language is "en" (or omitted)', async () => {
    const dom = createSyntheticHubDom({
      pathname: '/',
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              // language intentionally omitted to verify default 'en' fallback
              conversationId: '',
              workspacePath: '',
              pendingDraft: null,
              isDraft: false,
              resolved: {
                active: false,
                paused: false,
                source: 'none',
                characterId: null,
                userId: null,
                character: null,
                user: null,
              },
              favorites: [],
              cards: { characters: [{ id: 'luna', name: 'Luna', avatar: '' }], users: [] },
              bindings: { global: {}, workspaces: {}, conversations: {}, pendingDraft: null },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    const { FakeNode, body, fakeDoc, fakeWin, findButtons } = dom;

    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    mainFooter.appendChild(new FakeNode('DIV'));
    convView.appendChild(mainFooter);
    body.appendChild(convView);

    dom.runScript();
    try {
      await new Promise((r) => setTimeout(r, 30));

      const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
      const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
      assert.ok(pillBtn.textContent.includes('Vanilla'));
      pillBtn.click();
      await new Promise((r) => setTimeout(r, 30));

      const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
      const langToggle = findButtons(popHost.shadowRoot).find(
        (b) => b.getAttribute('data-testid') === 'pill-lang-toggle',
      );
      assert.ok(langToggle, 'Popover header must render compact EN/中/日 toggle button');
      assert.equal(langToggle.textContent, 'EN/中/日');
      assert.equal(langToggle.getAttribute('data-lang'), 'en');

      const text = popHost.shadowRoot.textContent;
      assert.ok(text.includes('New Chat Draft · This chat only'));
      assert.ok(text.includes('Edit workspace & global defaults in the side panel'));
      assert.ok(text.includes('Inherit'));
      assert.ok(text.includes('Side Panel'));
      // Strip ONLY the intentional EN/中/日 toggle button label before checking zero CJK/Kana leakage
      const textWithoutToggle = text.replace(/EN\/中\/日/g, '');
      assert.equal(
        /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(textWithoutToggle),
        false,
        'English mode popover must contain zero CJK/Kana strings',
      );

      const openBtn = findButtons(popHost.shadowRoot).find((b) => b.textContent.includes('Side Panel'));
      assert.ok(openBtn);
      openBtn.click();
      await new Promise((r) => setTimeout(r, 40));
      assert.ok(
        popHost.shadowRoot.textContent.includes('Ready: click ··· → Plugins → Soul Studio at top-right (or + on 2.36) to open'),
        'English Tier 3 hint should render cleanly',
      );
      assert.equal(
        /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(popHost.shadowRoot.textContent.replace(/EN\/中\/日/g, '')),
        false,
      );
    } finally {
      fakeWin.__AGY_SOUL_PILL_CLEANUP__?.();
    }
  });

  it('defaults bridge language to "en", enforces safe trilingual settings.setLanguage RPC + SSE without touching bindings, and cycles Pill EN/中/日 live', async () => {
    const controller = createStudioController({ dataDir: tmpDir });
    let capturedExpr = '';
    const bridge = createPillBridge({
      controller,
      enabled: true,
      cdpDeps: {
        discoverCdpPort: async () => 36139,
        discoverHubPorts: () => new Set([44444]),
        listTargets: async () => [
          {
            id: 'hub-lang',
            type: 'page',
            url: 'https://127.0.0.1:44444/',
            webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/hub-lang',
          },
        ],
        evaluateTarget: async (_wsUrl, expr) => {
          if (expr.includes('pill.js')) capturedExpr = expr;
          return true;
        },
        reattachIntervalMs: 60_000,
      },
    });
    activeBridges.push(bridge);

    const st = await bridge.start();
    const bridgePort = Number(new URL(st.bridgeUrl).port);
    const hubOrigin = 'https://127.0.0.1:44444';
    const capToken = extractBridgeTokensFromLoader(capturedExpr);
    const pillRes = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/pill.js`,
      headers: { Origin: hubOrigin },
    });
    const rpcToken = extractRpcTokenFromPillScript(pillRes.text);
    const rpcCall = (action, payload = {}) =>
      rawHttpRequest({
        port: bridgePort,
        method: 'POST',
        path: `/host/${capToken}/rpc`,
        headers: { Origin: hubOrigin, 'Content-Type': 'application/json', 'X-Soul-Token': rpcToken },
        body: JSON.stringify({ action, payload }),
      });

    const sse = await openSseClient({ port: bridgePort, path: `/host/${capToken}/events`, origin: hubOrigin });

    try {
      const initialBindings = readBindings({ dataDir: tmpDir });

      // 1. Default language is 'en'
      const initialState = await rpcCall('state.resolve', { conversationId: '' });
      assert.equal(initialState.status, 200);
      assert.equal(initialState.json.language, 'en');

      // 2. Rejects empty/missing language
      const badLang = await rpcCall('settings.setLanguage', { language: '' });
      assert.equal(badLang.status, 400);
      assert.equal(badLang.json.code, 'INVALID_LANGUAGE');

      // 3. settings.setLanguage normalizes 'zh_TW' -> 'zh-CN', persists ONLY language, broadcasts SSE, never touches bindings
      const sseZhPromise = sse.waitForEvent(
        (e) => e.type === 'state-changed' && e.action === 'settings.setLanguage' && e.language === 'zh-CN',
      );
      const setZhRes = await rpcCall('settings.setLanguage', { language: 'zh_TW', conversationId: '' });
      assert.equal(setZhRes.status, 200);
      assert.equal(setZhRes.json.language, 'zh-CN');
      await sseZhPromise;
      assert.equal(readSettings({ dataDir: tmpDir }).language, 'zh-CN');
      assert.deepEqual(readBindings({ dataDir: tmpDir }), initialBindings);

      // 4. Switch to 'ja' (normalizing 'ja_JP' -> 'ja')
      const sseJaPromise = sse.waitForEvent(
        (e) => e.type === 'state-changed' && e.action === 'settings.setLanguage' && e.language === 'ja',
      );
      const setJaRes = await rpcCall('settings.setLanguage', { language: 'ja_JP', conversationId: '' });
      assert.equal(setJaRes.status, 200);
      assert.equal(setJaRes.json.language, 'ja');
      await sseJaPromise;
      assert.equal(readSettings({ dataDir: tmpDir }).language, 'ja');
      assert.deepEqual(readBindings({ dataDir: tmpDir }), initialBindings);

      // 5. Switch back to 'en'
      const sseEnPromise = sse.waitForEvent(
        (e) => e.type === 'state-changed' && e.action === 'settings.setLanguage' && e.language === 'en',
      );
      const setEnRes = await rpcCall('settings.setLanguage', { language: 'en', conversationId: '' });
      assert.equal(setEnRes.status, 200);
      assert.equal(setEnRes.json.language, 'en');
      await sseEnPromise;
      assert.equal(readSettings({ dataDir: tmpDir }).language, 'en');
      assert.deepEqual(readBindings({ dataDir: tmpDir }), initialBindings);

      // 6. Synthetic DOM Pill clicks compact EN/中/日 toggle -> calls settings.setLanguage -> re-renders trilingual UI live
      let currentLang = 'en';
      const buildMockSnap = (lang) => ({
        ok: true,
        language: lang,
        conversationId: '',
        workspacePath: '',
        pendingDraft: null,
        isDraft: false,
        resolved: {
          active: false,
          paused: false,
          source: 'none',
          characterId: null,
          userId: null,
          character: null,
          user: null,
        },
        favorites: [],
        cards: { characters: [{ id: 'luna', name: 'Luna', avatar: '' }], users: [] },
        bindings: { global: {}, workspaces: {}, conversations: {}, pendingDraft: null },
        memorySummary: { pendingReflection: false },
      });

      const dom = createSyntheticHubDom({
        pathname: '/',
        fetchHandler: async (parsed) => {
          if (parsed.action === 'state.resolve') {
            return { ok: true, status: 200, json: async () => buildMockSnap(currentLang) };
          }
          if (parsed.action === 'settings.setLanguage') {
            const raw = String(parsed.payload.language || '').toLowerCase();
            currentLang = raw.startsWith('ja') || raw === 'jp' ? 'ja' : raw.startsWith('zh') ? 'zh-CN' : 'en';
            return { ok: true, status: 200, json: async () => buildMockSnap(currentLang) };
          }
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        },
      });

      const { FakeNode, body, fakeDoc, fakeWin, rpcCalls, findButtons } = dom;
      const convView = new FakeNode('DIV');
      convView.setAttribute('data-testid', 'conversation-view');
      const mainFooter = new FakeNode('DIV');
      mainFooter.className = 'agy-composer-footer';
      mainFooter.appendChild(new FakeNode('DIV'));
      convView.appendChild(mainFooter);
      body.appendChild(convView);

      dom.runScript();
      try {
        await new Promise((r) => setTimeout(r, 30));
        const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
        const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
        assert.ok(pillBtn.textContent.includes('Vanilla'));

        pillBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
        let langBtn = findButtons(popHost.shadowRoot).find((b) => b.getAttribute('data-testid') === 'pill-lang-toggle');
        assert.ok(langBtn);
        assert.equal(langBtn.getAttribute('data-lang'), 'en');

        // Click #1: en -> zh-CN
        langBtn.click();
        await new Promise((r) => setTimeout(r, 40));
        assert.ok(rpcCalls.some((c) => c.body.action === 'settings.setLanguage' && c.body.payload.language === 'zh-CN'));
        assert.ok(pillBtn.textContent.includes('原版'));
        assert.ok(popHost.shadowRoot.textContent.includes('半屏面板'));
        assert.ok(popHost.shadowRoot.textContent.includes('角色卡'));
        langBtn = findButtons(popHost.shadowRoot).find((b) => b.getAttribute('data-testid') === 'pill-lang-toggle');
        assert.equal(langBtn.getAttribute('data-lang'), 'zh-CN');
        assert.equal(pillBtn.getAttribute('lang'), 'zh-CN');
        assert.equal(popHost.shadowRoot.querySelector('.pop-root').getAttribute('lang'), 'zh-CN');

        // Click #2: zh-CN -> ja
        langBtn.click();
        await new Promise((r) => setTimeout(r, 40));
        assert.ok(rpcCalls.some((c) => c.body.action === 'settings.setLanguage' && c.body.payload.language === 'ja'));
        assert.ok(pillBtn.textContent.includes('標準'));
        assert.ok(popHost.shadowRoot.textContent.includes('サイドパネル'));
        assert.ok(popHost.shadowRoot.textContent.includes('キャラクター'));
        langBtn = findButtons(popHost.shadowRoot).find((b) => b.getAttribute('data-testid') === 'pill-lang-toggle');
        assert.equal(langBtn.getAttribute('data-lang'), 'ja');
        assert.equal(pillBtn.getAttribute('lang'), 'ja');
        assert.equal(popHost.shadowRoot.querySelector('.pop-root').getAttribute('lang'), 'ja');

        // Click #3: ja -> en
        langBtn.click();
        await new Promise((r) => setTimeout(r, 40));
        assert.ok(rpcCalls.some((c) => c.body.action === 'settings.setLanguage' && c.body.payload.language === 'en'));
        assert.ok(pillBtn.textContent.includes('Vanilla'));
        assert.ok(popHost.shadowRoot.textContent.includes('Side Panel'));
        assert.equal(
          /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(popHost.shadowRoot.textContent.replace(/EN\/中\/日/g, '')),
          false,
        );
      } finally {
        fakeWin.__AGY_SOUL_PILL_CLEANUP__?.();
      }
    } finally {
      sse.close();
      await bridge.stop();
    }
  });

  it('matches both scoped pluginName and default agy-soul sidecar elements in buildHostPillScript', () => {
    const script = buildHostPillScript({
      bridgeOrigin: 'http://127.0.0.1:45555',
      capToken: 'c'.repeat(64),
      rpcToken: 'r'.repeat(64),
      pluginName: 'sparkbubble--agy-soul',
    });
    assert.doesNotThrow(() => new vm.Script(script));
    assert.ok(script.includes('sparkbubble--agy-soul'));
    assert.ok(script.includes('PLUGIN_PATTERN'));
  });

  it('forwards deliveryStatus in pill state snapshots and renders delivery feedback in buildHostPillScript', () => {
    const compact = buildCompactStateSnapshot({
      stateRevision: 7,
      conversationId: 'conv-pill-delivery',
      deliveryStatus: {
        state: 'pending_inject',
        tone: 'pending',
        shortLabel: 'Pending',
        label: 'Pending · Next message',
        detail: 'Injects on next message',
        stepIndex: -1,
      },
      resolved: { active: true, paused: false, source: 'conversation' },
      cards: { characters: [], users: [] },
      favorites: [],
      bindings: { version: 1, global: {}, workspaces: {}, conversations: {}, favorites: [] },
    });
    assert.deepEqual(compact.deliveryStatus, {
      state: 'pending_inject',
      tone: 'pending',
      shortLabel: 'Pending',
      label: 'Pending · Next message',
      detail: 'Injects on next message',
      stepIndex: -1,
    });

    const script = buildHostPillScript({
      bridgeOrigin: 'http://127.0.0.1:45556',
      capToken: 'c'.repeat(64),
      rpcToken: 'r'.repeat(64),
    });
    assert.doesNotThrow(() => new vm.Script(script));
    assert.ok(script.includes('pill-delivery-dot'));
    assert.ok(script.includes('delivery-pill'));
    assert.ok(script.includes('buildMutationHint'));
    assert.ok(script.includes('hintPendingInject'));
    assert.ok(script.includes('DELIVERY_POLL_INTERVAL_MS'));
    assert.ok(script.includes('reconcileDeliveryPoll'));
    assert.ok(script.includes("action: 'new'"));
    assert.equal(script.includes("action: 'ai-new'"), false);
  });

  it('auto-polls transient pill deliveryStatus when Soul Studio is closed and stops once settled', async () => {
    const convId = '11111111-2222-3333-4444-555555555555';
    let currentDelivery = {
      state: 'pending_inject',
      tone: 'pending',
      shortLabel: 'Pending',
      label: 'Pending · Next message',
      detail: 'Injects on next message',
      stepIndex: -1,
    };

    const dom = createSyntheticHubDom({
      pathname: `/c/${convId}`,
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              language: 'en',
              conversationId: convId,
              workspacePath: '/ws/demo',
              pendingDraft: null,
              isDraft: false,
              deliveryStatus: { ...currentDelivery },
              resolved: {
                active: true,
                paused: false,
                source: 'conversation',
                characterId: 'guide',
                userId: null,
                character: { id: 'guide', name: 'Guide', avatar: '' },
                user: null,
              },
              favorites: [],
              cards: { characters: [{ id: 'guide', name: 'Guide', avatar: '' }], users: [] },
              bindings: { global: {}, workspaces: {}, conversations: {}, pendingDraft: null },
              memorySummary: { pendingReflection: false },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });

    let nextTimerId = 1;
    const intervals = new Map();
    const clearedIds = [];
    dom.fakeWin.setInterval = (fn, ms) => {
      const id = nextTimerId++;
      intervals.set(id, { fn, ms });
      return id;
    };
    dom.fakeWin.clearInterval = (id) => {
      clearedIds.push(id);
      intervals.delete(id);
    };

    const { FakeNode, body, fakeDoc, fakeWin, rpcCalls } = dom;
    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', convId);
    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    mainFooter.appendChild(new FakeNode('DIV'));
    convView.appendChild(mainFooter);
    body.appendChild(convView);

    dom.runScript();
    try {
      await new Promise((r) => setTimeout(r, 30));
      const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
      assert.ok(pillHost);
      const findDeliveryDot = (node) => {
        if (!node) return null;
        if (String(node.className || '').includes('pill-delivery-dot')) return node;
        for (const c of node.children || []) {
          const hit = findDeliveryDot(c);
          if (hit) return hit;
        }
        return null;
      };

      const dotPending = findDeliveryDot(pillHost.shadowRoot);
      assert.ok(dotPending);
      assert.equal(dotPending.getAttribute('data-tone'), 'pending');

      // Bounded 2500ms delivery poll interval must be active while pending_inject
      const pollEntry = Array.from(intervals.entries()).find(([, v]) => v.ms === 2500);
      assert.ok(pollEntry, 'expected 2500ms delivery poll interval to be scheduled');
      const [pollId, pollMeta] = pollEntry;

      // Simulate hook completing & transcript verified -> next poll refreshes pill and stops polling
      currentDelivery = {
        state: 'verified',
        tone: 'ok',
        shortLabel: 'Verified',
        label: 'Injected · Verified',
        detail: 'Confirmed in transcript',
        stepIndex: 1,
      };
      const callsBefore = rpcCalls.length;
      pollMeta.fn();
      await new Promise((r) => setTimeout(r, 30));

      assert.ok(rpcCalls.length > callsBefore, 'expected poll tick to call state.resolve');
      const dotOk = findDeliveryDot(pillHost.shadowRoot);
      assert.ok(dotOk);
      assert.equal(dotOk.getAttribute('data-tone'), 'ok');
      assert.equal(intervals.has(pollId), false, 'delivery poll must stop automatically once settled');
      assert.ok(clearedIds.includes(pollId));
    } finally {
      fakeWin.__AGY_SOUL_PILL_CLEANUP__?.();
      assert.equal(intervals.size, 0, 'cleanup() must clear all intervals');
    }
  });

  it('maintains 100% trilingual PILL_I18N parity across en/zh-CN/ja with zero CJK/Kana in en and update styles in pill script', () => {
    const langs = ['en', 'zh-CN', 'ja'];
    assert.deepEqual(Object.keys(PILL_I18N).sort(), [...langs].sort());

    const enKeys = Object.keys(PILL_I18N.en).sort();
    const zhKeys = Object.keys(PILL_I18N['zh-CN']).sort();
    const jaKeys = Object.keys(PILL_I18N.ja).sort();
    assert.deepEqual(zhKeys, enKeys, 'zh-CN dictionary must match en keys exactly');
    assert.deepEqual(jaKeys, enKeys, 'ja dictionary must match en keys exactly');

    const requiredUpdateKeys = [
      'update.ariaLabel',
      'update.badgeTooltip',
      'update.title',
      'update.titleSimple',
      'update.multiVersion',
      'update.breakingTag',
      'update.fallbackSummary',
      'update.apply',
      'update.applying',
      'update.applied',
      'update.viewDetails',
      'update.dismiss',
      'update.devRepoHint',
      'update.failed',
    ];
    for (const k of requiredUpdateKeys) {
      assert.ok(enKeys.includes(k), `Expected update key "${k}" in PILL_I18N`);
    }

    const extractPlaceholders = (str) =>
      Array.from(String(str).matchAll(/\{([A-Za-z0-9_]+)\}/g), (m) => m[1]).sort();

    for (const key of enKeys) {
      for (const lang of langs) {
        const val = PILL_I18N[lang][key];
        assert.equal(typeof val, 'string', `${lang}.${key} must be a string`);
        assert.ok(val.trim().length > 0, `${lang}.${key} must be non-empty`);
      }
      // Strict zero CJK / Kana / fullwidth check in English dictionary
      assert.equal(
        /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(PILL_I18N.en[key]),
        false,
        `PILL_I18N.en["${key}"] must contain zero CJK/Kana characters (got: ${PILL_I18N.en[key]})`,
      );
      // Placeholder parity across all 3 languages
      const enPh = extractPlaceholders(PILL_I18N.en[key]);
      assert.deepEqual(extractPlaceholders(PILL_I18N['zh-CN'][key]), enPh, `zh-CN.${key} placeholders must match en`);
      assert.deepEqual(extractPlaceholders(PILL_I18N.ja[key]), enPh, `ja.${key} placeholders must match en`);
    }

    const script = buildHostPillScript({
      bridgeOrigin: 'http://127.0.0.1:45557',
      capToken: 'c'.repeat(64),
      rpcToken: 'r'.repeat(64),
    });
    assert.doesNotThrow(() => new vm.Script(script));
    assert.ok(script.includes('pill-update-dot'), 'Pill script must define edge update indicator dot');
    assert.ok(script.includes('agySoulUpdatePulse'), 'Pill script must define gentle pulse animation for update dot');
    assert.ok(script.includes('pop-update-card'), 'Pill script must define popover top update card');
    assert.ok(script.includes("callRpc('update.apply'"), 'Pill script must wire update.apply RPC');
    assert.ok(script.includes("callRpc('update.dismiss'"), 'Pill script must wire update.dismiss RPC');
    assert.ok(script.includes("action: 'open_update'"), 'Pill script must wire studio.intent open_update RPC');
    assert.match(
      script,
      /\.pop-warn\s*\{[^}]*color:\s*var\(--error,\s*#ef4444\)/,
      '.pop-warn must use theme-adaptive high-contrast var(--error, #ef4444) instead of light-unreadable #fca5a5',
    );
    assert.equal(script.includes('#fca5a5'), false, 'Pill script must not hardcode low-contrast #fca5a5');
  });

  it('normalizes ja / ja-JP / jp and renders natural Japanese UI strings across Pill button, tooltip, and Popover update card', async () => {
    const convId = '44444444-5555-6666-7777-888888888888';
    const cases = ['ja', 'ja-JP', 'jp'];

    for (const langTag of cases) {
      const dom = createSyntheticHubDom({
        pathname: `/c/${convId}`,
        fetchHandler: async (parsed) => {
          if (parsed.action === 'state.resolve') {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                ok: true,
                language: langTag,
                conversationId: convId,
                workspacePath: '/ws/ja',
                pendingDraft: null,
                isDraft: false,
                resolved: {
                  active: true,
                  paused: false,
                  source: 'conversation',
                  characterId: 'hana',
                  userId: null,
                  character: { id: 'hana', name: 'ハナ', avatar: '' },
                  user: null,
                },
                favorites: [],
                cards: { characters: [{ id: 'hana', name: 'ハナ', avatar: '' }], users: [] },
                bindings: { global: {}, workspaces: {}, conversations: { [convId]: { characterId: 'hana' } } },
                memorySummary: { pendingReflection: true },
                updateStatus: {
                  currentVersion: '0.3.0',
                  latestVersion: '1.0.0',
                  updateAvailable: true,
                  canAutoUpdate: true,
                  installMode: 'copy',
                  releaseUrl: 'https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.0',
                  dismissedVersion: '',
                  dismissed: false,
                  shouldNotify: true,
                  summary: {
                    currentVersion: '0.3.0',
                    latestVersion: '1.0.0',
                    lang: 'ja',
                    versionsSkipped: 3,
                    isMultiVersion: true,
                    hasBreaking: false,
                    headlineHighlights: [
                      { version: '1.0.0', text: 'Soul Market と日本語 UI を追加', breaking: false },
                      { version: '0.9.0', text: '複数バージョンの更新サマリーに対応', breaking: false },
                    ],
                    groupedDetails: [],
                    source: 'releases.json',
                  },
                },
              }),
            };
          }
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        },
      });

      const { FakeNode, body, fakeDoc, fakeWin } = dom;
      const convView = new FakeNode('DIV');
      convView.setAttribute('data-testid', 'conversation-view');
      convView.setAttribute('data-cascade-id', convId);
      const mainFooter = new FakeNode('DIV');
      mainFooter.className = 'agy-composer-footer';
      mainFooter.appendChild(new FakeNode('DIV'));
      convView.appendChild(mainFooter);
      body.appendChild(convView);

      dom.runScript();
      try {
        await new Promise((r) => setTimeout(r, 30));
        const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
        const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
        assert.ok(pillBtn.textContent.includes('ハナ'));
        assert.doesNotMatch(pillBtn.textContent, /没/);
        assert.doesNotMatch(pillBtn.title, /没入モード|相棒モード/);
        assert.ok(pillBtn.title.includes('適用元：このチャット'));
        assert.ok(pillBtn.title.includes('新バージョン v1.0.0 あり'));

        pillBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
        const popText = popHost.shadowRoot.textContent;
        assert.ok(popText.includes('新バージョン v0.3.0 → v1.0.0'));
        assert.ok(popText.includes('(3 バージョン)'));
        assert.ok(popText.includes('今すぐ更新'));
        assert.ok(popText.includes('詳細を見る'));
        assert.ok(popText.includes('サイドパネル'));
        assert.ok(popText.includes('キャラクター'));
        assert.ok(popText.includes('ユーザー'));

        const dismissBtn = popHost.shadowRoot.querySelector('[data-testid="pill-update-dismiss"]');
        assert.ok(dismissBtn);
        assert.equal(dismissBtn.title, 'このバージョンを無視');
      } finally {
        fakeWin.__AGY_SOUL_PILL_CLEANUP__?.();
      }
    }
  });

  it('cycles Pill EN/中/日 language toggle live across en -> zh-CN -> ja -> en and supports saveCard fixture creation', async () => {
    // Verify saveCard-based fixture helper creates explicit character & user cards without auto-seed
    const fixtures = createFixtureCards(tmpDir);
    assert.equal(fixtures.character.id, 'example-character');
    assert.equal(fixtures.user.id, 'example-user');

    let currentLang = 'en';
    const buildSnap = (lang) => ({
      ok: true,
      language: lang,
      conversationId: '',
      workspacePath: '',
      pendingDraft: null,
      isDraft: false,
      resolved: {
        active: false,
        paused: false,
        source: 'none',
        characterId: null,
        userId: null,
        character: null,
        user: null,
      },
      favorites: [],
      cards: { characters: [{ id: 'guide', name: 'Guide', avatar: '' }], users: [] },
      bindings: { global: {}, workspaces: {}, conversations: {}, pendingDraft: null },
      memorySummary: { pendingReflection: false },
    });

    const dom = createSyntheticHubDom({
      pathname: '/',
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return { ok: true, status: 200, json: async () => buildSnap(currentLang) };
        }
        if (parsed.action === 'settings.setLanguage') {
          const raw = String(parsed.payload.language || '').toLowerCase();
          currentLang = raw.startsWith('ja') || raw === 'jp' ? 'ja' : raw.startsWith('zh') ? 'zh-CN' : 'en';
          return { ok: true, status: 200, json: async () => buildSnap(currentLang) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });

    const { FakeNode, body, fakeDoc, fakeWin, rpcCalls, findButtons } = dom;
    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    const mainFooter = new FakeNode('DIV');
    mainFooter.className = 'agy-composer-footer';
    mainFooter.appendChild(new FakeNode('DIV'));
    convView.appendChild(mainFooter);
    body.appendChild(convView);

    dom.runScript();
    try {
      await new Promise((r) => setTimeout(r, 30));
      const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
      const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
      pillBtn.click();
      await new Promise((r) => setTimeout(r, 30));

      const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
      const getLangBtn = () =>
        findButtons(popHost.shadowRoot).find((b) => b.getAttribute('data-testid') === 'pill-lang-toggle');

      assert.equal(getLangBtn().getAttribute('data-lang'), 'en');
      // Cycle en -> zh-CN -> ja -> en
      getLangBtn().click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(getLangBtn().getAttribute('data-lang'), 'zh-CN');
      assert.ok(popHost.shadowRoot.textContent.includes('半屏面板'));

      getLangBtn().click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(getLangBtn().getAttribute('data-lang'), 'ja');
      assert.ok(popHost.shadowRoot.textContent.includes('サイドパネル'));

      getLangBtn().click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(getLangBtn().getAttribute('data-lang'), 'en');
      assert.ok(popHost.shadowRoot.textContent.includes('Side Panel'));
      assert.deepEqual(
        rpcCalls.filter((c) => c.body.action === 'settings.setLanguage').map((c) => c.body.payload.language),
        ['zh-CN', 'ja', 'en'],
      );
    } finally {
      fakeWin.__AGY_SOUL_PILL_CLEANUP__?.();
    }
  });

  it('renders distinct pill edge update indicator alongside reflection dot, escapes XSS in popover update card, and drives update.apply / studio.intent(open_update) / update.dismiss', async () => {
    const convId = '55555555-6666-7777-8888-999999999999';
    const xssPayload = '<img src=x onerror=alert(1)><script>window.__pillXss = 1;</script>Safe highlight';

    const makeUpdateStatus = (overrides = {}) => ({
      currentVersion: '0.3.0',
      latestVersion: '1.0.0',
      updateAvailable: true,
      canAutoUpdate: true,
      installMode: 'copy',
      releaseUrl: 'https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.0',
      dismissedVersion: '',
      dismissed: false,
      shouldNotify: true,
      summary: {
        currentVersion: '0.3.0',
        latestVersion: '1.0.0',
        lang: 'en',
        versionsSkipped: 3,
        isMultiVersion: true,
        hasBreaking: true,
        headlineHighlights: [
          { version: '1.0.0', text: xssPayload, breaking: false },
          { version: '0.9.0', text: 'Storage format upgraded', breaking: true },
          { version: '0.8.0', text: 'Third highlight must stay truncated in compact pill card', breaking: false },
        ],
        groupedDetails: [],
        source: 'releases.json',
      },
      ...overrides,
    });

    const makeSnap = (updateStatus) => ({
      ok: true,
      language: 'en',
      conversationId: convId,
      workspacePath: '/ws/upd',
      pendingDraft: null,
      isDraft: false,
      resolved: {
        active: true,
        paused: false,
        source: 'conversation',
        characterId: 'guide',
        userId: null,
        character: { id: 'guide', name: 'Guide', avatar: '' },
        user: null,
      },
      favorites: [],
      cards: { characters: [{ id: 'guide', name: 'Guide', avatar: '' }], users: [] },
      bindings: { global: {}, workspaces: {}, conversations: { [convId]: { characterId: 'guide' } } },
      memorySummary: { pendingReflection: true },
      updateStatus,
    });

    const mountConvAndAux = (dom) => {
      const { FakeNode, body } = dom;
      const convView = new FakeNode('DIV');
      convView.setAttribute('data-testid', 'conversation-view');
      convView.setAttribute('data-cascade-id', convId);
      const mainFooter = new FakeNode('DIV');
      mainFooter.className = 'agy-composer-footer';
      mainFooter.appendChild(new FakeNode('DIV'));
      convView.appendChild(mainFooter);
      body.appendChild(convView);

      const auxTabList = new FakeNode('DIV');
      auxTabList.setAttribute('role', 'tablist');
      const auxSoulTab = new FakeNode('BUTTON');
      auxSoulTab.setAttribute('role', 'tab');
      auxSoulTab.setAttribute('data-sidecar-id', 'agy-soul/soul_studio');
      auxSoulTab.textContent = 'Soul Studio';
      auxTabList.appendChild(auxSoulTab);
      body.appendChild(auxTabList);
      return { auxSoulTab };
    };

    const findNodesByTag = (node, tag, acc = []) => {
      for (const c of node.children || []) {
        if (c.tagName === tag) acc.push(c);
        findNodesByTag(c, tag, acc);
      }
      return acc;
    };

    // Scenario 1: Coexisting reflection + update dots, XSS safety, error -> retry -> apply success extinguishes pill dot
    let applyAttempt = 0;
    let resolveApplyDeferred = null;
    let currentUpdateStatus = makeUpdateStatus();

    const dom1 = createSyntheticHubDom({
      pathname: `/c/${convId}`,
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return { ok: true, status: 200, json: async () => makeSnap(currentUpdateStatus) };
        }
        if (parsed.action === 'update.apply') {
          applyAttempt += 1;
          if (applyAttempt === 1) {
            return { ok: false, status: 500, json: async () => ({ ok: false, error: 'Network timeout' }) };
          }
          return new Promise((resolve) => {
            resolveApplyDeferred = () => {
              currentUpdateStatus = makeUpdateStatus({
                currentVersion: '1.0.0',
                updateAvailable: false,
                shouldNotify: false,
              });
              resolve({ ok: true, status: 200, json: async () => ({ ok: true, updateStatus: currentUpdateStatus }) });
            };
          });
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    const { auxSoulTab } = mountConvAndAux(dom1);
    dom1.runScript();
    try {
      await new Promise((r) => setTimeout(r, 30));
      const pillHost = dom1.fakeDoc.getElementById('agy-soul-pill-host');
      const pillStyle = pillHost.shadowRoot.children.find((c) => c.tagName === 'STYLE');
      assert.ok(pillStyle.textContent.includes('.pill-update-dot'), 'Pill shadow CSS must include .pill-update-dot');
      assert.ok(pillStyle.textContent.includes('position: absolute'), 'Update dot must be positioned on pill edge');
      assert.ok(pillStyle.textContent.includes('#0ea5e9'), 'Update dot must use distinct sky accent color');
      assert.ok(pillStyle.textContent.includes('#f59e0b'), 'Reflection dot must retain distinct amber color');

      const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
      assert.ok(pillBtn.className.includes('has-update'));
      const reflectDot = pillBtn.children.find((c) => c.className === 'pill-dot');
      const updateDot = pillBtn.children.find((c) => c.className === 'pill-update-dot');
      assert.ok(reflectDot, 'Reflection dot must still render when pendingReflection is true');
      assert.ok(updateDot, 'Edge update indicator dot must render when updateStatus.shouldNotify is true');
      assert.equal(updateDot.getAttribute('data-testid'), 'pill-update-dot');
      assert.equal(updateDot.getAttribute('data-version'), '1.0.0');
      assert.ok(pillBtn.title.includes('Memory review reminder'));
      assert.ok(pillBtn.title.includes('Update available: v1.0.0'));

      // Open popover and verify Update Card is pinned FIRST above .pop-header
      pillBtn.click();
      await new Promise((r) => setTimeout(r, 30));
      const popHost = dom1.fakeDoc.getElementById('agy-soul-pill-popover-host');
      const popCard = popHost.shadowRoot.querySelector('.pop-card');
      assert.ok(popCard);
      assert.equal(popCard.children[0].className, 'pop-update-card', 'Update card must be pinned at the very top above .pop-header');
      assert.equal(popCard.children[1].className, 'pop-header');

      const updCard = popCard.children[0];
      assert.ok(updCard.textContent.includes('New version v0.3.0 → v1.0.0'));
      assert.equal(updCard.querySelector('[data-testid="pill-update-multi"]').textContent, '(3 versions)');

      // Top 2 highlights only + intermediate version tag + Breaking tag + strict XSS safety
      const items = updCard.querySelectorAll('.pop-update-item');
      assert.equal(items.length, 2, 'Compact popover update card should display at most 2 headline highlights');
      assert.ok(items[0].textContent.includes(xssPayload), 'Highlight text should be rendered safely via textContent');
      assert.ok(items[1].textContent.includes('v0.9.0'));
      assert.ok(items[1].textContent.includes('Breaking'));
      assert.equal(updCard.textContent.includes('Third highlight'), false);
      assert.equal(findNodesByTag(updCard, 'IMG').length, 0, 'Must NEVER inject raw HTML <img> nodes');
      assert.equal(findNodesByTag(updCard, 'SCRIPT').length, 0, 'Must NEVER inject raw HTML <script> nodes');
      assert.equal(dom1.fakeWin.__pillXss, undefined);

      // View details -> sends studio.intent { action: 'open_update' } & activates Aux Pane tab
      const detailsBtn = updCard.querySelector('[data-testid="pill-update-details"]');
      assert.ok(detailsBtn && detailsBtn.textContent === 'View details');
      detailsBtn.click();
      await new Promise((r) => setTimeout(r, 30));
      assert.ok(
        dom1.rpcCalls.some((c) => c.body.action === 'studio.intent' && c.body.payload.action === 'open_update'),
        'View details must send studio.intent with action: open_update',
      );
      assert.equal(auxSoulTab.clicked, 1, 'View details must activate Soul Studio Aux Pane tab');

      // Re-open popover -> click Update now -> Attempt #1 fails -> stays open with inline error
      pillBtn.click();
      await new Promise((r) => setTimeout(r, 30));
      let applyBtn = popHost.shadowRoot.querySelector('[data-testid="pill-update-apply"]');
      assert.ok(applyBtn && applyBtn.textContent === 'Update now');
      applyBtn.click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(popHost.style.display, 'block', 'Popover must remain open on update failure');
      let statusEl = popHost.shadowRoot.querySelector('[data-testid="pill-update-status"]');
      assert.ok(statusEl && statusEl.getAttribute('data-tone') === 'error');
      assert.ok(statusEl.textContent.includes('Update failed: Network timeout'));

      // Attempt #2 -> shows inline Updating… -> resolves -> shows Updated! Reloading… & extinguishes pill dot!
      applyBtn = popHost.shadowRoot.querySelector('[data-testid="pill-update-apply"]');
      assert.equal(applyBtn.disabled, false, 'Retry must be enabled after failure');
      applyBtn.click();
      await new Promise((r) => setTimeout(r, 15));
      statusEl = popHost.shadowRoot.querySelector('[data-testid="pill-update-status"]');
      assert.ok(statusEl && statusEl.textContent === 'Updating…');
      assert.equal(popHost.shadowRoot.querySelector('[data-testid="pill-update-apply"]').disabled, true);
      assert.equal(popHost.shadowRoot.querySelector('[data-testid="pill-update-dismiss"]').disabled, true);
      const applyRpc = dom1.rpcCalls.find((c) => c.body.action === 'update.apply');
      assert.deepEqual(applyRpc.body.payload, { expectedVersion: '1.0.0' });

      resolveApplyDeferred();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(popHost.style.display, 'block', 'Popover must stay open to show Updated! Reloading…');
      statusEl = popHost.shadowRoot.querySelector('[data-testid="pill-update-status"]');
      assert.ok(statusEl && statusEl.getAttribute('data-tone') === 'ok');
      assert.equal(statusEl.textContent, 'Updated! Reloading…');
      assert.equal(pillBtn.children.some((c) => c.className === 'pill-update-dot'), false, 'Pill update indicator must extinguish immediately after apply');
      assert.equal(pillBtn.className.includes('has-update'), false);
      assert.equal(pillBtn.title.includes('Update available'), false);
    } finally {
      dom1.fakeWin.__AGY_SOUL_PILL_CLEANUP__?.();
    }

    // Scenario 2: canAutoUpdate === false (dev-git) + Dismiss (×) immediately hides card & extinguishes pill dot
    let devStatus = makeUpdateStatus({ canAutoUpdate: false, installMode: 'dev-git' });
    const dom2 = createSyntheticHubDom({
      pathname: `/c/${convId}`,
      fetchHandler: async (parsed) => {
        if (parsed.action === 'state.resolve') {
          return { ok: true, status: 200, json: async () => makeSnap(devStatus) };
        }
        if (parsed.action === 'update.dismiss') {
          devStatus = makeUpdateStatus({
            canAutoUpdate: false,
            installMode: 'dev-git',
            dismissedVersion: parsed.payload.version,
            dismissed: true,
            shouldNotify: false,
          });
          return { ok: true, status: 200, json: async () => ({ ok: true, updateStatus: devStatus }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    mountConvAndAux(dom2);
    dom2.runScript();
    try {
      await new Promise((r) => setTimeout(r, 30));
      const pillHost = dom2.fakeDoc.getElementById('agy-soul-pill-host');
      const pillBtn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
      assert.ok(pillBtn.children.some((c) => c.className === 'pill-update-dot'));

      pillBtn.click();
      await new Promise((r) => setTimeout(r, 30));
      const popHost = dom2.fakeDoc.getElementById('agy-soul-pill-popover-host');
      assert.equal(popHost.shadowRoot.querySelector('[data-testid="pill-update-apply"]'), null, 'Update now button must be hidden when canAutoUpdate is false');
      const devHint = popHost.shadowRoot.querySelector('[data-testid="pill-update-dev-hint"]');
      assert.ok(devHint && devHint.textContent.includes('Dev repo checkout'));
      const detailsBtn = popHost.shadowRoot.querySelector('[data-testid="pill-update-details"]');
      assert.ok(detailsBtn && detailsBtn.className.includes('is-primary'), 'View details must become primary when canAutoUpdate is false');

      // Click Dismiss (×) -> hides card + extinguishes pill dot immediately + calls update.dismiss RPC
      const dismissBtn = popHost.shadowRoot.querySelector('[data-testid="pill-update-dismiss"]');
      assert.ok(dismissBtn && dismissBtn.title === 'Dismiss this version');
      dismissBtn.click();
      assert.equal(popHost.shadowRoot.querySelector('[data-testid="pill-update-card"]'), null, 'Update card must disappear immediately on dismiss');
      assert.equal(pillBtn.children.some((c) => c.className === 'pill-update-dot'), false, 'Pill update dot must extinguish immediately on dismiss');
      assert.equal(pillBtn.title.includes('Update available'), false);

      await new Promise((r) => setTimeout(r, 30));
      const dismissRpc = dom2.rpcCalls.find((c) => c.body.action === 'update.dismiss');
      assert.ok(dismissRpc, 'Expected update.dismiss RPC call');
      assert.deepEqual(dismissRpc.body.payload, { version: '1.0.0' });
    } finally {
      dom2.fakeWin.__AGY_SOUL_PILL_CLEANUP__?.();
    }
  });

  it('routes studio.intent(open_update), update.dismiss, and update.apply RPC actions through createPillBridge', async () => {
    const dispatchedPosts = [];
    let stateRevision = 1;
    let updateStatus = {
      currentVersion: '0.3.0',
      latestVersion: '1.0.0',
      updateAvailable: true,
      canAutoUpdate: true,
      installMode: 'copy',
      releaseUrl: 'https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.0',
      dismissedVersion: '',
      dismissed: false,
      shouldNotify: true,
      summary: {
        currentVersion: '0.3.0',
        latestVersion: '1.0.0',
        lang: 'en',
        versionsSkipped: 1,
        isMultiVersion: false,
        hasBreaking: false,
        headlineHighlights: [{ version: '1.0.0', text: 'Soul Market & trilingual UI', breaking: false }],
        groupedDetails: [],
        source: 'releases.json',
      },
    };

    const mockController = {
      getStateRevision: () => stateRevision,
      buildBootstrapSnapshot: ({ conversationId = '', workspacePath = '' } = {}) => ({
        ok: true,
        stateRevision,
        language: 'en',
        conversationId,
        workspacePath,
        pendingDraft: null,
        isDraft: false,
        updateStatus: { ...updateStatus },
        resolved: {
          active: false,
          paused: false,
          source: 'none',
          characterId: null,
          userId: null,
          character: null,
          user: null,
        },
        favorites: [],
        cards: { characters: [], users: [] },
        bindings: { version: 1, global: {}, workspaces: {}, conversations: {}, favorites: [], pendingDraft: null },
        memorySummary: { enabled: false, pendingReflection: false },
      }),
      dispatchPost: async (route, body) => {
        dispatchedPosts.push({ route, body });
        if (route === '/api/update/dismiss') {
          stateRevision += 1;
          updateStatus = {
            ...updateStatus,
            dismissedVersion: String(body?.version || ''),
            dismissed: true,
            shouldNotify: false,
          };
          return {
            status: 200,
            json: { ok: true, stateRevision, updateStatus: { ...updateStatus } },
          };
        }
        if (route === '/api/update/apply') {
          stateRevision += 1;
          updateStatus = {
            ...updateStatus,
            currentVersion: String(body?.expectedVersion || '1.0.0'),
            updateAvailable: false,
            shouldNotify: false,
          };
          return {
            status: 200,
            json: { ok: true, stateRevision, applied: true, status: { ...updateStatus }, updateStatus: { ...updateStatus } },
          };
        }
        return { status: 404, json: { ok: false, error: `Unexpected route ${route}` } };
      },
    };

    let capturedExpr = '';
    const bridge = createPillBridge({
      controller: mockController,
      enabled: true,
      cdpDeps: {
        discoverCdpPort: async () => 36139,
        discoverHubPorts: () => new Set([44444]),
        listTargets: async () => [
          {
            id: 'hub-upd',
            type: 'page',
            url: 'https://127.0.0.1:44444/',
            webSocketDebuggerUrl: 'ws://127.0.0.1:36139/devtools/page/hub-upd',
          },
        ],
        evaluateTarget: async (_wsUrl, expr) => {
          if (expr.includes('pill.js')) capturedExpr = expr;
          return true;
        },
        reattachIntervalMs: 60_000,
      },
    });
    activeBridges.push(bridge);

    const st = await bridge.start();
    const bridgePort = Number(new URL(st.bridgeUrl).port);
    const hubOrigin = 'https://127.0.0.1:44444';
    const capToken = extractBridgeTokensFromLoader(capturedExpr);
    const pillRes = await rawHttpRequest({
      port: bridgePort,
      path: `/host/${capToken}/pill.js`,
      headers: { Origin: hubOrigin },
    });
    const rpcToken = extractRpcTokenFromPillScript(pillRes.text);
    const rpcCall = (action, payload = {}) =>
      rawHttpRequest({
        port: bridgePort,
        method: 'POST',
        path: `/host/${capToken}/rpc`,
        headers: { Origin: hubOrigin, 'Content-Type': 'application/json', 'X-Soul-Token': rpcToken },
        body: JSON.stringify({ action, payload }),
      });

    // 1. studio.intent with action: 'open_update'
    const openUpdRes = await rpcCall('studio.intent', {
      tab: 'stage',
      action: 'open_update',
      conversationId: 'conv-upd-1',
    });
    assert.equal(openUpdRes.status, 200);
    assert.equal(openUpdRes.json.ok, true);
    const consumedIntent = bridge.consumeIntent();
    assert.equal(consumedIntent?.action, 'open_update');
    assert.equal(consumedIntent?.conversationId, 'conv-upd-1');

    // 2. state.resolve forwards updateStatus in compact snapshot
    const snapRes = await rpcCall('state.resolve', { conversationId: 'conv-upd-1' });
    assert.equal(snapRes.status, 200);
    assert.equal(snapRes.json.updateStatus?.shouldNotify, true);
    assert.equal(snapRes.json.updateStatus?.latestVersion, '1.0.0');

    // 3. update.dismiss RPC delegates to /api/update/dismiss
    const dismissRes = await rpcCall('update.dismiss', { version: '1.0.0' });
    assert.equal(dismissRes.status, 200);
    assert.equal(dismissRes.json.ok, true);
    assert.ok(dispatchedPosts.some((p) => p.route === '/api/update/dismiss' && p.body?.version === '1.0.0'));

    // 4. update.apply RPC delegates to /api/update/apply
    const applyRes = await rpcCall('update.apply', { expectedVersion: '1.0.0', targetTag: 'v1.0.0' });
    assert.equal(applyRes.status, 200);
    assert.equal(applyRes.json.ok, true);
    assert.ok(dispatchedPosts.some((p) => p.route === '/api/update/apply' && p.body?.expectedVersion === '1.0.0'));
  });
});
