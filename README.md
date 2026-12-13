# `agy-soul` · Soul Studio Persona Plugin

[![Release](https://img.shields.io/badge/release-v1.0.0-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#key-features)

English · **[简体中文](./README.zh-CN.md)** · **[日本語](./README.ja.md)**

**Give Google Antigravity a familiar collaborator.** Choose how your assistant speaks, tell it how you like to work, and keep a journal you can open and edit as Markdown.

Soul Studio runs on Node.js built-ins with no frontend build or persistent MCP tools. In **Companion** mode, the character speaks in conversation while code, diffs and technical documents stay focused on the task.

### Try it in one chat

1. After [installation](#installation-upgrading--uninstallation), open **··· → Plugins → Soul Studio** from your chat. On Antigravity 2.36, use **+ → Soul Studio** in the right pane.
2. In **Market**, preview a card and choose **Adopt & Use in This Chat**. Or write one in **Cards**, save it and select it under **Stage → This Chat**. Send a message and check the delivery status on **Stage**.
3. To try memory, create and select a **User Card** as well. Ask “Write in our journal that I prefer an example before the explanation.” Open **Journal** to check the entry for that character and user.

A character works on its own. Shared facts belong to a user card. Core memories and journal entries belong to a specific character and user together.

---

## Key Features

| Area | Capabilities |
| :--- | :--- |
| **Ultra-Light Zero-Overhead Architecture** | Zero `npm install` dependencies, zero frontend bundling, zero persistent MCP tools, and zero edits to `rules/AGENTS.md` (Layer 0). |
| **Zero-Server Soul Market** | Dedicated **Market** tab backed directly by [`SparkBubble/agy-soul-cards`](https://github.com/SparkBubble/agy-soul-cards) with multi-channel HTTPS failover (`GitHub Pages` `ETag/304` → `jsDelivr` → `GitHub Raw` → offline local cache). Supports trilingual filtering + **All Languages** toggle (`zh-CN → en → ja` fallback), GitHub Discussions likes & sorting, full Markdown prompt preview with SHA-256 verification, one-click **Adopt** / **Adopt & Use in This Chat**, modification protection & auto-backup updates, and arbitrary GitHub URL preflight import. |
| **Zero-Seed Start & Ghost Writing Guide** | Starts completely clean with **0 auto-seeded example cards** (never touching existing user cards), guiding new users to either browse Soul Market or write their first card with a low-contrast, theme-adaptive **Ghost Writing Guide** overlay inside the empty editor that fades the moment you start typing. |
| **Quiet-Luxury Soul Studio Aux Pane** | Editorial 2-row frosted header with 5 top-level tabs (`Stage`, `Cards`, `Market`, `Journal`, `Settings`), a Stage **Hero Soul Card** with Canvas-sampled **Avatar Ambient Aura**, a **Favorites Avatar Quick-Switch Dock** (up to 12 presets), a Cards **List ↔ Focus Editor** workflow with **Backup History Rollback** and **Market Submission Export Bundle** (`meta.json` + `card.<lang>.md`), custom Quiet-Luxury popovers, grouped Settings cards, and a visual **Soul Volume Meter** showing segmented token breakdown (`protocol` / `character` / `user` / `pair` / `memory`) alongside delivery status and KV-Cache steady indicator. |
| **Full Trilingual Support (`EN` / `中文` / `日本語`)** | Natural English (default, zero CJK/kana leakage), Simplified Chinese, and Japanese across the Aux Pane, Soul Market filter, Composer Pill, and chat badges, switched via a compact native header popover (`🌐 EN ▾` / `🌐 中文 ▾` / `🌐 日本語 ▾`) synced in real time. |
| **Pure Free-Form Markdown Cards & Chat-Native Card CLI** | Character cards, User cards, and Character × User relationship notes use free-form Markdown with JSON-escaped YAML frontmatter — no rigid templates, preserves `---` horizontal rules in body text, supports `{{char}}` / `{{user}}` macro expansion, local avatar uploads (`<= 2MB`, unsafe SVG rejected), and chat-initiated AI card creation/refinement with automatic backups via `scripts/card-cli.mjs` + `skills/soul/SKILL.md`. |
| **3-Tier Tri-State Inheritance & KV-Cache Injection** | Resolves deterministically across `Conversation > Workspace > Global` (`Inherit / Explicit Vanilla / Pinned Card`, per-scope mode, OOC Pause, Re-anchor). The `PreInvocation` hook uses SHA-256 content fingerprints to inject only on first turn, card/binding edits, `/compact` recovery, or manual Re-anchor — **0 injection** on steady-state turns and **0 disk writes** across same-turn tool loops. |
| **Artifact Purity Shield & Temporal Whispers** | In `companion` mode the prompt asks the assistant to keep its voice in conversation and use professional language for code, comments, documentation, commits and tool calls. Local time hints and reunion messages after an idle period (four hours by default) stay out of the cache fingerprint. |
| **Three-Layer Pure-Markdown Soul Memory** | Cross-character shared user facts plus per-(Character × User) core impressions and first-person journals; features hard character-budget trimming, single-shot deduplicated keyword flashback, non-blocking `Stop` hook reflection prompts, `<character_persona id="...">` prompt tags, and `memory-cli.mjs` with `--conv` active-pair auto-resolution, `resolve`, and mismatch guard — **no third-party LLM API key required**. |
| **Smart Update Notifications & Dual-Entry Sync** | Converged onto the **right-hand half-screen Aux Pane (`/`)** and an optional **composer status-bar pill** strictly scoped to the current conversation (including new-chat pre-selection drafts), with transcript-verified delivery feedback, trilingual `releases.json` multi-version upgrade summaries, a full-width Aux Pane update banner, and a Composer Pill pulsing indicator light & Popover update card with synced **"Dismiss this version"**. |

---

## Requirements & Compatibility

### 1. Supported Environments

- **Host Application**: Google Antigravity (full compatibility with **`2.37.0`** and **`2.36.0`**; includes an automatic host version shield that falls back to native collapsible delivery on `2.37.0` and macOS `2.36.0` to bypass the host `metadata` bug while preserving inline badges on Linux `2.36.x`).
- **Node.js** `>= 22.5`. We recommend **v24+**. On Node 22.5–22.12, [built-in SQLite](https://nodejs.org/api/sqlite.html#sqlite) requires an experimental flag. When SQLite is unavailable, persona injection still works. Subagent detection depends on the host flag, and compaction detection falls back to the transcript and step count.
- **Operating Systems**: Linux / macOS / Windows.
  - **Unified User Data Directory**: Defaults to `~/.gemini/config/agy-soul/` across all platforms (overrideable via `AGY_SOUL_DATA_DIR`).
  - **Composer Pill CDP Auto-Discovery Paths** (optional experimental pill only): Checks `AGY_SOUL_CDP_PORT` (or `AGY_BROWSER_ACTIVE_PORT_FILE`) first, then probes platform `DevToolsActivePort` files:
    - Linux: `$XDG_CONFIG_HOME/Antigravity/DevToolsActivePort` or `~/.config/Antigravity/DevToolsActivePort`
    - macOS: `~/Library/Application Support/Antigravity/DevToolsActivePort`
    - Windows: `%LOCALAPPDATA%\Antigravity\User Data\DevToolsActivePort`, `%LOCALAPPDATA%\Antigravity\DevToolsActivePort`, or `%APPDATA%\Antigravity\DevToolsActivePort`
    - If none exist or the recorded port is inactive, falls back to probing `127.0.0.1:9339`; stays silently on standby if unavailable.

### 2. Ideal Use Cases

- Users who want to discover ready-to-use community personas in **Soul Market** or maintain custom Markdown persona/user cards in Git.
- Developers who write code and configs daily and want characterful conversation paired with strictly clean, professional code, comments, docs, and commits (`companion` mode).
- Users who want long-term facts, relationship impressions, and first-person character journals across sessions without configuring external LLM API keys or paying persistent MCP token overhead.

### 3. Native Core vs. Optional Composer Pill

| Capability Tier | Included Features | Footprint & Dependencies | Fallback When Unavailable |
| :--- | :--- | :--- | :--- |
| **Native Core**<br>(Out of the Box) | `PreInvocation` differential injection (with host compatibility shield, silent-drop transcript verification & bounded auto-retry), `Stop` reflection prompts, Artifact Purity Shield, temporal/reunion whispers, subagent guard, right-hand half-screen Aux Pane (`/` via `··· → Plugins` / 2.36 `+` / `[Soul Studio](sidecar://agy-soul/soul_studio/)`), **Soul Market**, Backup History Rollback, Market Export Bundle, Soul Volume Meter, Memory Journal, `card-cli.mjs` / `memory-cli.mjs`, and trilingual smart update banner & one-click auto-updater | **100% zero DOM / CDP intrusion**; uses only official Antigravity Hooks + Sidecar APIs | Always available once installed and enabled |
| **Composer Status-Bar Pill**<br>(Optional Experimental Enhancement) | Renders a Shadow DOM persona pill and quick-switch popover inside `.agy-composer-footer`: live `[data-cascade-id]` tracking, trilingual UI (`EN` / `中文` / `日本語`), one-click switching for the current chat's favorites / character / user / mode / pause / re-anchor, new-chat pre-selection draft before message #1 (without mutating workspace/global defaults), a pulsing **update indicator light** & top Popover update card (Update Now / View Details / Dismiss synced with Aux Pane), and deep-links directly into the Aux Pane | Uses **Zero-Enable Ephemeral CDP + loopback HTTP/SSE bridge**; requires `DevToolsActivePort` or `--remote-debugging-port`. **Never modifies `app.asar`**, **never holds persistent CDP WebSockets**, and **never enables `Runtime.enable`/`Page.enable`** | Automatically **fails open into silent standby** when CDP is unavailable — zero errors, zero impact on native features; can be toggled off at any time in Settings with full DOM teardown |

### 4. Scope & Non-Goals

- **Subagents & Swarm Workers Excluded by Default**: `settings.applyToSubagents` defaults to `false`, using fast read-only `node:sqlite` metadata inspection to prevent background engineering subagents from inheriting global personas (can be enabled in Settings or explicitly bound per child conversation if desired).
- **Not a Heavy Vector DB / RAG Replacement**: Memory focuses on human-editable pure-Markdown journals (budget trimming + single-shot keyword/tag flashback) rather than million-document semantic vector search.
- **Antigravity-Specific**: Built directly on Google Antigravity's native `PreInvocation` / `Stop` hooks and Sidecar Web UI protocol.

---

## Installation, Upgrading & Uninstallation

`agy-soul` uses **Pure Copy** installation to `~/.gemini/config/plugins/agy-soul`. Once installed, you do not need to keep the source repository around, and you can receive trilingual upgrade highlights and apply upstream releases directly inside Soul Studio or the Composer Pill.

### Option 1: Install via AGY Market (Recommended)

If you have [AGY Market](https://github.com/azwosile/agy-market) installed, search for **`agy-soul`** (or **`Soul Studio`**) in the AGY Market Sidebar (`[AGY Market](sidecar://agy-market/market_pane/)`) for one-click verified installation and updates, or install directly via CLI:

```bash
npx --yes github:azwosile/agy-market add https://github.com/SparkBubble/agy-soul
```

### Option 2: Install via Git Clone

```bash
git clone https://github.com/SparkBubble/agy-soul.git
cd agy-soul

# 1. Pure-copy runtime files to ~/.gemini/config/plugins/agy-soul (default mode, same as --copy)
node scripts/install.mjs

# 2. Inspect installation status and user data directory summary
node scripts/install.mjs --status
```

### Option 3: Install from a Release Archive

1. Download and extract the latest `agy-soul` archive from [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases).
2. Run inside the extracted directory:

```bash
node scripts/install.mjs --copy
```

> Optional flags: pass `--plugins-dir <path>` to target a custom plugins directory (default `~/.gemini/config/plugins`). Legacy symlink installs are automatically migrated to pure copy on reinstall. If a non-`agy-soul` file/folder already exists at the target path, the installer safely aborts unless `--force` is passed.

### Upgrading & Hot Reload

- **Smart In-Panel & Pill One-Click Update (Recommended)**: When a newer release is available, Soul Studio fetches concise trilingual release highlights from `releases.json` (aggregating multi-version spans automatically if you are several versions behind) and shows a full-width update banner beneath the Aux Pane header alongside a pulsing indicator light & update prompt card in the Composer Pill. Click **Update Now** to download, verify, and atomically swap runtime files (never touching `~/.gemini/config/agy-soul/`), then smoothly restart the Sidecar — or click **Dismiss this version** to silence both surfaces until a newer release arrives.
- **Manual CLI Upgrade**: Pull or extract the new release and re-run `node scripts/install.mjs --copy`.
- **Manual Hot Reload (Optional)**: After manually overwriting files via CLI, disable and re-enable `agy-soul` once in Antigravity's **Plugins Manager** (or via `[agy-soul](customization://agy-soul)`) to hot-reload the Sidecar UI/server without restarting Antigravity; hooks pick up the updated files automatically on the next turn.

### Uninstallation

```bash
node scripts/install.mjs --uninstall
```

> Uninstalling only removes the plugin directory (`~/.gemini/config/plugins/agy-soul`). It **never deletes** your character cards, user cards, relationship notes, avatars, card backups, or memory journals in `~/.gemini/config/agy-soul/`.

---

## Quick Start

1. **Clean Zero-Seed Start & Empty-State Ghost Writing Guide**
   - Brand-new installs start clean with **0 auto-created example cards** (existing cards from earlier versions are never deleted).
   - Empty **Stage** and **Cards** views welcome you with two direct actions: **Browse Soul Market** or **Write Your First Card**.
   - When creating a new card, the empty Markdown editor displays a low-contrast, theme-adaptive **Ghost Writing Guide** tailored to Character or User cards in your chosen language — it fades away the moment you start typing.
2. **Two Ways to Open Soul Studio (Trilingual & Live-Synced)**
   - **Right-Hand Half-Screen Aux Pane (`/`, Primary Studio)**: On Antigravity `2.37.0+`, click `··· → Plugins → Soul Studio` in the conversation top-right menu (on `2.36.x`, click `+ → Soul Studio` in the right pane), or ask the assistant to open Soul Studio and click the [Soul Studio](sidecar://agy-soul/soul_studio/) pill in chat. Switch seamlessly between **English**, **简体中文**, and **日本語** via the top-right `🌐 EN ▾` popover across the 5 tabs (`Stage`, `Cards`, `Market`, `Journal`, `Settings`).
   - **Composer Status-Bar Pill** (when CDP is available): Click the persona pill in the composer footer to quickly switch the **current conversation's** favorite preset, character card, user card, `companion`/`immersive` mode, pause (OOC), or re-anchor — or pre-select a persona before sending message #1 in a blank chat (without changing workspace/global defaults) — and act on update alerts directly from the popover. Both surfaces stay in strict two-way sync via `stateRevision` + SSE.
3. **Discover & Adopt Characters in Soul Market**
   - Open the **Market** tab to browse the zero-server [`SparkBubble/agy-soul-cards`](https://github.com/SparkBubble/agy-soul-cards) catalog.
   - By default, cards are filtered to your current UI language; toggle **All Languages** to explore every community card with automatic `zh-CN → en → ja` display fallback. Sort by **Recommended**, **Most Liked** (from GitHub Discussions), **Newest**, or **Lightweight Tokens**, inspect the full Markdown prompt, and click **Adopt to Library** or **Adopt & Use in This Chat**.
   - Use **Import URL** to preview a supported GitHub card or directory before importing. Review the text before you use a community card. For a card you edited, choose **Save as New Copy** or **Backup Original & Overwrite** when updating.
4. **Stage Hero Card, Favorites Dock, Volume Meter & History Rollback**
   - The **Stage** tab features a **Hero Soul Card** accented by Canvas-sampled **Avatar Ambient Aura**, followed by your **Favorites Avatar Quick-Switch Dock** (up to 12 presets) and independent `Conversation` / `Workspace` / `Global` tri-state selectors.
   - Click the token count in the header for an **estimate** of how the protocol, character, user, relationship and memory contribute to the prompt. You can also check whether the prompt reached the conversation.
   - In **Cards**, open **History** to preview or restore the last 20 Markdown snapshots per card. Studio backs up the previous text before a changed save, Market update or restore. Restoring text keeps the current avatar. Image files have no version history.
   - **Share** exports Markdown for either card type. Character cards also include a submission template for `agy-soul-cards`. Check the detected language, author and license before submitting. Review personal details before sharing a user card.
5. **Soul Memory & Natural In-Chat Card/Journal Workflows**
   - Ask the assistant in chat to create or refine a card, or to write a journal entry. The skill backs up existing cards before editing. Pass `--conv <conversationId>` to `memory-cli.mjs` to target the current pair. Run `resolve --conv <conversationId> --json` to check the IDs first. Journal refreshes after a CLI write and keeps an unsaved draft with its original pair if you switch.
   - After a configurable number of turns (default `10`), the `Stop` hook lights a subtle reflection indicator on the **Journal** tab so you can read, pin, filter by tag, edit inline, or delete entries across **Shared User Facts / Pair Core Impressions / First-Person Journal**.

---

## File Format Reference

All cards and memories live in `~/.gemini/config/agy-soul/`. You can edit them in Soul Studio or in any text editor. YAML frontmatter string scalars use JSON double-quote escaping for full punctuation safety; the Markdown body is completely free-form and preserves embedded `---` horizontal rules verbatim. *(The snippets below are illustrative format examples — fresh installs start with 0 files until you create or adopt cards.)*

### Character Card (`characters/<id>.md`)

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "Example Character"
tagline: "Clear, warm, efficiency-minded collaborator"
avatar: ""
defaultMode: "companion"
anchor: "{{char}}: Collaborate with {{user}} in a warm, clear, well-structured voice."
tags:
  - "companion"
  - "coding"
createdAt: "2026-12-13T00:00:00.000Z"
updatedAt: "2026-12-13T00:00:00.000Z"
---

Write free-form Markdown here describing voice, habits, and 2–3 sample lines.

- Style: natural, concise, and clear; address the user as {{user}}.
- Collaboration: lead with conclusions before expanding details, and confirm boundaries when uncertain.
```

### User Card (`users/<id>.md`)

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "Example User"
tagline: "Personal profile"
avatar: ""
tags:
  - "profile"
createdAt: "2026-12-13T00:00:00.000Z"
updatedAt: "2026-12-13T00:00:00.000Z"
---

- Preferred language: English.
- Communication style: concise, well-structured answers with runnable examples when helpful.
```

### Relationship Notes (`pairs/<pairKey>.md`)

Most pairs use `<char-id>__<user-id>`. If the filename can represent more than one pair of valid IDs, Studio uses `<char-id>@<user-id>` instead. Run `node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json` to check the exact `pairKey`. For an ambiguous old file, Studio reads a relationship note only when both IDs in the header match. Older impressions and journals without a clear owner stay on disk and out of prompts. In **Journal**, expand the review notice to see their paths and copy the data folder location. Verify each entry before copying it into the correct pair.

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---

Prefer concise, direct collaboration during daily coding; lay out trade-offs before committing to major architectural changes.
```

### First-Person Journal Entry (`memories/pairs/<pairKey>/journal.md`)

Each entry is delimited by a standard HTML comment header (invisible in rendered Markdown, unambiguous in plain text):

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="architecture,agreement" conv="example01" -->
Mapped out the project's module boundaries with Example User today. They care a lot about zero dependencies and maintainability—next time we design a feature, check whether any new abstraction is truly needed first.
```

---

## Directory Layout & Architecture

### User Data Directory (`~/.gemini/config/agy-soul/`)

Overrideable via `AGY_SOUL_DATA_DIR` so Hooks and the Sidecar always share a single source of truth:

```text
~/.gemini/config/agy-soul/
├── characters/                          # Character cards (<id>.md)
├── users/                               # User profile cards (<id>.md)
├── pairs/                               # Character × User relationship notes (<pairKey>.md)
├── avatars/                             # Local avatars (png/jpg/jpeg/webp/svg, <= 2MB)
├── backups/cards/                       # Timestamped card backup snapshots (pruned >20 per card)
├── market-cache/                        # Soul Market local cache (Sidecar/CLI only; Hooks never read)
│   ├── index.json                       # Cached catalog index from SparkBubble/agy-soul-cards
│   ├── index.meta.json                  # Conditional ETag / Last-Modified cache metadata
│   ├── cards/<key>/<lang>.md            # Cached remote Markdown card variants
│   └── avatars/<slug>.<ext>             # Validated remote avatar cache
├── market-receipts.json                 # Adopted card provenance & SHA-256 map (Sidecar/CLI only)
├── memories/                            # Three-layer pure-Markdown soul memory
│   ├── shared/<user-id>.md              # Shared user facts across characters
│   └── pairs/<pairKey>/
│       ├── core.md                      # Isolated Character × User core impressions
│       └── journal.md                   # Character first-person journal stream
├── runtime/<convId>.json                # Per-conversation Hook-owned runtime state (retains latest 200)
├── updates/                             # Updater cache (releases-cache.json), recovery journal & retired files
├── host-env.json                        # Host version compatibility cache written by Sidecar (Hook read-only)
├── bindings.json                        # 3-tier bindings, pendingDraft & favorites (UI/CLI writer only)
└── settings.json                        # Plugin preferences (incl. language, dismissedUpdateVersion, custom feeds)
```

### Plugin Repository Structure

```text
agy-soul/
├── plugin.json                          # Plugin manifest & metadata
├── hooks.json                           # Root Hook registration (PreInvocation + Stop)
├── releases.json                        # Source-only trilingual release highlights (excluded from RUNTIME_ENTRIES)
├── README.md / README.zh-CN.md / README.ja.md  # Trilingual documentation
├── assets/logo.svg                      # Plugin logo
├── core/                                # Zero-dependency shared core modules
│   ├── paths.mjs                        # Data/market paths, ID/path allowlists, Windows/URI & SQLite resolution
│   ├── atomic-fs.mjs                    # Same-directory temp atomic writes, Windows retry & traversal guards
│   ├── yaml-md.mjs                      # Safe YAML frontmatter + pure Markdown parser
│   ├── host-compat.mjs                  # Host version detection, metadata shield & version cache
│   ├── updater.mjs                      # GitHub Release checker, releases.json multi-version summary & lock-safe updater
│   ├── market.mjs                       # Zero-server Soul Market engine (failover, ETag/304, SHA-256, receipts, URL import)
│   ├── store.mjs                        # Zero-seed card/pair/avatar/binding/draft/settings/backup/runtime store
│   ├── pairs.mjs                        # Pair notes, memory paths and legacy compatibility
│   ├── resolver.mjs                     # 3-tier tri-state inheritance (incl. pendingDraft) & SHA-256 hash
│   ├── temporal.mjs                     # Local time-of-day & graduated reunion whisper generator
│   ├── compiler.mjs                     # Soul bundle compiler, Artifact Purity Shield, macros & segmented token breakdown
│   ├── delivery.mjs                     # Transcript-backed delivery verification & ground-truth status
│   ├── memory.mjs                       # 3-layer memory store, budget trimmer & single-shot flashback
│   └── i18n.mjs                         # Trilingual dictionary (default en / zh-CN / ja)
├── hooks/
│   ├── inject.mjs                       # PreInvocation differential injection state machine (with host shield & retry)
│   └── reflect-signal.mjs               # Ultra-fast non-blocking Stop reflection counter
├── sidecars/soul_studio/
│   ├── sidecar.json                     # Right-hand Aux Pane (/) view declaration
│   ├── main.mjs                         # Sidecar server, token auth, stateRevision sync & /api/* routes
│   ├── host_bridge.mjs                  # Async /_sidecar/* bridge & EPIPE guard
│   ├── cdp_pill_bridge.mjs              # Optional Zero-Enable Ephemeral CDP + loopback HTTP/SSE bridge
│   ├── host_pill_script.mjs             # Host .agy-composer-footer Shadow DOM pill script (trilingual + updates)
│   └── web/                             # Zero-bundler vanilla frontend (index.html / styles.css / app.mjs)
├── skills/soul/SKILL.md                 # Thin skill (panel entry / Soul Market / card authoring / memory CLI)
├── scripts/
│   ├── install.mjs                      # Pure-copy install / status / uninstall CLI
│   ├── card-cli.mjs                     # Zero-dependency card get / save / backup / restore / list / bind CLI
│   └── memory-cli.mjs                   # Zero-dependency memory CLI (resolve, --conv auto-resolution & mismatch guard)
├── test/                                # Automated node:test unit & integration test suite
└── docs/                                # Living architecture, workflow & platform spike notes
    ├── ARCHITECTURE.md
    ├── WORKFLOW.md
    ├── SPIKE_NOTES.md
    └── PLAN.md
```

### Key Architectural Guarantees

- **Single-Writer Concurrency Isolation**: `bindings.json`, `settings.json`, and `host-env.json` are written only by the Sidecar/CLI and read-only for Hooks; `market-receipts.json`, `market-cache/`, `backups/cards/`, and `updates/` are written and read strictly by the Sidecar/CLI (Hooks never touch them); `runtime/<convId>.json` is sharded per conversation, written only by that session's Hook and read-only for the Sidecar. Re-anchor signals travel via incrementing `reanchorToken` in `bindings.json`, eliminating write races.
- **KV Cache Preservation**: Never touches Layer 0 or registers persistent MCP tools; effective config hashes intentionally exclude timestamps, reunion whispers, and anchor counters; steady-state same-turn tool loops (`invocationNum > 0`) perform zero injection and zero disk writes; journal flashbacks are deduplicated per entry ID within each conversation.
- **Security & Fail-Open Guardrails**:
  - Top-level `try/catch` wraps both `PreInvocation` and `Stop` hooks so any unexpected error fails open with `{}` and exit code `0`, never blocking conversation flow.
  - All Sidecar business endpoints enforce `POST` + `X-Sidecar-Token`; local avatars (`<= 2MB`) and Soul Market assets (`<= 300KB` avatars, `<= 64KB` Markdown) validate magic bytes, allowlisted HTTPS hosts, private/loopback IP blocking, SHA-256 checksums, safe SVG rules, and sandboxed headers (`X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`).
  - The composer pill bridge binds strictly to loopback, validates `Host` and `Origin` headers against DNS rebinding and cross-origin access, and never keeps persistent CDP connections open.

---

## Development, Testing & Validation

```bash
# Use temporary data and an empty conversation database directory for this session.
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  mkdir -p "$AGY_SOUL_DB_DIR"

  # Run the built-in tests and validate the installed copy. Expect an empty findings list.
  node --test
  node scripts/install.mjs --copy --plugins-dir "$QA_DIR/plugins"
  agy plugin validate "$QA_DIR/plugins/agy-soul" --strict --json

  # Preview Soul Studio without Antigravity. Press Ctrl+C to stop the server.
  node sidecars/soul_studio/main.mjs --dev
)
```

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md), [docs/WORKFLOW.md](./docs/WORKFLOW.md), and [docs/SPIKE_NOTES.md](./docs/SPIKE_NOTES.md) for living architecture, contributor workflow, and platform verification notes, and [CHANGELOG.md](./CHANGELOG.md) for release history.

---

## FAQ & Troubleshooting

<details>
<summary><strong>Q1: Why are there no example cards when I first install v1.0.0?</strong></summary>

Starting in `v1.0.0`, fresh installs begin completely clean with 0 auto-seeded cards so your library stays clutter-free. From the empty **Stage** or **Cards** view, you can either jump straight into **Soul Market** to adopt a community persona in one click, or open the editor where the unobtrusive **Ghost Writing Guide** walks you through authoring your own card. Upgrading from an earlier version never deletes any cards you already have.
</details>

<details>
<summary><strong>Q2: What happens if I edit a card adopted from Soul Market and a newer version is released?</strong></summary>

New adoptions record the installed card’s body, editable header fields and avatar as a fingerprint in `market-receipts.json`. If they change, you can choose **Save as New Copy** or **Backup Original & Overwrite**. An unchanged card gets a Markdown backup before updating. Older receipts with only a body hash can detect body changes only. Keep a separate copy of any custom avatar you want to retain.
</details>

<details>
<summary><strong>Q3: Why doesn't the composer status-bar pill appear at the bottom of the chat input?</strong></summary>

The composer status-bar pill is an optional experimental enhancement that requires Antigravity to expose `DevToolsActivePort` or `--remote-debugging-port` (or manually setting `AGY_SOUL_CDP_PORT`). When no CDP port is detected, the pill bridge silently enters standby with **zero impact on native features** — you can still access everything via `··· → Plugins → Soul Studio` (or `+` on 2.36) and the `[Soul Studio](sidecar://agy-soul/soul_studio/)` chat pill. If CDP is enabled, also check that the status-bar pill toggle is turned on in Soul Studio **Settings**.
</details>

<details>
<summary><strong>Q4: Why don't my code files, comments, or Git commits carry character catchphrases?</strong></summary>

In the default `companion` mode, the **Artifact Purity Shield** instructs the model to keep character voice in conversation and write technical material in professional language. The model still generates the output, so review it as usual. For roleplay, select `immersive` in the panel or pill.
</details>

<details>
<summary><strong>Q5: After updating the plugin, why didn't the Soul Studio UI or API update immediately?</strong></summary>

Antigravity keeps the Sidecar process running while the plugin is enabled. Upgrading via the in-panel or Composer Pill one-click updater automatically performs a smooth Sidecar restart. If you updated manually via `node scripts/install.mjs --copy`, simply toggle `agy-soul` **off and back on** in **Plugins Manager** to hot-reload the Sidecar without restarting Antigravity; Hook scripts automatically pick up new code on the next conversation turn.
</details>

<details>
<summary><strong>Q6: Why didn't subagents or Swarm workers inherit my global character card?</strong></summary>

For engineering safety, `settings.applyToSubagents` defaults to `false` so background build/test/research subagents aren't unintentionally styled by a global persona. If you want subagents to inherit personas too, enable it in **Settings** or bind a card explicitly to that conversation.
</details>

<details>
<summary><strong>Q7: Will upgrading or uninstalling the plugin delete my cards, avatars, backups, or journals?</strong></summary>

Never. All user data lives outside the plugin directory under `~/.gemini/config/agy-soul/` (or `AGY_SOUL_DATA_DIR`). Neither upgrading nor running `node scripts/install.mjs --uninstall` touches your personal data.
</details>

<details>
<summary><strong>Q8 (Windows Troubleshooting): Sidecar fails to start with <code>'ELECTRON_RUN_AS_NODE' is not recognized</code> under a non-ASCII Windows username</strong></summary>

This is an upstream Google Antigravity bug on Windows accounts whose user folder contains non-ASCII characters (such as Chinese or Japanese characters; see [Issue #2](https://github.com/SparkBubble/agy-soul/issues/2), thanks `@RasakiSSS`). Antigravity generates `%APPDATA%\Antigravity\bin\agy-node.cmd` with Unix LF line endings and a UTF-8 hardcoded non-ASCII path, which triggers a Windows `cmd.exe` multi-byte offset bug when parsing `.cmd` scripts.

**Workaround (PowerShell)**: rewrite `agy-node.cmd` using pure ASCII (`%LOCALAPPDATA%`) with Windows CRLF line endings, and mark it read-only so Antigravity does not overwrite it on the next launch:

```powershell
$cmdPath = "$env:APPDATA\Antigravity\bin\agy-node.cmd"
$exePath = if (Test-Path "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe") {
    '%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe'
} else {
    '%ProgramFiles%\Antigravity\Antigravity.exe'
}

if (Test-Path $cmdPath) { attrib -R $cmdPath }
$content = "@echo off`r`nset ELECTRON_RUN_AS_NODE=1`r`n`"$exePath`" %*`r`n"
[System.IO.File]::WriteAllText($cmdPath, $content, [System.Text.Encoding]::ASCII)
attrib +R $cmdPath

# Verify: should print the Node.js version cleanly
& $cmdPath -v
```

After `& $cmdPath -v` prints a Node.js version, restart Antigravity (or toggle `agy-soul` off and back on). If a future Antigravity update changes its installation path, remove the read-only attribute (`attrib -R "$env:APPDATA\Antigravity\bin\agy-node.cmd"`) before re-applying.
</details>

---

## License

Released under the [MIT License](./LICENSE). Copyright © 2026 SparkBubble.
