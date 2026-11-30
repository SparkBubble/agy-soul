import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import vm from 'node:vm';

import { getPaths } from '../core/paths.mjs';
import { saveCard, writeRuntime } from '../core/store.mjs';
import { installAsyncHostRoutes, installEpipeGuard } from '../sidecars/soul_studio/host_bridge.mjs';
import {
  createStudioServer,
  handleStudioRequest,
  startManagedSidecar,
} from '../sidecars/soul_studio/main.mjs';

const tempDirs = [];

function makeTempDir(prefix = 'agy-soul-studio-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
});

// Minimal valid 1x1 PNG (67 bytes)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0X8AAAAASUVORK5CYII=';

// Minimal valid JPEG SOI + EOI header
const TINY_JPEG_BASE64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]).toString(
  'base64',
);

const SAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#669df6"/></svg>';

const UNSAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>';

describe('Soul Studio static assets, dev preload, and HTTP auth', () => {
  it('serves /, /styles.css, /app.mjs, /preload.js with proper MIME types and no-cache', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 'tok-123' });

    const htmlRes = await studio.inject({ method: 'GET', url: '/' });
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers['Content-Type'], /text\/html/);
    assert.equal(htmlRes.headers['Cache-Control'], 'no-cache');
    assert.match(htmlRes.body, /<script src="\/preload\.js"><\/script>/);

    const studioRes = await studio.inject({ method: 'GET', url: '/studio' });
    assert.equal(studioRes.status, 404);

    const cssRes = await studio.inject({ method: 'GET', url: '/styles.css' });
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers['Content-Type'], /text\/css/);
    assert.equal(cssRes.headers['Cache-Control'], 'no-cache');
    assert.match(cssRes.body, /overflow:\s*hidden/);

    const jsRes = await studio.inject({ method: 'GET', url: '/app.mjs' });
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers['Content-Type'], /application\/javascript/);
    assert.equal(jsRes.headers['Cache-Control'], 'no-cache');

    const jsAliasRes = await studio.inject({ method: 'GET', url: '/app.js' });
    assert.equal(jsAliasRes.status, 200);
    assert.match(jsAliasRes.headers['Content-Type'], /application\/javascript/);
    assert.equal(jsAliasRes.body, jsRes.body);

    const preloadRes = await studio.inject({ method: 'GET', url: '/preload.js' });
    assert.equal(preloadRes.status, 200);
    assert.match(preloadRes.headers['Content-Type'], /application\/javascript/);
    assert.match(preloadRes.body, /window\.sidecar/);

    // GET against a POST business route must fail with 405 Method Not Allowed
    const getApiRes = await studio.inject({ method: 'GET', url: '/api/bootstrap' });
    assert.equal(getApiRes.status, 405);
    assert.equal(getApiRes.headers.Allow, 'POST');
  });

  it('enforces X-Sidecar-Token on all POST /api/* endpoints when token is configured', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 'secret-token-xyz' });

    const routes = [
      ['/api/bootstrap', {}],
      ['/api/binding/set', { scope: 'global', patch: { characterId: null } }],
      ['/api/settings/save', { patch: { periodicAnchorTurns: 3 } }],
      ['/api/preview', {}],
    ];

    for (const [route, body] of routes) {
      const missing = await studio.inject({ method: 'POST', url: route, body });
      assert.equal(missing.status, 401, `${route} without token should return 401`);
      assert.equal(missing.json.ok, false);

      const wrong = await studio.inject({
        method: 'POST',
        url: route,
        headers: { 'X-Sidecar-Token': 'wrong-token' },
        body,
      });
      assert.equal(wrong.status, 403, `${route} with wrong token should return 403`);
      assert.equal(wrong.json.ok, false);

      const valid = await studio.inject({
        method: 'POST',
        url: route,
        headers: { 'x-sidecar-token': 'secret-token-xyz' },
        body,
      });
      assert.equal(valid.status, 200, `${route} with valid token should return 200`);
      assert.equal(valid.json.ok, true);
    }
  });
});

describe('Soul Studio managed sidecar & host_bridge', () => {
  it('refuses to start managed SidecarApp if ANTIGRAVITY_SIDECAR_UI_TOKEN is missing or blank', async () => {
    const dataDir = makeTempDir();
    await assert.rejects(
      () =>
        startManagedSidecar({
          dataDir,
          env: { ANTIGRAVITY_SIDECAR_WEB_PORT: '12345', ANTIGRAVITY_SIDECAR_UI_TOKEN: '   ' },
          loadSdk: async () => {
            throw new Error('SDK should never be imported when UI token is missing');
          },
        }),
      (err) => err.code === 'MISSING_UI_TOKEN',
    );
  });

  it('dynamically loads sidecar_sdk, wires routes, and replaces /_sidecar/* sync routes after app.run()', async () => {
    const dataDir = makeTempDir();
    const callOrder = [];
    const execCalls = [];

    class MockResponse {
      constructor(body, { contentType = 'text/plain', status = 200, headers } = {}) {
        this.body = body;
        this.contentType = contentType;
        this.status = status;
        this.headers = headers;
      }
    }

    class MockSidecarApp {
      constructor() {
        this.config = { conversationId: 'managed-conv-1' };
        this.pages = new Map();
        this.routes = new Map();
      }
      page(route, handler) {
        this.pages.set(route, handler);
      }
      api(route, handler, method = 'GET') {
        const key = `${method.toUpperCase()} ${route}`;
        callOrder.push(`api:${key}`);
        this.routes.set(key, handler);
      }
      run() {
        callOrder.push('run');
        // Simulate sidecar_sdk registering blocking sync routes during app.run()
        this.routes.set('POST /_sidecar/send-message', () => 'SYNC_STUB');
        this.routes.set('POST /_sidecar/new-conversation', () => 'SYNC_STUB');
        this.routes.set('POST /_sidecar/get-conversation-metadata', () => 'SYNC_STUB');
        return Promise.resolve();
      }
    }

    const mockExecFile = (file, args, opts, cb) => {
      execCalls.push({ file, args, projectId: opts.env.ANTIGRAVITY_PROJECT_ID });
      cb(null, JSON.stringify({ ok: true, echoedArgs: args }));
    };

    const app = await startManagedSidecar({
      dataDir,
      env: {
        ANTIGRAVITY_SIDECAR_WEB_PORT: '19888',
        ANTIGRAVITY_SIDECAR_UI_TOKEN: 'managed-secret',
        ANTIGRAVITY_AGENTAPI_EXE: '/opt/Antigravity/resources/bin/language_server',
      },
      loadSdk: async () => ({ SidecarApp: MockSidecarApp, Response: MockResponse }),
      execFileImpl: mockExecFile,
      pillBridge: null,
    });

    // Verify installAsyncHostRoutes ran AFTER app.run()
    const runIdx = callOrder.indexOf('run');
    assert.ok(runIdx > 0);
    assert.ok(callOrder.indexOf('api:POST /_sidecar/get-conversation-metadata') > runIdx);

    // Invoke replaced async host routes
    const metaRes = await app.routes.get('POST /_sidecar/get-conversation-metadata')({
      conversationId: 'conv-abc',
    });
    assert.equal(metaRes.ok, true);
    assert.deepEqual(execCalls[0], {
      file: '/opt/Antigravity/resources/bin/language_server',
      args: ['agentapi', 'get-conversation-metadata', 'conv-abc'],
      projectId: undefined,
    });

    const sendRes = await app.routes.get('POST /_sidecar/send-message')({
      conversationId: 'conv-abc',
      message: 'hi',
      title: 'Greeting',
      projectId: 'proj-9',
    });
    assert.equal(sendRes.ok, true);
    assert.deepEqual(execCalls[1], {
      file: '/opt/Antigravity/resources/bin/language_server',
      args: ['agentapi', 'send-message', '--title', 'Greeting', 'conv-abc', 'hi'],
      projectId: 'proj-9',
    });

    const newRes = await app.routes.get('POST /_sidecar/new-conversation')({
      model: 'flash_lite',
      message: 'hello',
      projectId: 'proj-9',
    });
    assert.equal(newRes.ok, true);
    assert.deepEqual(execCalls[2], {
      file: '/opt/Antigravity/resources/bin/language_server',
      args: ['agentapi', 'new-conversation', '--model', 'flash_lite', 'hello'],
      projectId: 'proj-9',
    });

    // Verify business route works and inherits app.config.conversationId when omitted
    const bootRes = await app.routes.get('POST /api/bootstrap')({});
    assert.equal(bootRes.ok, true);
    assert.equal(bootRes.conversationId, 'managed-conv-1');
    assert.equal(bootRes.cards.characters.length, 1);
    assert.equal(bootRes.cards.users.length, 1);

    // Regression: explicit empty conversationId (New Conversation screen) MUST NOT be overwritten by stale app.config.conversationId
    const newConvBoot = await app.routes.get('POST /api/bootstrap')({ conversationId: '' });
    assert.equal(newConvBoot.ok, true);
    assert.equal(newConvBoot.conversationId, '');
    assert.equal(newConvBoot.runtime, null);

    // Verify page and static routes match real sidecar_sdk Response contract
    const html = app.pages.get('/')();
    assert.ok(html instanceof MockResponse);
    assert.equal(html.status, 200);
    assert.match(html.contentType, /text\/html/);
    assert.equal(html.headers['Cache-Control'], 'no-cache');
    assert.match(html.body, /Soul Studio/);
    assert.ok(app.pages.get('/index.html')() instanceof MockResponse);

    const studioPage = app.pages.get('/studio');
    assert.equal(studioPage, undefined);

    const css = app.routes.get('GET /styles.css')();
    assert.ok(css instanceof MockResponse);
    assert.equal(css.status, 200);
    assert.match(css.contentType, /text\/css/);

    const appMjs = app.routes.get('GET /app.mjs')();
    assert.ok(appMjs instanceof MockResponse);
    assert.equal(appMjs.status, 200);
    assert.match(appMjs.contentType, /application\/javascript/);

    const appJs = app.routes.get('GET /app.js')();
    assert.ok(appJs instanceof MockResponse);
    assert.equal(appJs.status, 200);
    assert.match(appJs.contentType, /application\/javascript/);
  });

  it('installEpipeGuard suppresses EPIPE on streams and process events without crashing', () => {
    const fakeProc = new EventEmitter();
    fakeProc.stdout = new EventEmitter();
    fakeProc.stderr = new EventEmitter();
    let exited = null;
    fakeProc.exit = (code) => {
      exited = code;
    };

    assert.equal(installEpipeGuard(fakeProc, { exitOnFatal: true }), true);
    assert.equal(installEpipeGuard(fakeProc, { exitOnFatal: true }), false); // idempotent

    const epipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
    assert.doesNotThrow(() => fakeProc.stdout.emit('error', epipe));
    assert.doesNotThrow(() => fakeProc.stderr.emit('error', epipe));
    fakeProc.emit('uncaughtException', epipe);
    fakeProc.emit('unhandledRejection', epipe);
    assert.equal(exited, null);

    // Non-EPIPE error still triggers fatal exit
    const boom = Object.assign(new Error('real bug'), { code: 'EINVAL' });
    assert.throws(() => fakeProc.stdout.emit('error', boom), /real bug/);
  });

  it('installAsyncHostRoutes rejects invalid app instances', () => {
    assert.throws(() => installAsyncHostRoutes(null), /SidecarApp/);
  });
});

