# Soul Studio architecture

[User guide](../README.md) · [Development and releases](./WORKFLOW.md) · [Host observations](./SPIKE_NOTES.md)

## Follow one message

1. Saving a card writes its Markdown file. Selecting it changes a binding. The user sends the message.
2. [PreInvocation](../hooks/inject.mjs) resolves the selection and memory. It returns a full prompt, a short cue, a reset or `{}`.
3. The runtime records what the hook sent. [Delivery verification](../core/delivery.mjs) checks what reached the transcript. The preview shows what a new full prompt would contain.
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
| `runtime/<convId>.json` | That chat’s hooks | Studio and the CLI only read it. Prune older records above 200. |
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

Resolve `characterId`, `userId` and `mode` independently, in order of conversation, normalized workspace and global default.

- An omitted field inherits. A `null` card slot stays empty. A `null` mode uses the character default, then `companion`. Without a character, use `companion`.
- Warn about missing cards. Pause leaves the selection visible but inactive.
- Before the first message, Studio stores one `pendingDraft` with a token, workspace and expiry (30 minutes by default). A new user turn may claim it if there is no conversation binding, the initial step count is missing or at most one, and the runtime has no previous user turns, hash or claim. Older conversations and tool calls cannot claim it.
- The hook writes `claimedDraftToken` to its own runtime. Studio promotes only a matching token to `bindings.conversations`. The CLI honors a matching claim during this handoff. Live bindings take priority over legacy ID-only records. A previous injection cannot restore a cleared pair.

### Hook decision order

| Priority | Condition | Action |
| --- | --- | --- |
| Entry | Host identifies a subagent, inherited personas disabled, no explicit conversation binding | Return `{}`. The explicit host flag wins. Optional read-only SQLite metadata supplements it. |
| 1 | New re-anchor token, detected compaction with recovery enabled, or a previous delivery incompatible with this host | Refresh the full prompt for an active selection or clear a previously active one. |
| 2 | Configuration fingerprint changed | Inject on activation or switch. Clear on pause or removal of the last card. |
| 3 | Unchanged same-turn tool call (`invocationNum > 0`) | Return `{}` with zero disk writes. |
| 4 | Unchanged new user turn (zero or missing invocation number) | Verify delivery, retry a confirmed drop once, consider an anchor, reunion or flashback, then update the runtime. |

- **Fingerprint** — SHA-256 covers the active mode, card IDs, names, bodies, relationship and included memory digest. Exclude timestamps, counters, avatars and time cues.
- **Prompt** — XML-escape active card IDs and omit absent personas. Expand `{{char}}` and `{{user}}` with callback replacements. The English protocol requests professional technical output in Companion mode and first-person roleplay in Immersive mode.
- **Compaction** — Query SQLite for `steps.step_type = 23`. If unavailable, check the transcript for a checkpoint. A falling step count is a separate signal. Early Node 22 can run without `node:sqlite`.
- **Delivery** — A transcript check returns `found`, `missing` or `unknown`. Only a confirmed miss triggers a retry without metadata. Verification confirms presence in the transcript. It cannot establish how the model used the prompt.
- **Errors** — Both hooks reserve stdout for one JSON payload and drain the pipe before exit. Invalid input and unexpected errors return `{}` with exit code 0.

### Memory and reminders

The default budget is 3,200 characters. Shared facts and core impressions each get at most 35%. Fill the rest with whole pinned entries, then up to five recent unpinned entries. Hash only included text. Keywords or tags on new user turns can recall up to two older entries, excluding IDs already included or recalled.

`createMemoryReadScope` parses a journal once per prompt or initial pane load. Later requests and writes read the current file.

A reminder requires enabled memory, an active runtime, `terminationReason === 'NO_TOOL_CALL'` and no continuation. The default is ten completed turns. A later memory save or matching `reflectionAckAt` satisfies the reminder.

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
- Detect the host from the language-server environment, nearby executable manifests, a matching or live daemon record, then `host-env.json`. The Electron version identifies another component. Native collapsible is the default. Omit `metadata.user_markdown` on `2.37.0`–`2.40.1` (`2.37.x`–`2.40.x`) and macOS `2.36.0`. Inline badges are verified safe on `2.41.1+` and non-macOS `2.36.x`. Unknown versions retain the selected preference. See the [incident report](./BUGFIX_PREINVOCATION_METADATA_PANIC.md).

## Market, installation and updates

### Reading and adopting cards

1. Fetch the [catalog](https://github.com/SparkBubble/agy-soul-cards) from GitHub Pages with conditional requests, then try jsDelivr, GitHub Raw and the cache. Offline previews need cached files. Limits are 2 MiB for the index, 64 KiB for Markdown and 300 KiB for a remote avatar.
2. Filter by the UI language. With all languages enabled, prefer that language, then `zh-CN`, `en`, `ja` and the first available variant. Cache `index.json`, `index.meta.json`, `cards/<slug>/<lang>.md` and avatars under `market-cache/`.
3. Import supported Markdown links or directories with `meta.json` and language variants. Verify any published digest. Review the instructions in the card separately.
4. Store source information, the remote digest, `originalSha256` for the normalized body and `originalCardSha256` for editable fields and avatar bytes. Ignore timestamps. Older receipts can check only the body.
5. If the user edited the card, offer a copy or backup before replacement. Deleting a character in Studio clears its receipt. Both card types export Markdown. Only characters offer a submission template.

### Replacing the runtime

1. The [updater](../core/updater.mjs) caches GitHub checks for six hours by default. It reads [releases.json](../releases.json) via jsDelivr or GitHub Raw, falling back to the release body. `summarizeVersionSpan` covers versions after the installed version through the target, with up to four highlights. Both surfaces share `dismissedUpdateVersion`.
2. `RUNTIME_ENTRIES` lists installed files, including manuals and license. `REQUIRED_RUNTIME_ENTRIES` is the smaller validation subset. Exclude source-only release metadata, tests, contributor guides, `docs/` and promotional material.
3. Verify the archive, staged manifest and available release digest or checksum. The updater refuses Git checkouts and symlink installs. It preserves marketplace prefixes in `plugin.json` and skill links. The standalone installer targets `agy-soul`. See [0.x upgrades](../README.md#upgrade).
4. `syncDirectoryLockSafe` replaces files in place under Windows directory locks. Mark batches with `.update-in-progress`. The updater tracks recovery and cleanup. The installer temporarily backs up the previous copy.
5. The [reload watcher](../sidecars/soul_studio/reload.mjs) skips Git checkouts. It compares paths, sizes and modification times for `plugin.json`, core, sidecar modules and manifest, and web files. It ignores documentation. After changes settle, the managed sidecar exits and restarts under `restart_policy: "always"`. A new `serverBuildId` signals reconnection. Unsaved drafts defer reload.

See the [release workflow](./WORKFLOW.md) for packaging and checks.
