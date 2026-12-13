<img src="./assets/logo.svg" alt="" width="72" align="right">

# Soul Studio · agy-soul

[![Release](https://img.shields.io/badge/release-v1.0.0-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#install)

English · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md)

**Give Google Antigravity a familiar collaborator.** Write a character’s voice on one card and your working preferences on another. Keep the moments you want to remember in a journal you can open with any text editor.

A character can speak in their own voice while you discuss a change. In **Companion** mode, Soul Studio asks the model to keep that voice out of code, comments, commits and technical documents. You can preview the full prompt before you send a message.

[Install](#install) · [First chat](#first-chat) · [Cards](#cards) · [Memory](#memory) · [Upgrade](#upgrade) · [Troubleshooting](#help) · [What’s new in 1.0](https://github.com/SparkBubble/agy-soul/blob/main/docs/releases/v1.0.0.md)

<a id="first-chat"></a>

## Try it in one chat

1. After [installation](#install), open **··· → Plugins → Soul Studio** in the chat title bar. On Antigravity 2.36, use **+ → Soul Studio** in the right pane. The header language menu switches between English (default), Simplified Chinese and Japanese.
2. Open **Market**, read a character’s full prompt and choose **Adopt & Use in This Chat**. Prefer to write? In **Cards**, use the hints in the empty editor, then **Save Card → Use in This Chat**. A blank chat offers **Use on First Message**.
3. Send a message yourself. Try “Explain this function with a tiny example.” Check **Stage** to see whether the persona reached the conversation.
4. To try a journal, create a **User Card** too, save it and select it for this chat. Ask “Write in our journal how we worked through that example together.” Look for the new entry under **Journal**.

**A new library starts empty.** One character card is enough to talk. A user card can also work on its own. Saving a card leaves the selection unchanged. To keep a card for later, choose **Adopt to Library**.

<a id="install"></a>

## Install

Soul Studio uses Antigravity’s native hooks and right pane on Linux, macOS and Windows. It needs **Node.js 22.5 or later** (24+ recommended). It uses built-in modules, with no npm install, frontend build or permanent MCP tools.

**From a release.** Download `agy-soul-v1.0.0.tar.gz` and its `.sha256` file from [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases). Check the digest, extract the archive, then open a terminal in the folder containing `plugin.json`.

```bash
node scripts/install.mjs --copy
node scripts/install.mjs --status
```

The installer copies runtime files to `~/.gemini/config/plugins/agy-soul/`. Enable **agy-soul** in **Plugins Manager** if needed. You can delete the extracted folder afterwards.

<details>
<summary>Check the download or choose another installation method</summary>

Run one check in the download folder. On Windows compare the displayed hash with the first field of the `.sha256` file. If the values differ, download the files again before installing.

| Platform | Command |
| --- | --- |
| Linux | `sha256sum -c agy-soul-v1.0.0.tar.gz.sha256` |
| macOS | `shasum -a 256 -c agy-soul-v1.0.0.tar.gz.sha256` |
| Windows PowerShell | `Get-FileHash .\agy-soul-v1.0.0.tar.gz -Algorithm SHA256` |

**Plugin marketplace.** If you use [AGY Market](https://github.com/azwosile/agy-market), search for **agy-soul** or **Soul Studio** there. Keep using that marketplace for updates and removal. The **Market** tab inside Soul Studio is for character cards.

**From source.** The default branch can include changes newer than a release.

```bash
git clone https://github.com/SparkBubble/agy-soul.git
cd agy-soul
node scripts/install.mjs --copy
```

Use `--plugins-dir <path>` to choose the parent directory. The installer creates `agy-soul` inside it. It can replace a legacy symlink with a copy while leaving the source intact. If it encounters an unrelated file or Git checkout, inspect the destination before proceeding.

</details>

## Choose who joins a chat

| In Studio | What changes |
| --- | --- |
| **Stage** | Choose cards and a mode for this conversation, the project or all projects. Save up to 12 favorite combinations. Pause temporarily or use **Re-anchor** to resend the full instructions on your next message. |
| **Cards** | Write a character or your profile, add an avatar, review history and copy Markdown. You can also ask the assistant in chat to create or refine a card from an idea or image. |
| **Market** | Browse the [community catalog](https://github.com/SparkBubble/agy-soul-cards), preview a supported GitHub link or update a character you adopted. |
| **Journal** | Edit shared facts, pair impressions and diary entries. Pin entries or filter by tag. |
| **Settings** | Adjust memory limits and reminders, control the optional composer pill and check for updates. |

**Scope.** Each choice inherits separately. The current chat takes priority over the project, then the global default. Choose **Inherit** to follow the parent or **Vanilla** to clear that slot. Selecting a card in the editor or pill affects only this chat. A blank chat’s preselection expires after 30 minutes by default. It takes effect on the first message in a matching new chat.

**Modes.** Companion keeps technical work separate from the character’s conversation. **Immersive** favors first-person roleplay. A character can specify a default mode. With only a user card, the assistant stays in Companion mode. As with any model output, review technical work before using it.

**Delivery.** Click the token estimate in the header to see the full preview, the estimated tokens in each section and the delivery status. A pending change takes effect on your next message. Verification means the prompt appeared in the transcript. An unchanged tool loop in the same turn adds no prompt text and writes no files.

<a id="cards"></a>

## Make a character your own

- **Find a starting point.** Market filters by the interface language. Turn on **All Languages** to see other cards. When the requested language is missing, Studio tries `zh-CN → en → ja`, then the first available variant. Sort by recommendation, likes, date or estimated size.
- **Read before adopting.** You can preview a GitHub Markdown file or a card folder with `meta.json` and `card.<lang>.md`. Review the prompt as instructions the model may follow. If the source changes after preview, review it again.
- **Keep your edits.** New Market receipts track the body, editable fields and avatar. Older receipts may cover only the body. When asked, save a new copy or back up and overwrite. For external edits to an open card, compare both versions and choose **Save as copy** or **Back up & replace text**. A deleted card can be recovered from an open draft under a new ID.
- **Restore text.** **History** keeps up to 20 Markdown snapshots per card. Studio backs up the current text before restoring and keeps the current avatar. Keep separate copies of images you want to recover.
- **Share deliberately.** **Share** copies Markdown for either card type. Character cards also offer a [Market submission template](https://github.com/SparkBubble/agy-soul-cards#contributing). Check the author, language, license and avatar credit. Review personal details before sharing a user card. Exporting leaves publication up to you.

<a id="memory"></a>

## Choose what carries over

| What you want to remember | Where to put it | Who can use it |
| --- | --- | --- |
| “I prefer examples first.” | **Shared User Facts** | Every character using this user card |
| “We always start a review with the smallest failing test.” | **Core Impressions** or relationship notes on Stage | This character and user together |
| “Today we finally found the off-by-one error.” | **First-Person Diary** | The same pair, even in a new chat |

With memory on, Studio suggests a reflection every 10 completed turns by default. You choose what to write. Ask in chat or add an entry in **Journal**. The reminder itself makes no model call. By default the memory snapshot uses up to 3,200 characters and considers pinned entries first, then up to five recent unpinned entries. A matching keyword or tag can bring back an older entry.

**Save before closing the pane.** Background refreshes and chat changes keep the draft attached to its original target while the pane stays open. If Studio asks to discard changes, save first. If another editor changes the same entry, choose **Save as new entry**. For relationship notes, facts and impressions, compare the latest text, merge what you need and then choose **Replace saved text**. Those notes have no automatic history.

### Data and backups

The default folder is `~/.gemini/config/agy-soul/` on all three platforms. To move it, set `AGY_SOUL_DATA_DIR` consistently for Antigravity, its hooks and your terminal. Back up the whole folder, including `avatars/`, `backups/cards/`, `bindings.json` and `settings.json`. Keep backups private.

Cards and memories are local Markdown. Selected text can enter the model’s context. Market and update checks contact remote sources. The Studio pane never sends a chat message for you.

<details>
<summary>Markdown examples and read-only CLI checks</summary>

The first line opens the frontmatter. Use JSON double quotes for string values. Keep the ID equal to the filename stem and unchanged after creation. Valid IDs match `^[a-z0-9][a-z0-9_-]{0,63}$`. The body can contain headings, horizontal rules and the macros `{{char}}` and `{{user}}`.

`characters/example-character.md`

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "Pairing partner"
defaultMode: "companion"
---
As {{char}}, work through a small example with {{user}} before explaining the rule.

---

Ask which part they want to try next.
```

`users/example-user.md`

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "Developer"
---
I learn best by changing one input at a time.
```

`pairs/example-character__example-user.md`

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---
When we debug together, start with the smallest failing example.
```

`memories/pairs/example-character__example-user/journal.md`

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="debugging" conv="example01" -->
I changed just one input today. We spotted the boundary case right away.
```

Shared facts live in `memories/shared/<userId>.md`. Pair impressions live in `memories/pairs/<pairKey>/core.md`. Local avatars support PNG, JPEG, WebP and restricted SVG up to 2 MiB.

From your plugin folder, replace `<conversationId>` with the actual chat ID to check `active`, `characterId`, `userId` and `pairKey`. If the project is missing, add `--workspace "<path>"` to `resolve`. Keep the output private.

```bash
node scripts/card-cli.mjs list --json
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

</details>

<a id="upgrade"></a>

## Upgrade or uninstall

- **Marketplace install.** If the name has a prefix such as `sparkbubble--agy-soul`, use the original marketplace. The v0.2.0 updater can lose the prefix. The standalone installer always targets `agy-soul` and can create a second install.
- **Standard install.** Use **Update Now** in Studio or the pill when available. For v0.1.0 or a manual repair, [install the new archive](#install) over the existing copy. Old v0.2.x and v0.3.0 updaters can omit the Japanese manual. v0.2.0 can also miss the Chinese manual and license. All three interface languages are still available.
- **Refresh.** **Dismiss this version** hides the alert in both places. When the sidecar restarts, Studio waits for you to save or discard drafts before reloading. If the old UI remains, save your work and toggle the plugin off and on in **Plugins Manager**.
- **Remove.** For a standard copy, run `node scripts/install.mjs --uninstall` from an extracted release or source checkout. Your data folder stays in place. If you used `--plugins-dir`, pass the same path again.

<a id="legacy-pairs"></a>

### If Journal lists older files

Most pairs keep the key `<characterId>__<userId>`. Some old keys can identify two pairs. For example, `dev__team` with `alpha` and `dev` with `team__alpha` both produced `dev__team__alpha`. Those pairs now use `dev__team@alpha` and `dev@team__alpha`.

1. Back up the data folder. Expand the notice in **Journal** to see the old paths.
2. Check the intended pair on **Stage** or with `resolve`. Older relationship notes can be read when both IDs match and no current note exists.
3. Copy only the impressions and entries you can attribute to that pair. Unassigned files stay in place, outside automatic injection. Keep uncertain entries for later review.

<a id="help"></a>

## Troubleshooting

**The character seems absent.** Check the chat’s selection and pause state in Stage. Send a message and check delivery. If it still shows a drop, select **Native Collapsible** in Settings and try **Re-anchor**. Antigravity 2.37.0 and macOS 2.36.0 receive this badge fallback automatically. Subagents skip inherited personas by default. Early Node 22 builds without SQLite rely on the host’s subagent flag and transcript information.

**The composer pill is missing.** This optional shortcut needs a compatible local host connection. Check its switch in Settings. If the host connection is unavailable, use the right pane for all essential actions.

<a id="windows"></a>

**Windows reports `'ELECTRON_RUN_AS_NODE' is not recognized`.** On some accounts with non-ASCII names the host launcher `%APPDATA%\Antigravity\bin\agy-node.cmd` can fail. In PowerShell, check `node --version` and then `& "$env:APPDATA\Antigravity\bin\agy-node.cmd" -v`. If only the second fails, see [@RasakiSSS’s report and workaround](https://github.com/SparkBubble/agy-soul/issues/2). It uses `%LOCALAPPDATA%`, ASCII and CRLF. Back up the launcher before any manual changes. A host update may replace it.

[Report a problem](https://github.com/SparkBubble/agy-soul/issues) with your OS, Antigravity, plugin and Node versions, the steps you took and the status you saw. Remove personal card text, chat identifiers and local paths.

<details>
<summary>Contributing and validating a source checkout</summary>

Run this Bash block from the repository root with the `agy` CLI available. It uses temporary data and validates the installed copy. Expect `"findings": []`.

```bash
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  export AGY_SOUL_BRAIN_DIR="$QA_DIR/brain"
  mkdir -p "$AGY_SOUL_DB_DIR" "$AGY_SOUL_BRAIN_DIR"
  node --test
  node scripts/install.mjs --copy --plugins-dir "$QA_DIR/plugins"
  agy plugin validate "$QA_DIR/plugins/agy-soul" --strict --json
)
```

</details>

[Architecture](https://github.com/SparkBubble/agy-soul/blob/main/docs/ARCHITECTURE.md) · [Workflow](https://github.com/SparkBubble/agy-soul/blob/main/docs/WORKFLOW.md) · [Host notes](https://github.com/SparkBubble/agy-soul/blob/main/docs/SPIKE_NOTES.md) · [Changelog](https://github.com/SparkBubble/agy-soul/blob/main/CHANGELOG.md) · [MIT](./LICENSE)
