<img src="./assets/logo.svg" alt="" width="72" align="right">

# Soul Studio 灵魂人格 · agy-soul

[![Release](https://img.shields.io/badge/release-v1.0.0-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#install)

[English](./README.md) · 简体中文 · [日本語](./README.ja.md)

**Soul Studio** 是 Google Antigravity 的角色卡和记忆插件。

角色卡设定 AI 如何回应，用户卡记录你的偏好。日记按角色和用户的组合分开保存。卡片和记忆都是本地 Markdown 文件。

[安装](#install) · [快速开始](#first-chat) · [卡片与集市](#cards) · [记忆](#memory) · [升级与卸载](#upgrade) · [常见问题](#help) · [1.0 更新说明](https://github.com/SparkBubble/agy-soul/blob/main/docs/releases/v1.0.0.md)

<a id="install"></a>

## 安装

支持 Linux、macOS 和 Windows。需要 **Node.js 22.5 或更高版本**，推荐 Node 24 及以上。无需安装 npm 依赖或构建前端。

从 [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases) 下载 `agy-soul-v1.0.0.tar.gz` 和对应的 `.sha256` 文件。校验并解压后，在 `plugin.json` 所在目录运行以下命令。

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
| Linux | `sha256sum -c agy-soul-v1.0.0.tar.gz.sha256` |
| macOS | `shasum -a 256 -c agy-soul-v1.0.0.tar.gz.sha256` |
| Windows PowerShell | `Get-FileHash .\agy-soul-v1.0.0.tar.gz -Algorithm SHA256` |

使用 [AGY Market](https://github.com/azwosile/agy-market) 的用户可以搜索 **agy-soul** 安装。更新和卸载请用同一市场。

从源码安装会使用默认分支，可能包含未发布的改动。

```bash
git clone https://github.com/SparkBubble/agy-soul.git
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
3. 发一条消息，到 **装配** 查看生效的卡片。点顶栏的 Token 数字可查看提示词、预估用量和送达状态。

角色卡和用户卡可单独使用。要写日记，请同时选好两张卡。

**设置 → 面板配色** 默认选中 **跟随宿主**。宿主背景透明或半透明时，面板会自动使用实色背景。也可以固定为 **深色** 或 **浅色**，聊天区和输入框下方的胶囊仍沿用宿主配色。

### 选卡与模式

- **装配** 按当前对话、当前项目、全局默认的顺序，分别确定角色、用户和模式。选 **继承上级** 跟随上一级，选 **无卡原版** 清空对应卡位。最多可收藏 12 组搭配。
- 编辑器和输入框下方的快捷胶囊只改当前对话。胶囊可在 **设置** 中关闭。
- **伴生** 模式保留角色的聊天语气，要求模型用专业语言写代码、注释、提交说明和技术文档。**沉浸** 模式适合第一人称扮演。角色卡可指定默认模式，只选用户卡时使用伴生模式。

<a id="cards"></a>

## 卡片与集市

**集市** 默认显示[社区卡库](https://github.com/SparkBubble/agy-soul-cards)中有当前语言版本的卡。选 **全部语言** 可查看更多。也可以粘贴 GitHub 链接，预览 Markdown 文件或含 `meta.json`、`card.<lang>.md` 的目录。卡片正文会成为模型指令，领养前请先阅读。只想保存时选 **领养到卡片库**。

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

| 内容 | 适用范围 |
| --- | --- |
| 用户基础事实 | 使用同一张用户卡的所有角色 |
| 核心印象和「装配」里的关系备注 | 当前角色和用户组合 |
| 第一人称日记 | 同一组合，跨对话保留，可置顶或按标签筛选 |

在 **记忆** 中手动记录，或在聊天里请助手写日记。开启记忆后，默认每完成 10 轮提醒一次。提醒不会调用模型或自动写日记。

每次默认最多带入 3,200 个字符的记忆。日记优先选置顶篇目，再选最近 5 篇未置顶记录。关键词或标签也可能唤起旧日记。可在 **设置** 中调整用量和提醒间隔。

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
defaultMode: "companion"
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

`memories/pairs/example-character__example-user/journal.md`

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="调试" conv="example01" -->
今天我和开发者修复了分页问题，补上了整页数据的测试。
```

用户基础事实保存在 `memories/shared/<userId>.md`，核心印象保存在 `memories/pairs/<pairKey>/core.md`。

在插件目录下，将 `<conversationId>` 换成会话 ID，核对 `active`、`characterId`、`userId` 和 `pairKey`。缺少项目路径时给 `resolve` 加上 `--workspace "<path>"`。输出可能含个人信息，请勿原样公开。

```bash
node scripts/card-cli.mjs list --json
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

</details>

<a id="upgrade"></a>

## 升级与卸载

安装、升级和卸载均保留用户数据。

- **插件市场安装**　回原市场更新和卸载。安装名带前缀时（如 `sparkbubble--agy-soul`），v0.2.0 更新器可能丢掉前缀，单独运行安装脚本则可能多装一份。
- **脚本安装**　在面板或胶囊中更新。从 v0.1.0 升级或补齐缺失文件，请[重新安装发布包](#install)。v0.2.x 和 v0.3.0 的旧更新器可能遗漏日语手册，v0.2.0 还可能遗漏中文手册和许可证，不影响界面语言。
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

- **选卡未生效**　先在 **装配** 检查选卡和暂停状态。「待注入」表示下条消息生效，「已核验」表示记录中已有提示词。发消息后仍未检测到时，在 **设置** 选 **原生折叠块**，点 **巩固灵魂**，再发一条消息。
- **胶囊未显示**　检查 **设置** 里的开关。此功能需要宿主支持本机连接。连接不可用时，仍可使用右侧面板。
- **更新后仍是旧版**　先保存草稿，再到 **Plugins Manager** 关闭并重新启用插件。点 **忽略此版本** 会同时隐藏面板和胶囊的提醒。

<a id="windows"></a>

<details>
<summary>Windows 报错 'ELECTRON_RUN_AS_NODE' is not recognized</summary>

Windows 用户名含中文等非 ASCII 字符时，Antigravity 的启动脚本可能无法运行。在 PowerShell 中依次执行 `node --version` 和 `& "$env:APPDATA\Antigravity\bin\agy-node.cmd" -v`。仅后者失败时，参考 [@RasakiSSS 在 Issue #2 中的排查和临时方案](https://github.com/SparkBubble/agy-soul/issues/2)。修改前请备份脚本，宿主更新时可能重新生成它。

</details>

[反馈问题](https://github.com/SparkBubble/agy-soul/issues)时请附系统、Antigravity、插件和 Node 版本、复现步骤和实际结果。请隐去卡片正文、会话 ID 和个人路径。

<details>
<summary>开发与测试</summary>

在源码根目录用 Bash 运行，需要 `agy` 命令。测试使用临时数据，安装副本的校验结果应为 `"findings": []`。

```bash
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  export AGY_SOUL_BRAIN_DIR="$QA_DIR/brain"
  mkdir -p "$AGY_SOUL_DB_DIR" "$AGY_SOUL_BRAIN_DIR"
  node --test
  node scripts/install.mjs --copy --plugins-dir "$QA_DIR/plugins"
  agy plugin validate "$QA_DIR/plugins/agy-soul" --strict --json
)
```

</details>

[架构](https://github.com/SparkBubble/agy-soul/blob/main/docs/ARCHITECTURE.md) · [开发与发版](https://github.com/SparkBubble/agy-soul/blob/main/docs/WORKFLOW.md) · [宿主实测](https://github.com/SparkBubble/agy-soul/blob/main/docs/SPIKE_NOTES.md) · [更新记录](https://github.com/SparkBubble/agy-soul/blob/main/CHANGELOG.md) · [MIT](./LICENSE)
