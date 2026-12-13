<img src="./assets/logo.svg" alt="" width="72" align="right">

# Soul Studio 灵魂人格 · agy-soul

[![Release](https://img.shields.io/badge/release-v1.0.0-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#install)

[English](./README.md) · 简体中文 · [日本語](./README.ja.md)

**给 Google Antigravity 选一位熟悉的搭档。** 一张卡写搭档说话的样子，另一张写你习惯怎么合作。一起做过的事，挑值得记住的写进日记，随时能用文本编辑器翻看。

聊方案时，搭档可以有自己的语气。到了写代码、注释、提交说明和技术文档的时候，**伴生模式** 会提示模型使用专业表达。想知道下一条消息会带上哪些设定，可以先在面板里预览提示词。

[安装](#install) · [第一次对话](#first-chat) · [写卡与领养](#cards) · [记忆](#memory) · [升级](#upgrade) · [排查问题](#help) · [1.0 新功能](https://github.com/SparkBubble/agy-soul/blob/main/docs/releases/v1.0.0.md)

<a id="first-chat"></a>

## 用一段对话试试

1. [安装](#install)后，从对话右上角打开 **··· → Plugins → Soul Studio**。Antigravity 2.36 从右侧面板的 **+ → Soul Studio** 进入。界面默认是英文，点顶栏的 **🌐 EN** 就能切换到简体中文或日语。
2. 到 **集市** 读一张角色卡，点 **领养并立即用于本对话**。想自己写，就到 **卡片** 按空白编辑器里的提示起笔，再点 **保存卡片 → 用于本对话**。空白对话里点 **为首条消息预选**。
3. 自己发一条消息，比如「能用一个小例子讲讲这个函数吗？」回到 **装配**，看提示词是否已送达这段对话。
4. 想试试日记，再建一张 **用户人格卡**，保存后也选给当前对话。跟搭档说「把我们刚才一起拆解这个例子的过程写进日记吧」，然后到 **记忆** 里读读看。

**新装后卡片库为空。** 只选角色卡就能开始聊天，也可以只用用户卡。单独保存不会切换当前搭档。逛集市时想先存着，点 **领养到卡片库** 就好。

<a id="install"></a>

## 安装

Soul Studio 使用 Antigravity 的原生钩子和右侧面板，支持 Linux、macOS 和 Windows。需要 **Node.js 22.5 或更高版本**，推荐 24 或更高版本。插件只用内置模块，无需安装 npm 依赖或构建前端，也不注册常驻 MCP 工具。

**从发布包安装。** 在 [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases) 下载 `agy-soul-v1.0.0.tar.gz` 和同名的 `.sha256` 校验文件。核对后解压，在能看到 `plugin.json` 的目录里打开终端，运行下面两条命令。

```bash
node scripts/install.mjs --copy
node scripts/install.mjs --status
```

安装脚本会把运行文件复制到 `~/.gemini/config/plugins/agy-soul/`。如果尚未启用，到 **Plugins Manager** 打开 **agy-soul**。安装完成后可以删除解压目录。

<details>
<summary>校验下载文件，或改用插件市场、Git 安装</summary>

在下载目录中选择对应命令。Windows 用户请把输出的哈希值和 `.sha256` 文件开头的一串字符比对。校验不一致时请重新下载。

| 平台 | 命令 |
| --- | --- |
| Linux | `sha256sum -c agy-soul-v1.0.0.tar.gz.sha256` |
| macOS | `shasum -a 256 -c agy-soul-v1.0.0.tar.gz.sha256` |
| Windows PowerShell | `Get-FileHash .\agy-soul-v1.0.0.tar.gz -Algorithm SHA256` |

**从插件市场安装。** 已经在使用 [AGY Market](https://github.com/azwosile/agy-market) 的话，可以在那里搜索 **agy-soul** 或 **Soul Studio**，后续升级和卸载也走同一渠道。Soul Studio 里的 **集市** 专门用来挑角色卡。

**从源码安装。** 默认分支可能含有尚未发布的改动。

```bash
git clone https://github.com/SparkBubble/agy-soul.git
cd agy-soul
node scripts/install.mjs --copy
```

用 `--plugins-dir <path>` 可以指定插件父目录，脚本会在其下创建 `agy-soul`。旧版符号链接可直接迁移成普通副本，保留链接指向的源码。若脚本提示目标是无关文件或 Git 仓库，请先核对安装位置。

</details>

## 这次对话由谁陪你

| 页面 | 可以做什么 |
| --- | --- |
| **装配** | 给当前对话、当前项目或所有项目选卡和模式，收藏最多 12 组搭配。可以暂时停用角色，也可以点 **巩固灵魂**，让下一条消息重新带上完整提示词。 |
| **卡片** | 写角色设定、介绍自己、添加头像、查看历史、复制 Markdown。也可以在聊天里给助手一段灵感或一张图，请它帮忙创作或润色。 |
| **集市** | 浏览[社区卡库](https://github.com/SparkBubble/agy-soul-cards)，预览支持的 GitHub 链接，更新已经领养的角色。 |
| **记忆** | 编辑用户基础事实、核心印象和日记，置顶某一篇或按标签筛选。 |
| **设置** | 调整记忆用量和提醒间隔，管理输入框下方的可选胶囊，查看插件更新。 |

**生效范围。** 角色卡、用户卡和模式分别继承，当前对话优先于当前项目，项目优先于全局默认。选 **继承上级** 会跟随上一级配置，选 **无卡原版** 会清空对应卡位。从编辑器或胶囊选卡只影响当前对话。空白对话的预选默认保留 30 分钟，在符合条件的新对话发出首条消息时生效。

**工作模式。** 伴生模式适合边聊边做技术工作，**沉浸** 模式偏向第一人称扮演。角色卡可以指定默认模式。只选用户卡时使用伴生模式。模型生成的技术内容仍请照常检查。

**是否送达。** 点顶栏的 Token 数字，可以预览完整提示词，查看各部分的预估用量和送达状态。「待注入」表示下条消息生效，「已核验」表示在对话记录里找到了注入的提示词。同一轮工具调用中，配置不变时不会重复注入或写盘。

<a id="cards"></a>

## 把一张卡改成自己喜欢的样子

- **挑角色。** 人格集市默认只显示有当前界面语言版本的卡。打开 **全部语言** 后，若缺少当前语言，面板依次尝试 `zh-CN → en → ja`，再选第一个可用版本。可以按综合推荐、点赞、收录时间或预估用量排序。
- **先读再选。** 可以预览 GitHub 上的 Markdown 文件，或包含 `meta.json` 和 `card.<lang>.md` 的卡片目录。卡里的文字会成为给模型的指令，领养前请读一遍。来源在预览后发生变化时，需要重新确认。
- **保留自己的改动。** 新的领养记录能识别正文、可编辑的头部字段和头像变化，旧记录可能只能识别正文。出现冲突时，可以另存新副本或备份原卡后覆盖。正在编辑的卡被外部改过时，先对照两个版本，再选 **另存副本** 或 **备份并覆盖文本**。原卡已删除时，仍可把打开的草稿另存为新 ID。
- 在 **历史** 中恢复文字。面板 为每张卡保留最近 20 份 Markdown 快照。恢复前会备份当前文字，保留当前头像。想找回旧头像，请单独保存图片。
- **分享卡片。** 两类卡都可以在 **分享** 里复制 Markdown。角色卡还提供[集市投稿模板](https://github.com/SparkBubble/agy-soul-cards#contributing)。投稿前请核对作者、语言、许可和头像来源。分享用户卡前请检查个人信息。导出后不会自动发布。

<a id="memory"></a>

## 哪些记忆会跟着你走

| 想记住的内容 | 放在哪里 | 谁能用到 |
| --- | --- | --- |
| 「我习惯先看例子。」 | **用户基础事实** | 选用同一张用户卡的所有角色 |
| 「我们约好每次先看最小失败用例。」 | **核心印象** 或「装配」里的关系备注 | 这对角色和用户 |
| 「今天终于找到了那个差一位的错误。」 | **第一人称日记** | 这对搭档换一段对话也能读到 |

开启记忆后，默认每完成 10 轮交流会提醒一次。提醒本身不调用模型。你可以在聊天里请搭档写，也可以去 **记忆** 自己记一笔。默认一次带入的记忆最多 3,200 个字符，日记优先选置顶篇目，再考虑最近 5 篇未置顶记录。关键词或标签也能唤起相关旧日记。

**关闭面板前记得保存。** 面板开着时，后台刷新或切换对话会把草稿留给原来的组合。如果面板询问是否放弃改动，请先保存想保留的内容。同一篇日记在别处改过时，可以选 **另存为新日记**。关系备注、用户基础事实和核心印象没有自动历史版本，请对照最新内容，合并想保留的文字，再点 **用草稿覆盖**。

### 数据与备份

三个系统的默认数据目录都是 `~/.gemini/config/agy-soul/`。自定义目录时，请确保 Antigravity、钩子和终端里的 `AGY_SOUL_DATA_DIR` 一致。备份时建议复制整个目录，连同 `avatars/`、`backups/cards/`、`bindings.json` 和 `settings.json` 一起妥善保管。

卡片和记忆以 Markdown 保存在本机，选中的文字可能进入模型上下文。集市和更新检查会访问网络。面板不会代你发消息。

<details>
<summary>查看 Markdown 范例和只读核对命令</summary>

文件从第一行开始写元数据，字符串使用 JSON 双引号。ID 与去掉扩展名的文件名一致，创建后保持不变，格式为 `^[a-z0-9][a-z0-9_-]{0,63}$`。正文是自由 Markdown，可以使用任意标题、分隔线和 `{{char}}`、`{{user}}` 两个宏。

`characters/example-character.md`

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "结对搭档"
defaultMode: "companion"
---
我是 {{char}}。先和 {{user}} 一起跑一个小例子，再讲背后的规则。

---

讲完后，问问对方想自己试哪一步。
```

`users/example-user.md`

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "开发者"
---
我喜欢一次只改一个输入，观察结果有什么变化。
```

`pairs/example-character__example-user.md`

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---
一起排查问题时，先找能复现问题的最小例子。
```

`memories/pairs/example-character__example-user/journal.md`

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="调试" conv="example01" -->
今天我只改了一个输入，我们一下就看出了边界条件的问题。
```

共享事实保存在 `memories/shared/<userId>.md`，核心印象保存在 `memories/pairs/<pairKey>/core.md`。本地头像支持 PNG、JPEG、WebP 和受限 SVG，最大 2 MiB。

在插件目录里运行下面的命令，把 `<conversationId>` 换成实际会话 ID，即可核对 `active`、`characterId`、`userId` 和 `pairKey`。如果缺少项目路径，可给 `resolve` 加上 `--workspace "<path>"`。输出可能含有个人信息，请勿原样公开。

```bash
node scripts/card-cli.mjs list --json
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

</details>

<a id="upgrade"></a>

## 升级与卸载

- **市场安装。** 如果安装名带有前缀，例如 `sparkbubble--agy-soul`，请从原插件市场更新。v0.2.0 的旧更新器可能丢掉前缀，独立脚本则固定安装到 `agy-soul`，可能多装一份。
- **标准安装。** 有更新时，在面板或胶囊点更新按钮。从 v0.1.0 升级或想补齐文件时，可以[用新版压缩包重新安装](#install)。v0.2.x 和 v0.3.0 的旧更新器可能遗漏日语说明，v0.2.0 还可能遗漏中文说明和许可证。三种界面语言仍然可用。
- **刷新面板。** 点 **忽略此版本** 会同步隐藏两处提醒。后台服务重启后，面板会等你保存或放弃草稿再刷新。如果仍显示旧版，请先保存，再到 **Plugins Manager** 把插件关闭后重新启用。
- **卸载。** 标准安装可以在解压目录或源码目录里运行 `node scripts/install.mjs --uninstall`。用户数据目录会保留。装到自定义目录时，请传入安装时使用的 `--plugins-dir` 和相同路径。

<a id="legacy-pairs"></a>

### 「记忆」提示有旧文件怎么办

大多数组合仍使用 `<角色 ID>__<用户 ID>`。少数旧文件名有多种拆法，比如 `dev__team` 搭配 `alpha` 和 `dev` 搭配 `team__alpha`，过去都会写成 `dev__team__alpha`。现在两组分别使用 `dev__team@alpha` 和 `dev@team__alpha`。

1. 先备份整个数据目录，在 **记忆** 展开提示查看旧路径。
2. 到 **装配** 或用 `resolve` 核对目标组合。旧关系备注只有在文件头的两个 ID 都吻合、且尚无新版备注时才会被读取。
3. 只把确认归属的印象和日记逐条复制到对应组合。归属不清的文件保留在原处，暂不自动注入，可以留到日后再核对。

<a id="help"></a>

## 排查问题

**选好卡了，怎么还没生效？** 先在「装配」检查当前对话的选卡和暂停状态，发一条消息再看送达状态。如果仍显示未检测到，到「设置」选择 **原生折叠块**，再试一次 **巩固灵魂**。Antigravity 2.37.0 和 macOS 2.36.0 会自动使用折叠块。子代理默认跳过继承的人格。早期 Node 22 缺少 SQLite 时，插件会依靠宿主标志识别子代理，并参考对话记录判断上下文压缩。

**输入框下方没有胶囊？** 胶囊是可选的快捷入口，需要宿主提供兼容的本机连接。先检查「设置」里的开关。连接不可用时，仍可从右侧面板管理卡片、记忆和更新。

<a id="windows"></a>

**Windows 提示 `'ELECTRON_RUN_AS_NODE' is not recognized`。** 部分非 ASCII 用户名下，宿主启动脚本 `%APPDATA%\Antigravity\bin\agy-node.cmd` 可能无法运行。在 PowerShell 里依次执行 `node --version` 和 `& "$env:APPDATA\Antigravity\bin\agy-node.cmd" -v`。如果只有后者失败，可参考 [@RasakiSSS 的排查记录和临时方案](https://github.com/SparkBubble/agy-soul/issues/2)，其中使用 `%LOCALAPPDATA%`、ASCII 编码和 CRLF 换行。手动改动前请备份启动脚本，宿主升级时可能重新生成它。

[反馈问题](https://github.com/SparkBubble/agy-soul/issues)时，请附上系统、Antigravity、插件和 Node 版本，说明操作步骤与实际状态。请先隐去卡片正文、会话 ID 和个人路径。

<details>
<summary>参与开发与验证源码</summary>

请在源码仓库根目录用 Bash 运行，确保已安装 `agy` 命令行工具。下面的步骤使用临时数据，校验安装副本，预期结果是 `"findings": []`。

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
