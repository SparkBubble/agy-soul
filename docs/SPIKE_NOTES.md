# Antigravity host observations for Soul Studio

These measurements describe specific 2.36.0 and 2.37.0 builds. The original examples are retained for comparison. Use [Architecture](./ARCHITECTURE.md) for current behavior and [Workflow](./WORKFLOW.md) for commands.

| Historical observation | Current implementation |
| --- | --- |
| L4 accepted an inline badge in the first 2.36.0 probe. | Native collapsible is the default. The [metadata incident](./BUGFIX_PREINVOCATION_METADATA_PANIC.md) covers macOS 2.36.0 and the 2.37.0 regression. |
| L2 and L6 used SQLite for checkpoints and child conversations. | [PreInvocation](../hooks/inject.mjs) can also use the host flag, transcript and step count when SQLite is unavailable. |
| Section 5.2 demonstrated symlink discovery. | The [installer](../scripts/install.mjs) produces a copy and can migrate a legacy link. |
| The sample manifest used `on-failure` and links assumed a standard name. | The [current manifest](../sidecars/soul_studio/sidecar.json) uses `always` to support clean exits during updates. Links use the installed name, including marketplace prefixes. |

## Original environment

> **Date**: 2026-11-29 · **Host Runtime**: Google Antigravity `hub-2.36.0` · **CLI**: `agy 1.5.17` · **Node.js**: `v26.13.1`
>
> **Legend**: `[VERIFIED LIVE]` = empirically observed via live probe on this machine · `[VERIFIED VIA DOCS/CLI/REF]` = confirmed from bundled `hub-2.36.0` skills/docs, `agy` CLI, or installed reference plugins (`agy-wallpaper-prism`, `agy-capsule`, built-in `swarm`) · `[NEEDS USER VISUAL CHECK]` = protocol/code verified, final Electron UI rendering to confirm visually in Stage 3.

---

## Observations L1–L11

These observations clarified the [original design](./PLAN.md). Where the later 2.37.0 addendum differs, the addendum records the newer evidence.

