# Antigravity drops a persona prompt when badge metadata is present

**Affected hosts** — Antigravity App `2.36.0` on macOS and `2.37.0`–`2.40.1` (`2.37.0`, `2.38.0`, `2.39.0`, `2.40.0`, `2.40.1`) on all platforms. The hook can finish successfully even when the host discards its output.

**Fixed in** — Antigravity App `2.41.1+` (released 2026-12-15; no `2.41.0` build was published) and Antigravity CLI `1.5.29+` (released 2026-12-11).

## Check delivery

1. On affected hosts (`macOS 2.36.0` or `2.37.0`–`2.40.1`), upgrade Antigravity to `2.41.1+` or choose **Settings → Native Collapsible** in Soul Studio.
2. On **Stage**, click **Re-anchor** and send a message.
3. Check the delivery status in the prompt preview. If it remains unverified, see [troubleshooting](../README.md#help). Remove private prompts and conversation IDs from reports.

## Current behavior

[Host detection](../core/host-compat.mjs) chooses the message format. The table describes the plugin's rules. The [test record](#upstream-resolution) lists builds checked directly.

| Host | Treatment of `metadata.user_markdown` |
| --- | --- |
| macOS `2.36.0` | Omit metadata even if the user selected inline badges. |
| All `2.37.x`–`2.40.x` builds | Omit metadata. Refresh affected sessions with a plain prompt. |
| `2.41.1+`, all platforms | Use inline badges by default starting in v1.1.0. |
| Other `2.36.x` builds (non-macOS `2.36.0`, `2.36.1+`) | Use inline badges by default starting in v1.1.0. |
| Unknown or unverified version (e.g. `< 2.36.0`, unpublished `2.41.0`) | Keep the configured preference. |

[PreInvocation](../hooks/inject.mjs) records the step, delivery mode, verification flag and retry count in `runtime/<convId>.json`. On a later user turn, [delivery verification](../core/delivery.mjs) checks the transcript.

- `found` confirms delivery and stops checks for that prompt.
- `unknown` keeps the check pending. If the user switches from an unconfirmed inline delivery to Native Collapsible, the next user turn can retry once without metadata. A verified prompt is never retried for this switch.
- `missing` allows one retry without metadata, with `reason="retry"`.

The retry limit is shared. Short reminders leave the delivery mode of the last full prompt intact. An error rendering the badge falls back to the same prompt without metadata.

### Separate Windows 2.42 report

A Windows user running Soul Studio 1.0.3 reported **Pending** after sending with Inline Badge and successful injection with Native Collapsible. The Linux 2.42.0 check below only established delivery on that installation. The Windows report does not establish a recurrence of the earlier panic.

- **Pending** means the selected cards have no matching active runtime record, the fingerprint changed or re-anchoring is outstanding. Check the status tooltip. An entry written before the host receives the badge normally survives a dropped step.
- Replaying 1.0.3 with a nested Windows working directory or a host setup step before the first input reproduced a missed draft in both formats. The candidate covers these cases in [hook tests](../test/inject.test.mjs). These fixtures cannot establish native host behavior.
- For a host comparison, use the same non-sensitive card in an existing chat. Re-anchor before each format, send a message and compare the delivery status and its tooltip. Test blank-chat selection separately. Record only the versions, format and statuses.

A separate 2.43 report involved a plugin installed mid-conversation. The original chat stayed pending after re-anchoring. A new chat responded in character while the pane still showed Pending. Check the two chats separately. A matching receipt and a transcript entry establish delivery more reliably than the tone of the reply. [Pane tests](../test/studio-api.test.mjs) cover an old pane reading a file as a hook replaces it. This race can leave the status stale even when the prompt arrived. It does not establish whether the original chat ever invoked the hook.

The SQLite warning setting in [hooks.json](../hooks.json) only affects logging.

## Upstream resolution

Antigravity CLI `1.5.29` (2026-12-11) recorded the upstream fix in the official changelog (`PreInvocation` hooks returning string map metadata such as `systemMessage.metadata.user_markdown` no longer panic during response processing). Binary inspection of the published Linux `language_server` builds confirms how the fix reached the desktop app:

| Release | Date | `utils.scrubMessage` `MapValue().Kind()` guard | Inline badge status |
| --- | --- | --- | --- |
| App `2.37.0` | 2026-11-30 | Missing (live panic confirmed) | Affected |
| App `2.38.0` | 2026-12-03 | Missing | Affected |
| App `2.39.0` | 2026-12-08 | Missing | Affected |
| App `2.40.0` | 2026-12-11 | Missing (branch cut before fix merged) | Affected |
| App `2.40.1` | 2026-12-14 | Missing (disk I/O hotfix on `2.40.0`) | Affected |
| App `2.41.1` | 2026-12-15 | Present (`fd.MapValue().Kind() == MessageKind`) | Fixed |
| App `2.42.0` | 2026-12-17 | Present (verified live end-to-end) | Fixed |

In `2.41.1+`, `utils.scrubMessage` checks `fd.MapValue().Kind() == protoreflect.MessageKind` before calling `Value.Map().Range(...)` and `Value.Message()`, so `map<string, string>` fields like `systemMessage.metadata` are skipped cleanly instead of panicking. Live verification on `hub-2.42.0` (`agy` `1.6.0`) confirmed `metadata.user_markdown` renders inline, persists in step 1 alongside the full `<agy_soul>` system prompt, and emits no `ScrubInternalFields` errors in `language_server.log`.

## Original report

Reported on 2026-11-30 against v0.1.0 (`bcc363d`). Updated on 2026-12-02 after syncing v0.2.2 (`02a996e`) and on 2026-12-20 after verifying the upstream fix boundary across `2.37.0`–`2.42.0`. The original system ran macOS arm64, `hub-2.36.0`, `agy` 1.5.9 and Node.js 22.20.0. See also the [host observations](./SPIKE_NOTES.md).

Card selections persisted in `bindings.json`. Both hooks updated the runtime each turn, yet `transcript.jsonl` contained no `<agy_soul>` system message. The old `emitFull()` stored `resolved.hash` before returning `injectSteps`. Later turns saw the same hash and returned `{}` until a manual re-anchor.

The host log showed a panic in `ScrubInternalFields` while reading a protobuf map. The trace suggests the host treated a string in `systemMessage.metadata` as a message. Antigravity dropped the hook result. Omitting metadata let the same prompt reach the transcript.

<details>
<summary>Original macOS language_server.log, lines 734–806 (excerpt)</summary>

```text
E1130 10:48:18.513753 17942 hookcaller.go:56] hook "jsonhook__agy-soul_PreInvocation_0_0" panicked: type mismatch: cannot convert string to message
  protoreflect.Value.Message (third_party/golang/protobuf/v2/reflect/protoreflect/value_union.go:346)
  utils.scrubMessage.1.1     (third_party/jetski/cortex/utils/proto_utils.go:34)
  (*mapReflect).Range        (third_party/golang/protobuf/v2/internal/impl/convert_map.go:108)
  utils.scrubMessage.1       (third_party/jetski/cortex/utils/proto_utils.go:33)
  utils.ScrubInternalFields  (third_party/jetski/cortex/utils/proto_utils.go:17)
  hookcaller.callHookAs      (third_party/jetski/cortex/customization/hooks/hookcaller/hookcaller.go:81)
  hookcaller.CallPreInvocationHook (hookcaller.go:136)
E1130 10:48:18.513784 17942 provider.go:34] pre-invocation hook "jsonhook__agy-soul_PreInvocation_0_0" failed: hook jsonhook__agy-soul_PreInvocation_0_0 panicked: type mismatch: cannot convert string to message
```

</details>

## Regression checks

In the [isolated test environment](./WORKFLOW.md#verify-a-change), run `node --test test/store.test.mjs test/inject.test.mjs test/delivery.test.mjs test/studio-api.test.mjs`. Cover the affected and fixed ranges, unknown versions, legacy sessions, missing transcripts, confirmed drops and the one-retry limit. An unchanged same-turn tool call must return `{}` without writing files.
