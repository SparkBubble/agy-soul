# Soul Studio architecture

[Documentation index](README.md) · [User guide](../README.md) · [Development and releases](WORKFLOW.md)

This guide describes the v1.0.3 runtime. The [v1.1.0 design](PLAN_V1.1.0.md) is a proposal.

## Follow one message

1. Saving a card writes its Markdown file. Selecting it changes a binding. The user sends the message.
2. [PreInvocation](../hooks/inject.mjs) resolves the selection and memory. It returns a full prompt, a short cue, a reset or `{}`.
3. The runtime records the hook's decision. [Delivery verification](../core/delivery.mjs) looks for the full prompt's opening tag in a system message at or after the expected step. The preview builds a new prompt from the current selection.
4. [Stop](../hooks/reflect-signal.mjs) counts completed turns for reminders. Entries are written through Journal or the [skill](../skills/soul/SKILL.md) and [memory CLI](../scripts/memory-cli.mjs).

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
| `runtime/<convId>.json` | That chat’s hooks | Injection hash, delivery state, last user input, counters and recalled IDs. Studio and the CLI only read it. Prune older records above 200 by default. |
| `characters/<id>.md`, `users/<id>.md`, `avatars/` | Studio or CLI | Hooks use card text. Avatars are for display, up to 2 MiB. |
| `pairs/<pairKey>.md` | Studio or CLI | Relationship note. Both cards must resolve. |
| `memories/shared/<userId>.md` | Studio or CLI | Facts follow the user card, even without a character. |
| `memories/pairs/<pairKey>/core.md` and `journal.md` | Studio or CLI | Impressions and journal entries for one pair. |
| `backups/cards/` | Studio or CLI | Up to 20 Markdown snapshots per kind and ID. Restore backs up the current text and keeps the avatar. |
| `market-receipts.json`, `market-cache/` | Studio or CLI | Adoption records, catalog, previews and avatars. Hooks never read these. |
| `updates/` | Installer or updater | Cache, recovery journal and cleanup records. Hooks never read these. |

Each atomic write replaces one file through a temporary file in the same directory. There is no multi-file transaction. Studio checks revisions before replacing edited text.

### Card and pair identity

