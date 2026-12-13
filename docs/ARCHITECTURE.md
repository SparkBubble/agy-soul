# `agy-soul` Living Architecture Guide

This document describes the **current** architecture, module boundaries, data contracts, and runtime mechanics of `agy-soul`. For empirical Antigravity host protocol findings (Locks L1–L11 and `2.37.0` probes), see [`docs/SPIKE_NOTES.md`](./SPIKE_NOTES.md).

---

## 1. Repository & Runtime Map

```text
agy-soul/
├── plugin.json                         # Manifest (version, logo, <=3 suggestedPrompts, valid keys only)
├── hooks.json                          # Root hook registry (PreInvocation + Stop, relative ./hooks/ paths)
├── releases.json                       # Source-only trilingual release highlights (read remotely via CDN/Raw; NOT in RUNTIME_ENTRIES)
├── README.md / README.zh-CN.md / README.ja.md  # Trilingual documentation (all included in RUNTIME_ENTRIES)
├── assets/logo.svg                     # 128x128 transparent high-contrast logo
├── core/                               # Zero-dependency Node.js ESM shared logic
│   ├── paths.mjs                       # Unified dataDir, marketCacheDir/marketReceiptsFile, dynamic plugin name, cross-platform paths
│   ├── atomic-fs.mjs                   # Atomic writes (same-dir temp + rename with Windows lock retry) & path safety
│   ├── yaml-md.mjs                     # Free-form Markdown + line-0 JSON-quoted YAML frontmatter (preserves body `---`)
│   ├── store.mjs                       # Zero-seed card/pair/avatar/binding/draft/favorites/settings/runtime store & card backup restore
│   ├── pairs.mjs                       # Relationship notes, canonical pair memory directories and legacy ownership checks
│   ├── resolver.mjs                    # 3-tier tri-state inheritance + SHA-256 content fingerprint
│   ├── temporal.mjs                    # 7 English time bands, ISO date context, graduated reunion cues
│   ├── compiler.mjs                    # English soul protocol, Artifact Purity Shield, macros, transitions, badges, segmented token breakdown
│   ├── delivery.mjs                    # Transcript-backed delivery verification & ground-truth delivery status
│   ├── memory.mjs                      # 3-layer pure-Markdown memory, budget snapshot, single-shot keyword flashback
│   ├── market.mjs                      # Zero-server Soul Market engine (multi-channel fetch, ETag/304 cache, SHA-256, receipts, URL import, export bundle)
│   ├── host-compat.mjs                 # Antigravity host version detection, host-env.json cache, metadata shield
│   ├── updater.mjs                     # Upstream check, trilingual releases.json multi-version summary, secure tarball validation, Windows lock-safe sync
│   └── i18n.mjs                        # Core trilingual dictionary (`en` default, `zh-CN`, `ja`)
├── hooks/
│   ├── inject.mjs                      # PreInvocation differential injector (in-process target <35ms, Fail-Open)
│   └── reflect-signal.mjs              # Stop reflection counter (in-process target <20ms, Fail-Open)
├── sidecars/soul_studio/
│   ├── sidecar.json                    # Single UI entrypoint: SIDECAR_UI_ENTRYPOINT_AUX_PANE at `/` (restart_policy: "always")
│   ├── main.mjs                        # SidecarApp / standalone dev HTTP server, POST /api/*, /api/market/*, sync revision, SSE bridge
│   ├── host_bridge.mjs                 # Async replacement for SDK's blocking /_sidecar/* routes + EPIPE guard
│   ├── reload.mjs                      # Runtime build fingerprint (`serverBuildId`) & post-update/install self-reload watcher
│   ├── cdp_pill_bridge.mjs             # Optional Zero-Enable Ephemeral CDP + loopback HTTP/SSE bridge & pill RPCs
│   ├── host_pill_script.mjs            # Injected Shadow DOM Composer Pill script (current-chat / draft + update indicator & popover card)
│   └── web/                            # Zero-bundler Aux Pane UI (index.html, styles.css, app.mjs with trilingual UI_I18N)
├── skills/soul/SKILL.md                # Thin skill (`name: soul`) for sidecar:// links, Soul Market, card authoring & journaling
├── scripts/
│   ├── install.mjs                     # Pure-copy local installer (--copy / --status / --uninstall; no --link)
│   ├── card-cli.mjs                    # Zero-dependency CLI for get, save, backup, restore, list, bind
│   └── memory-cli.mjs                  # Zero-dependency CLI for resolve, add-journal, set-core, set-shared, list, pin, delete (--conv auto-resolution & mismatch guard)
└── test/                               # Built-in `node:test` suites covering core, market, i18n, hooks, studio API, pill, updater
```

