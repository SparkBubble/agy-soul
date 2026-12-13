---
name: soul
description: "管理 agy-soul 灵魂人格插件：唤起半屏 Soul Studio 辅助面板与人格集市（Soul Market）、切换/暂停/巩固当前对话人格、协助编写或润色纯自由 Markdown 角色卡与用户卡，以及维护关系备注与第一人称灵魂记忆。"
---

# `agy-soul` 灵魂人格助手

## 1. 打开面板与插件入口

每当用户要求打开、查看、切换、暂停或管理灵魂人格设置时，**始终**在回复中附上以下可点击胶囊（切勿使用 `plugin://`）：

- 打开右侧零 Token 半屏面板：[Soul Studio](sidecar://agy-soul/soul_studio/)
- 管理插件启停与详情：[agy-soul](customization://agy-soul)
- 宿主右上角原生入口：在 Antigravity `2.37.0+` 点击会话右上角 `···`（More actions）→ **Plugins → Soul Studio**（`2.36.x` 点击右侧面板 `+` → **Soul Studio**）。

优先引导用户通过 **Soul Studio 半屏 Aux Pane**（在「人格集市 / Soul Market」浏览三语角色卡、试看 Prompt、一键领养或通过 GitHub URL 预检导入，以及编辑卡片、回滚历史备份、查看灵魂体量仪、管理项目/全局默认、翻阅记忆手账与检查更新）或**对话框底部状态栏胶囊**（当前会话快速切卡/模式/暂停/巩固、新对话首条消息前预选人格与更新提醒）完成配置；当用户希望在对话中直接由你根据想法或图片新建、润色人格卡时，请遵循第 3 节的 CLI + Skill 造卡工作流。

## 2. 作用域与工作模式

- **三级作用域（高 → 低）**：`conversation`（当前对话）>`workspace`（当前项目）>`global`（全局默认）；新对话空白页尚未分配会话 ID 时，可通过 `pendingDraft` 预选本次新对话的人格与模式，首条消息发送后自动转正为当前对话绑定，绝不污染项目或全局默认。
- **三态继承**：字段省略/继承上级；显式 `null` 强制恢复无卡原版 AGY；指定 `<id>` 激活对应卡片。
- **两种模式**：
  - `companion`（伴生工作模式，默认）：自然语言交流保持角色性格与口吻，同时触发**表里分层护盾（Artifact Purity Shield）**——写入代码、注释、技术文档、Git Commit、命令行与工具参数时 100% 专业干净、零角色污染。
  - `immersive`（沉浸扮演模式）：以第一人称深度沉浸于角色与关系叙事，除非用户显式要求 OOC 或技术交付。
- **暂停与巩固**：通过 `setBindingScope` 设置 `paused: true` 可临时 OOC 暂停；调用 `bumpReanchorToken(conversationId)` 可在下一轮触发完整重注。

## 3. 从想法或图片直接生成与润色人格卡（CLI + Skill 工作流）

统一用户数据目录位于 `~/.gemini/config/agy-soul/`（若设置了环境变量 `AGY_SOUL_DATA_DIR` 则优先使用）：

- 角色卡：`characters/<id>.md`
- 用户卡：`users/<id>.md`
- 关系备注：`pairs/<pairKey>.md`
- 卡片备份：`backups/cards/<kind>-<id>.<timestamp>.<hex>.md`

当用户在对话中给出一段灵感、人设描述、聊天记录或直接拖入/提供参考图片，希望新建或润色人格卡时，使用插件目录下的零依赖 `scripts/card-cli.mjs` 完成读取、备份、原子落盘与绑定：

1. **修改/润色已有卡片前，先读取再备份（强约束）**：
   - 先运行 `node scripts/card-cli.mjs get --kind <character|user> --id <id> --json` 查看原卡完整正文与元数据（特别是 `defaultMode`、`anchor`、`tags`、`avatar`），严禁盲改或无意覆盖原有 `defaultMode`（例如把 `immersive` 改回 `companion`）。
   - 修改前必须备份原卡：单独执行 `node scripts/card-cli.mjs backup --kind <kind> --id <id>`，或在执行 `save` 时显式附带 `--backup`（备份快照保存于 `backups/cards/`，必要时可在 Soul Studio 编辑器「历史版本」抽屉或通过 `node scripts/card-cli.mjs restore --kind <kind> --id <id> --file <backupFileName>` 一键回滚）。
2. **先看图再定调（如有参考图）**：若用户在对话中直接附带了图片或提供了本地图片路径，先观察角色形象、神态、色彩氛围与性格暗示，将视觉特征自然融入说话风格与人设细节。
3. **自由 Markdown 创作与原子落盘**：
   - 不强加固定章节结构，正文可自由使用 `---` 分割线与 `{{char}}` / `{{user}}` 宏；不可变 `id` 仅允许小写 slug（`^[a-z0-9][a-z0-9_-]{0,63}$`），润色时传入原有 `--id` 且不修改 `id`。
   - 若用户提供了本地图片路径并希望设为主头像，传入 `--avatar-file <path>`（支持 PNG / JPG / WebP / 安全 SVG，≤ 2MB，自动拒绝含脚本或事件处理器的不安全 SVG）。
   - 若用户希望立即在当前会话生效，追加 `--bind conversation --conv <conversationId>`。

```bash
# 查看现有卡片列表 / 读取指定卡片完整内容
node scripts/card-cli.mjs list --json
node scripts/card-cli.mjs get --kind character --id "<existingId>" --json

# 新建卡片（或传入 --id <existingId> --backup 安全润色已有卡片）
node scripts/card-cli.mjs save \
  --kind character \
  --name "角色名" \
  --tagline "一句话气质简介" \
  --mode companion \
  --anchor "{{char}}：简洁友好的对话搭档，自然称呼 {{user}}。" \
  --tags "companion,coding" \
  [--id "<existingId>" --backup] \
  [--avatar-file "/path/to/image.png"] \
  [--bind conversation --conv "<conversationId>"] \
  --stdin <<'EOF'
我是{{char}}……

（自由 Markdown 人格正文）
EOF

# 如需回滚到备份快照
node scripts/card-cli.mjs restore --kind character --id "<existingId>" --file "<backupFileName>"
```

4. **完成后向用户展示并确认满意度**：每次新建或润色落盘后，向用户简明展示核心设定摘要、保存后的卡片 `id`（以及备份文件名，如有），并**主动询问用户是否满意**、是否需要继续微调或恢复备份。

- 切换现有绑定可调用 `node scripts/card-cli.mjs bind --scope conversation --conv <id> --char <id> --user <id>`。
- 若直接手写 `.md` 文件，所有 YAML Frontmatter 字符串标量**必须使用 JSON 双引号转义**，以兼容中文标点、冒号与引号。

最小 Frontmatter 参考：

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "示例角色"
tagline: "一句话气质简介"
avatar: ""
defaultMode: "companion"
anchor: "可选：一句话轻锚点，支持 {{char}} 与 {{user}}"
tags:
  - "companion"
createdAt: "2026-11-29T00:00:00.000Z"
updatedAt: "2026-11-29T00:00:00.000Z"
---

这里写自由 Markdown 人格正文……
```

- 用户卡（`users/<id>.md`）将 `kind` 设为 `"user"`，无需 `defaultMode` 与 `anchor`。
- 关系备注（`pairs/<pairKey>.md`）Frontmatter 仅需 `schemaVersion: 1`、`characterId`、`userId`、`updatedAt`。

保存完成后，附上 [Soul Studio](sidecar://agy-soul/soul_studio/) 提示用户可在右侧半屏面板即时查看灵魂体量仪、一键装配、回滚历史快照，或导出投稿包分享到「人格集市」。

<!-- PHASE2_MEMORY_SECTION_START -->
## 4. 灵魂记忆与第一人称角色日记

记忆数据同样存储在 `~/.gemini/config/agy-soul/memories/`（遵循 `AGY_SOUL_DATA_DIR` 覆盖），分为三层纯 Markdown：

- **共享用户基础事实**：`memories/shared/<userId>.md`（跨角色共享的用户客观信息、技术栈、作息与偏好，建议精炼在 800 字以内）
- **羁绊核心印象**：`memories/pairs/<pairKey>/core.md`（当前角色对用户的长期印象、重要约定与关系默契，建议 1000 字以内）
- **角色第一人称日记**：`memories/pairs/<pairKey>/journal.md`（以角色自己的视角与口吻写下的相处瞬间；支持置顶 `pinned` 与标签 `tags`）

`pairKey` 以 CLI 返回值为准。通常是 `<characterId>__<userId>`，有多种有效拆分方式时会改用 `<characterId>@<userId>`。不要自行拼接路径。如果 `resolve` 或 `list` 返回 `legacyPair`，请告知用户原文件留在数据目录，可在「记忆」中查看相对路径。不要自动读取或合并归属不明的旧记忆。

### 4.1 何时记录与写作原则

当用户说“**记住这件事**”“**写进你的日记**”“**整理一下刚才的回忆**”“**记下我的偏好**”，或双方达成重要约定/里程碑时：

1. **保持角色第一人称声线**：写 `journal.md` 必须用当前激活角色自己的口吻、称呼与细腻观察来写（像角色私下翻开手账落笔），**切勿**写成冷冰冰的第三人称“用户要求记录……”日志。
2. **选对层级**：长期客观事实写 `set-shared`；提炼后的常青印象与约定写 `set-core`；具体相处瞬间与情绪碎片写 `add-journal`，并打上 1–3 个高辨识度关键词 `tags` 以便日后自动闪回。
3. **单写者铁律**：只通过 `scripts/memory-cli.mjs`（或 `core/memory.mjs`）写入 `memories/`，**严禁**手动修改 `runtime/<conversationId>.json`。

### 4.2 零依赖 CLI 用法（插件目录 `scripts/memory-cli.mjs`）

**强约束 — 优先传 `--conv <conversationId>` 自动解析，严禁猜测旧卡片 ID**：

1. **优先让 CLI 按当前会话自动解析**：调用 `add-journal`、`set-core`、`set-shared`、`list`、`pin`、`delete-journal` 时，**直接传入 `--conv <conversationId>` 并省略 `--char` / `--user`**，`memory-cli.mjs` 会只读查询当前会话实时生效的绑定（与 Soul Studio「记忆手账」和注入 Hook 严格一致）。
2. **需要提前确认 ID 时先调用 `resolve`**：运行 `node scripts/memory-cli.mjs resolve --conv <conversationId> --json` 即可查看精确的 `characterId`、`userId` 与 `pairKey`（当前注入的 `<character_persona id="...">` 与 `<user_persona id="...">` 标签也携带精确卡 ID）。
3. **内置防误写守卫与写入后核验**：若同时手传 `--char`/`--user` 且与当前会话激活组合不一致，CLI 会直接报错 `ERR_PAIR_MISMATCH` 拒绝写入（除非显式 `--force`）；若会话处于暂停/原版无卡状态，CLI 会报错 `ERR_CONVERSATION_INACTIVE` / `ERR_UNRESOLVED_PAIR`，此时应明确向用户确认而非猜测。**每次写入后务必核对命令返回的 `characterId`、`userId` 与 `pairKey`（建议附带 `--json`）**，确保日记准确落盘到当前激活组合。

```bash
# 0. 可选：先只读解析当前会话实时生效的角色卡 / 用户卡 ID 与 pairKey
node scripts/memory-cli.mjs resolve --conv "<conversationId>" [--workspace "<path>"] --json

# 1. 追加一条第一人称角色日记（推荐：仅传 --conv 自动解析当前绑定，省略 --char/--user）
node scripts/memory-cli.mjs add-journal \
  --conv "<conversationId>" \
  --content "今天和搭档一起梳理完了核心模块的边界设计，交流非常顺畅。下次开工前记得同步核对测试清单。" \
  --tags "约定,复盘" [--pinned] --json

# 多行日记可通过标准输入安全写入（避免引号转义问题）
node scripts/memory-cli.mjs add-journal \
  --conv "<conversationId>" --tags "里程碑" --stdin --json <<'EOF'
第一人称多行日记内容……
EOF

# 2. 更新或追加核心印象（角色 × 用户隔离）
node scripts/memory-cli.mjs set-core --conv "<conversationId>" --append "约定了每周复盘一次架构设计。" --json

# 3. 更新或追加跨角色共享的用户基础事实
node scripts/memory-cli.mjs set-shared --conv "<conversationId>" --append "偏爱零依赖、极简清晰的工程实现。" --json

# 4. 查看当前会话对应记忆概览或按标签筛选日记
node scripts/memory-cli.mjs list --conv "<conversationId>" [--tag <tag>] [--json]

# 5. 置顶 / 取消置顶 / 删除指定日记条目
node scripts/memory-cli.mjs pin --conv "<conversationId>" --id <entryId> [--unpin] --json
node scripts/memory-cli.mjs delete-journal --conv "<conversationId>" --id <entryId> --json
```

> 如确需跨组合写入其他历史卡片，可显式传入 `--char <characterId> --user <userId>`（若同时带有 `--conv` 且与当前激活组合不同，需显式追加 `--force`）。

记录并核验返回的 `characterId` / `userId` 无误后，自然以角色口吻简短回应，并可附上 [Soul Studio](sidecar://agy-soul/soul_studio/) 方便用户在「记忆手账」标签中随时翻阅、置顶或编辑。
<!-- PHASE2_MEMORY_SECTION_END -->
