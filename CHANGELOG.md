# Changelog

[User guide](./README.md) · [All releases](https://github.com/SparkBubble/agy-soul/releases)

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0-rc.1] - 2026-12-24

First public release candidate for v1.1.0. Install RCs manually from GitHub. Regular update checks offer stable releases only, including the final v1.1.0 when available.

### Upgrade and privacy

- Start a separate `memory-v2/` library. Existing `memories/` files stay intact. To copy earlier shared facts, impressions and diary entries, use the original cards and ask for migration in chat. Studio can copy the request. The migration skips conflicts and never overwrites the old library.
- Going back to v1.0.3 restores access to the old library. The two libraries do not sync. Reinstalling the RC retains the new library. Back up the data directory before testing. Keep marketplace installs under their original installer.
- With memory and a character active, Soul now saves verified visible turns as plain text on this device by default. Local copies can outlive Antigravity chats. Turn off copies separately, pause memory for a chat or delete local evidence and linked automatic memories. No historical transcripts are backfilled.

### Added

- Share neutral facts across characters with the same user card. With only a user card active, Gemini can update facts without saving chat copies. Keep personal impressions and relationship changes with the original pair.
- Report blocked memory access on the composer pill and in Studio. Settings shows the two installed commands for card and memory access. New chats recognize each installed script’s saved command prefix in the desktop global settings. Gemini requests that script outside the sandbox immediately. Without a match, first-use checks and consent still apply.
- Show writing time and the date of a recalled event separately. Configure diary detail, follow-up timing and temporary lifetimes. Recall and shared milestones follow the main memory setting.
- The active chat model can look up past exchanges, record a preference or agreement, follow up, correct a misunderstanding and revisit an older event in a first-person diary. Memory never starts a background model or a forced continuation.
- A character alone can keep a full diary under a local identity. Adding a user card starts a separate pair. Raw conversations and project notes stay in their original workspace.
- Journal can show source messages, review and edit automatic notes, mute topics, close check-ins, browse stored conversations and display archive usage.

### Changed

- Use one memory switch for related diary passages, shared milestones and follow-ups. Older independent switches are ignored. Retain the saved diary detail level and show Brief and Detailed as two choices.
- Group linked turns under Source and move diary dates, scope and actions into Details. Align access and migration notices with the rest of the pane.
- Keep the chat copy controls and explanation in Settings. Only eligible earlier memories get a migration notice.
- Default to Inline Badge for new and upgraded profiles. A later explicit choice sticks. Hosts with known compatibility issues retain the native fallback.
- Use Diary, Impressions, Facts and History. A lone character now uses the label “Default user”. Add a manual impression at the top, or edit the existing note. History previews are compact and collapse after expansion.
- Bring back relevant journal passages on the first message and after compaction. Send ordinary memory changes on the next user turn without reloading the whole character.
- Give longstanding preferences, project decisions and related older notes their own places in the prompt. Use explicit priority and alternate tags when available.
- Raise the default memory context from 3,200 to 10,000 characters. Preserve other saved limits. Allow up to 32,000 in Settings. Reuse unused space, keep cards outside the limit and apply the recent diary count to both types. Ten-turn reflection prompts are now opt-in.
- Remove retired card fields and filters from Soul Market, new cards and exports. Read older catalogs, bindings, favorites and command arguments without rewriting the originals on upgrade.
- Search local blocks with a rebuildable SQLite index where supported, or use paginated scans on earlier Node builds.

### Fixed

- Keep the composer pill, pane and opening message in sync when the badge style changes before the first send. Refresh delivery status after a chat opens in another window.
- Handle mixed line endings in Windows delivery logs and retry an unconfirmed inline prompt when switching to the native display.
- Use the host font first and regional system fonts for missing Chinese and Japanese glyphs in the pane and pill.
- Ignore prereleases in default branch checks, old cached offers and stable update summaries. Verify the downloaded version against the selected update before replacing files.
- Clear the previous project when Antigravity reports an empty workspace list. Ignore late responses and keep the previous project’s user card out of a new selection.
- Carry a blank-chat selection to its new conversation when Antigravity changes scratch folders or leaves the old pane open.
- Preserve pins beyond the first 192 KiB of migrated or edited handwritten diaries. Recognize common paraphrases in shared questions and skip ambiguous alternatives.
- Refresh a changed first page of History without overwriting searches or expanded turns. Avoid repeated full reloads for the default user. Reuse unchanged lists and wrap long labels on narrow screens.
- Keep diary dates and prompts consistent across local midnight. Reject a delayed tool retry if its saved record has been removed, revised or expired.
- Distinguish missing or restricted foreground data from an inactive session. A terminal without access to the transcript leaves pending local copies for Studio.
- Apply a preselected card on the first verified user turn, including chats with system setup steps and hooks running below the declared project root. Keep existing chats from claiming the draft.
- Revalidate the latest release on startup and during periodic checks. Retry after a connection failure and retain the last known update in the pane and composer pill. Respect per-version dismissal.

