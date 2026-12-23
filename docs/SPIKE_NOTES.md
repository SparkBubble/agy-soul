# Antigravity host observations

These observations apply to the builds listed below. For the plugin's current behavior, see [Architecture](ARCHITECTURE.md). Use the [workflow](WORKFLOW.md) for testing and packaging.

| Date | Host | Environment |
| --- | --- | --- |
| 2026-11-29 | `hub-2.36.0` | Linux, `agy` 1.5.17, Node.js 26.13.1 |
| 2026-12-01 | `hub-2.37.0` | Electron 44.9.1, Chrome 152.0.7977.167 |
| 2026-12-20 | `hub-2.42.0` | Linux, `agy` 1.6.0, Node.js 26.15.0 (plus binary checks on `2.38.0`–`2.41.1`) |

See the [badge incident report](BUGFIX_PREINVOCATION_METADATA_PANIC.md) for the version table, failure trace and recovery procedure.

## Observations L1–L11

“Live” means observed on the tested host. “Reference” means the bundled documentation, CLI or installed examples (`agy-capsule`, `agy-wallpaper-prism` and `swarm`).

| ID | Finding | Evidence |
| --- | --- | --- |
| L1 | `invocationNum` starts at 0 on each user turn and increases after tool calls. | Live |
| L2 | `/compact` adds a checkpoint, SQLite step type 23. Step numbers keep increasing. | Live |
| L3 | The loader uses root `hooks.json` and relative command paths. | Live |
| L4 | Prompt text belongs in `injectSteps[].systemMessage.systemMessage`. Badge metadata depends on the build. | Live, inline rendering checked on 2.42.0 |
| L5 | Hooks receive the conversation ID and plugin paths. The sidecar gets separate data paths. | Live |
| L6 | A sampled child conversation had protobuf fields 5 and 8. The sampled coordinator and top-level chat had neither. | Live |
| L7 | Strict validation checks version, logo, supported fields and the prompt count. | Live |
| L8 | The skill name matches its folder. Host links use the installed plugin name. | Reference |
| L9 | Antigravity supplies `sidecar_sdk` at startup. Local tests need a separate entry path. | Reference |
| L10 | Use POST for business routes, asynchronous host handlers and a fixed iframe viewport. | Reference |
| L11 | A normal Stop has `executionNum: 0` and `terminationReason: "NO_TOOL_CALL"`. Follow-ups can repeat the previous user input. | Live |

## Hooks

### Registration

The 2.36.0 loader read `hooks.json` at the plugin root. `PreInvocation`, `PostInvocation`, `SessionStart` and `Stop` use flat handler arrays. `PreToolUse` and `PostToolUse` use `{ matcher, hooks: [...] }` groups.

<details>
<summary>Original hook registration</summary>

```json
{
  "agy-soul": {
    "PreInvocation": [
      {
        "type": "command",
        "command": "node ./hooks/inject.mjs",
        "timeout": 5
      }
    ],
    "Stop": [
      {
        "type": "command",
        "command": "node ./hooks/reflect-signal.mjs",
        "timeout": 5
      }
    ]
  }
}
```

</details>

The default handler type was `command`. Timeouts were integer seconds, 30 by default. The probe used 5. The Linux host ran `sh -c` from the resolved plugin directory. Both `${PLUGIN_ROOT}` and `$PLUGIN_ROOT` in commands triggered strict warnings.

### Input and turn counts

<details>
<summary>PreInvocation input (10 fields)</summary>

```json
{
  "artifactDirectoryPath": "~/.gemini/antigravity/brain/<convId>",
  "conversationId": "<convId>",
  "cwd": "<repo-root>",
  "hookEventName": "PreInvocation",
  "initialNumSteps": 1,
  "invocationNum": 0,
  "lastUserInput": "...",
  "modelName": "gemini-3.5-flash-lite",
  "transcriptPath": "~/.gemini/antigravity/brain/<convId>/.system_generated/logs/transcript_full.jsonl",
  "workspacePaths": ["<repo-root>"]
}
```

</details>

<details>
<summary>Stop input (13 fields)</summary>

