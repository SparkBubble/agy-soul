# `agy-soul` · Soul Studio 灵魂人格插件

[![Release](https://img.shields.io/badge/release-v0.2.2-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#核心特性)

**[English](./README.md)** · 简体中文

为 **Google Antigravity** 打造的**零外部依赖、零前端打包、零常驻 MCP Token 开销**原生灵魂人格与记忆插件。

你可以用纯自由 Markdown 编写模型人格卡（Character）、用户画像卡（User）与双方关系备注，在「写代码零污染」与「鲜活稳定陪伴」之间自由切换，并跨对话积累人类可直接翻阅、编辑与 Git 备份的三层纯 Markdown 灵魂记忆和角色第一人称日记本。

---

## 核心特性

| 维度 | 核心能力 |
| :--- | :--- |
| **极简零负担架构** | 零 `npm install` 外部依赖、零前端构建打包、不注册任何常驻 MCP 工具、不修改 `rules/AGENTS.md`（Layer 0）。 |
| **纯自由 Markdown 卡片与对话原生造卡 CLI** | 角色卡、用户卡与「角色 × 用户」关系备注均采用纯自由 Markdown + JSON 转义 YAML Frontmatter；无固定章节束缚，保留正文 `---` 分割线，支持 `{{char}}` / `{{user}}` 宏替换与本地头像上传（`<= 2MB`，自动拒绝含脚本的不安全 SVG），并支持在对话中直接通过 `scripts/card-cli.mjs` + `skills/soul/SKILL.md` 让 Agent 根据想法或图片安全新建、备份并润色卡片。 |
| **三级作用域三态继承** | 按 `当前对话 > 当前项目 > 全局默认` 解析；每层支持「继承上级 / 显式恢复无卡原版 / 指定卡片」三态，支持最多 12 组常用搭配星标收藏、一键暂停（OOC）与巩固灵魂。 |
| **KV Cache 友好差分注入** | `PreInvocation` Hook 基于有效内容 SHA-256 指纹决策，仅在首轮、换卡、改卡、`/compact` 恢复或巩固灵魂时注入；稳态轮次保持 **0 注入**，同轮工具调用循环 **0 写盘**。 |
| **表里分层代码护盾** | 默认 `companion`（伴生模式）：对话口吻鲜活有性格，但写入源码、注释、技术文档、Git Commit、命令行与工具参数时 100% 专业干净、零角色污染；另提供 `immersive`（沉浸扮演模式）。 |
| **时间与久别重逢低语** | 完整注入时顺带附着本地时段语境；同一对话静默超过阈值（默认 4 小时）后附带 1 行轻柔重逢低语，绝不参与配置指纹计算。 |
| **三层纯 Markdown 记忆手账** | 跨角色共享的用户基础事实 + 按「角色 × 用户」隔离的核心印象与第一人称角色日记本；内置硬字符预算裁剪、关键词单次去重闪回、`Stop` Hook 零卡顿反思提醒与 `memory-cli.mjs`，**无需任何第三方 LLM API Key**。 |
| **双入口实时协同与注入落盘核验** | 收敛为**右侧半屏 Aux Pane（`/`）**（支持 2.37.0 右上角 `··· → Plugins`、2.36.0 右侧 `+` 及聊天胶囊 `[Soul Studio](sidecar://agy-soul/soul_studio/)`）与可选的**对话框底部状态栏小胶囊**；实时展示当前会话的注入状态与动作时机反馈（待注入 / 已核验 / 未落盘告警），并与半屏双向实时同步，面板内置一键检查更新与自动升级。 |

---

## 适用情况与运行前提

### 1. 支持环境

- **宿主应用**：Google Antigravity（全面兼容 **`2.37.0`** 与 **`2.36.0`**；内置宿主版本自动护盾，在 `2.37.0` 上自动降级为原生折叠块以绕开 `metadata` 缺陷，在 `2.36.x` 上保留行内轻徽章能力）。
- **Node.js**：`>= 22.5`（依赖内置 `node:sqlite` 与 `node:test`，推荐使用 **Node.js `v24+`**；项目本身零第三方 npm 包）。
- **操作系统**：Linux / macOS / Windows。
  - **统一用户数据目录**：全平台默认位于 `~/.gemini/config/agy-soul/`（可通过环境变量 `AGY_SOUL_DATA_DIR` 覆盖为任意路径）。
  - **状态栏胶囊 CDP 自动探测路径**（仅实验性胶囊使用）：优先读取环境变量 `AGY_SOUL_CDP_PORT`（或 `AGY_BROWSER_ACTIVE_PORT_FILE`），其次自动检查各平台 `DevToolsActivePort`：
    - Linux：`$XDG_CONFIG_HOME/Antigravity/DevToolsActivePort` 或 `~/.config/Antigravity/DevToolsActivePort`
    - macOS：`~/Library/Application Support/Antigravity/DevToolsActivePort`
    - Windows：`%LOCALAPPDATA%\Antigravity\User Data\DevToolsActivePort`、`%LOCALAPPDATA%\Antigravity\DevToolsActivePort` 或 `%APPDATA%\Antigravity\DevToolsActivePort`
    - 若上述文件不存在或对应端口未存活，再尝试本机回环探活 `127.0.0.1:9339`；全部未命中时静默待机。

### 2. 适用场景

- 希望在 Antigravity 中长期维持稳定角色人格搭档与个人画像，且偏好用纯 Markdown 维护设定、随时纳入 Git 同步备份的用户；
- 平时大量写代码、改配置，希望聊天交流保留角色性格、但产出的代码/注释/技术文档/Commit 保持绝对专业干净（伴生模式）的开发者；
- 希望跨对话沉淀长期事实、羁绊印象与第一人称角色日记，但不想配置第三方 API Key、也不想引入常驻 MCP Token 开销的用户。

### 3. 原生能力 vs 可选状态栏胶囊分级说明

| 能力层级 | 包含功能 | 侵入性与运行依赖 | 不可用时的表现 |
| :--- | :--- | :--- | :--- |
| **原生核心能力**<br>（开箱即用） | `PreInvocation` 差分注入（含 2.37.0 版本护盾与老会话自愈）、`Stop` 反思提醒、表里分层护盾、时间重逢低语、子代理守卫、右侧半屏 Aux Pane 面板（`/`，右上角 `··· → Plugins` / 2.36 右侧 `+` / 聊天区 `[Soul Studio](sidecar://agy-soul/soul_studio/)`）、记忆手账、`memory-cli.mjs` 与面板一键检查/自动更新 | **100% 零 DOM / CDP 侵入**，仅使用 Antigravity 官方 Hooks + Sidecar 机制 | 无需额外条件，安装启用即可完整使用 |
| **对话框底部状态栏胶囊**<br>（实验性可选增强） | 通过 Shadow DOM 在输入框底部状态栏（`.agy-composer-footer`）渲染当前会话人格状态胶囊与快捷浮层：实时追踪 `[data-cascade-id]`、一键切换当前对话常用搭配/角色卡/用户卡/模式/暂停/巩固灵魂、支持新对话发送首条消息前预选人格（不污染项目/全局默认），并可一键唤起半屏面板直达编辑/新建卡 | 采用 **Zero-Enable Ephemeral CDP + 本机回环 HTTP/SSE 桥接**；依赖宿主启用 `DevToolsActivePort` 或 `--remote-debugging-port`。**绝不修改 `app.asar`**、**不常驻占用 CDP WebSocket**、**不启用 `Runtime.enable`/`Page.enable`** | 未检测到 CDP 时自动 **Fail-Open 静默待机**，零报错、不影响任何原生能力；亦可在 Soul Studio「设置」中随时一键关闭并彻底卸载 DOM |

### 4. 不适用与设计边界

- **默认不接管子代理 / Swarm Worker**：`settings.applyToSubagents` 默认为 `false`，通过只读 `node:sqlite` 检查会话元数据拦截子代理，防止后台工程子代理被全局人格误染（如确有需求，可在设置中开启，或为特定子会话显式绑定卡片）。
- **不替代重型外部向量数据库 / RAG**：记忆系统聚焦于人类可读可改的纯 Markdown 手账（预算裁剪 + 关键词/标签单次闪回），而非百万级文档的语义向量检索。
- **宿主专属**：深度依赖 Google Antigravity 原生 `PreInvocation` / `Stop` Hook 与 Sidecar Web UI 协议，不适用于无同类原生扩展机制的客户端。

---

## 快速安装、升级与卸载

`agy-soul` 采用**纯拷贝安装（Pure Copy）**到 `~/.gemini/config/plugins/agy-soul`，安装完成后无需保留源码目录，并支持在半屏面板内一键检查并自动升级到最新上游版本。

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

- **面板内一键升级（推荐）**：点击半屏 **Soul Studio** 顶栏更新按钮或在「设置」中点击「检查更新」，检测到新版本后可一键下载、校验并自动替换插件运行时文件（零触碰 `~/.gemini/config/agy-soul/` 用户数据），随后自动热重启 Sidecar。
- **手动命令行升级**：拉取或下载新版本后重新执行 `node scripts/install.mjs --copy`。
- **手动热重载（可选）**：若通过命令行手动覆盖了插件文件，在 Antigravity 的 **Plugins Manager**（或点击 `[agy-soul](customization://agy-soul)`）将 `agy-soul` **关闭再重新启用一次**，即可热重载 Sidecar 后端与前端页面，Hook 会在下一个新回合自动加载新代码，**无需重启 Antigravity**。

### 卸载

```bash
node scripts/install.mjs --uninstall
```

> 卸载仅移除插件安装路径（`~/.gemini/config/plugins/agy-soul`），**绝不会删除** `~/.gemini/config/agy-soul/` 中的任何角色卡、用户卡、关系备注、头像或记忆日记。

---

## 快速上手

1. **首次自动播种（极简中立，可随意删改）**
   首次打开 Soul Studio 或触发 Hook 时，插件会在 `~/.gemini/config/agy-soul/` 自动创建 2 张极简中立示例卡：
   - 角色卡：`characters/example-character.md`（`示例角色`）
   - 用户卡：`users/example-user.md`（`示例用户`）

   你可以直接编辑、克隆或删除它们；删掉后受 `settings.json` 中的 `seededExamples: true` 保护，**不会再次自动重生**。
2. **打开 Soul Studio 的两种入口**
   - **右侧半屏 Aux Pane（`/`，唯一权威面板）**：在 Antigravity `2.37.0+` 点击会话右上角 `··· → Plugins → Soul Studio`（`2.36.x` 点击右侧面板 `+ → Soul Studio`），或在对话中输入「打开 Soul Studio 灵魂人格面板」并点击回复中的 [Soul Studio](sidecar://agy-soul/soul_studio/) 胶囊；适合编辑卡片、配置当前对话/当前项目/全局默认作用域、翻阅记忆手账与检查更新。
   - **对话框底部状态栏小胶囊**（若宿主已开启 CDP）：直接点击输入框底部的状态胶囊，在弹出菜单中一键切换**当前对话**的常用搭配、角色卡、用户卡、伴生/沉浸模式、暂停（OOC）、巩固灵魂，或在新对话发送首条消息前预选人格（不污染项目/全局默认），也可一键展开半屏面板直达编辑/新建卡片。小胶囊与半屏面板通过 `stateRevision` + SSE 严格双向实时同步。
3. **作用域三态继承、独立扮演模式与常用搭配**
   - 顶栏状态卡始终对应**当前对话**（或新对话预选草稿），与状态栏小胶囊一一镜像；下方「装配」页按 `当前对话` / `当前项目` / `全局默认` 分别提供卡片与**扮演模式**三态选择（`继承上级` / `无卡原版` / 指定卡片或模式）。
   - 将常用组合星标收藏（最多 12 组），随时一键切换双卡与工作模式。
   - 顶部实时显示估算 Token 体量与完整灵魂包预览；临时需要原版中立回复可一键 **暂停（OOC）**；长对话若感觉角色声线变淡，可点击 **巩固灵魂** 在下一轮触发完整重注。
4. **记忆手账与对话中自然记事**
   - 在对话中直接说「记住这件事」「写进你的日记」「记下我的偏好」，角色会通过 `skills/soul/SKILL.md` 指引调用 `scripts/memory-cli.mjs`，以**角色第一人称口吻**写入手账并打上标签，无需任何第三方 API Key。
   - 连续交流达到阈值（默认 10 轮）后，`Stop` Hook 会在面板「记忆手账」标签点亮柔和提示，方便你在合适时机整理回忆。
   - 随时可在 Soul Studio「记忆手账」中切换 **用户基础事实 / 羁绊核心印象 / 第一人称日记本** 三个视图进行阅读、置顶、标签筛选、直接编辑或删除。

---

## 文件格式参考

所有卡片与记忆均保存在 `~/.gemini/config/agy-soul/`，你可以直接在 Soul Studio 内编辑，也可以用任意文本编辑器打开修改。Frontmatter 字符串标量统一采用 JSON 双引号转义，兼容中文标点与引号；正文完全自由 Markdown，不限制标题层级，正文中的 `---` 分割线会原样保留。

### 角色卡（`characters/example-character.md`）

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "示例角色"
tagline: "清晰、温和、注重效率的通用协作者示例"
avatar: ""
defaultMode: "companion"
anchor: "{{char}}：以清晰温和、直奔主题的口吻与 {{user}} 协作，给出条理分明的建议。"
tags:
  - "example"
  - "companion"
createdAt: "2026-11-29T00:00:00.000Z"
updatedAt: "2026-11-29T00:00:00.000Z"
---

这是一张极简示例角色卡，你可以直接在 Soul Studio 中修改、克隆或删除。

- 表达风格：自然、克制、逻辑清晰，称呼用户为 {{user}}。
- 协作习惯：讨论方案时先给结论再展开细节，遇到不确定之处主动确认边界。
```

### 用户卡（`users/example-user.md`）

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "示例用户"
tagline: "个人画像示例（可按需修改或删除）"
avatar: ""
tags:
  - "example"
createdAt: "2026-11-29T00:00:00.000Z"
updatedAt: "2026-11-29T00:00:00.000Z"
---

- 常用语言：简体中文。
- 沟通偏好：喜欢结构清晰、开门见山的回复，必要时附带可执行示例。
```

### 关系备注（`pairs/example-character__example-user.md`）

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-11-29T00:00:00.000Z"
---

双方约定在日常开发中保持简洁直接的协作节奏；遇到复杂架构决策时先列出备选方案再收敛。
```

### 第一人称日记条目（`memories/pairs/example-character__example-user/journal.md`）

每条日记使用标准 HTML 注释头分隔（在 Markdown 预览中隐形、纯文本下清晰无歧义）：

```markdown
<!-- soul-entry id="m_20261129_1030_a1b2" date="2026-11-29" pinned="true" tags="架构,约定" conv="example01" -->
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
├── pairs/                               # 角色 × 用户关系备注（<char-id>__<user-id>.md）
├── avatars/                             # 本地头像（png/jpg/jpeg/webp/svg，<= 2MB）
├── memories/                            # 三层纯 Markdown 灵魂记忆
│   ├── shared/<user-id>.md              # 跨角色共享的用户基础事实
│   └── pairs/<char-id>__<user-id>/
│       ├── core.md                      # 角色 × 用户隔离的核心印象与约定
│       └── journal.md                   # 角色第一人称日记流
├── runtime/<convId>.json                # 每会话 Hook 独占运行时状态（自动保留最近 200 条）
├── host-env.json                        # Sidecar 探测写入的宿主版本兼容缓存（Hook 只读）
├── bindings.json                        # 三级作用域绑定、新对话预选草稿与常用搭配收藏（仅 UI/CLI 写）
└── settings.json                        # 插件偏好设置
```

### 插件仓库目录

```text
agy-soul/
├── plugin.json                          # 插件清单与元信息
├── hooks.json                           # 根级 Hook 注册（PreInvocation + Stop）
├── assets/logo.svg                      # 插件徽标
├── core/                                # 零依赖共享核心模块
│   ├── paths.mjs                        # 数据目录、ID/路径白名单与 SQLite 路径解析
│   ├── atomic-fs.mjs                    # 同目录临时文件原子写入与防目录穿越校验
│   ├── yaml-md.mjs                      # 防截断纯 Markdown + 安全 YAML Frontmatter 解析器
│   ├── host-compat.mjs                  # 宿主版本探测、2.37.0 metadata 护盾与版本缓存
│   ├── updater.mjs                      # 零依赖上游 GitHub Release 检查与原子自更新
│   ├── store.mjs                        # 卡片/关系/头像/绑定/预选草稿/设置/运行时读写与首次播种
│   ├── resolver.mjs                     # 三级三态继承（含新对话草稿）解析与内容 SHA-256 指纹
│   ├── temporal.mjs                     # 本地时段与久别重逢低语生成
│   ├── compiler.mjs                     # 灵魂包编译、表里分层护盾、宏替换与 Token 估算
│   ├── memory.mjs                       # 三层记忆读写、预算裁剪与单次关键词闪回
│   └── i18n.mjs                         # 中英双语词典（默认 en / zh-CN）
├── hooks/
│   ├── inject.mjs                       # PreInvocation 差分注入状态机（含 2.37.0 护盾与自愈）
│   └── reflect-signal.mjs               # Stop 极速非阻塞反思计数器
├── sidecars/soul_studio/
│   ├── sidecar.json                     # 右侧半屏 Aux Pane (/) 视图声明
│   ├── main.mjs                         # Sidecar 服务、Token 鉴权、stateRevision 同步与 /api/* 业务接口
│   ├── host_bridge.mjs                  # 异步 /_sidecar/* 桥接与 EPIPE 守卫
│   ├── cdp_pill_bridge.mjs              # 可选 Zero-Enable Ephemeral CDP + 回环 HTTP/SSE 桥
│   ├── host_pill_script.mjs             # 宿主 .agy-composer-footer Shadow DOM 胶囊脚本
│   └── web/                             # 零打包原生前端（index.html / styles.css / app.mjs）
├── skills/soul/SKILL.md                 # 极薄 Skill（面板入口 / 卡片写作 / 记事 CLI）
├── scripts/
│   ├── install.mjs                      # 纯拷贝安装 / 状态查看 / 卸载脚本
│   └── memory-cli.mjs                   # 零依赖记忆读写 CLI
├── test/                                # node:test 全自动单元测试套件
└── docs/                                # 架构设计与平台实测笔记
    ├── PLAN.md
    └── SPIKE_NOTES.md
```

### 关键架构设计保障

- **单写者并发隔离**：`bindings.json` 仅由 Sidecar/CLI 写入、Hook 只读；`runtime/<convId>.json` 按会话分文件且仅由该会话 Hook 写入、Sidecar 只读；「巩固灵魂」通过递增 `bindings.json` 中的 `reanchorToken` 通知 Hook，彻底消除并发写竞态。
- **KV Cache 保护策略**：不碰 Layer 0、不挂常驻 MCP 工具；有效配置指纹刻意排除时间戳、重逢低语与轻锚点计数；同轮多次工具调用（`invocationNum > 0`）稳态零注入零写盘；旧日记闪回按条目 ID 在单会话内去重，最多触发一次。
- **安全护栏与 Fail-Open**：
  - `PreInvocation` 与 `Stop` 顶层全链路 `try/catch`，任何文件异常均静默返回 `{}` 并以 `0` 退出，绝不阻塞正常对话。
  - 所有 Sidecar 业务接口强制使用 `POST` + `X-Sidecar-Token` 校验；头像上传校验魔数与 `<= 2MB`，读取严格白名单防路径穿越。
  - 状态栏胶囊桥接仅绑定本机回环地址，严格校验 `Host` / `Origin` 防 DNS 重绑定与跨源访问，不持久化 CDP 连接。

---

## 开发、测试与校验

```bash
# 1. 运行全部内置单元测试（使用 Node.js 原生 node:test，无需安装依赖）
node --test

# 2. 独立启动 Soul Studio 开发服务器（无需 Antigravity 宿主，自动提供本地 dev shim）
node sidecars/soul_studio/main.mjs --dev

# 3. 严格校验插件清单、徽标、Hook、Sidecar 与 Skill（预期退出码 0 且 findings 为空）
agy plugin validate . --strict --json
```

更多架构细节与平台实测契约请参阅 [docs/PLAN.md](./docs/PLAN.md) 与 [docs/SPIKE_NOTES.md](./docs/SPIKE_NOTES.md)，版本变更记录请参阅 [CHANGELOG.md](./CHANGELOG.md)。

---

## 常见问题（FAQ）

<details>
<summary><strong>Q1：为什么对话框底部没有出现状态栏人格胶囊？</strong></summary>

对话框底部状态栏胶囊属于实验性可选增强，依赖 Antigravity 宿主启用了 `DevToolsActivePort` 或 `--remote-debugging-port`（或手动设置 `AGY_SOUL_CDP_PORT`）。若宿主未开启远程调试端口，胶囊桥接会自动静默待机，**不影响任何原生功能**——你仍可通过会话右上角 `··· → Plugins → Soul Studio`（2.36 点击右侧 `+`）或聊天区 `[Soul Studio](sidecar://agy-soul/soul_studio/)` 胶囊完整使用全部能力。若宿主已开启 CDP，请同时检查 Soul Studio「设置」中的状态栏胶囊开关是否开启。
</details>

<details>
<summary><strong>Q2：为什么写代码、写注释或提交 Git Commit 时没有角色口癖？</strong></summary>

这是默认 `companion`（伴生模式）内置的**表里分层护盾（Artifact Purity Shield）**：自然语言回复会保持鲜活的角色性格，但所有代码文件、注释、技术文档、命令行与工具参数都会保持 100% 专业干净。若你在纯聊天/剧情场景希望完全沉浸扮演，可在面板或状态栏一键切换到 `immersive`（沉浸模式）。
</details>

<details>
<summary><strong>Q3：更新插件代码后，Soul Studio 界面或接口没有立刻生效？</strong></summary>

Antigravity 会在启用插件时常驻运行 Sidecar 进程。若通过半屏 Soul Studio 面板内的一键更新完成升级，Sidecar 会自动平滑重启；若通过命令行执行 `node scripts/install.mjs --copy` 手动更新，只需在 **Plugins Manager** 中将 `agy-soul` **关闭再重新启用一次**即可热重载 Sidecar，无需重启整个 Antigravity 客户端；Hook 脚本则会在下一个新对话回合自动读取最新代码。
</details>

<details>
<summary><strong>Q4：为什么子代理或 Swarm Worker 没有继承我的全局角色卡？</strong></summary>

出于工程安全考虑，`settings.applyToSubagents` 默认为 `false`，用于防止后台执行构建、测试、文档整理的子代理被全局人格意外接管。如果你确实希望子代理也使用人格卡，可以在「设置」中开启该选项，或为指定会话手动绑定。
</details>

<details>
<summary><strong>Q5：卸载或升级插件会丢失我的角色卡、头像和日记吗？</strong></summary>

绝不会。所有用户数据统一存储在插件安装目录之外的 `~/.gemini/config/agy-soul/`（或 `AGY_SOUL_DATA_DIR` 指定的目录），无论是升级覆盖还是 `node scripts/install.mjs --uninstall`，都不会触碰你的个人数据。
</details>

---

## License

本项目基于 [MIT License](./LICENSE) 开源。Copyright © 2026 SparkBubble.