| Lock # | Owner(s) | Locked Contract | Tag |
| :--- | :--- | :--- | :--- |
| **L1** | `hook-worker` | **`invocationNum` is 0-indexed and resets to `0` on every new turn**, incrementing `0 → 1 → 2…` across same-turn tool calls. Lock `isNewUserTurn = (payload.invocationNum == null ? true : Number(payload.invocationNum) === 0)`. When `H === runtime.hash` and no P1/P2 trigger and `invocationNum > 0`, return `{}` with **zero disk write** to `runtime/<convId>.json`. | `[VERIFIED LIVE]` |
| **L2** | `hook-worker`, `core-worker` | **`/compact` does NOT reset `initialNumSteps` to 0** — it appends a `CHECKPOINT` step (`step_type = 23` in SQLite `steps`, `{"source":"SYSTEM","type":"CHECKPOINT","status":"DONE","step_index":N}` in `transcript_full.jsonl`). Lock **dual compaction detection**: (1) read latest checkpoint marker `"checkpoint:<idx>"` via fast read-only `node:sqlite` query (`SELECT idx FROM steps WHERE step_type = 23 ORDER BY idx DESC LIMIT 1`, `<1ms`) with fallback to scanning `payload.transcriptPath` for `"type":"CHECKPOINT"` (covers unit tests & non-SQLite envs), comparing against `runtime.lastCompactMarker`; (2) keep `initialNumSteps < runtime.lastStepCount` as secondary fallback. | `[VERIFIED LIVE]` |
| **L3** | `hook-worker` | **`hooks.json` MUST sit at the plugin root (`hooks.json`) and MUST use relative command paths** (`"command": "node ./hooks/inject.mjs"`, `"command": "node ./hooks/reflect-signal.mjs"`). Do **NOT** put `hooks.json` under `hooks/` and do **NOT** use `${PLUGIN_ROOT}` or `$PLUGIN_ROOT` in `command` — both emit warnings that fail `agy plugin validate --strict`. | `[VERIFIED LIVE]` |
| **L4** | `hook-worker` | The nested output shape is `injectSteps[].systemMessage.systemMessage`. An optional `metadata.user_markdown` worked in the original 2.36.0 probe. Apply the version and platform exceptions in section 6.2 before emitting metadata. | `[VERIFIED LIVE]` + `[NEEDS USER VISUAL CHECK]` |
| **L5** | `hook-worker`, `memory-worker` | **Minimal Hook `process.env`**: Hooks ONLY receive `ANTIGRAVITY_CONVERSATION_ID`, `PLUGIN_ROOT`, `PLUGIN_DATA` (NOT `ANTIGRAVITY_APP_DATA_DIR`, `ANTIGRAVITY_LS_ADDRESS`, or `ANTIGRAVITY_CSRF_TOKEN`). Derive `appDataDir` via `dirname(dirname(payload.artifactDirectoryPath))` → fallback `dirname(dirname(process.env.PLUGIN_DATA))` → fallback `~/.gemini/antigravity`. | `[VERIFIED LIVE]` |
| **L6** | `hook-worker` | **Subagent / Swarm Worker Guard (`applyToSubagents: false`)**: On `hub-2.36.0`, native swarm workers do not fire plugin hooks at all, AND for any child/subagent conversation where hooks do run, read `<appDataDir>/conversations/<convId>.db` read-only via `node:sqlite` (`<1ms`) and inspect `trajectory_metadata_blob` (`id='main'`) protobuf fields **`5` (`parent_conversation_id`)** and **`8` (`subagent_spec`)**. If `(hasField5 \|\| hasField8) && !settings.applyToSubagents && !bindings.conversations?.[convId]`, short-circuit to `{}` with zero `runtime/` write. Support deterministic test injection (`payload.isSubagent` or `AGY_SOUL_DB_DIR` override) for `test/inject.test.mjs`. | `[VERIFIED LIVE]` |
| **L7** | `pkg-worker` | **`plugin.json` MUST include `"version"` (e.g. `"0.1.0"`) and `"logo": "assets/logo.svg"`** to pass `agy plugin validate --strict --json` with `findings: []` (missing `version` is a strict-failing warning; missing `logo` is a note; unknown top-level fields and >3 `suggestedPrompts` are strict-failing warnings). | `[VERIFIED LIVE]` |
| **L8** | `pkg-worker` | **`skills/soul/SKILL.md` frontmatter `name` MUST exactly equal `"soul"`** (matching folder name `skills/soul/`, else strict warning). Use `[Soul Studio](sidecar://agy-soul/soul_studio/)` to open the aux pane and `[agy-soul](customization://agy-soul)` for plugin management (never `plugin://`). | `[VERIFIED VIA DOCS/CLI/REF]` |
| **L9** | `studio-worker` | **`sidecar_sdk` is ONLY resolvable when spawned by AGY** (injected via runtime `NODE_PATH`). `sidecars/soul_studio/main.mjs` MUST load `sidecar_sdk` via **dynamic `await import('sidecar_sdk')`** (never static top-level import), and provide a zero-dependency `node:http` fallback server + `/preload.js` dev shim + in-process `inject()` helper for `--dev` mode and `test/studio-api.test.mjs`. In managed mode (`ANTIGRAVITY_SIDECAR_WEB_PORT` without `--dev`), refuse to start `SidecarApp` if `ANTIGRAVITY_SIDECAR_UI_TOKEN` is blank. | `[VERIFIED VIA DOCS/CLI/REF]` |
| **L10** | `studio-worker` | **All mutating/business Sidecar routes MUST be `POST`** (SDK skips `X-Sidecar-Token` auth on `GET`). Call `installAsyncHostRoutes(app)` **immediately after `app.run()`** in `host_bridge.mjs` to replace the SDK's blocking `execFileSync('agentapi', ...)` `/_sidecar/*` routes, and install `installEpipeGuard()` at startup. Lock iframe viewport (`html, body, #app { width: 100%; height: 100%; margin: 0; overflow: hidden; }`), follow `:root` host CSS tokens, pause polling when `document.hidden \|\| window.innerWidth === 0 \|\| window.innerHeight === 0`, and re-sync `window.sidecar?.conversationId` dynamically. | `[VERIFIED VIA DOCS/CLI/REF]` |
| **L11** | `memory-worker` | **`Stop` hook `executionNum` is 0-indexed (`0` on normal turn)** and `terminationReason === "NO_TOOL_CALL"` on normal completion. For Phase 2 Flashback in `inject.mjs`, note that system/agentapi follow-ups keep `lastUserInput` unchanged — guard flashback with `isNewUserTurn && lastUserInput && lastUserInput !== runtime.lastUserInput` (in addition to `runtime.flashedMemoryIds` dedupe). | `[VERIFIED LIVE]` |

---

## 1. Environment & CLI Baseline