**Packaging invariant**: `core/updater.mjs` defines `RUNTIME_ENTRIES` (including `README.md`, `README.zh-CN.md`, `README.ja.md`, and `LICENSE`) and `REQUIRED_RUNTIME_ENTRIES`, shared by both `scripts/install.mjs` and the in-panel auto-updater. Whenever you add a new top-level runtime file or folder, register it in `RUNTIME_ENTRIES`. Source-only files (`releases.json`, `AGENTS.md`, `docs/`, `test/`, `promo/`) stay out of `RUNTIME_ENTRIES` so strict plugin validation reports zero findings.

---

## 2. Unified User Data Directory & Single-Writer Matrix

Antigravity passes different plugin data paths to Hooks (`PLUGIN_DATA`) and Sidecars (`ANTIGRAVITY_EXECUTABLE_DATA_DIR`). `agy-soul` unifies all user state under `~/.gemini/config/agy-soul/` (overrideable via `AGY_SOUL_DATA_DIR`):

```text
~/.gemini/config/agy-soul/
├── characters/<id>.md                  # Pure free-form Markdown character cards
├── users/<id>.md                       # Pure free-form Markdown user cards
├── pairs/<pairKey>.md         # Character x User relationship notes
├── avatars/<kind>-<id>.<ext>           # Local avatars (png/jpg/webp/safe svg, <= 2MB)
├── backups/cards/<kind>-<id>.*.md      # Timestamped card backup snapshots before edits/restores (pruned >20 per card)
├── market-cache/                       # Soul Market disk cache (Sidecar/CLI only; Hooks never read)
│   ├── index.json                      # Cached catalog index from SparkBubble/agy-soul-cards
│   ├── index.meta.json                 # Conditional HTTP cache metadata (etag, lastModified, channel, fetchedAt)
│   ├── cards/<key>/<lang>.md           # Cached remote Markdown card variants
│   └── avatars/<slug>.<ext>            # Validated remote avatar cache served via /api/market/avatar
├── market-receipts.json                # Adoption source, version, remote digest and installed-card fingerprint
├── memories/
│   ├── shared/<userId>.md              # Layer 1: cross-character user facts
│   └── pairs/<pairKey>/
│       ├── core.md                     # Layer 2: evergreen impressions & agreements
│       └── journal.md                  # Layer 3: first-person character journal (`<!-- soul-entry ... -->`)
├── bindings.json                       # Global / workspace / conversation bindings, favorites (<=12), pendingDraft
├── settings.json                       # Preferences (language: 'en', chatBadgeStyle: 'native_collapsible', dismissedUpdateVersion, marketCustomFeeds)
├── host-env.json                       # Cached host version & metadata compatibility probe
├── runtime/<convId>.json               # Per-conversation Hook state (pruned >200 files by mtime)
└── updates/                            # Updater cache (`releases-cache.json`), crash-recovery journal, retired `.old.<ts>` list
```

