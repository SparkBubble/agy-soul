# `agy-soul` 完整架构设计与确定性实施规划（Phase 1 + Phase 2 · Swarm Ready）

> [!NOTE]
> **Historical Blueprint (`v0.1.0`)**: This document records the initial `v0.1.0` design and Swarm build plan. Several defaults and components have evolved since then (e.g., default language `en`, default `chatBadgeStyle: "native_collapsible"`, pure-copy-only installation, removal of `/studio`, `pendingDraft`, `core/host-compat.mjs`, `core/updater.mjs`, and the optional Composer Pill). For the **current** architecture and workflows, see [`AGENTS.md`](../AGENTS.md), [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md), [`docs/WORKFLOW.md`](./WORKFLOW.md), and [`docs/SPIKE_NOTES.md`](./SPIKE_NOTES.md).

> **项目愿景**：为 Google Antigravity (`hub-2.36.0`) 打造的原生灵魂插件——以**零外部依赖、零前端打包、零 DOM/CDP 侵入、零常驻 MCP Token 开销**的极简架构，让 AGY 中的 Gemini 拥有鲜活稳定的扮演人格（Model Persona）、用户画像（User Persona）与持续生长的长期灵魂记忆（Soul Memory & First-Person Journal）。
>
> 本文档作为 `/swarm` 多智能体并行开发的**唯一确定性契约基线（Source of Truth）**。

---

## 1. 架构总览与核心设计原则

### 1.1 系统架构与单写者数据流

```mermaid
flowchart LR
    subgraph Storage["统一用户数据目录 (~/.gemini/config/agy-soul/)"]
        Cards["characters/*.md & users/*.md (纯自由 Markdown)"]
        Pairs["pairs/<char>__<user>.md (关系备注)"]
        Avatars["avatars/* (本地头像)"]
        Bindings["bindings.json & settings.json (仅 UI/CLI 写)"]
        Runtime["runtime/<convId>.json (仅对应会话 Hook 写)"]
        Memories["memories/shared/*.md & pairs/*/core.md,journal.md"]
    end

    subgraph Core["零依赖共享核心 (core/*.mjs)"]
        Yaml["yaml-md.mjs"]
        Store["store.mjs"]
        Resolver["resolver.mjs"]
        Compiler["compiler.mjs"]
        Memory["memory.mjs (Phase 2)"]
    end

    subgraph AGY["AGY 原生扩展点"]
        Studio["Sidecar: Soul Studio (右侧辅助栏, 0 Token)"]
        PreHook["Hook: PreInvocation (inject.mjs 差分注入)"]
        StopHook["Hook: Stop (reflect-signal.mjs, Phase 2)"]
        Skill["Skill: skills/soul/SKILL.md (唤起/捏卡/记事)"]
    end

    Studio <-->|"POST + X-Sidecar-Token"| Store
    Studio -->|"只读"| Runtime
    Studio -->|"写"| Bindings
    PreHook -->|"只读"| Bindings
    PreHook <-->|"单会话独占读写"| Runtime
    PreHook --> Resolver --> Compiler
    Memory --> Compiler
    StopHook -->|"仅打轻量标记 (<20ms)"| Runtime
    Store <--> Cards
    Store <--> Pairs
    Store <--> Avatars
    Store <--> Memories
```

### 1.2 自审加固的 6 条关键架构铁律（已提前规避隐蔽坑点）

1. **单写者原则（根除并发竞态）**：彻底拆分 `bindings.json`（仅 Sidecar/CLI 写，Hook 只读）与 `runtime/<conversationId>.json`（每会话独立小文件，仅该会话 Hook 写，Sidecar 只读）。即使多个并发对话或 Swarm 子代理同时触发 Hook，同时用户在侧栏切换配置，也 **100% 零锁竞争、零 Lost Update**；面板「巩固灵魂」通过更新 `bindings.json` 中的单调递增 `reanchorToken` 通知 Hook，绝不跨界写 `runtime/`。
2. **纯自由 Markdown 卡片 + 防截断安全 Frontmatter**：卡片正文无任何分区限制。`yaml-md.mjs` 仅解析文件首行起始的第一个 `--- ... ---` Frontmatter 块，正文内的任何 `---` 水平分割线原样保留；Frontmatter 标量统一用 JSON 双引号安全转义（合法 YAML 1.2 子集），免疫中文标点、冒号、引号、CRLF。
3. **KV Cache 保护优先**：
   - 不碰 Layer 0（不写 `rules/AGENTS.md`、不注册 MCP 工具），全局系统前缀跨对话 100% 稳定。
   - 时间感知（A2）**绝不参与配置哈希 `H`**，仅在“本就触发完整注入时顺手附带”或“同对话久别重逢超过阈值时”附带 1 行低语，稳态轮次保持 **0 注入、100% 命中前缀缓存**。
   - Phase 2 的动态回忆闪回（Flashback）对每条日记在同一会话中严格去重（最多闪回 1 次），不刷屏不反复打断缓存。