- **Node.js**: `v26.13.1` at `/usr/bin/node` (includes built-in `node:test` and built-in `node:sqlite` `DatabaseSync`). `[VERIFIED LIVE]`
- **Antigravity CLI**: `/usr/bin/agy` version `1.5.17`. `[VERIFIED LIVE]`
- **Antigravity Language Server**: `ANTIGRAVITY_LS_VERSION=hub-2.36.0`, `ANTIGRAVITY_AGENTAPI_EXE=/opt/Antigravity/resources/bin/language_server`. `[VERIFIED LIVE]`
- **Repository state** (`<repo-root>`): Not initialized as a Git repo yet (`git status` reports not a git repository). Currently contains only `docs/PLAN.md` and `docs/SPIKE_NOTES.md`. `[VERIFIED LIVE]`
- **Available `agy plugin` commands**: `list [--json]`, `import [source]`, `install <target>`, `uninstall <name>`, `enable <name>`, `disable <name>`, `validate [target] [--strict] [--json]`, `link <mp> <target>`, `help`. `[VERIFIED LIVE]`
  - `agy plugin validate --strict --json` exits `0` only if there are zero errors and zero warnings; `findings: []` requires zero notes too.

---

## 2. `PreInvocation` & `Stop` Hook Contracts

### 2.1 `hooks.json` Format & Loader Rules
- **File location**: Strictly `<plugin_root>/hooks.json`. Placing it at `hooks/hooks.json` is never loaded for native plugins and produces a strict warning. `[VERIFIED LIVE]` `[VERIFIED VIA DOCS/CLI/REF]`
- **Structure**: Top-level JSON object mapping `<hook-name>` → `{ enabled?: boolean, PreInvocation?: Handler[], Stop?: Handler[], ... }`. `[VERIFIED VIA DOCS/CLI/REF]`
  - `PreInvocation`, `PostInvocation`, `SessionStart`, and `Stop` use **flat** arrays of handler objects (no `matcher` wrapper).
  - `PreToolUse` and `PostToolUse` require grouped `{ matcher, hooks: [...] }` wrappers.
- **Handler object**:
  ```json
  {
    "agy-soul": {
      "PreInvocation": [
        {
          "type": "command",
          "command": "node ./hooks/inject.mjs",
          "timeout": 5
        }
      ],
      "Stop": [
        {
          "type": "command",
          "command": "node ./hooks/reflect-signal.mjs",
          "timeout": 5
        }
      ]
    }
  }
  ```
  - `type` defaults to `"command"` (omitting it also validates cleanly).
  - `timeout` is integer seconds (default `30`; use `5` for fast fail-open hooks).
  - Commands execute via `sh -c` with working directory set to the plugin directory (resolved realpath when symlinked).
  - **Do NOT reference `${PLUGIN_ROOT}` or `$PLUGIN_ROOT` in `command`**: `agy plugin validate --strict` emits a warning on both forms (`"older versions of Antigravity don't set ... Hook commands run in the plugin folder, so use ./hooks/..."`). `[VERIFIED LIVE]`

### 2.2 Live Verified `stdin` Payloads & Hook Environment
Captured live on `hub-2.36.0` across a 2-turn conversation (Turn 1: no tools + badge injection; Turn 2: `read_file` tool loop + final reply): `[VERIFIED LIVE]`

**`PreInvocation` `stdin` (10 camelCase keys)**:
```json
{
  "artifactDirectoryPath": "~/.gemini/antigravity/brain/<convId>",
  "conversationId": "<convId>",
  "cwd": "<repo-root>",
  "hookEventName": "PreInvocation",
  "initialNumSteps": 1,
  "invocationNum": 0,
  "lastUserInput": "...",
  "modelName": "gemini-3.5-flash-lite",
  "transcriptPath": "~/.gemini/antigravity/brain/<convId>/.system_generated/logs/transcript_full.jsonl",
  "workspacePaths": ["<repo-root>"]
}
```
- Note: `transcriptPath` points to `transcript_full.jsonl` (not `transcript.jsonl`). `[VERIFIED LIVE]`
- Note: `workspacePath` is resolved from `payload.cwd || payload.workspacePaths?.[0] || ""` (normalized via `path.resolve`).

**`Stop` `stdin` (13 camelCase keys)**:
```json
{
  "artifactDirectoryPath": "~/.gemini/antigravity/brain/<convId>",
  "continuationActive": false,
  "conversationId": "<convId>",
  "cwd": "<repo-root>",
  "error": "",
  "executionNum": 0,
  "fullyIdle": true,
  "hookEventName": "Stop",
  "lastUserInput": "...",
  "modelName": "gemini-3.5-flash-lite",
  "terminationReason": "NO_TOOL_CALL",
  "transcriptPath": "~/.gemini/antigravity/brain/<convId>/.system_generated/logs/transcript_full.jsonl",
  "workspacePaths": ["<repo-root>"]
}
```
- `terminationReason` values documented in `hooks.md`: `"NO_TOOL_CALL"`, `"MAX_INVOCATIONS"`, `"MAX_FORCED_INVOCATIONS"`, `"MAX_TOKEN_BUDGET_EXCEEDED"`, `"ERROR"`, `"USER_CANCELED"`, `"TERMINAL_STEP_TYPE"`, `"TERMINAL_CUSTOM_HOOK"`, `"INJECTED_RESPONSE"`. `[VERIFIED VIA DOCS/CLI/REF]`
- Phase 2 `reflect-signal.mjs` guard: only increment `turnsSinceReflection` when `terminationReason === "NO_TOOL_CALL" && !continuationActive`.

