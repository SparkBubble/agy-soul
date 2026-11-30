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
import {
  DEFAULT_SETTINGS,
  manageFavorite,
  readBindings,
  readSettings,
  saveAvatar,
  saveSettings,
  seedExamplesIfNeeded,
} from '../core/store.mjs';
import {
  buildMicroLoaderExpression,
  createPillBridge,
  discoverCdpPort,
  discoverHubPorts,
  evaluateTargetEphemeral,
  isAllowedLoopbackHost,
  isAllowedLoopbackOrigin,
  selectHubTargets,
} from '../sidecars/soul_studio/cdp_pill_bridge.mjs';
import { buildHostPillScript } from '../sidecars/soul_studio/host_pill_script.mjs';
import { createStudioController } from '../sidecars/soul_studio/main.mjs';

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_SVG_BASE64 = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#8b5cf6"/></svg>',
  'utf8',
).toString('base64');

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
  const s = String(script || '');
  const m = /var RPC_TOKEN = "([a-f0-9]{64})";/.exec(s) || /"rpcToken"\s*:\s*"([a-f0-9]{64})"/.exec(s);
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
      mode: 'companion',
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
      await discoverCdpPort({}, { devToolsPortFiles: [activePortFile], probePort: async () => false }),
      36139,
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
    seedExamplesIfNeeded({ dataDir: tmpDir });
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
    assert.ok(Array.isArray(stateRes.json.cards.characters));
    assert.equal(stateRes.json.cards.characters.length, 1);
    assert.equal(stateRes.json.favorites.length, 1);

    // binding.set -> mutates bindings + broadcasts SSE state-changed
    const evBindPromise = sse.waitForEvent((e) => e.type === 'state-changed' && e.action === 'binding.set');
    const bindRes = await rpcCall('binding.set', {
      scope: 'conversation',
      conversationId: convId,
      patch: { characterId: 'example-character', mode: 'companion' },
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
    assert.equal(favRes.json.resolved.mode, 'immersive');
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

  it('mounts Shadow-DOM pill cleanly in synthetic Hub DOM, avoids side-panel composers, escapes text, and cleans up', async () => {
    const script = buildHostPillScript({
      bridgeOrigin: 'http://127.0.0.1:45555',
      capToken: 'c'.repeat(64),
      rpcToken: 'r'.repeat(64),
    });

    // Verify valid classic-JS script
    const compiled = new vm.Script(script);

    // Build minimal synthetic DOM implementing Shadow DOM, querySelectorAll, closest, events, EventSource, fetch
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
      getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
      hasAttribute(k) { return this.attrs.has(String(k)); }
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
        for (const part of String(sel).split(',').map((s) => s.trim())) {
          if (part === '[data-side-panel-composer]' && this.hasAttribute('data-side-panel-composer')) return true;
          if (part === '[data-testid="conversation-view"]' && this.getAttribute('data-testid') === 'conversation-view') return true;
          if (part === '[data-testid="agent-response"]' && this.getAttribute('data-testid') === 'agent-response') return true;
          if (part === '[data-testid="user-message"]' && this.getAttribute('data-testid') === 'user-message') return true;
          if (part === '[data-pane-id]' && this.hasAttribute('data-pane-id')) return true;
          if (part === '[data-agy-soul-pill-host]' && this.hasAttribute('data-agy-soul-pill-host')) return true;
          if (part === '#agy-soul-pill-popover-host' && this.id === 'agy-soul-pill-popover-host') return true;
          if (part === '.pop-root' && this.className.split(/\s+/).includes('pop-root')) return true;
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
        const out = [];
        const walk = (node) => {
          for (const child of node.children) {
            if (sel === '.agy-composer-footer > div:first-child') {
              if (node.className.includes('agy-composer-footer') && node.children[0] === child) out.push(child);
            } else if (sel.includes(':scope > [data-agy-soul-pill-host]')) {
              if (node === this && child.hasAttribute('data-agy-soul-pill-host')) out.push(child);
            } else if (sel.includes('data-agy-soul-pill-host') && child.hasAttribute('data-agy-soul-pill-host')) {
              out.push(child);
            } else if (sel.includes('#agy-soul-pill-popover-host') && child.id === 'agy-soul-pill-popover-host') {
              out.push(child);
            } else if (sel === '.pop-root' && child.className.includes('pop-root')) {
              out.push(child);
            } else if (sel.includes('[data-testid="plugin-sidebar-item"][data-sidecar-id="agy-soul/soul_studio"]')) {
              if (
                child.getAttribute('data-testid') === 'plugin-sidebar-item' &&
                child.getAttribute('data-sidecar-id') === 'agy-soul/soul_studio'
              ) {
                out.push(child);
              }
            } else if (sel.includes('[role="tab"]')) {
              if (
                child.getAttribute('role') === 'tab' ||
                (child.tagName === 'BUTTON' && node.getAttribute('role') === 'tablist') ||
                (child.tagName === 'BUTTON' && String(node.getAttribute('data-testid') || '').includes('aux'))
              ) {
                out.push(child);
              }
            } else if (sel.includes('[data-testid="plugins-section"]')) {
              if (
                (child.tagName === 'A' || child.tagName === 'BUTTON') &&
                (node.getAttribute('data-testid') === 'plugins-section' ||
                  node.getAttribute('role') === 'navigation' ||
                  node.tagName === 'NAV')
              ) {
                out.push(child);
              }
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

    // Main conversation view + chat decoys + composer footer
    const convView = new FakeNode('DIV');
    convView.setAttribute('data-testid', 'conversation-view');
    convView.setAttribute('data-cascade-id', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');

    // Decoy chat buttons inside agent-response that MUST NEVER be clicked by activateSoulStudioSurface()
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

    // Real Hub 2.36.0 Aux Pane Soul Studio tab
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

    const rpcCalls = [];
    let esInstance = null;

    const fakeDoc = {
      documentElement: docRoot,
      body,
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
    };

    const fakeWin = {
      document: fakeDoc,
      location: { pathname: '/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
      fetch: async (url, init) => {
        const parsed = JSON.parse(init.body);
        rpcCalls.push({ url, headers: init.headers, body: parsed });
        if (parsed.action === 'state.resolve') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              conversationId: parsed.payload.conversationId,
              workspacePath: '',
              resolved: {
                active: true,
                paused: false,
                mode: 'immersive',
                source: 'conversation',
                characterId: 'xss-char',
                userId: null,
                character: { id: 'xss-char', name: '<img onerror=alert(1)>露娜', avatar: '' },
                user: null,
              },
              deliveryStatus: {
                state: 'verified',
                tone: 'ok',
                shortLabel: '已注入',
                label: '已注入 · 已核验',
                detail: '已在第 1 步确认写入对话上下文',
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

    const sandbox = vm.createContext(fakeWin);
    compiled.runInContext(sandbox);

    // Wait for initial state.resolve microtask
    await new Promise((r) => setTimeout(r, 30));

    // Pill mounted ONLY in main footer left (zero in side-panel!)
    const pillHost = fakeDoc.getElementById('agy-soul-pill-host');
    assert.ok(pillHost, 'Expected #agy-soul-pill-host mounted in main footer');
    assert.equal(pillHost.parentNode, mainFooterLeft);
    assert.equal(sideFooter.children[0].children.length, 0, 'Side-panel composer must NOT get a pill');
    assert.equal(pillHost.getAttribute('translate'), 'no');
    assert.equal(pillHost.getAttribute('data-no-translate'), 'true');
    assert.equal(pillHost.getAttribute('data-ag-no-i18n'), '1');

    // Verify RPC call used conversationId & X-Soul-Token
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].body.action, 'state.resolve');
    assert.equal(rpcCalls[0].body.payload.conversationId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    assert.equal(rpcCalls[0].headers['X-Soul-Token'], 'r'.repeat(64));

    // Verify Shadow DOM contents: text rendered safely via textContent, delivery status dot, immersive badge `沉`, pending reflection dot
    const btn = pillHost.shadowRoot.children.find((c) => c.tagName === 'BUTTON');
    assert.ok(btn);
    assert.ok(btn.textContent.includes('<img onerror=alert(1)>露娜'));
    assert.ok(btn.textContent.includes('沉'));
    assert.ok(btn.children.some((c) => c.className === 'pill-status-dot' && c.getAttribute('data-tone') === 'ok'));
    assert.ok(btn.children.some((c) => c.className === 'pill-dot'));

    // Click pill -> opens popover -> click "✨ AI 造卡" -> sends studio.intent { action: 'ai-new' } + clicks Aux Pane Soul Studio tab
    btn.click();
    const popHost = fakeDoc.getElementById('agy-soul-pill-popover-host');
    assert.ok(popHost && popHost.shadowRoot);
    const findButtons = (node, acc = []) => {
      for (const c of node.children) {
        if (c.tagName === 'BUTTON') acc.push(c);
        findButtons(c, acc);
      }
      return acc;
    };
    const popButtons = findButtons(popHost.shadowRoot);
    const aiNewBtn = popButtons.find((b) => b.textContent.includes('AI 造卡'));
    assert.ok(aiNewBtn, 'Expected AI 造卡 button in popover');
    aiNewBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      rpcCalls.some(
        (c) => c.body.action === 'studio.intent' && c.body.payload.tab === 'library' && c.body.payload.action === 'ai-new',
      ),
    );
    assert.equal(auxSoulTab.clicked, 1);

    // Re-open pill -> click "打开侧栏" -> sends studio.intent { tab: 'stage' } + clicks Aux Pane Soul Studio tab
    btn.click();
    const popButtons2 = findButtons(popHost.shadowRoot);
    const openStudioBtn = popButtons2.find((b) => b.textContent.includes('打开侧栏'));
    assert.ok(openStudioBtn, 'Expected 打开侧栏 jump button in popover');
    openStudioBtn.click();
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(rpcCalls.some((c) => c.body.action === 'studio.intent' && c.body.payload.tab === 'stage'));
    assert.equal(decoyFileBtn.clicked, 0, 'Must NEVER click file:// link button inside agent-response');
    assert.equal(decoyChatSoulBtn.clicked, 0, 'Must NEVER click chat "Soul Studio" button inside agent-response');
    assert.equal(auxFileTab.clicked, 0, 'Must NEVER click file:// Aux tab mentioning agy-soul');
    assert.equal(auxSoulTab.clicked, 2, 'Expected activateSoulStudioSurface() to click Aux Pane Soul Studio tab');

    // Teardown via window.__AGY_SOUL_PILL_CLEANUP__() leaves zero DOM/SSE leftovers
    assert.equal(typeof fakeWin.__AGY_SOUL_PILL_CLEANUP__, 'function');
    fakeWin.__AGY_SOUL_PILL_CLEANUP__();
    assert.equal(fakeDoc.getElementById('agy-soul-pill-host'), null);
    assert.equal(fakeDoc.getElementById('agy-soul-pill-popover-host'), null);
    assert.equal(esInstance.closed, true);
    assert.equal(fakeWin.__AGY_SOUL_PILL_CLEANUP__, undefined);
  });
});