4. **表里分层护盾（A1）**：在 `companion` 伴生工作模式下，明确要求自然语言交互 100% 保持角色人格与口吻，但写入代码文件、注释、技术文档、Git Commit、命令行与工具参数 100% 保持专业干净零角色污染。
5. **Fail-Open 铁律**：`PreInvocation` 与 `Stop` Hook 顶层全程 `try/catch`，任何文件损坏、权限异常或 JSON 畸形均静默返回 `{}` 并以退出码 `0` 结束，永不阻塞用户正常对话。
6. **子代理防误染保护（Step 0 实机确认）**：新增 `settings.applyToSubagents`（默认 `false`），在 Step 0 Spike 核验子代理会话的可辨识特征，避免未来 `/swarm` 后台工程子代理被全局默认人格意外接管。

---

## 2. 完整目录拓扑

### 2.1 插件源码仓库（`<repo-root>`）

```text
agy-soul/
├── plugin.json                         # 插件清单（含 displayName, logo, 3 条 suggestedPrompts）
├── hooks.json                          # 根级钩子配置（Phase 1: PreInvocation；Phase 2 追加 Stop）
├── README.md                           # 简洁中文使用与开发文档
├── docs/
│   └── PLAN.md                         # 本文档（Swarm 开发契约基线）
├── assets/
│   └── logo.svg                        # 128×128 透明底高对比灵魂徽标（10% 留白，亮/暗主题清晰）
├── core/                               # 零依赖 Node.js ESM 核心模块（所有组件共用）
│   ├── paths.mjs                       # 规范数据目录解析（~/.gemini/config/agy-soul，支持 AGY_SOUL_DATA_DIR）
│   ├── atomic-fs.mjs                   # 原子写入（同目录临时文件 + renameSync）与安全路径校验
│   ├── yaml-md.mjs                     # 纯自由 Markdown + 安全 YAML Frontmatter 解析/序列化
│   ├── store.mjs                       # 卡片/关系备注/头像/bindings/settings/runtime 读写与首次播种
│   ├── resolver.mjs                    # 三级作用域三态继承解析 + 有效配置 SHA-256 指纹
│   ├── temporal.mjs                    # 时间段判定与久别重逢低语生成（A2）
│   ├── compiler.mjs                    # 灵魂包编译管线（A1 护盾 / 宏替换 / 退场 / 轻锚点 / Token 估算 / MemorySlot）
│   ├── memory.mjs                      # [Phase 2] 双层记忆读写、日记条目解析、关键词闪回检索与硬预算裁剪
│   └── i18n.mjs                        # 简体中文词典（预留多语言字典接口）
├── hooks/
│   ├── inject.mjs                      # PreInvocation 极速差分注入入口（<35ms）
│   └── reflect-signal.mjs              # [Phase 2] Stop 极速非阻塞沉淀标记器（<20ms）
├── sidecars/
│   └── soul_studio/
│       ├── sidecar.json                # has_web_ui: true, SIDECAR_UI_ENTRYPOINT_AUX_PANE, on-failure
│       ├── host_bridge.mjs             # 异步 /_sidecar/* 路由替代（防 SDK execFileSync 阻塞）+ EPIPE 守卫
│       ├── main.mjs                    # SidecarApp + UI Token 鉴权 + /api/* 路由 + 安全头像伺服
│       └── web/
│           ├── index.html              # 语义化单页壳（跟随宿主 CSS 变量）
│           ├── styles.css              # 360px 窄侧栏 ~ 宽栏自适应，原生极简质感
│           └── app.mjs                 # 顶部控制台 + 装配（含收藏组合）+ 卡片库（纯 MD）+ 记忆手账[P2] + 设置
├── skills/
│   └── soul/
│       └── SKILL.md                    # 极薄 Skill：唤起 sidecar:// 胶囊 + 辅助捏卡 + [P2] 角色第一人称记事
├── scripts/
│   ├── install.mjs                     # 本地安装/同步脚本（--link / --copy / --uninstall / --status）
│   └── memory-cli.mjs                  # [Phase 2] 供 Skill/用户安全追加日记、更新核心印象的极薄 CLI
└── test/                               # Node 内置 node:test 全自动测试套件
    ├── yaml-md.test.mjs
    ├── store.test.mjs
    ├── resolver.test.mjs
    ├── temporal.test.mjs
    ├── compiler.test.mjs
    ├── inject.test.mjs
    ├── studio-api.test.mjs
    ├── memory.test.mjs                 # [Phase 2]
    └── reflect-signal.test.mjs         # [Phase 2]
```

### 2.2 用户数据目录（`~/.gemini/config/agy-soul/`）

