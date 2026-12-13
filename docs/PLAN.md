# agy-soul v0.1.0 设计存档

本文记录 2026 年 11 月的初版方案。当前实现见[架构文档](./ARCHITECTURE.md)，安装和发版见[用户手册](../README.zh-CN.md)与[开发流程](./WORKFLOW.md)。

## 与 1.0 的差异

| 项目 | 早期方案 | 1.0 |
| --- | --- | --- |
| 初次使用 | 预置示例卡 | 空卡片库，提供写作提示和人格集市。保留旧卡。 |
| 界面 | 四页，先做简体中文 | 右侧面板五页，可选输入框胶囊。默认英文，另有简体中文和日语。 |
| 安装 | 支持链接和复制 | 复制安装。带前缀的安装名从[原市场升级](../README.zh-CN.md#upgrade)。 |
| 提示词 | 计划使用行内徽章 | 默认原生折叠块。支持首条消息预选、宿主兼容和送达核验。 |
| 组合文件名 | `<角色 ID>__<用户 ID>` | 有歧义时用 `@` 分隔，旧文件[按归属核对](../README.zh-CN.md#legacy-pairs)。 |

## 设计目标

用 Antigravity 原生钩子和面板管理角色、用户偏好与日记。插件只使用 Node.js 内置模块，不修改工作区规则，不注册常驻 MCP 工具。

- 面板和 CLI 写配置，钩子只读。每段对话的钩子只写自己的运行状态。面板用 `reanchorToken` 通知钩子重新发送提示词。不同编辑器同时修改一份文件时，仍需检查版本冲突。
- 只解析文件开头的元数据。字符串用 JSON 双引号，保留正文中的 `---` 和自由排版。
- 配置指纹排除时间和计数。配置不变时，同轮工具调用不重复注入或写盘。
- 钩子异常时输出 `{}` 并以 0 退出。子代理默认不继承人格，除非用户显式绑定或启用 `applyToSubagents`。

<details>
<summary>初版模块与数据流</summary>

```mermaid
flowchart LR
    subgraph Storage["统一用户数据目录 (~/.gemini/config/agy-soul/)"]
        Cards["characters/*.md & users/*.md (Markdown)"]
        Pairs["pairs/<char>__<user>.md (关系备注)"]
        Avatars["avatars/* (本地头像)"]
        Bindings["bindings.json & settings.json (仅 UI/CLI 写)"]
        Runtime["runtime/<convId>.json (仅对应会话 Hook 写)"]
        Memories["memories/shared/*.md & pairs/*/core.md,journal.md"]
    end

    subgraph Core["共享模块 (core/*.mjs)"]
        Yaml["yaml-md.mjs"]
        Store["store.mjs"]
        Resolver["resolver.mjs"]
        Compiler["compiler.mjs"]
        Memory["memory.mjs (Phase 2)"]
    end

    subgraph AGY["AGY 原生扩展点"]
        Studio["Sidecar: Soul Studio (右侧面板)"]
        PreHook["Hook: PreInvocation (inject.mjs 差分注入)"]
        StopHook["Hook: Stop (reflect-signal.mjs, Phase 2)"]
        Skill["Skill: skills/soul/SKILL.md (打开面板、写卡和记事)"]
    end

    Studio <-->|"POST + X-Sidecar-Token"| Store
    Studio -->|"只读"| Runtime
    Studio -->|"写"| Bindings
    PreHook -->|"只读"| Bindings
    PreHook <-->|"单会话独占读写"| Runtime
    PreHook --> Resolver --> Compiler
    Memory --> Compiler
    StopHook -->|"更新提醒计数"| Runtime
    Store <--> Cards
    Store <--> Pairs
    Store <--> Avatars
    Store <--> Memories
```

</details>

## 文件和数据

钩子的 `PLUGIN_DATA` 与面板的 `ANTIGRAVITY_EXECUTABLE_DATA_DIR` 指向不同目录。初版统一使用 `~/.gemini/config/agy-soul/`，并允许 `AGY_SOUL_DATA_DIR` 覆盖。

<details>
<summary>原拟源码和数据目录</summary>

```text
agy-soul/
├── plugin.json
├── hooks.json
├── README.md
├── docs/
│   └── PLAN.md
├── assets/
│   └── logo.svg
├── core/
│   ├── paths.mjs
│   ├── atomic-fs.mjs
│   ├── yaml-md.mjs
│   ├── store.mjs
│   ├── resolver.mjs
│   ├── temporal.mjs
│   ├── compiler.mjs
│   ├── memory.mjs
│   └── i18n.mjs
├── hooks/
│   ├── inject.mjs
│   └── reflect-signal.mjs
├── sidecars/
│   └── soul_studio/
│       ├── sidecar.json
│       ├── host_bridge.mjs
│       ├── main.mjs
│       └── web/
│           ├── index.html
│           ├── styles.css
│           └── app.mjs
├── skills/
│   └── soul/
│       └── SKILL.md
├── scripts/
│   ├── install.mjs
│   └── memory-cli.mjs
└── test/
    ├── yaml-md.test.mjs
    ├── store.test.mjs
    ├── resolver.test.mjs
    ├── temporal.test.mjs
    ├── compiler.test.mjs
    ├── inject.test.mjs
    ├── studio-api.test.mjs
    ├── memory.test.mjs
    └── reflect-signal.test.mjs
```

```text
~/.gemini/config/agy-soul/
├── characters/
│   ├── example-character.md
│   └── example-story.md
├── users/
│   └── example-user.md
├── pairs/
├── avatars/
├── memories/
│   ├── shared/
│   │   └── <user-id>.md
│   └── pairs/
│       └── <char-id>__<user-id>/
│           ├── core.md
│           └── journal.md
├── runtime/
│   └── <conversationId>.json
├── bindings.json
└── settings.json
```

</details>

### 卡片

卡片名可以修改，ID 保持不变。ID 匹配 `^[a-z0-9][a-z0-9_-]{0,63}$`，文件名为 `<id>.md`。

<details>
<summary>角色卡、用户卡和关系备注示例</summary>

`characters/example-character.md`

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "结对搭档"
tagline: "讲解设计取舍"
avatar: ""
defaultMode: "companion"
anchor: "{{char}} 与 {{user}} 先看一个小例子，再讨论设计取舍。"
tags:
  - "coding"
  - "companion"
createdAt: "2026-11-29T00:00:00.000Z"
updatedAt: "2026-11-29T00:00:00.000Z"
---

先给一个小例子，再说明每种方案的取舍。
```

`users/example-user.md`

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "开发者"
tagline: "开发偏好"
avatar: ""
tags:
  - "template"
createdAt: "2026-11-29T00:00:00.000Z"
updatedAt: "2026-11-29T00:00:00.000Z"
---

我希望先看结论，再看实现细节。
```

`pairs/example-character__example-user.md`

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-11-29T00:00:00.000Z"
---

我们约好每次讨论方案时都说明维护成本。
```

</details>

<details>
<summary>早期配置样例，包含已变更的默认值</summary>

`bindings.json` 由面板或 CLI 写入。

```json
{
  "version": 1,
  "global": {
    "characterId": null,
    "userId": null,
    "mode": null
  },
  "workspaces": {
    "/abs/normalized/path": {
      "characterId": "example-character",
      "userId": "example-user",
      "mode": "companion",
      "updatedAt": "2026-11-29T00:00:00.000Z"
    }
  },
  "conversations": {
    "<conversationId>": {
      "characterId": "example-character",
      "userId": "example-user",
      "mode": null,
      "paused": false,
      "reanchorToken": 0,
      "updatedAt": "2026-11-29T00:00:00.000Z"
    }
  },
  "favorites": [
    {
      "id": "fav_1",
      "label": "写代码搭档",
      "characterId": "example-character",
      "userId": "example-user",
      "mode": "companion"
    }
  ]
}
```

`runtime/<conversationId>.json` 由相应会话的钩子写入。

```json
{
  "version": 1,
  "conversationId": "<conversationId>",
  "workspacePath": "/abs/normalized/path",
  "hash": "sha256-hex-or-empty",
  "active": true,
  "characterId": "example-character",
  "userId": "example-user",
  "mode": "companion",
  "lastStepCount": 12,
  "lastInvocationNum": 1,
  "userTurnCount": 5,
  "turnsSinceAnchor": 2,
  "lastReanchorToken": 0,
  "lastInteractionAt": "2026-11-29T01:30:00.000Z",
  "lastCompactMarker": "",
  "flashedMemoryIds": [],
  "turnsSinceReflection": 0,
  "pendingReflection": false,
  "updatedAt": "2026-11-29T01:30:00.000Z"
}
```

`settings.json` 中的界面语言、徽章和示例卡设置反映当时的方案。

```json
{
  "version": 1,
  "language": "zh-CN",
  "chatBadgeStyle": "inline_badge",
  "reinjectOnCompact": true,
  "periodicAnchorTurns": 0,
  "temporalAwareness": true,
  "reunionGapMinutes": 240,
  "applyToSubagents": false,
  "seededExamples": false,
  "memoryEnabled": true,
  "memoryMaxChars": 3200,
  "memoryRecentJournalCount": 5,
  "memoryFlashbackEnabled": true,
  "reflectionSuggestTurns": 10
}
```

</details>

## 第一阶段 · 选卡与提示词

### 生效范围

按对话、规范化的项目路径、全局默认依次解析。缺字段时继承，卡位设为 `null` 时清空，指定 ID 时读取对应卡片。找不到卡时返回警告。暂停时保留原有选择。

模式优先使用显式设置，否则取角色卡的 `defaultMode`，最后回退到 `companion`。仅有用户卡时也使用 `companion`。

### 提示词

`core/compiler.mjs` 在卡片、关系备注和 `anchor` 中替换 `{{char}}` 和 `{{user}}`。伴生模式保留聊天语气，要求代码、注释、文档、提交说明、命令和工具参数使用专业表达。沉浸模式以第一人称扮演，用户要求出戏或交付技术内容时按要求切换。

`hash` 对生效状态、模式、卡片 ID、名称、正文、关系备注和记忆摘要计算 SHA-256。`PreInvocation` 根据输入和运行状态按以下顺序处理。

| 条件 | 计划输出 |
| --- | --- |
| 手动巩固，或检测到压缩且允许恢复 | 为生效的组合发送完整提示词 `full` |
| 指纹变化 | 激活和换卡时发 `full`，暂停或清空时发 `clear` |
| 同轮工具调用，前两项均未触发 | 返回 `{}`，不写盘 |
| 新的用户消息，配置不变 | 视设置加入 `anchor`、`reunion` 或旧日记片段，更新轮次和交互时间 |

最初计划用步数下降或日志标记检测压缩。[宿主实测](./SPIKE_NOTES.md)发现 `/compact` 可以继续累加步数，因此需要检查 `CHECKPOINT`。

<details>
<summary>原拟阈值和估算方法</summary>

- `PreInvocation` 目标低于 35 ms。周期提示默认关闭。启用后优先取 `card.anchor`，否则组合名称、简介和正文前 220 字，总长上限 260 字。
- 完整提示词可带本地时间。时段分界为 0、5、8、12、14、18、20 和 24 时。间隔达到 240 分钟，或跨日且至少 120 分钟时，可在新回合附加一行时间提示。
- 用量估算按中日韩字符数乘 0.65，加上其余字符数除以 3.8。原拟以 1,500 和 3,500 tokens 区分三个用量区间。

</details>

### 右侧面板

顶栏显示当前组合、来源和用量，提供模式切换、暂停、恢复及巩固操作。

| 页面 | 初版范围 |
| --- | --- |
| 装配 | 按范围选卡，最多收藏 12 组搭配，编辑关系备注 |
| 卡片 | 创建、复制、编辑和删除卡片，设置头像、模式、标签和提示短句 |
| 记忆 | 第二阶段加入用户事实、核心印象和日记 |
| 设置 | 配置徽章、压缩恢复、周期提示、时间、子代理和记忆 |

<details>
<summary>当时拟定的面板接口</summary>

原计划用 `window.sidecar.fetch` 调用业务接口。下表仅保留当时的请求和响应草案。当前接口见[路由表](./ARCHITECTURE.md#route-map)。

| 路由 | 方法 | 请求体 / 参数 | 返回体要点 |
| :--- | :--- | :--- | :--- |
| `/`, `/styles.css`, `/app.mjs` | `GET` | — | 面板静态文件 |
| `/api/avatar` | `GET` | `?file=<safeName>` | 校验文件名后返回头像 |
| `/api/bootstrap` | `POST` | `{ conversationId }` | `{ resolved, bindings, runtime, cards: { characters, users }, pair, favorites, settings, dataDir, memorySummary }` |
| `/api/binding/set` | `POST` | `{ scope, conversationId?, workspacePath?, patch }` | 更新 `bindings.json` 并返回最新 bootstrap 视图 |
| `/api/conversation/reanchor` | `POST` | `{ conversationId }` | 递增 `reanchorToken`，下条消息重新带入完整提示词 |
| `/api/favorites/save` | `POST` | `{ action: "add"\|"delete"\|"apply", favorite?, id?, scope?, conversationId?, workspacePath? }` | 收藏、移除或应用常用搭配 |
| `/api/cards/get` | `POST` | `{ kind, id }` | `{ card, rawMarkdown }` |
| `/api/cards/save` | `POST` | `{ kind, id?, rawMarkdown?, meta?, body?, createNew? }` | 原子保存 `.md` 卡片，返回规范化卡片与最新列表 |
| `/api/cards/delete` | `POST` | `{ kind, id }` | 删除卡片并清理 `bindings.json` 中的悬空引用 |
| `/api/pair/save` | `POST` | `{ characterId, userId, body }` | 原子保存 `pairs/<char>__<user>.md` |
| `/api/avatar/upload` | `POST` | `{ kind, id, mimeType, base64 }` | 校验文件类型和大小（上限 2 MiB），写入 `avatars/` 并更新卡片 `avatar` |
| `/api/preview` | `POST` | `{ conversationId?, characterId?, userId?, mode? }` | `{ promptText, charCount, estimatedTokens, badgeMarkdown }` |
| `/api/settings/save` | `POST` | `{ patch }` | 合并保存 `settings.json` |
| `/api/memory/get` *(P2)* | `POST` | `{ characterId?, userId? }` | 返回 `shared`、`core` 与解析后的 `journal` 条目列表 |
| `/api/memory/save` *(P2)* | `POST` | `{ target: "shared"\|"core"\|"journal_add"\|"journal_update"\|"journal_delete"\|"journal_pin", ... }` | 原子更新对应记忆文件并清除 `pendingReflection` |

</details>

## 第二阶段 · 记忆和日记

| 内容 | 原拟路径 | 范围 |
| --- | --- | --- |
| 用户基础事实 | `memories/shared/<user-id>.md` | 同一用户卡跨角色共享 |
| 核心印象 | `memories/pairs/<char>__<user>/core.md` | 一对角色与用户的长期约定 |
| 第一人称日记 | `memories/pairs/<char>__<user>/journal.md` | 同一组合的事件，支持置顶和按标签筛选 |

日记以 HTML 注释分隔，记录 ID、日期、置顶状态、标签和会话。

```markdown
<!-- soul-entry id="m_20261129_0135_a1b2" date="2026-11-29" pinned="true" tags="agy-soul,设计" conv="example01" -->
今天我们决定用 Markdown 保存卡片和日记，便于在编辑器中直接修改。
```

- 默认记忆上限为 3,200 个字符。用户事实和核心印象各占至多 35%。余量先放置顶日记，再放最近 5 篇未置顶日记，按整篇截取。
- 旧日记按标签、英文单词和中文双字组合匹配。原拟命中标签或两个有效关键词后最多取两篇。排除已载入和 `runtime.flashedMemoryIds` 记录的条目。
- 用户可在聊天里请助手通过 `scripts/memory-cli.mjs` 写入，或在面板手动编辑。`Stop` 只更新计数和提醒，目标低于 20 ms。默认每完成 10 轮提醒一次，无需额外 API 密钥。
- 当时也讨论过由面板创建后台对话整理日记。1.0 未采用这个方案。

## 原定验收顺序

1. 在 2.36.0 验证钩子输入、压缩标记、徽章、子代理和插件发现。
2. 先确定共享模块，再分别开发钩子、面板和安装包。测试 Markdown 解析、继承、暂停、异常处理和同轮工具调用。
3. 加入记忆和日记。验证跨角色共享事实、按组合隔离日记、跨对话读取和旧日记去重。
4. 运行全量测试和插件校验。当前流程要求校验[安装副本](./WORKFLOW.md#verify-a-change)。

<details>
<summary>当时的分工和依赖关系</summary>

```mermaid
flowchart TD
    S0["0 · 宿主实测 (coordinator)"]
    S1["1 · 核心接口与测试 (core-worker)"]
    S2A["2A · 钩子和状态机 (hook-worker)"]
    S2B["2B · 面板界面和后端 (studio-worker)"]
    S2C["2C · 清单、徽标、技能和安装脚本 (pkg-worker)"]
    S3["3 · 第一阶段集成测试和插件校验 (verifier)"]
    S4A["4A · core/memory.mjs + memory-cli.mjs + Stop Hook (memory-worker)"]
    S4B["4B · 记忆界面和接口 (studio-worker)"]
    S5["5 · 回归测试和宿主验收 (verifier)"]

    S0 --> S1
    S1 --> S2A
    S1 --> S2B
    S1 --> S2C
    S2A --> S3
    S2B --> S3
    S2C --> S3
    S3 --> S4A
    S3 --> S4B
    S4A --> S5
    S4B --> S5
```

</details>
