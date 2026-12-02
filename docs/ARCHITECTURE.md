# `agy-soul` Living Architecture Guide

This document describes the **current** architecture, module boundaries, data contracts, and runtime mechanics of `agy-soul`. For empirical Antigravity host protocol findings (Locks L1–L11 and `2.37.0` probes), see [`docs/SPIKE_NOTES.md`](./SPIKE_NOTES.md).

---

## 1. Repository & Runtime Map

```text
agy-soul/
├── plugin.json                         # Manifest (version, logo, <=3 suggestedPrompts, valid keys only)
├── hooks.json                          # Root hook registry (PreInvocation + Stop, relative ./hooks/ paths)
├── assets/logo.svg                     # 128x128 transparent high-contrast logo
├── core/                               # Zero-dependency Node.js ESM shared logic
│   ├── paths.mjs                       # Unified dataDir, dynamic plugin name, cross-platform workspace path matching
│   ├── atomic-fs.mjs                   # Atomic writes (same-dir temp + rename with Windows lock retry) & path safety
│   ├── yaml-md.mjs                     # Free-form Markdown + line-0 JSON-quoted YAML frontmatter (preserves body `---`)
│   ├── store.mjs                       # Cards, pairs, avatars, bindings, pendingDraft, favorites, settings, runtime, seeding
│   ├── resolver.mjs                    # 3-tier tri-state inheritance + SHA-256 content fingerprint
│   ├── temporal.mjs                    # 7 English time bands, ISO date context, graduated reunion cues
│   ├── compiler.mjs                    # English soul protocol, Artifact Purity Shield, macros, transitions, badges, tokens
│   ├── delivery.mjs                    # Transcript-backed delivery verification & ground-truth delivery status
│   ├── memory.mjs                      # 3-layer pure-Markdown memory, budget snapshot, single-shot keyword flashback
│   ├── host-compat.mjs                 # Antigravity host version detection, host-env.json cache, metadata shield
│   ├── updater.mjs                     # Upstream check, secure tarball validation, Windows lock-safe in-place sync
│   └── i18n.mjs                        # Core bilingual dictionary (`en` default, `zh-CN`)
├── hooks/
│   ├── inject.mjs                      # PreInvocation differential injector (<35ms, Fail-Open)
│   └── reflect-signal.mjs              # Stop non-blocking reflection counter (<20ms, Fail-Open)
├── sidecars/soul_studio/
│   ├── sidecar.json                    # Single UI entrypoint: SIDECAR_UI_ENTRYPOINT_AUX_PANE at `/`
│   ├── main.mjs                        # SidecarApp / standalone dev HTTP server, POST /api/*, sync revision, SSE bridge
│   ├── host_bridge.mjs                 # Async replacement for SDK's blocking /_sidecar/* routes + EPIPE guard
│   ├── cdp_pill_bridge.mjs             # Optional Zero-Enable Ephemeral CDP + loopback HTTP/SSE bridge
│   ├── host_pill_script.mjs            # Injected Shadow DOM Composer Pill script (current-chat / draft only)
│   └── web/                            # Zero-bundler Aux Pane UI (index.html, styles.css, app.mjs with UI_I18N)
├── skills/soul/SKILL.md                # Thin skill (`name: soul`) for sidecar:// links, card authoring & journaling
├── scripts/
│   ├── install.mjs                     # Pure-copy local installer (--copy / --status / --uninstall; no --link)
│   ├── card-cli.mjs                    # Zero-dependency CLI for get, save, backup, restore, list, bind
│   └── memory-cli.mjs                  # Zero-dependency CLI for add-journal, set-core, set-shared, list, pin, delete
└── test/                               # Built-in `node:test` suites covering core, hooks, studio API, pill, updater
```

**Packaging invariant**: `core/updater.mjs` defines `RUNTIME_ENTRIES` and `REQUIRED_RUNTIME_ENTRIES`, which are shared by both `scripts/install.mjs` and the in-panel auto-updater. Whenever you add a new top-level runtime file or folder, register it in `RUNTIME_ENTRIES`. Development files (`AGENTS.md`, `docs/`, `test/`, `promo/`) stay out of `RUNTIME_ENTRIES`.

