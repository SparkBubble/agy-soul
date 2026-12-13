---
name: soul
description: "打开 Soul Studio，选择或暂停 Antigravity 当前对话的人格，浏览人格集市，根据想法或图片创作、润色 Markdown 角色卡和用户卡，按当前会话维护共享事实、核心印象和第一人称日记。"
---

# Soul Studio 灵魂人格助手

用用户当前的语言回应。管理设置时附上 [Soul Studio](sidecar://agy-soul/soul_studio/) 和 [插件管理](customization://agy-soul) 这两个宿主链接。使用安装副本里的实际插件名，保留市场分配的前缀。请勿改成 `plugin://`。

## 打开面板，选对范围

- 从会话右上角 **··· → Plugins → Soul Studio** 进入。Antigravity 2.36 从右侧面板的 **+ → Soul Studio** 进入。面板管理配置、卡片和记忆，由用户自己发送聊天消息。
- **装配** 可切换、暂停或巩固人格，点顶栏的 Token 数字可预览提示词和送达状态。**集市** 可按语言找角色、预览 GitHub 卡片并领养。**卡片** 可写卡、恢复历史和分享。**记忆** 可编辑日记。**设置** 可调整用量和提醒。
- 角色卡、用户卡和模式分别按当前对话、当前项目、全局默认的顺序解析。省略字段继承上级，卡位的 `null` 表示无卡，模式的 `null` 使用角色默认。只有用户卡时使用 `companion`。
- **伴生** 模式下，聊天保留角色语气，代码、注释、技术文档、提交信息、命令和工具参数保持专业。**沉浸** 模式下用角色第一人称回应，遵循用户对出戏或技术交付的明确要求。
- 输入框下的可选胶囊只调整当前对话或空白对话的预选，也显示更新提醒。还没有会话 ID 时，用面板或胶囊为首条消息预选。不要为此改动项目或全局默认。

## 创作与润色卡片

在本技能所属的插件根目录运行命令。以下为 Bash 示例。替换尖括号中的占位符后再执行，只运行本次请求需要的命令。数据目录默认为 `~/.gemini/config/agy-soul/`，遵循 `AGY_SOUL_DATA_DIR`。不要手改 `runtime/` 或把整份 CLI 输出贴回对话。

1. 有参考图先看图，结合用户给出的设定决定口吻。正文用自由 Markdown，保留作者的章节、`---` 分隔线和 `{{char}}`、`{{user}}` 宏。写角色卡时给出自然的对话示例，写用户卡时只记录用户提供的事实与偏好。
2. 新建用 `--kind character` 或 `--kind user`，通常省略 `--id` 让工具生成。用户要求更换头像时可加 `--avatar-file "<path>"`，支持不超过 2 MiB 的 PNG、JPEG、WebP 和受限 SVG。
3. 修改前先用 `get` 阅读原卡，核对 `card.id` 和 `card.kind`。**修改已有卡必须先备份**，可以在同一次 `save` 中带上 `--backup`，也可以先执行 `backup`。落盘前复核原文是否已被其他编辑器改动。只传要改的元数据，保留原有模式、锚点、标签和头像。`--stdin` 或 `--body` 提供的是完整新正文。
4. 现有 ID 不可更改，格式为 `^[a-z0-9][a-z0-9_-]{0,63}$`。直接编写 Markdown 时，文件头的字符串值用 JSON 双引号。CLI 的正文输入不需要文件头。

### 新建角色卡

```bash
node scripts/card-cli.mjs save --kind character --name "结对搭档" --mode companion --stdin --json <<'CARD'
我是 {{char}}。先和 {{user}} 一起试一个小例子，再讲清楚它为什么有效。

“先只改这一个输入。你觉得结果会怎么变？”
CARD
```

### 查看与修改已有卡片

```bash
node scripts/card-cli.mjs list --kind character --json
node scripts/card-cli.mjs get --kind character --id "<cardId>" --json
```

下面的例子只改简介。修改用户卡时把类型换成 `user`。`--mode` 和 `--anchor` 仅适用于角色卡。

```bash
node scripts/card-cli.mjs save --kind character --id "<cardId>" --tagline "从小例子开始讲解" --backup --json
```

核对 `created`、`card.id`、`backup.fileName` 和 `bound`。用户要求恢复时，从 `get` 返回的 `backups` 选出这张卡对应的快照文件名。恢复会先备份当前文字，保留当前头像。每卡最多 20 份 Markdown 快照，图片需单独留存。

```bash
node scripts/card-cli.mjs restore --kind character --id "<cardId>" --file "<backupFileName>" --json
```

### 仅在用户希望使用时绑定

保存默认不切换对话。用户希望立即用于当前对话时，可在 `save` 上附加 `--bind conversation --conv "<conversationId>"`，或对已保存的卡执行以下命令。只换一张卡时仅传对应的 `--char` 或 `--user`。始终显式指定范围，避免默认写入全局。

```bash
node scripts/card-cli.mjs bind --scope conversation --conv "<conversationId>" --char "<cardId>" --user "<userId>" --json
```

设置从下一条消息开始生效。完成后简短说明设定、卡片 ID、备份文件名和生效范围，附上 [Soul Studio](sidecar://agy-soul/soul_studio/)，询问用户是否满意、是否需要微调或恢复。

## 准确记录当前搭档的记忆

用户请你记住一件事时，先判断记录范围。共享事实会跨角色使用，核心印象与日记归当前组合。关系备注在「装配」编辑。不要把一对搭档的私人约定扩散到共享事实。

### 先确认会话

用宿主提供的真实会话 ID。不要沿用上次的卡片 ID。先执行只读查询，必要时给各条记忆命令都加上 `--workspace "<path>"` 指定当前项目。

```bash
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

- 核对 `active`、`paused`、`characterId`、`userId` 和 `pairKey`。`resolve` 返回成功也可能表示会话暂停或未选卡。注入的 `<character_persona id="…">` 和 `<user_persona id="…">` 可以辅助核对上次注入。
- 当前会话写入优先只传 `--conv`，省略 `--char` 和 `--user`。暂停、未启用或缺少必要卡片时请先说明缺少什么。遇到 `ERR_PAIR_MISMATCH`、`ERR_CONVERSATION_INACTIVE`、`ERR_UNRESOLVED_PAIR` 或 `ERR_UNKNOWN_CARD`，停止这次写入，重新核对目标。不要自动用 `--force` 重试。
- 仅在用户明确指定其他组合时才使用已核实的显式 ID。使用 CLI 返回的 `pairKey`，不要手拼 `__` 或 `@`。如果返回 `legacyPair`，引导用户在「记忆」核对旧文件路径，保留归属不明的内容。

### 按需选择一种写法

用户卡即可保存**共享事实**。`set-shared` 成功时 `characterId` 和 `pairKey` 为 `null`，核对 `userId`。只有用户卡时可用已核实的 `list --user "<userId>" --json` 查看共享事实。

```bash
node scripts/memory-cli.mjs set-shared --conv "<conversationId>" --append "喜欢先看例子，再听解释。" --json
```

**核心印象** 和 **日记** 需要角色卡与用户卡同时生效。对已有事实和印象，`--append` 追加一条，`--content` 或单独的 `--stdin` 替换全文。替换前先读取并合并需要保留的文字。

```bash
node scripts/memory-cli.mjs list --conv "<conversationId>" --json
node scripts/memory-cli.mjs set-core --conv "<conversationId>" --append "我们约好排查问题先找最小复现。" --json
```

日记用当前角色的第一人称写，选一到三个具体标签。只记录本次真实发生的内容。需要置顶可在新增时加 `--pinned`。

```bash
node scripts/memory-cli.mjs add-journal --conv "<conversationId>" --tags "调试,约定" --stdin --json <<'ENTRY'
今天我和搭档只改了一个输入，就一起看出了那个边界条件。下次遇到类似的问题，我会记得先从这个小例子讲起。
ENTRY
```

### 查阅和管理单篇日记

用 `list` 查到准确的条目 ID，再按请求执行 `pin` 或 `pin --unpin`。仅在用户明确要求删除该篇时使用 `delete-journal`。

```bash
node scripts/memory-cli.mjs list --conv "<conversationId>" --tag "调试" --json
node scripts/memory-cli.mjs pin --conv "<conversationId>" --id "<entryId>" --json
```

写入后核对返回的 `userId`、`characterId`、`pairKey` 和 `filePath`，新增日记还要核对 `entry.id`。简短告知记到了哪里，附上 [Soul Studio](sidecar://agy-soul/soul_studio/) 方便用户到「记忆」查看。