## [1.0.3] - 2026-12-23

### Changed

- Combined Companion and Immersive into one chat protocol. Characters speak naturally in the first person and follow the user's lead when a scene ends or the conversation turns to work. A user card alone adapts the assistant's replies to the user's preferences.
- Applied the Artifact Purity Shield to technical work by default. Creative writing and journal entries keep their own voice.
- Removed mode controls and labels from Studio, the composer pill, previews and badges. Existing active chats refresh their prompt once.

### Compatibility

- Existing cards, favorites, journals and Market receipts need no migration. Legacy `mode` and `defaultMode` values no longer affect chat. Put specific roleplay preferences in the character card body. Market categories and submission fields remain compatible.
- Old `--mode` calls still save metadata and return a deprecation warning. Mode-only overrides leave card inheritance and new-chat selection intact.

## [1.0.2] - 2026-12-20

### Added

- Upgraded inline chat badges (`metadata.user_markdown`) into a compact pill/card layout featuring 20px circular card avatars (with dual overlapping pair avatars and circular initial fallbacks), a mode chip, a clickable `Soul Studio` link, and an optional second-line card tagline description.
- Synced Soul Studio’s **Prompt Preview** modal to visually render the upgraded inline badge using live card avatars and taglines.

### Fixed

- Expanded the host metadata compatibility shield in `core/host-compat.mjs` from `2.37.0` to the full affected Antigravity App range (`2.37.0`–`2.40.1`, plus `macOS 2.36.0`) and marked verified fixed hosts (`2.41.1+`, corresponding to Antigravity CLI `1.5.29+`) safe for inline badges.
- Hid the inline badge compatibility advisory in **Settings** on verified safe hosts (`2.41.1+` and non-macOS `2.36.x`) while keeping warnings on affected and unknown versions.
- Scheduled automatic background update checks in the managed Soul Studio sidecar (a delayed check after startup and periodic TTL-gated checks respecting the 6-hour cache and dismissal state) so both the in-panel update banner and composer pill notify automatically without manual checks.
- Updated trilingual compatibility notices and host incident documentation to reflect the verified `2.37.0`–`2.40.1` affected range and `2.41.1+` upstream fix.

## [1.0.1] - 2026-12-19

### Added

- Added **Panel Theme** preferences (**Follow host**, **Dark** or **Light**) under **Settings**. **Follow host** now falls back to a solid background when the host theme is transparent or translucent.

### Fixed

