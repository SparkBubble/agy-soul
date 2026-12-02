# Bugfix & Improvement Note: `PreInvocation` `metadata.user_markdown` Host Panic

## 1. Environment & Metadata

- **Date**: 2026-11-30 (amended 2026-12-02 after upstream `v0.2.1` sync)
- **Baseline Commit**: `bcc363d` (`agy-soul` `v0.1.0`) → synced with `5f20aa6` (`v0.2.1+`)
- **Host Environment**: Google Antigravity macOS (`darwin/arm64`), `language_server` `2.36.0` (`hub-2.36.0`), `agy` CLI `1.5.9`, Node.js `v22.20.0` (nvm)
- **Affected Feature**: `PreInvocation` persona injection (`hooks/inject.mjs`)

---

## 2. Observed Symptom

1. Selecting character and user cards in Soul Studio persisted cleanly to `~/.gemini/config/agy-soul/bindings.json` (both under `global` and `conversations[<id>]`).
2. Both `PreInvocation` (`hooks/inject.mjs`) and `Stop` (`hooks/reflect-signal.mjs`) executed on every turn and updated `~/.gemini/config/agy-soul/runtime/<convId>.json` (`active: true`, `hash`, `userTurnCount`, `turnsSinceReflection`).
3. Despite the hook running, **zero** `<agy_soul>` `SYSTEM_MESSAGE` steps appeared in the conversation trajectory (`transcript.jsonl`) or model context across all turns.
4. Because `emitFull()` persisted `runtime.hash = resolved.hash` before returning `injectSteps`, turns 2+ evaluated `resolved.hash === runtime.hash` and returned `{}` (steady state), silently latching the failed state until a manual Re-anchor (`reanchorToken` bump).

---

## 3. Root Cause (Verified from `language_server.log`)

Excerpt from `/Users/sean/Library/Logs/Antigravity/language_server.log` (lines 734–806):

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

### Mechanism

1. After unmarshaling `PreInvocation`'s JSON output, Antigravity's `language_server` runs `utils.ScrubInternalFields` (`proto_utils.go:17`).
2. In `scrubMessage` (`proto_utils.go:33-34`), when iterating a protobuf `map` field via `(*mapReflect).Range`, it calls `protoreflect.Value.Message()` on the map value without checking whether the value kind is `MessageKind`.
3. `injectSteps[].systemMessage.metadata` is `map<string, string>`. Whenever `metadata` is non-empty (e.g. `{"user_markdown": "..."}`), `Value.Message()` panics with `type mismatch: cannot convert string to message`.
4. `hookcaller.go` recovers the panic and drops the entire `PreInvocation` hook output.

---

## 4. Fixes Implemented

1. **Default & Compatibility Shield (`core/host-compat.mjs`, `core/store.mjs`)**:
   - Upstream `v0.2.0` switched default `chatBadgeStyle` to `'native_collapsible'` and shielded `2.37.0`.
   - This PR extends `isMetadataUserMarkdownSafe(version, { platform })` to also shield `2.36.0` on macOS (`darwin`), where `hub-2.36.0` exhibits the exact `ScrubInternalFields` panic, while preserving `inline_badge` on non-darwin `2.36.x`.
2. **Transcript-Verified Silent-Drop Recovery (`core/delivery.mjs`, `hooks/inject.mjs`)**:
   - Tracks `lastFullInjectStep`, `lastFullInjectVerified`, and `dropRetryCount` in `runtime/<convId>.json`.
   - On subsequent turns before verification succeeds, inspects `transcriptPath` via `verifyFullInjectionInTranscript`; if confirmed `'missing'`, triggers a single bounded auto-retry (`reason = 'retry'`) with `forceSafeBadge: true` (`metadata` omitted).
3. **Zero-Noise SQLite Hook Invocation (`hooks.json`)**:
   - Invokes `node --no-warnings=ExperimentalWarning ./hooks/inject.mjs` so Node 22 `node:sqlite` does not spam `ExperimentalWarning` to `stderr` on every turn/tool call.