---

## 2. Unified User Data Directory & Single-Writer Matrix

Antigravity passes different plugin data paths to Hooks (`PLUGIN_DATA`) and Sidecars (`ANTIGRAVITY_EXECUTABLE_DATA_DIR`). `agy-soul` unifies all user state under `~/.gemini/config/agy-soul/` (overrideable via `AGY_SOUL_DATA_DIR`):

```text
~/.gemini/config/agy-soul/
├── characters/<id>.md                  # Pure free-form Markdown character cards
├── users/<id>.md                       # Pure free-form Markdown user cards
├── pairs/<charId>__<userId>.md         # Character x User relationship notes
├── avatars/<kind>-<id>.<ext>           # Local avatars (png/jpg/webp/safe svg, <= 2MB)
├── backups/cards/<kind>-<id>.*.md      # Timestamped card backup snapshots before edits (pruned >20 per card)
├── memories/
│   ├── shared/<userId>.md              # Layer 1: cross-character user facts
│   └── pairs/<charId>__<userId>/
│       ├── core.md                     # Layer 2: evergreen impressions & agreements
│       └── journal.md                  # Layer 3: first-person character journal (`<!-- soul-entry ... -->`)
├── bindings.json                       # Global / workspace / conversation bindings, favorites (<=12), pendingDraft
├── settings.json                       # Preferences (default language: 'en', chatBadgeStyle: 'native_collapsible')
├── host-env.json                       # Cached host version & metadata compatibility probe
├── runtime/<convId>.json               # Per-conversation Hook state (pruned >200 files by mtime)
└── updates/                            # Updater cache, crash-recovery journal, retired `.old.<ts>` list
```

### Single-Writer Ownership

| File / Directory | Writers | Readers | Cross-Boundary Signaling |
| :--- | :--- | :--- | :--- |
| `bindings.json`, `settings.json`, `host-env.json` | Sidecar / CLI | Sidecar, CLI, Hooks | Sidecar increments `reanchorToken` or sets `reflectionAckAt` in `bindings.json` |
| `runtime/<convId>.json` | Hooks (that conversation only) | Hooks, Sidecar | Sidecar observes mtime/content via `/api/sync/status`; never writes `runtime/` |
| `characters/`, `users/`, `pairs/`, `avatars/`, `memories/` | Sidecar / CLI | Sidecar, CLI, Hooks | Atomic write; `isPendingReflectionEffective` checks memory file `mtimeMs` via `statSync` |

---

## 3. Core Engines & Invariants

### 3.1 Three-Tier Tri-State Resolution (`core/resolver.mjs`)
- Precedence: `conversations[conversationId]` > `workspaces[workspacePath]` > `global`.
- Tri-state fields (`characterId`, `userId`, `mode`): `undefined` inherits parent, `null` forces explicit vanilla, `"<id>"` pins a card (missing card files degrade gracefully to `null` with warnings).
- `paused: true` short-circuits to `{ active: false, paused: true }` while retaining inherited metadata for UI display.
- **Content fingerprint `hash`**: SHA-256 of active cards, mode, pair notes, and memory snapshot hash. Intentionally excludes timestamps, turn counts, and reunion state to preserve prompt KV cache.

### 3.2 Prompt Compilation (`core/compiler.mjs` & `core/temporal.mjs`)
- **Language & restraint**: Protocol framing (`<agy_soul>`, `<soul_protocol>`, `<transition>`, `<context_time>`, `<soul_memory>`, `<soul_flashback>`, `<agy_soul_clear>`, `<agy_soul_anchor>`) is concise English so it aligns with Antigravity's system prompt and avoids colliding with user cards.
- **Modes**:
  - `companion` (default): Natural in-character conversational prose paired with the **Artifact Purity Shield** (100% clean, objective source code, comments, technical docs, reports, configs, git commits, shell commands, and tool args).
  - `immersive`: First-person immersion unless OOC or technical output is explicitly requested.