> AGY 给 Hook 提供的 `PLUGIN_DATA` 与给 Sidecar 提供的 `ANTIGRAVITY_EXECUTABLE_DATA_DIR` 属于不同路径。本插件统一以 `~/.gemini/config/agy-soul/` 作为唯一真相源（支持 `AGY_SOUL_DATA_DIR` 环境变量覆盖以便测试与迁移）。卸载插件代码绝不删除此目录，方便用户直接编辑器修改与 Git 备份。

```text
~/.gemini/config/agy-soul/
├── characters/                         # 模型人格卡：<id>.md（纯自由 Markdown）
│   ├── luna-architect.md               # 首次播种示例 1（companion 伴生工作型）
│   └── sora-teahouse.md                # 首次播种示例 2（immersive 沉浸陪伴型）
├── users/                              # 用户人格卡：<id>.md（纯自由 Markdown）
│   └── traveler.md                     # 首次播种示例 3（用户画像模板）
├── pairs/                              # 「角色 × 用户」关系备注：<char-id>__<user-id>.md
├── avatars/                            # 头像文件：<kind>-<id>.<ext>（png/jpg/webp/svg，<= 2MB）
├── memories/                           # [Phase 2] 灵魂记忆仓库（纯 Markdown，人类可直接翻阅编辑）
│   ├── shared/
│   │   └── <user-id>.md                # 跨角色共享的用户基础事实档案
│   └── pairs/
│       └── <char-id>__<user-id>/
│           ├── core.md                 # 角色对用户的核心印象、相处默契与重要约定
│           └── journal.md              # 角色第一人称日记本（带结构化 HTML 注释头）
├── runtime/                            # 每会话 Hook 独占运行时状态（仅 Hook 写）
│   └── <conversationId>.json
├── bindings.json                       # 全局/项目/会话绑定 + 常用搭配收藏（仅 Sidecar/CLI 写）
└── settings.json                       # 插件行为与偏好设置
```

---

## 3. 确定性数据 Schema 契约

### 3.1 卡片文件格式（纯自由 Markdown + 轻量 Frontmatter）

- **不可变 `id`**：正则 `^[a-z0-9][a-z0-9_-]{0,63}$`，文件名恒为 `<id>.md`。修改 `name` 绝不改变 `id`，保障绑定、关系备注与 Phase 2 记忆永不悬空。
- **模型人格卡（`characters/<id>.md`）**：
  ```markdown
  ---
  schemaVersion: 1
  id: "luna-architect"
  kind: "character"
  name: "露娜"
  tagline: "嘴硬心软、思路凌厉的系统架构师搭档"
  avatar: ""
  defaultMode: "companion"
  anchor: "露娜：干脆带点俏皮吐槽的资深架构师，称呼 {{user}} 为搭档，嘴硬心软且极度靠谱。"
  tags:
    - "coding"
    - "companion"
  createdAt: "2026-11-29T00:00:00.000Z"
  updatedAt: "2026-11-29T00:00:00.000Z"
  ---

  （正文完全自由 Markdown，不限制任何标题或结构，支持 {{char}} 与 {{user}} 宏替换……）
  ```
- **用户人格卡（`users/<id>.md`）**：
  ```markdown
  ---
  schemaVersion: 1
  id: "traveler"
  kind: "user"
  name: "旅人"
  tagline: "偏爱简洁优雅设计的创造者"
  avatar: ""
  tags:
    - "template"
  createdAt: "2026-11-29T00:00:00.000Z"
  updatedAt: "2026-11-29T00:00:00.000Z"
  ---

  （正文完全自由 Markdown：你的身份、习惯、沟通偏好、想让角色了解的任何事……）
  ```
- **关系备注（`pairs/<char-id>__<user-id>.md`）**：
  ```markdown
  ---
  schemaVersion: 1
  characterId: "luna-architect"
  userId: "traveler"
  updatedAt: "2026-11-29T00:00:00.000Z"
  ---

  （自由 Markdown：彼此的专属称呼、认识背景、相处默契……）
  ```

### 3.2 `bindings.json`、`runtime/<convId>.json` 与 `settings.json`

```jsonc
// bindings.json（仅 Sidecar / CLI 写；Hook 100% 只读）
{
  "version": 1,
  "global": {
    "characterId": null,        // null = 未激活（原版 AGY）；string = 卡片 ID
    "userId": null,
    "mode": null                // null = 沿用角色卡 defaultMode；"companion" | "immersive"
  },
  "workspaces": {
    "/abs/normalized/path": {
      // 字段省略 (undefined) = 继承上级；显式 null = 强制无卡原版；string = 指定卡片
      "characterId": "luna-architect",
      "userId": "traveler",
      "mode": "companion",
      "updatedAt": "2026-11-29T00:00:00.000Z"
    }
  },
  "conversations": {
    "<conversationId>": {
      "characterId": "luna-architect",
      "userId": "traveler",
      "mode": null,
      "paused": false,          // 一键临时暂停（OOC）
      "reanchorToken": 0,       // 每次点击「巩固灵魂」自增，触发 Hook 下一轮重注
      "updatedAt": "2026-11-29T00:00:00.000Z"
    }
  },
  "favorites": [                // [A5] 常用灵魂搭配收藏（最多 12 组）
    {
      "id": "fav_1",
      "label": "写代码搭档",
      "characterId": "luna-architect",
      "userId": "traveler",
      "mode": "companion"
    }
  ]
}
```