`getPairStorageKeys` in `core/paths.mjs` checks every possible split of `<characterId>__<userId>` against the ID rules. Only keys with more than one valid split switch to `<characterId>@<userId>`. The choice remains stable when cards are added or deleted. A missing canonical relationship note can fall back to the old file if both frontmatter IDs match. An empty canonical note takes precedence. Core impressions and journals have no owner metadata, so their ambiguous legacy files are excluded from all automatic reads, updates, flashbacks and reflection checks. No file is migrated by a hook. The Journal and CLI (resolve and list) can display relative paths for manual review through `legacyPair`. They never include unassigned file contents.

### Single-Writer Ownership

| File / Directory | Writers | Readers | Cross-Boundary Signaling |
| :--- | :--- | :--- | :--- |
| `bindings.json`, `settings.json`, `host-env.json` | Sidecar / CLI | Sidecar, CLI, Hooks | Sidecar increments `reanchorToken` or sets `reflectionAckAt` in `bindings.json` |
| `runtime/<convId>.json` | Hooks (that conversation only) | Hooks, Sidecar | Sidecar observes mtime/content via `/api/sync/status`; never writes `runtime/` |
| `characters/`, `users/`, `pairs/`, `avatars/`, `memories/` | Sidecar / CLI | Sidecar, CLI, Hooks | Atomic write; `isPendingReflectionEffective` checks memory file `mtimeMs` via `statSync` |
| `market-receipts.json`, `market-cache/` | Sidecar / CLI | Sidecar, CLI (Hooks never read) | Sidecar bumps `stateRevision` & notifies Pill Bridge on adoption/import |
| `backups/cards/`, `updates/` | Sidecar / CLI | Sidecar, CLI (Hooks never read) | Sidecar bumps `stateRevision` on backup restore or update check/apply/dismiss |

---

## 3. Core Engines & Invariants

### 3.1 Three-Tier Tri-State Resolution (`core/resolver.mjs`)
- Precedence: `conversations[conversationId]` > `workspaces[workspacePath]` > `global`.
- Tri-state fields (`characterId`, `userId`, `mode`): `undefined` inherits parent, `null` forces explicit vanilla, `"<id>"` pins a card (missing card files degrade gracefully to `null` with warnings).
- `paused: true` short-circuits to `{ active: false, paused: true }` while retaining inherited metadata for UI display.
- **Content fingerprint `hash`**: SHA-256 of active cards, mode, pair notes, and memory snapshot hash. Intentionally excludes timestamps, turn counts, and reunion state to preserve prompt KV cache.

### 3.2 Prompt Compilation (`core/compiler.mjs` & `core/temporal.mjs`)
- **Language & restraint**: Protocol framing (`<agy_soul>`, `<soul_protocol>`, `<character_persona id="...">`, `<user_persona id="...">`, `<transition>`, `<context_time>`, `<soul_memory>`, `<soul_flashback>`, `<agy_soul_clear>`, `<agy_soul_anchor>`) is concise English so it aligns with Antigravity's system prompt and avoids colliding with user cards. Persona envelopes carry XML-escaped `id="..."` attributes so active card IDs stay unambiguous in-context.
- **Modes**:
  - `companion` (default): Natural in-character conversational prose paired with the **Artifact Purity Shield** (100% clean, objective source code, comments, technical docs, reports, configs, git commits, shell commands, and tool args).
  - `immersive`: First-person immersion unless OOC or technical output is explicitly requested.
- **Macro safety**: `{{char}}` and `{{user}}` expand via callback replacement (immune to `$` sequences), with clean handling when no user card is active so pronouns do not invert and `<user_persona>` is not referenced when absent.
- **Dynamic plugin links**: Inline chat badges build `sidecar://<pluginName>/soul_studio/` via `buildSoulStudioBadgeLink()` / `resolveInstalledPluginName()` so scoped installs (e.g. `sparkbubble--agy-soul`) work identically to native `agy-soul`.
- **Segmented token breakdown**: `compileFullPromptDetailed()` computes exact per-section token estimates (`protocol`, `character`, `user`, `pair`, `memory`, `total`) exposed via `/api/bootstrap` and `/api/preview` for the Studio **Soul Volume Meter**.

