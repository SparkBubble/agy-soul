# Soul Studio documentation

For installation and everyday use, choose [English](../README.md), [简体中文](../README.zh-CN.md) or [日本語](../README.ja.md).

## Current behavior

| Task | Start here |
| --- | --- |
| Trace a chat from card selection to prompt delivery | [Architecture](ARCHITECTURE.md#selection-and-injection) |
| Check which memories follow a user or a pair | [Storage ownership](ARCHITECTURE.md#storage-ownership) and [memory selection](ARCHITECTURE.md#memory-and-reminders) |
| Test a change or prepare a release | [Contributor rules](../AGENTS.md) and [workflow](WORKFLOW.md) |
| Diagnose a missing prompt or badge | [Delivery incident](BUGFIX_PREINVOCATION_METADATA_PANIC.md) and [host observations by build](SPIKE_NOTES.md) |
| Check what shipped | [Changelog](../CHANGELOG.md) and [in-plugin release summaries](../releases.json) |

## v1.1.0 release candidate

The first public test build is `1.1.0-rc.1`. The earlier RC3 series used internal numbering. See the [internal RC3 audit](AUDIT_V1.1.0_RC3.md) for measurements, the follow-up build and remaining checks. The [memory design and acceptance plan](PLAN_V1.1.0.md) tracks the local implementation in Chinese. Test automatic notes, independent chat copies and voluntary migration in a disposable profile. [v1.0.3](https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.3) introduced [one chat protocol](ARCHITECTURE.md#hook-decision-order).

[体验样例](PLAN_V1.1.0.md#9-让用户感到被记得) · [实测开销](PLAN_V1.1.0.md#11-本机成本上限和减法) · [实施清单](PLAN_V1.1.0.md#12-给后续会话的实施清单) · [跨会话验收](PLAN_V1.1.0.md#跨新会话的体验验收)

Review the [RC1 release page](releases/v1.1.0-rc.1.md) separately from the [in-panel update text](../releases.json). Keep the [stable release draft](releases/v1.1.0.md) for final review. The [release writing style](WORKFLOW.md#release-writing-style) applies to both.

The [injection benchmark](benchmarks/memory-budget.mjs) compares 72 combinations of context limits and diary counts. The [selection stress test](benchmarks/memory-selection.mjs) combines a blank-chat selection, older preferences and large handwritten journals. See the [measurements and defaults](PLAN_V1.1.0.md#记忆载入上限与默认值讨论). The [continuity probes](benchmarks/memory-continuity.mjs) cover noisy histories, scope, corrections, failed exclusions, retry receipts and the separate selection experiment. The [recall cases](benchmarks/memory-recall.mjs) exercise the hooks. The [runtime benchmark](benchmarks/memory-runtime.mjs) measures storage, search and hook time with synthetic conversations. The earlier [capacity experiment](benchmarks/memory-capacity.mjs) estimates storage only. None of these calls a model.

## Historical records

The [original design](archive/v0.1.0-plan.md) describes the v0.1.0 prototype. The [v1.0.0 release text](releases/v1.0.0.md) describes that release. For current commands, use the guides above.