**Observed Hook Process Environment**:
- `ANTIGRAVITY_CONVERSATION_ID`: active conversation UUID.
- `PLUGIN_ROOT`: `~/.gemini/config/plugins/<dir>` (symlink path preserved; `process.cwd()` is realpath).
- `PLUGIN_DATA`: `~/.gemini/antigravity/plugin_data/<dir>`.
- `ANTIGRAVITY_APP_DATA_DIR`, `ANTIGRAVITY_LS_ADDRESS`, `ANTIGRAVITY_CSRF_TOKEN`, `ANTIGRAVITY_PROJECT_ID` are **NOT** present in hook env. Hooks run **outside** the terminal sandbox (direct read access to `~/.gemini/antigravity/conversations/<convId>.db` and `~/.gemini/config/agy-soul/`). `[VERIFIED LIVE]`
- Measured total hook execution time (including SQLite metadata check): `1.16–6.51 ms` (well under the `35 ms` / `20 ms` budget). `[VERIFIED LIVE]`

### 2.3 Observed Multi-Turn & Tool-Loop Progression `[VERIFIED LIVE]`

| Probe Event | `invocationNum` | `initialNumSteps` | `executionNum` | `terminationReason` | Hook Action |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Turn 1, Inv 0 (initial user prompt) | `0` | `1` | — | — | Injected `systemMessage` + `user_markdown` |
| Turn 1, Stop | — | — | `0` | `NO_TOOL_CALL` | `{}` |
| Turn 2, Inv 0 (before `read_file`) | **`0`** | `2` | — | — | `{}` (KV cache read: `8118 / 11436`) |
| Turn 2, Inv 1 (after `read_file`, same turn) | **`1`** | `5` | — | — | `{}` (KV cache read: `8112 / 11602`) |
| Turn 2, Stop | — | — | `0` | `NO_TOOL_CALL` | `{}` |

### 2.4 Locked State-Machine Rules
1. **New Turn vs Same-Turn Tool Loop**:
   - `isNewUserTurn = payload.invocationNum === undefined || payload.invocationNum === null ? true : Number(payload.invocationNum) === 0`.
   - On `invocationNum > 0`: still evaluate P1 (reanchor / mid-turn auto-compact) and P2 (hash changed mid-turn); if steady-state (`H === runtime.hash`), immediately return `{}` with **zero writes** to `runtime/<convId>.json`.
2. **`/compact` Detection**:
   - Empirically verified on an existing compacted conversation on this host: SQLite `steps` contains `step_type = 23` at `idx = 206`, and its corresponding `transcript.jsonl` entry is `{"step_index":206,"source":"SYSTEM","type":"CHECKPOINT","status":"DONE",...}`. Step numbering continues monotonically after compaction (`initialNumSteps` does NOT drop). `[VERIFIED LIVE]`
   - Detection algorithm in `hooks/inject.mjs`:
     1. Query `<appDataDir>/conversations/<convId>.db` (read-only `DatabaseSync`, `timeout: 50`) for `SELECT idx FROM steps WHERE step_type = 23 ORDER BY idx DESC LIMIT 1`. If found, `compactMarker = "checkpoint:" + row.idx`.
     2. If SQLite DB is absent (e.g. unit tests or alternate client), scan `payload.transcriptPath` (tail window / line scan) for the highest `step_index` (or line index) with `type === "CHECKPOINT"` (`source === "SYSTEM"`), yielding `compactMarker = "checkpoint:" + idx`.
     3. `compacted = Boolean(compactMarker && runtime.lastCompactMarker !== compactMarker && runtime.hash !== "") || (Number.isFinite(initialNumSteps) && runtime.lastStepCount > 0 && initialNumSteps < runtime.lastStepCount)`.
     4. Persist `runtime.lastCompactMarker = compactMarker` on every `runtime` write so the same checkpoint never retriggers.