### 3.3 Zero-Seed Onboarding & Zero-Server Soul Market (`core/store.mjs`, `core/market.mjs`)
- **Zero-seed startup**: `core/store.mjs` and `sidecars/soul_studio/main.mjs` no longer auto-seed example cards on first launch; fresh installs boot cleanly with 0 cards (existing user cards are never deleted, and `readSettings()` remains backwards-compatible with legacy `seededExamples` fields). Empty-state UX guides users to **Soul Market** or the card editor's theme-adaptive **Ghost Writing Guide**.
- **Multi-channel catalog fetch**: `core/market.mjs` fetches the static `SparkBubble/agy-soul-cards` catalog with strict HTTPS allowlists, private/loopback IP blocking, bounded redirects (max 3 hops), and streaming byte caps (`index.json <= 2MiB`, Markdown `<= 64KiB`, avatar `<= 300KiB`) across `GitHub Pages` (conditional `ETag`/`304`) → `jsDelivr` → `GitHub Raw` → stale local cache fallback.
- **Language filtering & fallback**: Defaults to cards offering the active UI language (`en` / `zh-CN` / `ja`); when **All Languages** is enabled, `resolveDisplayVariant()` falls back deterministically in order `zh-CN → en → ja → card.languages[0]`.
- **Market updates and URL imports** verify the catalog variant when a digest is available. The Sidecar finishes network reads before checking local conflicts. Each receipt keeps the remote digest, the normalized body digest (`originalSha256`) and a digest of the installed Markdown and avatar (`originalCardSha256`). The latter excludes creation and update times. Older body-only receipts remain readable. A changed card prompts for a copy or a backup and overwrite. Deleting a character in Studio also removes its receipt.

### 3.4 `PreInvocation` & `Stop` Hooks (`hooks/inject.mjs`, `hooks/reflect-signal.mjs`)
- **Fail open.** Both hooks write one JSON response to stdout and allow the pipe to drain before exiting. Errors yield `{}` and exit code `0`. Diagnostics must stay off stdout.
- **Journal reads.** `createMemoryReadScope` shares the parsed entries for one pair across the memory snapshot and flashback for a single invocation. Studio uses another scope for the preview and summary in a single bootstrap. Each new request starts fresh. Writes always read the current journal.
- **Subagent guard (Lock L6).** An explicit host flag takes priority. When available, `node:sqlite` supplies additional metadata from the conversation database. Fields 5 and 8 of the main trajectory metadata identify a child session. On early Node 22 installations without SQLite, the hook can still use the host flag and transcript checkpoints. SQLite loads only when a database exists.
- **Turn & `/compact` detection (Locks L1 & L2)**:
  - `isNewUserTurn = (payload.invocationNum == null ? true : Number(payload.invocationNum) === 0)`.
  - Compaction checks SQLite `steps` (`step_type = 23`) first; when SQLite is readable, it short-circuits the `transcript.jsonl` fallback scan. `initialNumSteps < runtime.lastStepCount` remains a secondary fallback.
- **Decision priority**:
  1. **P1**: Manual `reanchorToken` bump, `/compact` recovery (`reinjectOnCompact`), or `2.37.0` legacy session auto-heal (`lastDeliveryMode === 'metadata'` on a shielded host → `reason = 'recover'`).
  2. **P2**: Config fingerprint `hash` changed (`active` → `full` with `init`/`switch`; deactivated/paused → `clear` with `default`/`paused`).
  3. **P3 (steady state, `isNewUserTurn` only)**: Optional periodic `anchor`, `reunion` whisper, and/or single-shot deduplicated `flashback` (guarded by `lastUserInput !== runtime.lastUserInput` per Lock L11). Same-turn tool loops (`invocationNum > 0`) return `{}` with **zero disk writes**.