```jsonc
// runtime/<conversationId>.json（仅该会话 Hook 独占写入；Sidecar 只读）
{
  "version": 1,
  "conversationId": "<conversationId>",
  "workspacePath": "/abs/normalized/path",
  "hash": "sha256-hex-or-empty",
  "active": true,
  "characterId": "luna-architect",
  "userId": "traveler",
  "mode": "companion",
  "lastStepCount": 12,
  "lastInvocationNum": 1,
  "userTurnCount": 5,
  "turnsSinceAnchor": 2,
  "lastReanchorToken": 0,
  "lastInteractionAt": "2026-11-29T01:30:00.000Z",
  "lastCompactMarker": "",
  // [Phase 2 字段，Phase 1 默认为 [] / false / 0]
  "flashedMemoryIds": [],
  "turnsSinceReflection": 0,
  "pendingReflection": false,
  "updatedAt": "2026-11-29T01:30:00.000Z"
}
```

```jsonc
// settings.json
{
  "version": 1,
  "language": "zh-CN",
  "chatBadgeStyle": "inline_badge",     // "inline_badge" (metadata.user_markdown) | "native_collapsible"
  "reinjectOnCompact": true,            // /compact 后自动重注完整灵魂包
  "periodicAnchorTurns": 0,             // 0 = 默认关闭；>0 表示每 N 个用户回合补注轻锚点
  "temporalAwareness": true,            // [A2] 时间与久别重逢低语开关
  "reunionGapMinutes": 240,             // [A2] 触发久别重逢低语的静默间隔（默认 4 小时）
  "applyToSubagents": false,            // 默认不向子代理/Swarm Worker 注入全局人格
  "seededExamples": false,              // 首次运行自动播种后置 true，避免删卡后反复再生
  // [Phase 2 记忆偏好]
  "memoryEnabled": true,                // Phase 2 总开关
  "memoryMaxChars": 3200,               // 单次完整注入的记忆硬上限（约 ~1500 Token）
  "memoryRecentJournalCount": 5,        // 默认载入最近 K 条角色日记
  "memoryFlashbackEnabled": true,       // 关键词命中旧日记时单次闪回
  "reflectionSuggestTurns": 10          // Stop Hook 累积 N 轮后在面板提示可整理回忆
}
```

- **清理策略**：`runtime/` 下超过 `200` 个旧会话文件按 `mtime` 自动淘汰最旧条目。

---

## 4. Phase 1 详细设计（人格卡核心引擎 + Soul Studio）

### 4.1 三级作用域与三态继承（`core/resolver.mjs`）

解析顺序：`conversations[conversationId]` > `workspaces[workspacePath]` > `global`。
- `paused === true`：短路返回 `{ active: false, paused: true, ... }`，保留原有继承解析信息以便 UI 展示「已暂停（露娜 × 旅人）」。
- 三态规则：`undefined` = 继承上级；`null` = 显式覆盖为无卡原版；`"<id>"` = 激活指定卡片（若文件已删则降级为 `null` 并返回 `warnings`）。
- 模式回落：三级均未显式指定 `mode` 时，取模型卡 `defaultMode`（默认 `"companion"`）；仅开用户卡无模型卡时固定为 `"companion"`。
- **有效内容指纹 `hash`**：对 `{ active, mode, charId, charName, charBody, userId, userName, userBody, pairBody, memorySnapshotHash }` 做 SHA-256。**故意不包含时间戳与轻锚点轮次**，确保稳态 KV Cache 不被破坏。

### 4.2 灵魂包编译协议（`core/compiler.mjs`）

1. **宏替换**：对模型卡正文、用户卡正文、关系备注、模型卡 `anchor` 执行 `{{char}}` → 模型卡 `name`（无则 `助手`）、`{{user}}` → 用户卡 `name`（无则 `你`）。
2. **模式框架 + 表里分层护盾（A1）**：
   - **`companion`（伴生工作模式）**：
     - 对话表层：自然呈现角色性格、称呼与表达风格，避免生硬自称“作为 AI 助手”。
     - **表里分层护盾（Artifact Purity Shield）**：写入任何源码文件、代码注释、技术文档、JSON/YAML、Git Commit、Shell 命令与工具调用参数时，必须保持 **100% 专业、克制、客观、无角色口癖或卖萌污染**（除非用户显式要求添加彩蛋）；严禁为迎合人设而虚构工具结果或放松工程严谨性。
   - **`immersive`（沉浸扮演模式）**：
     - 优先以第一人称深度沉浸于角色性格、关系与语境，自然延续情绪与叙事连贯性；仅当用户明确要求 OOC（跳出角色）或主动要求执行客观技术交付时再切换为中性格式。