3. **Fail-Open Guarantees**:
   - Wrap the entire entrypoint of `hooks/inject.mjs` and `hooks/reflect-signal.mjs` in `try { ... } catch { process.stdout.write('{}\n'); process.exit(0); }`.
   - Guard empty/malformed stdin JSON, missing/corrupt `bindings.json`/`settings.json`/`runtime/*.json`, locked SQLite DBs, and invalid card files individually so a single bad card degrades cleanly rather than aborting.

---

## 3. `metadata.user_markdown` & Default `chatBadgeStyle`

- **Protocol Contract** (`hooks.md` L329–L335): `PreInvocation` `stdout` accepts:
  ```json
  {
    "injectSteps": [
      {
        "systemMessage": {
          "systemMessage": "<prompt text seen by model>",
          "metadata": {
            "user_markdown": "<markdown shown inline to user; never sent to model>"
          }
        }
      }
    ]
  }
  ```
  `[VERIFIED VIA DOCS/CLI/REF]`
- **Live Delivery Verification**: Injecting the exact object above on `hub-2.36.0` produced **zero errors / zero serialization panics**, and the model (`gemini-3.5-flash-lite`) immediately echoed `[AGY_SOUL_SPIKE_INJECT_OK]` from `systemMessage.systemMessage` in its reply. `[VERIFIED LIVE]`
- The original proposal used `inline_badge`. The current default is `native_collapsible`, which omits `metadata`. See section 6.2 for later tests.
- The original probe confirmed protocol delivery. Light and dark theme appearance still needs a visual check on the target build.

---

## 4. Subagent / Swarm Worker Detection (`applyToSubagents`)

- **Empirical Finding 1 (Swarm Workers)**: Spawning a native swarm worker while our symlinked hook plugin was active and loaded in `GetAllPlugins` triggered **zero** `PreInvocation` / `Stop` executions for the swarm worker, while a top-level conversation fired immediately. `[VERIFIED LIVE]`
- **Empirical Finding 2 (SQLite Trajectory Metadata — `<1 ms`)**: Confirmed identically in `agy-capsule`'s `conversation_db.mjs` (L206–L211) and verified live against 3 real SQLite databases on this machine via `node:sqlite`: `[VERIFIED LIVE]`
  - Top-level conversation (`CreateConversation`): `trajectory_metadata_blob` (`id='main'`) has **neither** field `5` (`parent_conversation_id`) **nor** field `8` (`subagent_spec`).
  - Swarm coordinator: has **neither** field `5` **nor** field `8`.
  - Swarm worker (`spike-worker`): has **field `5` (`36` bytes UUID)** AND **field `8` (`4805` bytes subagent spec)** (`metaFieldKeys: [1,2,3,4,5,6,7,8,10,17,18,25]`).
  - `ConversationService/GetConversation` similarly returns `metadata.parentConversationId` on child conversations (`[VERIFIED LIVE]`), but hooks do not receive LS CSRF credentials, making direct read-only SQLite inspection both faster (`0.8 ms`) and completely self-contained.
- **Locked Guard Logic for `hooks/inject.mjs`**:
  ```js
  function detectSubagent(payload) {
    if (typeof payload.isSubagent === 'boolean') return payload.isSubagent; // deterministic test hook
    const dbPath = resolveConversationDbPath(payload); // <appDataDir>/conversations/<convId>.db (overrideable via AGY_SOUL_DB_DIR)
    // Open read-only DatabaseSync(dbPath, { readOnly: true, timeout: 50 }), query trajectory_metadata_blob WHERE id='main',
    // parse protobuf wire tags: return hasNonEmptyField(meta, 5) || hasNonEmptyField(meta, 8);
    // On any error / missing DB: fail-open return false.
  }
  ```
  - Apply guard: if `detectSubagent(payload) && settings.applyToSubagents === false && !bindings.conversations?.[conversationId]`, immediately emit `{}` and exit `0` without writing `runtime/`.
  - Note: An explicit conversation-level binding in `bindings.conversations[conversationId]` still overrides the guard if the user deliberately binds a persona to that child conversation.

---

## 5. Sidecar, Manifest, Skill & Validation Contract

### 5.1 `plugin.json` Schema & `agy plugin validate --strict` Quirks `[VERIFIED LIVE]` `[VERIFIED VIA DOCS/CLI/REF]`
Allowed top-level fields (`plugin/SKILL.md` L228–L266): `name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts`, `author`, `homepage`, `repository`, `disabled`.