- Kept official Soul Market cards ahead of community cards across every sort mode.
- Localized reunion gap labels into Japanese and resolved POSIX workspace paths consistently across platforms.
- Reworded a Market safety-scan warning message so it no longer triggers false-positive `curl_pipe_shell` flags from external plugin catalog scanners.
- Improved Windows portability in path and symlink tests (thanks to [#5](https://github.com/SparkBubble/agy-soul/pull/5)): trailing-separator checks no longer depend on `TMPDIR`, and symlink escape checks report a skipped subtest on Windows `EPERM`/`EACCES` instead of passing silently.

## [1.0.0] - 2026-12-13

New installs start with an empty library. Upgrades keep existing cards and memories, including any example cards. The file format stays at schema v1.

### Added

- Browse [community characters](https://github.com/SparkBubble/agy-soul-cards) in **Soul Market**. Preview Markdown from the catalog or a GitHub link. Filter by language and category. Sort by recommendation, likes, date or estimated tokens.
- Adopt a card to the library or use it in the current chat. If the source changes after preview, review it again before adopting.
- Start a card with writing hints. After saving, apply it to the current chat or select it for the first message of a new one.
- Restore up to 20 Markdown snapshots per card in **History**. Copy either card type as Markdown or export a Market submission template for a character.
- Use Japanese in Studio, the composer pill, chat badges and the manual. Switching languages also sets the default Market filter.
- Review changes across missed releases. Dismissing a version hides both notices. On supported installs, Studio restarts when watched files change and waits for you to save or discard drafts before reloading the pane.

### Changed

- **Stage** shows the active pair, up to 12 favorites and token estimates by prompt section. Click the header estimate to inspect delivery.
- Studio now has five tabs. Market actions stay visible on long cards. The editor and journal fit narrower panes.
- Prompt generation and the initial pane load each read a selected journal only once. Later requests see new entries.
- Added [Windows launcher troubleshooting](./README.md#windows) based on [@RasakiSSS’s report in #2](https://github.com/SparkBubble/agy-soul/issues/2).

### Fixed

- Journal entries could go to the wrong pair. Prompts now include card IDs. The memory CLI resolves `--conv`, rejects conflicting IDs and returns the saved pair. Clearing a selection no longer reuses the previous injection. Thanks to [@XiaoYin320 for #3](https://github.com/SparkBubble/agy-soul/issues/3).
- Pairs with ambiguous filenames now use distinct keys. Journal lists [older files for review](./README.md#legacy-pairs). Unassigned entries and impressions stay on disk and out of prompts.
- Older chats, tool calls and delayed responses can no longer claim a newer first-message selection or overwrite its preview.
- Studio checks for changes before replacing cards, notes and journal entries. Conflicting cards and entries can be saved as copies. Journal drafts keep their pair and date across filters, chat switches and refreshes.
- Card edits and copies preserve custom header fields. Restore backs up current text and retains the current avatar. The card CLI validates images before writing.
- Market updates check local edits to the body, editable header fields and avatar. Older adoption records may cover only the body. Deleting a character in Studio clears its adoption record.
- Hooks finish writing large UTF-8 responses before exiting. Prompt delivery also works on early Node 22 builds without SQLite.

## [0.3.0] - 2026-12-02

Thanks to [@SEANPNEX for #1](https://github.com/SparkBubble/agy-soul/pull/1).

### Added

- The header and composer pill show whether a prompt is pending, verified or missing. Studio checks the transcript and retries a confirmed drop once without metadata.
- Ask the assistant in chat to create or edit a card from an idea or image. `scripts/card-cli.mjs` supports listing, reading, saving, binding, backing up and restoring cards. It keeps up to 20 backups per card.

### Fixed

- On macOS with Antigravity 2.36.0, omit badge metadata to avoid a host crash. Linux 2.36.x keeps inline badges.
- Suppress Node 22’s experimental SQLite warning during PreInvocation.
- Validate the binding scope and conversation before saving a card. Only restore backups that belong to the requested card.

## [0.2.2] - 2026-12-02

### Added

- Added [architecture](./docs/ARCHITECTURE.md), [development and release](./docs/WORKFLOW.md) and [contributor](./AGENTS.md) guides.

### Changed

- Shortened English hook instructions. The prompt explains switches, resets and recovery. Memory cues include the date and time since the last conversation.
- Removed specific character names from editor placeholders.

### Fixed

- On Windows, installations and updates now replace files in place, retry temporary locks and defer cleanup of busy files. A recovery journal lets interrupted updates finish or roll back.
- Character-only prompts no longer refer to an absent user card or reverse the meaning of `{{user}}`.

## [0.2.1] - 2026-12-01

### Added

- Published English and Simplified Chinese guides with AGY Market installation steps.
- Badge links, the composer pill and updates now preserve install names such as `sparkbubble--agy-soul`.

### Changed

- Included the Chinese manual and license in installs and updates.

## [0.2.0] - 2026-12-01

### Added

- Detect Antigravity 2.37.0 and omit `metadata.user_markdown` to [avoid a host crash](./docs/BUGFIX_PREINVOCATION_METADATA_PANIC.md). Existing chats can recover on the next message.
- Select cards, modes or favorites before the first message without changing project or global defaults. Set modes separately for each scope.
- Keep the pane and composer pill in sync with CLI and file edits. Prompt before discarding unsaved card edits.
- Check for releases and update from the pane. The updater supports rollback and a managed service restart.
- Open the right pane from the pill on Antigravity 2.36.0 and 2.37.0.

### Changed

- New installs use native collapsible messages. Existing badge preferences are preserved.
- The installer now copies files and migrates old symlinks. It no longer supports `--link`.
- Skip transcript scans when SQLite provides step data. Check memory modification times without reading file contents.

### Fixed

- Handle Windows drive letters, file URIs, UNC paths, case differences, junctions, transient file locks and relative archive paths.
- Remove unused avatars when a card changes. Clones retain edits and get their own avatar files.
- Preserve inline diary edits during refreshes. Ctrl/Cmd + S saves the active edit instead of opening the browser’s Save Page dialog.

### Removed

- Removed the full-screen sidebar at `/studio`. The right pane at `/` and optional composer pill remain.

## [0.1.0] - 2026-11-29

First public release for Google Antigravity.

### Added

- Free-form Markdown character cards, user cards and relationship notes. Card bodies preserve horizontal rules and support `{{char}}` and `{{user}}`.
- Two editable examples on first install. Deleted examples stay deleted.
- Conversation, workspace and global defaults. Each scope can inherit, clear or select a card.
- Companion and Immersive modes, time cues and a configurable reminder after inactivity. Subagents skip inherited personas by default.
- PreInvocation sends prompts on activation, edits, context recovery or manual re-anchoring. Unchanged tool calls in the same turn add no text and write no files. Hook failures return `{}` and exit successfully.
- Local Markdown memory for shared user facts, pair impressions and first-person journal entries. A 3,200-character default budget prioritizes pinned and recent entries. Tags and keywords can recall older entries.
- A reminder every 10 completed turns by default. The memory CLI and bundled skill support journal entries from chat without a separate API key.
- A right pane and full-screen sidebar with card editing, avatars, prompt previews, token estimates, favorites, pause and memory controls.
- An optional composer pill for switching cards and modes. It stays inactive when the local connection is unavailable.
- A local installer, strict validation and a test suite using Node built-ins.
