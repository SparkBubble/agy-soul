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

## Proposed for v1.1.0

The [memory design and implementation plan](PLAN_V1.1.0.md) is a proposal in Chinese. Automatic journaling, an independent chat archive and the new CLI commands have **not shipped**. The [original mode discussion](PLAN_V1.1.0.md#3-讨论中是否取消伴生和沉浸选择) describes the v1.0.2 baseline. v1.0.3 uses [one chat protocol](ARCHITECTURE.md#hook-decision-order).

[体验样例](PLAN_V1.1.0.md#9-让用户感到被记得) · [实测开销](PLAN_V1.1.0.md#11-本机成本上限和减法) · [实施清单](PLAN_V1.1.0.md#12-给后续会话的实施清单) · [跨会话验收](PLAN_V1.1.0.md#跨新会话的体验验收)

The [recall cases](benchmarks/memory-recall.mjs) exercise the existing hooks. The [storage experiment](benchmarks/memory-capacity.mjs) uses synthetic conversations. Both run locally without a model.

## Historical records

The [original design](archive/v0.1.0-plan.md) describes the v0.1.0 prototype. The [v1.0.0 release text](releases/v1.0.0.md) describes that release. For current commands, use the guides above.
