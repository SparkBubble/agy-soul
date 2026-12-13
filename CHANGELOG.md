# Changelog

All notable changes to `agy-soul` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-13

First stable `v1.0.0` release of **`agy-soul` (Soul Studio)**, stabilizing Schema `v1`, introducing the zero-server **Soul Market**, full trilingual (`en` / `zh-CN` / `ja`) support, a Quiet-Luxury editorial redesign of the Soul Studio Aux Pane, upgraded multi-version update notifications, and safer active-pair memory CLI resolution.

### Added
- **Zero-Server Soul Market (`core/market.mjs`, `/api/market/*`, Studio Market Tab)**:
  - Connects directly to the static [`SparkBubble/agy-soul-cards`](https://github.com/SparkBubble/agy-soul-cards) catalog via multi-channel HTTPS failover (`GitHub Pages` with conditional `ETag`/`304` caching → `jsDelivr` → `GitHub Raw` → stale offline disk cache) with zero external servers or npm dependencies.
  - Supports trilingual filtering (defaulting to the active plugin language) plus an **All Languages** toggle with deterministic `zh-CN → en → ja` display fallback, category filters, GitHub Discussions like counts & sorting (`recommended`, `likes`, `newest`, `lightweight`), and full Markdown prompt preview with SHA-256 verification and sandboxed local avatar proxying (`GET /api/market/avatar`).
  - Choose **Adopt to Library** or **Adopt & Use in This Chat**. Studio checks `market-receipts.json` for local changes and offers a copy or a backup before overwriting. Hooks never read these receipts. GitHub imports include a preview, host and size checks, SVG validation and content warnings.
- **Full Trilingual Localization (`en` / `zh-CN` / `ja`) & `README.ja.md`**:
  - Added idiomatic Japanese (`ja`) support across `core/i18n.mjs`, Soul Studio `UI_I18N`, Composer Pill (`host_pill_script.mjs`), and chat badges, keeping English (`en`) as the default language with zero CJK/kana leakage.
  - Replaced the bilingual toggle with a compact native-style header language popover (`🌐 EN ▾` / `🌐 中文 ▾` / `🌐 日本語 ▾`) synced in real time across the Aux Pane, Composer Pill, and Soul Market filter.
  - Added full Japanese documentation in `README.ja.md` (registered in `RUNTIME_ENTRIES`) with trilingual cross-links across `README.md`, `README.zh-CN.md`, and `README.ja.md`.
- **Quiet-Luxury Soul Studio Aux Pane Redesign & Creator Tools (`sidecars/soul_studio/web/`, `sidecars/soul_studio/main.mjs`, `core/compiler.mjs`)**:
  - Rebuilt all 5 Soul Studio tabs in a cohesive **Quiet-Luxury editorial aesthetic**: streamlined 2-row frosted header with 5 top-level icon tabs (`Stage`, `Cards`, `Market`, `Journal`, `Settings`), tonal elevation surfaces synced to Antigravity light/dark CSS tokens, custom Quiet-Luxury dropdown popovers (language, Market sort, Journal card pickers), grouped inset-divider Settings cards, and refined SVG iconography.
  - **Hero Soul Card with Avatar Ambient Aura**: Consolidates active conversation status and controls (`Companion`/`Immersive`, Pause, Re-anchor) into a Stage Hero card accented by a subtle Canvas-sampled radial ambient glow from the active character's avatar (Fail-Open fallback to `--accent`).
  - **Favorites Avatar Quick-Switch Dock**: Upgraded saved favorites (up to 12) into a horizontal avatar quick-switch strip directly below the Hero card.
  - **Cards** now has a full-width editor. Use **History** to review and restore up to 20 Markdown snapshots. **Share** exports either card type as Markdown and offers character authors a `meta.json` and `card.<lang>.md` submission template for `agy-soul-cards`.
  - **Visual Soul Volume Meter (`compileFullPromptDetailed`)**: Upgraded the Soul Prompt Preview modal with a color-segmented token breakdown bar (`protocol`, `character`, `user`, `pair`, `memory`), delivery verification status, and KV-Cache steady-state indicator.
- **Upgraded Smart Update Notifications (`releases.json`, `core/updater.mjs`, Aux Pane Banner + Composer Pill)**:
  - Added a source-only repository `releases.json` manifest (excluded from `RUNTIME_ENTRIES`, fetched via `jsDelivr` → `GitHub Raw` with Release-body fallback and cached in `updates/releases-cache.json`) and `summarizeVersionSpan()` to aggregate highlights cleanly across multi-version upgrade spans.
  - Added a full-width trilingual update banner directly beneath the Soul Studio header, a pulsing update indicator light on the Composer Pill, and a Popover update card supporting `update.apply`, `update.dismiss`, and `studio.intent` (`open_update` / `open_tab`) RPCs with cross-surface synced **"Dismiss this version"** (`settings.dismissedUpdateVersion`, `POST /api/update/dismiss`).
- **Seamless Post-Update & Post-Install Hot-Restart (`sidecars/soul_studio/reload.mjs`, `sidecar.json`, `core/updater.mjs`, `scripts/install.mjs`, `sidecars/soul_studio/web/app.mjs`)**: Added a zero-dependency runtime file watcher (`startSelfReloadWatcher`, disabled inside `.git` checkouts) paired with `restart_policy: "always"` and a `.update-in-progress` batch lock (held across `applyUpdate()` and `installCopy()`) so updates and local reinstalls cleanly hot-restart the Sidecar without restarting Antigravity; the Aux Pane polls `/api/sync/status` for a changed `serverBuildId` to reconnect and auto-reload seamlessly, deferring reloads with a persistent toast whenever unsaved card, pair, or journal drafts are active.
- A theme-aware **Ghost Writing Guide** offers examples for character and user cards. It disappears as soon as you type.
- **Use in This Chat** and **Use on First Message** select a saved card directly from the editor. Saving alone leaves chat, project and global selections unchanged.

### Changed
- Prompt generation and Studio startup each parse the selected journal once. The next request reads fresh entries.
- **Clean Zero-Seed Startup (`core/store.mjs`, `sidecars/soul_studio/main.mjs`)**: Removed automatic first-run creation of `example-character` and `example-user` cards so brand-new installs start clean with 0 cards while preserving any existing user cards untouched and continuing to tolerate legacy `seededExamples` fields in `settings.json`.

### Fixed
- Distinct pairs that previously shared a filename now have separate notes, impressions and journals. Ordinary paths stay the same. Journal lists ambiguous legacy file paths for review without loading unassigned memories.
- Hooks now finish writing large UTF-8 responses before exiting. Persona injection also works when the Node.js runtime lacks the optional SQLite module.
- A blank chat's preselection survives unrelated tool loops, older conversations and delayed claims for a previous draft. The memory CLI no longer revives a cleared binding from the last injection.
- Studio preserves unsaved drafts when a card changes on disk. Compare the text, save a separate copy or back up the newer version before replacing it. A deleted card can be saved under a new ID.
- Studio preserves custom header fields when editing or cloning. The card CLI validates images before editing. Both Studio and the CLI back up the current text and keep the current avatar when restoring a snapshot.
- Market updates detect changes to names, anchors, tags, mode and avatar bytes as well as the body. Deleting a character from Studio clears its adoption record.
- If a Market card or GitHub import changes after preview, Studio asks you to review it again before saving. Switching languages during loading keeps the last selection.
- Relationship and journal drafts stay with their original pair when the active selection changes. The visible Journal picks up CLI writes without discarding drafts or dismissing a different pair's reminder.
- Journal keeps edits through filtering and detects changes to the same entry before saving, pinning or deleting. Save a conflicting draft as a new entry. For relationship notes, shared facts and core impressions, compare and merge the saved text with your draft before replacing it.
- Switching chats clears stale prompt previews. Earlier responses can no longer replace a newer selection or apply a blank chat's choice to the previous conversation.
- Narrow panes keep tab names, both partners' names and editor controls readable. Journal keeps the date of a draft even when only its date changed.
- **Active Pair Auto-Resolution & Mismatch Guard for Memory CLI (`core/compiler.mjs`, `scripts/memory-cli.mjs`, `skills/soul/SKILL.md`)** (fixes #3, thanks `@XiaoYin320`):
  - Included XML-escaped `id="..."` attributes on compiled `<character_persona>` and `<user_persona>` prompt envelopes so the active card IDs are always unambiguous in-context.
  - Added read-only `node scripts/memory-cli.mjs resolve --conv <conversationId>` and `--conv` auto-resolution across `add-journal`, `set-core`, `set-shared`, `list`, `pin`, and `delete-journal` (with `ERR_PAIR_MISMATCH`, `ERR_CONVERSATION_INACTIVE` / `ERR_UNRESOLVED_PAIR`, and `ERR_UNKNOWN_CARD` guards, `--force` override, and explicit `characterId` / `userId` / `pairKey` / `filePath` verification outputs).
  - Updated `skills/soul/SKILL.md` to recommend `--conv <conversationId>` without manual `--char`/`--user` guessing and to verify the resolved target pair after writing.
- **Windows Non-ASCII Username Sidecar Troubleshooting (`README.md`, `README.zh-CN.md`, `README.ja.md`)** (thanks `@RasakiSSS`, #2): Documented the safe ASCII/CRLF `%LOCALAPPDATA%` PowerShell workaround and read-only attribute note for Antigravity's upstream `agy-node.cmd` startup error (`'ELECTRON_RUN_AS_NODE' is not recognized`) on Windows accounts with non-ASCII usernames.
- Market details scroll separately from the adoption buttons so the actions stay visible without covering the prompt.

## [0.3.0] - 2026-12-02

### Added
- **Two-Layer Live Injection Delivery Feedback (`core/delivery.mjs`, Soul Studio header + Composer Pill)** (thanks `@SEANPNEX`, #1): Displays ground-truth injection status (`Vanilla`, `Pending`, `Injected · Verified`, `Not detected · Check settings`) in both the Studio header and composer pill/popover, auto-syncs via `/api/sync/status` `deliveryFingerprint` and bounded visibility-aware pill polling while transient (`pending_inject` / `pending_clear` / `injected_unverified`), and provides immediate timing-aware toasts/hints on every card, mode, pause, favorite, and draft action.
- **Silent-Drop Transcript Verification & Bounded Auto-Retry (`hooks/inject.mjs`, `core/delivery.mjs`, `core/compiler.mjs`)** (thanks `@SEANPNEX`, #1): Verifies `<agy_soul>` landing in `resolveTranscriptPath()` with a `lastFullInjectVerified` latch (failing open on multi-turn sessions when `lastFullInjectStep < 0`) and triggers one bounded metadata-free auto-retry (`reason = 'retry'`) with a matching `<transition reason="retry">` cue if a host drop is detected.
- **Chat-Native AI Card Creation & Refinement CLI (`scripts/card-cli.mjs`, `core/store.mjs`, `skills/soul/SKILL.md`, `plugin.json`)** (thanks `@SEANPNEX`, #1): Adds a zero-dependency `scripts/card-cli.mjs` CLI (`get`, `save`, `backup`, `restore`, `list`, `bind`, `--avatar-file` with file/size pre-check, `--backup`) and atomic per-card `backups/cards/` snapshots (pruned at 20 per card) so users can ask the Agent directly in Antigravity chat to create or refine free-form Markdown persona cards from an idea or image while keeping Soul Studio decoupled from chat orchestration.

### Fixed
- **macOS `2.36.0` Metadata Shield & Quiet Hook Execution (`core/host-compat.mjs`, `hooks.json`)** (thanks `@SEANPNEX`, #1): Automatically shields `2.36.0` on `darwin` (where `hub-2.36.0` triggers `ScrubInternalFields` panics on non-empty `metadata`) while preserving Linux `2.36.x` inline badges, and invokes `PreInvocation` with `node --no-warnings=ExperimentalWarning` to eliminate Node 22 SQLite stderr log spam.
- **Card CLI Pre-Validation & Restore Ownership Guard (`scripts/card-cli.mjs`)**: Pre-validates `--bind` scope/conversation requirements before writing cards or backups during `save`, and enforces `${kind}-${id}.*.md` ownership matching for bare backup filenames in `restore`.

## [0.2.2] - 2026-12-02

### Added
- **Project Contributor & Agent Documentation (`AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/WORKFLOW.md`)**: Added a concise root `AGENTS.md` capturing `agy-soul`'s design philosophy and engineering conventions, paired with living architecture and development/release workflow guides in `docs/` (marking `docs/PLAN.md` as the historical `v0.1.0` blueprint).

### Changed
- **Restrained English Hook Prompt Protocol (`core/compiler.mjs`, `hooks/inject.mjs`, `sidecars/soul_studio/main.mjs`)**: Upgraded injected `<soul_protocol>`, `<soul_memory>`, `<agy_soul_anchor>`, and `<agy_soul_clear>` templates to concise, card-first English framing aligned with Antigravity's system prompt, and wired explicit transition/clear reasons (`switch`, `compact`, `reanchor`, `recover`, `paused`, `default`) from `hooks/inject.mjs` into prompt compilation while preserving the `companion` Artifact Purity Shield.
- **English Memory Framing & Temporal Reunion Cues (`core/memory.mjs`, `core/temporal.mjs`)**: Updated memory snapshot headers and `<soul_flashback>` framing to concise English, included ISO date context in `<context_time>`, and introduced graduated English reunion cues across inactivity durations.
- **Neutral Studio Editor Placeholders (`sidecars/soul_studio/web/app.mjs`)**: Neutralized leftover character names in card editor placeholders to keep all default copy generic and neutral.

### Fixed
- **Windows Lock-Safe Self-Updater & Crash-Recovery Journal (`core/updater.mjs`, `core/atomic-fs.mjs`, `scripts/install.mjs`, `sidecars/soul_studio/main.mjs`)**: Replaced directory-level swaps with in-place file-level lock-safe synchronization (`syncDirectoryLockSafe`) so in-panel updates and pure-copy installs never rename or delete active Windows directory handles (such as `sidecars/soul_studio/`). Added transient lock retries, `.old.<ts>` file retirement with startup sweeping, and an `fsync`-persisted crash-recovery journal for forward completion or lock-safe rollback.
- **Character-Only Prompt Tag & Macro Safety (`core/compiler.mjs`, `core/i18n.mjs`)**: Prevented dangling `<user_persona>` references and `{{user}}` pronoun inversion when a character card is active without a user card.

## [0.2.1] - 2026-12-01

### Added
- **Bilingual README & AGY Market Install Guide**: Published English `README.md` alongside `README.zh-CN.md` and documented installation via AGY Market (`agy-soul` / `Soul Studio`).
- **Dynamic Installed Plugin Name Resolution (`core/paths.mjs`, `core/compiler.mjs`, `sidecars/soul_studio/`)**: Added `resolveInstalledPluginName` and `buildSoulStudioBadgeLink` so inline sidecar badges, composer pill deep-link matching, and built-in self-updates automatically preserve and honor scoped install names (e.g. `sparkbubble--agy-soul`) alongside native `agy-soul`.

### Changed
- **Expanded `RUNTIME_ENTRIES` (`core/updater.mjs`)**: Included `README.zh-CN.md` and `LICENSE` in pure-copy installs and in-panel atomic updates.

## [0.2.0] - 2026-12-01

### Added
- **Antigravity 2.37.0 Host Compatibility Shield (`core/host-compat.mjs`)**: Automatically detects the running Antigravity host version (`env.ANTIGRAVITY_LS_VERSION` → `ANTIGRAVITY_AGENTAPI_EXE` → live-PID `daemon/hub_*.json`), persists a read-only cache to `host-env.json`, and forces plain `systemMessage` delivery (omitting `metadata.user_markdown`) on `2.37.0` to avoid the host `utils.ScrubInternalFields` panic while preserving inline badge support on `2.36.x`.
- **Legacy Session Auto-Heal (`hooks/inject.mjs`)**: Automatically recovers active conversations stuck without persona injection after upgrading to `2.37.0` via `runtime.lastDeliveryMode` tracking (`reason = 'recover'`).
- **New-Chat Pre-Selection Draft (`pendingDraft`)**: Allows selecting a character/user/mode or favorite from the composer pill or half-screen Aux Pane before sending the first message in a blank conversation without mutating project (`workspace`) or `global` defaults; auto-claims on message #1 with race-safe hook fallback and automatic sidecar materialization.
- **Strict Two-Way Live Sync (`stateRevision` + `POST /api/sync/status` + Unified `workspacePath` Cache)**: Sidecar tracks monotonic `stateRevision` plus external file mtime fingerprints and an LRU `workspaceByConv` cache so edits from the composer pill, half-screen Aux Pane, or CLI/files stay in sync within ~1.5s without clobbering dirty drafts.
- **Per-Scope Playing Mode Controls (A3)**: Sticky header always mirrors the current conversation (or new-chat draft), while Stage scope tabs (`conversation` / `workspace` / `global`) each expose an independent tri-state playing mode selector.
- **In-Panel Update Check & Zero-Dependency Auto-Updater (`core/updater.mjs`)**: Checks upstream GitHub releases/tags from `SparkBubble/agy-soul` and supports one-click atomic self-update with rollback protection and smooth managed sidecar restart, never touching `~/.gemini/config/agy-soul/`.
- **2.37.0 / 2.36.0 Dual-Compatible Pill-to-Aux-Pane Opener**: Composer pill deep-links now focus an open Aux Pane tab or automatically trigger Antigravity `2.37.0` (`··· → Plugins → Soul Studio`) and `2.36.0` (`+ → Soul Studio`) menus with Fail-Open guidance.
- **Inline Unsaved-Draft Guard (`#editor-unsaved-confirm`)**: Protects dirty card edits in Soul Studio Library from accidental loss when switching cards, switching kinds, creating a new card, or receiving deep-link intents from the composer pill.

### Changed
- **Default `chatBadgeStyle`**: Changed default from `'inline_badge'` to `'native_collapsible'` for new installs while preserving existing users' saved preference in `settings.json` (and showing a live degradation notice in Settings when the `2.37.0` shield is active).
- **Pure-Copy Installer (`scripts/install.mjs`)**: Standardized on pure copy installation (`node scripts/install.mjs` / `--copy`) with automatic migration from legacy symlinks; removed `--link` mode.
- **Hook & Memory Hot-Path Performance**: `hooks/inject.mjs` short-circuits `transcript.jsonl` fallback scanning whenever SQLite `steps` is readable, and `isPendingReflectionEffective` checks memory file `mtimeMs` via `statSync` only (zero file reads).

### Fixed
- **Windows Cross-Platform Hardening**: Normalized Windows drive letters, `file:///c%3A/...` URIs, UNC paths, and case-insensitive workspace binding lookup (`core/paths.mjs`, `core/store.mjs`, `core/resolver.mjs`, `web/app.mjs`); added bounded retry on transient `EPERM`/`EBUSY`/`EACCES` rename locks (`core/atomic-fs.mjs`); handled Windows directory junctions safely in `scripts/install.mjs`; invoked `tar` with relative paths and `cwd: workDir` in `core/updater.mjs` so drive letters (`C:\...`) are never parsed as remote host specs.
- **Avatar Lifecycle & Clone Consistency**: Clearing or replacing a card's avatar now removes orphaned avatar files when unreferenced; cloning a card (in both structured and raw `.md` modes) preserves edits and duplicates the avatar into its own isolated file.
- **Inline Journal Edit & `Ctrl/Cmd + S` Polish**: Background polling refreshes no longer wipe active inline journal edits; `Ctrl/Cmd + S` reliably suppresses the browser Save Page dialog across all Studio tabs and saves inline journal edits or new entries.

### Removed
- **Left Sidebar Full-Screen Workbench (`/studio` & `SIDECAR_UI_ENTRYPOINT_SIDEBAR`)**: Converged UI entrypoints onto the right-hand half-screen Aux Pane (`/`) and optional composer status-bar pill; `/studio` now returns `404`.

## [0.1.0] - 2026-11-29

Initial public release of **agy-soul (Soul Studio)** for Google Antigravity.

### Added

#### Phase 1 — Core Persona Engine & Soul Studio Aux Pane
- **Pure Free-Form Markdown Cards**: Character cards (`characters/<id>.md`), user cards (`users/<id>.md`), and character × user relationship notes (`pairs/<char>__<user>.md`) stored with JSON-escaped YAML frontmatter that safely preserves horizontal rules (`---`) and supports `{{char}}` / `{{user}}` macro expansion.
- **Minimal Neutral First-Run Seeding**: Automatically seeds 2 neutral, editable, deletable example cards (`example-character` / `示例角色` and `example-user` / `示例用户`) once without respawning after deletion.
- **3-Tier Tri-State Inheritance**: Deterministic resolution across `conversation > workspace > global` scopes with inherit (`undefined`), explicit vanilla override (`null`), and card binding (`<id>`), plus missing-card degradation warnings.
- **KV-Cache-Friendly Differential Injection (`PreInvocation`)**: Computes SHA-256 content fingerprints (excluding timestamps and anchor counters), injects only on first turn, binding/card edit, `/compact` checkpoint recovery, or manual re-anchor, and performs zero injection / zero disk writes during steady-state same-turn tool loops.
- **Artifact Purity Shield (`companion` vs `immersive`)**: Default `companion` mode keeps natural-language dialogue in character while enforcing clean, professional, persona-free code, comments, docs, commits, and tool arguments; `immersive` mode enables full in-character roleplay with on-demand OOC pause.
- **Temporal & Reunion Whispers**: Appends subtle local time-of-day context on full injection and a lightweight one-line reunion whisper after configurable inactivity gaps (`reunionGapMinutes`, default `240` min) without polluting cache fingerprints.
- **Subagent & Swarm Worker Guard**: Protects child/subagent sessions from inheriting global personas by default (`applyToSubagents: false`) via fast read-only `node:sqlite` metadata inspection.
- **Single-Writer Concurrency Isolation & Fail-Open Safety**: Separates `bindings.json` (UI/CLI writer) from per-conversation `runtime/<convId>.json` (Hook writer), uses atomic writes, and guarantees Fail-Open `{}` exit `0` behavior in hooks.
- **Soul Studio Aux Pane (`/`)**: Zero-bundler, zero-token Sidecar Web UI synced to host theme tokens and active conversation, featuring live token estimation, full prompt preview, favorites bar (up to 12 presets), pure Markdown card editor, avatar upload (`<= 2MB`), pause/resume, and re-anchor controls.

#### Phase 2 — Three-Layer Pure-Markdown Soul Memory & First-Person Journal
- **3-Layer Pure-Markdown Memory Store**:
  - Shared user facts (`memories/shared/<userId>.md`) shared across characters.
  - Pair core impressions (`memories/pairs/<char>__<user>/core.md`) isolated per character × user pair.
  - First-person character journal (`memories/pairs/<char>__<user>/journal.md`) with structured HTML comment headers (`id`, `date`, `pinned`, `tags`, `conv`).
- **Hard Budget Trimming & Single-Shot Flashback**: Enforces `memoryMaxChars` (default `3200`) along entry boundaries (pinned entries first, then most recent `K` entries) and triggers deduplicated single-shot keyword/tag flashback (`<soul_flashback>`) on steady-state turns without breaking KV cache.
- **Zero-API-Key Reflection Loop**: Lightweight `Stop` hook (`hooks/reflect-signal.mjs`, `<20ms`) increments turn counters and raises a subtle panel reflection badge after `reflectionSuggestTurns` (default `10`), paired with `scripts/memory-cli.mjs` and `skills/soul/SKILL.md` for natural in-chat first-person journaling.
- **Soul Studio「记忆手账」UI**: Three dedicated views for shared facts, core impressions, and first-person journal entries with pin/unpin, tag filtering, inline editing, creation, and deletion.

#### Sidebar Full-Pane Studio & Optional Composer Status-Bar Pill
- **Native Left Sidebar Full-Pane Entry**: Registers `SIDECAR_UI_ENTRYPOINT_SIDEBAR` at `/studio` alongside the Aux Pane (`/`) and inline chat badge `[Soul Studio](sidecar://agy-soul/soul_studio/)`.
- **Optional Composer Status-Bar Persona Pill (Experimental)**: Zero-Enable Ephemeral CDP + loopback-only HTTP/SSE bridge mounting an isolated Shadow DOM persona pill into `.agy-composer-footer`, tracking live `[data-cascade-id]`, providing a quick-switch popover (favorites, cards, mode, pause/resume, re-anchor), and deep-linking directly to Soul Studio for adding or editing cards.
- **Fail-Open Standby & Clean Teardown**: Silently stays on standby with zero errors when CDP is unavailable, never modifies `app.asar` or holds persistent CDP WebSockets, and supports one-click disable with full DOM teardown in Settings.

#### Packaging, Tooling & Quality
- **Zero-Dependency Local Installer (`scripts/install.mjs`)**: Supports `--link`, `--copy`, `--status`, `--uninstall`, `--plugins-dir`, and `--force`, always preserving user data under `~/.gemini/config/agy-soul/`.
- **Strict Validation & Built-In Test Suite**: Passes `agy plugin validate . --strict --json` with zero findings and ships comprehensive `node:test` coverage across core, hooks, memory, sidecar API, and pill bridge.