Card IDs match `^[a-z0-9][a-z0-9_-]{0,63}$` and stay fixed when the display name changes. Start frontmatter on line one. JSON-quote strings and preserve `---` in the body. Journal headers store the entry ID, date, pin, tags and conversation in HTML comments. See the [examples](../README.md#memory) and [tests](../test/documentation.test.mjs).

`getPairStorageKeys` counts valid splits of `<characterId>__<userId>` regardless of which cards exist. A single valid split keeps the old path. Multiple valid splits require `@`, which cannot occur in a card ID.

| Character | User | Old key | Current key |
| --- | --- | --- | --- |
| `dev` | `alpha` | `dev__alpha` | `dev__alpha` |
| `dev__team` | `alpha` | `dev__team__alpha` | `dev__team@alpha` |
| `dev` | `team__alpha` | `dev__team__alpha` | `dev@team__alpha` |

The current relationship note takes precedence even when blank. If absent, use an old note only when both header IDs match. Ambiguous old journals and impressions lack reliable IDs. Exclude them from prompts, recalls, writes and reminder checks. Journal, `resolve` and `list` expose paths through `legacyPair` for [manual review](../README.md#legacy-pairs). Hooks never move files.

## Selection and injection

### Resolve a chat or blank-chat draft

Resolve `characterId` and `userId` independently, in order of conversation, normalized workspace and global default.

- An omitted field inherits. A `null` card slot stays empty. Legacy `mode` fields are inert. A mode-only draft cannot claim a chat. A conversation with only a legacy mode still inherits cards, accepts a valid draft and respects the subagent guard.
- Warn about missing cards. Pause leaves the selection visible but inactive.
- Before the first message, Studio stores one `pendingDraft` with a token, workspace and expiry (30 minutes by default). For a workspace draft, require a known matching workspace. `resolveHookWorkspacePath` maps a nested working directory to the closest enclosing root declared by the host. If a later invocation omits the roots, reuse the previous workspace while still inside it. A draft cannot supply its own workspace evidence.
- PreInvocation can use the draft on the first user invocation, before Studio sees the new ID. Exclude subagents, tool calls, existing bindings and previous runtime activity. Check for conflicting host history, including SQLite step indexes when available. A count of zero or one can identify a fresh chat. For larger or missing counts, require a complete local transcript with a single matching user input and only system setup alongside it. Read at most 256 KiB from the conversation's own log for this check. An old chat can lack a runtime file.
- The hook writes `claimedDraftToken` to its own runtime. The pill waits for that token when a blank chat gains an ID. Studio promotes the matching selection to `bindings.conversations` on claim or refresh. The CLI honors a matching claim during this handoff. Live bindings take priority over legacy ID-only records. A previous injection cannot restore a cleared pair.

### Hook decision order

| Priority | Condition | Action |
| --- | --- | --- |
| Entry | Host identifies a subagent, inherited personas disabled, no explicit conversation binding | Return `{}`. The explicit host flag wins. Optional read-only SQLite metadata supplements it. |
| 1 | New re-anchor token, detected compaction with recovery enabled, or a previous delivery incompatible with this host | Refresh the full prompt for an active selection or clear a previously active one. |
| 2 | Configuration fingerprint changed | Inject on activation or switch. Clear on pause or removal of the last card. |
| 3 | Unchanged same-turn tool call (`invocationNum > 0`) | Return `{}` with zero disk writes. |
| 4 | Unchanged new user turn (zero or missing invocation number) | Verify delivery, retry a confirmed drop once, consider an anchor, reunion or flashback, then update the runtime. |

- **Fingerprint** — SHA-256 covers the protocol version, card IDs, names, bodies, relationship and included memory digest. A change to the selected memory alone can trigger a full `switch` prompt, including after a tool call. Version 2 refreshes existing active chats once. Exclude legacy modes, timestamps, counters, avatars and time cues.
- **Prompt** — XML-escape active card IDs and omit absent personas. Expand `{{char}}` and `{{user}}` with callback replacements. Use one protocol for natural first-person conversation and ongoing scenes. Let the user control their actions, leave roleplay or request a professional tone. With only a user card, adapt to their preferences as an assistant. Apply the Artifact Purity Shield to technical work by default. Preserve the requested voice in creative work and the character's voice in journal entries. Anchors and badges ignore old modes.
- **Compaction** — Query SQLite for `steps.step_type = 23`. If unavailable, check the transcript for a checkpoint. A falling step count is a separate signal. Early Node 22 can run without `node:sqlite`.
- **Delivery** — A transcript check returns `found`, `missing` or `unknown`. Only a confirmed miss triggers a retry without metadata. The check cannot verify individual diary entries, flashbacks or how the model responded.
- **Errors** — Both hooks reserve stdout for one JSON payload and drain the pipe before exit. Invalid input and unexpected errors return `{}` with exit code 0.

### Memory and reminders

The user card owns shared facts. A resolved pair owns core impressions and a journal across chats and workspaces. A character alone has no journal. Browsing another pair in Journal leaves the chat binding unchanged.

| Path | When it runs | Result |
| --- | --- | --- |
| [Snapshot](../core/memory.mjs) | Resolving an active selection with memory enabled | Default budget of 3,200 JS string units before macro expansion. Shared facts and core each get up to 35% including headings. Take whole pinned entries, then up to five recent unpinned entries. Stop at the first entry that does not fit. Only included text affects the digest. |
| [Flashback](../hooks/inject.mjs) | A later user turn with unchanged configuration and different input, if enabled | One matching tag or two keywords qualify. Exclude IDs in the snapshot or already recalled. Return at most two excerpts from the start of the entries. A full injection, including the first turn or compaction recovery, skips this search. |
| [Reminder](../hooks/reflect-signal.mjs) | Active runtime, memory enabled, `NO_TOOL_CALL`, no continuation | Mark a reminder pending after ten completed turns by default. A later memory save or matching `reflectionAckAt` can clear it. The reminder never invokes a model or saves a diary entry. |

`createMemoryReadScope` parses a journal once per prompt or initial pane load. Later requests and writes read the current file. The plugin has no independent conversation archive. Disabling memory stops snapshot and flashback injection. Card text, relationship notes and the hook's last-input tracking remain separate.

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
| Edit notes and memories | `pair/save`, `memory/get`, `memory/save` |
| Browse or import | `market/catalog`, `market/card-detail`, `market/adopt`, `market/import-url` |
| Update the plugin | `update/status`, `update/check`, `update/apply`, `update/dismiss` |

### Concurrent edits and navigation

The visible pane polls `/api/sync/status` every 1.5 seconds. `stateRevision` tracks controller changes. Delivery has its own fingerprint. `memoryFingerprint` uses file metadata to detect external writes. Drafts stay with the original owner while the pane remains open.

| Target | Revision check | Conflict |
| --- | --- | --- |
| Card | SHA-256 of opened Markdown before save, delete, restore or avatar changes | `ERR_CARD_CHANGED` returns the latest card or `null`. Compare, copy or back up and replace. |
| Notes, facts and impressions | Text revision distinguishes a missing file from a saved blank | `ERR_NOTE_CHANGED` keeps the draft. Replacement requires the reviewed revision. |
| Journal entry | ID, date, pin, tags, conversation and body | `ERR_JOURNAL_CHANGED` protects edits, pinning and deletion. Save as a new entry. Other entries retain independent edits. |
| Market preview | `previewId` covers the selected content and fields | Preview a changed source again. Recheck local edits after network reads. |

`selectCard` and `postChatAction` target the chat or its draft regardless of the last Stage scope. Ignore stale responses. Clear the preview on chat switches. Check for unsaved edits before card navigation and deep links. A date change alone marks a journal entry as edited.

### Host integration and language

- The [bridge](../sidecars/soul_studio/cdp_pill_bridge.mjs) uses short-lived loopback CDP connections. Never call `Runtime.enable` or `Page.enable` or keep a WebSocket open. Local HTTP/SSE updates the [pill](../sidecars/soul_studio/host_pill_script.mjs). Stay in standby if unavailable. Leave host files untouched.
- The pill changes only the current chat or pending selection. Project defaults and Market stay in the pane. Sync language, update alerts, dismissal and requests to open Studio. Use `resolveInstalledPluginName` and `buildSoulStudioBadgeLink` for prefixed installs.
- [Core strings](../core/i18n.mjs), `UI_I18N` and the pill support `en` (default), `zh-CN` and `ja`. The header sets the initial Market language. Match the labels in all three manuals.
- [Host detection](../core/host-compat.mjs) checks the language-server environment, nearby manifests, daemon records and `host-env.json`. The Electron version identifies another component. Native collapsible is the default. The [badge compatibility table](BUGFIX_PREINVOCATION_METADATA_PANIC.md#current-behavior) lists overrides. On supported builds the inline message and preview share `buildBadgeViewModel` for avatars, tagline and link. The composer pill is a separate surface.
- Panel Theme follows the host by default, with a solid fallback for transparent backgrounds. A fixed Dark or Light choice affects the pane only.

## Market, installation and updates

### Reading and adopting cards

1. Fetch the [catalog](https://github.com/SparkBubble/agy-soul-cards) from GitHub Pages with conditional requests, then try jsDelivr, GitHub Raw and the cache. Offline previews need cached files. Limits are 2 MiB for the index, 64 KiB for Markdown and 300 KiB for a remote avatar.
2. Filter by the UI language. With all languages enabled, prefer that language, then `zh-CN`, `en`, `ja` and the first available variant. Official cards precede community cards in every sort order. Cache `index.json`, `index.meta.json`, `cards/<slug>/<lang>.md` and avatars under `market-cache/`.
3. Import supported Markdown links or directories with `meta.json` and language variants. Verify any published digest. Review the instructions in the card separately.
4. Store source information, the remote digest, `originalSha256` for the normalized body and `originalCardSha256` for editable fields and avatar bytes. Ignore timestamps. Older receipts can check only the body.
5. Retain `defaultMode` for the submission format, category inference and receipt comparison. New cards default to `companion` in this metadata. Adoption and favorites apply card slots only. The card CLI still reads and writes legacy mode fields with a deprecation warning on `--mode`. No migration rewrites old files or combines favorites.
6. If the user edited the card, offer a copy or backup before replacement. Deleting a character in Studio clears its receipt. Both card types export Markdown. Only characters offer a submission template.

### Checking for updates

The managed sidecar checks two seconds after startup, then 30 minutes after each completed check. If neither GitHub endpoint responds successfully, it retries once after a minute. The [updater](../core/updater.mjs) revalidates even a warm disk cache on schedule, sending the previous ETag when available. Ordinary checks can reuse the six-hour cache. Manual checks bypass it. Concurrent requests share one network check.

When the API fails, the updater checks the same repository’s latest release redirect on GitHub. It caches API rate-limit deadlines across restarts. Failed checks preserve the last known release. Settings shows the connection issue until the next successful check. The pane and pill share `dismissedUpdateVersion`. Installing requires a separate action.

The updater reads [releases.json](../releases.json) via jsDelivr or GitHub Raw, falling back to the release body. `summarizeVersionSpan` selects up to four highlights across missed versions.

### Replacing the runtime

1. `RUNTIME_ENTRIES` lists installed files, including manuals and license. `REQUIRED_RUNTIME_ENTRIES` is the smaller validation subset. Exclude source-only release metadata, tests, contributor guides, `docs/` and promotional material.
2. Verify the archive, staged manifest and available release digest or checksum. The updater refuses Git checkouts and symlink installs. It preserves marketplace prefixes in `plugin.json` and skill links. The standalone installer targets `agy-soul`. See [0.x upgrades](WORKFLOW.md#test-upgrades-from-0x).
3. `syncDirectoryLockSafe` replaces files in place under Windows directory locks. Mark batches with `.update-in-progress`. The updater tracks recovery and cleanup. The installer temporarily backs up the previous copy.
4. The [reload watcher](../sidecars/soul_studio/reload.mjs) skips Git checkouts. It compares paths, sizes and modification times for `plugin.json`, core, sidecar modules and manifest, and web files. It ignores documentation. After changes settle, the managed sidecar exits and restarts under `restart_policy: "always"`. A new `serverBuildId` signals reconnection. Unsaved drafts defer reload.

See the [release workflow](./WORKFLOW.md) for packaging and checks.
