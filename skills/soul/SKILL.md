---
name: soul
description: "打开 Soul Studio，在 Antigravity 中切换或暂停角色、浏览人格集市、按描述或图片写卡，管理用户基础事实、核心印象和日记。"
---

# Soul Studio

用用户当前的语言回复。管理设置时附上 [Soul Studio](sidecar://agy-soul/soul_studio/) 和 [插件管理](customization://agy-soul)。链接使用实际安装名并保留市场前缀，勿改用 `plugin://`。

## 面板和生效范围

- 从对话右上角 **··· → Plugins → Soul Studio** 打开面板。Antigravity 2.36 使用右侧面板的 **+ → Soul Studio**。消息由用户发送。
- **装配** 负责选卡、暂停和巩固人格。点顶栏的 Token 数字查看提示词和送达状态。**卡片** 用于编辑、恢复和分享。**集市** 支持按语言筛选、预览 GitHub 卡片和领养。**记忆** 管理日记。**设置** 调整用量和提醒。
- 角色、用户和模式分别按对话、项目、全局的顺序解析。省略字段表示继承。卡位的 `null` 表示无卡，模式的 `null` 表示跟随角色默认。仅有用户卡时使用 `companion`。
- **伴生** 模式保留聊天语气，代码、注释、技术文档、提交说明、命令和工具参数使用专业表达。**沉浸** 模式用角色第一人称回应，遵循用户对出戏和技术交付的要求。
- 输入框下方的胶囊只调整当前对话或首条消息的预选，并显示更新提醒。尚无会话 ID 时用面板或胶囊预选，不改项目或全局默认。

## 写卡与修改

在本插件根目录运行命令。以下是 Bash 示例。先替换尖括号占位符，只执行本次请求需要的命令。数据目录默认为 `~/.gemini/config/agy-soul/`，可用 `AGY_SOUL_DATA_DIR` 指定。不要手改 `runtime/`，不要把完整 CLI 输出贴回对话。

- 有参考图时先看图。角色卡按用户设定写，附上自然的对话示例。用户卡只记录用户提供的事实和偏好。保留原有章节、`---` 分隔线和 `{{char}}`、`{{user}}` 宏。
- 用 `--kind character` 或 `--kind user` 区分类型。新卡通常省略 `--id`。卡片 ID 匹配 `^[a-z0-9][a-z0-9_-]{0,63}$`，创建后不可变。直接写 Markdown 时，文件头字符串用 JSON 双引号。
- `--stdin` 和 `--body` 接收完整正文，不含文件头。按要求更换头像时加 `--avatar-file "<path>"`。支持 PNG、JPEG、WebP 和受限 SVG，上限 2 MiB。

### 新建

```bash
node scripts/card-cli.mjs save --kind character --name "编程助手" --mode companion --stdin --json <<'CARD'
你是 {{char}}，负责协助 {{user}} 排查问题。先给出复现步骤，再解释原因。

例如，先问“哪个输入能稳定复现问题？”
CARD
```

### 查看与修改

```bash
node scripts/card-cli.mjs list --kind character --json
node scripts/card-cli.mjs get --kind character --id "<cardId>" --json
```

核对 `card.id`、`card.kind` 和原文，保存前确认文件没有被其他编辑器改动。**修改已有卡必须先备份**，用 `save --backup` 或先运行 `backup`。只传要改的字段，保留其余设定和头像。`--mode` 和 `--anchor` 仅用于角色卡。

```bash
node scripts/card-cli.mjs save --kind character --id "<cardId>" --tagline "先复现问题，再解释原因" --backup --json
```

核对 `created`、`card.id`、`backup.fileName` 和 `bound`。用户要求恢复时，从 `get` 返回的 `backups` 选择这张卡的快照。恢复前会备份当前文字，头像不变。每张卡最多保留 20 份 Markdown 快照，图片需单独备份。

```bash
node scripts/card-cli.mjs restore --kind character --id "<cardId>" --file "<backupFileName>" --json
```

### 绑定

保存默认不切换对话。仅在用户要求使用时绑定。明确指定范围，避免误改全局。绑定当前对话可在 `save` 时加 `--bind conversation --conv "<conversationId>"`，或执行下方命令。只换一张卡时仅传对应的 `--char` 或 `--user`。

```bash
node scripts/card-cli.mjs bind --scope conversation --conv "<conversationId>" --char "<cardId>" --user "<userId>" --json
```

下一条消息生效。告知主要改动、卡片 ID、备份文件名和生效范围，附上 [Soul Studio](sidecar://agy-soul/soul_studio/)，确认用户是否满意、是否需要微调或恢复。

## 记忆

用户基础事实可跨角色使用。核心印象和日记只属于当前组合。关系备注在「装配」编辑。不要把某个组合的约定写成共享事实。

### 确认目标

使用宿主提供的真实会话 ID，不沿用上次的卡片 ID。先查询当前选择。需要指定项目时，给每条记忆命令加上 `--workspace "<path>"`。

```bash
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

1. 核对 `active`、`paused`、`characterId`、`userId` 和 `pairKey`。查询成功也可能是暂停或未选卡。提示词中的 `<character_persona id="…">` 和 `<user_persona id="…">` 仅反映上次注入。
2. 当前会话优先只传 `--conv`。暂停、未启用或缺卡时，说明原因。遇到 `ERR_PAIR_MISMATCH`、`ERR_CONVERSATION_INACTIVE`、`ERR_UNRESOLVED_PAIR` 或 `ERR_UNKNOWN_CARD` 时停止写入，重新核对目标。不要自动加 `--force`。
3. 仅在用户明确指定其他组合时使用已核实的显式 ID。用 CLI 返回的 `pairKey`，不要自行拼接。出现 `legacyPair` 时，请用户在「记忆」核对旧路径，保留归属不明的文件。

### 写入

**用户基础事实** 只需用户卡。仅有用户卡时，用 `list --user "<userId>" --json` 查询。`set-shared` 成功时核对 `userId`，此时 `characterId` 和 `pairKey` 为 `null`。

```bash
node scripts/memory-cli.mjs set-shared --conv "<conversationId>" --append "喜欢先看最小示例。" --json
```

**核心印象和日记** 需要两张卡同时生效。事实和印象用 `--append` 追加。`--content` 或单独的 `--stdin` 会替换全文，先读取并合并要保留的内容。

```bash
node scripts/memory-cli.mjs list --conv "<conversationId>" --json
node scripts/memory-cli.mjs set-core --conv "<conversationId>" --append "每次修复后都补一个回归测试。" --json
```

日记以当前角色的第一人称记录本次实际发生的事。选一到三个具体标签。需要置顶时加 `--pinned`。

```bash
node scripts/memory-cli.mjs add-journal --conv "<conversationId>" --tags "调试,约定" --stdin --json <<'ENTRY'
今天我和用户修复了分页问题，并按约定补了回归测试。
ENTRY
```

### 管理日记

用 `list` 核对条目 ID。按请求执行 `pin` 或 `pin --unpin`。仅在用户明确要求删除该篇时用 `delete-journal`。

```bash
node scripts/memory-cli.mjs list --conv "<conversationId>" --tag "调试" --json
node scripts/memory-cli.mjs pin --conv "<conversationId>" --id "<entryId>" --json
```

写入后检查 `userId`、`characterId`、`pairKey` 和 `filePath`。新增日记还要检查 `entry.id`。说明保存位置，附上 [Soul Studio](sidecar://agy-soul/soul_studio/) 供用户查看。
