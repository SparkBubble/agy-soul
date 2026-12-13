# How Soul Studio works

This guide describes the v1 runtime. Start with the [user guide](../README.md) for a first chat, the [verification workflow](./WORKFLOW.md) for a change, or the [host observations](./SPIKE_NOTES.md) for version-specific evidence.

## Follow one message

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

1. Saving a card changes its file. Selecting a card changes a binding. Studio never sends the user’s message.
2. When the user sends a message, [PreInvocation](../hooks/inject.mjs) resolves the current scope and reads the relevant cards, relationship and memory. The hook decides whether to send a full prompt, a short cue, a clear message or `{}`.
3. The conversation’s runtime file records what the hook emitted. [Delivery verification](../core/delivery.mjs) separately checks what the host recorded. The prompt preview estimates what a full injection would contain. These three views can differ while a change is pending.
4. At the end of an eligible turn, [Stop](../hooks/reflect-signal.mjs) updates the reminder counter. Writing a journal entry is an explicit action in Journal or through the [chat skill](../skills/soul/SKILL.md) and [memory CLI](../scripts/memory-cli.mjs).

## Modules and files

| Concern | Start here | Contract |
| --- | --- | --- |
| Host discovery | [plugin.json](../plugin.json), [hooks.json](../hooks.json), [sidecar.json](../sidecars/soul_studio/sidecar.json) | One Aux Pane at `/`, two hooks, one `soul` skill. No Layer 0 rules or persistent MCP tools. |
| Data access | [paths](../core/paths.mjs), [atomic writes](../core/atomic-fs.mjs), [Markdown](../core/yaml-md.mjs), [store](../core/store.mjs) | Resolve one data root, validate IDs, preserve free-form Markdown, write through a same-directory temporary file. |
| Pair ownership | [pairs](../core/pairs.mjs), [memory](../core/memory.mjs) | Distinguish user facts from relationship notes, impressions and journals owned by a pair. |
| Prompt selection | [resolver](../core/resolver.mjs), [compiler](../core/compiler.mjs), [time cues](../core/temporal.mjs) | Resolve each field, prepare the English protocol, apply macros and estimate usage by section. |
| Host behavior | [compatibility](../core/host-compat.mjs), [delivery](../core/delivery.mjs) | Decide when metadata is usable and verify the last full injection. |
| Editing | [Studio controller](../sidecars/soul_studio/main.mjs), [web app](../sidecars/soul_studio/web/app.mjs), [card CLI](../scripts/card-cli.mjs) | Preserve the target and unsaved edits when another surface changes a file. |
| External content | [Market](../core/market.mjs), [updater](../core/updater.mjs), [installer](../scripts/install.mjs) | The Market imports character cards. The updater and installer replace runtime files. |

### Storage ownership

Hooks and sidecars receive different host data variables. Both use `getDataDir` in this order, with the first available value winning — `opts.dataDir`, `AGY_SOUL_DATA_DIR`, then `~/.gemini/config/agy-soul/`. This directory is separate from `~/.gemini/config/plugins/agy-soul/`. Tests use private directories for data, host databases and transcripts.

| Path under the data root | Writer | Readers and signals |
| --- | --- | --- |
| `bindings.json` | Studio or CLI | Both hooks read it. Scopes, up to 12 favorites, `pendingDraft`, `reanchorToken` and `reflectionAckAt` live here. |
| `settings.json`, `host-env.json` | Studio or CLI | Hooks read preferences and the cached host version. A read never seeds cards. |
| `runtime/<convId>.json` | The conversation’s hooks | Studio and the CLI read it. Conversation records are pruned by age when the count exceeds 200. |
| `characters/<id>.md`, `users/<id>.md`, `avatars/` | Studio or CLI | The hook uses card text. Images remain local to display and editing. The avatar limit is 2 MiB. |
| `pairs/<pairKey>.md` | Studio or CLI | Both cards must resolve for a relationship note to enter the prompt. |
| `memories/shared/<userId>.md` | Studio or CLI | User facts work across characters and with a user card alone. |
| `memories/pairs/<pairKey>/core.md` and `journal.md` | Studio or CLI | A pair owns its impressions and first-person entries. A newer memory file can satisfy a reflection reminder. |
| `backups/cards/` | Studio or CLI | Up to 20 timestamped Markdown snapshots per kind and ID. Restoring first backs up the current text and keeps the current avatar. |
| `market-receipts.json`, `market-cache/` | Studio or CLI | Catalog metadata, previews, avatar cache and adoption records. Hooks never read them. |
| `updates/` | Installer or updater | Cache, recovery journal and pending cleanup records. Hooks never read them. |