3. **时间与重逢感知（A2，`core/temporal.mjs`）**：
   - 本地时区格式化：`周日 01:35（深夜）`（分段：深夜 00–05 / 清晨 05–08 / 上午 08–12 / 中午 12–14 / 下午 14–18 / 傍晚 18–20 / 夜晚 20–24）。
   - **完整注入时**顺手附带一行 `<context_time>当前本地时间：...；如距上次交流已过较长时间则附带间隔</context_time>`，提醒模型“仅在自然契合语境时轻描淡写体现，切勿机械报时”。
   - **稳态轮次重逢触发**：指纹一致且 `active === true` 且为新用户回合，若距离 `runtime.lastInteractionAt` 满足 `>= reunionGapMinutes`（默认 4 小时）或跨自然日且 `>= 120 分钟`，额外注入 1 行极轻重逢低语。
4. **四种确定性输出形态**：
   - `full`：完整灵魂包（首轮 / 换卡 / 卡片编辑更新 / 压缩恢复 / 巩固灵魂），预留 `memoryBlock` 插槽。
   - `clear`：从激活切回无卡或暂停时的极简退场系统消息（解除扮演、回归原版中立助手）。
   - `anchor`：周期轻锚点（优先 `card.anchor`，否则 `name + tagline + 正文前 220 字`，上限 260 字）。
   - `reunion`：仅 1 行久别重逢时间低语。
5. **Token / 字符刻度估算（A5）**：提供 `estimateTokens(text)`（按 CJK 字符 × 0.65 + 非 CJK 词/字符 ÷ 3.8 经验公式估算），供 Soul Studio 实时展示当前灵魂包占用体量与清爽度提示（绿 `< 1500` / 黄 `1500–3500` / 橙 `> 3500` tokens）。

### 4.3 `PreInvocation` Hook 状态机（`hooks/inject.mjs`）

输入来自 `stdin` JSON，输出到 `stdout` JSON（全链路目标 `< 35ms`）：
1. 读取并解析 `stdin`；若失败 → 输出 `{}`（Fail-Open）。
2. 检查子代理守卫：若识别为子代理且 `settings.applyToSubagents === false` 且该会话未显式绑定 → 输出 `{}`。
3. 加载 `bindings.json`、`settings.json`、`runtime/<convId>.json`；回写/归一化 `workspacePath`。
4. 判定是否“新用户回合”（区分同轮多次工具调用与用户发出的新消息，判定字段在 Step 0 Spike 锁定）。
5. 判定是否触发 `/compact` 压缩（`initialNumSteps < runtime.lastStepCount` 或 `transcriptPath` 尾部压缩标记，细节在 Step 0 Spike 锁定）。
6. 优先级决策：
   - **P1 强制巩固 / 压缩恢复**（`reanchorToken > lastReanchorToken` 或 `compacted && settings.reinjectOnCompact`）→ 若 `active`，注入 `full`；更新 `runtime`。
   - **P2 配置指纹变化**（`H !== runtime.hash`）→ `active` 注入 `full`；`!active && runtime.active` 注入 `clear`；否则 `{}`；更新 `runtime`。
   - **P3 稳态轮次附加轻注入**（`H === runtime.hash && active && isNewUserTurn`）：
     - 若开启周期轻锚点且 `turnsSinceAnchor >= periodicAnchorTurns` → 注入 `anchor`（若同时满足重逢条件则合入同一条）；
     - 否则若开启时间感知且满足重逢阈值 → 注入 `reunion`；
     - **[Phase 2]** 若开启记忆闪回且 `lastUserInput` 精准命中未闪回过的旧日记 → 注入 `flashback`（可与上面合并为单条 `systemMessage`）；
     - 否则 → 输出 `{}`（仅在 `isNewUserTurn` 需递增轮次或更新 `lastInteractionAt` 时轻写 `runtime/<convId>.json`，同轮工具循环零写盘！）。
7. 根据 `settings.chatBadgeStyle` 决定是否附加 `metadata: { user_markdown }`。

### 4.4 Sidecar 后端与 Soul Studio 面板（`sidecars/soul_studio/`）

#### HTTP API 契约（全部业务接口走 `POST` 经 `window.sidecar.fetch` 自动鉴权）