```json
{
  "artifactDirectoryPath": "~/.gemini/antigravity/brain/<convId>",
  "continuationActive": false,
  "conversationId": "<convId>",
  "cwd": "<repo-root>",
  "error": "",
  "executionNum": 0,
  "fullyIdle": true,
  "hookEventName": "Stop",
  "lastUserInput": "...",
  "modelName": "gemini-3.5-flash-lite",
  "terminationReason": "NO_TOOL_CALL",
  "transcriptPath": "~/.gemini/antigravity/brain/<convId>/.system_generated/logs/transcript_full.jsonl",
  "workspacePaths": ["<repo-root>"]
}
```

The bundled `hooks.md` also listed `MAX_INVOCATIONS`, `MAX_FORCED_INVOCATIONS`, `MAX_TOKEN_BUDGET_EXCEEDED`, `ERROR`, `USER_CANCELED`, `TERMINAL_STEP_TYPE`, `TERMINAL_CUSTOM_HOOK` and `INJECTED_RESPONSE`.

</details>

The probe received `transcript_full.jsonl` in `transcriptPath`. It used `cwd` or the first `workspacePaths` entry for the workspace. Hook execution with the metadata check measured 1.16–6.51 ms in this run.

| Probe Event | `invocationNum` | `initialNumSteps` | `executionNum` | `terminationReason` | Hook Action |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Turn 1, Inv 0 (initial user prompt) | `0` | `1` | — | — | Injected `systemMessage` + `user_markdown` |
| Turn 1, Stop | — | — | `0` | `NO_TOOL_CALL` | `{}` |
| Turn 2, Inv 0 (before `read_file`) | **`0`** | `2` | — | — | `{}` (KV cache read: `8118 / 11436`) |
| Turn 2, Inv 1 (after `read_file`, same turn) | **`1`** | `5` | — | — | `{}` (KV cache read: `8112 / 11602`) |
| Turn 2, Stop | — | — | `0` | `NO_TOOL_CALL` | `{}` |

Treat a zero or missing invocation number as a new turn. On a same-turn tool call, first check for re-anchoring, compaction or configuration changes. Otherwise return `{}` without a runtime write. Count completed turns only on `NO_TOOL_CALL` with no continuation. For journal recall, require fresh user input and exclude previously recalled IDs.

### Paths and checkpoints

The hook environment included `ANTIGRAVITY_CONVERSATION_ID`, `PLUGIN_ROOT` and `PLUGIN_DATA`. The plugin path preserved symlinks while the working directory resolved them. Host application, server and project variables were absent. The probe derived the app data root from two directories above `artifactDirectoryPath`, then two above `PLUGIN_DATA`, then `~/.gemini/antigravity`.

At step 206, the database recorded `step_type = 23`. The transcript showed a system `CHECKPOINT` at the same index. Later steps continued from there.

1. Query the conversation database read-only with `SELECT idx FROM steps WHERE step_type = 23 ORDER BY idx DESC LIMIT 1`.
2. If SQLite is unavailable, look for the latest system checkpoint in the transcript. Use its step index or line index.
3. Compare `checkpoint:<idx>` with `runtime.lastCompactMarker`. A new checkpoint with an existing hash signals compaction. A falling step count is an independent signal.
4. Save the marker with the runtime so the same checkpoint cannot trigger twice.

The current [hook](../hooks/inject.mjs) also runs on early Node 22 builds without SQLite. Malformed input or an unexpected failure yields `{}` and exit code 0.

### Prompt delivery

<details>
<summary>Original 2.36.0 output from the badge test</summary>

```json
{
  "injectSteps": [
    {
      "systemMessage": {
        "systemMessage": "<prompt text seen by model>",
        "metadata": {
          "user_markdown": "<markdown shown inline to user; never sent to model>"
        }
      }
    }
  ]
}
```

</details>

This shape came from `hooks.md`, lines 329–335. In the original Linux test, `gemini-3.5-flash-lite` returned the expected marker `[AGY_SOUL_SPIKE_INJECT_OK]`. The test confirmed delivery. Light and dark theme rendering still needs a visual check on each target build.

### Child conversations

The top-level chat ran both hooks. The native swarm worker did not trigger either hook during the 2.36.0 test. Read-only checks of `trajectory_metadata_blob` for `id='main'` in three databases gave these results.

| Conversation | Field 5 (`parent_conversation_id`) | Field 8 (`subagent_spec`) |
| --- | --- | --- |
| Top-level | Absent | Absent |
| Coordinator | Absent | Absent |
| Worker | 36 bytes | 4,805 bytes |