- **Macro safety**: `{{char}}` and `{{user}}` expand via callback replacement (immune to `$` sequences), with clean handling when no user card is active so pronouns do not invert and `<user_persona>` is not referenced when absent.
- **Dynamic plugin links**: Inline chat badges build `sidecar://<pluginName>/soul_studio/` via `buildSoulStudioBadgeLink()` / `resolveInstalledPluginName()` so scoped installs (e.g. `sparkbubble--agy-soul`) work identically to native `agy-soul`.

### 3.3 `PreInvocation` & `Stop` Hooks (`hooks/inject.mjs`, `hooks/reflect-signal.mjs`)
- **Fail-Open**: Top-level `try/catch` outputs `{}\n` and exits `0`; never log debug text to `stdout`.
- **Subagent guard (Lock L6)**: When `settings.applyToSubagents === false` and there is no explicit conversation binding, read `<appDataDir>/conversations/<convId>.db` via read-only `node:sqlite` (`timeout: 50ms`) and skip injection if `trajectory_metadata_blob` (`id = 'main'`) contains protobuf field `5` (`parent_conversation_id`) or `8` (`subagent_spec`).
- **Turn & `/compact` detection (Locks L1 & L2)**:
  - `isNewUserTurn = (payload.invocationNum == null ? true : Number(payload.invocationNum) === 0)`.
  - Compaction checks SQLite `steps` (`step_type = 23`) first; when SQLite is readable, it short-circuits the `transcript.jsonl` fallback scan. `initialNumSteps < runtime.lastStepCount` remains a secondary fallback.
- **Decision priority**:
  1. **P1**: Manual `reanchorToken` bump, `/compact` recovery (`reinjectOnCompact`), or `2.37.0` legacy session auto-heal (`lastDeliveryMode === 'metadata'` on a shielded host → `reason = 'recover'`).
  2. **P2**: Config fingerprint `hash` changed (`active` → `full` with `init`/`switch`; deactivated/paused → `clear` with `default`/`paused`).
  3. **P3 (steady state, `isNewUserTurn` only)**: Optional periodic `anchor`, `reunion` whisper, and/or single-shot deduplicated `flashback` (guarded by `lastUserInput !== runtime.lastUserInput` per Lock L11). Same-turn tool loops (`invocationNum > 0`) return `{}` with **zero disk writes**.
- **Pending draft claim**: On message #1 of a new chat, if a valid `bindings.pendingDraft` exists for the workspace/TTL, `inject.mjs` reads it without writing `bindings.json`; the Sidecar materializes and clears it once synced.
- **Stop hook (`hooks/reflect-signal.mjs`)**: Runs only when `terminationReason === 'NO_TOOL_CALL' && !continuationActive`; increments `turnsSinceReflection` and raises `pendingReflection` at `reflectionSuggestTurns` without calling any LLM.

---

## 4. Soul Studio Sidecar, Composer Pill & Sync

### 4.1 Entrypoints & Decoupling
- `sidecars/soul_studio/sidecar.json` declares a single view: `SIDECAR_UI_ENTRYPOINT_AUX_PANE` at `/`.
- The Aux Pane and optional Composer Pill are strictly management/configuration surfaces; avoid initiating or injecting chat turns from sidebar buttons.

### 4.2 Sidecar Security & Runtime (`sidecars/soul_studio/main.mjs`, `host_bridge.mjs`)
- **Dynamic SDK import (Lock L9)**: Load `sidecar_sdk` via `await import('sidecar_sdk')` inside startup so `--dev` mode and `node:test` run cleanly via the built-in `node:http` server + `/preload.js` dev shim + in-process `inject()` helper.
- **Auth (Lock L10)**: All `/api/*` business/mutating routes use `POST` (SDK skips `X-Sidecar-Token` on `GET`). Only static assets and strict-allowlist `/api/avatar?file=...` use `GET`. In managed mode, refuse to start without `ANTIGRAVITY_SIDECAR_UI_TOKEN`.
- **Event-loop & stdio stability**: Call `installAsyncHostRoutes(app)` right after `app.run()` (replaces synchronous `execFileSync('agentapi', ...)` `/_sidecar/*` handlers) and `installEpipeGuard()` at startup.