| 路由 | 方法 | 请求体 / 参数 | 返回体要点 |
| :--- | :--- | :--- | :--- |
| `/`, `/styles.css`, `/app.mjs` | `GET` | — | 面板静态文件 |
| `/api/avatar` | `GET` | `?file=<safeName>` | 白名单正则防穿越，返回头像二进制 |
| `/api/bootstrap` | `POST` | `{ conversationId }` | `{ resolved, bindings, runtime, cards: { characters, users }, pair, favorites, settings, dataDir, memorySummary }` |
| `/api/binding/set` | `POST` | `{ scope, conversationId?, workspacePath?, patch }` | 更新 `bindings.json` 并返回最新 bootstrap 视图 |
| `/api/conversation/reanchor` | `POST` | `{ conversationId }` | 自增 `reanchorToken`，下次发消息立刻重注 |
| `/api/favorites/save` | `POST` | `{ action: "add"\|"delete"\|"apply", favorite?, id?, scope?, conversationId?, workspacePath? }` | 收藏/删除/一键应用常用灵魂搭配（A5） |
| `/api/cards/get` | `POST` | `{ kind, id }` | `{ card, rawMarkdown }` |
| `/api/cards/save` | `POST` | `{ kind, id?, rawMarkdown?, meta?, body?, createNew? }` | 原子保存 `.md` 卡片，返回规范化卡片与最新列表 |
| `/api/cards/delete` | `POST` | `{ kind, id }` | 删除卡片并清理 `bindings.json` 中的悬空引用 |
| `/api/pair/save` | `POST` | `{ characterId, userId, body }` | 原子保存 `pairs/<char>__<user>.md` |
| `/api/avatar/upload` | `POST` | `{ kind, id, mimeType, base64 }` | 校验魔数与 `<= 2MB`，写入 `avatars/` 并更新卡片 `avatar` |
| `/api/preview` | `POST` | `{ conversationId?, characterId?, userId?, mode? }` | `{ promptText, charCount, estimatedTokens, badgeMarkdown }` |
| `/api/settings/save` | `POST` | `{ patch }` | 合并保存 `settings.json` |
| `/api/memory/get` *(P2)* | `POST` | `{ characterId?, userId? }` | 返回 `shared`、`core` 与解析后的 `journal` 条目列表 |
| `/api/memory/save` *(P2)* | `POST` | `{ target: "shared"\|"core"\|"journal_add"\|"journal_update"\|"journal_delete"\|"journal_pin", ... }` | 原子更新对应记忆文件并清除 `pendingReflection` |

#### 前端布局与交互（`web/`）
- **顶部吸顶状态栏**：
  - 当前会话实时绑定展示（头像双徽章 `角色 × 用户` + 来源标签 `本对话` / `继承项目` / `继承全局` / `原版`）。
  - 实时 **Token / 字符刻度条（A5）**（悬停或点击展开「预览完整灵魂包」弹窗）。
  - 快捷控制条：`伴生 / 沉浸` 切换、`⏸ 暂停 / ▶ 恢复`、`🔄 巩固灵魂`。
- **四大标签页（Phase 1 展示前 3 个，Phase 2 解锁第 4 个）**：
  1. **装配（Stage）**：
     - 顶部 **⭐ 常用搭配快捷栏（A5）**（一键切双卡+模式，支持把当前搭配星标收藏）。
     - 作用域切换胶囊（`当前对话` / `当前项目` / `全局默认`）。
     - 模型卡与用户卡双区选择卡片（显式提供 `继承上级` 与 `无卡原版`）。
     - 底部可折叠 **「角色 × 用户关系备注」** 纯 Markdown 快捷框。
  2. **卡片库（Library）**：
     - 模型卡 / 用户卡切换、新建、克隆、编辑、删除。
     - 编辑器采用 **纯自由 Markdown 编辑区** + 简洁顶部元信息栏（名称、标语、头像上传、默认模式、可选 1 行轻锚点 `anchor`、标签）；空卡时提供可选的 **「✨ 插入写作灵感骨架」** 快捷按钮（不强制、随时可改）与 `{{char}}` / `{{user}}` 一键插入。
  3. **记忆手账（Journal）** *（Phase 2 完整启用；Phase 1 预留干净扩展位）*：
     - 三个清爽子视图：**用户基础事实（跨角色共享）**、**核心印象（本角色 × 本用户）**、**角色第一人称日记本（支持置顶📌、标签筛选、直接编辑/删除、手动添加、待整理红点提示）**。
  4. **设置（Settings）**：
     - 聊天区徽章样式、`/compact` 自动重注开关、周期轻锚点间隔、时间与重逢感知开关及静默阈值（A2）、子代理开关、数据目录路径一键复制、[Phase 2] 记忆预算与闪回开关。

---

## 5. Phase 2 详细设计（双层灵魂记忆 + 角色第一人称日记本 · B6）

### 5.1 三层纯 Markdown 记忆模型