The original lookup took about 0.8 ms. The worker’s field numbers were `1,2,3,4,5,6,7,8,10,17,18,25`. The host service also exposed `metadata.parentConversationId`. The hook could use local metadata independently.

<details>
<summary>Original detection pseudocode</summary>

```js
function detectSubagent(payload) {
  if (typeof payload.isSubagent === 'boolean') return payload.isSubagent; // deterministic test hook
  const dbPath = resolveConversationDbPath(payload); // <appDataDir>/conversations/<convId>.db (overrideable via AGY_SOUL_DB_DIR)
  // Open read-only DatabaseSync(dbPath, { readOnly: true, timeout: 50 }), query trajectory_metadata_blob WHERE id='main',
  // parse protobuf wire tags: return hasNonEmptyField(meta, 5) || hasNonEmptyField(meta, 8);
  // On any error / missing DB: fail-open return false.
}
```

</details>

The explicit `isSubagent` flag takes precedence. Otherwise, a nonempty field 5 or 8 indicates a child. With `applyToSubagents: false` and no explicit binding for that conversation, return `{}` without writing runtime state. Tests can set `AGY_SOUL_DB_DIR`.

## Plugin discovery and validation

On this machine, `/usr/bin/agy` offered `plugin list`, `import`, `install`, `uninstall`, `enable`, `disable`, `validate`, `link` and `help`. The probe ran before the source directory was a Git repository.

The 2.36.0 guide listed `name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts`, `author`, `homepage`, `repository` and `disabled` as supported manifest fields.

| Validation result | Observed trigger |
| --- | --- |
| Warning | Missing version, unsupported top-level field or more than three suggested prompts |
| Warning | Skill name differs from its folder, misplaced `hooks.json` or plugin-root variables in commands |
| Note | Missing logo. The tested manifest used `assets/logo.svg`. |

`agy plugin validate <dir> --strict --json` rejected warnings and errors. A note left `findings` nonempty. The complete test plugin returned `"findings": []` with one hook group, one sidecar and one skill. Agents, MCP servers and rules were all zero.

Both `agy plugin list --json` and the language server discovered a symlink at `~/.gemini/config/plugins/<name>`. Hook changes took effect on a new turn. The current [installer](../scripts/install.mjs) copies files and migrates old symlinks.

## Sidecar and pane

The following observations combine the original manifest test with reference plugin behavior.

<details>
<summary>Original sidecar manifest, before automatic restarts</summary>

```json
{
  "command": "node",
  "args": ["main.mjs"],
  "restart_policy": "on-failure",
  "display_name": "Soul Studio",
  "description": "Zero-token persona studio and soul memory journal for Antigravity.",
  "has_web_ui": true,
  "agent_permissions": {
    "allows_user_interactions": false
  },
  "ui_config": {
    "display_name": "Soul Studio",
    "views": [
      {
        "path": "/",
        "entrypoint": "SIDECAR_UI_ENTRYPOINT_AUX_PANE",
        "title": "Soul Studio"
      }
    ]
  }
}
```

</details>

The [current manifest](../sidecars/soul_studio/sidecar.json) uses `restart_policy: "always"` so a clean exit after an update can restart the sidecar. The bundled skill declares `name: soul`. Use `sidecar://<install-name>/soul_studio/` to open the pane and `customization://<install-name>` for plugin settings. Preserve marketplace prefixes.

### Startup and requests

| Input | Role |
| --- | --- |
| `ANTIGRAVITY_SIDECAR_WEB_PORT` | Host-assigned loopback port |
| `ANTIGRAVITY_SIDECAR_UI_TOKEN` | Required for managed startup and POST requests |
| `ANTIGRAVITY_EXECUTABLE_DATA_DIR` | Sidecar data directory, different from the hook’s `PLUGIN_DATA` |
| `ANTIGRAVITY_AGENTAPI_EXE` | Language server executable |
| `NODE_PATH` | Host-provided SDK lookup |

- Load `sidecar_sdk` dynamically in managed mode. Local development uses `node:http`, a `/preload.js` shim and an in-process test helper.
- Use `window.sidecar.fetch` for business requests. The SDK checks `X-Sidecar-Token` on POST. Limit GET to static content, the preload and validated read-only avatars.
- The SDK registered blocking `/_sidecar/*` handlers for sending messages, opening conversations and reading metadata. A conversation switch could block the event loop for about 20 seconds. Install `installAsyncHostRoutes(app)` just after `app.run()`. Handle closed host pipes with `installEpipeGuard()`.