### 4.3 Two-Way Live Sync & Frontend Guards (`web/app.mjs`)
- Backend tracks monotonic `stateRevision`, external file `mtime` fingerprints, and a per-conversation `workspaceByConv` LRU cache exposed via `POST /api/sync/status`.
- Frontend polls `/api/sync/status` (1.5s) and pauses when `document.hidden || window.innerWidth === 0 || window.innerHeight === 0` (closed aux pane iframes stay mounted at `0×0`).
- **Draft safety**: Background sync must not clobber dirty card edits or active inline journal edits; card navigation/cloning/deep-link intents check dirty state first.
- **Sandbox iframe**: Do not depend on `<a download>` (host iframes omit `allow-downloads`). Lock viewport height (`html, body, #app { width: 100%; height: 100%; overflow: hidden; }`) and sync theme from host `:root` CSS variables.

### 4.4 Optional Composer Pill (`cdp_pill_bridge.mjs`, `host_pill_script.mjs`)
- **Zero-Enable Ephemeral CDP**: Discovers `DevToolsActivePort` across Linux/macOS/Windows (with active port liveness probing + `9339` fallback), sends single-shot `Runtime.evaluate` over raw RFC-6455 loopback WebSocket, immediately closes, and never enables `Runtime.enable` / `Page.enable`.
- **Security**: Loopback-only HTTP/SSE bridge with strict `Host` and `Origin` allowlists and token validation; fails open into silent standby when CDP is unavailable.
- **Scope**: Edits only the active conversation (`[data-cascade-id]`) or blank-chat `pendingDraft`; deep-links to open the half-screen Aux Pane (supporting both `2.37.0` `··· → Plugins` and `2.36.0` `+` menus).

---

## 5. Host Compatibility, i18n & Windows-Safe Updater

### 5.1 Host Version Shield (`core/host-compat.mjs`)
- Detection priority: `ANTIGRAVITY_LS_VERSION` → `ANTIGRAVITY_AGENTAPI_EXE` adjacent manifests → `<appDataDir>/daemon/hub_<port>.json` (matching `ANTIGRAVITY_LS_ADDRESS`, then live-PID `hub_*.json` by newest `mtime`) → cached `host-env.json`.
- Never parse `/opt/Antigravity/version` (that is Electron's version).
- Forces `allowMetadata = false` on affected versions (such as `2.37.0`) so `PreInvocation` omits `metadata.user_markdown` and never triggers the host `ScrubInternalFields` panic, while preserving `inline_badge` on known safe versions (`2.36.x`).

### 5.2 Bilingual i18n Synchronization
Default language is `'en'` (with `'zh-CN'` toggle). User-facing strings live in three places—keep `en` and `zh-CN` keys aligned across all three:
1. `core/i18n.mjs` (`MESSAGES`) — backend labels, chat badges, warnings/errors.
2. `sidecars/soul_studio/web/app.mjs` (`UI_I18N` + localized skeletons/prompts) — Aux Pane UI.
3. `sidecars/soul_studio/host_pill_script.mjs` — Composer Pill labels & popover text.

### 5.3 Windows Lock-Safe Installer & Updater (`core/updater.mjs`, `scripts/install.mjs`)
- **Pure-copy only**: `scripts/install.mjs` installs via pure copy (`--copy`, default) and migrates legacy symlinks/junctions safely without touching their targets or user data.
- **Git checkout protection**: Auto-updater refuses to overwrite a `.git` checkout (`ERR_DEV_GIT_REPO`) or legacy symlink (`ERR_SYMLINK_INSTALL`).
- **Windows lock safety**: `syncDirectoryLockSafe()` updates files in-place without renaming or deleting active directory handles (like `sidecars/soul_studio/` while the sidecar is running). Locked files are retired to `*.old.<ts>` and swept on next startup; a crash-recovery journal enables forward completion or rollback; `tar` runs with relative paths and `cwd: workDir` to avoid Windows drive-letter misparsing.
- **Scoped install preservation**: `applyUpdate()` preserves the installed `plugin.json.name` and rewrites `SKILL.md` links when updating a scoped install.