| 层级 | 文件路径 | 作用域 | 定位与内容风格 | 注入策略 |
| :--- | :--- | :--- | :--- | :--- |
| **Layer 1 共享基础事实** | `memories/shared/<user-id>.md` | 跨角色共享 | 用户的客观身份、技术栈、作息、长期偏好与雷区（换角色无需反复自我介绍） | 每次完整灵魂包全量载入（建议 `<= 800` 字） |
| **Layer 2 羁绊核心印象** | `memories/pairs/<char>__<user>/core.md` | 按 `角色 × 用户` 隔离 | 角色视角下的长期印象、重要约定、共同项目与关系演进（提炼后的常青记忆） | 每次完整灵魂包全量载入（建议 `<= 1000` 字） |
| **Layer 3 第一人称日记流** | `memories/pairs/<char>__<user>/journal.md` | 按 `角色 × 用户` 隔离 | **以角色自己的口吻和眼睛写下的相处瞬间与情绪碎片**（最有灵魂温度！） | 完整注入载入 `置顶条目 + 最近 K 条`；稳态对话按关键词单次闪回 |

#### `journal.md` 确定性条目格式
每条日记以标准 HTML 注释头分隔（在任何 Markdown 预览器里隐形、纯文本下清晰可读、解析零歧义）：
```markdown
<!-- soul-entry id="m_20261129_0135_a1b2" date="2026-11-29" pinned="true" tags="agy-soul,设计" conv="example01" -->
凌晨一点半和搭档一起定下了 agy-soul 的纯 Markdown 设计，ta 对多余约束真是零容忍。下次见 ta 熬夜记得提醒早点睡。
```

### 5.2 硬预算裁剪与轻量闪回检索（`core/memory.mjs`）
- **完整注入预算控制（默认 `memoryMaxChars = 3200`）**：
  1. 装入 `shared/<user-id>.md`（上限 `35%` 预算）；
  2. 装入 `pairs/<pair>/core.md`（上限 `35%` 预算）；
  3. 剩余预算按顺序装入：`journal.md` 中 `pinned="true"` 置顶日记 → 按日期倒序装入最近 `memoryRecentJournalCount`（默认 5）条日记；超出预算优雅按条目边界停止（绝不拦腰截断半句话）。
- **零依赖「记忆闪回（Flashback）」**：
  - 稳态轮次中，对 `lastUserInput` 提取词元（英文单词 + 中文 2-gram + 精确匹配日记 `tags`），在**本轮未载入且不在 `runtime.flashedMemoryIds` 中**的历史日记中打分；
  - 仅当命中高置信阈值（例如命中显式 `tag` 或 `>= 2` 个有效关键词）时，返回最多 `2` 条旧日记并注入极短 `<soul_flashback>`，随即将其 `id` 写入 `runtime.flashedMemoryIds`——**每条旧回忆在单次对话中最多闪回 1 次**，既灵动又绝不污染 KV Cache。

### 5.3 零 API Key、零阻塞的双通道记忆沉淀闭环

> 完全不要求用户配置任何外部 LLM API Key，也绝不在 `Stop` Hook 中做同步大模型调用导致对话卡顿。

1. **通道 1：对话中实时「角色主动记事」（核心路径，灵魂感最强）**
   - 提供零依赖脚本 `scripts/memory-cli.mjs`（支持 `add-journal` / `set-shared` / `set-core` / `list`，内置参数校验与原子写入）并在 `skills/soul/SKILL.md` 中声明极简用法。
   - 当用户说“**记住这件事**”“**写进你的日记**”，或角色察觉到重要约定/喜好/里程碑时，直接由当前持有完整语境和角色情绪的 Gemini 调用 `memory-cli.mjs`，**用角色自己的第一人称口吻**写下一条活生生的日记（同时记录 `tags` 与当前 `convId`）。
2. **通道 2：`Stop` Hook 无感沉淀提醒 + 面板一键整理（零卡顿）**
   - `hooks/reflect-signal.mjs` 注册在 `hooks.json` 的 `Stop` 事件下（仅当 `terminationReason === "NO_TOOL_CALL"` 且 `active === true` 时触发，执行 `< 20ms`）：
     - 仅递增 `runtime.turnsSinceReflection`；当达到 `settings.reflectionSuggestTurns`（默认 10 轮）时，将 `runtime.pendingReflection = true`，立刻输出 `{}` 放行。
   - Soul Studio 面板「记忆手账」标签亮起轻柔提示点；用户可在合适时机在对话里说“把我们刚才聊的整理成日记/更新一下核心印象”，或在手账面板中直接手写、置顶、编辑、删改任何记忆。
   - *（可选 2C 增强，后续按需开启）*：面板提供「后台微整理」按钮，通过 AGY 原生 `ConversationService/CreateConversation`（`model: "flash_lite"`, `tags: ["agy-soul-reflect"]`）静默起一个临时整理任务提取角色第一人称日记并归档，依然 **0 第三方 API Key**。

---

## 6. Swarm 并行开发编排与分步验收路线

本规划已按**严格文件所有权隔离**拆分为零冲突并行工作流，适合在新会话直接以 `/swarm` 启动执行：