Single-writer ownership separates the hook and configuration domains. Two editors can still race. Atomic replacement keeps one file readable. It provides no multi-file transaction. Studio checks revisions to catch stale edits before writing.

### Card and pair identity

Card IDs match `^[a-z0-9][a-z0-9_-]{0,63}$` and remain fixed across renames. The first line opens the frontmatter. JSON-quote string values and preserve later `---` lines in the body. Journal headers are HTML comments carrying entry ID, date, pin, tags and conversation. See the [loadable examples](../README.md#memory) and [their tests](../test/documentation.test.mjs).

`getPairStorageKeys` evaluates every possible valid split of `<characterId>__<userId>`, independent of the installed cards. A single valid split keeps the old path. Multiple splits use `@`, which is outside the card ID alphabet.

| Character | User | Old key | Current key |
| --- | --- | --- | --- |
| `dev` | `alpha` | `dev__alpha` | `dev__alpha` |
| `dev__team` | `alpha` | `dev__team__alpha` | `dev__team@alpha` |
| `dev` | `team__alpha` | `dev__team__alpha` | `dev@team__alpha` |

A canonical relationship note wins even if blank. If it is missing, a legacy note can be read only when both IDs in its header match. Legacy impressions and journals lack reliable owner metadata. Ambiguous files stay untouched and outside memory snapshots, flashbacks, writes and reminder checks. Journal, `resolve` and `list` can show relative paths via `legacyPair` for [manual review](../README.md#legacy-pairs). Hooks never migrate files.

## Selection and injection

### Resolve a chat or blank-chat draft

Resolve `characterId`, `userId` and `mode` independently. The current conversation takes precedence over the normalized workspace, then the global default. A missing field inherits. A card slot set to `null` is empty. A mode set to `null` falls back to the character’s default, then `companion`. With no character, use `companion`. An unavailable card produces a warning. Pause keeps the selection visible and makes the effective configuration inactive.

A blank chat has no durable conversation ID yet. Studio stores a single `pendingDraft` with a token, workspace and expiry (30 minutes by default). With no explicit conversation binding, a new user turn can claim an eligible draft when the initial step count is absent or at most one and the runtime shows no previous user turns, hash or claim. Older conversations and same-turn tool calls cannot claim a fresh token.

The hook records `claimedDraftToken` only in its own runtime. Studio promotes a matching token into `bindings.conversations`. A late claim cannot consume a newer selection. The CLI honors the matching claim during this handoff. It resolves the live binding before considering a legacy ID-only runtime. An ordinary previous injection cannot revive a cleared pair.

### Hook decision order

| Priority | Condition | Action |
| --- | --- | --- |
| Entry | Host identifies a subagent, inherited personas disabled, no explicit conversation binding | Return `{}`. The explicit host flag wins. Optional read-only SQLite metadata supplements it. |
| 1 | New re-anchor token, detected compaction with recovery enabled, or a previous delivery incompatible with this host | Refresh the full prompt for an active selection or clear a previously active one. |
| 2 | Configuration fingerprint changed | Inject on activation or switch. Clear on pause or removal of the last card. |
| 3 | Unchanged same-turn tool call (`invocationNum > 0`) | Return `{}` with zero disk writes. |
| 4 | Unchanged new user turn (zero or missing invocation number) | Verify delivery, retry a confirmed drop once, consider an anchor, reunion or flashback, then update the runtime. |

- **Configuration hash.** SHA-256 covers active mode, selected IDs, names and card bodies, relationship text and the included memory digest. Volatile counters, timestamps, avatars and time cues stay outside the hash.
- **Prompt.** The English protocol carries XML-escaped card IDs in the active persona tags. Callback replacements expand `{{char}}` and `{{user}}`. Omit absent personas. Companion requests clean technical artifacts through the Artifact Purity Shield. Immersive favors first-person roleplay. Model output still needs review.
- **Compaction.** Check SQLite `steps.step_type = 23` when available. If that query cannot run, look for a transcript checkpoint. A falling step count is an independent signal. Early Node 22 can run without `node:sqlite`.
- **Delivery.** A transcript check yields `found`, `missing` or `unknown`. A missing or partial transcript can leave the result unknown. Only a confirmed missing step triggers a metadata-free retry. A verified step records delivery, never model compliance.
- **Failure behavior.** Both hooks reserve stdout for one JSON payload and let the pipe drain before exit. Invalid input and unexpected failures yield `{}` with exit code zero. Keep diagnostics off stdout.

### Memory and reminders

The default snapshot budget is 3,200 characters. Shared facts and core impressions each have a 35% ceiling. Whole pinned entries come first in the remaining space, followed by up to five recent unpinned entries. The included text determines the memory digest. On fresh user input a keyword or tag match can recall up to two older entries, excluding already loaded or recalled IDs.

`createMemoryReadScope` reuses one parsed journal for a prompt or Studio bootstrap. Each new request starts fresh. Writes read the current file. A reflection reminder is eligible only with memory enabled, an active runtime, `terminationReason === 'NO_TOOL_CALL'` and no continuation. The default interval is ten completed turns. A later memory save or a matching `reflectionAckAt` can satisfy the reminder without Studio editing runtime files.

## Studio and its optional pill

[Studio](../sidecars/soul_studio/main.mjs) imports `sidecar_sdk` dynamically. Managed startup requires `ANTIGRAVITY_SIDECAR_UI_TOKEN`. Keep `installEpipeGuard()` and install the [asynchronous host routes](../sidecars/soul_studio/host_bridge.mjs) immediately after `app.run()`. The standalone `--dev` path uses `node:http` and a development preload. Its purpose is to exercise the UI independently of host integration.

### Route map

All business calls below are `POST` under `/api/`. The host SDK skips `X-Sidecar-Token` on `GET`, so GET is limited to static content, development preload and the validated read-only avatar routes `/api/avatar` and `/api/market/avatar`.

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

The visible pane polls `/api/sync/status` every 1.5 seconds. `stateRevision` signals controller changes. A delivery fingerprint covers conversation state. A separate `memoryFingerprint` uses file metadata for shared facts, impressions and journal, allowing an open Journal to notice CLI writes. A pending draft stays in the open pane with its original owner. Save before closing it.

| Target | Compared before writing | When the file changes |
| --- | --- | --- |
| Card | SHA-256 of the Markdown opened by the editor for save, delete, restore and avatar changes | `ERR_CARD_CHANGED` returns the latest card or `null`. Compare, save a new copy or back up and replace the reviewed text. |
| Relationship, shared facts, core impressions | Text revision with distinct values for a missing file and a saved blank | `ERR_NOTE_CHANGED` keeps the draft. A replacement must match the revision the author reviewed. |
| Individual journal entry | Entry ID, date, pin, tags, conversation and body | `ERR_JOURNAL_CHANGED` protects edit, pin and delete. Save an edit as a new entry. Independent changes to other entries survive. |
| Market preview | `previewId` for content and the fields to install | Re-open the preview if the remote revision changes. Check local edits after network reads finish. |

`selectCard` and `postChatAction` target the current conversation or first-message draft even when Stage last showed another scope. Discard responses for older contexts or superseded choices. Clear a prior prompt preview on a chat switch. Card navigation and deep links check unsaved edits. Changing a journal entry’s date alone counts as an edit.

### Host integration and language

- The [bridge](../sidecars/soul_studio/cdp_pill_bridge.mjs) and [pill](../sidecars/soul_studio/host_pill_script.mjs) are optional. The bridge uses short-lived loopback CDP connections, no `Runtime.enable` or `Page.enable` and no persistent WebSocket. Local HTTP/SSE keeps the pill up to date. An unavailable host leaves the bridge in standby. Host files remain untouched.
- The pill changes only the current chat or its pending selection. Workspace defaults and Market browsing stay in the pane. The bridge also synchronizes language, update alerts, dismissal and requests to open Studio. Resolve links using `resolveInstalledPluginName` and `buildSoulStudioBadgeLink` so a prefixed install opens its own panel.
- [Core strings](../core/i18n.mjs), `UI_I18N` in the web app and the pill support `en` (default), `zh-CN` and `ja`. The header choice sets the initial Market filter and updates both surfaces. Keep all three READMEs aligned with the actual button labels.
- Host detection uses the language-server version environment variable, manifests near the agent executable, a matching or live daemon record, then cached `host-env.json`. The Electron version describes a different component. Use native collapsible badges by default. Suppress `metadata.user_markdown` for 2.37.0 and macOS 2.36.0. An unknown version leaves the explicit badge preference eligible. See the [incident record](./BUGFIX_PREINVOCATION_METADATA_PANIC.md).

## Market, installation and updates

### Reading and adopting cards

The default [catalog](https://github.com/SparkBubble/agy-soul-cards) is static. Try GitHub Pages with conditional requests, then jsDelivr, GitHub Raw and the cached catalog. Offline preview depends on previously cached files. Index, Markdown and avatar limits are 2 MiB, 64 KiB and 300 KiB. Verify a published digest when available. Review the prompt before using it. A digest can identify a matching download but cannot judge the instructions in a card.

The default filter uses the current UI language. With all languages enabled, prefer that language, then `zh-CN`, `en`, `ja` and the first available variant. `market-cache/` contains `index.json`, `index.meta.json`, `cards/<slug>/<lang>.md` and avatar files. The dialog can import supported Markdown links and directories with `meta.json` plus language variants.

Receipts preserve source information, a remote digest, a normalized body digest (`originalSha256`) and an installed fingerprint (`originalCardSha256`) covering editable card fields and avatar bytes. Timestamps stay out of the comparison. Older receipts can detect only body edits. Modified local cards offer copy or backup and overwrite. A Studio deletion also clears the character receipt. Either card kind can export Markdown. Only characters offer a submission template.

### Replacing the runtime

1. [The updater](../core/updater.mjs) checks GitHub releases and caches check results for six hours by default. For an available upgrade it reads [releases.json](../releases.json) via jsDelivr or GitHub Raw with release-body fallback. `summarizeVersionSpan` covers versions newer than the installed version through the target inclusive, with up to four headline items. `dismissedUpdateVersion` applies to both surfaces.
2. The installer and updater share `RUNTIME_ENTRIES`. The release includes the three READMEs and license as well as the executable files. `REQUIRED_RUNTIME_ENTRIES` is a smaller validation subset. Source-only release metadata, tests, contributor instructions, docs and promotional material stay out of the package.
3. The updater checks the archive, staged manifest and release digest or companion checksum when available. It refuses Git checkouts and symlink installs. It preserves a marketplace prefix in `plugin.json` and adjusts skill links. The standalone installer always targets `agy-soul`. See [0.x upgrade precautions](../README.md#upgrade).
4. `syncDirectoryLockSafe` updates files in place for Windows directory locks. Replacement batches use `.update-in-progress`. The updater records recovery state and tracks retired files for cleanup. The installer takes a temporary backup before replacing an existing copy.
5. The [reload watcher](../sidecars/soul_studio/reload.mjs) is disabled in Git checkouts. It watches `plugin.json`, core modules, sidecar modules and manifest, and the web UI by path, size and modification time. Documentation-only changes are outside the watch list. After changes settle, the managed sidecar exits under `restart_policy: "always"`. A fresh `serverBuildId` tells the pane to reconnect. Dirty drafts defer reload. Save and toggle the plugin if an older sidecar fails to refresh.

See the [release workflow](./WORKFLOW.md) for the test matrix, clean packaging commands and manual checks.