### Pane layout

Load `/preload.js` in the document head. Set `html`, `body` and `#app` to 100% width and height with no margins, padding or outer scrolling. Scroll inside the pane. The reference layout avoided a collapse to about 197 px.

| Theme group | Variables on `:root` |
| --- | --- |
| Surfaces | `--background`, `--card`, `--secondary`, `--muted` |
| Text | `--foreground`, `--secondary-foreground`, `--muted-foreground`, `--placeholder`, `--code-foreground` |
| Borders and accents | `--border`, `--card-border`, `--primary`, `--primary-foreground`, `--error` |
| Type | `--font-family`, `--editor-font-family` |

Derive the theme from background luminance on load and on root style changes. Read `window.sidecar?.conversationId` with a URL fallback. Check again on focus and visibility changes. Suspend polling while hidden or at zero size. The host may retain a 0 × 0 iframe after closing the pane. The original iframe lacked `allow-downloads`, so essential exports need a clipboard or inline path.

## Antigravity 2.37.0

### Version detection

The Linux probe reported `ANTIGRAVITY_LS_VERSION=hub-2.37.0`. Older daemon records for 2.31.0 and 2.35.0 were still present. Match the server port first. When falling back to other records, check process liveness and modification time.

The host used `/opt/Antigravity/resources/bin/language_server`. Resources were packed in `app.asar`. The file `/opt/Antigravity/version` contained the Electron version. The user agent listed `Antigravity/2.37.0 Chrome/152.0.7977.167 Electron/44.9.1`.

### Delivery regression

`systemMessage.metadata.user_markdown` triggered a panic in `utils.ScrubInternalFields`. The host discarded the entire step after the hook had already recorded an active hash. The [delivery check](ARCHITECTURE.md#hook-decision-order) handles this case.

The checkpoint marker and child metadata fields remained unchanged. The injector’s `--no-warnings=ExperimentalWarning` flag only quiets the Node 22 SQLite warning.

### UI selectors

| Element | 2.37.0 observation |
| --- | --- |
| Pane entry | `SIDECAR_UI_ENTRYPOINT_AUX_PANE` at `/`. The plugin retired `/studio`. |
| More actions | `button[data-testid="titlebar-more-actions"]` inside `[data-testid="pane-titlebar-toolbar"]` in `[data-testid="aux-pane-split"]` |
| Adjacent buttons | `[data-testid="toggle-overview-panel"]`, `[data-testid="toggle-aux-sidebar"]` |
| Plugins menu | Scope lookup to the open `[role="menu"]`. Exclude `[data-testid="overview-panel"]` and `[data-testid="conversation-view"]`, which may also contain the label. |
| Composer | `.agy-composer-footer` and `[data-testid="conversation-view"][data-cascade-id]` |
| Sidecar | `iframe[data-testid="sidecar-iframe"]` |

## Antigravity 2.41.1 and 2.42.0

Binary inspection showed a map-value type check in 2.41.1. On `hub-2.42.0` with `agy` 1.6.0, the badge rendered inline and step 1 contained both `metadata.user_markdown` and the `<agy_soul>` system message. See the [build comparison](BUGFIX_PREINVOCATION_METADATA_PANIC.md#upstream-resolution) for details.

## v1.1.0 candidate verification boundaries

The [archive fixtures](../test/memory-archive.test.mjs) exercise synthetic host transcripts in temporary profiles. They check completed visible messages, step boundaries, identity changes, excluded material, late writes and local retrieval. The [runtime benchmark](benchmarks/memory-runtime.mjs) also uses synthetic data. Neither establishes which records a new host build emits, when the final line is flushed or which tools a real foreground model will run.

For the next live check, record the Antigravity and Node versions, platform, whether the pane was open, the first invocation's step count, workspace roots and the order of PreInvocation, final log flush and Stop. Test both supported transcript names, a blank chat with a preselected card and a resumed conversation. Check for host permission prompts, missing turns, source accuracy and natural responses across fresh chats. Keep private conversation text, user paths and tokens out of test records. See the [candidate checklist](WORKFLOW.md#check-the-candidate-in-the-host).