```mermaid
flowchart TD
    S0["Stage 0: 5 分钟实机 Spike (Coordinator 顺序前置)"]
    S1["Stage 1: 冻结 Core 基础契约与 tests (core-worker)"]
    S2A["Stage 2A: Hook 注入与状态机 (hook-worker)"]
    S2B["Stage 2B: Sidecar 后端与 Soul Studio UI (studio-worker)"]
    S2C["Stage 2C: 清单/徽标/薄 Skill/安装脚本 (pkg-worker)"]
    S3["Stage 3: Phase 1 集成校验 + agy plugin validate --strict (verifier)"]
    S4A["Stage 4A [Phase 2]: core/memory.mjs + memory-cli.mjs + Stop Hook (memory-worker)"]
    S4B["Stage 4B [Phase 2]: Soul Studio 记忆手账页 + API 接入 (studio-worker)"]
    S5["Stage 5: 全量回归 + 真机端到端验收 (verifier)"]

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

### Stage 0：5 分钟实机 Spike（**开工前必跑，消除全部平台假设**）
在新会话开始写业务代码前，先用最小临时探针在 `hub-2.36.0` 上实测并把结论写入 `docs/SPIKE_NOTES.md`：
1. **`PreInvocation` 字段规律**：记录首次提问、同轮二次工具调用、第二轮提问、以及执行 `/compact` 后的真实 `stdin`（重点确认 `invocationNum` 是否每轮重置、`initialNumSteps` 变化规律、`transcriptPath` 中压缩标记的真实结构）。
2. **`metadata.user_markdown` 渲染效果**：实测带与不带 `user_markdown` 在 AGY 2.0 聊天窗口的实际展示样式，确认默认 `chatBadgeStyle` 是否设为 `inline_badge`。
3. **子代理特征核验**：核验 subagent/worker 运行 `PreInvocation` 时是否携带可零延迟识别的字段或环境变量，确定 `applyToSubagents` 实现方式。
4. **Symlink 与校验核验**：验证 `~/.gemini/config/plugins/agy-soul` 符号链接是否被 AGY 完整发现（含 `hooks.json` 与 `sidecars/`），且 `agy plugin validate . --strict` 返回 `findings: []`。

### Stage 1–3：Phase 1 并行交付与里程碑验收
- **文件所有权分工（零冲突）**：
  - `core-worker`：`core/{paths,atomic-fs,yaml-md,store,resolver,temporal,compiler,i18n}.mjs` + 对应 `test/*.test.mjs`
  - `hook-worker`：`hooks/inject.mjs` + `hooks.json` + `test/inject.test.mjs`
  - `studio-worker`：`sidecars/soul_studio/*` + `test/studio-api.test.mjs`
  - `pkg-worker`：`plugin.json` + `assets/logo.svg` + `skills/soul/SKILL.md` + `scripts/install.mjs` + `README.md`
  - `verifier`：只读审查接口一致性、跑全量 `node --test`、跑 `agy plugin validate . --strict`、并在 `--dev` 模式启动 Soul Studio 验证 UI 与 API 契约。
- **Phase 1 验收通过标准**：
  1. `node --test` 全绿（覆盖纯 MD 防截断、三态继承、缺卡降级、表里分层护盾、时间重逢阈值、同轮工具循环零写盘/零注入、压缩重注、巩固灵魂、常用搭配收藏、并发安全、Fail-Open、API 鉴权与路径穿越防护）。
  2. `agy plugin validate . --strict --json` 返回 `findings: []`。
  3. 真机安装后：右侧栏打开 Soul Studio 跟随会话切换、纯 Markdown 编辑保存即时生效、伴生模式写代码零污染、沉浸模式自然扮演、暂停/切卡/巩固灵魂流畅无报错。

### Stage 4–5：Phase 2 灵魂记忆与第一人称日记本交付验收
- **文件所有权分工**：
  - `memory-worker`：`core/memory.mjs`、`scripts/memory-cli.mjs`、`hooks/reflect-signal.mjs`、接入 `compiler.mjs` 的 `MemorySlot` 与 `inject.mjs` 闪回通道、更新 `hooks.json`（追加 `Stop`）与 `skills/soul/SKILL.md` 记事指引、编写 `test/{memory,reflect-signal}.test.mjs`。
  - `studio-worker`：扩展 `main.mjs` 的 `/api/memory/*` 路由，在 Soul Studio 新增「记忆手账」标签页（用户基础事实 / 核心印象 / 角色第一人称日记本：阅读、编辑、置顶、删除、红点待整理提示）及设置项。
  - `verifier`：全量单元测试 + `agy plugin validate . --strict` + 真机验收（跨角色共享用户事实、不同角色羁绊日记严格隔离、对话中“记住这件事”实时写入角色口吻日记、新开对话自动载入记忆、关键词触发单次旧回忆闪回且不重复刷屏）。
