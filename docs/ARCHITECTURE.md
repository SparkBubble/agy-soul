# Soul Studio architecture

[Documentation index](README.md) · [User guide](../README.md) · [Development and releases](WORKFLOW.md)

This guide follows v1.1.0-rc.1. The [design and acceptance plan](PLAN_V1.1.0.md) records the tradeoffs. For the preceding stable release, see the [v1.0.3 guide](https://github.com/SparkBubble/agy-soul/blob/v1.0.3/docs/ARCHITECTURE.md).

## Follow one message

1. Saving a card writes its Markdown file. Selecting it changes a binding. The user sends the message.
2. [PreInvocation](../hooks/inject.mjs) resolves the selection and memory. It returns a full prompt, a short cue, a reset or `{}`.
3. The runtime records the hook's decision. [Delivery verification](../core/delivery.mjs) looks for the full prompt's opening tag in a system message at or after the expected step. The preview builds a new prompt from the current selection.
4. The active model can use [recall and apply](../scripts/memory-cli.mjs) during a verified turn. It decides what a moment means and whether to mention it. People can browse and edit in Journal.
5. [Stop](../hooks/reflect-signal.mjs) closes a foreground turn, queues a descriptor and counts completed turns for optional reminders. The Sidecar or a later foreground read copies eligible text locally. No background inference is scheduled.

```mermaid
flowchart LR
    UI["Stage, Cards, Market, Journal, Settings"] --> S["Soul Studio sidecar"]
    P["Optional composer pill"] <--> S
    S --> D["Settings, bindings, cards and memories"]
    C["Card and memory CLIs"] --> D
    D --> H["PreInvocation"]
    H --> M["Host conversation"]
    H --> R["Per-chat runtime"]
    M --> T["Stop"]
    T --> R
    R --> S
    R --> H
    M --> L["Host transcript"]
    L --> A["Local archive worker"]
    R --> A
    A --> D
    L --> V["Delivery check"]
    V --> S
    V --> H
```

## Modules and files

| Area | Code | Responsibility |
| --- | --- | --- |
| Host | [plugin.json](../plugin.json), [hooks.json](../hooks.json), [sidecar.json](../sidecars/soul_studio/sidecar.json) | One pane at `/`, two hooks and the `soul` skill. No Layer 0 rules or persistent MCP tools. |
| Storage | [paths](../core/paths.mjs), [atomic writes](../core/atomic-fs.mjs), [Markdown](../core/yaml-md.mjs), [store](../core/store.mjs) | Resolve paths, validate IDs and replace files atomically. |
| Memory | [pairs](../core/pairs.mjs), [memory](../core/memory.mjs) | Keep shared facts separate from pair notes, impressions and journals. |
| Identity and migration | [storage](../core/memory-storage.mjs), [session](../core/memory-session.mjs), [migration](../core/memory-migration.mjs) | Derive the owner, check live bindings and copy older notes only on request. |
| History | [transcript](../core/memory-transcript.mjs), [archive](../core/memory-archive.mjs), [search](../core/memory-search.mjs) | Verify a visible turn, retain an independent copy and retrieve evidence. |
| Automatic notes | [state](../core/memory-state.mjs), [context](../core/memory-context.mjs), [tools](../core/memory-tools.mjs), [Studio](../core/memory-studio.mjs) | Check revisions and sources, build small prompt views and separate user management from foreground tools. |
| Prompt | [resolver](../core/resolver.mjs), [compiler](../core/compiler.mjs), [time cues](../core/temporal.mjs) | Apply defaults, expand macros and estimate usage. |
| Delivery | [compatibility](../core/host-compat.mjs), [verification](../core/delivery.mjs) | Select the badge format and check the last full prompt. |
| Editing | [controller](../sidecars/soul_studio/main.mjs), [web app](../sidecars/soul_studio/web/app.mjs), [card CLI](../scripts/card-cli.mjs) | Keep drafts with their original targets and detect external edits. |
| Imports | [Market](../core/market.mjs), [updater](../core/updater.mjs), [installer](../scripts/install.mjs) | Import cards or replace runtime files. |

### Storage ownership

`getDataDir` checks `opts.dataDir`, `AGY_SOUL_DATA_DIR`, then `~/.gemini/config/agy-soul/`. Hooks and Studio share that root. The standard plugin copy lives separately in `~/.gemini/config/plugins/agy-soul/`. Isolate test data, databases and transcripts.

| Path under the data root | Writer | Contents and readers |
| --- | --- | --- |
| `bindings.json` | Studio or CLI | Scopes, up to 12 favorites, `pendingDraft`, `reanchorToken` and `reflectionAckAt`. Both hooks read it. |
| `settings.json`, `host-env.json` | Studio or CLI | Preferences and cached host version. Hooks only read them. |
| `runtime/<convId>.json` | That chat’s hooks | Injection hash, delivery state, input digest, counters, turn boundaries, pending archive descriptors and recalled IDs. Earlier versions may have left input text in old files. Studio and the CLI only read it. Prune older records above 200 by default. |
| `characters/<id>.md`, `users/<id>.md`, `avatars/` | Studio or CLI | Hooks use card text. Avatars are for display, up to 2 MiB. |
| `pairs/<pairKey>.md` | Studio or CLI | Relationship note. Both cards must resolve. |
| `memories/` | Earlier versions only | Old shared facts, impressions and diaries. Studio checks metadata. Copy through the migration CLI on request. No hook fallback. |
| `memory-v2/shared/<userId>.md` | Studio or CLI | Manually shared facts follow the user card, even without a character. |
| `memory-v2/shared/<userId>.facts.json` | Studio or CLI | Bounded automatic facts, revision and source metadata, and receipts for one user generation, up to 512 KiB. Hooks read only. |
| `memory-v2/pairs/<pairKey>/` or `memory-v2/local/<characterId>/` | Studio or CLI | One owner. Manual `core.md` and `journal.md`, automatic notes and diaries in `state.json`, small derived views in `context/`. |
| `history/<workspaceKey>/` under an owner | Sidecar or CLI | Verified message blocks, catalog and optional rebuildable `search.sqlite`. Owner-level revocations cover deletion and queued turns. Hooks never search this archive. |
| `memory-v2/identities/`, `imports/` and `receipts/` | Studio or CLI | Card generations, voluntary migration receipts and per-chat archive acknowledgements. |
| `backups/cards/` | Studio or CLI | Up to 20 Markdown snapshots per kind and ID. Restore backs up the current text and keeps the avatar. |
| `market-receipts.json`, `market-cache/` | Studio or CLI | Adoption records, catalog, previews and avatars. Hooks never read these. |
| `updates/` | Installer or updater | Cache, recovery journal and cleanup records. Hooks never read these. |

Each atomic write replaces one file through a temporary file in the same directory. There is no multi-file transaction. A short writer lock serializes memory changes. Hooks never acquire it. Check revisions before applying edits and fail closed on bad memory paths. A failed memory read must still allow card delivery.

### Card and pair identity

Card IDs match `^[a-z0-9][a-z0-9_-]{0,63}$` and stay fixed when the display name changes. Start frontmatter on line one. JSON-quote strings and preserve `---` in the body. Journal headers store the entry ID, date, pin, tags and conversation in HTML comments. New entries also store an ISO `writtenAt` timestamp. Preserve it when editing and leave missing legacy times unknown. See the [examples](../README.md#memory) and [tests](../test/documentation.test.mjs).

`getPairStorageKeys` counts valid splits of `<characterId>__<userId>` regardless of which cards exist. A single valid split keeps the old path. Multiple valid splits require `@`, which cannot occur in a card ID.

| Character | User | Old key | Current key |
| --- | --- | --- | --- |
| `dev` | `alpha` | `dev__alpha` | `dev__alpha` |
| `dev__team` | `alpha` | `dev__team__alpha` | `dev__team@alpha` |
| `dev` | `team__alpha` | `dev__team__alpha` | `dev@team__alpha` |

The table describes the original card generation. Deleting a card through Studio or the CLI retires that generation. A recreated ID uses a new suffix. Direct replacement of a Markdown file outside Soul cannot distinguish an edit from a new identity. Switching from a single character to a user card keeps both histories separate.

The current relationship note takes precedence even when blank. If absent, use an old note only when both header IDs match. Ambiguous old journals and impressions lack reliable IDs. Exclude them from prompts, recalls, writes and reminder checks. Journal, `resolve` and `list` expose paths through `legacyPair` for [manual review](../README.md#legacy-pairs). Hooks never move files.

## Selection and injection

### Resolve a chat or blank-chat draft

Resolve `characterId` and `userId` independently, in order of conversation, normalized workspace and global default.

- An omitted field inherits. A `null` card slot stays empty. A draft without a card override cannot claim a chat. A conversation with only obsolete metadata still inherits cards and respects the subagent guard.
- Warn about missing cards. Pause leaves the selection visible but inactive.
- Before the first message, Studio stores one `pendingDraft` with a token, workspace and expiry (30 minutes by default). For a workspace draft, require a known matching workspace. `resolveHookWorkspacePath` maps a nested working directory to the closest enclosing root declared by the host. If a later invocation omits the roots, reuse the previous workspace while still inside it. A draft cannot supply its own workspace evidence.
- A blank pane sends `workspacePath: null` when the host explicitly reports an empty workspace list. This clears the last-project fallback and excludes project-specific selections from presentation and subsequent edits. A missing path or `''` from an older client or the pill still allows a cached workspace. A late response cannot restore a project after the host cleared it. Stored drafts continue to use string paths. Once a blank pane has a known workspace or an explicit empty selection, another conversation’s refresh cannot change that choice. Resolve workspace binding keys on the server so Windows case and path separators agree with the hook.
- Read the live conversation ID before the URL, including an explicit empty ID. A composer may only use a conversation marker from its own view or pane. Never use a sibling’s marker for a blank composer. A newly detached window that sees a pending draft can observe the bounded delivery poll while it waits for its own hook. Only a matching receipt can promote the draft. Check for a previous send’s receipt before reusing a draft.
- Antigravity can use `brain/<id>/scratch` as a conversation's working directory. Keep this directory with its owner. Never copy it into the next blank pane or use another pane's scratch path as a project default. For older pre-selections that already name a scratch path, accept a handoff only to the new conversation's own scratch under the configured brain. The usual first-turn checks still apply. One real project root supplied by the host takes precedence over a scratch working directory.
- PreInvocation can use the draft on the first user invocation, before Studio sees the new ID. Exclude subagents, tool calls, existing bindings and previous runtime activity. Check for conflicting host history, including SQLite step indexes when available. A count of zero or one can identify a fresh chat. For larger or missing counts, require a complete local transcript with a single matching user input and only system setup alongside it. Read at most 256 KiB from the conversation's own log for this check. An old chat can lack a runtime file.
- The hook writes `claimedDraftToken` to its own runtime. The pill waits for that token when a blank chat gains an ID. Studio promotes the matching selection to `bindings.conversations` on claim or refresh. When only the blank view remains, Studio checks the most recent eight runtime candidates after the directory changes and requires a unique matching receipt. Avoid caching a miss for two seconds after a directory change on coarse filesystems. The CLI honors a matching claim during this handoff. Live bindings take priority over legacy ID-only records. A previous injection cannot restore a cleared pair.

### Hook decision order

| Priority | Condition | Action |
| --- | --- | --- |
| Entry | Host identifies a subagent, inherited personas disabled, no explicit conversation binding | Return `{}`. The explicit host flag wins. Optional read-only SQLite metadata supplements it. |
| 1 | New re-anchor token, detected compaction with recovery enabled, or a previous delivery incompatible with this host | Refresh the full prompt for an active selection or clear a previously active one. |
| 2 | Configuration fingerprint changed | Inject on activation or switch. Clear on pause or removal of the last card. |
| 3 | Unchanged same-turn tool call (`invocationNum > 0`) | Return `{}` with zero disk writes. |
| 4 | Unchanged new user turn (zero or missing invocation number) | Verify delivery, check whether a plain retry is needed, consider an anchor, reunion or flashback, then update the runtime. |

- **Fingerprint** — Protocol v3, card IDs, names, bodies and the relationship note determine the persona hash. Exclude legacy modes, timestamps, counters, avatars and time cues. The built-in provider tracks memory fragments and access changes separately. Initial activation, compaction recovery, re-anchoring or a real switch can send a full prompt. Updated evidence and retired IDs travel on the next user turn in `<soul_memory_update>`. A restriction or change of access can invalidate earlier context on a same-turn call. Custom providers retain their memory hash contract.
- **Prompt** — XML-escape active card IDs and omit absent personas. Expand `{{char}}` and `{{user}}` with callback replacements. Use one protocol for natural first-person conversation and ongoing scenes. Let the user control their actions, leave roleplay or request a professional tone. With only a user card, adapt to their preferences as an assistant. Apply the Artifact Purity Shield to technical work by default. Preserve the requested voice in creative work and the character's voice in journal entries. Anchors and badges ignore old modes.
- **Compaction** — Query SQLite for `steps.step_type = 23`. If unavailable, check the transcript for a checkpoint. A falling step count is a separate signal. Early Node 22 can run without `node:sqlite`.
- **Delivery** — A transcript check returns `found`, `missing` or `unknown`. Retry without metadata at most once per full prompt after a confirmed miss or a switch from an unconfirmed inline prompt to Native Collapsible. Anchors and diary cues preserve the last full prompt’s delivery mode. The pane polls a fingerprint that includes the runtime fields used for the displayed status. A hook can replace the file between reading its contents and checking its modification time. The check cannot verify individual diary entries, flashbacks or how the model responded.
- **Errors** — Both hooks accept UTF-8 input with an optional BOM, reserve stdout for one JSON payload and drain the pipe before exit. Invalid input and unexpected errors return `{}` with exit code 0.

### Memory and reminders

**Who can remember.** A character works alone or with one user. Resolve the workspace through the host and fall back to a conversation key when it is unavailable. Personal preferences and relationship notes may carry across workspaces. Project progress, cited old turns and raw text stay local to their workspace. Fiction is a distinct diary scope, only available to explicit story recall. The model must distinguish quoted or fictional text from real disclosures. A user card alone permits foreground recall and updates of shared facts. It never queues transcripts, creates pair notes or writes a diary. Missing cards, paused memory and child conversations cannot create a foreground memory session.

**Who acts.** The short English protocol and the [soul skill](../skills/soul/SKILL.md) teach the current model to use two CLI commands with JSON on stdin. The active card selection, conversation, workspace and relevant binding generations produce a target. Each call checks the target, the live turn and the current selection. A target prevents accidental reuse after switching. It is not an OS permission boundary. The host controls command approvals.

| Stage | Mechanism |
| --- | --- |
| Snapshot | Default 10,000 UTF-16 code units before expansion and escaping. Cards and relationship notes stay separate. Settings accepts 200–32,000. Automatic excerpts initially target 60%, handwritten facts and impressions target up to 35% each. Each can reuse unused space. Reserve space for a whole pin when possible. Recent diary counts apply separately to each type, 0–30 with a default of 5. |
| Recall during injection | On a new user turn, including activation and recovery, select up to two related, previously unloaded diary excerpts. A limited fallback for alternate phrases and Japanese verb forms requires a unique best match. Search the original words separately with `recall`. |
| `recall` | Search multiple phrases, request recent turns, inspect neighbors or read a note by ID. Check speaker, date, scope, revisions and missing coverage. Older text is evidence only. A missing match does not establish that something never happened. |
| `apply` | Validate a batch before saving. Store preferences, agreements, progress, check-ins and first-person diary entries. A character can reinterpret an old event using up to five verified references. Keep event date, writing date and subjective view distinct. Corrections require a matching revision. |
| Timing | A check-in with no date can surface after six hours. Seeing it leaves the opportunity open. Reporting an actual mention defers another check-in by seven days. Close it when resolved and mute it if unwelcome. No model call is scheduled. The optional turn reminder starts off. |

**Shared facts.** The foreground model chooses neutral, stable self-descriptions explicitly given this turn for `fact`. The tool requires a live user card and rejects historical citations, other scopes and inferred bases. It cannot verify semantic classification. The source handle is visible only in the original pair and workspace. Removing a source retires linked facts before the archive is revoked. A mixed batch validates both sets, writes the private state before publishing shared facts and attempts rollback on a failed write. Each file changes atomically. Process termination between files can leave only the private part saved.

Private details and habits use `detail` and `habit`. Treat `impression` and `bond` as subjective and open to correction. Keep the manual note intact when editing individual automatic facts.

**Bounded selection.** Alongside the bounded user facts file, read the relationship and current project views, each at most 320 KiB. Writers build them from active, non-story entries. A matching older view remains readable until a write, Studio listing or foreground lookup regenerates it. Reject stale stamps after a change to state or revocations. Within the byte allowance, retain priority entries before recent material. Check expiry again on read. Keep up to two lasting personal notes, two project decisions and four older matches to the question, in addition to 16 recent notes. Deduplicate by ID. The chat model may use `important: true` on preferences, agreements or progress and add alternate tags. Revisions and longstanding examples help older profiles without priority flags. Short follow-ups can keep earlier matches that remain active. No question text is stored in the view. There is also room for one optional follow-up and one older shared milestone. All are candidates subject to the final text limit.

**Large handwritten journals.** A save or voluntary migration can create [`journal-pins.json`](../core/journal-pins.mjs) beside a journal larger than 192 KiB. It contains file identity and up to 512 byte ranges, without text. The Hook reads at most 192 KiB from the start and up to another 192 KiB of pin ranges, or the tail if the index is stale. Full reads in Studio can rebuild it. A single entry too large for the snapshot is skipped intact. Original Markdown and explicit searches remain available.

**Limits on upgrade.** Settings saved by 1.0.x include the old 3,200 default even when the user only changed another setting. Treat that value without `memoryEpoch` as the old default. Other saved limits, including a new-format 3,200 or 6,400, persist. Tool instructions, separately matched diary excerpts and explicit recall results have their own costs.

**Preferences.** Memory activation enables flashbacks, shared milestones and check-ins together. Old per-feature flags are ignored. Per-chat pause, muted items and the independent archive switch still apply. Diary detail uses the existing boolean behind Brief and Detailed. A change refreshes the guidance in active chats. Settings control the first undated follow-up (1–168 hours), repeat interval (1–90 days) and temporary lifetime (1–365 days, default 30). Existing dates stay intact.

**Diary cards.** Source opens a sole reference directly. Multiple references are listed by local date and time, using only the current workspace’s verified links. Manual or unavailable entries do not guess a source. Details reveals dates, scope where applicable, and the actions for that entry. Both disclosures are local until a specific turn is requested. Memory notices share the panel’s width limit.

**Sandbox diagnostics.** A successful Sidecar read cannot prove the terminal has the same permissions. [The Sidecar probe](../sidecars/soul_studio/memory_access.mjs) reads at most 96 KiB of the active log tail on a file change during normal panel refresh or the visible pill’s existing 2.2-second route check. The compact `state.check` reply carries only booleans. No extra Hook or timer is involved. It checks adjacent foreground command and result metadata for the same chat and target, even if local chat copies are off. It caches stat and opaque notice keys for up to eight chats. Tool arguments and results are never saved in the library. Missing logs or a different host format may hide a failure. An inactive turn alone cannot establish an access failure. Track approved results in either execution mode. A successful read clears only a read warning. A successful write clears both. Pausing or disabling memory suspends the probe.

The CLI distinguishes denied access (`MEMORY_ACCESS`), a path the command cannot see (`MEMORY_UNAVAILABLE`) and an invalid live turn (`MEMORY_INACTIVE`). On a missing path the CLI identifies the first invisible component (data folder, runtime folder or turn file), without exposing any path or retrying a different profile. A rule listed in Antigravity does not prove the directory is visible inside a particular command's [terminal sandbox](https://antigravity.google/docs/sandbox/). Every write still checks the current binding. A terminal that cannot verify a queued turn leaves the descriptor for Studio. A denied `exclude` cannot guarantee that the Sidecar will omit the copy.

**Command approval.** The [shared helper](../core/cli-access.mjs) builds the same quoted absolute command for Settings, the prompt and the initial check. For an active foreground chat or its preview, [host compatibility](../core/host-compat.mjs) checks only the installed card and memory command prefixes. Standard desktop copies live directly under the user's `.gemini/config/plugins/`, including marketplace names. Resolve the home and paths with the native platform rules. Use PowerShell literal quoting on Windows and POSIX quoting on macOS and Linux.

Read the adjacent `config.json` only if it is a regular file up to 256 KiB. Look for each complete `command(node '<installed script>')` in `userSettings.globalPermissionGrants.allow`. Reject direct conflicts with ask or deny rules. Custom paths, missing settings, invalid JSON and unknown formats fall back to ordinary setup. No settings are written. Only the two match flags leave the reader. Runtime retains a digest of the indicated commands for invalidation. It cannot authorize a call. Changes refresh the instructions without changing the active target or persona hash.

For each match, Gemini requests the actual operation with [`BypassSandbox: true`](https://antigravity.google/docs/hooks/) from first use, without a separate sandbox check or repeated setup. The host decides each request, including exact matches on Windows and restrictions on complex shell commands. Stop on refusal or failure outside the sandbox.

Without a match, run the relevant script alone without arguments in the current terminal mode. [Card checks](../scripts/card-cli.mjs) inspect directory access without reading card text. [Memory checks](../scripts/memory-cli.mjs) verify runtime visibility and write a digest of the installed command to `memory-v2/cli-check.json`. The digest suppresses repeated setup guidance. It does not establish a grant or prove that a chat is active.

If blocked by the sandbox, explain the operation and scope and wait for explicit consent in chat. Only then request [host approval](https://antigravity.google/docs/permissions/) for the identical standalone command outside the sandbox. A saved script prefix can include management operations such as restore, migration and deletion. The host may require an exact command or ask again. Respect one-time approvals and stop on denial. No host settings are written. Recheck the current turn and never attribute a prior write to the user's consent message. Foreground `recall` and `apply` retain their own flag, target and source checks.

The [soul skill](../skills/soul/SKILL.md#repeated-approval-prompts) describes repeated prompts, exact matches and manual setup. [Antigravity loads skills on demand](https://antigravity.google/docs/skills/). Keep essential behavior, the live target and the consent boundary in the prompt. The access error also points to the skill. A question about repeated approvals calls for an explanation. When no saved prefix is indicated, the model can repeat the standalone check once with fresh consent even after a previous success.

**Visible text.** PreInvocation records a digest and a bounded log boundary. Stop for a completed foreground turn verifies the selection and appends a descriptor to a queue of at most 64 per chat. Every four seconds the managed Sidecar considers up to four changed chats and four turns. Foreground recall can also catch up. Verify the transcript path, log window and matching user input. Accept eligible completed user text and a final visible model reply. Reject tool payloads, hidden reasoning and ambiguous boundaries. Secret filtering is best effort. A missing or late log, a rotation, a long turn or a full queue can leave a gap. There is no retrospective import of earlier chats.

**Storage and search.** Store plain text in blocks keyed by segment and groups of 32 host steps. Verify blocks against the catalog. When SQLite FTS5 is available, index tokens without duplicating the full text, then verify candidates against live blocks. With a missing or damaged index, scan bounded pages (4 MiB target) and return a continuation cursor. Derived context views are checked against the current state and revocation stamps. Changes in the original host log do not alter completed copies.

**Control and recovery.** Studio can mute a note, mark a follow-up done, edit, restore or forget an item. Deleting a note leaves the local conversation. Removing a local turn or clearing the workspace archive revokes the sources and removes linked automatic notes. It leaves manual files and host chats untouched. Pausing a chat or disabling memory stops new collection and recall. Turning off copies alone still allows notes. Previously delivered context may remain visible to the model.

**Migration.** The new library starts empty. The pane can copy a request to the clipboard. Only the chat workflow runs `migration-preview` then `migrate` against the active identity with the reviewed revision. Copy clearly attributable notes, skip conflicts and preserve dates, pins, tags and unknown diary attributes. Import receipts protect existing edits and intentional deletions on repeat runs. No source files are rewritten. A downgrade sees the old library and leaves the new one in place.

## Studio and its optional pill

[Studio](../sidecars/soul_studio/main.mjs) loads `sidecar_sdk` dynamically. Managed startup needs `ANTIGRAVITY_SIDECAR_UI_TOKEN`. Keep `installEpipeGuard()` and register [asynchronous routes](../sidecars/soul_studio/host_bridge.mjs) immediately after `app.run()`. Standalone `--dev` uses `node:http` and a development preload.

### Route map

All routes in the table use `POST`. The SDK skips `X-Sidecar-Token` on `GET`. Limit GET to static files, development preload and validated read-only routes `/api/avatar` and `/api/market/avatar`.

| Task | Paths relative to `/api/` |
| --- | --- |
| Read UI and delivery state | `bootstrap`, `sync/status`, `preview`, `pill/status`, `intent/consume` |
| Change selection or preferences | `binding/set`, `conversation/reanchor`, `favorites/save`, `settings/save` |
| Prepare the first turn | `draft/set`, `draft/clear`, `draft/claim` |
| Manage cards | `cards/get`, `cards/save`, `cards/delete`, `cards/backups`, `cards/restore`, `cards/export-bundle`, `avatar/upload` |
| Edit notes and memories | `pair/save`, `memory/get`, `memory/save`, `memory/history`, `memory/change`, `memory/migration-dismiss` |
| Browse or import | `market/catalog`, `market/card-detail`, `market/adopt`, `market/import-url` |
| Update the plugin | `update/status`, `update/check`, `update/apply`, `update/dismiss` |

### Concurrent edits and navigation

The visible pane polls `/api/sync/status` every 1.5 seconds. `stateRevision` tracks controller changes. Delivery has its own fingerprint. `memoryFingerprint` uses file metadata to detect external writes. Drafts stay with the original owner while the pane remains open.

| Target | Revision check | Conflict |
| --- | --- | --- |
| Card | SHA-256 of opened Markdown before save, delete, restore or avatar changes | `ERR_CARD_CHANGED` returns the latest card or `null`. Compare, copy or back up and replace. |
| Notes, facts and impressions | Text revision distinguishes a missing file from a saved blank | `ERR_NOTE_CHANGED` keeps the draft. Replacement requires the reviewed revision. |
| Journal entry | ID, date, pin, tags, conversation and body | `ERR_JOURNAL_CHANGED` protects edits, pinning and deletion. Save as a new entry. Other entries retain independent edits. |
| Automatic notes and copies | Identity, workspace and item or archive revision | Review current data before editing, forgetting or clearing. Discard late results after navigation. |
| Market preview | `previewId` covers the selected content and fields | Preview a changed source again. Recheck local edits after network reads. |

`selectCard` and `postChatAction` target the chat or its draft regardless of the last Stage scope. Ignore stale responses. Clear the preview on chat switches. Check for unsaved edits before card navigation and deep links. A date change alone marks a journal entry as edited.

### Host integration and language

- The [bridge](../sidecars/soul_studio/cdp_pill_bridge.mjs) uses short-lived loopback CDP connections. Never call `Runtime.enable` or `Page.enable` or keep a WebSocket open. Local HTTP/SSE updates the [pill](../sidecars/soul_studio/host_pill_script.mjs). Stay in standby if unavailable. Leave host files untouched.
- The pill changes only the current chat or pending selection. Project defaults and Market stay in the pane. Sync language, update alerts, dismissal and requests to open Studio. Use `resolveInstalledPluginName` and `buildSoulStudioBadgeLink` for prefixed installs.
- [Core strings](../core/i18n.mjs), `UI_I18N` and the pill support `en` (default), `zh-CN` and `ja`. The header sets the initial Market language. Match the labels in all three manuals.
- [Host detection](../core/host-compat.mjs) checks the language-server environment, nearby manifests, daemon records and `host-env.json`. The Electron version identifies another component. Starting with v1.1, new and unmarked older profiles use Inline Badge. Reading settings never rewrites old files. The next settings save records `badgeStyleVersion: 2` to preserve a subsequent explicit choice. The [badge compatibility table](BUGFIX_PREINVOCATION_METADATA_PANIC.md#current-behavior) lists overrides. On supported builds the inline message and preview share `buildBadgeViewModel` for avatars, tagline and link. The composer pill is a separate surface.
- The pane, pill and quick menu use host font variables first. Language selection changes the regional fallbacks.
- Panel Theme follows the host by default, with a solid fallback for transparent backgrounds. A fixed Dark or Light choice affects the pane only.

## Market, installation and updates

### Reading and adopting cards

1. Fetch the [catalog](https://github.com/SparkBubble/agy-soul-cards) from GitHub Pages with conditional requests, then try jsDelivr, GitHub Raw and the cache. Offline previews need cached files. Limits are 2 MiB for the index, 64 KiB for Markdown and 300 KiB for a remote avatar.
2. Filter by the UI language. With all languages enabled, prefer that language, then `zh-CN`, `en`, `ja` and the first available variant. Official cards precede community cards in every sort order. Cache `index.json`, `index.meta.json`, `cards/<slug>/<lang>.md` and avatars under `market-cache/`.
3. Import supported Markdown links or directories with `meta.json` and language variants. Verify any published digest. Review the instructions in the card separately.
4. Store source information, the remote digest, `originalSha256` for the normalized body and `originalCardSha256` for editable fields and avatar bytes. Ignore timestamps. Older receipts can check only the body.
5. Accept earlier catalog categories and card files through [the compatibility reader](../core/card-compat.mjs). Use only Coding, Creative and Assistant for current categories. Ignore retired settings when saving, applying a favorite or exporting. Existing CLI invocations can pass the retired option without changing a selection. Keep original Markdown and backup bytes intact on upgrade. Compare receipts against the on-disk header when checking for local edits.
6. If the user edited the card, offer a copy or backup before replacement. Deleting a character in Studio clears its receipt. Both card types export Markdown. Only characters offer a submission template.

### Checking for updates

The managed sidecar checks two seconds after startup, then 30 minutes after each completed check. If neither GitHub endpoint responds successfully, it retries once after a minute. The [updater](../core/updater.mjs) revalidates even a warm disk cache on schedule, sending the previous ETag when available. Ordinary checks can reuse the six-hour cache. Manual checks bypass it. Concurrent requests share one network check.

When the API fails, the updater checks the same repository’s latest release redirect on GitHub. It caches API rate-limit deadlines across restarts. Failed checks preserve the last known release. Settings shows the connection issue until the next successful check. The pane and pill share `dismissedUpdateVersion`. Installing requires a separate action.

Release discovery accepts stable versions only. It checks the latest GitHub release, validates redirect tags, and on a missing release tries tags and then the default branch manifest. Old cached preview offers lose their ETag and freshness while rate limits stay in effect. The archive must match the version found during a normal update check. A manually installed RC skips later previews and can update to the final release.

The updater reads [releases.json](../releases.json) via jsDelivr or GitHub Raw, falling back to the release body. `summarizeVersionSpan` selects up to five highlights for a single version or four across multiple versions. The pill shows the first two. The summary skips intermediate previews, including their breaking flags. A maintainer can still preview an RC summary by specifying that exact version as the target.

A marketplace can own an installation even if the plugin name has no prefix. The self-updater preserves the active plugin name but leaves an AGY Market receipt unchanged. A standalone copy can remove that receipt. See the [RC3 channel comparison](AUDIT_V1.1.0_RC3.md#两条更新路径). Users should update through the original installer.

### Replacing the runtime

1. `RUNTIME_ENTRIES` lists installed files, including manuals and license. `REQUIRED_RUNTIME_ENTRIES` is the smaller validation subset. Exclude source-only release metadata, tests, contributor guides, `docs/` and promotional material.
2. Verify the archive, staged manifest and available release digest or checksum. The updater refuses Git checkouts and symlink installs. It preserves marketplace prefixes in `plugin.json` and skill links. The standalone installer targets `agy-soul`. See [0.x upgrades](WORKFLOW.md#test-upgrades-from-0x).
3. `syncDirectoryLockSafe` replaces files in place under Windows directory locks. Mark batches with `.update-in-progress`. The updater tracks recovery and cleanup. The installer temporarily backs up the previous copy.
4. The [reload watcher](../sidecars/soul_studio/reload.mjs) skips Git checkouts. It compares paths, sizes and modification times for `plugin.json`, core, sidecar modules and manifest, and web files. It ignores documentation. After changes settle, the managed sidecar exits and restarts under `restart_policy: "always"`. A new `serverBuildId` signals reconnection. Unsaved drafts defer reload.

See the [release workflow](./WORKFLOW.md) for packaging and checks.