describe('Soul Studio API business endpoints', () => {
  it('seeds example cards once on /api/bootstrap, reports memorySummary, and respects deletion', async () => {
    const dataDir = makeTempDir();
    writeRuntime(
      'conv-mem',
      {
        workspacePath: '/tmp/my-proj',
        pendingReflection: true,
        userTurnCount: 11,
      },
      { dataDir },
    );

    const studio = createStudioServer({ dataDir, token: 't1' });
    const headers = { 'X-Sidecar-Token': 't1' };

    const boot1 = await studio.inject({
      method: 'POST',
      url: '/api/bootstrap',
      headers,
      body: { conversationId: 'conv-mem' },
    });
    assert.equal(boot1.status, 200);
    assert.equal(boot1.json.cards.characters.length, 1);
    assert.equal(boot1.json.cards.users.length, 1);
    assert.equal(boot1.json.dataDir, path.resolve(dataDir));
    assert.equal(boot1.json.workspacePath, path.resolve('/tmp/my-proj'));
    assert.deepEqual(boot1.json.memorySummary, {
      enabled: true,
      phase2Ready: true,
      pendingReflection: true,
      sharedChars: 0,
      coreChars: 0,
      journalCount: 0,
      pinnedCount: 0,
      latestUpdatedAt: '',
    });
    assert.equal(boot1.json.tokenLevel, 'green');
    assert.equal(boot1.json.charCount, 0);

    // Delete a seeded example and verify a second bootstrap does NOT re-seed it
    const del = await studio.inject({
      method: 'POST',
      url: '/api/cards/delete',
      headers,
      body: { kind: 'character', id: 'example-character' },
    });
    assert.equal(del.status, 200);
    assert.equal(del.json.deleted, true);

    // Fresh stateless handler call also sees seededExamples === true on disk
    const boot2 = await handleStudioRequest(
      {
        method: 'POST',
        url: '/api/bootstrap',
        headers,
        body: { conversationId: 'conv-mem' },
      },
      { dataDir, token: 't1' },
    );
    assert.equal(boot2.status, 200);
    assert.equal(boot2.json.cards.characters.length, 0);
    assert.equal(boot2.json.cards.users.length, 1);
    assert.equal(boot2.json.cards.users[0].id, 'example-user');
  });

  it('supports tri-state binding inheritance, explicit vanilla null, __inherit__, pause, and reanchor isolation', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 't2' });
    const headers = { 'X-Sidecar-Token': 't2' };
    const ws = '/tmp/agy-soul-ws-demo';
    const convId = 'conv-tri-state';

    await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: { conversationId: convId } });

    // Create a 2nd character card with immersive defaultMode to test workspace override & switching
    saveCard(
      'character',
      {
        id: 'immersive-char',
        meta: {
          name: '沉浸角色',
          defaultMode: 'immersive',
          anchor: '{{char}}：沉浸模式测试角色，自然称呼 {{user}}。',
        },
        body: '我是{{char}}，用于验证工作区沉浸模式继承与覆盖。',
      },
      { dataDir },
    );

    // 1. Set global default
    const g = await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: {
        scope: 'global',
        conversationId: convId,
        workspacePath: ws,
        patch: { characterId: 'example-character', userId: 'example-user' },
      },
    });
    assert.equal(g.status, 200);
    assert.equal(g.json.resolved.active, true);
    assert.equal(g.json.resolved.characterId, 'example-character');
    assert.equal(g.json.resolved.userId, 'example-user');
    assert.equal(g.json.resolved.source, 'global');
    assert.ok(g.json.estimatedTokens > 50);

    // 2. Override workspace character to immersive-char
    const w = await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: {
        scope: 'workspace',
        conversationId: convId,
        workspacePath: ws,
        patch: { characterId: 'immersive-char' },
      },
    });
    assert.equal(w.status, 200);
    assert.equal(w.json.resolved.characterId, 'immersive-char');
    assert.equal(w.json.resolved.userId, 'example-user');
    assert.equal(w.json.resolved.mode, 'immersive'); // immersive-char's defaultMode
    assert.equal(w.json.resolved.source, 'workspace');

    // 3. Explicit null on conversation overrides characterId & userId to vanilla
    const cNull = await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: {
        scope: 'conversation',
        conversationId: convId,
        workspacePath: ws,
        patch: { characterId: null, userId: null },
      },
    });
    assert.equal(cNull.status, 200);
    assert.equal(cNull.json.resolved.active, false);
    assert.equal(cNull.json.resolved.characterId, null);
    assert.equal(cNull.json.resolved.userId, null);

    // 4. '__inherit__' clears conversation override -> inherits workspace + global again
    const cInherit = await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: {
        scope: 'conversation',
        conversationId: convId,
        workspacePath: ws,
        patch: { characterId: '__inherit__', userId: '__inherit__' },
      },
    });
    assert.equal(cInherit.status, 200);
    assert.equal(cInherit.json.resolved.active, true);
    assert.equal(cInherit.json.resolved.characterId, 'immersive-char');
    assert.equal(cInherit.json.resolved.userId, 'example-user');

    // 5. Pause toggles paused without losing inherited character/user display metadata
    const cPaused = await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: {
        scope: 'conversation',
        conversationId: convId,
        workspacePath: ws,
        patch: { paused: true },
      },
    });
    assert.equal(cPaused.status, 200);
    assert.equal(cPaused.json.resolved.paused, true);
    assert.equal(cPaused.json.resolved.active, false);
    assert.equal(cPaused.json.resolved.character.id, 'immersive-char');

    // 6. Reanchor increments bindings.conversations[convId].reanchorToken AND never touches runtime/
    const runtimeDir = getPaths({ dataDir }).runtimeDir;
    const beforeRuntimeFiles = fs.existsSync(runtimeDir) ? fs.readdirSync(runtimeDir) : [];

    const r1 = await studio.inject({
      method: 'POST',
      url: '/api/conversation/reanchor',
      headers,
      body: { conversationId: convId, workspacePath: ws },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.reanchorToken, 1);
    assert.equal(r1.json.resolved.reanchorToken, 1);

    const r2 = await studio.inject({
      method: 'POST',
      url: '/api/conversation/reanchor',
      headers,
      body: { conversationId: convId, workspacePath: ws },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.reanchorToken, 2);

    const afterRuntimeFiles = fs.existsSync(runtimeDir) ? fs.readdirSync(runtimeDir) : [];
    assert.deepEqual(afterRuntimeFiles, beforeRuntimeFiles, 'reanchor must NEVER write to runtime/');

    const rMissing = await studio.inject({
      method: 'POST',
      url: '/api/conversation/reanchor',
      headers,
      body: {},
    });
    assert.equal(rMissing.status, 400);
  });

  it('handles favorites add/apply/delete and enforces the 12-item limit', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 't3' });
    const headers = { 'X-Sidecar-Token': 't3' };
    await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });

    const added = await studio.inject({
      method: 'POST',
      url: '/api/favorites/save',
      headers,
      body: {
        action: 'add',
        favorite: {
          label: '写代码搭档',
          characterId: 'example-character',
          userId: 'example-user',
          mode: 'companion',
        },
      },
    });
    assert.equal(added.status, 200);
    assert.equal(added.json.favorites.length, 1);
    const favId = added.json.favorite.id;

    // Apply to a specific conversation scope
    const applied = await studio.inject({
      method: 'POST',
      url: '/api/favorites/save',
      headers,
      body: {
        action: 'apply',
        id: favId,
        scope: 'conversation',
        conversationId: 'conv-fav-1',
      },
    });
    assert.equal(applied.status, 200);
    assert.equal(applied.json.resolved.characterId, 'example-character');
    assert.equal(applied.json.resolved.userId, 'example-user');
    assert.equal(applied.json.resolved.mode, 'companion');

    // Fill up to 12 favorites, then verify 13th is rejected with 400
    for (let i = 2; i <= 12; i += 1) {
      const res = await studio.inject({
        method: 'POST',
        url: '/api/favorites/save',
        headers,
        body: {
          action: 'add',
          favorite: { label: `组合 ${i}`, characterId: 'example-character', userId: null, mode: null },
        },
      });
      assert.equal(res.status, 200);
    }
    const overflow = await studio.inject({
      method: 'POST',
      url: '/api/favorites/save',
      headers,
      body: {
        action: 'add',
        favorite: { label: '第 13 组', characterId: 'example-character', userId: null, mode: null },
      },
    });
    assert.equal(overflow.status, 400);

    // Delete first favorite
    const deleted = await studio.inject({
      method: 'POST',
      url: '/api/favorites/save',
      headers,
      body: { action: 'delete', id: favId },
    });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.deleted, true);
    assert.equal(deleted.json.favorites.length, 11);

    // Applying a non-existent favorite returns 404
    const missingApply = await studio.inject({
      method: 'POST',
      url: '/api/favorites/save',
      headers,
      body: { action: 'apply', id: 'fav_does_not_exist', scope: 'global' },
    });
    assert.equal(missingApply.status, 404);
  });

  it('handles card CRUD, immutable ID, horizontal rules in body, pair notes, preview, and reference pruning', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 't4' });
    const headers = { 'X-Sidecar-Token': 't4' };
    await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });

    // Create custom character with body containing `---` horizontal rules and macros
    const created = await studio.inject({
      method: 'POST',
      url: '/api/cards/save',
      headers,
      body: {
        kind: 'character',
        createNew: true,
        meta: {
          name: '星野',
          tagline: '观测星空的工程师',
          defaultMode: 'companion',
          anchor: '星野：冷静温和的天文软件工程师，称呼 {{user}} 为观测员。',
          tags: ['astro', 'coding'],
        },
        body: '我是{{char}}，常在天文台调试程序。\n\n---\n\n喜欢和{{user}}在深夜讨论系统设计。',
      },
    });
    assert.equal(created.status, 200);
    const charId = created.json.card.id;
    assert.match(charId, /^char-[a-f0-9]+$/);
    assert.match(created.json.card.body, /\n---\n/);

    // Get card returns rawMarkdown & card
    const fetched = await studio.inject({
      method: 'POST',
      url: '/api/cards/get',
      headers,
      body: { kind: 'character', id: charId },
    });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.json.card.name, '星野');
    assert.match(fetched.json.rawMarkdown, /^---\n/);

    // Missing card returns 404
    const notFound = await studio.inject({
      method: 'POST',
      url: '/api/cards/get',
      headers,
      body: { kind: 'character', id: 'no-such-card' },
    });
    assert.equal(notFound.status, 404);

    // Edit via rawMarkdown trying to mutate `id` — immutable id must remain charId
    const edited = await studio.inject({
      method: 'POST',
      url: '/api/cards/save',
      headers,
      body: {
        kind: 'character',
        id: charId,
        rawMarkdown: fetched.json.rawMarkdown.replace(`id: "${charId}"`, 'id: "hacked-id"').replace('星野', '星野·改'),
      },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.card.id, charId);
    assert.equal(edited.json.card.name, '星野·改');

    // Save pair relationship note
    const pairSaved = await studio.inject({
      method: 'POST',
      url: '/api/pair/save',
      headers,
      body: {
        characterId: charId,
        userId: 'example-user',
        body: '{{char}}和{{user}}在冷杉山天文台共事三年。',
      },
    });
    assert.equal(pairSaved.status, 200);
    assert.equal(pairSaved.json.pair.characterId, charId);

    // Live preview compiles macros, Artifact Purity Shield, and pair notes
    const preview = await studio.inject({
      method: 'POST',
      url: '/api/preview',
      headers,
      body: {
        characterId: charId,
        userId: 'example-user',
        mode: 'companion',
      },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.active, true);
    assert.match(preview.json.promptText, /Artifact Purity Shield/);
    assert.match(preview.json.promptText, /星野·改和示例用户在冷杉山天文台共事三年/);
    assert.match(preview.json.badgeMarkdown, /星野·改 × 示例用户/);
    assert.ok(preview.json.charCount > 0);
    assert.ok(preview.json.estimatedTokens > 0);
    assert.ok(['green', 'yellow', 'orange'].includes(preview.json.tokenLevel));

    // Bind charId across global, workspace, conversation, and favorites, plus upload an avatar
    await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: { kind: 'character', id: charId, mimeType: 'image/png', base64: TINY_PNG_BASE64 },
    });
    await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: { scope: 'global', patch: { characterId: charId, userId: 'example-user' } },
    });
    await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: { scope: 'conversation', conversationId: 'conv-del', patch: { characterId: charId } },
    });
    await studio.inject({
      method: 'POST',
      url: '/api/favorites/save',
      headers,
      body: { action: 'add', favorite: { label: '星野单独', characterId: charId, userId: null, mode: null } },
    });

    // Delete card -> removes file, deletes avatar, and prunes bindings & favorites!
    const deleted = await studio.inject({
      method: 'POST',
      url: '/api/cards/delete',
      headers,
      body: { kind: 'character', id: charId },
    });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.deleted, true);
    assert.equal(deleted.json.removedAvatar, `character-${charId}.png`);
    assert.equal(deleted.json.prunedBindings, true);
    assert.equal(deleted.json.bindings.global.characterId, null);
    assert.equal(deleted.json.bindings.conversations['conv-del'].characterId, undefined);
    assert.equal(deleted.json.bindings.favorites.length, 0);
  });

  it('validates avatar magic bytes, size limit, SVG sanitization, CSP header, and traversal protection', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 't5' });
    const headers = { 'X-Sidecar-Token': 't5' };
    await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });

    // 1. Upload valid PNG
    const pngUp = await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: {
        kind: 'character',
        id: 'example-character',
        mimeType: 'image/png',
        base64: `data:image/png;base64,${TINY_PNG_BASE64}`,
      },
    });
    assert.equal(pngUp.status, 200);
    assert.equal(pngUp.json.fileName, 'character-example-character.png');
    assert.equal(pngUp.json.url, '/api/avatar?file=character-example-character.png');

    // Fetch PNG via GET /api/avatar
    const pngGet = await studio.inject({ method: 'GET', url: pngUp.json.url });
    assert.equal(pngGet.status, 200);
    assert.equal(pngGet.headers['Content-Type'], 'image/png');
    assert.equal(pngGet.headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(pngGet.headers['Content-Security-Policy'], undefined);
    assert.ok(Buffer.isBuffer(pngGet.body));
    assert.deepEqual(pngGet.body, Buffer.from(TINY_PNG_BASE64, 'base64'));

    // 2. Upload valid safe SVG (replaces stale PNG and serves sandboxed CSP)
    const svgUp = await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: {
        kind: 'character',
        id: 'example-character',
        mimeType: 'image/svg+xml',
        base64: Buffer.from(SAFE_SVG, 'utf8').toString('base64'),
      },
    });
    assert.equal(svgUp.status, 200);
    assert.equal(svgUp.json.fileName, 'character-example-character.svg');

    const svgGet = await studio.inject({ method: 'GET', url: svgUp.json.url });
    assert.equal(svgGet.status, 200);
    assert.equal(svgGet.headers['Content-Type'], 'image/svg+xml');
    assert.equal(svgGet.headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(svgGet.headers['Content-Security-Policy'], "default-src 'none'; sandbox");

    // 3. Reject unsafe SVG with <script> / onload=
    const badSvg = await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: {
        kind: 'character',
        id: 'example-character',
        mimeType: 'image/svg+xml',
        base64: Buffer.from(UNSAFE_SVG, 'utf8').toString('base64'),
      },
    });
    assert.equal(badSvg.status, 400);

    // 4. Reject invalid magic bytes & MIME mismatch
    const badMagic = await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: {
        kind: 'character',
        id: 'example-character',
        mimeType: 'image/png',
        base64: Buffer.from('not-a-real-image', 'utf8').toString('base64'),
      },
    });
    assert.equal(badMagic.status, 400);

    const mimeMismatch = await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: {
        kind: 'character',
        id: 'example-character',
        mimeType: 'image/png',
        base64: TINY_JPEG_BASE64,
      },
    });
    assert.equal(mimeMismatch.status, 400);

    // 5. Reject oversized (> 2MB) avatar with 413
    const hugeBuf = Buffer.alloc(2 * 1024 * 1024 + 64, 0x41);
    hugeBuf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const oversized = await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: {
        kind: 'character',
        id: 'example-character',
        mimeType: 'image/png',
        base64: hugeBuf.toString('base64'),
      },
    });
    assert.equal(oversized.status, 413);

    // 6. Path traversal & invalid extension blocking on GET /api/avatar
    const traversalAttempts = [
      '/api/avatar',
      '/api/avatar?file=../bindings.json',
      '/api/avatar?file=..%2Fbindings.json',
      '/api/avatar?file=sub/character-luna.png',
      '/api/avatar?file=character-luna.html',
      '/api/avatar?file=..%5Csettings.json',
    ];
    for (const url of traversalAttempts) {
      const res = await studio.inject({ method: 'GET', url });
      assert.equal(res.status, 400, `${url} should be blocked with 400`);
    }

    // Symlink escape inside avatarsDir must also be blocked with 400
    const { avatarsDir, settingsFile } = getPaths({ dataDir });
    const evilLink = path.join(avatarsDir, 'evil-escape.png');
    fs.symlinkSync(settingsFile, evilLink);
    const symlinkRes = await studio.inject({ method: 'GET', url: '/api/avatar?file=evil-escape.png' });
    assert.equal(symlinkRes.status, 400);

    // Valid safe name that doesn't exist -> 404
    const missingAvatar = await studio.inject({ method: 'GET', url: '/api/avatar?file=character-ghost.png' });
    assert.equal(missingAvatar.status, 404);

    // Directory with a valid avatar filename -> 404 (not EISDIR 500)
    fs.mkdirSync(path.join(avatarsDir, 'character-isdir.png'));
    const dirAvatar = await studio.inject({ method: 'GET', url: '/api/avatar?file=character-isdir.png' });
    assert.equal(dirAvatar.status, 404);
  });

  it('saves and persists settings via POST /api/settings/save', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 't6' });
    const headers = { 'X-Sidecar-Token': 't6' };
    const bootRes = await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });
    assert.equal(bootRes.json.settings.chatBadgeStyle, 'native_collapsible');

    const savedInline = await studio.inject({
      method: 'POST',
      url: '/api/settings/save',
      headers,
      body: {
        patch: {
          chatBadgeStyle: 'inline_badge',
        },
      },
    });
    assert.equal(savedInline.status, 200);
    assert.equal(savedInline.json.settings.chatBadgeStyle, 'inline_badge');

    const saved = await studio.inject({
      method: 'POST',
      url: '/api/settings/save',
      headers,
      body: {
        patch: {
          chatBadgeStyle: 'native_collapsible',
          reinjectOnCompact: false,
          periodicAnchorTurns: 8,
          temporalAwareness: false,
          reunionGapMinutes: 180,
          applyToSubagents: true,
        },
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.settings.chatBadgeStyle, 'native_collapsible');
    assert.equal(saved.json.settings.reinjectOnCompact, false);
    assert.equal(saved.json.settings.periodicAnchorTurns, 8);
    assert.equal(saved.json.settings.temporalAwareness, false);
    assert.equal(saved.json.settings.reunionGapMinutes, 180);
    assert.equal(saved.json.settings.applyToSubagents, true);

    const bad = await studio.inject({
      method: 'POST',
      url: '/api/settings/save',
      headers,
      body: { notPatch: true },
    });
    assert.equal(bad.status, 400);
  });

  it('serves live HTTP requests cleanly via createStudioServer().listen(0)', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 'http-tok' });
    const { url } = await studio.listen(0, '127.0.0.1');

    try {
      const htmlRes = await fetch(url);
      assert.equal(htmlRes.status, 200);
      assert.match(await htmlRes.text(), /Soul Studio/);

      const preloadRes = await fetch(`${url}preload.js`);
      assert.equal(preloadRes.status, 200);
      assert.match(await preloadRes.text(), /window\.sidecar/);

      const unauth = await fetch(`${url}api/bootstrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(unauth.status, 401);

      const auth = await fetch(`${url}api/bootstrap`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sidecar-Token': 'http-tok',
        },
        body: JSON.stringify({ conversationId: 'http-conv' }),
      });
      assert.equal(auth.status, 200);
      const payload = await auth.json();
      assert.equal(payload.ok, true);
      assert.equal(payload.cards.characters.length, 1);

      const badJson = await fetch(`${url}api/bootstrap`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sidecar-Token': 'http-tok',
        },
        body: '{malformed',
      });
      assert.equal(badJson.status, 400);
    } finally {
      await studio.close();
    }
  });
});

describe('Soul Studio Phase 2 Memory APIs & Single-Writer Isolation', () => {
  it('enforces X-Sidecar-Token and POST-only on /api/memory/get and /api/memory/save', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 'mem-tok' });

    for (const route of ['/api/memory/get', '/api/memory/save']) {
      const getRes = await studio.inject({ method: 'GET', url: route });
      assert.equal(getRes.status, 405, `GET ${route} should return 405`);
      assert.equal(getRes.headers.Allow, 'POST');

      const noTok = await studio.inject({ method: 'POST', url: route, body: {} });
      assert.equal(noTok.status, 401, `POST ${route} without token should return 401`);

      const badTok = await studio.inject({
        method: 'POST',
        url: route,
        headers: { 'X-Sidecar-Token': 'wrong' },
        body: {},
      });
      assert.equal(badTok.status, 403, `POST ${route} with wrong token should return 403`);
    }
  });

  it('supports shared, core, and journal CRUD with strict pair isolation and validation', async () => {
    const dataDir = makeTempDir();
    const studio = createStudioServer({ dataDir, token: 'm1' });
    const headers = { 'X-Sidecar-Token': 'm1' };
    const convId = 'conv-mem-crud';

    await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: { conversationId: convId } });
    saveCard(
      'character',
      { id: 'other-character', meta: { name: '另一角色', defaultMode: 'companion' }, body: '用于记忆隔离测试。' },
      { dataDir },
    );
    await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: {
        scope: 'conversation',
        conversationId: convId,
        patch: { characterId: 'example-character', userId: 'example-user' },
      },
    });

    // 1. Save shared user facts (cross-character)
    const sharedRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: {
        target: 'shared',
        conversationId: convId,
        content: '偏好零依赖、简洁克制的系统架构；常用 Linux + Node.js。',
      },
    });
    assert.equal(sharedRes.status, 200);
    assert.equal(sharedRes.json.bundle.shared.exists, true);
    assert.match(sharedRes.json.bundle.shared.content, /零依赖/);
    assert.ok(sharedRes.json.previewMeta.memoryChars > 0);

    // 2. Save pair core impressions (isolated to example-character × example-user)
    const coreRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: {
        target: 'core',
        conversationId: convId,
        content: '搭档每次重构前都会先写契约文档，遇到隐蔽并发坑从不敷衍。',
      },
    });
    assert.equal(coreRes.status, 200);
    assert.equal(coreRes.json.bundle.core.exists, true);
    assert.match(coreRes.json.bundle.core.content, /契约文档/);

    // 3. Add first-person journal entry
    const addRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: {
        target: 'journal_add',
        conversationId: convId,
        content: '今晚和搭档一起敲定了 Soul Studio 记忆手账，单写者隔离非常干净。',
        date: '2026-11-29',
        tags: ['agy-soul', '设计'],
        pinned: true,
      },
    });
    assert.equal(addRes.status, 200);
    assert.equal(addRes.json.bundle.journal.length, 1);
    const entryId = addRes.json.entry.id;
    assert.equal(addRes.json.entry.pinned, true);
    assert.deepEqual(addRes.json.entry.tags, ['agy-soul', '设计']);

    // 4. Update journal entry
    const updRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: {
        target: 'journal_update',
        conversationId: convId,
        id: entryId,
        patch: {
          content: '今晚和搭档一起完成了 Soul Studio 记忆手账，测试全绿。',
          tags: ['agy-soul', '里程碑'],
        },
      },
    });
    assert.equal(updRes.status, 200);
    assert.match(updRes.json.entry.content, /测试全绿/);
    assert.deepEqual(updRes.json.entry.tags, ['agy-soul', '里程碑']);

    // 5. Toggle pin off and explicit pin back on
    const unpinRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: { target: 'journal_pin', conversationId: convId, id: entryId },
    });
    assert.equal(unpinRes.status, 200);
    assert.equal(unpinRes.json.entry.pinned, false);

    const pinRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: { target: 'journal_pin', conversationId: convId, id: entryId, pinned: true },
    });
    assert.equal(pinRes.status, 200);
    assert.equal(pinRes.json.entry.pinned, true);

    // 6. Verify pair isolation: other-character × example-user sees shared user memory, but empty core & journal
    const otherPair = await studio.inject({
      method: 'POST',
      url: '/api/memory/get',
      headers,
      body: {
        conversationId: convId,
        characterId: 'other-character',
        userId: 'example-user',
      },
    });
    assert.equal(otherPair.status, 200);
    assert.match(otherPair.json.bundle.shared.content, /零依赖/);
    assert.equal(otherPair.json.bundle.core.exists, false);
    assert.equal(otherPair.json.bundle.journal.length, 0);

    // 7. Verify /api/bootstrap & /api/preview include Phase 2 memory injection & summary metrics
    const bootWithMem = await studio.inject({
      method: 'POST',
      url: '/api/bootstrap',
      headers,
      body: { conversationId: convId },
    });
    assert.equal(bootWithMem.status, 200);
    assert.equal(bootWithMem.json.memorySummary.phase2Ready, true);
    assert.ok(bootWithMem.json.memorySummary.sharedChars > 0);
    assert.ok(bootWithMem.json.memorySummary.coreChars > 0);
    assert.equal(bootWithMem.json.memorySummary.journalCount, 1);
    assert.equal(bootWithMem.json.memorySummary.pinnedCount, 1);
    assert.match(bootWithMem.json.badgeMarkdown, /含灵魂记忆/);

    const previewWithMem = await studio.inject({
      method: 'POST',
      url: '/api/preview',
      headers,
      body: { conversationId: convId },
    });
    assert.equal(previewWithMem.status, 200);
    assert.match(previewWithMem.json.promptText, /<soul_memory>/);
    assert.match(previewWithMem.json.promptText, /测试全绿/);
    assert.ok(previewWithMem.json.memorySnapshot.charCount > 0);
    assert.ok(previewWithMem.json.memorySnapshot.memorySnapshotHash.length === 64);

    // Turning off memoryEnabled via /api/settings/save removes <soul_memory> from preview
    const disableRes = await studio.inject({
      method: 'POST',
      url: '/api/settings/save',
      headers,
      body: {
        patch: {
          memoryEnabled: false,
          memoryMaxChars: 2400,
          memoryRecentJournalCount: 3,
          memoryFlashbackEnabled: false,
          reflectionSuggestTurns: 15,
        },
      },
    });
    assert.equal(disableRes.status, 200);
    assert.equal(disableRes.json.settings.memoryEnabled, false);
    assert.equal(disableRes.json.settings.memoryMaxChars, 2400);
    assert.equal(disableRes.json.settings.memoryRecentJournalCount, 3);
    assert.equal(disableRes.json.settings.memoryFlashbackEnabled, false);
    assert.equal(disableRes.json.settings.reflectionSuggestTurns, 15);

    const previewNoMem = await studio.inject({
      method: 'POST',
      url: '/api/preview',
      headers,
      body: { conversationId: convId },
    });
    assert.equal(previewNoMem.status, 200);
    assert.doesNotMatch(previewNoMem.json.promptText, /<soul_memory>/);

    // 8. Delete journal entry
    const delRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: { target: 'journal_delete', conversationId: convId, id: entryId },
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.deleted, true);
    assert.equal(delRes.json.bundle.journal.length, 0);

    // 9. Validation errors
    const badTarget = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: { target: 'unknown_target' },
    });
    assert.equal(badTarget.status, 400);

    const missingId = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: { target: 'journal_delete', conversationId: convId },
    });
    assert.equal(missingId.status, 400);
  });

  it('clears pendingReflection via bindings.reflectionAckAt without EVER writing runtime/', async () => {
    const dataDir = makeTempDir();
    const convId = 'conv-reflect-ack';
    const studio = createStudioServer({ dataDir, token: 'm2' });
    const headers = { 'X-Sidecar-Token': 'm2' };

    await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: { conversationId: convId } });
    await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: {
        scope: 'conversation',
        conversationId: convId,
        patch: { characterId: 'example-character', userId: 'example-user' },
      },
    });

    // Simulate Stop hook writing runtime/<convId>.json with pendingReflection: true
    const pastIso = new Date(Date.now() - 5000).toISOString();
    writeRuntime(
      convId,
      {
        active: true,
        characterId: 'example-character',
        userId: 'example-user',
        pendingReflection: true,
        pendingReflectionAt: pastIso,
        turnsSinceReflection: 10,
        updatedAt: pastIso,
      },
      { dataDir },
    );

    const runtimeFile = path.join(getPaths({ dataDir }).runtimeDir, `${convId}.json`);
    const beforeContent = fs.readFileSync(runtimeFile, 'utf8');
    const beforeStat = fs.statSync(runtimeFile);

    // Verify pendingReflection is initially true on /api/bootstrap and /api/memory/get
    const bootBefore = await studio.inject({
      method: 'POST',
      url: '/api/bootstrap',
      headers,
      body: { conversationId: convId },
    });
    assert.equal(bootBefore.json.memorySummary.pendingReflection, true);

    const getBefore = await studio.inject({
      method: 'POST',
      url: '/api/memory/get',
      headers,
      body: { conversationId: convId },
    });
    assert.equal(getBefore.json.pendingReflection, true);

    // Dismiss via ack_reflection
    const ackRes = await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: { target: 'ack_reflection', conversationId: convId },
    });
    assert.equal(ackRes.status, 200);
    assert.equal(ackRes.json.pendingReflection, false);

    // Verify /api/bootstrap now reports pendingReflection: false and bindings.json recorded reflectionAckAt
    const bootAfter = await studio.inject({
      method: 'POST',
      url: '/api/bootstrap',
      headers,
      body: { conversationId: convId },
    });
    assert.equal(bootAfter.json.memorySummary.pendingReflection, false);
    assert.ok(bootAfter.json.bindings.conversations[convId].reflectionAckAt);

    // CRITICAL SINGLE-WRITER ASSERTION: runtime/<convId>.json MUST be completely untouched!
    const afterContent = fs.readFileSync(runtimeFile, 'utf8');
    const afterStat = fs.statSync(runtimeFile);
    assert.equal(afterContent, beforeContent, 'Sidecar must NEVER modify runtime/<convId>.json');
    assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs, 'runtime file mtime must not change');
  });

  it('verifies every DOM ID referenced by web/app.mjs exists in web/index.html', () => {
    const html = fs.readFileSync(
      path.resolve('sidecars/soul_studio/web/index.html'),
      'utf8',
    );
    const js = fs.readFileSync(
      path.resolve('sidecars/soul_studio/web/app.mjs'),
      'utf8',
    );

    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const referencedIds = new Set([...js.matchAll(/\$\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]));
    assert.ok(referencedIds.size > 50, 'Expected substantial DOM ID bindings in app.mjs');

    const missing = [...referencedIds].filter((id) => !htmlIds.has(id));
    assert.deepEqual(missing, [], `Missing DOM IDs in index.html: ${missing.join(', ')}`);

    // Option B Settings/Pill DOM IDs must all exist and be referenced
    for (const pillId of ['setting-composer-pill', 'pill-status-badge', 'btn-pill-reattach']) {
      assert.ok(htmlIds.has(pillId), `index.html must define #${pillId}`);
      assert.ok(referencedIds.has(pillId), `app.mjs must reference #${pillId}`);
    }

    // Aux Pane single-surface view in sidecar.json (no redundant /studio left sidebar)
    const sidecarManifest = JSON.parse(
      fs.readFileSync(path.resolve('sidecars/soul_studio/sidecar.json'), 'utf8'),
    );
    const views = sidecarManifest.ui_config?.views || [];
    assert.ok(
      views.some((v) => v.path === '/' && v.entrypoint === 'SIDECAR_UI_ENTRYPOINT_AUX_PANE'),
      'sidecar.json must retain AUX_PANE view at /',
    );
    assert.equal(
      views.some((v) => v.path === '/studio' || v.entrypoint === 'SIDECAR_UI_ENTRYPOINT_SIDEBAR'),
      false,
      'sidecar.json must not declare redundant /studio sidebar view',
    );

    // Regression: global [hidden] rule prevents author display:flex/inline-flex from overriding HTML hidden
    const css = fs.readFileSync(
      path.resolve('sidecars/soul_studio/web/styles.css'),
      'utf8',
    );
    assert.match(
      css,
      /(?:^|\n)\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/,
      'styles.css must define global [hidden] { display: none !important; }',
    );
  });

  it('serves classic script (no type="module") and matches real sidecar_sdk HTTP contract end-to-end', async () => {
    const html = fs.readFileSync(path.resolve('sidecars/soul_studio/web/index.html'), 'utf8');
    const js = fs.readFileSync(path.resolve('sidecars/soul_studio/web/app.mjs'), 'utf8');

    // Regression: <script type="module"> triggers CORS-mode fetches that fail under Electron plugin:// OOPIF
    assert.doesNotMatch(
      html,
      /<script\b[^>]*\btype\s*=\s*["']module["']/i,
      'index.html must not use <script type="module"> inside plugin:// sidecar iframe',
    );
    assert.match(html, /<script\b[^>]*\bsrc="\/app\.mjs"[^>]*><\/script>/);
    assert.doesNotMatch(js, /^\s*(?:import|export)\b/m, 'app.mjs must have zero ESM import/export syntax');
    assert.doesNotThrow(() => new vm.Script(js, { filename: 'app.mjs' }));

    // Mirror exact real sidecar_sdk SidecarApp + Response runtime over live loopback HTTP
    class RealShapeResponse {
      constructor(body, { contentType = 'text/plain', status = 200, headers } = {}) {
        this.body = body;
        this.contentType = contentType;
        this.status = status;
        this.headers = headers;
      }
    }

    const token = 'sdk-real-shape-token';
    class RealShapeSidecarApp {
      #pages = new Map();
      #apis = new Map();
      #server = null;
      constructor() {
        this.config = { conversationId: 'sdk-conv-1' };
      }
      page(p, h) {
        this.#pages.set(p, h);
      }
      api(p, h, method = 'POST') {
        if (!this.#apis.has(p)) this.#apis.set(p, new Map());
        this.#apis.get(p).set(method.toUpperCase(), h);
      }
      run() {
        this.#pages.set('/preload.js', () => 'window.sidecar = {};');
        this.api('/_sidecar/send-message', () => ({}));
        this.api('/_sidecar/new-conversation', () => ({}));
        this.api('/_sidecar/get-conversation-metadata', () => ({}));
        const server = http.createServer(async (req, res) => {
          const url = new URL(req.url, 'http://127.0.0.1');
          if (req.method !== 'GET' && url.pathname !== '/preload.js') {
            const provided = req.headers['x-sidecar-token'] || url.searchParams.get('token');
            if (provided !== token) {
              res.writeHead(401, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'unauthorized' }));
              return;
            }
          }
          if (req.method === 'GET' && this.#pages.has(url.pathname)) {
            const content = await this.#pages.get(url.pathname)();
            if (content instanceof RealShapeResponse) {
              res.writeHead(content.status || 200, { 'Content-Type': content.contentType, ...content.headers });
              res.end(content.body);
              return;
            }
            res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.js') ? 'application/javascript' : 'text/html' });
            res.end(content);
            return;
          }
          if (this.#apis.has(url.pathname)) {
            const methodMap = this.#apis.get(url.pathname);
            if (!methodMap.has(req.method)) {
              res.writeHead(405, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Method Not Allowed' }));
              return;
            }
            const handler = methodMap.get(req.method);
            let body = '';
            req.on('data', (c) => {
              body += c;
            });
            req.on('end', async () => {
              try {
                const data = {};
                for (const [k, v] of url.searchParams.entries()) {
                  if (k.toLowerCase() !== 'token') data[k] = v;
                }
                if (body) Object.assign(data, JSON.parse(body));
                const result = await handler(data);
                if (result instanceof RealShapeResponse || (result && typeof result === 'object' && result.contentType && result.body !== undefined)) {
                  const status = result.status || 200;
                  const respBody = typeof result.body === 'string' ? result.body : Buffer.from(result.body);
                  res.writeHead(status, { 'Content-Type': result.contentType, ...result.headers });
                  res.end(respBody);
                  return;
                }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
              } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
              }
            });
            return;
          }
          res.writeHead(404);
          res.end('Not found');
        });
        return new Promise((resolve) => {
          this.#server = server.listen(0, '127.0.0.1', () => resolve(server));
        });
      }
      address() {
        return this.#server?.address();
      }
      close() {
        return new Promise((resolve) => (this.#server ? this.#server.close(() => resolve()) : resolve()));
      }
    }

    const dataDir = makeTempDir();
    const app = await startManagedSidecar({
      dataDir,
      env: { ANTIGRAVITY_SIDECAR_WEB_PORT: '0', ANTIGRAVITY_SIDECAR_UI_TOKEN: token },
      loadSdk: async () => ({ SidecarApp: RealShapeSidecarApp, Response: RealShapeResponse }),
      pillBridge: null,
    });

    try {
      const base = `http://127.0.0.1:${app.address().port}`;
      const rHtml = await fetch(`${base}/`);
      assert.equal(rHtml.status, 200);
      assert.match(rHtml.headers.get('content-type') || '', /text\/html/);
      assert.equal(rHtml.headers.get('cache-control'), 'no-cache');

      const rStudio = await fetch(`${base}/studio`);
      assert.equal(rStudio.status, 404);

      const rCss = await fetch(`${base}/styles.css`);
      assert.equal(rCss.status, 200);
      assert.match(rCss.headers.get('content-type') || '', /text\/css/);

      const rMjs = await fetch(`${base}/app.mjs`);
      assert.equal(rMjs.status, 200);
      assert.match(rMjs.headers.get('content-type') || '', /application\/javascript/);

      const rJs = await fetch(`${base}/app.js`);
      assert.equal(rJs.status, 200);
      assert.match(rJs.headers.get('content-type') || '', /application\/javascript/);

      const rPreload = await fetch(`${base}/preload.js`);
      assert.equal(rPreload.status, 200);
      assert.match(rPreload.headers.get('content-type') || '', /application\/javascript/);

      const rUnauth = await fetch(`${base}/api/bootstrap`, { method: 'POST', body: '{}' });
      assert.equal(rUnauth.status, 401);

      const rBoot = await fetch(`${base}/api/bootstrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token },
        body: JSON.stringify({ conversationId: 'sdk-conv-live' }),
      });
      assert.equal(rBoot.status, 200);
      const bootJson = await rBoot.json();
      assert.equal(bootJson.ok, true);
      assert.equal(bootJson.conversationId, 'sdk-conv-live');
      assert.equal(bootJson.cards.characters.length, 1);

      const rMissing = await fetch(`${base}/api/cards/get`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token },
        body: JSON.stringify({ kind: 'character', id: 'nonexistent' }),
      });
      assert.equal(rMissing.status, 404);
    } finally {
      await app.close();
    }
  });

  it('frontend boots past a forever-hanging getWorkspaceUris() and shows recoverable error UI on failure', async () => {
    const html = fs.readFileSync(path.resolve('sidecars/soul_studio/web/index.html'), 'utf8');
    const js = fs.readFileSync(path.resolve('sidecars/soul_studio/web/app.mjs'), 'utf8');
    const htmlIds = [...new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))];

    function makeMockElement(id = '') {
      const classes = new Set();
      const listeners = new Map();
      const el = {
        id,
        hidden: false,
        disabled: false,
        checked: false,
        value: '',
        title: '',
        textContent: '',
        innerHTML: '',
        dataset: {},
        style: { setProperty() {}, getPropertyValue: () => '' },
        classList: {
          add: (...c) => c.forEach((x) => classes.add(x)),
          remove: (...c) => c.forEach((x) => classes.delete(x)),
          toggle: (c, force) => {
            if (force === undefined) {
              if (classes.has(c)) classes.delete(c);
              else classes.add(c);
            } else if (force) classes.add(c);
            else classes.delete(c);
          },
          contains: (c) => classes.has(c),
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
          for (const fn of listeners.get(evt.type) || []) fn(evt);
        },
        setAttribute() {},
        focus() {},
        select() {},
        setSelectionRange() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      return el;
    }

    function createBrowserHarness({ sidecarFetch, getWorkspaceUris }) {
      const elements = new Map();
      for (const id of htmlIds) {
        elements.set(id, makeMockElement(id));
      }
      elements.get('header-pair-name').textContent = '加载中…';
      elements.get('header-subline').textContent = '正在同步当前会话状态';
      elements.get('bootstrap-error-strip').hidden = true;
      elements.get('warning-strip').hidden = true;
      elements.get('preview-modal').hidden = true;

      let wsListener = null;
      const timers = [];
      const docListeners = new Map();
      const winListeners = new Map();

      const documentObj = {
        hidden: false,
        activeElement: null,
        documentElement: makeMockElement('html'),
        body: { appendChild() {}, removeChild() {} },
        getElementById: (id) => elements.get(id) || null,
        querySelector: (sel) => (sel === '.tab-bar' ? makeMockElement('tab-bar') : null),
        querySelectorAll: () => [],
        createElement: () => makeMockElement('tmp'),
        addEventListener(type, fn) {
          if (!docListeners.has(type)) docListeners.set(type, []);
          docListeners.get(type).push(fn);
        },
      };

      const windowObj = {
        innerWidth: 420,
        innerHeight: 800,
        location: { search: '?token=tok-ui&conversationId=conv-hang-test', reload() {} },
        addEventListener(type, fn) {
          if (!winListeners.has(type)) winListeners.set(type, []);
          winListeners.get(type).push(fn);
        },
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        sidecar: {
          conversationId: 'conv-hang-test',
          fetch: sidecarFetch,
          getWorkspaceUris,
          onWorkspaceChange(fn) {
            wsListener = fn;
            return () => {
              if (wsListener === fn) wsListener = null;
            };
          },
        },
        fetch: sidecarFetch,
      };

      const ctx = vm.createContext({
        window: windowObj,
        document: documentObj,
        navigator: {},
        URL,
        URLSearchParams,
        Headers,
        AbortController,
        Event: class {
          constructor(type) {
            this.type = type;
          }
        },
        MutationObserver: class {
          observe() {}
        },
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        setTimeout: (fn, ms) => {
          const t = setTimeout(fn, ms);
          timers.push({ kind: 'timeout', handle: t });
          return t;
        },
        clearTimeout,
        setInterval: (fn, ms) => {
          const t = setInterval(fn, ms);
          timers.push({ kind: 'interval', handle: t });
          return t;
        },
        clearInterval,
        console,
      });

      vm.runInContext(js, ctx, { filename: 'app.mjs' });
      return {
        elements,
        window: windowObj,
        triggerWorkspaceChange: (uris) => wsListener?.(uris),
        cleanup() {
          for (const t of timers) {
            if (t.kind === 'interval') clearInterval(t.handle);
            else clearTimeout(t.handle);
          }
        },
      };
    }

    // Case A: forever-hanging getWorkspaceUris() must NOT block /api/bootstrap!
    const dataDirA = makeTempDir();
    const studioA = createStudioServer({ dataDir: dataDirA, token: 'tok-ui' });
    const callsA = [];
    const harnessA = createBrowserHarness({
      getWorkspaceUris: () => new Promise(() => {}), // Never resolves (reproduces real preload.js hang!)
      sidecarFetch: async (route, init) => {
        const body = init?.body ? JSON.parse(init.body) : {};
        callsA.push({ route, body });
        const res = await studioA.inject({
          method: init?.method || 'POST',
          url: route,
          headers: init?.headers || {},
          body,
        });
        return {
          ok: res.status >= 200 && res.status < 300,
          status: res.status,
          json: async () => res.json,
        };
      },
    });

    try {
      assert.equal(harnessA.window.__AGY_SOUL_STUDIO_BOOTED__, true);
      const deadline = Date.now() + 1500;
      while (callsA.length === 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 25));
      }
      await new Promise((r) => setTimeout(r, 30));

      assert.equal(callsA.length, 1, 'POST /api/bootstrap must fire despite forever-pending getWorkspaceUris()');
      assert.equal(callsA[0].route, '/api/bootstrap');
      assert.equal(harnessA.elements.get('header-pair-name').textContent, '原版 AGY');
      assert.doesNotMatch(harnessA.elements.get('header-subline').textContent, /正在同步当前会话状态/);
      assert.equal(harnessA.elements.get('bootstrap-error-strip').hidden, true);
      assert.match(harnessA.elements.get('stage-character-grid').innerHTML, /example-character/);

      // Late workspace-change push after initial boot seamlessly re-syncs workspacePath
      harnessA.triggerWorkspaceChange(['file:///tmp/late-workspace-proj']);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(callsA.length, 2);
      assert.equal(callsA[1].body.workspacePath, '/tmp/late-workspace-proj');
    } finally {
      harnessA.cleanup();
    }

    // Case B: failed bootstrap reveals visible error strip + Retry button, and clicking Retry recovers!
    const dataDirB = makeTempDir();
    const studioB = createStudioServer({ dataDir: dataDirB, token: 'tok-ui' });
    let failFirst = true;
    const harnessB = createBrowserHarness({
      getWorkspaceUris: () => Promise.resolve([]),
      sidecarFetch: async (route, init) => {
        if (failFirst) {
          failFirst = false;
          return {
            ok: false,
            status: 503,
            json: async () => ({ ok: false, error: '后端暂时不可用' }),
          };
        }
        const body = init?.body ? JSON.parse(init.body) : {};
        const res = await studioB.inject({
          method: init?.method || 'POST',
          url: route,
          headers: init?.headers || {},
          body,
        });
        return {
          ok: res.status >= 200 && res.status < 300,
          status: res.status,
          json: async () => res.json,
        };
      },
    });

    try {
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(harnessB.elements.get('bootstrap-error-strip').hidden, false);
      assert.match(harnessB.elements.get('bootstrap-error-text').textContent, /后端暂时不可用/);
      assert.doesNotMatch(harnessB.elements.get('header-subline').textContent, /正在同步当前会话状态/);

      // Click Retry -> succeeds and clears error strip
      harnessB.elements.get('btn-retry-bootstrap').dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(harnessB.elements.get('bootstrap-error-strip').hidden, true);
      assert.equal(harnessB.elements.get('header-pair-name').textContent, '原版 AGY');
      assert.match(harnessB.elements.get('stage-character-grid').innerHTML, /example-character/);
    } finally {
      harnessB.cleanup();
    }
  });
});

describe('Soul Studio Option A+B: Pill Bridge API, Intent Deep-Link & Settings UI', () => {
  function createMockPillBridge(initialEnabled = true) {
    let enabled = Boolean(initialEnabled);
    let attached = false;
    let pendingIntent = null;
    const stateEvents = [];
    const setEnabledCalls = [];
    let startCalls = 0;
    let stopCalls = 0;
    let reattachCalls = 0;

    return {
      stateEvents,
      setEnabledCalls,
      get startCalls() {
        return startCalls;
      },
      get stopCalls() {
        return stopCalls;
      },
      get reattachCalls() {
        return reattachCalls;
      },
      async start() {
        startCalls += 1;
      },
      async stop() {
        stopCalls += 1;
        attached = false;
      },
      async setEnabled(next) {
        enabled = Boolean(next);
        if (!enabled) attached = false;
        setEnabledCalls.push(enabled);
        return this.getStatus();
      },
      async reattach() {
        reattachCalls += 1;
        attached = enabled;
        return this.getStatus();
      },
      getStatus() {
        if (!enabled) {
          return {
            enabled: false,
            state: 'disabled',
            bridgeUrl: '',
            cdpPort: null,
            targetCount: 0,
            connectedClients: 0,
            lastError: '',
            lastAttachAt: null,
          };
        }
        return {
          enabled: true,
          state: attached ? 'active' : 'standby',
          bridgeUrl: 'http://127.0.0.1:49999',
          cdpPort: attached ? 36139 : null,
          targetCount: attached ? 1 : 0,
          connectedClients: attached ? 1 : 0,
          lastError: '',
          lastAttachAt: attached ? '2026-11-29T07:00:00.000Z' : null,
        };
      },
      notifyStateChanged(detail) {
        stateEvents.push(detail);
      },
      setIntent(intent) {
        pendingIntent = intent ? { ...intent } : null;
      },
      peekIntent() {
        return pendingIntent ? { ...pendingIntent } : null;
      },
      consumeIntent() {
        const current = pendingIntent;
        pendingIntent = null;
        return current;
      },
    };
  }

  it('enforces auth & POST-only on /api/pill/status and /api/intent/consume and handles status/reattach/intent lifecycle', async () => {
    const dataDir = makeTempDir();
    const mockBridge = createMockPillBridge(true);
    const studio = createStudioServer({ dataDir, token: 'ab-tok', pillBridge: mockBridge });
    const headers = { 'X-Sidecar-Token': 'ab-tok' };

    for (const route of ['/api/pill/status', '/api/intent/consume']) {
      const getRes = await studio.inject({ method: 'GET', url: route });
      assert.equal(getRes.status, 405, `GET ${route} must return 405`);
      assert.equal(getRes.headers.Allow, 'POST');

      const noTok = await studio.inject({ method: 'POST', url: route, body: {} });
      assert.equal(noTok.status, 401, `POST ${route} without token must return 401`);

      const badTok = await studio.inject({
        method: 'POST',
        url: route,
        headers: { 'X-Sidecar-Token': 'nope' },
        body: {},
      });
      assert.equal(badTok.status, 403, `POST ${route} with wrong token must return 403`);
    }

    // Status + reattach + validation
    const stRes = await studio.inject({
      method: 'POST',
      url: '/api/pill/status',
      headers,
      body: { action: 'status' },
    });
    assert.equal(stRes.status, 200);
    assert.equal(stRes.json.ok, true);
    assert.equal(stRes.json.pillStatus.state, 'standby');

    const reRes = await studio.inject({
      method: 'POST',
      url: '/api/pill/status',
      headers,
      body: { action: 'reattach' },
    });
    assert.equal(reRes.status, 200);
    assert.equal(mockBridge.reattachCalls, 1);
    assert.equal(reRes.json.pillStatus.state, 'active');
    assert.equal(reRes.json.pillStatus.cdpPort, 36139);

    const badAction = await studio.inject({
      method: 'POST',
      url: '/api/pill/status',
      headers,
      body: { action: 'destroy' },
    });
    assert.equal(badAction.status, 400);

    // Fallback status when no pillBridge is attached
    const noBridgeStudio = createStudioServer({ dataDir: makeTempDir(), token: 'nb-tok' });
    const nbStatus = await noBridgeStudio.inject({
      method: 'POST',
      url: '/api/pill/status',
      headers: { 'X-Sidecar-Token': 'nb-tok' },
      body: {},
    });
    assert.equal(nbStatus.status, 200);
    assert.deepEqual(nbStatus.json.pillStatus, {
      enabled: true,
      state: 'standby',
      bridgeUrl: '',
      cdpPort: null,
      targetCount: 0,
      connectedClients: 0,
      lastError: '',
      lastAttachAt: null,
    });

    // Pending intent visibility in bootstrap + single-consumption in /api/intent/consume
    const bootEmpty = await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });
    assert.equal(bootEmpty.status, 200);
    assert.equal(bootEmpty.json.hasPendingIntent, false);
    assert.equal(bootEmpty.json.pillStatus.state, 'active');

    mockBridge.setIntent({ tab: 'library', action: 'new', kind: 'character' });

    // Bootstrap peeks without consuming
    const bootWithIntent1 = await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });
    assert.equal(bootWithIntent1.json.hasPendingIntent, true);
    const bootWithIntent2 = await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });
    assert.equal(bootWithIntent2.json.hasPendingIntent, true);

    // Consume once -> returns intent; second consume -> null; bootstrap -> hasPendingIntent: false
    const c1 = await studio.inject({ method: 'POST', url: '/api/intent/consume', headers, body: {} });
    assert.equal(c1.status, 200);
    assert.deepEqual(c1.json, {
      ok: true,
      intent: { tab: 'library', action: 'new', kind: 'character' },
    });

    const c2 = await studio.inject({ method: 'POST', url: '/api/intent/consume', headers, body: {} });
    assert.equal(c2.status, 200);
    assert.deepEqual(c2.json, { ok: true, intent: null });

    const bootAfterConsume = await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: {} });
    assert.equal(bootAfterConsume.json.hasPendingIntent, false);
  });

  it('notifies pillBridge on every state mutation and calls setEnabled when toggling composerPillEnabled', async () => {
    const dataDir = makeTempDir();
    const mockBridge = createMockPillBridge(true);
    const studio = createStudioServer({ dataDir, token: 'mut-tok', pillBridge: mockBridge });
    const headers = { 'X-Sidecar-Token': 'mut-tok' };
    const convId = 'conv-pill-notify';

    await studio.inject({ method: 'POST', url: '/api/bootstrap', headers, body: { conversationId: convId } });

    // 1. /api/binding/set
    await studio.inject({
      method: 'POST',
      url: '/api/binding/set',
      headers,
      body: { scope: 'conversation', conversationId: convId, patch: { characterId: 'example-character', userId: 'example-user' } },
    });
    // 2. /api/conversation/reanchor
    await studio.inject({
      method: 'POST',
      url: '/api/conversation/reanchor',
      headers,
      body: { conversationId: convId },
    });
    // 3. /api/favorites/save
    await studio.inject({
      method: 'POST',
      url: '/api/favorites/save',
      headers,
      body: { action: 'add', favorite: { label: '测试组合', characterId: 'example-character', userId: 'example-user', mode: 'companion' } },
    });
    // 4. /api/cards/save
    const created = await studio.inject({
      method: 'POST',
      url: '/api/cards/save',
      headers,
      body: { kind: 'character', createNew: true, meta: { name: '胶囊测试角色' }, body: '测试正文' },
    });
    const newId = created.json.card.id;
    // 5. /api/pair/save
    await studio.inject({
      method: 'POST',
      url: '/api/pair/save',
      headers,
      body: { characterId: newId, userId: 'example-user', body: '关系备注' },
    });
    // 6. /api/avatar/upload
    await studio.inject({
      method: 'POST',
      url: '/api/avatar/upload',
      headers,
      body: { kind: 'character', id: newId, mimeType: 'image/png', base64: TINY_PNG_BASE64 },
    });
    // 7. /api/memory/save
    await studio.inject({
      method: 'POST',
      url: '/api/memory/save',
      headers,
      body: { target: 'shared', conversationId: convId, userId: 'example-user', content: '偏好清晰测试' },
    });
    // 8. /api/cards/delete
    await studio.inject({
      method: 'POST',
      url: '/api/cards/delete',
      headers,
      body: { kind: 'character', id: newId },
    });
    // 9. /api/settings/save toggling composerPillEnabled
    const disableRes = await studio.inject({
      method: 'POST',
      url: '/api/settings/save',
      headers,
      body: { patch: { composerPillEnabled: false } },
    });
    assert.equal(disableRes.status, 200);
    assert.equal(disableRes.json.pillStatus.enabled, false);
    assert.equal(disableRes.json.pillStatus.state, 'disabled');

    const enableRes = await studio.inject({
      method: 'POST',
      url: '/api/settings/save',
      headers,
      body: { patch: { composerPillEnabled: true } },
    });
    assert.equal(enableRes.status, 200);
    assert.equal(enableRes.json.pillStatus.enabled, true);

    assert.deepEqual(mockBridge.setEnabledCalls, [false, true]);

    const notifiedRoutes = mockBridge.stateEvents.map((e) => e.route);
    for (const expected of [
      '/api/binding/set',
      '/api/conversation/reanchor',
      '/api/favorites/save',
      '/api/cards/save',
      '/api/pair/save',
      '/api/avatar/upload',
      '/api/memory/save',
      '/api/cards/delete',
      '/api/settings/save',
    ]) {
      assert.ok(notifiedRoutes.includes(expected), `Expected notifyStateChanged for ${expected}`);
    }
  });

  it('startManagedSidecar wires createPillBridge non-blocking and stops bridge on SIGINT/SIGTERM', async () => {
    const dataDir = makeTempDir();
    const fakeProc = new EventEmitter();
    let createdArgs = null;
    let stopCount = 0;
    let startCalled = false;

    class MockResponse {
      constructor(body, opts = {}) {
        this.body = body;
        this.contentType = opts.contentType || 'text/plain';
        this.status = opts.status || 200;
        this.headers = opts.headers || {};
      }
    }
    class MockSidecarApp {
      constructor() {
        this.config = { conversationId: 'conv-managed-pill' };
        this.pages = new Map();
        this.routes = new Map();
      }
      page(p, h) {
        this.pages.set(p, h);
      }
      api(p, h, m = 'GET') {
        this.routes.set(`${m.toUpperCase()} ${p}`, h);
      }
      run() {
        return Promise.resolve();
      }
    }

    const app = await startManagedSidecar({
      dataDir,
      env: {
        ANTIGRAVITY_SIDECAR_WEB_PORT: '19889',
        ANTIGRAVITY_SIDECAR_UI_TOKEN: 'managed-pill-secret',
      },
      loadSdk: async () => ({ SidecarApp: MockSidecarApp, Response: MockResponse }),
      processRef: fakeProc,
      createPillBridgeImpl: (args) => {
        createdArgs = args;
        return {
          start() {
            startCalled = true;
            // Even a rejecting async start must never crash or delay startManagedSidecar
            return Promise.reject(new Error('CDP unavailable'));
          },
          stop() {
            stopCount += 1;
            return Promise.resolve();
          },
          setEnabled: async () => ({}),
          reattach: async () => ({ enabled: true, state: 'active', cdpPort: 36139 }),
          getStatus: () => ({ enabled: true, state: 'standby', cdpPort: null, targetCount: 0, connectedClients: 0, lastError: '', lastAttachAt: null }),
          notifyStateChanged() {},
          peekIntent: () => null,
          consumeIntent: () => null,
        };
      },
    });

    assert.ok(createdArgs);
    assert.equal(createdArgs.enabled, true);
    assert.equal(startCalled, true);
    assert.ok(app.pillBridge);
    assert.ok(app.routes.has('POST /api/pill/status'));
    assert.ok(app.routes.has('POST /api/intent/consume'));

    const statusRes = await app.routes.get('POST /api/pill/status')({ action: 'reattach' });
    assert.equal(statusRes.ok, true);
    assert.equal(statusRes.pillStatus.state, 'active');

    fakeProc.emit('SIGTERM');
    assert.equal(stopCount, 1);
  });

  it('frontend applies studio intents (library new/edit, journal, settings, stage) and renders live pill status', async () => {
    const html = fs.readFileSync(path.resolve('sidecars/soul_studio/web/index.html'), 'utf8');
    const js = fs.readFileSync(path.resolve('sidecars/soul_studio/web/app.mjs'), 'utf8');
    const htmlIds = [...new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))];
    const dataDir = makeTempDir();
    const mockBridge = createMockPillBridge(true);
    mockBridge.setIntent({ tab: 'library', action: 'new', kind: 'user' });
    const studio = createStudioServer({ dataDir, token: 'ui-ab-tok', pillBridge: mockBridge });

    const focusedIds = [];
    function makeMockElement(id = '', dataset = {}) {
      const classes = new Set();
      const listeners = new Map();
      return {
        id,
        hidden: false,
        disabled: false,
        checked: false,
        value: '',
        title: '',
        textContent: '',
        innerHTML: '',
        dataset: { ...dataset },
        style: { setProperty() {}, getPropertyValue: () => '' },
        classList: {
          add: (...c) => c.forEach((x) => classes.add(x)),
          remove: (...c) => c.forEach((x) => classes.delete(x)),
          toggle: (c, force) => {
            if (force === undefined) {
              if (classes.has(c)) classes.delete(c);
              else classes.add(c);
            } else if (force) classes.add(c);
            else classes.delete(c);
          },
          contains: (c) => classes.has(c),
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
          for (const fn of listeners.get(evt.type) || []) fn(evt);
        },
        setAttribute() {},
        focus() {
          focusedIds.push(id);
        },
        select() {},
        setSelectionRange() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
    }

    const elements = new Map();
    for (const id of htmlIds) {
      elements.set(id, makeMockElement(id));
    }
    const tabPanels = ['stage', 'library', 'journal', 'settings'].map((tab) => {
      const el = elements.get(`panel-${tab}`);
      el.dataset.panel = tab;
      el.hidden = tab !== 'stage';
      return el;
    });
    const tabBtns = ['stage', 'library', 'journal', 'settings'].map((tab) =>
      makeMockElement(`tab-btn-mock-${tab}`, { tab }),
    );
    const timers = [];
    const winListeners = new Map();

    const documentObj = {
      hidden: false,
      activeElement: null,
      documentElement: makeMockElement('html'),
      body: { appendChild() {}, removeChild() {} },
      getElementById: (id) => elements.get(id) || null,
      querySelector: (sel) => (sel === '.tab-bar' ? makeMockElement('tab-bar') : null),
      querySelectorAll: (sel) => {
        if (sel === '.tab-panel') return tabPanels;
        if (sel === '.tab-btn') return tabBtns;
        return [];
      },
      createElement: () => makeMockElement('tmp'),
      addEventListener() {},
    };

    const sidecarFetch = async (route, init) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      const res = await studio.inject({
        method: init?.method || 'POST',
        url: route,
        headers: init?.headers || {},
        body,
      });
      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        json: async () => res.json,
      };
    };

    const windowObj = {
      innerWidth: 960,
      innerHeight: 800,
      location: { search: '?token=ui-ab-tok&conversationId=conv-ui-intent', reload() {} },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      sidecar: {
        conversationId: 'conv-ui-intent',
        fetch: sidecarFetch,
        getWorkspaceUris: () => Promise.resolve([]),
        onWorkspaceChange: () => () => {},
      },
      fetch: sidecarFetch,
    };

    const ctx = vm.createContext({
      window: windowObj,
      document: documentObj,
      navigator: {},
      URL,
      URLSearchParams,
      Headers,
      AbortController,
      Event: class {
        constructor(type) {
          this.type = type;
        }
      },
      MutationObserver: class {
        observe() {}
      },
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      setTimeout: (fn, ms) => {
        const t = setTimeout(fn, ms);
        timers.push({ kind: 'timeout', handle: t });
        return t;
      },
      clearTimeout,
      setInterval: (fn, ms) => {
        const t = setInterval(fn, ms);
        timers.push({ kind: 'interval', handle: t });
        return t;
      },
      clearInterval,
      console,
    });

    try {
      vm.runInContext(js, ctx, { filename: 'app.mjs' });
      await new Promise((r) => setTimeout(r, 80));

      // Initial bootstrap consumed pending { tab: 'library', action: 'new', kind: 'user' }
      assert.equal(elements.get('panel-library').hidden, false);
      assert.equal(elements.get('panel-stage').hidden, true);
      assert.equal(elements.get('editor-kind-tag').textContent, '用户人格卡');
      assert.equal(elements.get('ai-gen-card').hidden, false);
      assert.equal(elements.get('manual-editor-body').hidden, true);
      assert.ok(focusedIds.includes('ai-gen-prompt'), 'library new intent should focus #ai-gen-prompt');
      assert.equal(elements.get('header-delivery-pill').textContent, '原版 · 零注入');

      // Toggling manual editor reveals form and focuses #field-card-name
      focusedIds.length = 0;
      elements.get('btn-toggle-manual-editor').dispatchEvent({ type: 'click' });
      assert.equal(elements.get('manual-editor-body').hidden, false);
      assert.ok(focusedIds.includes('field-card-name'));

      // Submitting AI generation calls /_sidecar/send-message (fallback to copy if unreachable)
      elements.get('ai-gen-prompt').value = '一位严谨温柔的金融分析师';
      elements.get('ai-gen-prompt').dispatchEvent({ type: 'input', target: elements.get('ai-gen-prompt') });
      elements.get('btn-ai-gen-submit').dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 40));

      // Focus event picks up { tab: 'library', action: 'edit', kind: 'character', id: 'example-character' }
      focusedIds.length = 0;
      mockBridge.setIntent({ tab: 'library', action: 'edit', kind: 'character', id: 'example-character' });
      for (const fn of winListeners.get('focus') || []) fn();
      await new Promise((r) => setTimeout(r, 60));

      assert.equal(elements.get('panel-library').hidden, false);
      assert.equal(elements.get('ai-gen-card').hidden, true);
      assert.equal(elements.get('manual-editor-body').hidden, false);
      assert.equal(elements.get('editor-kind-tag').textContent, '模型人格卡');
      assert.equal(elements.get('editor-id-label').textContent, 'example-character');
      assert.ok(focusedIds.includes('field-card-body'), 'library edit intent should focus #field-card-body');

      // Focus picks up journal -> settings -> stage intents
      mockBridge.setIntent({ tab: 'journal' });
      for (const fn of winListeners.get('focus') || []) fn();
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(elements.get('panel-journal').hidden, false);

      mockBridge.setIntent({ tab: 'settings' });
      for (const fn of winListeners.get('focus') || []) fn();
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(elements.get('panel-settings').hidden, false);
      assert.equal(elements.get('pill-status-badge').textContent, '待机（未检测到 CDP）');

      // Clicking #btn-pill-reattach invokes POST /api/pill/status { action: 'reattach' } and updates badge
      elements.get('btn-pill-reattach').dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(mockBridge.reattachCalls, 1);
      assert.equal(elements.get('pill-status-badge').textContent, '已挂载（端口 36139）');
      assert.equal(elements.get('pill-status-badge').dataset.state, 'active');

      // Stage intent
      mockBridge.setIntent({ tab: 'stage' });
      for (const fn of winListeners.get('focus') || []) fn();
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(elements.get('panel-stage').hidden, false);

      // Verify /api/cards/stage-reference + /api/reference?file=...
      const stagedRef = await studio.inject({
        method: 'POST',
        url: '/api/cards/stage-reference',
        headers: { 'X-Sidecar-Token': 'ui-ab-tok' },
        body: { mimeType: 'image/png', base64: TINY_PNG_BASE64 },
      });
      assert.equal(stagedRef.status, 200);
      assert.match(stagedRef.json.fileName, /^ref_\d+_[a-f0-9]{8}\.png$/);
      const refGet = await studio.inject({ method: 'GET', url: stagedRef.json.url });
      assert.equal(refGet.status, 200);
      assert.equal(refGet.contentType, 'image/png');
      const refBad = await studio.inject({ method: 'GET', url: '/api/reference?file=../evil.png' });
      assert.equal(refBad.status, 400);
    } finally {
      for (const t of timers) {
        if (t.kind === 'interval') clearInterval(t.handle);
        else clearTimeout(t.handle);
      }
    }
  });
});
