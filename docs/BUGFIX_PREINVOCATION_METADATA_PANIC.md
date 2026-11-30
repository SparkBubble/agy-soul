# Bugfix & Improvement Note: `PreInvocation` `metadata.user_markdown` Host Panic

## 1. Environment & Metadata

- **Date**: 2026-11-30
- **Repository Commit**: `bcc363d` (`agy-soul` `v0.1.0`)
- **Host Environment**: Google Antigravity macOS (`darwin/arm64`), `language_server` `2.36.0` (`hub-2.36.0`), `agy` CLI `1.5.9`, Node.js `v22.20.0` (nvm)
- **Affected Feature**: `PreInvocation` persona injection (`hooks/inject.mjs`)

---

## 2. Observed Symptom

1. Selecting character and user cards in Soul Studio persisted cleanly to `~/.gemini/config/agy-soul/bindings.json` (both under `global` and `conversations[<id>]`).
2. Both `PreInvocation` (`hooks/inject.mjs`) and `Stop` (`hooks/reflect-signal.mjs`) executed on every turn and updated `~/.gemini/config/agy-soul/runtime/<convId>.json` (`active: true`, `hash`, `userTurnCount`, `turnsSinceReflection`).
3. Despite the hook running, **zero** `<agy_soul>` `SYSTEM_MESSAGE` steps appeared in the conversation trajectory (`transcript.jsonl`) or model context across all turns.
4. Because `emitFull()` (`hooks/inject.mjs`) persisted `runtime.hash = resolved.hash` before returning `injectSteps`, turns 2+ evaluated `resolved.hash === runtime.hash` and returned `{}` (steady state), silently latching the failed state until a manual Re-anchor (`reanchorToken` bump).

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
5. `agy-soul` defaulted `chatBadgeStyle` to `'inline_badge'` (`core/store.mjs:65`), which caused `buildHookOutput()` (`hooks/inject.mjs:382-386`) to attach `metadata: { user_markdown: badgeMarkdown }` on every full, clear, anchor, reunion, and flashback injection.

---

## 4. Verified Workaround

1. In **Soul Studio → Settings (`设置`) → Chat Badge Style (`聊天区徽章样式`)**, switch from `行内轻徽章` (`inline_badge`) to `原生折叠块` (`native_collapsible`).
2. Click **Re-anchor (`巩固灵魂`)** for any existing conversation whose `runtime/<convId>.json` already cached `hash`.
3. With `native_collapsible`, `buildHookOutput()` omits `metadata`, leaving the protobuf map empty (`Range` executes 0 iterations, avoiding the panic).
4. **Live Verification (2026-11-30)**: Confirmed that the full `<agy_soul mode="companion">` prompt (character card, user card, and temporal block) injected cleanly on the next turn.

---

## 5. Planned Fixes & Improvements for This Fork

### P0 — Default `chatBadgeStyle` to `'native_collapsible'` and guard `inline_badge`

- `core/store.mjs` (L65): Change `DEFAULT_SETTINGS.chatBadgeStyle` from `'inline_badge'` to `'native_collapsible'`.
- `hooks/inject.mjs` (L374): Change `buildHookOutput` default parameter `chatBadgeStyle = 'native_collapsible'`.
- `sidecars/soul_studio/web/index.html` (L560-L585): Recommend `native_collapsible` and add a compatibility warning on `inline_badge` explaining the Antigravity `2.36.0` `ScrubInternalFields` map-value panic.
- `sidecars/soul_studio/web/app.mjs` (L1519-L1520): Keep active button toggle aligned with the new default (`settings.chatBadgeStyle === 'inline_badge'`).
- `docs/SPIKE_NOTES.md`: Amend Lock L4 and Section 3 to record the macOS `hub-2.36.0` `ScrubInternalFields` panic.
- `test/inject.test.mjs`: Update tests that implicitly rely on `inline_badge` being default (L230-L265, L378, L403, L434, L463, L510, L570, L591, L639-L665, L779, L792, L997, L1015) to explicitly set `chatBadgeStyle: 'inline_badge'` when testing `metadata.user_markdown`, and add tests verifying default settings omit `metadata`.

### P1 — Silent-drop recovery (prevent `runtime.hash` latch when injection never landed)

- Currently `emitFull()` (`hooks/inject.mjs:608-649`) persists `runtime.hash = resolved.hash` before the host consumes stdout. If the host drops or rejects the hook output, subsequent turns match `runtime.hash` and return `{}` indefinitely.
- **Proposed improvement**: On `isNewUserTurn` when `runtime.active === true`, optionally verify (via `transcriptPath` or SQLite `steps`) that an injected `<agy_soul` system message actually exists after the expected step, with a bounded retry counter (e.g. max 1 auto-retry per hash) to prevent retry loops if the host consistently rejects the hook.

### P2 — Silence Node 22 `ExperimentalWarning: SQLite` stderr log spam

- On Node `v22.20.0`, `import { DatabaseSync } from 'node:sqlite'` emits `ExperimentalWarning: SQLite is an experimental feature` to `stderr` on every `PreInvocation` call (`command_hook_executor.go:100`).
- Verified this does **not** break stdout JSON parsing on `hub-2.36.0`, but it clutters `language_server.log` on every invocation/tool step.
- **Proposed improvement**: Test `"command": "node --no-warnings=ExperimentalWarning ./hooks/inject.mjs"` (or `--no-warnings`) in `hooks.json` and confirm `agy plugin validate . --strict --json` still passes with `findings: []`.

### P3 — Dev workflow setup (`--link` vs `--copy`)

- `~/.gemini/config/plugins/agy-soul` is currently a `--copy` install, not a symlink to `~/workspace/agy-soul`.
- When actively developing the fork, run `node scripts/install.mjs --link --force` from `~/workspace/agy-soul` so edits apply directly (toggle `agy-soul` off/on in Plugins Manager to reload the Sidecar).

---

## 6. Verification Checklist for Future Fork PRs

- [ ] `node --test` passes.
- [ ] `agy plugin validate . --strict --json` exits `0` with `"findings": []`.
- [ ] Live check in a fresh conversation confirms `<agy_soul>` injects on Turn 1 and `language_server.log` contains zero `hookcaller.go` panics.
