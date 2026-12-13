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
2. In **Market**, preview a character and choose **Adopt & Use in This Chat**. To write your own, save a card in **Cards** and click **Use in This Chat** (**Use on First Message** in a blank chat). Send a message and check the delivery status on **Stage**.
3. To try memory, create and select a **User Card** as well. Ask “Write in our journal that I prefer an example before the explanation.” Open **Journal** to check the entry for that character and user.

A character works on its own. Shared facts belong to a user card. Core memories and journal entries belong to a specific character and user together.

---

## Key Features

| Tab | What you can do |
| :--- | :--- |
| **Stage** | See who is active and when a change takes effect. Switch between up to 12 favorites, pause the persona, or set a default for one project or all projects. |
| **Cards** | Write a character, describe yourself, or ask the assistant to refine a card in chat. Edit free-form Markdown, add an avatar, restore earlier text and share a copy. |
| **Market** | Explore the [community catalog](https://github.com/SparkBubble/agy-soul-cards) or preview a supported GitHub URL. Review the full prompt before adopting. Updates flag local edits, including name and avatar changes. |
| **Journal** | Keep facts that follow your user card across characters. Each character and user pair has its own impressions and journal. Pin entries and filter by tag. No extra model API key is needed. |
| **Settings** | Adjust memory limits and reminders, control the optional composer pill and review updates. Use the header to switch between English (default), Simplified Chinese and Japanese. |

Soul Studio uses built-in Node.js modules and Antigravity hooks. It leaves Layer 0 workspace rules alone. An unchanged tool loop in the same turn adds no prompt text and writes no files.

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

- **In Studio or the composer pill**, read the highlights and choose **Update now**. The plugin keeps your cards and memories. Studio waits for you to save or discard drafts before reloading. **Dismiss this version** hides the alert in both places.
- **If the installed name has a prefix** such as `sparkbubble--agy-soul`, update through the marketplace that installed it. The v0.2.0 updater drops the prefix. Running the standalone installer can create a second copy under `agy-soul`.
- **For a standard `agy-soul` install**, run `node scripts/install.mjs --copy` from the extracted release to update or restore missing files. Your cards and memories stay in place. If the panel still shows the previous version, turn `agy-soul` off and back on in **Plugins Manager**.

> The v0.2.x and v0.3.0 updaters can omit the local [Japanese guide](https://github.com/SparkBubble/agy-soul/blob/main/README.ja.md). The v0.2.0 updater can also omit the Chinese guide and `LICENSE`. All three interface languages still work.

### Uninstallation

```bash
node scripts/install.mjs --uninstall
```

> Uninstalling only removes the plugin directory (`~/.gemini/config/plugins/agy-soul`). It **never deletes** your character cards, user cards, relationship notes, avatars, card backups, or memory journals in `~/.gemini/config/agy-soul/`.

---

## Quick Start

1. **Open the panel**
   - Choose **··· → Plugins → Soul Studio** in the chat, or **+ → Soul Studio** in the right pane on Antigravity 2.36. You can also ask the assistant to open Soul Studio and click its link.
   - If the composer pill is available, use it to switch favorites, cards and mode, pause or re-anchor the current chat. Update notices and language changes sync with the panel.
2. **Write a card**
   - A fresh library starts empty. Upgrades keep your cards. Choose **Write My First Card** on **Stage** or in **Cards**. The Ghost Writing Guide offers ideas for a character or a user profile and fades when you type.
   - **Save Card** stores the Markdown in your library. **Use in This Chat** selects the saved card for your next message. In a blank chat choose **Use on First Message**. Your project and global defaults stay the same. Studio waits for you to send a message.
3. **Or start with Soul Market**
   - Select **Explore Soul Market**. The catalog starts in your interface language. Turn on **All Languages** to browse other cards. Missing translations fall back in the order `zh-CN → en → ja`.
   - Sort by **Recommended**, **Most Liked**, **Newest** or **Lightweight**. Read the prompt, then choose **Adopt to Library** or **Adopt & Use in This Chat**.
   - You can also preview a GitHub card file or folder. If the content changes before you save, preview it again. To update a customized card, choose **Save as New Copy** or **Backup Original & Overwrite**.
4. **Check what will change**
   - On **Stage**, **This Chat** takes priority over **Project**, which takes priority over **Global Default**. You can inherit a selection, choose a card or clear it at that level. Check the active pair and delivery status at the top.
   - Click the token count in the header for an **estimate** of how the protocol, character, user, relationship and memory contribute to the prompt. You can also check whether the prompt reached the conversation.
   - In **Cards**, open **History** to preview or restore the last 20 Markdown snapshots per card. Studio backs up the previous text before a changed save, Market update or restore. Restoring text keeps the current avatar. Image files have no version history.
   - If another editor or the CLI changed your card, compare the saved text with your draft. Choose **Save as copy** to keep both, or **Back up & replace text** to keep the same ID. If the original is gone, save a copy with a new ID.
   - **Share** exports Markdown for either card type. Character cards also include a submission template for `agy-soul-cards`. Check the detected language, author and license before submitting. Review personal details before sharing a user card.
5. **Write a journal entry**
   - Ask the assistant in chat to create or refine a card, or to write a journal entry. The skill backs up existing cards before editing. Pass `--conv <conversationId>` to `memory-cli.mjs` to target the current pair. Run `resolve --conv <conversationId> --json` to check the IDs first. Journal refreshes after a CLI write and keeps an unsaved draft with its original pair if you switch.
   - After 10 turns by default, a reminder appears on **Journal**. You decide what to record. Edit shared facts or impressions, and pin, tag or delete individual entries.
   - If someone edits or deletes the same journal entry, choose **Save as new entry** to keep your draft. If relationship notes, shared facts or core impressions change elsewhere, Studio shows the saved text below your draft. Merge any changes you want to keep before choosing **Replace saved text**. These notes have no automatic version history.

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

Run these commands from a source checkout. Release archives contain only runtime files.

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

See [docs/ARCHITECTURE.md](https://github.com/SparkBubble/agy-soul/blob/main/docs/ARCHITECTURE.md), [docs/WORKFLOW.md](https://github.com/SparkBubble/agy-soul/blob/main/docs/WORKFLOW.md), and [docs/SPIKE_NOTES.md](https://github.com/SparkBubble/agy-soul/blob/main/docs/SPIKE_NOTES.md) for living architecture, contributor workflow, and platform verification notes, and [CHANGELOG.md](https://github.com/SparkBubble/agy-soul/blob/main/CHANGELOG.md) for release history.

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
