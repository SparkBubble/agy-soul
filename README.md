<img src="./assets/logo.svg" alt="" width="72" align="right">

# Soul Studio · agy-soul

[![Release](https://img.shields.io/badge/release-v1.1.0--rc.1-blue.svg)](https://github.com/SparkBubble/agy-soul/releases/tag/v1.1.0-rc.1)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#install)

English · [简体中文](./README.zh-CN.md) · [日本語](./README.ja.md)

**Soul Studio** adds character cards and memory to Google Antigravity.

A character card shapes how the AI responds. A user card holds your preferences. Characters can remember a promise, look up past conversations and keep a first-person diary. Cards, memory and chat copies live on your device.

[Install](#install) · [Quick start](#first-chat) · [Cards and Market](#cards) · [Memory](#memory) · [Update or uninstall](#upgrade) · [Troubleshooting](#help) · [Changelog](https://github.com/SparkBubble/agy-soul/blob/v1.1.0-rc.1/CHANGELOG.md)

<a id="install"></a>

## Install

Requires **Node.js 22.5 or later** on Linux, macOS or Windows. We recommend Node 24 or newer. No npm dependencies or build step.

**Public test build.** Back up `~/.gemini/config/agy-soul/` or your custom data directory first. If AGY Market manages your installation, keep using the marketplace for updates. Installing this archive over it can remove its receipt or create a second copy.

Download `agy-soul-v1.1.0-rc.1.tar.gz` and its `.sha256` file from [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases/tag/v1.1.0-rc.1). Verify and extract the archive, then run these commands in the folder containing `plugin.json`.

```bash
node scripts/install.mjs --copy
node scripts/install.mjs --status
```

The default install path is `~/.gemini/config/plugins/agy-soul/`. If needed, enable **agy-soul** in **Plugins Manager**.

<details>
<summary>Checksums, AGY Market and source installs</summary>

Run the check in the download folder. On Windows, compare the output with the hash in the `.sha256` file. Download again if the hashes differ.

| System | Command |
| --- | --- |
| Linux | `sha256sum -c agy-soul-v1.1.0-rc.1.tar.gz.sha256` |
| macOS | `shasum -a 256 -c agy-soul-v1.1.0-rc.1.tar.gz.sha256` |
| Windows PowerShell | `Get-FileHash .\agy-soul-v1.1.0-rc.1.tar.gz -Algorithm SHA256` |

If you use [AGY Market](https://github.com/azwosile/agy-market), search for **agy-soul** there. Use the same marketplace for updates and removal.

To install this exact test build from source, check out the RC tag.

```bash
git clone --branch v1.1.0-rc.1 --depth 1 https://github.com/SparkBubble/agy-soul.git
cd agy-soul
node scripts/install.mjs --copy
```

Use `--plugins-dir <path>` to set the parent directory. The installer can replace an old symlink with a copy while keeping the source intact. If it finds an unrelated file or Git checkout, check the destination.

</details>

<a id="first-chat"></a>

## Quick start

1. Open **··· → Plugins → Soul Studio** at the top right of the chat. On Antigravity 2.36, use **+ → Soul Studio** in the right pane. Use **🌐 EN** to switch to Simplified Chinese or Japanese.
2. New libraries start empty. Choose one way to add a character.
   - In **Market**, preview a card and choose **Adopt & Use in This Chat**.
   - In **Cards**, create a **Character Card** with a name and body. Select **Save Card**, then **Use in This Chat**. For a blank chat, choose **Use on First Message**. The selection expires after 30 minutes by default.
3. Send a message. Check the active cards on **Stage**. Click the token estimate in the header to see the prompt, estimated usage and delivery status. The preview shows what the current settings would send in a full prompt. Check the delivery status to see whether it reached the chat.

A character alone can keep a diary and remember past chats. With only a user card, Gemini can add and correct shared facts without writing diary entries, impressions or chat copies.

Studio, the composer pill and its menu use Antigravity’s fonts first. When needed, they fall back to local fonts for the selected language.

Under **Settings → Panel Theme**, **Follow host** uses a solid background when the host theme is transparent or translucent. Choose **Dark** or **Light** to keep the pane in that mode. The chat and composer pill keep their host colors.

### Card selection and conversation

- **Stage** resolves the character and user cards separately, checking the chat, project and global defaults in that order. **Inherit** follows the parent setting. **Vanilla** clears a card slot. Save up to 12 favorite combinations.
- **Use in This Chat** in the editor and card selection in the composer pill affect only this chat. Editing the card itself affects all chats using it. Toggle the pill in **Settings**.
- **Conversation** follows the character card in a natural first-person voice. You decide what you say and do in a scene. Ask to leave the scene or switch to a professional tone at any time. With only a user card, the assistant adapts to your preferences.
- **Artifact Purity Shield** asks the model to keep code, comments, technical docs, reports, configs, commit messages, commands, tool arguments and progress summaries professional by default. Creative writing and journal entries keep their intended voice.

**Upgrading existing cards** — Your cards, favorites and chat selections still work. Put voice and roleplay preferences in the card body. The Market groups cards by Coding, Creative and Assistant.

<a id="cards"></a>

## Cards and Market

**Market** shows [catalog cards](https://github.com/SparkBubble/agy-soul-cards) in your interface language, with official cards first. Choose **All Languages** to see more. You can also preview a GitHub Markdown file or a folder with `meta.json` and `card.<lang>.md`. Read the card before adopting it, since its text instructs the model. **Adopt to Library** saves it for later.

- Edit Markdown in **Cards** or ask the assistant in chat to draft a card from a description or image. Avatars support PNG, JPEG, WebP and restricted SVG up to 2 MiB.
- **History** stores up to 20 Markdown snapshots per card. Restoring one backs up the current text and keeps the current avatar. Back up images separately.
- **Share** copies either type of card as Markdown. For character cards, export a template and follow the [submission guide](https://github.com/SparkBubble/agy-soul-cards/blob/main/CONTRIBUTING.md). Check personal details, licensing and avatar credits before sharing. Exporting a card won’t publish it.

<details>
<summary>Updates and editing conflicts</summary>

If the source changes after preview, confirm it again before adoption. Newer adoption records track the body, editable header fields and avatar. Older ones may cover only the body. If edits conflict, save a copy or back up the card before replacing it.

If someone changes the same file while you edit, compare both versions. Choose **Save as copy** or **Back up & replace text**. If the original was deleted, save your open draft under a new ID.

</details>

<a id="memory"></a>

## Memory

Selecting cards in **Journal** changes what you browse. Choose **Follow Active Chat** to return to the current selection. Change the cards a chat uses in **Stage**.

**Upgrading from an earlier version** — The new `memory-v2/` library starts empty. The earlier `memories/` folder stays intact. To bring notes over, choose **Copy request** in the pane, then paste and send it in a chat with those cards. You can also ask later to migrate the active cards’ earlier memories. Only clearly assigned shared facts, impressions and diary entries are copied. Conflicts are skipped. Dismissing the notice keeps the originals. Cards, bindings and relationship notes still work.

**How memory works** — The active chat model decides when to save, verify, correct or mention a memory. It can ask how a presentation went in a later chat or revisit a past event to write a first-person diary entry. Soul runs no background model for memory. The host may display tool calls or request command permissions.

| In Journal | Who can use it |
| --- | --- |
| **Diary and Impressions** hold personal reflections, preferences, agreements, progress and check-ins | The same character and user. Without a user card the character uses a separate “Default user” identity. Adding a user card keeps the two histories separate. |
| **Facts** contains manual notes and personal details Gemini selects for sharing from your explicit statements | Any chat with the same user card, even without a character |
| **History** lets you search, read and clear saved messages | The same identity and workspace. Without a reliable workspace, each conversation is separate. Project notes stay in their workspace. Relationship memories can follow you across projects. |

**Local chat copies are on by default.** With memory and a character active, Soul tries to save verified visible user messages and final replies as plain text. Tool results, internal reasoning and system prompts are excluded. Filters can miss secrets. Saved copies survive deletion of a chat in Antigravity. The active model can retrieve excerpts. Missing, oversized or late logs can leave gaps.

- In **Settings**, turn off chat copies while keeping notes and diaries, or disable memory entirely. You can also pause memory for one chat in **Journal**. Files remain on disk. Cards and relationship notes still apply. Text already in the model’s context can remain there.
- Use **Don’t bring up** to mute an item. Deleting an automatic note leaves the chat copy searchable. Deleting the copy from **History** also removes automatic memories citing it. Handwritten notes, earlier files and Antigravity chats stay intact.
- Use **Add** at the top of **Impressions** to append a note. Use **Edit** on the card to revise it. In **Diary**, **Source** opens a linked chat or lists the available turns by date. **Details** shows dates and entry actions. Older entries retain their recorded dates.
- **Enable memory** also enables recall, shared milestones and follow-ups during chat. No messages are scheduled.
- **Diary detail** defaults to Detailed. Choose Brief for shorter entries. Recent automatic and handwritten entries are counted separately, with 5 of each by default and a setting of 0–30. Pinned entries and shared milestones are selected separately.
- **Memory context limit** defaults to 10,000 characters. Settings accepts 200–32,000. Character cards, user cards and relationship notes are separate. Lasting preferences, decisions in the current project and notes related to the question get priority. Older material remains searchable.
- Undated items can surface after six hours by default. A recorded mention defers the next follow-up by at least seven days. Temporary notes expire after 30 days and remain visible in Studio. Changes do not reschedule existing dates. Review reminders are off by default.
- In [Turbo](https://antigravity.google/docs/permissions/), Gemini can run both scripts directly. Turbo disables the sandbox for all terminal commands. In other modes, copy the command you need from **Settings → Command approval** in Studio. In Antigravity, open **Settings → Permissions → Advanced → Tool permissions → Terminal commands**.
- With a card active, Soul Studio checks Antigravity’s global settings for the two installed script prefixes. This check is read-only. For a matching script, Gemini requests execution outside the sandbox from the first use in a new chat. Windows shells and other environments that require an exact command match may still prompt.
- Without a match, Gemini checks access by running the relevant script without arguments before first use. If the [sandbox](https://antigravity.google/docs/sandbox/) blocks access, Gemini explains the issue and waits for your consent before requesting approval. Choose **Always Allow** only if the prefix shows `node` and the full path to the intended script. A prefix can cover all operations in `card-cli.mjs` (including edits and restores) or `memory-cli.mjs` (including migration and deletion). Never allow `node` alone. Antigravity may ask again.
- When Studio detects a failed memory read or write, the composer pill shows **!** and the pane shows **Memory access failed**. Select **Command approval** for details. A successful read clears a read warning. A successful write clears both.

**Save before closing the pane.** While it stays open, drafts stay with the original pair through refreshes and chat switches. If an entry changed elsewhere, choose **Save as new entry**. Relationship notes, shared facts and core impressions have no automatic history. Merge edits before replacing text.

Back up the whole `~/.gemini/config/agy-soul/` folder. If you set `AGY_SOUL_DATA_DIR`, use the same path for Antigravity, hooks and the terminal. Selected text can enter the model’s context. Market and update checks use the network. The pane never sends chat messages for you.

<details>
<summary>Markdown examples and read-only commands</summary>

Paths are relative to the data folder. Start the header on line one. Use JSON double quotes for strings. A card ID matches the filename without `.md`, follows `^[a-z0-9][a-z0-9_-]{0,63}$` and cannot change after creation. The body accepts free-form Markdown, horizontal rules and the `{{char}}` and `{{user}}` placeholders.

`characters/example-character.md`

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "Coding assistant"
---
You are {{char}}. Help {{user}} debug code.

---

Start with steps to reproduce the issue, then explain the cause.
```

`users/example-user.md`

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "Developer"
---
I prefer a minimal example first.
```

`pairs/example-character__example-user.md`

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---
We agreed to add a regression test for each fix.
```

`memory-v2/pairs/example-character__example-user/journal.md`

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="debugging" conv="example01" -->
Today we fixed a pagination bug and added a test for a full page.
```

In **Facts**, select **Add fact** at the top right to append a manual note. Automatic facts can be edited and removed individually. Other characters see the neutral fact without the source conversation. Subjective impressions and relationship changes stay private to the pair. Review sensitive details as the model can misclassify them.

Manual facts live in `memory-v2/shared/<userId>.md`, automatic facts in `memory-v2/shared/<userId>.facts.json` and core impressions in `memory-v2/pairs/<pairKey>/core.md`.

Run these commands in the plugin folder with your conversation ID. Check `active`, `characterId`, `userId` and `pairKey`. Add `--workspace "<path>"` to `resolve` if it needs the project path. Remove personal details before sharing output.

```bash
node scripts/card-cli.mjs list --json
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

</details>

<a id="upgrade"></a>

## Update or uninstall

**Testing and rollback.** Update checks offer stable releases only, even on an RC. Install later RCs manually from GitHub. Once v1.1.0 ships, use the in-plugin update to keep your new library. To go back, install the [v1.0.3 archive](https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.3) with the same script. Each version reads its own memories. Changes do not sync between libraries.

Installing, updating and uninstalling preserve your data. Soul Studio checks for updates shortly after startup and every 30 minutes while running. It retries once after a minute if the check fails. You choose when to install.

If you expected an update, open **Settings → Check Updates**. This also bypasses the six-hour cache on v1.0.2. Dismissing a version only silences notifications for that version.

- For marketplace installs, use the same marketplace for updates and removal to avoid installing a second copy.
- For script installs, select **Update now** in the pane or pill. To upgrade from v0.1.0 or restore files missing after an older update, [reinstall the release archive](#install).
- To remove a script install, run `node scripts/install.mjs --uninstall` from the unpacked archive or source checkout. Reuse your original `--plugins-dir` path if applicable.

<a id="legacy-pairs"></a>

<details>
<summary>Journal reports older files</summary>

An old name like `dev__team__alpha` could refer to two pairs. Their new names are `dev__team@alpha` and `dev@team__alpha`. Most pairs keep `<characterId>__<userId>`.

1. Back up the data folder. Expand the notice in **Journal** to find the old paths.
2. Check both IDs on **Stage** or with `resolve`. Studio reads an old relationship note only if both IDs match and no newer note exists.
3. Copy each impression and entry to its confirmed pair. Leave uncertain files in place. Studio excludes them from prompts.

</details>

<a id="help"></a>

## Troubleshooting

- **Card missing from chat** — Check the cards and pause state on **Stage**. If the status stays **Pending** after sending, hover over it for details. **Verified** means the full prompt appeared in the transcript. If an inline prompt is unconfirmed, switch to **Native Collapsible** and send another message. Studio will retry once. If you installed Soul Studio during this chat and it has no injection record, open a new chat and select the cards again. Check that Node.js is available if this also happens in a new chat.
- **Inline badge missing** — New and upgraded profiles default to **Inline Badge**. Pick **Native Collapsible** under **Settings → Chat Badge Style** to keep using it. Studio falls back to the collapsible style on affected hosts.
- **Pill missing** — Check its switch in **Settings**. The pill needs a compatible local connection to Antigravity. The right pane works independently.
- **Old version after an update** — Save your drafts, then toggle the plugin off and on in **Plugins Manager**. **Dismiss this version** hides both update notices.

<a id="windows"></a>

<details>
<summary>Windows error 'ELECTRON_RUN_AS_NODE' is not recognized</summary>

Antigravity’s launcher may fail for some non-ASCII usernames. In PowerShell, run `node --version` and then `& "$env:APPDATA\Antigravity\bin\agy-node.cmd" -v`. If only the second fails, see [@RasakiSSS’s workaround in issue #2](https://github.com/SparkBubble/agy-soul/issues/2). Back up the launcher before editing. Host updates may replace it.

</details>

When [reporting a problem](https://github.com/SparkBubble/agy-soul/issues), include the OS, Antigravity, plugin and Node versions, reproduction steps and actual result. Remove card bodies, conversation IDs and personal paths.

[Developer docs](https://github.com/SparkBubble/agy-soul/blob/v1.1.0-rc.1/docs/README.md) · [Testing and releases](https://github.com/SparkBubble/agy-soul/blob/v1.1.0-rc.1/docs/WORKFLOW.md) · [MIT](./LICENSE)
