# When a persona is selected but never reaches the conversation

On the affected hosts, the hook completed and saved its state, yet Antigravity dropped the injected step. A saved binding or a successful hook exit alone cannot confirm delivery. The current implementation checks the transcript separately.

**For users.** In Soul Studio, select **Settings → Native Collapsible**, return to **Stage**, choose **Re-anchor** and send a message. Inspect the delivery status in the preview. See [troubleshooting](../README.md#help) before reporting a persistent problem. Keep private prompts and conversation IDs out of reports.

## 1. Original report

- Reported 2026-11-30, amended 2026-12-02 after the v0.2.2 sync.
- Plugin baseline `bcc363d` (v0.1.0), synced with `02a996e` (v0.2.2).
- Google Antigravity on macOS arm64, language server `hub-2.36.0`, `agy` CLI 1.5.9 and Node.js 22.20.0.
- See also the [2.37.0 observations](./SPIKE_NOTES.md) and [current delivery logic](../core/delivery.mjs).

## 2. Observed Symptom

1. Selecting character and user cards in Soul Studio persisted cleanly to `~/.gemini/config/agy-soul/bindings.json` (both under `global` and `conversations[<id>]`).
2. Both `PreInvocation` (`hooks/inject.mjs`) and `Stop` (`hooks/reflect-signal.mjs`) executed on every turn and updated `~/.gemini/config/agy-soul/runtime/<convId>.json` (`active: true`, `hash`, `userTurnCount`, `turnsSinceReflection`).
3. Despite the hook running, **zero** `<agy_soul>` `SYSTEM_MESSAGE` steps appeared in the conversation trajectory (`transcript.jsonl`) or model context across all turns.
4. Because `emitFull()` persisted `runtime.hash = resolved.hash` before returning `injectSteps`, turns 2+ evaluated `resolved.hash === runtime.hash` and returned `{}` (steady state), silently latching the failed state until a manual Re-anchor (`reanchorToken` bump).

---

## 3. What the host log showed

Excerpt from the original macOS `language_server.log`, lines 734–806.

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

### Interpretation

The stack trace places the failure in `ScrubInternalFields` while the host walks a protobuf map. The hook’s `systemMessage.metadata` field carries string values. The trace is consistent with treating one of these values as a message. The host recovered the panic by dropping the hook result. Omitting the metadata allowed the same persona text to reach the transcript.

## 4. Current compatibility behavior

| Host | Metadata decision |
| --- | --- |
| 2.36.0 on macOS | Omit metadata, even for an existing inline preference. |
| 2.37.0 on all platforms | Omit metadata. A session previously using metadata can refresh with a plain prompt. |
| Other 2.36.x builds | Allow the inline preference. Native collapsible remains the default. |
| Unknown or unverified version | Leave the configured preference in place. Delivery verification still applies. |

[Host compatibility](../core/host-compat.mjs) classifies the host. [PreInvocation](../hooks/inject.mjs) records the step, delivery mode, verification flag and retry count in the conversation’s runtime. The hook can recover on a later user turn.

- `found` records a successful delivery and stops further checks for that full prompt.
- `unknown` leaves verification pending, for example when the transcript is unavailable or the relevant step is outside the window.
- `missing` allows one automatic retry with `reason="retry"` and no metadata. If it still fails, inspect the badge setting and use the manual action above.

[hooks.json](../hooks.json) also suppresses Node’s experimental SQLite warning for the injector. That log setting is independent of the metadata fix.

## 5. Regression checks

Use the [isolated test environment](./WORKFLOW.md#verify-a-change) and run `node --test test/store.test.mjs test/inject.test.mjs test/delivery.test.mjs`. Check both platform branches, legacy session recovery, a missing transcript, a confirmed drop and the one-retry limit. An unchanged same-turn tool call should still return `{}` without writing files.