Verified strict validator behaviors (`agy plugin validate <dir> --strict --json`):
- **Missing `version`** → `warning` (fails `--strict`). Use the intended release version in `plugin.json`. The original probe used `"version": "0.1.0"`.
- **Missing `logo`** → `note` (keeps `findings` non-empty). **Must include `"logo": "assets/logo.svg"`** (relative path; `.svg`/`.png`/`.jpg`/`.webp`; 128×128 square, transparent bg, ~10% margin).
- **Unknown top-level field** → `warning` (fails `--strict`).
- **`suggestedPrompts.length > 3`** → `warning` (fails `--strict`). Keep **exactly 3** non-empty prompts.
- **`skills/<dir>/SKILL.md` `name` ≠ `<dir>`** → `warning` (fails `--strict`). `skills/soul/SKILL.md` must declare `name: soul`.
- **`hooks.json` inside `hooks/hooks.json`** → `warning` (never loaded; fails `--strict`). Must be at plugin root.
- **`${PLUGIN_ROOT}` or `$PLUGIN_ROOT` in `hooks.json` `command`** → `warning` (fails `--strict`). Use relative `./hooks/...`.
- **Full skeleton validation** (`plugin.json` + `assets/logo.svg` + `hooks.json` + `sidecars/soul_studio/sidecar.json` + `skills/soul/SKILL.md`): exited `0` with `"findings": []` and `"components": { "agents": 0, "hooks": 1, "mcpServers": 0, "rules": 0, "sidecars": 1, "skills": 1 }`. `[VERIFIED LIVE]`

### 5.2 Symlink Discovery `[VERIFIED LIVE]`
- Symlinking a plugin directory at `~/.gemini/config/plugins/<name>` is discovered cleanly by:
  - `agy plugin list --json` (reported `enabled: true`, `version`, `hooks: [...]`)
  - Live `LanguageServerService/GetAllPlugins` (reported `disabled: false`, `isGlobal: true`, `hooks: true`, `hooksLen: 307`)
  - Live `PreInvocation` and `Stop` hook execution in the language server.
- Note: Newly added plugins/hooks take effect on the **next new turn / new conversation** (not mid-turn between tool calls). `[VERIFIED LIVE]`

### 5.3 `sidecars/soul_studio/sidecar.json` & `skills/soul/SKILL.md` `[VERIFIED VIA DOCS/CLI/REF]`
The following reference manifest records the original probe. The current manifest uses `restart_policy: "always"`.
```json
{
  "command": "node",
  "args": ["main.mjs"],
  "restart_policy": "on-failure",
  "display_name": "Soul Studio",
  "description": "Zero-token persona studio and soul memory journal for Antigravity.",
  "has_web_ui": true,
  "agent_permissions": {
    "allows_user_interactions": false
  },
  "ui_config": {
    "display_name": "Soul Studio",
    "views": [
      {
        "path": "/",
        "entrypoint": "SIDECAR_UI_ENTRYPOINT_AUX_PANE",
        "title": "Soul Studio"
      }
    ]
  }
}
```
- **Skill pill URI**: `[Soul Studio](sidecar://agy-soul/soul_studio/)` (plugin sidecar ID is `<plugin-dir>/<sidecar-dir>`, followed by view `path` `/`).
- **Customizations link**: `[Soul Studio](customization://agy-soul)` (keyed on install directory name; never `plugin://`).

### 5.4 Sidecar Runtime, `SidecarApp` Auth, `host_bridge.mjs` & Aux Pane UI `[VERIFIED VIA DOCS/CLI/REF]`
Verified from `agy-capsule` (`server.mjs`, `host_bridge.mjs`, `sidebar_ui.mjs`), `agy-wallpaper-prism` (`main.mjs`, `index.html`), and built-in `swarm` (`main.mjs`, `index.html`, `styles.css`, `app.js`):

