# `agy-soul` · Soul Studio 灵魂人格插件

[![Release](https://img.shields.io/badge/release-v1.0.0-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#核心特性)

**[English](./README.md)** · 简体中文 · **[日本語](./README.ja.md)**

**给 Google Antigravity 选一位熟悉的搭档。** 你可以决定它怎么说话、告诉它你习惯怎样协作，还可以把一起经历的事写进随时能打开和修改的 Markdown 日记。

Soul Studio 只用 Node.js 内置模块，无需前端构建，也不占用常驻 MCP 工具。开启**伴生模式**，聊天时保留角色语气，代码、补丁和技术文档保持专业。

### 先用一段对话试试

1. [安装](#快速安装升级与卸载)后，在对话右上角打开 **··· → Plugins → Soul Studio**。Antigravity 2.36 从右侧面板的 **+ → Soul Studio** 进入。
2. 到「集市」预览一张卡，点**领养并立即用于本对话**。也可以在「卡片」里自己写，保存后去「装配 → 当前对话」选中它。发送一条消息，再到「装配」查看是否已注入。
3. 想试试记忆，再新建并选中一张**用户人格卡**。在聊天里说「把我喜欢先看例子、再听解释这件事写进我们的日记」，然后去「记忆」查看这对搭档的记录。

只选角色卡就能开始聊天。共享记忆跟着用户卡走，核心印象和日记则按角色与用户的组合分别保存。

---

## 核心特性

| 维度 | 核心能力 |
| :--- | :--- |
| **极简零负担架构** | 零 `npm install` 外部依赖、零前端构建打包、不注册任何常驻 MCP 工具、不修改 `rules/AGENTS.md`（Layer 0）。 |
| **零服务器人格集市（Soul Market）** | 独立一级 **集市（Market）** 标签，零服务器对接 [`SparkBubble/agy-soul-cards`](https://github.com/SparkBubble/agy-soul-cards) 静态目录（`GitHub Pages` `ETag/304` → `jsDelivr` → `GitHub Raw` → 本地离线缓存多通道容灾）；支持默认当前语言筛选 + **「全部语言」** 开关（`zh-CN → en → ja` 回退展示）、GitHub Discussions 点赞热度排序、SHA-256 校验完整 Prompt 试看、一键 **领养 / 领养并立即用于本对话**、本地魔改保护与自动备份更新，以及任意 GitHub URL 预检导入。 |
| **零种卡清爽起步与空态暗色引导** | 全新安装不再自动塞入默认示例卡（绝不删除老用户已有卡片）；空白库直达「逛人格集市」与「手写第一张卡」，卡片编辑器空白正文内置明暗自适应的 **暗色写作引导（Ghost Guide）**，一打字即隐。 |
| **Quiet-Luxury 风格 Soul Studio 半屏面板** | 极简 2 行磨砂顶栏 + 5 个一级图标标签（`装配` / `卡片` / `集市` / `记忆` / `设置`）；配备带 Canvas 主色采样 **头像氛围微光（Avatar Ambient Aura）** 的「当前灵魂 Hero 卡」、**收藏头像快捷切换坞**（最多 12 组）、卡片库「列表 ↔ 聚焦编辑」双视图 + **历史备份快照一键回滚** + **集市投稿包导出（`meta.json` + `card.<lang>.md`）**、定制弹出选择器与分组设置卡片，以及带分段 Token 构成条（协议 / 角色 / 用户 / 关系 / 记忆）与 KV-Cache 稳态指示的可视化 **灵魂体量仪**。 |
| **全栈三语支持（`EN` / `中文` / `日本語`）** | 默认英文（零 CJK/假名泄漏），完整支持简体中文与自然日语，覆盖 Aux Pane、集市筛选、底部状态栏胶囊与聊天徽章；顶栏升级为原生风语言弹出菜单（`🌐 EN ▾` / `🌐 中文 ▾` / `🌐 日本語 ▾`）实时多端同步。 |
| **纯自由 Markdown 卡片与对话原生造卡 CLI** | 角色卡、用户卡与「角色 × 用户」关系备注均采用纯自由 Markdown + JSON 转义 YAML Frontmatter；无固定章节束缚，保留正文 `---` 分割线，支持 `{{char}}` / `{{user}}` 宏替换与本地头像上传（`<= 2MB`，自动拒绝含脚本的不安全 SVG），并支持在对话中通过 `scripts/card-cli.mjs` + `skills/soul/SKILL.md` 根据想法或参考图安全新建、备份并润色卡片。 |
| **三级三态继承与 KV-Cache 差分注入** | 按 `当前对话 > 当前项目 > 全局默认` 解析（`继承上级 / 无卡原版 / 指定卡片`、分层模式、OOC 暂停、巩固灵魂）；`PreInvocation` Hook 基于有效内容 SHA-256 指纹仅在首轮、换卡、改卡、`/compact` 恢复或巩固灵魂时注入，稳态轮次 **0 注入**，同轮工具调用循环 **0 写盘**。 |
| **表里分层护盾与重逢提示** | 默认的 `companion`（伴生）模式通过提示词要求模型在聊天时保留角色语气，在代码、注释、文档、提交信息和工具调用中使用专业表达。本地时间提示和久别重逢提示（默认间隔 4 小时）不会改变缓存指纹。 |
| **三层纯 Markdown 记忆手账** | 跨角色共享的用户基础事实 + 按「角色 × 用户」隔离的核心印象与第一人称角色日记本；内置硬字符预算裁剪、关键词单次去重闪回、`Stop` Hook 零卡顿反思提醒、`<character_persona id="...">` 精确卡 ID 注入，以及支持 `--conv` 自动解析、`resolve` 查询与错配防误写守卫的 `memory-cli.mjs`，**无需任何第三方 LLM API Key**。 |
| **智能更新通知与双端实时协同** | 收敛为**右侧半屏 Aux Pane（`/`）** 与可选的**对话框底部状态栏胶囊**，内置注入落盘回执核验、基于 `releases.json` 的三语精炼更新摘要与**跨多版本智能聚合**、面板顶部通栏更新横幅、底部胶囊呼吸指示灯及 Popover 更新询问卡（支持「忽略此版本」双端同步）。 |

---

## 适用情况与运行前提

### 1. 支持环境

- **宿主应用**：Google Antigravity（全面兼容 **`2.37.0`** 与 **`2.36.0`**；内置宿主版本自动护盾，在 `2.37.0` 与 macOS `2.36.0` 上自动降级为原生折叠块以绕开 `metadata` 缺陷，在 Linux `2.36.x` 上保留行内轻徽章能力）。
- **Node.js** `>= 22.5`，推荐 **v24+**。Node 22.5–22.12 默认未启用[内置 SQLite](https://nodejs.org/api/sqlite.html#sqlite)。SQLite 不可用时仍能注入角色，子代理识别依赖宿主标志，压缩检测会改用对话记录和步数。
- **操作系统**：Linux / macOS / Windows。
  - **统一用户数据目录**：全平台默认位于 `~/.gemini/config/agy-soul/`（可通过环境变量 `AGY_SOUL_DATA_DIR` 覆盖为任意路径）。
  - **状态栏胶囊 CDP 自动探测路径**（仅实验性胶囊使用）：优先读取环境变量 `AGY_SOUL_CDP_PORT`（或 `AGY_BROWSER_ACTIVE_PORT_FILE`），其次自动检查各平台 `DevToolsActivePort`：
    - Linux：`$XDG_CONFIG_HOME/Antigravity/DevToolsActivePort` 或 `~/.config/Antigravity/DevToolsActivePort`
    - macOS：`~/Library/Application Support/Antigravity/DevToolsActivePort`
    - Windows：`%LOCALAPPDATA%\Antigravity\User Data\DevToolsActivePort`、`%LOCALAPPDATA%\Antigravity\DevToolsActivePort` 或 `%APPDATA%\Antigravity\DevToolsActivePort`
    - 若上述文件不存在或对应端口未存活，再尝试本机回环探活 `127.0.0.1:9339`；全部未命中时静默待机。

### 2. 适用场景

- 希望直接在 **人格集市** 挑选开箱即用的社区角色，或用纯 Markdown 维护自有角色/用户卡并随时纳入 Git 备份的用户；
- 平时大量写代码、改配置，希望聊天交流保留角色性格、但产出的代码/注释/技术文档/Commit 保持绝对专业干净（伴生模式）的开发者；
- 希望跨对话沉淀长期事实、羁绊印象与第一人称角色日记，但不想配置第三方 API Key、也不想引入常驻 MCP Token 开销的用户。

### 3. 原生能力 vs 可选状态栏胶囊分级说明

| 能力层级 | 包含功能 | 侵入性与运行依赖 | 不可用时的表现 |
| :--- | :--- | :--- | :--- |
| **原生核心能力**<br>（开箱即用） | `PreInvocation` 差分注入（含宿主版本护盾、静默丢弃核验与受控自动重试）、`Stop` 反思提醒、表里分层护盾、时间重逢低语、子代理守卫、右侧半屏 Aux Pane 面板（`/`，右上角 `··· → Plugins` / 2.36 右侧 `+` / 聊天区 `[Soul Studio](sidecar://agy-soul/soul_studio/)`）、**人格集市**、历史快照回滚、集市投稿导出、灵魂体量仪、记忆手账、`card-cli.mjs` / `memory-cli.mjs` 与通栏三语智能更新横幅 | **100% 零 DOM / CDP 侵入**，仅使用 Antigravity 官方 Hooks + Sidecar 机制 | 无需额外条件，安装启用即可完整使用 |
| **对话框底部状态栏胶囊**<br>（实验性可选增强） | 通过 Shadow DOM 在输入框底部状态栏（`.agy-composer-footer`）渲染当前会话人格状态胶囊与快捷浮层：实时追踪 `[data-cascade-id]`、支持 `EN / 中文 / 日本語` 三语、一键切换当前对话常用搭配/角色卡/用户卡/模式/暂停/巩固灵魂、支持新对话发送首条消息前预选人格（不污染项目/全局默认），新增**更新呼吸指示灯**与 Popover 顶部更新询问卡（立即更新 / 查看详情 / 忽略此版本双端同步），并可一键唤起半屏面板 | 采用 **Zero-Enable Ephemeral CDP + 本机回环 HTTP/SSE 桥接**；依赖宿主启用 `DevToolsActivePort` 或 `--remote-debugging-port`。**绝不修改 `app.asar`**、**不常驻占用 CDP WebSocket**、**不启用 `Runtime.enable`/`Page.enable`** | 未检测到 CDP 时自动 **Fail-Open 静默待机**，零报错、不影响任何原生能力；亦可在 Soul Studio「设置」中随时一键关闭并彻底卸载 DOM |

### 4. 不适用与设计边界

- **默认不接管子代理 / Swarm Worker**：`settings.applyToSubagents` 默认为 `false`，通过只读 `node:sqlite` 检查会话元数据拦截子代理，防止后台工程子代理被全局人格误染（如确有需求，可在设置中开启，或为特定子会话显式绑定卡片）。
- **不替代重型外部向量数据库 / RAG**：记忆系统聚焦于人类可读可改的纯 Markdown 手账（预算裁剪 + 关键词/标签单次闪回），而非百万级文档的语义向量检索。
- **宿主专属**：深度依赖 Google Antigravity 原生 `PreInvocation` / `Stop` Hook 与 Sidecar Web UI 协议，不适用于无同类原生扩展机制的客户端。

---

## 快速安装、升级与卸载

`agy-soul` 采用**纯拷贝安装（Pure Copy）**到 `~/.gemini/config/plugins/agy-soul`，安装完成后无需保留源码目录，并支持在半屏面板或底部胶囊内直接查看三语精炼更新摘要并一键自动升级。

### 方式一：通过 AGY Market 市场安装（推荐）

如果你已安装 [AGY Market](https://github.com/azwosile/agy-market)，可在 AGY Market 侧边栏（`[AGY Market](sidecar://agy-market/market_pane/)`）直接搜索 **`agy-soul`** 或 **`Soul Studio`** 一键安全安装与更新；也可通过命令行安装：

```bash
npx --yes github:azwosile/agy-market add https://github.com/SparkBubble/agy-soul
```

### 方式二：通过 Git 克隆安装

```bash
git clone https://github.com/SparkBubble/agy-soul.git
cd agy-soul

# 1. 纯拷贝运行时文件安装到 ~/.gemini/config/plugins/agy-soul（默认即纯拷贝，等同 --copy）
node scripts/install.mjs

# 2. 查看当前安装与用户数据目录状态
node scripts/install.mjs --status
```

### 方式三：下载 Release 压缩包安装

1. 从 [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases) 下载最新 `agy-soul` 压缩包并解压。
2. 在解压后的目录中执行：

```bash
node scripts/install.mjs --copy
```

> 可选参数：可通过 `--plugins-dir <path>` 指定自定义插件安装目录（默认为 `~/.gemini/config/plugins`）；若目标路径已存在旧版符号链接安装，重装时会自动迁移为纯拷贝目录；若目标路径已存在非 `agy-soul` 同名目录/文件，脚本会安全中止，确认覆盖需显式追加 `--force`。

### 升级与热重载

- **面板通栏 / 胶囊一键智能升级（推荐）**：检测到上游新版本时，Soul Studio 会自动拉取 `releases.json` 三语精炼亮点（若跨越多版会自动智能聚合核心要点并支持展开中间版本），并在半屏面板顶部展开通栏更新气泡、同时点亮底部胶囊呼吸指示灯与 Popover 更新询问卡。点击 **立即更新** 即可自动下载、校验并锁安全替换运行时文件（零触碰 `~/.gemini/config/agy-soul/`）随后平滑重启 Sidecar；也可点击 **忽略此版本** 让双端同步静默直到更高版本发布。
- **手动命令行升级**：拉取或下载新版本后重新执行 `node scripts/install.mjs --copy`。
- **手动热重载（可选）**：若通过命令行手动覆盖了插件文件，在 Antigravity 的 **Plugins Manager**（或点击 `[agy-soul](customization://agy-soul)`）将 `agy-soul` **关闭再重新启用一次**，即可热重载 Sidecar 后端与前端页面，Hook 会在下一个新回合自动加载新代码，**无需重启 Antigravity**。

### 卸载

```bash
node scripts/install.mjs --uninstall
```

> 卸载仅移除插件安装路径（`~/.gemini/config/plugins/agy-soul`），**绝不会删除** `~/.gemini/config/agy-soul/` 中的任何角色卡、用户卡、关系备注、头像、历史备份或记忆日记。

---

## 快速上手

1. **零种卡清爽起步与编辑器空态暗色引导（Ghost Guide）**
   - 全新安装启动后初始为 **0 张示例卡**，告别多余模板污染（老版本升级时已有卡片绝不会被删除）。
   - 空态下的「装配」与「卡片」页直接提供 **「去人格集市挑一位搭档」** 与 **「手写我的第一张卡」** 快捷引导。
   - 新建空白卡片时，正文编辑器底层会浮现明暗主题自适应的 **暗色写作引导（Ghost Guide）**（按角色卡 / 用户卡及三语分别定制），一旦开始输入立即淡出隐去。
2. **打开 Soul Studio 的两种入口（三语实时同步）**
   - **右侧半屏 Aux Pane（`/`，唯一权威面板）**：在 Antigravity `2.37.0+` 点击会话右上角 `··· → Plugins → Soul Studio`（`2.36.x` 点击右侧面板 `+ → Soul Studio`），或在对话中输入「打开 Soul Studio 灵魂人格面板」并点击回复中的 [Soul Studio](sidecar://agy-soul/soul_studio/) 胶囊；右上角 `🌐 中文 ▾` 语言弹出菜单可在 **English / 简体中文 / 日本語** 之间一键切换，5 个精简一级标签（`装配` / `卡片` / `集市` / `记忆` / `设置`）一目了然。
   - **对话框底部状态栏小胶囊**（若宿主已开启 CDP）：点击输入框底部的状态胶囊，在浮层中一键切换**当前对话**的常用搭配、角色卡、用户卡、伴生/沉浸模式、暂停（OOC）、巩固灵魂，在新对话发送首条消息前预选人格（不污染项目/全局默认），或直接响应顶部更新询问卡。双端通过 `stateRevision` + SSE 严格实时同步。
3. **逛「人格集市（Soul Market）」发现并领养角色**
   - 点击一级 **集市** 标签即可直连零服务器 [`SparkBubble/agy-soul-cards`](https://github.com/SparkBubble/agy-soul-cards) 目录。
   - 默认筛选与当前界面语言匹配的卡片；开启 **「全部语言」** 开关可浏览全部社区卡片（缺当前语言时按 `zh-CN → en → ja` 自动回退展示）。支持按 **综合推荐 / 最多点赞 / 最新收录 / 轻盈 Token** 排序、透明试看完整 Prompt，并一键 **领养到卡片库** 或 **领养并立即用于本对话**。
   - 通过**链接导入**预览支持的 GitHub 卡片或目录。使用社区卡片前，请先读一遍正文。更新本地改过的卡片时，你可以选择**另存为新副本**或**备份原卡后覆盖更新**。
4. **Hero 灵魂卡、头像快捷坞、灵魂体量仪与历史回滚**
   - 「装配」页顶部为带 Canvas 采色 **头像氛围微光** 的 **Hero 灵魂卡**，紧邻 **收藏头像快捷切换坞**（最多 12 组）以及 `当前对话` / `当前项目` / `全局默认` 三级三态绑定控制。
   - 点击顶栏的 Token 数字，可以查看系统协议、角色卡、用户卡、关系备注和记忆各自的**预估用量**，也可以确认提示词是否已送达当前对话。
   - 在「卡片」里打开**历史**，可以预览和恢复每张卡最近的 20 份 Markdown 快照。面板保存改动、集市更新或恢复版本前都会备份旧文本。恢复时保留当前头像，图片本身没有版本历史。
   - **分享**可以导出两类卡片的 Markdown。角色卡还提供 `agy-soul-cards` 投稿模板，提交前请核对语言、作者和许可。分享用户卡前请检查其中的个人信息。
5. **灵魂记忆与对话原生造卡 / 记事**
   - 在聊天里请助手创建、润色卡片或写日记。内置技能会在改卡前备份原文。`memory-cli.mjs` 加上 `--conv <conversationId>` 就能按当前会话确定组合，也可以先用 `resolve --conv <conversationId> --json` 核对卡片 ID。命令行写入后，打开的「记忆」页会自动刷新。写到一半切换搭档，草稿会留在原组合。
   - 连续交流达到阈值（默认 10 轮）后，`Stop` Hook 会在「记忆」标签点亮柔和提示，方便随时在 **用户基础事实 / 羁绊核心印象 / 第一人称日记本** 三个视图中阅读、置顶、按标签筛选、编辑或删除。

---

## 文件格式参考

所有卡片与记忆均保存在 `~/.gemini/config/agy-soul/`，你可以直接在 Soul Studio 内编辑，也可以用任意文本编辑器打开修改。Frontmatter 字符串标量统一采用 JSON 双引号转义，兼容中文标点与引号；正文完全自由 Markdown，不限制标题层级，正文中的 `---` 分割线会原样保留。*（以下为格式示例；全新安装启动后默认 0 文件，待你新建或从集市领养后生成。）*

### 角色卡（`characters/<id>.md`）

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "示例角色"
tagline: "清晰、温和、注重效率的通用协作者"
avatar: ""
defaultMode: "companion"
anchor: "{{char}}：以清晰温和、直奔主题的口吻与 {{user}} 协作，给出条理分明的建议。"
tags:
  - "companion"
  - "coding"
createdAt: "2026-12-13T00:00:00.000Z"
updatedAt: "2026-12-13T00:00:00.000Z"
---

这里写自由 Markdown 人格正文，可描述性格底色、说话习惯与 2–3 句声线示例。

- 表达风格：自然、克制、逻辑清晰，称呼用户为 {{user}}。
- 协作习惯：讨论方案时先给结论再展开细节，遇到不确定之处主动确认边界。
```

### 用户卡（`users/<id>.md`）

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "示例用户"
tagline: "个人画像"
avatar: ""
tags:
  - "profile"
createdAt: "2026-12-13T00:00:00.000Z"
updatedAt: "2026-12-13T00:00:00.000Z"
---

- 常用语言：简体中文。
- 沟通偏好：喜欢结构清晰、开门见山的回复，必要时附带可执行示例。
```

### 关系备注（`pairs/<pairKey>.md`）

通常，组合名为 `<角色 ID>__<用户 ID>`。如果旧文件名能拆成多组合法 ID，面板会改用 `<角色 ID>@<用户 ID>`。运行 `node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json` 可核对实际的 `pairKey`。遇到重名的旧文件时，只有文件头中两个 ID 都匹配的关系备注才会载入。归属不明的旧印象和日记保留在原处，不再自动注入。在「记忆」中展开提示可查看旧文件位置，复制数据目录路径。请先核对内容，再把确认属于这对搭档的条目逐条复制到对应组合。

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---

双方约定在日常开发中保持简洁直接的协作节奏；遇到复杂架构决策时先列出备选方案再收敛。
```

### 第一人称日记条目（`memories/pairs/<pairKey>/journal.md`）

每条日记使用标准 HTML 注释头分隔（在 Markdown 预览中隐形、纯文本下清晰无歧义）：

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="架构,约定" conv="example01" -->
今天和示例用户一起梳理完项目的模块边界，对方很看重零依赖和可维护性。下次讨论新功能前，先确认是否真的有必要引入额外抽象。
```

---

## 目录结构与架构设计

### 用户数据目录（`~/.gemini/config/agy-soul/`）

可通过环境变量 `AGY_SOUL_DATA_DIR` 覆盖，使 Hook 与 Sidecar 共享同一份数据真相源：

```text
~/.gemini/config/agy-soul/
├── characters/                          # 模型人格卡（<id>.md）
├── users/                               # 用户画像卡（<id>.md）
├── pairs/                               # 角色 × 用户关系备注（<pairKey>.md）
├── avatars/                             # 本地头像（png/jpg/jpeg/webp/svg，<= 2MB）
├── backups/cards/                       # 卡片编辑/恢复前的带时间戳快照备份（每卡保留最近 20 份）
├── market-cache/                        # 人格集市本地缓存（仅 Sidecar/CLI 读写，Hook 永不读取）
│   ├── index.json                       # 缓存的 SparkBubble/agy-soul-cards 目录索引
│   ├── index.meta.json                  # 条件请求 ETag / Last-Modified 缓存元数据
│   ├── cards/<key>/<lang>.md            # 缓存的远端卡片 Markdown 正文
│   └── avatars/<slug>.<ext>             # 校验后的远端头像缓存
├── market-receipts.json                 # 集市领养来源与原始 SHA-256 回执（仅 Sidecar/CLI 读写）
├── memories/                            # 三层纯 Markdown 灵魂记忆
│   ├── shared/<user-id>.md              # 跨角色共享的用户基础事实
│   └── pairs/<pairKey>/
│       ├── core.md                      # 角色 × 用户隔离的核心印象与约定
│       └── journal.md                   # 角色第一人称日记流
├── runtime/<convId>.json                # 每会话 Hook 独占运行时状态（自动保留最近 200 条）
├── updates/                             # 更新缓存（releases-cache.json）、崩溃恢复日志与待清理旧文件
├── host-env.json                        # Sidecar 探测写入的宿主版本兼容缓存（Hook 只读）
├── bindings.json                        # 三级作用域绑定、新对话预选草稿与常用搭配收藏（仅 UI/CLI 写）
└── settings.json                        # 插件偏好设置（含语言、dismissedUpdateVersion 与自定义集市源）
```

### 插件仓库目录

```text
agy-soul/
├── plugin.json                          # 插件清单与元信息
├── hooks.json                           # 根级 Hook 注册（PreInvocation + Stop）
├── releases.json                        # 仅源码仓/CDN 读取的三语精炼更新清单（不进 RUNTIME_ENTRIES）
├── README.md / README.zh-CN.md / README.ja.md  # 三语文档
├── assets/logo.svg                      # 插件徽标
├── core/                                # 零依赖共享核心模块
│   ├── paths.mjs                        # 数据/集市路径、ID/路径白名单、跨平台路径与 SQLite 解析
│   ├── atomic-fs.mjs                    # 同目录临时文件原子写入、Windows 锁重试与防目录穿越校验
│   ├── yaml-md.mjs                      # 防截断纯 Markdown + 安全 YAML Frontmatter 解析器
│   ├── host-compat.mjs                  # 宿主版本探测、metadata 护盾与版本缓存
│   ├── updater.mjs                      # 上游 Release 检查、releases.json 跨版本摘要与锁安全自更新
│   ├── market.mjs                       # 零服务器人格集市引擎（多通道容灾、ETag/304、SHA-256、回执、URL 导入）
│   ├── store.mjs                        # 零种卡卡片/关系/头像/绑定/预选草稿/备份恢复/设置/运行时存储
│   ├── pairs.mjs                        # 关系备注、组合记忆路径与旧文件兼容
│   ├── resolver.mjs                     # 三级三态继承（含新对话草稿）解析与内容 SHA-256 指纹
│   ├── temporal.mjs                     # 本地时段与分段久别重逢低语生成
│   ├── compiler.mjs                     # 灵魂包编译、表里分层护盾、宏替换与分段 Token 体量估算
│   ├── delivery.mjs                     # 对话日志投递核验与真实生效状态判定
│   ├── memory.mjs                       # 三层记忆读写、预算裁剪与单次关键词闪回
│   └── i18n.mjs                         # 三语核心词典（默认 en / zh-CN / ja）
├── hooks/
│   ├── inject.mjs                       # PreInvocation 差分注入状态机（含宿主护盾与受控重试）
│   └── reflect-signal.mjs               # Stop 极速非阻塞反思计数器
├── sidecars/soul_studio/
│   ├── sidecar.json                     # 右侧半屏 Aux Pane (/) 视图声明
│   ├── main.mjs                         # Sidecar 服务、Token 鉴权、stateRevision 同步与 /api/* 业务接口
│   ├── host_bridge.mjs                  # 异步 /_sidecar/* 桥接与 EPIPE 守卫
│   ├── cdp_pill_bridge.mjs              # 可选 Zero-Enable Ephemeral CDP + 回环 HTTP/SSE 桥
│   ├── host_pill_script.mjs             # 宿主 .agy-composer-footer Shadow DOM 胶囊脚本（三语 + 更新提醒）
│   └── web/                             # 零打包原生前端（index.html / styles.css / app.mjs）
├── skills/soul/SKILL.md                 # 极薄 Skill（面板入口 / 人格集市 / 卡片写作 / 记事 CLI）
├── scripts/
│   ├── install.mjs                      # 纯拷贝安装 / 状态查看 / 卸载脚本
│   ├── card-cli.mjs                     # 零依赖卡片读取 / 保存 / 备份 / 回滚 / 绑定 CLI
│   └── memory-cli.mjs                   # 零依赖记忆 CLI（resolve、--conv 自动解析与错配防误写守卫）
├── test/                                # node:test 全自动单元测试套件
└── docs/                                # 实时架构、开发发版流程与平台实测笔记
    ├── ARCHITECTURE.md
    ├── WORKFLOW.md
    ├── SPIKE_NOTES.md
    └── PLAN.md
```

### 关键架构设计保障

- **单写者并发隔离**：`bindings.json`、`settings.json`、`host-env.json` 仅由 Sidecar/CLI 写入、Hook 只读；`market-receipts.json`、`market-cache/`、`backups/cards/` 与 `updates/` 仅由 Sidecar/CLI 读写（Hook 永不触碰）；`runtime/<convId>.json` 按会话分文件且仅由该会话 Hook 写入、Sidecar 只读；「巩固灵魂」通过递增 `bindings.json` 中的 `reanchorToken` 通知 Hook，彻底消除并发写竞态。
- **KV Cache 保护策略**：不碰 Layer 0、不挂常驻 MCP 工具；有效配置指纹刻意排除时间戳、重逢低语与轻锚点计数；同轮多次工具调用（`invocationNum > 0`）稳态零注入零写盘；旧日记闪回按条目 ID 在单会话内去重，最多触发一次。
- **安全护栏与 Fail-Open**：
  - `PreInvocation` 与 `Stop` 顶层全链路 `try/catch`，任何文件异常均静默返回 `{}` 并以 `0` 退出，绝不阻塞正常对话。
  - 所有 Sidecar 业务接口强制使用 `POST` + `X-Sidecar-Token` 校验；本地头像（`<= 2MB`）与集市远端资源（头像 `<= 300KB`、Markdown `<= 64KB`）严格执行魔数检查、HTTPS 域名白名单、私网/回环 IP 拦截、SHA-256 校验、安全 SVG 过滤与沙箱响应头（`X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'; sandbox`）。
  - 状态栏胶囊桥接仅绑定本机回环地址，严格校验 `Host` / `Origin` 防 DNS 重绑定与跨源访问，不持久化 CDP 连接。

---

## 开发、测试与校验

```bash
# 本次测试使用临时数据目录和空的对话数据库目录。
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  mkdir -p "$AGY_SOUL_DB_DIR"

  # 运行内置测试并严格校验安装副本，预期 findings 为空。
  node --test
  node scripts/install.mjs --copy --plugins-dir "$QA_DIR/plugins"
  agy plugin validate "$QA_DIR/plugins/agy-soul" --strict --json

  # 无需启动 Antigravity，即可预览 Soul Studio。按 Ctrl+C 停止服务。
  node sidecars/soul_studio/main.mjs --dev
)
```

更多架构细节、贡献发版流程与平台实测契约请参阅 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)、[docs/WORKFLOW.md](./docs/WORKFLOW.md) 与 [docs/SPIKE_NOTES.md](./docs/SPIKE_NOTES.md)，版本变更记录请参阅 [CHANGELOG.md](./CHANGELOG.md)。

---

## 常见问题与故障排查（FAQ）

<details>
<summary><strong>Q1：为什么全新安装 v1.0.0 后卡片库默认是空的，没有示例卡？</strong></summary>

自 `v1.0.0` 起，全新安装默认保持 0 张预置示例卡，避免无用模板占据列表。你可以在空态「装配」或「卡片」页一键前往 **人格集市** 领养角色，或直接点击新建卡片——编辑器正文内置了柔和的 **暗色写作引导（Ghost Guide）**，帮助你快速起笔且打字即隐。从旧版本升级绝不会删除你原有的任何卡片。
</details>

<details>
<summary><strong>Q2：我改过从「人格集市」领养的角色卡，之后集市更新会覆盖我的魔改吗？</strong></summary>

新领养的卡片会在 `market-receipts.json` 中记录正文、可编辑的头部字段和头像的指纹。哪怕只改了名字或锚点，更新时也会提示你选择**另存为新副本**或**备份原卡后覆盖更新**。未修改的卡片会先备份 Markdown 再更新。旧版记录若只有正文哈希，就只能识别正文改动。自定义头像需要单独留存。
</details>

<details>
<summary><strong>Q3：为什么对话框底部没有出现状态栏人格胶囊？</strong></summary>

对话框底部状态栏胶囊属于实验性可选增强，依赖 Antigravity 宿主启用了 `DevToolsActivePort` 或 `--remote-debugging-port`（或手动设置 `AGY_SOUL_CDP_PORT`）。若宿主未开启远程调试端口，胶囊桥接会自动静默待机，**不影响任何原生功能**——你仍可通过会话右上角 `··· → Plugins → Soul Studio`（2.36 点击右侧 `+`）或聊天区 `[Soul Studio](sidecar://agy-soul/soul_studio/)` 胶囊完整使用全部能力。若宿主已开启 CDP，请同时检查 Soul Studio「设置」中的状态栏胶囊开关是否开启。
</details>

<details>
<summary><strong>Q4：为什么写代码、写注释或提交 Git Commit 时没有角色口癖？</strong></summary>

默认的 `companion`（伴生）模式通过**表里分层护盾**提示模型，角色语气用于聊天，技术内容使用专业表达。实际输出仍由模型生成，提交前请照常检查。想沉浸式扮演时，可以在面板或胶囊里改成 `immersive`（沉浸）模式。
</details>

<details>
<summary><strong>Q5：更新插件代码后，Soul Studio 界面或接口没有立刻生效？</strong></summary>

Antigravity 会在启用插件时常驻运行 Sidecar 进程。若通过半屏 Soul Studio 面板或底部胶囊的一键更新完成升级，Sidecar 会自动平滑重启；若通过命令行执行 `node scripts/install.mjs --copy` 手动更新，只需在 **Plugins Manager** 中将 `agy-soul` **关闭再重新启用一次**即可热重载 Sidecar，无需重启整个 Antigravity 客户端；Hook 脚本则会在下一个新对话回合自动读取最新代码。
</details>

<details>
<summary><strong>Q6：为什么子代理或 Swarm Worker 没有继承我的全局角色卡？</strong></summary>

出于工程安全考虑，`settings.applyToSubagents` 默认为 `false`，用于防止后台执行构建、测试、文档整理的子代理被全局人格意外接管。如果你确实希望子代理也使用人格卡，可以在「设置」中开启该选项，或为指定会话手动绑定。
</details>

<details>
<summary><strong>Q7：卸载或升级插件会丢失我的角色卡、头像、备份和日记吗？</strong></summary>

绝不会。所有用户数据统一存储在插件安装目录之外的 `~/.gemini/config/agy-soul/`（或 `AGY_SOUL_DATA_DIR` 指定的目录），无论是升级覆盖还是 `node scripts/install.mjs --uninstall`，都不会触碰你的个人数据。
</details>

<details>
<summary><strong>Q8（Windows 故障排查）：中文/非 ASCII 用户名下 Sidecar 启动失败，报错 <code>'ELECTRON_RUN_AS_NODE' is not recognized</code></strong></summary>

这是 Google Antigravity 宿主本身在 Windows 非 ASCII 用户名下的上游缺陷（详见 [Issue #2](https://github.com/SparkBubble/agy-soul/issues/2)，感谢 `@RasakiSSS` 提供排查与解法）。Antigravity 生成的 `%APPDATA%\Antigravity\bin\agy-node.cmd` 使用 Unix 换行符（LF）并硬编码了 UTF-8 中文绝对路径，触发 Windows `cmd.exe` 解析多字节 `.cmd` 脚本时的偏移错位，导致 `set ` 被截断并报路径语法错误。

**临时解法（PowerShell 一键修复）**：将路径替换为纯 ASCII 环境变量 `%LOCALAPPDATA%`、改用 **ASCII + CRLF** 重写，并加上只读属性以防宿主下次启动覆写还原：

```powershell
$cmdPath = "$env:APPDATA\Antigravity\bin\agy-node.cmd"
$exePath = if (Test-Path "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe") {
    '%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe'
} else {
    '%ProgramFiles%\Antigravity\Antigravity.exe'
}

if (Test-Path $cmdPath) { attrib -R $cmdPath }
$content = "@echo off`r`nset ELECTRON_RUN_AS_NODE=1`r`n`"$exePath`" %*`r`n"
[System.IO.File]::WriteAllText($cmdPath, $content, [System.Text.Encoding]::ASCII)
attrib +R $cmdPath

# 验证：正常应输出 Node.js 版本号
& $cmdPath -v
```

确认 `& $cmdPath -v` 正常输出版本号后，重启 Antigravity（或重新启用 `agy-soul`）即可。若后续 Antigravity 更新并变更了安装路径，请先取消该文件的只读属性（`attrib -R "$env:APPDATA\Antigravity\bin\agy-node.cmd"`）后再重新执行。
</details>

---

## License

本项目基于 [MIT License](./LICENSE) 开源。Copyright © 2026 SparkBubble.
