<img src="./assets/logo.svg" alt="" width="72" align="right">

# Soul Studio 灵魂人格 · agy-soul

[![Release](https://img.shields.io/badge/release-v1.1.0--rc.1-blue.svg)](https://github.com/SparkBubble/agy-soul/releases/tag/v1.1.0-rc.1)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#install)

[English](./README.md) · 简体中文 · [日本語](./README.ja.md)

**Soul Studio** 是 Google Antigravity 的角色卡和记忆插件。

角色卡设定 AI 如何回应，用户卡记录你的偏好。角色可以在聊天中记下约定、回看以前说过的话，用自己的口吻写日记。卡片、记忆和原文副本保存在本机。

[安装](#install) · [快速开始](#first-chat) · [卡片与集市](#cards) · [记忆](#memory) · [升级与卸载](#upgrade) · [常见问题](#help) · [版本记录](https://github.com/SparkBubble/agy-soul/blob/v1.1.0-rc.1/CHANGELOG.md)

<a id="install"></a>

## 安装

支持 Linux、macOS 和 Windows。需要 **Node.js 22.5 或更高版本**，推荐 Node 24 及以上。无需安装 npm 依赖或构建前端。

**公开测试版。** 建议先备份 `~/.gemini/config/agy-soul/` 或自定义数据目录。通过 AGY Market 安装的用户请继续使用市场更新。直接覆盖安装可能导致市场安装记录丢失，或出现两份插件。

在 [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases/tag/v1.1.0-rc.1) 下载 `agy-soul-v1.1.0-rc.1.tar.gz` 和对应的 `.sha256` 文件。校验并解压后，在 `plugin.json` 所在目录运行以下命令。

```bash
node scripts/install.mjs --copy
node scripts/install.mjs --status
```

默认安装到 `~/.gemini/config/plugins/agy-soul/`。如果插件未启用，在 **Plugins Manager** 中启用 **agy-soul**。

<details>
<summary>文件校验、插件市场和源码安装</summary>

在下载目录执行校验。Windows 上请将输出与 `.sha256` 文件中的哈希值比对。校验失败时重新下载。

| 平台 | 校验命令 |
| --- | --- |
| Linux | `sha256sum -c agy-soul-v1.1.0-rc.1.tar.gz.sha256` |
| macOS | `shasum -a 256 -c agy-soul-v1.1.0-rc.1.tar.gz.sha256` |
| Windows PowerShell | `Get-FileHash .\agy-soul-v1.1.0-rc.1.tar.gz -Algorithm SHA256` |

使用 [AGY Market](https://github.com/azwosile/agy-market) 的用户可以搜索 **agy-soul** 安装。更新和卸载请用同一市场。

从源码安装本次测试版时，请指定对应的 RC 标签。

```bash
git clone --branch v1.1.0-rc.1 --depth 1 https://github.com/SparkBubble/agy-soul.git
cd agy-soul
node scripts/install.mjs --copy
```

`--plugins-dir <path>` 指定安装目录的上一级。脚本会把旧版符号链接换成普通副本，保留链接指向的源码。遇到无关文件或 Git 仓库时，请核对目标路径。

</details>

<a id="first-chat"></a>

## 快速开始

1. 在对话右上角点 **··· → Plugins → Soul Studio**。Antigravity 2.36 从右侧面板的 **+ → Soul Studio** 进入。点顶栏的 **🌐 EN** 可切换到简体中文或日语。
2. 新装时卡片库为空。选一种方式添加角色。
   - **使用社区卡**　到 **集市** 预览，点 **领养并立即用于本对话**。
   - **自己写卡**　到 **卡片** 新建模型人格卡，填写名称和正文。点 **保存卡片**，再选 **用于本对话**。空白对话选 **为首条消息预选**，默认保留 30 分钟。
3. 发一条消息，到 **装配** 查看生效的卡片。点顶栏的 Token 数字可查看提示词、预估用量和送达状态。预览显示按当前设置生成的完整提示，实际送达情况请看核验状态。

只选角色卡也能拥有完整记忆。只选用户卡时，Gemini 可以自动补充和修正共享事实，不写日记、印象，也不保存对话副本。

面板、胶囊和快捷菜单优先使用 Antigravity 的字体。缺少相应字体或字形时，会按界面语言选用系统字体。

**设置 → 面板配色** 默认选中 **跟随宿主**。宿主背景透明或半透明时，面板会自动使用实色背景。也可以固定为 **深色** 或 **浅色**，聊天区和输入框下方的胶囊仍沿用宿主配色。

### 选卡与聊天

- **装配** 按当前对话、当前项目、全局默认的顺序，分别确定角色卡和用户卡。选 **继承上级** 跟随上一级，选 **无卡原版** 清空对应卡位。最多可收藏 12 组搭配。
- 在编辑器点 **用于本对话** 或用输入框下方的胶囊选卡，只会改变当前对话的选择。编辑卡片正文会影响所有使用这张卡的对话。可在 **设置** 中关闭胶囊。
- **聊天** 时，角色按卡片设定自然地用第一人称交流，延续剧情。你说什么、做什么由你决定。随时可以要求退出剧情或切换到专业语气。只选用户卡时，助手会按你的偏好交流。
- **技术产物护盾（Artifact Purity Shield）** 默认要求模型在代码、注释、技术文档、报告、配置、提交说明、命令、工具参数和进度摘要中保持专业表达。创作和角色日记的正文保留相应文风。

**升级旧卡**　原有卡片、收藏和会话选择仍可使用。对说话风格和扮演方式的要求可以直接写在卡片正文中。集市按编程、创意和助手分类。

<a id="cards"></a>

## 卡片与集市

**集市** 默认展示[社区卡库](https://github.com/SparkBubble/agy-soul-cards)中有当前语言版本的卡，官方卡排在前面。选 **全部语言** 可扩大范围。也可以粘贴 GitHub 链接，预览 Markdown 文件或含 `meta.json`、`card.<lang>.md` 的目录。卡片正文会成为模型指令，领养前请先阅读。只想保存时选 **领养到卡片库**。

- **写卡**　在 **卡片** 里直接编辑 Markdown，或在聊天里提供描述或图片，请助手起草。头像支持 PNG、JPEG、WebP 和受限 SVG，最大 2 MiB。
- **恢复**　每张卡在 **历史** 中最多保留 20 份 Markdown 快照。恢复前会备份当前文字，头像不变。旧头像请单独备份。
- **分享**　两类卡都能复制 Markdown。角色卡还可导出投稿模板，具体步骤见[投稿指南](https://github.com/SparkBubble/agy-soul-cards/blob/main/CONTRIBUTING.md)。分享前请检查个人信息、许可和头像来源。导出不会自动发布。

<details>
<summary>更新和编辑冲突</summary>

预览后源文件有变化，需要重新确认。更新时，插件会比对正文、可编辑的头部字段和头像。较早领养的卡可能只能比对正文。出现冲突时，可另存副本或先备份再覆盖。

在别处改过同一张卡时，先对照两版，再选 **另存副本** 或 **备份并覆盖文本**。原卡已删除时，仍可用新 ID 保存打开的草稿。

</details>

<a id="memory"></a>

## 记忆

在 **记忆** 里切换卡片只改变浏览对象。点 **跟随当前对话** 可回到当前组合。要更换聊天实际使用的卡片，请到 **装配**。

**从旧版升级**　新库 `memory-v2/` 从空白开始。旧库 `memories/` 原样保留。想沿用旧记忆时，在右侧面板点 **复制迁移请求**，在使用相应卡片的聊天里粘贴并发送。也可以日后直接说“请把当前卡片的旧记忆迁过来”。只复制能确定归属的基础事实、印象和日记，跳过冲突并保留原件。关掉提示不会删除资料。卡片、装配和关系备注继续生效。

**记忆如何工作**　对话中的模型自行决定何时记录、查证、修正和提起往事。例如，周五有演讲，后续对话中角色可以询问结果。角色也可以回看以前的对话，补写第一人称日记。插件不会为记忆在后台调用模型。宿主可能显示工具调用或请求执行权限。

| 在「记忆」里查看 | 谁能用到 |
| --- | --- |
| **日记、印象**　角色的日记、偏好、习惯、个人信息、主观印象、关系变化、约定、进展和跟进事项 | 同一角色与用户的组合。只装角色时使用独立的“默认用户”。换成用户卡不会自动合并 |
| **事实**　手写资料，以及 Gemini 从你明确说过的内容中选出的适合共享的个人资料 | 使用同一用户卡的所有角色，只用用户卡也可用 |
| **记录**　搜索、展开和清理本机的聊天副本 | 同一身份和工作区。没有可靠工作区时按对话隔离。项目记录留在项目中，关系记忆可以跨项目 |

在 **事实** 页点右上角 **补充事实** 可追加手写内容。自动事实可以逐条编辑或删除。共享事实使用中性表述，同一用户卡下的其他角色看不到来源对话。角色自己的理解留在印象里。模型可能误判，涉及个人隐私的内容请按需核对。

**本机副本默认开启。** 开着记忆并使用角色卡时，插件尝试保存可核验的可见提问和最终回复，使用本机明文。工具结果、内部思考和系统提示不属于归档内容。敏感信息过滤可能有遗漏。删除 Antigravity 聊天后，已保存的副本仍在，当前模型能按需读取摘录。日志缺失、过长或未及时复制会造成空缺，不保证完整备份。

- **设置** 可单独关闭聊天副本，保留日记和主动记录。也可关闭整个记忆功能，或在 **记忆** 暂停本次对话。原有文件保留，卡片和关系备注照常生效。已经进入模型上下文的文字无法撤回。
- **不再提起** 会将该条目设为静默。删除一条自动记忆后，原文仍可搜索。从 **记录** 删除副本会一起移除引用它的自动记忆，不影响手写内容、旧库和宿主聊天。
- 打开 **印象**，点右上角 **添加印象** 追加一条手写内容。用卡片上的 **编辑** 修改原文。日记卡片的 **来源** 可打开关联原文，多条来源按日期选择。**细节** 显示写作时间、事件日期和编辑等操作。旧日记只显示已有日期。
- **启用记忆** 后，角色可回顾往事、提起共同经历、跟进近况。这三项共用记忆总开关。角色不会定时发送消息。
- **日记记录详细程度** 可选简略或详细，默认详细。近期角色日记和手写日记分别计数，默认各 5 篇，可设为 0–30 篇。置顶日记和共同经历单独选取。
- **单次记忆载入上限** 默认 10,000 字符，可在设置里调到 200–32,000 字符。角色卡、用户卡和关系备注单独计算。长期偏好、当前项目的决定和与问题相关的旧印象会优先载入。未载入的内容仍可检索。
- 未指定日期时，默认在记录 6 小时后才考虑首次跟进。角色提起并登记后，同一事项至少间隔 7 天再跟进。临时印象默认有效 30 天，到期后仍可查看。调整时间不会重排已有日期。整理提醒默认关闭。
- [Turbo 模式](https://antigravity.google/docs/permissions/)下，Gemini 可以直接运行两个脚本。Turbo 会关闭所有终端命令的沙盒。其他模式下，可以在 Soul Studio 的 **设置 → 命令授权** 复制所需命令，再到 Antigravity 的 **Settings → Permissions → Advanced → Tool permissions → Terminal commands** 配置。
- 启用卡片后，Soul Studio 会只读核对 Antigravity 全局配置中这两个脚本的命令前缀。匹配当前安装路径时，新对话中的 Gemini 会直接申请在沙盒外运行对应脚本。Windows 等要求完整匹配命令的环境仍可能弹出确认框。
- 未匹配时，Gemini 会在首次使用前单独运行对应脚本，不带参数。如果[沙盒](https://antigravity.google/docs/sandbox/)限制了访问，Gemini 会说明原因，等你同意后再申请授权。选择 **Always Allow** 前，请确认前缀为 `node` 加脚本完整路径。授权可涵盖该脚本的全部操作，包括 `card-cli.mjs` 的卡片编辑和恢复，或 `memory-cli.mjs` 的记忆迁移和删除。请勿单独放行 `node`。Antigravity 仍可能再次询问。
- 检测到记忆访问失败时，胶囊显示 **!**，面板显示 **记忆访问失败**。点击 **命令授权** 可查看说明。读取成功后清除读取提示，写入成功后清除两类提示。

**关闭面板前先保存。** 面板开着时，切换对话或后台刷新会把草稿留给原组合。日记冲突可选 **另存为新日记**。关系备注、用户基础事实和核心印象没有自动历史版本，覆盖前请先合并改动。

备份时复制整个 `~/.gemini/config/agy-soul/`。自定义 `AGY_SOUL_DATA_DIR` 时，确保 Antigravity、钩子和终端指向同一目录。选用的内容可能进入模型上下文。集市和更新检查会联网，面板不会代发消息。

<details>
<summary>Markdown 文件示例与只读查询</summary>

以下路径相对于数据目录。元数据从首行开始，字符串用 JSON 双引号。卡片 ID 与去掉扩展名的文件名一致，格式为 `^[a-z0-9][a-z0-9_-]{0,63}$`，创建后不可更改。正文是自由 Markdown，支持分隔线及 `{{char}}`、`{{user}}` 占位符。

`characters/example-character.md`

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "编程助手"
---
你是 {{char}}，负责协助 {{user}} 排查问题。

---

先给出复现步骤，再解释原因。
```

`users/example-user.md`

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "开发者"
---
我习惯先看一个最小示例。
```

`pairs/example-character__example-user.md`

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---
我们约好每次修复后都补一个回归测试。
```

`memory-v2/pairs/example-character__example-user/journal.md`

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="调试" conv="example01" -->
今天我和开发者修复了分页问题，补上了整页数据的测试。
```

手写事实保存在 `memory-v2/shared/<userId>.md`，自动事实保存在 `memory-v2/shared/<userId>.facts.json`，核心印象保存在 `memory-v2/pairs/<pairKey>/core.md`。

在插件目录下，将 `<conversationId>` 换成会话 ID，核对 `active`、`characterId`、`userId` 和 `pairKey`。缺少项目路径时给 `resolve` 加上 `--workspace "<path>"`。输出可能含个人信息，请勿原样公开。

```bash
node scripts/card-cli.mjs list --json
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

</details>

<a id="upgrade"></a>

## 升级与卸载

**测试版更新与回退。** 即使已安装 RC，插件也只提醒正式版更新。后续 RC 需从 GitHub 手动安装。v1.1.0 正式发布后可在插件内直接升级，试用期间的记忆会保留。需要回退时，下载 [v1.0.3 安装包](https://github.com/SparkBubble/agy-soul/releases/tag/v1.0.3)，用相同的脚本安装。新旧版本分别读取各自的记忆库，两者不会自动同步。

安装、升级和卸载均保留用户数据。Soul Studio 启动后会自动检查更新，随后每 30 分钟检查一次。检查失败时，1 分钟后会再试一次。何时安装由你决定。

如果没看到预期的更新，打开 **设置 → 检查更新**。在 v1.0.2 中，这也能跳过 6 小时的缓存。忽略某个版本后，后续新版本仍会提醒。

- **插件市场安装**　回原市场更新或卸载，避免另装一份。
- **脚本安装**　在面板或胶囊点 **立即更新**。从 v0.1.0 升级或补齐旧版遗漏的文件，请[重新安装发布包](#install)。
- **用脚本卸载**　在解压目录或源码目录运行 `node scripts/install.mjs --uninstall`。如用过 `--plugins-dir`，请传入相同路径。

<a id="legacy-pairs"></a>

<details>
<summary>「记忆」提示有旧文件</summary>

旧文件名 `dev__team__alpha` 可能对应两个组合。新版分别用 `dev__team@alpha` 和 `dev@team__alpha`。大多数组合仍用 `<角色 ID>__<用户 ID>`。

1. 备份整个数据目录，在 **记忆** 中展开提示查看旧路径。
2. 到 **装配** 或用 `resolve` 核对两个 ID。旧关系备注仅在两个 ID 都匹配且无新版备注时读取。
3. 将确认归属的印象和日记逐条复制到对应组合。无法确认的文件留在原处，不会自动带入对话。

</details>

<a id="help"></a>

## 常见问题

- **选卡未生效**　先在 **装配** 检查选卡和暂停状态。发消息后仍显示「待注入」时，把鼠标移到状态上查看原因。「已核验」表示会话记录中已有完整提示词。如果轻徽章注入还未核验，可在 **设置** 切换到 **原生折叠块**，下次发消息时插件会重试一次。如果在当前对话中刚安装插件，发送消息后仍无注入记录，可新建对话后重新选卡。新对话也无记录时，请检查 Node.js 是否可用。
- **行内轻徽章没有出现**　新装和首次升级至此版本都默认使用 **行内轻徽章**。想换回去可在 **设置 → 聊天区徽章样式** 选择 **原生折叠块**，之后会保留你的选择。检测到有兼容问题的宿主时，插件会自动使用折叠块。
- **胶囊未显示**　检查 **设置** 里的开关。此功能需要宿主支持本机连接。连接不可用时，仍可使用右侧面板。
- **更新后仍是旧版**　先保存草稿，再到 **Plugins Manager** 关闭并重新启用插件。点 **忽略此版本** 会同时隐藏面板和胶囊的提醒。

<a id="windows"></a>

<details>
<summary>Windows 报错 'ELECTRON_RUN_AS_NODE' is not recognized</summary>

Windows 用户名含中文等非 ASCII 字符时，Antigravity 的启动脚本可能无法运行。在 PowerShell 中依次执行 `node --version` 和 `& "$env:APPDATA\Antigravity\bin\agy-node.cmd" -v`。仅后者失败时，参考 [@RasakiSSS 在 Issue #2 中的排查和临时方案](https://github.com/SparkBubble/agy-soul/issues/2)。修改前请备份脚本，宿主更新时可能重新生成它。

</details>

[反馈问题](https://github.com/SparkBubble/agy-soul/issues)时请附系统、Antigravity、插件和 Node 版本、复现步骤和实际结果。请隐去卡片正文、会话 ID 和个人路径。

[开发文档](https://github.com/SparkBubble/agy-soul/blob/v1.1.0-rc.1/docs/README.md) · [测试与发版](https://github.com/SparkBubble/agy-soul/blob/v1.1.0-rc.1/docs/WORKFLOW.md) · [MIT](./LICENSE)