- **Pending draft claim.** A new user turn can claim a matching, unexpired draft on message one. Tool loops and known older chats cannot take a fresh draft. The hook records the token in its own runtime file. The Sidecar checks the token before promoting it into the conversation binding so a newer selection survives a delayed claim.
- **Stop hook (`hooks/reflect-signal.mjs`)**: Runs only when `terminationReason === 'NO_TOOL_CALL' && !continuationActive`; increments `turnsSinceReflection` and raises `pendingReflection` at `reflectionSuggestTurns` without calling any LLM.

---

## 4. Soul Studio Sidecar, Composer Pill & Sync

### 4.1 Entrypoints & Decoupling
- `sidecars/soul_studio/sidecar.json` declares a single view: `SIDECAR_UI_ENTRYPOINT_AUX_PANE` at `/`.
- The Aux Pane and optional Composer Pill are strictly management/configuration surfaces; avoid initiating or injecting chat turns from sidebar buttons.

### 4.2 Sidecar Security, Routes & Runtime (`sidecars/soul_studio/main.mjs`, `host_bridge.mjs`)
- **Dynamic SDK import (Lock L9)**: Load `sidecar_sdk` via `await import('sidecar_sdk')` inside startup so `--dev` mode and `node:test` run cleanly via the built-in `node:http` server + `/preload.js` dev shim + in-process `inject()` helper.
- **Auth (Lock L10)**: All `/api/*` business/mutating routes use `POST` (SDK skips `X-Sidecar-Token` on `GET`). Only static assets and strict-allowlist avatar proxy routes (`GET /api/avatar?file=...` and `GET /api/market/avatar?key=...` validated against `MARKET_KEY_REGEX` with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`) use `GET`. In managed mode, refuse to start without `ANTIGRAVITY_SIDECAR_UI_TOKEN`.
- **Core v1.0 Sidecar routes (`POST` + `X-Sidecar-Token`)**:
  - **Studio & Preview**: `/api/bootstrap`, `/api/sync/status`, `/api/preview` (returns `tokenBreakdown` + `deliveryStatus`), `/api/settings/save`, `/api/binding/set`, `/api/favorites/save`, `/api/memory/get`, `/api/memory/save`.
  - **Card backups and export.** A changed Studio save creates a Markdown snapshot before writing. History reads and restores snapshots via `/api/cards/backups` and `/api/cards/restore`. Both Studio and the CLI restore Markdown with `restoreCardMarkdown`, which backs up the current text and keeps the current avatar. The limit is 20 snapshots per card. Image bytes are outside the snapshots. Both card types can export Markdown. The submission template is shown only for characters.
  - **Soul Market**: `/api/market/catalog`, `/api/market/card-detail`, `/api/market/adopt`, `/api/market/import-url` (`preflight` / `import`), plus `GET /api/market/avatar?key=<key>`.
  - **Smart Updates**: `/api/update/status`, `/api/update/check`, `/api/update/apply`, `/api/update/dismiss` (persists `dismissedUpdateVersion`, bumps `stateRevision`, notifies Pill Bridge).
- **Event-loop & stdio stability**: Call `installAsyncHostRoutes(app)` right after `app.run()` (replaces synchronous `execFileSync('agentapi', ...)` `/_sidecar/*` handlers) and `installEpipeGuard()` at startup.
- **Self-reload watcher & draft-safe auto-reload (`reload.mjs`, `sidecar.json`)**: Outside `.git` checkouts, `startSelfReloadWatcher()` polls installed runtime files with a settle window (pausing while `.update-in-progress` is held by `applyUpdate()` / `installCopy()`) and triggers a clean exit under `restart_policy: "always"` so Antigravity hot-restarts the sidecar. `/api/bootstrap` and `/api/sync/status` emit a per-boot `serverBuildId` so the Aux Pane reconnect-polls and auto-reloads seamlessly, deferring with a persistent toast whenever unsaved card, pair, or journal drafts exist.

### 4.3 Two-Way Live Sync & Frontend Guards (`web/app.mjs`)
- Backend tracks monotonic `stateRevision`, external file `mtime` fingerprints, and a per-conversation `workspaceByConv` LRU cache exposed via `POST /api/sync/status`.
- The visible Aux Pane polls `/api/sync/status` every 1.5 seconds. A separate `memoryFingerprint` tracks the selected user and pair’s three memory files by metadata only. A changed fingerprint refreshes the relevant view while preserving unsaved fields. Drafts stay with the original pair across conversation and Pill changes. Restart detection defers reload until drafts have been saved or explicitly discarded.
- **Draft safety.** Card navigation, cloning and deep links check for dirty edits. Journal drafts include the target IDs, date and content. Background sync may refresh the surrounding UI while these fields stay local.
- **Notes.** Relationship notes, shared facts and core impressions use the same draft controls. Studio compares `expectedRevision` with the SHA-256 of the saved text, using an empty revision for a missing file. A saved blank has its own digest. On `ERR_NOTE_CHANGED`, keep the draft and show the latest text. A replacement must match the revision the author reviewed.
- **Journal edits.** The revision covers the entry ID, date, pin, tags, conversation and content. An edit, pin or delete checks the targeted entry against the journal read for that write. Changes to other entries survive. A missing or changed entry returns `ERR_JOURNAL_CHANGED` and Studio can save an edit as a new entry. These optimistic checks require no new file fields and do not lock out concurrent processes.
- **Chat changes.** Stage and Cards share `selectCard` and the same `postChatAction` guard. The editor always targets the current conversation or its pending draft, regardless of the selected Stage scope. Saving a card never selects it. Discard responses for outdated chat contexts and older selections. Clear any previous prompt preview on a context change.
- **Card edits.** Studio sends `expectedRevision` from the SHA-256 of the Markdown it opened for saves, restores, deletion and avatar uploads. A mismatch returns `ERR_CARD_CHANGED` with the current card or `null` if it was deleted. Replacing text requires the revision the user reviewed. This is an optimistic check, with no persistent locks or extra fields in the card.
- **Market previews.** Studio echoes the content-derived `previewId` as `expectedPreviewId`, including on a conflict retry. Catalog adoption and URL import compare the fetched variant before saving. A mismatch returns `ERR_PREVIEW_CHANGED`. Cache metadata, likes and local adoption state do not affect the ID.
- **Sandbox iframe**: Do not depend on `<a download>` (host iframes omit `allow-downloads`; Market export uses clipboard copy / copyable code blocks). Lock viewport height (`html, body, #app { width: 100%; height: 100%; overflow: hidden; }`), sync theme from host `:root` CSS variables, and fail open to `--accent` if Canvas ambient aura sampling encounters SVG/transparent/unreadable avatars.

### 4.4 Optional Composer Pill (`cdp_pill_bridge.mjs`, `host_pill_script.mjs`)
- **Zero-Enable Ephemeral CDP**: Discovers `DevToolsActivePort` across Linux/macOS/Windows (with active port liveness probing + `9339` fallback), sends single-shot `Runtime.evaluate` over raw RFC-6455 loopback WebSocket, immediately closes, and never enables `Runtime.enable` / `Page.enable`.
- **Security**: Loopback-only HTTP/SSE bridge with strict `Host` and `Origin` allowlists and token validation; fails open into silent standby when CDP is unavailable.
- **Scope & RPCs**: Edits only the active conversation (`[data-cascade-id]`) or blank-chat `pendingDraft`; receives enriched `updateStatus` (`shouldNotify`, `dismissedVersion`, `summary`) to light the pulsing update indicator and render the Popover update card; supports `update.apply`, `update.dismiss`, trilingual `settings.setLanguage` (`'en' | 'zh-CN' | 'ja'`), and `studio.intent` (`open_update`, `open_tab` for `stage|cards|market|journal|settings`, plus legacy card/edit intents) to open the half-screen Aux Pane (supporting both `2.37.0` `··· → Plugins` and `2.36.0` `+` menus).

---

## 5. Host Compatibility, i18n & Windows-Safe Updater

### 5.1 Host Version Shield (`core/host-compat.mjs`)
- Detection priority: `ANTIGRAVITY_LS_VERSION` → `ANTIGRAVITY_AGENTAPI_EXE` adjacent manifests → `<appDataDir>/daemon/hub_<port>.json` (matching `ANTIGRAVITY_LS_ADDRESS`, then live-PID `hub_*.json` by newest `mtime`) → cached `host-env.json`.
- Never parse `/opt/Antigravity/version` (that is Electron's version).
- Forces `allowMetadata = false` on affected versions (`2.37.0` and macOS `2.36.0`) so `PreInvocation` omits `metadata.user_markdown` and never triggers the host `ScrubInternalFields` panic, while preserving `inline_badge` on known safe versions (Linux `2.36.x`).

### 5.2 Trilingual i18n Synchronization (`en` / `zh-CN` / `ja`)
Default language is `'en'` (zero CJK/kana leakage), with a native header language popover (`🌐 EN ▾` / `🌐 中文 ▾` / `🌐 日本語 ▾`) supporting `'en'`, `'zh-CN'`, and `'ja'` (`normalizeLanguage()` maps `ja`/`ja-*`/`jp*` → `'ja'` and `zh`/`zh-*` → `'zh-CN'`). Keep all three languages aligned across:
1. `core/i18n.mjs` (`MESSAGES`) — backend labels, delivery feedback, chat badges, warnings/errors.
2. `sidecars/soul_studio/web/app.mjs` (`UI_I18N` + localized Ghost Guides, skeletons, and prompts) — Aux Pane UI.
3. `sidecars/soul_studio/host_pill_script.mjs` — Composer Pill labels, update card, and popover text.
4. `README.md`, `README.zh-CN.md`, and `README.ja.md` — trilingual user documentation.

### 5.3 Windows Lock-Safe Installer & Multi-Version Updater (`core/updater.mjs`, `releases.json`, `scripts/install.mjs`)
- **Pure-copy only**: `scripts/install.mjs` installs via pure copy (`--copy`, default) and migrates legacy symlinks/junctions safely without touching their targets or user data.
- **Trilingual multi-version summaries (`releases.json`)**: When an upstream update is detected, `core/updater.mjs` fetches the source-only root `releases.json` via `jsDelivr` → `GitHub Raw` (4s timeout, 256KiB cap, Fail-Open fallback to GitHub Release body highlights, cached in `updates/releases-cache.json`). `summarizeVersionSpan()` aggregates all versions in `(currentVersion, latestVersion]` into up to 4 headline highlights plus collapsible per-version details, respecting `settings.dismissedUpdateVersion` across both Aux Pane and Composer Pill.
- **Git checkout protection**: Auto-updater refuses to overwrite a `.git` checkout (`ERR_DEV_GIT_REPO`) or legacy symlink (`ERR_SYMLINK_INSTALL`).
- **Windows lock safety**: `syncDirectoryLockSafe()` updates files in-place without renaming or deleting active directory handles (like `sidecars/soul_studio/` while the sidecar is running), holding `.update-in-progress` across batch replacement to coordinate clean post-update sidecar hot-restart. Locked files are retired to `*.old.<ts>` and swept on next startup; a crash-recovery journal enables forward completion or rollback; `tar` runs with relative paths and `cwd: workDir` to avoid Windows drive-letter misparsing.
- **Scoped install preservation**: `applyUpdate()` preserves the installed `plugin.json.name` and rewrites `SKILL.md` links when updating a scoped install.