1. **Managed Env Vars Supplied by Host**:
   - `ANTIGRAVITY_SIDECAR_WEB_PORT`: loopback HTTP port assigned by host.
   - `ANTIGRAVITY_SIDECAR_UI_TOKEN`: secret token required in `X-Sidecar-Token` header on `POST` requests.
   - `ANTIGRAVITY_EXECUTABLE_DATA_DIR`: `<appData>/sidecar_data/<plugin>/<sidecar>/data` (note: distinct from hook's `PLUGIN_DATA`, confirming why `agy-soul` unifies user storage at `~/.gemini/config/agy-soul/` with `AGY_SOUL_DATA_DIR` override).
   - `ANTIGRAVITY_AGENTAPI_EXE`: `/opt/Antigravity/resources/bin/language_server` (invoked as `execFile(exe, ['agentapi', ...args])`).
   - `NODE_PATH`: injected by AGY sidecar spawner so `import('sidecar_sdk')` resolves.
2. **SDK Auth & Dynamic Import**:
   - `SidecarApp` skips `X-Sidecar-Token` auth for `GET` requests, and skips auth for ALL methods if `ANTIGRAVITY_SIDECAR_UI_TOKEN` is absent.
   - Therefore: (a) **every business route MUST use `POST`** (only static assets `/`, `/styles.css`, `/app.mjs` and read-only whitelisted `/api/avatar?file=...` used `GET` in this probe. The current pane also reads `/api/market/avatar?key=...`); (b) in managed mode (`ANTIGRAVITY_SIDECAR_WEB_PORT` without `--dev`), refuse to start if `ANTIGRAVITY_SIDECAR_UI_TOKEN` is empty; (c) dynamically `await import('sidecar_sdk')` inside `startManagedSidecar()` so `--dev` mode and `node --test` work seamlessly outside AGY using a built-in `node:http` fallback server + `/preload.js` dev shim + in-process `inject()` helper.
3. **Why `host_bridge.mjs` + EPIPE Guard Are Required**:
   - `sidecar_sdk`'s `app.run()` registers built-in `/_sidecar/send-message`, `/_sidecar/new-conversation`, and `/_sidecar/get-conversation-metadata` handlers using synchronous `execFileSync('agentapi', ...)`. The host preload calls `get-conversation-metadata` on every conversation switch, which can freeze the Node event loop for up to ~20s. Calling `installAsyncHostRoutes(app)` **immediately after `app.run()`** replaces those handlers with async `execFile`.
   - The host may close stdio pipes; `installEpipeGuard()` suppresses `err?.code === 'EPIPE'` on `process.stdout`, `process.stderr`, `uncaughtException`, and `unhandledRejection` so the sidecar stays alive cleanly.
4. **Aux Pane Frontend Contract (`web/`)**:
   - Include `<script src="/preload.js"></script>` in `<head>` (provided automatically by `SidecarApp`; served as a lightweight shim by `main.mjs` in `--dev` mode).
   - **Viewport lock**: `html, body, #app { width: 100%; height: 100%; margin: 0; padding: 0; overflow: hidden; }` (with inner scrollable region) prevents the aux pane auto-height ~197px collapse bug.
   - **Host CSS theme variables synced onto `:root` by `preload.js`**:
     - Surfaces: `--background`, `--card`, `--secondary`, `--muted`
     - Text: `--foreground`, `--secondary-foreground`, `--muted-foreground`, `--placeholder`, `--code-foreground`
     - Borders & Accents: `--border`, `--card-border`, `--primary`, `--primary-foreground`, `--error`
     - Typography: `--font-family`, `--editor-font-family`
     - Derive `data-theme="dark"|"light"` from `--background` luminance on boot and via `MutationObserver` on `document.documentElement` (`attributeFilter: ['style']`).
   - **Conversation Tracking & Auth Fetch**:
     - Read active conversation via `window.sidecar?.conversationId || new URLSearchParams(location.search).get('conversationId') || ''`. Poll / re-sync on interval, `visibilitychange`, and `focus` (pausing when `document.hidden || window.innerWidth === 0 || window.innerHeight === 0` because closed/pre-warmed aux pane iframes stay mounted at `0×0`).
     - Send `POST` calls via `(window.sidecar?.fetch || fetch)(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Sidecar-Token': token } : {}) }, body: JSON.stringify(payload) })` where `token = new URLSearchParams(location.search).get('token') || window.sidecar?.token || ''`.
   - **Sandbox iframe note**: Host sidecar iframes omit `allow-downloads`, so avoid relying on `<a download>` for core flows; copy-to-clipboard / inline editors work cleanly.

---

## 6. Stage 0 Addendum — Antigravity `2.37.0` Live Probe Findings (`2026-12-01`)

> **Host Runtime**: Google Antigravity `hub-2.37.0` · **Electron**: `44.9.1` · **Chrome**: `152.0.7977.167`

### 6.1 Host Version Detection Sources `[VERIFIED LIVE]`
- **Process Env (Sidecar / Host)**:
  - `ANTIGRAVITY_LS_VERSION="hub-2.37.0"`
  - `ANTIGRAVITY_LS_ADDRESS="localhost:41519"`
  - `ANTIGRAVITY_APP_DATA_DIR="~/.gemini/antigravity"`
  - `ANTIGRAVITY_AGENTAPI_EXE="/opt/Antigravity/resources/bin/language_server"`
  - `AGY_BROWSER_ACTIVE_PORT_FILE="~/.config/Antigravity/DevToolsActivePort"`
- **Daemon JSON (`<appDataDir>/daemon/hub_*.json`)**:
  - Active hub file matching `ANTIGRAVITY_LS_ADDRESS` port (`hub_41519.json`): `{ pid, httpsPort, httpPort, lsVersion: "2.37.0", csrfToken }`.
  - **Gotcha**: Stale `hub_*.json` files from older Antigravity versions (e.g. `2.31.0`, `2.35.0`) may persist in `daemon/`. `core/host-compat.mjs` must match `hub_<lsPort>.json` first, and when scanning fallback files must verify a live PID (`process.kill(pid, 0)`) and newest `mtime` — never alphabetical order.
- **Install Dir (`/opt/Antigravity/`)**:
  - `/opt/Antigravity/resources/app/` does **not** exist (`ENOENT`); resources are packed inside `app.asar`.
  - **Gotcha**: `/opt/Antigravity/version` contains the **Electron** version (`44.9.1`), NOT Antigravity's version; never parse it as host version.
- **CDP `/json/version`**:
  - `User-Agent` includes `Antigravity/2.37.0 Chrome/152.0.7977.167 Electron/44.9.1`.

### 6.2 `PreInvocation` `metadata.user_markdown` Regression & SQLite Invariants `[VERIFIED LIVE]`
- **Regression on `2.37.0`**: Returning `systemMessage.metadata.user_markdown` from `PreInvocation` triggers a host-side `utils.ScrubInternalFields` panic on `map<string, string>`, dropping the entire injected step even though `hooks/inject.mjs` already wrote `runtime/<convId>.json` (`active: true`, `hash`).
- **Contract Amendment (overrides L4 default)**:
  - Default `settings.chatBadgeStyle` is now `'native_collapsible'` (omits `metadata` completely).
  - `core/host-compat.mjs` automatically enforces `allowMetadata = false` on `2.37.0` (all platforms) and `2.36.0` on macOS (`darwin`, verified `hub-2.36.0` `ScrubInternalFields` panic) even when legacy `settings.json` has `chatBadgeStyle: 'inline_badge'`, while preserving `'inline_badge'` on non-darwin `2.36.x`.
  - `runtime/<convId>.json` tracks `lastDeliveryMode` (`'' | 'plain' | 'metadata'`), `lastFullInjectStep`, `lastFullInjectVerified`, and `dropRetryCount`: active legacy sessions upgraded onto affected hosts self-heal (`reason = 'recover'`), and any unverified injection confirmed `'missing'` in `transcriptPath` triggers one bounded metadata-free auto-retry (`reason = 'retry'`).
  - `hooks.json` launches `PreInvocation` with `node --no-warnings=ExperimentalWarning ./hooks/inject.mjs` to keep `language_server.log` free of Node 22 SQLite `ExperimentalWarning` noise on every step.
- **SQLite Invariants Confirmed Unchanged on `2.37.0`**:
  - `steps.step_type = 23` still marks `/compact` checkpoints (Lock L2).
  - `trajectory_metadata_blob` (`id = 'main'`) still uses protobuf field `5` (`parent_conversation_id`) and field `8` (`subagent_spec`) for subagent detection (Lock L6).

### 6.3 Live `2.37.0` Host DOM Selectors & UI Entrypoint Convergence `[VERIFIED LIVE]`
- **Entrypoint Convergence**: Removed left sidebar full-pane `/studio` (`SIDECAR_UI_ENTRYPOINT_SIDEBAR`); `sidecar.json` declares ONLY `SIDECAR_UI_ENTRYPOINT_AUX_PANE` at `/`.
- **Top-Right `···` (More actions) Button on `2.37.0`**:
  - Exact selector: `button[data-testid="titlebar-more-actions"]` (`aria-label="More actions"`, `aria-haspopup="menu"`), nested under `div[data-testid="pane-titlebar-toolbar"]` inside `div[data-testid="aux-pane-split"]`.
  - Adjacent toolbar buttons: `button[data-testid="toggle-overview-panel"]` and `button[data-testid="toggle-aux-sidebar"]`.
  - **Decoy Guard**: Floating `div[data-testid="overview-panel"]` also contains `"Plugins"` text; automated menu clicks must scope strictly to opened Base UI `[role="menu"]` portals and exclude `[data-testid="overview-panel"]` and `[data-testid="conversation-view"]`.
- **Composer Footer & Conversation View**:
  - `.agy-composer-footer` and `[data-testid="conversation-view"][data-cascade-id]` remain identical on `2.37.0`.
  - Sidecar iframes render as `iframe[data-testid="sidecar-iframe"]` with `src="plugin://<plugin>--<sidecar>-<port>/?token=...&conversationId=<uuid>"`.
