# `agy-soul` · Soul Studio Persona Plugin

[![Release](https://img.shields.io/badge/release-v0.2.1-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#key-features)

English · **[简体中文](./README.zh-CN.md)**

A **zero-dependency, zero-bundler, zero persistent MCP token overhead** native persona and soul-memory plugin built for **Google Antigravity**.

Author Character cards, User profile cards, and Character × User relationship notes in pure free-form Markdown, switch effortlessly between clean professional coding and vivid, consistent companionship, and accumulate human-readable, Git-friendly three-layer Markdown memories and first-person character journals across conversations.

---

## Key Features

| Area | Capabilities |
| :--- | :--- |
| **Ultra-Light Zero-Overhead Architecture** | Zero `npm install` dependencies, zero frontend bundling, zero persistent MCP tools, and zero edits to `rules/AGENTS.md` (Layer 0). |
| **Pure Free-Form Markdown Cards & AI Card Creation** | Character cards, User cards, and Character × User relationship notes use free-form Markdown with JSON-escaped YAML frontmatter — no rigid templates, preserves `---` horizontal rules in body text, supports `{{char}}` / `{{user}}` macro expansion, local avatar uploads (`<= 2MB`), and AI-native generation from an idea or staged reference image via `scripts/card-cli.mjs`. |
| **3-Tier Tri-State Inheritance** | Resolves deterministically across `Conversation > Workspace > Global`; each scope supports `Inherit / Explicit Vanilla (No Card) / Pinned Card` tri-state selection, up to 12 starred Favorites, one-click OOC Pause, and Re-anchor. |
| **KV-Cache-Friendly Differential Injection** | The `PreInvocation` hook computes SHA-256 content fingerprints and injects only on first turn, card/binding changes, `/compact` checkpoint recovery, or manual Re-anchor — maintaining **0 injection** on steady-state turns and **0 disk writes** across same-turn tool loops. |
| **Artifact Purity Shield** | Default `companion` mode keeps natural dialogue lively and in-character while enforcing 100% clean, professional, persona-free source code, comments, technical docs, Git commits, shell commands, and tool arguments; also offers `immersive` roleplay mode. |
| **Temporal & Reunion Whispers** | Attaches subtle local time-of-day context on full injection and a gentle one-line reunion whisper when a conversation resumes after a configurable idle gap (default 4 hours) — excluded from config fingerprints so KV cache stays intact. |
| **Three-Layer Pure-Markdown Soul Memory** | Cross-character shared user facts plus per-(Character × User) core impressions and first-person journals; features hard character-budget trimming, single-shot deduplicated keyword flashback, non-blocking `Stop` hook reflection prompts, and `memory-cli.mjs` — **no third-party LLM API key required**. |
| **Dual-Entry Live Sync & Delivery Verification** | Converged onto the **right-hand half-screen Aux Pane (`/`)** (via `··· → Plugins` on 2.37.0, `+` on 2.36.0, or `[Soul Studio](sidecar://agy-soul/soul_studio/)` in chat) and an optional **composer status-bar pill** strictly scoped to the current conversation (including new-chat pre-selection drafts) with real-time two-way sync, transcript-verified delivery feedback (pending / verified / silent-drop auto-retry), and built-in one-click update checks & auto-upgrade. |

---

## Requirements & Compatibility

### 1. Supported Environments

- **Host Application**: Google Antigravity (full compatibility with **`2.37.0`** and **`2.36.0`**; includes an automatic host version shield that falls back to native collapsible delivery on `2.37.0` to bypass the host `metadata` bug while preserving inline badges on `2.36.x`).
- **Node.js**: `>= 22.5` (uses built-in `node:sqlite` and `node:test`; **Node.js `v24+`** recommended; zero external npm packages).
- **Operating Systems**: Linux / macOS / Windows.
  - **Unified User Data Directory**: Defaults to `~/.gemini/config/agy-soul/` across all platforms (overrideable via `AGY_SOUL_DATA_DIR`).
  - **Composer Pill CDP Auto-Discovery Paths** (optional experimental pill only): Checks `AGY_SOUL_CDP_PORT` (or `AGY_BROWSER_ACTIVE_PORT_FILE`) first, then probes platform `DevToolsActivePort` files:
    - Linux: `$XDG_CONFIG_HOME/Antigravity/DevToolsActivePort` or `~/.config/Antigravity/DevToolsActivePort`
    - macOS: `~/Library/Application Support/Antigravity/DevToolsActivePort`
    - Windows: `%LOCALAPPDATA%\Antigravity\User Data\DevToolsActivePort`, `%LOCALAPPDATA%\Antigravity\DevToolsActivePort`, or `%APPDATA%\Antigravity\DevToolsActivePort`
    - If none exist or the recorded port is inactive, falls back to probing `127.0.0.1:9339`; stays silently on standby if unavailable.

### 2. Ideal Use Cases

- Users who want a persistent, stable persona companion and user profile in Antigravity stored as plain Markdown files that can be edited anywhere and backed up with Git.
- Developers who write code and configs daily and want characterful conversation paired with strictly clean, professional code, comments, docs, and commits (`companion` mode).
- Users who want long-term facts, relationship impressions, and first-person character journals across sessions without configuring external LLM API keys or paying persistent MCP token overhead.

### 3. Native Core vs. Optional Composer Pill

| Capability Tier | Included Features | Footprint & Dependencies | Fallback When Unavailable |
| :--- | :--- | :--- | :--- |
| **Native Core**<br>(Out of the Box) | `PreInvocation` differential injection (with 2.37.0 shield & legacy session auto-heal), `Stop` reflection prompts, Artifact Purity Shield, temporal/reunion whispers, subagent guard, right-hand half-screen Aux Pane (`/` via `··· → Plugins` / 2.36 `+` / `[Soul Studio](sidecar://agy-soul/soul_studio/)`), Memory Journal, `memory-cli.mjs`, and in-panel update check / auto-update | **100% zero DOM / CDP intrusion**; uses only official Antigravity Hooks + Sidecar APIs | Always available once installed and enabled |
| **Composer Status-Bar Pill**<br>(Optional Experimental Enhancement) | Renders a Shadow DOM persona pill and quick-switch popover inside `.agy-composer-footer`: live `[data-cascade-id]` tracking, one-click switching for the current chat's favorites / character / user / mode / pause / re-anchor, new-chat pre-selection draft before message #1 (without mutating workspace/global defaults), and deep-links to open the Aux Pane directly for editing or creating cards | Uses **Zero-Enable Ephemeral CDP + loopback HTTP/SSE bridge**; requires `DevToolsActivePort` or `--remote-debugging-port`. **Never modifies `app.asar`**, **never holds persistent CDP WebSockets**, and **never enables `Runtime.enable`/`Page.enable`** | Automatically **fails open into silent standby** when CDP is unavailable — zero errors, zero impact on native features; can be toggled off at any time in Settings with full DOM teardown |

### 4. Scope & Non-Goals

- **Subagents & Swarm Workers Excluded by Default**: `settings.applyToSubagents` defaults to `false`, using fast read-only `node:sqlite` metadata inspection to prevent background engineering subagents from inheriting global personas (can be enabled in Settings or explicitly bound per child conversation if desired).
- **Not a Heavy Vector DB / RAG Replacement**: Memory focuses on human-editable pure-Markdown journals (budget trimming + single-shot keyword/tag flashback) rather than million-document semantic vector search.
- **Antigravity-Specific**: Built directly on Google Antigravity's native `PreInvocation` / `Stop` hooks and Sidecar Web UI protocol.

---

## Installation, Upgrading & Uninstallation

`agy-soul` uses **Pure Copy** installation to `~/.gemini/config/plugins/agy-soul`. Once installed, you do not need to keep the source repository around, and you can check for and apply upstream releases directly inside Soul Studio.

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

- **In-Panel One-Click Update (Recommended)**: Click the update button in the **Soul Studio** header or **Check for Updates** in **Settings**. When a newer upstream release is available, Soul Studio downloads, verifies, and atomically swaps the plugin runtime files (never touching `~/.gemini/config/agy-soul/`), then smoothly restarts the Sidecar.
- **Manual CLI Upgrade**: Pull or extract the new release and re-run `node scripts/install.mjs --copy`.
- **Manual Hot Reload (Optional)**: After manually overwriting files via CLI, disable and re-enable `agy-soul` once in Antigravity's **Plugins Manager** (or via `[agy-soul](customization://agy-soul)`) to hot-reload the Sidecar UI/server without restarting Antigravity; hooks pick up the updated files automatically on the next turn.

### Uninstallation

```bash
node scripts/install.mjs --uninstall
```

> Uninstalling only removes the plugin directory (`~/.gemini/config/plugins/agy-soul`). It **never deletes** your character cards, user cards, relationship notes, avatars, or memory journals in `~/.gemini/config/agy-soul/`.

---

## Quick Start

1. **Minimal First-Run Seeding (Editable & Deletable)**
   On first launch of Soul Studio or first hook run, two minimal neutral example cards are created once under `~/.gemini/config/agy-soul/`:
   - Character card: `characters/example-character.md`
   - User card: `users/example-user.md`

   You can freely edit, clone, or delete them. Once seeded (`seededExamples: true` in `settings.json`), deleted examples will **never respawn**.
2. **Two Ways to Open Soul Studio**
   - **Right-Hand Half-Screen Aux Pane (`/`, Primary Studio)**: On Antigravity `2.37.0+`, click `··· → Plugins → Soul Studio` in the conversation top-right menu (on `2.36.x`, click `+ → Soul Studio` in the right pane), or ask the assistant to open Soul Studio and click the [Soul Studio](sidecar://agy-soul/soul_studio/) pill in chat. Use it to edit cards, manage `Conversation / Workspace / Global` bindings, browse Memory Journal, and check for updates.
   - **Composer Status-Bar Pill** (when CDP is available): Click the persona pill in the composer footer to quickly switch the **current conversation's** favorite preset, character card, user card, `companion`/`immersive` mode, pause (OOC), or re-anchor — or pre-select a persona before sending message #1 in a blank chat (without changing workspace/global defaults) — and jump straight into the half-screen panel to edit or create cards. Both surfaces stay in strict live sync via `stateRevision` + SSE.
3. **Tri-State Scopes, Per-Scope Modes & Favorites**
   - The sticky header always mirrors the **current conversation** (or new-chat draft), staying 1:1 with the composer pill. Below it, the **Stage** tab provides independent `Conversation` / `Workspace` / `Global` selectors for both cards and playing mode (`Inherit` / `Vanilla` / pinned selection).
   - Star up to 12 favorite combinations for one-click switching.
   - View live estimated token size and full compiled prompt preview in the header; toggle **Pause (OOC)** whenever you want a neutral vanilla response, or click **Re-anchor** to schedule a full persona re-injection on the next turn.
4. **Soul Memory & Natural In-Chat Journaling**
   - Say things like *"remember this"*, *"write this into your journal"*, or *"note my preference"* in chat. Guided by `skills/soul/SKILL.md`, the character invokes `scripts/memory-cli.mjs` to save tagged first-person entries with zero external API keys.
   - After a configurable number of turns (default `10`), the `Stop` hook lights a subtle reflection indicator on the **Memory Journal** tab.
   - Switch between **Shared User Facts / Pair Core Impressions / First-Person Journal** in Soul Studio anytime to read, pin, filter by tag, edit inline, or delete entries.

---

## File Format Reference

All cards and memories live in `~/.gemini/config/agy-soul/`. You can edit them in Soul Studio or in any text editor. YAML frontmatter string scalars use JSON double-quote escaping for full punctuation safety; the Markdown body is completely free-form and preserves embedded `---` horizontal rules verbatim.

### Character Card (`characters/example-character.md`)

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "Example Character"
tagline: "Clear, warm, efficiency-minded collaborator example"
avatar: ""
defaultMode: "companion"
anchor: "{{char}}: Collaborate with {{user}} in a warm, clear, well-structured voice."
tags:
  - "example"
  - "companion"
createdAt: "2026-11-29T00:00:00.000Z"
updatedAt: "2026-11-29T00:00:00.000Z"
---

This is a minimal example character card. Edit, clone, or delete it anytime in Soul Studio.

- Style: natural, concise, and clear; address the user as {{user}}.
- Collaboration: lead with conclusions before expanding details, and confirm boundaries when uncertain.
```

### User Card (`users/example-user.md`)

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "Example User"
tagline: "Personal profile example (edit or delete freely)"
avatar: ""
tags:
  - "example"
createdAt: "2026-11-29T00:00:00.000Z"
updatedAt: "2026-11-29T00:00:00.000Z"
---

- Preferred language: English.
- Communication style: concise, well-structured answers with runnable examples when helpful.
```

### Relationship Notes (`pairs/example-character__example-user.md`)

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-11-29T00:00:00.000Z"
---

Prefer concise, direct collaboration during daily coding; lay out trade-offs before committing to major architectural changes.
```

### First-Person Journal Entry (`memories/pairs/example-character__example-user/journal.md`)

Each entry is delimited by a standard HTML comment header (invisible in rendered Markdown, unambiguous in plain text):

```markdown
<!-- soul-entry id="m_20261129_1030_a1b2" date="2026-11-29" pinned="true" tags="architecture,agreement" conv="example01" -->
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
├── pairs/                               # Character × User relationship notes (<char-id>__<user-id>.md)
├── avatars/                             # Local avatars (png/jpg/jpeg/webp/svg, <= 2MB)
├── memories/                            # Three-layer pure-Markdown soul memory
│   ├── shared/<user-id>.md              # Shared user facts across characters
│   └── pairs/<char-id>__<user-id>/
│       ├── core.md                      # Isolated Character × User core impressions
│       └── journal.md                   # Character first-person journal stream
├── runtime/<convId>.json                # Per-conversation Hook-owned runtime state (retains latest 200)
├── host-env.json                        # Host version compatibility cache written by Sidecar (Hook read-only)
├── bindings.json                        # 3-tier bindings, pendingDraft & favorites (UI/CLI writer only)
└── settings.json                        # Plugin preferences
```

### Plugin Repository Structure

```text
agy-soul/
├── plugin.json                          # Plugin manifest & metadata
├── hooks.json                           # Root Hook registration (PreInvocation + Stop)
├── assets/logo.svg                      # Plugin logo
├── core/                                # Zero-dependency shared core modules
│   ├── paths.mjs                        # Data paths, ID/path allowlists, Windows/URI & SQLite resolution
│   ├── atomic-fs.mjs                    # Same-directory temp atomic writes, retry & traversal guards
│   ├── yaml-md.mjs                      # Safe YAML frontmatter + pure Markdown parser
│   ├── host-compat.mjs                  # Host version detection, 2.37.0 metadata shield & cache
│   ├── updater.mjs                      # Zero-dependency GitHub Release checker & atomic auto-updater
│   ├── store.mjs                        # Card/pair/avatar/binding/draft/settings/runtime store & seeding
│   ├── resolver.mjs                     # 3-tier tri-state inheritance (incl. pendingDraft) & SHA-256 hash
│   ├── temporal.mjs                     # Local time-of-day & reunion whisper generator
│   ├── compiler.mjs                     # Soul bundle compiler, Artifact Purity Shield, macros & token estimator
│   ├── memory.mjs                       # 3-layer memory store, budget trimmer & single-shot flashback
│   └── i18n.mjs                         # Bilingual dictionary (default en / zh-CN)
├── hooks/
│   ├── inject.mjs                       # PreInvocation differential injection state machine (with 2.37.0 shield)
│   └── reflect-signal.mjs               # Ultra-fast non-blocking Stop reflection counter
├── sidecars/soul_studio/
│   ├── sidecar.json                     # Right-hand Aux Pane (/) view declaration
│   ├── main.mjs                         # Sidecar server, token auth, stateRevision sync & /api/* routes
│   ├── host_bridge.mjs                  # Async /_sidecar/* bridge & EPIPE guard
│   ├── cdp_pill_bridge.mjs              # Optional Zero-Enable Ephemeral CDP + loopback HTTP/SSE bridge
│   ├── host_pill_script.mjs             # Host .agy-composer-footer Shadow DOM pill script
│   └── web/                             # Zero-bundler vanilla frontend (index.html / styles.css / app.mjs)
├── skills/soul/SKILL.md                 # Thin skill (panel entry / card authoring / memory CLI)
├── scripts/
│   ├── install.mjs                      # Pure-copy install / status / uninstall CLI
│   └── memory-cli.mjs                   # Zero-dependency memory read/write CLI
├── test/                                # Automated node:test unit & integration test suite
└── docs/                                # Architecture design & live platform spike notes
    ├── PLAN.md
    └── SPIKE_NOTES.md
```

### Key Architectural Guarantees

- **Single-Writer Concurrency Isolation**: `bindings.json` is written only by the Sidecar/CLI and read-only for Hooks; `runtime/<convId>.json` is sharded per conversation, written only by that session's Hook and read-only for the Sidecar. Re-anchor signals travel via incrementing `reanchorToken` in `bindings.json`, eliminating write races.
- **KV Cache Preservation**: Never touches Layer 0 or registers persistent MCP tools; effective config hashes intentionally exclude timestamps, reunion whispers, and anchor counters; steady-state same-turn tool loops (`invocationNum > 0`) perform zero injection and zero disk writes; journal flashbacks are deduplicated per entry ID within each conversation.
- **Security & Fail-Open Guardrails**:
  - Top-level `try/catch` wraps both `PreInvocation` and `Stop` hooks so any unexpected error fails open with `{}` and exit code `0`, never blocking conversation flow.
  - All Sidecar business endpoints enforce `POST` + `X-Sidecar-Token`; avatar uploads validate magic bytes and `<= 2MB`, with strict allowlisted reads to prevent path traversal.
  - The composer pill bridge binds strictly to loopback, validates `Host` and `Origin` headers against DNS rebinding and cross-origin access, and never keeps persistent CDP connections open.

---

## Development, Testing & Validation

```bash
# 1. Run the full built-in test suite (native Node.js node:test, zero dependencies)
node --test

# 2. Launch the standalone Soul Studio dev server (no Antigravity host needed; auto dev shim)
node sidecars/soul_studio/main.mjs --dev

# 3. Strictly validate manifest, logo, hooks, sidecar & skill (expects exit 0 and empty findings)
agy plugin validate . --strict --json
```

See [docs/PLAN.md](./docs/PLAN.md) and [docs/SPIKE_NOTES.md](./docs/SPIKE_NOTES.md) for detailed architecture and platform verification notes, and [CHANGELOG.md](./CHANGELOG.md) for release history.

---

## FAQ

<details>
<summary><strong>Q1: Why doesn't the composer status-bar pill appear at the bottom of the chat input?</strong></summary>

The composer status-bar pill is an optional experimental enhancement that requires Antigravity to expose `DevToolsActivePort` or `--remote-debugging-port` (or manually setting `AGY_SOUL_CDP_PORT`). When no CDP port is detected, the pill bridge silently enters standby with **zero impact on native features** — you can still access everything via `··· → Plugins → Soul Studio` (or `+` on 2.36) and the `[Soul Studio](sidecar://agy-soul/soul_studio/)` chat pill. If CDP is enabled, also check that the status-bar pill toggle is turned on in Soul Studio **Settings**.
</details>

<details>
<summary><strong>Q2: Why don't my code files, comments, or Git commits carry character catchphrases?</strong></summary>

This is the **Artifact Purity Shield** built into the default `companion` mode: natural dialogue stays lively and in character, while code, comments, technical docs, shell commands, and tool arguments remain 100% clean and professional. If you want full roleplay immersion for non-coding chats, switch to `immersive` mode from the panel or pill in one click.
</details>

<details>
<summary><strong>Q3: After updating the plugin, why didn't the Soul Studio UI or API update immediately?</strong></summary>

Antigravity keeps the Sidecar process running while the plugin is enabled. Upgrading via the in-panel one-click updater automatically performs a smooth Sidecar restart. If you updated manually via `node scripts/install.mjs --copy`, simply toggle `agy-soul` **off and back on** in **Plugins Manager** to hot-reload the Sidecar without restarting Antigravity; Hook scripts automatically pick up new code on the next conversation turn.
</details>

<details>
<summary><strong>Q4: Why didn't subagents or Swarm workers inherit my global character card?</strong></summary>

For engineering safety, `settings.applyToSubagents` defaults to `false` so background build/test/research subagents aren't unintentionally styled by a global persona. If you want subagents to inherit personas too, enable it in **Settings** or bind a card explicitly to that conversation.
</details>

<details>
<summary><strong>Q5: Will upgrading or uninstalling the plugin delete my cards, avatars, or journals?</strong></summary>

Never. All user data lives outside the plugin directory under `~/.gemini/config/agy-soul/` (or `AGY_SOUL_DATA_DIR`). Neither upgrading nor running `node scripts/install.mjs --uninstall` touches your personal data.
</details>

---

## License

Released under the [MIT License](./LICENSE). Copyright © 2026 SparkBubble.
