# Changelog

All notable changes to `agy-soul` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-13

Soul Studio 1.0 brings community characters into the editor and makes it easier to keep the right memories with the right chat. Card and memory files stay on schema v1.

### Added

- **Soul Market** lets you read a character’s full Markdown, choose a language and adopt it from the [community catalog](https://github.com/SparkBubble/agy-soul-cards) or a supported GitHub link. Save to your library or select the character for this chat. Filter by category and sort by recommendation, likes, date or estimated size.
- **Cards** offers writing prompts in blank editors. Save without changing a binding, then choose **Use in This Chat** or **Use on First Message**. **History** restores up to 20 Markdown snapshots per card. **Share** copies either card type as Markdown and prepares a submission template for characters.
- **Stage** shows the active pair, a strip of up to 12 favorites and a prompt preview with estimated usage by section. Click the token estimate to check delivery.
- **Japanese** joins English and Simplified Chinese in Studio, the optional composer pill, chat badges and the manuals. The language menu also changes the default Market filter.
- **Updates** summarize the versions you missed. Dismissing one version syncs between Studio and the pill. On supported installs the sidecar restarts when watched files change. An open pane defers its reload while you have unsaved edits.

### Changed

- Fresh installs start with an empty library. Upgrading keeps existing cards, including any examples you saved.
- The five tabs share a narrower layout. Market actions stay visible as you scroll through a long card. The editor and Journal keep controls accessible in a narrow pane.
- A prompt or Studio bootstrap reads each selected journal once. Later requests pick up new entries.
- The [Windows startup guide](./README.md#windows) covers the launcher error reported by [@RasakiSSS in #2](https://github.com/SparkBubble/agy-soul/issues/2).

### Fixed

- **Memory in the wrong pair.** Prompt tags include card IDs. The memory CLI resolves `--conv` against the current selection, detects conflicting explicit IDs and reports the target after a write. Clearing a binding no longer revives the last injection. Thanks to [@XiaoYin320 for #3](https://github.com/SparkBubble/agy-soul/issues/3).
- **Overlapping filenames.** Pairs whose old names admit multiple splits now use distinct keys. Unassigned legacy impressions and journals stay on disk. The Journal lists their paths for review without injecting their contents. [Review older files](./README.md#legacy-pairs).
- **Chat switches.** Old conversations, tool calls and delayed responses no longer claim a newer first-message selection or overwrite the current preview.
- **Concurrent edits.** Studio compares cards, notes and individual journal entries before replacing them. You can keep a conflicting card or entry as a copy. Journal drafts retain their original pair and date through filtering, switching and background refreshes.
- **Card history.** Edits and copies preserve custom header fields. Restore backs up the current text and keeps the current avatar. The CLI checks the image before changing a card.
- **Market updates.** A changed source requires a new preview. New adoption records detect edits to names, tags, anchors, modes and images as well as the body. Older receipts can check only the body. Deleting a character in Studio clears its receipt.
- **Hooks.** Large UTF-8 responses finish writing before exit. Persona injection also runs on early Node 22 installations without SQLite.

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
