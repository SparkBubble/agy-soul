// Soul Studio — Vanilla Frontend (Zero dependencies, zero build step)
(() => {
'use strict';
window.__AGY_SOUL_STUDIO_BOOTED__ = true;

const INHERIT_SENTINEL = '__inherit__';
const POLL_INTERVAL_MS = 1500;
const WORKSPACE_URI_TIMEOUT_MS = 250;
const API_TIMEOUT_MS = 10000;
const MAX_FAVORITES = 12;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const CJK_REGEX = /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g;

const AVATAR_PALETTE = [
  '#4f6ef7',
  '#8b5cf6',
  '#ec4899',
  '#10b981',
  '#f59e0b',
  '#06b6d4',
  '#6366f1',
  '#ef4444',
];

const SKELETON_CHARACTER_BY_LANG = {
  en: `I am {{char}}, … (describe identity or vibe in one line)

### Personality & Speaking Style
- Core personality and voice:
- How I address {{user}}:

### Dynamics & Boundaries
- Rhythm, boundaries, and habits when working or chatting together:`,
  'zh-CN': `我是{{char}}，……（一句话交代身份或气质）

### 性格与说话方式
- 核心性格与表达口吻：
- 称呼{{user}}的方式：

### 相处默契
- 一起工作或聊天时希望保持的节奏与边界：`,
};

const SKELETON_USER_BY_LANG = {
  en: `I am {{user}}, … (briefly share your role, craft, or what you are working on)

### Communication Preferences
- Preferred pacing, depth, and how to address me:
- Habits or pet peeves I want characters to remember:`,
  'zh-CN': `我是{{user}}，……（简短介绍自己的身份、领域或当下在忙的事）

### 沟通偏好
- 喜欢的回复节奏、深度与称呼方式：
- 希望角色记住的习惯或雷区：`,
};

const REFLECTION_COPY_PROMPT_BY_LANG = {
  en: 'Based on our conversation just now, write any moments or agreements worth remembering into your first-person diary; if you have new long-term impressions, update your core impressions or my shared facts too.',
  'zh-CN':
    '请结合我们刚才的对话，用你的第一人称口吻把值得记住的瞬间或约定写进你的日记本；如果有新的长期认识，也顺手更新一下核心印象或我的基础事实。',
};

const UI_I18N = {
  'zh-CN': {
    // Common
    'common.loading': '加载中…',
    'common.syncingSubline': '正在同步当前会话状态',
    'common.retry': '重试',
    'common.cancel': '取消',
    'common.save': '保存',
    'common.edit': '编辑',
    'common.delete': '删除',
    'common.confirmDelete': '确认删除',
    'common.close': '关闭',
    'common.copyFailed': '复制失败',
    'common.vanillaAgy': '原版 AGY',
    'common.vanillaShort': '原版',
    'common.noCard': '无卡',
    'common.noCardVanilla': '无卡原版',
    'common.inheritParent': '继承上级',
    'common.pinned': '已指定',
    'common.charsUnit': '字',
    'common.listSep': '；',
    'avatar.charGlyph': '角',
    'avatar.userGlyph': '我',
    'avatar.newGlyph': '新',

    // Language toggle
    'lang.toggleTitle': '切换界面语言 (中/EN)',
    'lang.toggleAria': '切换界面语言 (中/EN)',

    // Navigation & Tabs
    'nav.ariaLabel': 'Soul Studio 导航',
    'tab.stage': '装配',
    'tab.library': '卡片库',
    'tab.journal': '记忆手账',
    'tab.settings': '设置',

    // Header Console
    'header.pausedTitle': '已暂停（{pair}）',
    'header.pausedPill': '已暂停',
    'header.modeCompanionFull': '伴生工作模式',
    'header.modeImmersiveFull': '沉浸扮演模式',
    'header.sublinePaused': '暂停中（OOC），下条消息将回归原版',
    'header.sublineVanilla': '零注入原生模式',
    'header.sublineConv': '会话 {id}',
    'header.previewTooltipDefault': '点击预览完整灵魂包与徽章效果',
    'header.previewTooltip': '完整灵魂包约 {tokens} tokens（{chars} 字 · {budget}）— 点击预览',
    'header.pauseTooltip': '临时暂停或恢复当前会话扮演',
    'header.reanchorTooltip': '标记下条消息重新注入完整灵魂包',
    'header.btnPause': '⏸ 暂停',
    'header.btnResume': '▶ 恢复',
    'header.btnReanchor': '🔄 巩固灵魂',
    'header.syncFailedTitle': '同步失败',
    'header.disconnectedPill': '未连接',
    'header.syncFailedBanner': '同步失败：{msg}',
    'header.syncFailedFallback': '同步当前会话状态失败',
    'header.bootFailed': '界面初始化失败',
    'header.deliveryDefault': '原版 · 零注入',

    // API errors
    'error.requestTimeout': '请求超时，请点击重试',
    'error.requestFailed': '请求失败 ({status})',

    // Budget levels
    'budget.green': '清爽',
    'budget.yellow': '适中',
    'budget.orange': '偏长',

    // Sources & Scopes
    'source.conversation': '本对话',
    'source.draft': '新对话预选',
    'source.workspace': '继承项目',
    'source.global': '继承全局',
    'source.none': '原版',
    'subline.draftActive': '新对话预选 · 首条消息生效',
    'subline.draftInherit': '新对话 · 继承上级默认',
    'scope.conversation': '当前对话',
    'scope.workspace': '当前项目',
    'scope.global': '全局默认',
    'scope.newChatDraft': '新对话预选',
    'scope.draftHintActive': '已预选（待首条消息生效）',
    'scope.draftHintEmpty': '新对话空白页',
    'scope.draftCaption': '仅作用于即将开始的本次新对话，绝不修改项目或全局默认。',
    'scope.convCaption': '仅作用于当前对话，可单独覆盖项目或全局设置。',
    'scope.wsHintEmpty': '未检测项目',
    'scope.wsCaption': '作用于当前工作区项目内的所有对话（未单独覆盖的对话将自动继承）。',
    'scope.globalHint': '所有项目默认',
    'scope.globalCaption': '全局默认灵魂组合；子代理默认受防误染保护隔离。',
    'scope.clearDraft': '清除预选',
    'scope.modeLabel': '扮演模式',
    'scope.modeInherit': '↩ 继承上级',
    'scope.modeCardDefault': '跟随卡片默认',
    'scope.modeCompanion': '🤝 伴生',
    'scope.modeImmersive': '🎭 沉浸',
    'scope.modeHintCompanion': '已指定：伴生',
    'scope.modeHintImmersive': '已指定：沉浸',
    'scope.modeHintInherit': '继承上级（{parent}）',
    'mode.companionShort': '伴生',
    'mode.immersiveShort': '沉浸',
    'scopeLabel.workspace': '项目默认',
    'scopeLabel.conversation': '本对话',

    // Stage Tab
    'stage.favoritesTitle': '⭐ 常用搭配',
    'stage.favoriteAddBtn': '⭐ 收藏当前',
    'stage.favoriteInputPlaceholder': '给这组搭配起个名字（如：写代码搭档）',
    'stage.favoriteConfirmBtn': '收藏',
    'stage.favoritesEmpty': '暂无常用搭配。选好心仪组合后点击「⭐ 收藏当前」即可一键切换。',
    'stage.favApplyTitle': '应用搭配：{label}',
    'stage.favRemoveAria': '移除收藏 {label}',
    'stage.favRemoveTitle': '移除收藏',
    'stage.scopeTitle': '生效范围',
    'stage.scopeGroupAria': '绑定作用域',
    'stage.scopeModeAria': '该作用域扮演模式',
    'stage.tileInheritSub': '当前继承：{parent}',
    'stage.tileNoCharSub': '不使用模型人格扮演',
    'stage.tileNoUserSub': '不附带用户画像',
    'stage.tileDefaultTagline': '纯自由 Markdown 人格卡',

    // Pair Relationship Notes
    'pair.title': '角色 × 用户关系备注',
    'pair.needBoth': '需选双卡',
    'pair.written': '已写备注',
    'pair.blank': '空白',
    'pair.emptyHint': '同时生效「模型人格卡」与「用户人格卡」后，即可为这对组合撰写专属称呼、认识背景与相处默契。',
    'pair.placeholder': '纯自由 Markdown：例如彼此的专属称呼、一起做过的项目、独特相处约定……',
    'pair.saveBtn': '保存关系备注',
    'pair.statusUnsaved': '有未保存更改',
    'pair.statusSaved': '已保存',
    'pair.statusNotCreated': '尚未创建关系备注',

    // Cards & Library Tab
    'card.characterKind': '模型人格卡',
    'card.userKind': '用户人格卡',
    'library.kindGroupAria': '卡片类型',
    'library.newBtn': '+ 新建',
    'library.searchPlaceholder': '按名称、标语或标签筛选卡片…',
    'library.emptySearch': '没有匹配的卡片。',
    'library.emptyList': '还没有此类卡片，点击「+ 新建」开始创作。',
    'editor.newCardId': '新建（保存自动生成 ID）',
    'editor.unsavedTitle': '有未保存更改',
    'editor.rawToggle': '源码 .md',
    'editor.rawToggleTitle': '切换原始 .md 文件视图',
    'editor.clone': '克隆',
    'editor.deleteConfirm': '确认永久删除「{name}」并清理相关绑定？',
    'editor.unsavedConfirm': '当前卡片有未保存的改动，是否先保存再继续？',
    'editor.saveAndContinue': '保存并继续',
    'editor.discardChanges': '放弃改动',
    'editor.uploadAvatar': '上传头像',
    'editor.removeAvatar': '移除头像',
    'editor.avatarHint': '支持 PNG / JPG / WebP / 无脚本 SVG（≤ 2MB）',
    'editor.avatarHintNew': '请先保存卡片，再上传本地头像（≤ 2MB）',
    'editor.nameLabel': '名称',
    'editor.namePlaceholder': '输入角色或用户名称',
    'editor.defaultModeLabel': '默认模式',
    'editor.modeOptionCompanion': '伴生工作（companion）',
    'editor.modeOptionImmersive': '沉浸扮演（immersive）',
    'editor.taglineLabel': '一句话标语',
    'editor.taglinePlaceholder': '简短勾勒角色气质或用户特点',
    'editor.anchorLabel': '轻锚点（可选 1 行，周期巩固时优先使用）',
    'editor.anchorPlaceholder': '例如：{{char}}：简洁友好的对话搭档，自然称呼 {{user}}',
    'editor.tagsLabel': '标签（逗号分隔）',
    'editor.insertSkeleton': '✨ 插入写作灵感骨架',
    'editor.bodyPlaceholder': '正文完全自由 Markdown，没有任何模板限制——用你最顺手的方式描述 TA 的性格、说话风格、背景故事或相处偏好……',
    'editor.rawLabel': '完整 .md 源码（含 YAML Frontmatter；保存时仍保持不可变 id）',
    'editor.shortcutHint': '支持 Ctrl/Cmd + S 快捷保存',
    'editor.saveCard': '保存卡片',
    'editor.metricBody': '{chars} 字 · ~{tokens} tok',
    'editor.metricRaw': '{chars} 字',
    'editor.statusDirty': '有未保存更改（Ctrl/Cmd + S 保存）',
    'editor.statusNew': '填写后点击「保存卡片」创建',
    'editor.statusSynced': '已同步到本地 .md 文件',
    'editor.cloneSuffix': '{name} (副本)',

    // Journal Tab (Phase 2)
    'journal.pendingDotAria': '有待整理回忆',
    'journal.reflectionTitle': '💭 已积累多轮互动，适合整理一笔新回忆',
    'journal.reflectionDesc': '可在对话中让角色用第一人称记下近况，或直接在本手账中手动记录与整理。',
    'journal.copyReflectionBtn': '复制整理指令',
    'journal.dismissReflectionBtn': '稍后再说',
    'journal.contextTitle': '手账视角',
    'journal.followActive': '↩ 跟随当前对话',
    'journal.selectCharAria': '选择模型人格卡',
    'journal.selectUserAria': '选择用户人格卡',
    'journal.noCharOption': '（未选角色）',
    'journal.noUserOption': '（未选用户）',
    'journal.loadingStats': '正在读取灵魂记忆…',
    'journal.statsDisabled': '灵魂记忆注入当前在「设置」中已关闭（仍可在此编辑手账）',
    'journal.statsSummary': '基础事实 {shared} 字 · 核心印象 {core} 字 · 日记 {count} 条（置顶 {pinned}）',
    'journal.statsSelectHint': '选择角色或用户查看对应记忆档案',
    'journal.subviewAria': '记忆手账视图',
    'journal.subviewJournal': '第一人称日记',
    'journal.subviewCore': '核心印象',
    'journal.subviewShared': '用户基础事实',
    'journal.emptyPairJournal': '请同时选择「模型人格卡」与「用户人格卡」，即可翻阅或撰写该组合专属的角色第一人称日记本。',
    'journal.countLabel': '共 {count} 条日记',
    'journal.countPinnedSuffix': ' · 📌 {pinned} 条置顶',
    'journal.newEntryBtn': '+ 写一条日记',
    'journal.addHint': '以角色第一人称记录这一刻的相处瞬间或约定',
    'journal.addPlaceholder': '例如：今天和搭档一起攻克了一个顽固的并发竞态，ta 嘴上说着随便写写，其实连边界条件都收得极干净……',
    'journal.dateLabel': '日期',
    'journal.tagsShort': '标签',
    'journal.tagsCsvPlaceholder': '逗号分隔',
    'journal.tagsPlaceholder': '例如：设计, 约定',
    'journal.pinPriorityLabel': '📌 置顶（每次完整注入优先载入）',
    'journal.saveEntryBtn': '保存日记',
    'journal.filterAll': '全部 ({count})',
    'journal.filterPinned': '📌 置顶 ({count})',
    'journal.emptyEntries': '这本第一人称日记还是空白的。可以在对话里说「写进你的日记」，或点右上角「+ 写一条日记」。',
    'journal.emptyFiltered': '当前筛选条件下没有匹配的日记条目。',
    'journal.editTitle': '编辑日记 · {id}',
    'journal.pinShort': '📌 置顶',
    'journal.unpin': '取消置顶',
    'journal.pinTitle': '置顶该条目',
    'journal.deleteEntryConfirm': '确认删除这条日记？',
    'journal.emptyPairCore': '请同时选择「模型人格卡」与「用户人格卡」，即可编辑这对组合隔离保存的羁绊核心印象。',
    'journal.coreDefaultLabel': '角色对用户的核心印象（建议 ≤ 1000 字）',
    'journal.corePairLabel': '{char} 对 {user} 的核心印象（建议 ≤ 1000 字）',
    'journal.corePlaceholder': '自由 Markdown：角色视角下对用户的长期印象、重要约定、共同项目与关系演进……',
    'journal.coreStatusClean': '按角色 × 用户严格隔离保存',
    'journal.saveCoreBtn': '保存核心印象',
    'journal.emptyUserShared': '请先选择一张「用户人格卡」，即可查看或编辑跨角色共享的用户基础事实档案。',
    'journal.sharedDefaultLabel': '跨角色共享基础事实（建议 ≤ 800 字）',
    'journal.sharedUserLabel': '{user} 的跨角色共享基础事实（建议 ≤ 800 字）',
    'journal.sharedPlaceholder': '自由 Markdown：你的客观身份、常用技术栈、作息习惯、长期偏好与雷区——切换任何角色都无需反复自我介绍。',
    'journal.sharedStatusClean': '所有角色共享同一份用户基础事实',
    'journal.saveSharedBtn': '保存基础事实',
    'journal.loadFailed': '读取记忆手账失败',

    // Settings Tab
    'settings.languageTitle': '界面语言',
    'settings.languageDesc': '切换 Soul Studio 面板、底部胶囊与聊天徽章的显示语言',
    'settings.badgeStyleTitle': '聊天区徽章样式',
    'settings.badgeStyleDesc': '控制注入系统消息在聊天画布中的提示展示方式',
    'settings.badgeInline': '行内轻徽章',
    'settings.badgeNative': '原生折叠块',
    'settings.pillTitle': '对话框状态栏胶囊',
    'settings.pillDesc': '在对话框底部状态栏显示当前人格卡与快捷切换',
    'settings.pillStandby': '待机（未检测到 CDP）',
    'settings.pillActivePort': '已挂载（端口 {port}）',
    'settings.pillActive': '已挂载',
    'settings.pillConnectedWindows': '已连接 {count} 个宿主窗口',
    'settings.pillDisabled': '已关闭',
    'settings.pillError': '异常',
    'settings.pillErrorDetail': 'CDP 连接异常，可点击重新连接',
    'settings.pillConnecting': '连接中…',
    'settings.pillReconnect': '重新连接',
    'settings.reinjectCompactTitle': '/compact 后自动重注灵魂',
    'settings.reinjectCompactDesc': '检测到上下文压缩 Checkpoint 后自动补注完整灵魂包',
    'settings.periodicAnchorTitle': '周期轻锚点轮次',
    'settings.periodicAnchorDesc': '每 N 个用户回合补注 1 行轻量锚点（0 = 关闭，保护 KV Cache）',
    'settings.temporalTitle': '时间与久别重逢感知',
    'settings.temporalDesc': '完整注入附带本地时间，长静默归来附带 1 行自然重逢低语',
    'settings.reunionThreshold': '静默重逢阈值（分钟）',
    'settings.subagentsTitle': '允许全局人格作用于子代理',
    'settings.subagentsDesc': '默认关闭（防误染保护）：避免 /swarm 等后台工程子代理被全局人格意外接管',
    'settings.dataDirTitle': '统一数据目录',
    'settings.dataDirDesc': '所有纯 Markdown 卡片、关系备注、头像与配置均存放于此，卸载代码不删数据',
    'settings.copyPath': '复制路径',
    'settings.memoryEnabledTitle': '启用灵魂记忆与第一人称日记',
    'settings.memoryEnabledDesc': '完整注入时按硬预算载入用户基础事实、核心印象及角色置顶/近期日记',
    'settings.memoryMaxChars': '记忆注入字符上限（硬预算）',
    'settings.memoryRecentCount': '默认载入最近日记条数',
    'settings.memoryFlashback': '稳态对话关键词闪回旧日记（每条最多 1 次）',
    'settings.reflectionTurns': '沉淀回忆提醒轮次阈值',

    // Preview Modal
    'preview.title': '完整灵魂包预览',
    'preview.closeAria': '关闭预览',
    'preview.badgeLabel': '聊天区徽章预览（metadata.user_markdown）',
    'preview.promptLabel': '注入系统提示词（systemMessage）',
    'preview.emptyPrompt': '当前处于无卡原版或暂停状态，不会注入系统提示词。',
    'preview.copyBtn': '复制完整提示词',
    'preview.compiling': '正在实时编译预览…',
    'preview.metrics': '{chars} 字 · ~{tokens} tokens（{budget}）',
    'preview.failed': '预览失败',

    // Toasts
    'toast.draftCleared': '已清除新对话预选，恢复继承上级默认',
    'toast.draftModeSet': '已为新对话预选{mode}模式',
    'toast.globalModeDefault': '全局模式已恢复跟随卡片默认',
    'toast.globalModeSet': '全局默认模式已设为{mode}',
    'toast.scopeModeInherit': '{scope}模式已恢复继承上级',
    'toast.scopeModeSet': '{scope}模式已设为{mode}',
    'toast.draftFavApplied': '已为新对话预选常用搭配',
    'toast.modeSwitched': '已切换为{mode}',
    'toast.paused': '已暂停本对话扮演（OOC）',
    'toast.resumed': '已恢复灵魂扮演',
    'toast.reanchored': '已标记巩固，下条消息将重注完整灵魂包',
    'toast.pairSaved': '关系备注已保存',
    'toast.cardNameRequired': '请填写卡片名称',
    'toast.cardSaved': '卡片已原子保存',
    'toast.cardCloned': '已克隆为「{name}」',
    'toast.cardDeleted': '卡片已删除并清理关联绑定',
    'toast.avatarTooLarge': '头像文件超过 2MB 上限',
    'toast.avatarUpdated': '头像已更新',
    'toast.settingsSaved': '设置已保存',
    'toast.sharedSaved': '用户基础事实已保存',
    'toast.coreSaved': '核心印象已保存',
    'toast.journalContentRequired': '请先写下日记内容',
    'toast.journalAdded': '已记入第一人称日记本',
    'toast.reflectionDismissed': '已暂时收起整理提醒',
    'toast.noPromptToCopy': '当前没有可复制的提示词',
    'toast.previewCopied': '已复制完整灵魂包提示词',
    'toast.favLabelRequired': '请输入搭配名称',
    'toast.favAdded': '已收藏「{label}」',
    'toast.favApplied': '已应用常用搭配',
    'toast.favRemoved': '已移除收藏',
    'toast.saveBeforeRawToggle': '请先保存当前更改，再切换源码 / 表单视图',
    'toast.reflectionCopied': '已复制整理指令，粘贴发给角色即可记事',
    'toast.journalPinned': '已置顶该条日记',
    'toast.journalUnpinned': '已取消置顶',
    'toast.journalEmptyEdit': '日记内容不能为空',
    'toast.journalUpdated': '日记已更新',
    'toast.journalDeleted': '日记已删除',
    'toast.dataDirCopied': '已复制数据目录路径',
    'toast.pillReattachedPort': '已重新挂载状态栏胶囊（端口 {port}）',
    'toast.pillReattached': '已重新挂载状态栏胶囊',
    'toast.pillDisabled': '对话框状态栏胶囊已关闭',
    'toast.pillError': '状态栏胶囊连接异常',
    'toast.pillStandby': '未检测到可用 CDP 端口，当前处于待机',
    'toast.pillRefreshFailed': '刷新胶囊状态失败',
    'toast.feedbackSavedHint': '已保存',
    'ai.refineBtn': '✨ AI 润色',
    'ai.refineTitle': '让 Gemini 帮我润色或改写当前卡片',
    'ai.genTitle': '✨ 让 Gemini 从想法或图片生成',
    'ai.promptPlaceholder': '描述角色气质、说话方式、或用户背景（可搭配参考图，Gemini 会自动看图写卡并设为头像）…',
    'ai.attachImage': '🖼️ 附加参考图',
    'ai.refPreviewAlt': '参考图预览',
    'ai.removeRef': '移除',
    'ai.autoBindChat': '生成后装配到当前对话',
    'ai.submitBtn': '✨ 发给 Gemini 生成',
    'ai.submittingBtn': '发送中…',
    'ai.statusDefault': '直接说出你的想法或上传图片，无需手填繁琐表单',
    'ai.statusRefReady': '参考图已就绪，点击「发给 Gemini 生成」即可看图写卡并设为头像',
    'ai.statusSending': '正在发送给 Gemini…',
    'ai.statusSent': '已发给 Gemini！生成落盘后卡片库会自动刷新',
    'ai.statusCopiedFallback': '未能直连当前对话，已复制生成指令到剪贴板，请直接粘贴发送',
    'ai.statusFallback': '未能直连当前对话，请在聊天框中描述想法或图片让 Gemini 生成',
    'ai.manualCollapse': '收起手动表单 ▴',
    'ai.manualExpand': '手动填写表单 / 原始 .md ▾',
    'toast.refTooLarge': '参考图超过 2MB 上限',
    'toast.refStaged': '参考图已暂存',
    'toast.aiPromptRequired': '请先输入想法或附加一张参考图',
    'toast.aiSent': '已发给 Gemini，生成完成后将自动同步到卡片库',
    'toast.aiCopiedFallback': '未能直连对话，已复制生成指令，请粘贴到聊天框发送',
    'toast.aiFailed': '发送失败',

    // Compat & Updater
    'compat.badgeDegraded':
      '检测到 {version} 宿主 metadata 缺陷，已自动降级为原生折叠块以确保人格正常注入（2.36.x Linux 或后续宿主修复后将自动生效）。',
    'compat.badgeInlineAdvisory':
      '兼容性提示：行内轻徽章会附带非空 metadata.user_markdown，在 Antigravity 2.37.0 或 macOS 2.36.0 上会触发宿主 ScrubInternalFields panic。如遇未注入请切回「原生折叠块」（插件检测到丢弃时亦会自动降级重试一次）。',
    'compat.currentHost': '当前 Antigravity 版本',
    'feedback.savedToOverridden': '已保存至{scope}（当前对话已被更高作用域覆盖，暂未影响本对话）',
    'feedback.revertedInherit': '已恢复继承上级',
    'feedback.clearedChar': '已切换为无卡原版',
    'feedback.clearedUser': '已清除用户卡',
    'feedback.selectedCard': '已选择「{name}」',
    'feedback.suffixPendingInject': ' · 将在下条消息注入',
    'feedback.suffixPendingClear': ' · 将在下条消息回归原版',
    'feedback.suffixPendingReinject': ' · 将在下条消息重注',
    'feedback.suffixVerified': ' · 当前对话已核验',
    'feedback.suffixDraft': ' · 新对话首轮生效',
    'update.title': '插件版本与更新',
    'update.applyingShort': '更新中',
    'update.tooltipApplying': '正在更新 Soul Studio…',
    'update.tooltipChecking': '正在检查上游更新…',
    'update.tooltipAvailableAuto': '发现新版本 v{latest}（当前 v{current}）— 点击一键更新',
    'update.tooltipAvailableManual': '发现新版本 v{latest}（当前 v{current}）— 点击查看升级说明',
    'update.tooltipCurrent': '当前版本 v{current} — 点击检查更新',
    'update.tooltipDefault': '检查 Soul Studio 更新',
    'update.detailApplyingVer': '正在下载并应用 v{latest}，请稍候…',
    'update.detailApplying': '正在应用更新，请稍候…',
    'update.detailChecking': '正在连接 GitHub 检查最新版本…',
    'update.detailDefault': '点击检查 GitHub 上游更新',
    'update.detailAvailableAuto': '点击一键自动更新（绝不触碰你的角色卡与记忆数据）',
    'update.detailAvailable': '发现新版本 v{latest} · {suffix}',
    'update.detailManualFallback': '当前安装模式不支持自动更新',
    'update.detailOffline': '无法连接 GitHub，请稍后重试',
    'update.detailRateLimited': 'GitHub API 请求受限，请稍后重试',
    'update.detailUpToDate': '已是最新版本（v{current}）{modeHint}',
    'update.detailCurrentMode': '当前版本 v{current} · {reason}',
    'update.btnCheck': '检查更新',
    'update.btnChecking': '检查中…',
    'update.btnApplyVer': '一键更新至 v{latest}',
    'update.btnApply': '一键更新',
    'update.btnApplying': '更新中…',
    'update.toastAvailableAuto': '发现新版本 v{latest}，再次点击即可一键更新',
    'update.toastAvailableManual': '发现新版本 v{latest}',
    'update.toastOffline': '无法连接 GitHub 检查更新',
    'update.toastRateLimited': 'GitHub API 限流，请稍后再试',
    'update.toastUpToDate': '已是最新版本 v{current}',
    'update.toastCheckFailed': '检查更新失败',
    'update.toastRestarting': '已更新至 v{version}，正在重启 Soul Studio…',
    'update.toastUpdatedReload': '已更新至 v{version}，重载插件后生效',
    'update.toastAlreadyLatest': '当前已是最新版本',
    'update.toastApplyFailed': '自动更新失败',
  },
  en: {
    // Common
    'common.loading': 'Loading…',
    'common.syncingSubline': 'Syncing current conversation state',
    'common.retry': 'Retry',
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.edit': 'Edit',
    'common.delete': 'Delete',
    'common.confirmDelete': 'Confirm Delete',
    'common.close': 'Close',
    'common.copyFailed': 'Copy failed',
    'common.vanillaAgy': 'Vanilla AGY',
    'common.vanillaShort': 'Vanilla',
    'common.noCard': 'None',
    'common.noCardVanilla': 'Vanilla (No Card)',
    'common.inheritParent': 'Inherit Parent',
    'common.pinned': 'Selected',
    'common.charsUnit': 'chars',
    'common.listSep': '; ',
    'avatar.charGlyph': 'C',
    'avatar.userGlyph': 'U',
    'avatar.newGlyph': 'N',

    // Language toggle
    'lang.toggleTitle': 'Switch interface language (中/EN)',
    'lang.toggleAria': 'Switch interface language (中/EN)',

    // Navigation & Tabs
    'nav.ariaLabel': 'Soul Studio Navigation',
    'tab.stage': 'Stage',
    'tab.library': 'Library',
    'tab.journal': 'Memory Journal',
    'tab.settings': 'Settings',

    // Header Console
    'header.pausedTitle': 'Paused ({pair})',
    'header.pausedPill': 'Paused',
    'header.modeCompanionFull': 'Companion Mode',
    'header.modeImmersiveFull': 'Immersive Roleplay Mode',
    'header.sublinePaused': 'Paused (OOC); next message returns to vanilla',
    'header.sublineVanilla': 'Zero-injection vanilla mode',
    'header.sublineConv': 'Chat {id}',
    'header.previewTooltipDefault': 'Click to preview full soul package & chat badge',
    'header.previewTooltip': 'Full soul package ~{tokens} tokens ({chars} chars · {budget}) — click to preview',
    'header.pauseTooltip': 'Temporarily pause or resume persona for this chat',
    'header.reanchorTooltip': 'Schedule full soul package re-injection on the next message',
    'header.btnPause': '⏸ Pause',
    'header.btnResume': '▶ Resume',
    'header.btnReanchor': '🔄 Re-anchor',
    'header.syncFailedTitle': 'Sync Failed',
    'header.disconnectedPill': 'Offline',
    'header.syncFailedBanner': 'Sync failed: {msg}',
    'header.syncFailedFallback': 'Failed to sync current conversation state',
    'header.bootFailed': 'UI initialization failed',
    'header.deliveryDefault': 'Vanilla · Zero Inject',

    // API errors
    'error.requestTimeout': 'Request timed out; please retry',
    'error.requestFailed': 'Request failed ({status})',

    // Budget levels
    'budget.green': 'Light',
    'budget.yellow': 'Moderate',
    'budget.orange': 'Long',

    // Sources & Scopes
    'source.conversation': 'This Chat',
    'source.draft': 'New Chat Draft',
    'source.workspace': 'Project',
    'source.global': 'Global',
    'source.none': 'Vanilla',
    'subline.draftActive': 'New-chat draft · applies on message #1',
    'subline.draftInherit': 'New chat · inherits parent default',
    'scope.conversation': 'This Chat',
    'scope.workspace': 'Project',
    'scope.global': 'Global Default',
    'scope.newChatDraft': 'New Chat Draft',
    'scope.draftHintActive': 'Pre-selected (applies on message #1)',
    'scope.draftHintEmpty': 'Blank new chat',
    'scope.draftCaption': 'Applies only to this upcoming chat without modifying project or global defaults.',
    'scope.convCaption': 'Applies only to this conversation; overrides project or global defaults.',
    'scope.wsHintEmpty': 'No project detected',
    'scope.wsCaption': 'Applies to all chats in this workspace unless overridden per conversation.',
    'scope.globalHint': 'Default for all projects',
    'scope.globalCaption': 'Global default persona pair; subagents stay isolated by default.',
    'scope.clearDraft': 'Clear Draft',
    'scope.modeLabel': 'Roleplay Mode',
    'scope.modeInherit': '↩ Inherit Parent',
    'scope.modeCardDefault': 'Card Default',
    'scope.modeCompanion': '🤝 Companion',
    'scope.modeImmersive': '🎭 Immersive',
    'scope.modeHintCompanion': 'Pinned: Companion',
    'scope.modeHintImmersive': 'Pinned: Immersive',
    'scope.modeHintInherit': 'Inherited ({parent})',
    'mode.companionShort': 'Companion',
    'mode.immersiveShort': 'Immersive',
    'scopeLabel.workspace': 'Project default',
    'scopeLabel.conversation': 'This chat',

    // Stage Tab
    'stage.favoritesTitle': '⭐ Favorites',
    'stage.favoriteAddBtn': '⭐ Save Current',
    'stage.favoriteInputPlaceholder': 'Name this preset (e.g., Coding Partner)',
    'stage.favoriteConfirmBtn': 'Save',
    'stage.favoritesEmpty': 'No favorites yet. Pick a combo and click "⭐ Save Current" for one-click switching.',
    'stage.favApplyTitle': 'Apply preset: {label}',
    'stage.favRemoveAria': 'Remove favorite {label}',
    'stage.favRemoveTitle': 'Remove favorite',
    'stage.scopeTitle': 'Effective Scope',
    'stage.scopeGroupAria': 'Binding Scope',
    'stage.scopeModeAria': 'Scope Roleplay Mode',
    'stage.tileInheritSub': 'Inherits: {parent}',
    'stage.tileNoCharSub': 'No character persona active',
    'stage.tileNoUserSub': 'No user profile attached',
    'stage.tileDefaultTagline': 'Free-form Markdown persona card',

    // Pair Relationship Notes
    'pair.title': 'Character × User Relationship Notes',
    'pair.needBoth': 'Select both cards',
    'pair.written': 'Notes added',
    'pair.blank': 'Empty',
    'pair.emptyHint': 'Activate both a Character Card and a User Card to write custom nicknames, backstory, and shared dynamics for this pair.',
    'pair.placeholder': 'Free-form Markdown: e.g., mutual nicknames, projects built together, unique dynamics…',
    'pair.saveBtn': 'Save Relationship Notes',
    'pair.statusUnsaved': 'Unsaved changes',
    'pair.statusSaved': 'Saved',
    'pair.statusNotCreated': 'No relationship notes yet',

    // Cards & Library Tab
    'card.characterKind': 'Character Card',
    'card.userKind': 'User Card',
    'library.kindGroupAria': 'Card Type',
    'library.newBtn': '+ New',
    'library.searchPlaceholder': 'Filter cards by name, tagline, or tags…',
    'library.emptySearch': 'No matching cards found.',
    'library.emptyList': 'No cards of this type yet. Click "+ New" to create one.',
    'editor.newCardId': 'New (ID generated on save)',
    'editor.unsavedTitle': 'Unsaved changes',
    'editor.rawToggle': 'Raw .md',
    'editor.rawToggleTitle': 'Toggle raw .md file view',
    'editor.clone': 'Clone',
    'editor.deleteConfirm': 'Permanently delete "{name}" and clean up its bindings?',
    'editor.unsavedConfirm': 'You have unsaved changes on this card. Save before switching?',
    'editor.saveAndContinue': 'Save & Continue',
    'editor.discardChanges': 'Discard',
    'editor.uploadAvatar': 'Upload Avatar',
    'editor.removeAvatar': 'Remove Avatar',
    'editor.avatarHint': 'Supports PNG / JPG / WebP / script-free SVG (≤ 2MB)',
    'editor.avatarHintNew': 'Save the card first before uploading a local avatar (≤ 2MB)',
    'editor.nameLabel': 'Name',
    'editor.namePlaceholder': 'Enter a character or user name',
    'editor.defaultModeLabel': 'Default Mode',
    'editor.modeOptionCompanion': 'Companion (companion)',
    'editor.modeOptionImmersive': 'Immersive (immersive)',
    'editor.taglineLabel': 'Tagline',
    'editor.taglinePlaceholder': 'Briefly capture character vibe or user profile',
    'editor.anchorLabel': 'Light Anchor (optional 1-liner for periodic reinforcement)',
    'editor.anchorPlaceholder': 'e.g., {{char}}: concise, friendly partner who addresses {{user}} naturally',
    'editor.tagsLabel': 'Tags (comma-separated)',
    'editor.insertSkeleton': '✨ Insert Writing Skeleton',
    'editor.bodyPlaceholder': 'Free-form Markdown with zero template restrictions — describe personality, speaking style, backstory, or preferences in your own words…',
    'editor.rawLabel': 'Full .md source (including YAML Frontmatter; immutable ID is preserved on save)',
    'editor.shortcutHint': 'Supports Ctrl/Cmd + S quick save',
    'editor.saveCard': 'Save Card',
    'editor.metricBody': '{chars} chars · ~{tokens} tok',
    'editor.metricRaw': '{chars} chars',
    'editor.statusDirty': 'Unsaved changes (Ctrl/Cmd + S to save)',
    'editor.statusNew': 'Fill in details and click "Save Card" to create',
    'editor.statusSynced': 'Synced to local .md file',
    'editor.cloneSuffix': '{name} (Copy)',

    // Journal Tab (Phase 2)
    'journal.pendingDotAria': 'Pending memories to organize',
    'journal.reflectionTitle': '💭 Several turns accumulated — a good moment to log a memory',
    'journal.reflectionDesc': 'Ask the character in chat to record a first-person entry, or write and organize memories directly here.',
    'journal.copyReflectionBtn': 'Copy Reflection Prompt',
    'journal.dismissReflectionBtn': 'Later',
    'journal.contextTitle': 'Journal Perspective',
    'journal.followActive': '↩ Follow Active Chat',
    'journal.selectCharAria': 'Select Character Card',
    'journal.selectUserAria': 'Select User Card',
    'journal.noCharOption': '(No character selected)',
    'journal.noUserOption': '(No user selected)',
    'journal.loadingStats': 'Loading soul memory…',
    'journal.statsDisabled': 'Soul memory injection is currently turned off in Settings (you can still edit entries here)',
    'journal.statsSummary': 'Shared {shared} chars · Core {core} chars · Diary {count} ({pinned} pinned)',
    'journal.statsSelectHint': 'Select a character or user card to view memory archives',
    'journal.subviewAria': 'Memory Journal Views',
    'journal.subviewJournal': 'First-Person Diary',
    'journal.subviewCore': 'Core Impressions',
    'journal.subviewShared': 'Shared User Facts',
    'journal.emptyPairJournal': 'Select both a Character Card and a User Card to read or write this pair\'s first-person diary.',
    'journal.countLabel': '{count} entries',
    'journal.countPinnedSuffix': ' · 📌 {pinned} pinned',
    'journal.newEntryBtn': '+ Write Entry',
    'journal.addHint': 'Record a moment or agreement in the character\'s first-person voice',
    'journal.addPlaceholder': 'e.g., Tackled a stubborn race condition with my partner today — they kept it clean down to the edge cases…',
    'journal.dateLabel': 'Date',
    'journal.tagsShort': 'Tags',
    'journal.tagsCsvPlaceholder': 'Comma-separated',
    'journal.tagsPlaceholder': 'e.g., design, pact',
    'journal.pinPriorityLabel': '📌 Pin (prioritized on every full injection)',
    'journal.saveEntryBtn': 'Save Entry',
    'journal.filterAll': 'All ({count})',
    'journal.filterPinned': '📌 Pinned ({count})',
    'journal.emptyEntries': 'This first-person diary is empty. Ask the character to "write this in your diary" or click "+ Write Entry" above.',
    'journal.emptyFiltered': 'No diary entries match the current filter.',
    'journal.editTitle': 'Edit Entry · {id}',
    'journal.pinShort': '📌 Pin',
    'journal.unpin': 'Unpin',
    'journal.pinTitle': 'Pin this entry',
    'journal.deleteEntryConfirm': 'Delete this diary entry?',
    'journal.emptyPairCore': 'Select both a Character Card and a User Card to edit isolated core impressions for this pair.',
    'journal.coreDefaultLabel': 'Core impressions of the user (recommended ≤ 1000 chars)',
    'journal.corePairLabel': '{char}\'s core impressions of {user} (recommended ≤ 1000 chars)',
    'journal.corePlaceholder': 'Free-form Markdown: long-term impressions from the character\'s perspective, key agreements, shared projects, and relationship arc…',
    'journal.coreStatusClean': 'Strictly isolated per Character × User pair',
    'journal.saveCoreBtn': 'Save Core Impressions',
    'journal.emptyUserShared': 'Select a User Card first to view or edit basic user facts shared across all characters.',
    'journal.sharedDefaultLabel': 'Cross-character shared facts (recommended ≤ 800 chars)',
    'journal.sharedUserLabel': '{user}\'s cross-character shared facts (recommended ≤ 800 chars)',
    'journal.sharedPlaceholder': 'Free-form Markdown: your role, tech stack, habits, long-term preferences, and pet peeves — shared across every character without repeating yourself.',
    'journal.sharedStatusClean': 'Shared across all characters for this user',
    'journal.saveSharedBtn': 'Save Basic Facts',
    'journal.loadFailed': 'Failed to load memory journal',

    // Settings Tab
    'settings.languageTitle': 'Interface Language',
    'settings.languageDesc': 'Switch display language for Soul Studio, composer pill, and chat badges',
    'settings.badgeStyleTitle': 'Chat Badge Style',
    'settings.badgeStyleDesc': 'Control how injected system notifications appear in the chat canvas',
    'settings.badgeInline': 'Inline Badge',
    'settings.badgeNative': 'Native Collapsible',
    'settings.pillTitle': 'Composer Status Bar Pill',
    'settings.pillDesc': 'Show active persona & quick switcher in the bottom composer status bar',
    'settings.pillStandby': 'Standby (CDP not detected)',
    'settings.pillActivePort': 'Attached (port {port})',
    'settings.pillActive': 'Attached',
    'settings.pillConnectedWindows': 'Connected to {count} host window(s)',
    'settings.pillDisabled': 'Disabled',
    'settings.pillError': 'Error',
    'settings.pillErrorDetail': 'CDP connection error; click Reconnect to retry',
    'settings.pillConnecting': 'Connecting…',
    'settings.pillReconnect': 'Reconnect',
    'settings.reinjectCompactTitle': 'Auto Re-inject After /compact',
    'settings.reinjectCompactDesc': 'Automatically re-inject full soul package after a context compaction checkpoint',
    'settings.periodicAnchorTitle': 'Periodic Light Anchor Turns',
    'settings.periodicAnchorDesc': 'Inject a 1-line anchor every N user turns (0 = off, preserves KV Cache)',
    'settings.temporalTitle': 'Temporal & Reunion Awareness',
    'settings.temporalDesc': 'Attach local time on full injection and a brief reunion whisper after long silence',
    'settings.reunionThreshold': 'Reunion silence threshold (minutes)',
    'settings.subagentsTitle': 'Apply Global Persona to Subagents',
    'settings.subagentsDesc': 'Off by default (isolation guard): prevents background workers like /swarm from inheriting global persona',
    'settings.dataDirTitle': 'Unified Data Directory',
    'settings.dataDirDesc': 'All Markdown cards, relationship notes, avatars, and configs live here; uninstalling code never deletes your data',
    'settings.copyPath': 'Copy Path',
    'settings.memoryEnabledTitle': 'Enable Soul Memory & First-Person Diary',
    'settings.memoryEnabledDesc': 'Load shared user facts, core impressions, and pinned/recent diary entries within a hard budget on full injection',
    'settings.memoryMaxChars': 'Memory injection character cap (hard budget)',
    'settings.memoryRecentCount': 'Recent diary entries loaded by default',
    'settings.memoryFlashback': 'Keyword flashback of older diary entries (max once each)',
    'settings.reflectionTurns': 'Reflection reminder turn threshold',

    // Preview Modal
    'preview.title': 'Full Soul Package Preview',
    'preview.closeAria': 'Close Preview',
    'preview.badgeLabel': 'Chat Badge Preview (metadata.user_markdown)',
    'preview.promptLabel': 'Injected System Prompt (systemMessage)',
    'preview.emptyPrompt': 'Currently in Vanilla or Paused state; no system prompt will be injected.',
    'preview.copyBtn': 'Copy Full Prompt',
    'preview.compiling': 'Compiling live preview…',
    'preview.metrics': '{chars} chars · ~{tokens} tokens ({budget})',
    'preview.failed': 'Preview failed',

    // Toasts
    'toast.draftCleared': 'Cleared new-chat draft; reverted to inherited default',
    'toast.draftModeSet': 'Pre-selected {mode} mode for new chat',
    'toast.globalModeDefault': 'Global mode reset to follow card default',
    'toast.globalModeSet': 'Global default mode set to {mode}',
    'toast.scopeModeInherit': '{scope} mode reverted to inherit parent',
    'toast.scopeModeSet': '{scope} mode set to {mode}',
    'toast.draftFavApplied': 'Applied favorite preset to new-chat draft',
    'toast.modeSwitched': 'Switched to {mode}',
    'toast.paused': 'Persona paused for this chat (OOC)',
    'toast.resumed': 'Persona resumed for this chat',
    'toast.reanchored': 'Scheduled full soul re-injection for the next message',
    'toast.pairSaved': 'Relationship notes saved',
    'toast.cardNameRequired': 'Please enter a card name',
    'toast.cardSaved': 'Card saved atomically',
    'toast.cardCloned': 'Cloned as "{name}"',
    'toast.cardDeleted': 'Card deleted and bindings cleaned up',
    'toast.avatarTooLarge': 'Avatar file exceeds the 2MB limit',
    'toast.avatarUpdated': 'Avatar updated',
    'toast.settingsSaved': 'Settings saved',
    'toast.sharedSaved': 'Shared user facts saved',
    'toast.coreSaved': 'Core impressions saved',
    'toast.journalContentRequired': 'Please write a diary entry first',
    'toast.journalAdded': 'Added to first-person diary',
    'toast.reflectionDismissed': 'Reflection reminder dismissed for now',
    'toast.noPromptToCopy': 'No system prompt to copy right now',
    'toast.previewCopied': 'Copied full soul prompt',
    'toast.favLabelRequired': 'Please enter a preset name',
    'toast.favAdded': 'Saved favorite "{label}"',
    'toast.favApplied': 'Applied favorite preset',
    'toast.favRemoved': 'Favorite removed',
    'toast.saveBeforeRawToggle': 'Save current changes before switching Raw / Form view',
    'toast.reflectionCopied': 'Reflection prompt copied; paste in chat for the character to record',
    'toast.journalPinned': 'Diary entry pinned',
    'toast.journalUnpinned': 'Diary entry unpinned',
    'toast.journalEmptyEdit': 'Diary entry content cannot be empty',
    'toast.journalUpdated': 'Diary entry updated',
    'toast.journalDeleted': 'Diary entry deleted',
    'toast.dataDirCopied': 'Copied data directory path',
    'toast.pillReattachedPort': 'Reattached composer pill (port {port})',
    'toast.pillReattached': 'Reattached composer pill',
    'toast.pillDisabled': 'Composer status bar pill is disabled',
    'toast.pillError': 'Composer pill connection error',
    'toast.pillStandby': 'No reachable CDP port detected; pill is in standby',
    'toast.pillRefreshFailed': 'Failed to refresh pill status',
    'toast.feedbackSavedHint': 'Saved',
    'ai.refineBtn': '✨ AI Refine',
    'ai.refineTitle': 'Ask Gemini to refine or rewrite this card',
    'ai.genTitle': '✨ Ask Gemini from Idea or Image',
    'ai.promptPlaceholder': 'Describe personality, speaking style, or user background (attach an optional image — Gemini inspects it and sets the avatar automatically)…',
    'ai.attachImage': '🖼️ Attach Image',
    'ai.refPreviewAlt': 'Reference preview',
    'ai.removeRef': 'Remove',
    'ai.autoBindChat': 'Bind to current chat after creating',
    'ai.submitBtn': '✨ Send to Gemini',
    'ai.submittingBtn': 'Sending…',
    'ai.statusDefault': 'Describe an idea or upload an image — no manual form filling needed',
    'ai.statusRefReady': 'Reference image staged — click "Send to Gemini" to inspect and set avatar',
    'ai.statusSending': 'Sending request to Gemini…',
    'ai.statusSent': 'Sent to Gemini! Library refreshes automatically once saved',
    'ai.statusCopiedFallback': 'Direct chat unavailable; copied prompt to clipboard — paste in chat to generate',
    'ai.statusFallback': 'Direct chat unavailable; describe your idea or image in chat for Gemini to generate',
    'ai.manualCollapse': 'Collapse Manual Form ▴',
    'ai.manualExpand': 'Manual Form / Raw .md ▾',
    'toast.refTooLarge': 'Reference image exceeds the 2MB limit',
    'toast.refStaged': 'Reference image staged',
    'toast.aiPromptRequired': 'Please enter an idea or attach a reference image first',
    'toast.aiSent': 'Sent to Gemini; library syncs automatically when ready',
    'toast.aiCopiedFallback': 'Direct chat unavailable; prompt copied to clipboard',
    'toast.aiFailed': 'Failed to send to Gemini',

    // Compat & Updater
    'compat.badgeDegraded':
      'Detected {version} host metadata issue; automatically fell back to native collapsible block so persona injection succeeds (inline badge remains available on Linux 2.36.x or fixed hosts).',
    'compat.badgeInlineAdvisory':
      'Compatibility advisory: inline badge attaches non-empty metadata.user_markdown, which can trigger a ScrubInternalFields panic on Antigravity 2.37.0 or macOS 2.36.0. Switch to Native Collapsible if injection drops (auto-retry also falls back once safely).',
    'compat.currentHost': 'current Antigravity host',
    'feedback.savedToOverridden': 'Saved to {scope} (currently overridden for this chat)',
    'feedback.revertedInherit': 'Reverted to inherit parent',
    'feedback.clearedChar': 'Switched to Vanilla (no card)',
    'feedback.clearedUser': 'Cleared user card',
    'feedback.selectedCard': 'Selected "{name}"',
    'feedback.suffixPendingInject': ' · Injects on next message',
    'feedback.suffixPendingClear': ' · Reverts to vanilla on next message',
    'feedback.suffixPendingReinject': ' · Re-injects on next message',
    'feedback.suffixVerified': ' · Verified active',
    'feedback.suffixDraft': ' · Applies on turn 1 of new chat',
    'update.title': 'Plugin Version & Updates',
    'update.applyingShort': 'Updating',
    'update.tooltipApplying': 'Updating Soul Studio…',
    'update.tooltipChecking': 'Checking GitHub for updates…',
    'update.tooltipAvailableAuto': 'Update available: v{latest} (current v{current}) — click to update',
    'update.tooltipAvailableManual': 'Update available: v{latest} (current v{current}) — click for details',
    'update.tooltipCurrent': 'Current version v{current} — click to check for updates',
    'update.tooltipDefault': 'Check Soul Studio updates',
    'update.detailApplyingVer': 'Downloading and applying v{latest}…',
    'update.detailApplying': 'Applying update…',
    'update.detailChecking': 'Checking GitHub for the latest release…',
    'update.detailDefault': 'Click to check GitHub for upstream updates',
    'update.detailAvailableAuto': 'Click to auto-update (never touches your cards or memories)',
    'update.detailAvailable': 'New version v{latest} available · {suffix}',
    'update.detailManualFallback': 'Auto-update is unavailable in this install mode',
    'update.detailOffline': 'Unable to reach GitHub; please try again later',
    'update.detailRateLimited': 'GitHub API rate limit reached; try again later',
    'update.detailUpToDate': 'Up to date (v{current}){modeHint}',
    'update.detailCurrentMode': 'Current v{current} · {reason}',
    'update.btnCheck': 'Check Updates',
    'update.btnChecking': 'Checking…',
    'update.btnApplyVer': 'Update to v{latest}',
    'update.btnApply': 'Update Now',
    'update.btnApplying': 'Updating…',
    'update.toastAvailableAuto': 'New version v{latest} available — click again to update',
    'update.toastAvailableManual': 'New version v{latest} available',
    'update.toastOffline': 'Unable to reach GitHub to check for updates',
    'update.toastRateLimited': 'GitHub API rate limited; please try again later',
    'update.toastUpToDate': 'Already up to date (v{current})',
    'update.toastCheckFailed': 'Update check failed',
    'update.toastRestarting': 'Updated to v{version}; restarting Soul Studio…',
    'update.toastUpdatedReload': 'Updated to v{version}; reload plugin to apply',
    'update.toastAlreadyLatest': 'Already on the latest version',
    'update.toastApplyFailed': 'Auto-update failed',
  },
};

function getUiLang() {
  const raw = String(state.bootstrap?.settings?.language || 'en').trim().toLowerCase();
  return raw === 'zh' || raw.startsWith('zh-') || raw.startsWith('zh_') ? 'zh-CN' : 'en';
}

function uiT(key, vars = {}) {
  const lang = getUiLang();
  const dict = UI_I18N[lang] || UI_I18N.en;
  const template = dict[key] ?? UI_I18N.en[key] ?? UI_I18N['zh-CN'][key] ?? key;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (m, k) =>
    Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== undefined && vars[k] !== null
      ? String(vars[k])
      : m,
  );
}

function getCardSkeleton(kind) {
  const lang = getUiLang();
  const map = kind === 'character' ? SKELETON_CHARACTER_BY_LANG : SKELETON_USER_BY_LANG;
  return map[lang] || map.en;
}

function getReflectionCopyPrompt() {
  const lang = getUiLang();
  return REFLECTION_COPY_PROMPT_BY_LANG[lang] || REFLECTION_COPY_PROMPT_BY_LANG.en;
}

function getBudgetLabel(level) {
  return uiT(`budget.${level}`) || uiT('budget.green');
}

function syncLanguageControls() {
  const lang = getUiLang();
  if (document.documentElement) {
    document.documentElement.lang = lang;
  }
  const toggleBtn = $('btn-lang-toggle');
  if (toggleBtn) {
    toggleBtn.dataset.lang = lang;
    toggleBtn.title = uiT('lang.toggleTitle');
    toggleBtn.setAttribute('aria-label', uiT('lang.toggleAria'));
    toggleBtn.disabled = Boolean(state.langSwitching);
    const parts = toggleBtn.querySelectorAll?.('[data-lang-part]') || [];
    for (const seg of parts) {
      seg.classList.toggle('is-active', seg.dataset.langPart === lang);
    }
  }
  const btnEn = $('btn-lang-en');
  const btnZh = $('btn-lang-zh');
  if (btnEn) btnEn.classList.toggle('is-active', lang === 'en');
  if (btnZh) btnZh.classList.toggle('is-active', lang === 'zh-CN');
}

function applyStaticI18n() {
  syncLanguageControls();
  if (typeof document.querySelectorAll === 'function') {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset?.i18n;
      if (key) el.textContent = uiT(key);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.dataset?.i18nPlaceholder;
      if (key) el.placeholder = uiT(key);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.dataset?.i18nTitle;
      if (key) el.title = uiT(key);
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const key = el.dataset?.i18nAriaLabel;
      if (key) el.setAttribute('aria-label', uiT(key));
    });
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      const key = el.dataset?.i18nAlt;
      if (key) el.alt = uiT(key);
    });
  }
  // Direct ID updates so minimal DOM harnesses without querySelectorAll stay synced too
  const directTextMap = {
    'btn-mode-companion': 'mode.companionShort',
    'btn-mode-immersive': 'mode.immersiveShort',
    'reanchor-btn-label': 'header.btnReanchor',
    'btn-retry-bootstrap': 'common.retry',
    'btn-scope-workspace': 'scope.workspace',
    'btn-scope-global': 'scope.global',
    'btn-save-pair': 'pair.saveBtn',
    'btn-lib-new': 'library.newBtn',
    'btn-editor-ai-refine': 'ai.refineBtn',
    'btn-editor-raw-toggle': 'editor.rawToggle',
    'btn-editor-clone': 'editor.clone',
    'btn-editor-delete': 'common.delete',
    'btn-confirm-delete': 'common.confirmDelete',
    'btn-cancel-delete': 'common.cancel',
    'editor-unsaved-confirm-text': 'editor.unsavedConfirm',
    'btn-unsaved-save-continue': 'editor.saveAndContinue',
    'btn-unsaved-discard': 'editor.discardChanges',
    'btn-unsaved-cancel': 'common.cancel',
    'ai-gen-title': 'ai.genTitle',
    'label-ai-ref-upload': 'ai.attachImage',
    'btn-ai-ref-clear': 'ai.removeRef',
    'ai-gen-autobind-label': 'ai.autoBindChat',
    'label-avatar-upload': 'editor.uploadAvatar',
    'btn-clear-avatar': 'editor.removeAvatar',
    'btn-insert-skeleton': 'editor.insertSkeleton',
    'btn-save-card': 'editor.saveCard',
    'btn-copy-reflection-prompt': 'journal.copyReflectionBtn',
    'btn-dismiss-reflection': 'journal.dismissReflectionBtn',
    'btn-mem-follow-active': 'journal.followActive',
    'btn-journal-new-toggle': 'journal.newEntryBtn',
    'btn-journal-add-cancel': 'common.cancel',
    'btn-journal-add-save': 'journal.saveEntryBtn',
    'btn-mem-core-save': 'journal.saveCoreBtn',
    'btn-mem-shared-save': 'journal.saveSharedBtn',
    'btn-badge-inline': 'settings.badgeInline',
    'btn-badge-native': 'settings.badgeNative',
    'btn-copy-datadir': 'settings.copyPath',
    'preview-modal-title': 'preview.title',
    'btn-copy-preview': 'preview.copyBtn',
    'btn-done-preview': 'common.close',
  };
  for (const [id, key] of Object.entries(directTextMap)) {
    const el = $(id);
    if (el) el.textContent = uiT(key);
  }
}

const state = {
  activeTab: 'stage',
  conversationId: '',
  workspacePath: '',
  scope: 'conversation',
  bootstrap: null,
  pairDraft: '',
  pairDirty: false,
  pairKey: '',
  libKind: 'character',
  libSearch: '',
  editor: {
    kind: 'character',
    id: '',
    isNew: false,
    rawMode: false,
    name: '',
    tagline: '',
    defaultMode: 'companion',
    anchor: '',
    tagsText: '',
    avatar: '',
    avatarUrl: '',
    body: '',
    rawMarkdown: '',
    dirty: false,
    confirmDelete: false,
    pendingAction: null,
  },
  aiGen: {
    open: false,
    prompt: '',
    refFilePath: '',
    refFileName: '',
    refUrl: '',
    sending: false,
    statusKey: 'ai.statusDefault',
    manualExpanded: true,
  },
  journal: {
    subview: 'journal', // 'journal' | 'core' | 'shared'
    manualTarget: false,
    characterId: '',
    userId: '',
    bundle: null,
    pendingReflection: false,
    sharedDraft: '',
    sharedDirty: false,
    coreDraft: '',
    coreDirty: false,
    tagFilter: 'all', // 'all' | '__pinned__' | <tag>
    showAddForm: false,
    editingId: '',
    editDraft: null,
    confirmDeleteId: '',
    loading: false,
  },
  lastPreviewPrompt: '',
  lastStateRevision: 0,
  lastDeliveryFingerprint: '',
  toastTimer: null,
  syncTimer: null,
  syncing: false,
  pendingResync: false,
  consumingIntent: false,
  pillReattaching: false,
  updateChecking: false,
  updateApplying: false,
  langSwitching: false,
  lastRenderedLang: '',
  workspaceReady: false,
  bootstrapError: '',
};

// ---------------- DOM Helpers ----------------
const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function estimateTokensClient(text) {
  if (!text) return 0;
  const matches = text.match(CJK_REGEX);
  const cjk = matches ? matches.length : 0;
  const nonCjk = text.length - cjk;
  return Math.ceil(cjk * 0.65 + nonCjk / 3.8);
}

function hashColor(seed) {
  const s = String(seed || 'soul');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

function initialsOf(name, fallback = '✦') {
  const clean = String(name || '').trim();
  if (!clean) return fallback;
  return Array.from(clean)[0].toUpperCase();
}

function avatarVersionedUrl(card) {
  if (!card?.avatarUrl) return '';
  const v = card.updatedAt ? `&v=${encodeURIComponent(card.updatedAt)}` : '';
  return `${card.avatarUrl}${v}`;
}

function renderAvatarCircleHtml(card, fallbackText = '✦', extraClass = '') {
  if (!card) {
    return `<span class="avatar-circle is-vanilla ${extraClass}">${escapeHtml(fallbackText)}</span>`;
  }
  const url = avatarVersionedUrl(card);
  if (url) {
    return `<span class="avatar-circle ${extraClass}"><img src="${escapeHtml(url)}" alt="${escapeHtml(card.name)}" /></span>`;
  }
  const bg = hashColor(card.id || card.name);
  const glyph = initialsOf(card.name, fallbackText);
  return `<span class="avatar-circle ${extraClass}" style="background:${bg}">${escapeHtml(glyph)}</span>`;
}

function shortPathName(p) {
  if (!p) return '';
  const parts = String(p).replace(/[/\\]+$/, '').split(/[/\\]/);
  return parts[parts.length - 1] || p;
}

function uriToPath(uri) {
  if (typeof uri !== 'string' || !uri.trim()) return '';
  const trimmed = uri.trim();
  if (!trimmed.startsWith('file://')) {
    if (/^[a-z]:[\\/]/.test(trimmed)) {
      return trimmed[0].toUpperCase() + trimmed.slice(1);
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    let pathname = decodeURIComponent(parsed.pathname || '');
    if (parsed.hostname && parsed.hostname.toLowerCase() !== 'localhost') {
      return `\\\\${parsed.hostname}${pathname.replace(/\//g, '\\')}`;
    }
    if (/^\/[A-Za-z]:\//.test(pathname)) {
      pathname = pathname.slice(1);
    }
    if (/^[a-z]:\//.test(pathname)) {
      pathname = pathname[0].toUpperCase() + pathname.slice(1);
    }
    return pathname;
  } catch {
    return '';
  }
}

function showToast(message, isError = false) {
  const el = $('studio-toast');
  if (!el) return;
  el.textContent = String(message || '');
  el.classList.toggle('is-error', Boolean(isError));
  el.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.hidden = true;
  }, isError ? 3400 : 2100);
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

// ---------------- Host Theme Synchronization ----------------
function parseColorToRgb(colorStr) {
  if (!colorStr) return null;
  const s = colorStr.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(s);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  return null;
}

function syncThemeFromHost() {
  const root = document.documentElement;
  const computed = getComputedStyle(root).getPropertyValue('--background').trim();
  const rgb = parseColorToRgb(computed);
  if (rgb) {
    const [r, g, b] = rgb.map((v) => v / 255);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    root.dataset.theme = luminance > 0.45 ? 'light' : 'dark';
    return;
  }
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    root.dataset.theme = 'light';
  } else {
    root.dataset.theme = 'dark';
  }
}

function installThemeObserver() {
  syncThemeFromHost();
  const observer = new MutationObserver(() => syncThemeFromHost());
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  });
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener?.('change', syncThemeFromHost);
  }
}

// ---------------- Sidecar Context & Authenticated POST ----------------
function readUiToken() {
  const params = new URLSearchParams(window.location.search);
  return params.get('token') || window.sidecar?.token || window.__SIDECAR_BOOT__?.token || '';
}

function readActiveConversationId() {
  const params = new URLSearchParams(window.location.search);
  return String(window.sidecar?.conversationId || params.get('conversationId') || '').trim();
}

let workspaceProbePromise = null;

function applyWorkspaceUris(uris, { refreshIfChanged = false } = {}) {
  state.workspaceReady = true;
  const nextWs = Array.isArray(uris) && uris.length > 0 ? uriToPath(uris[0]) : '';
  const changed = Boolean(nextWs && nextWs !== state.workspacePath);
  if (changed) {
    state.workspacePath = nextWs;
    if (refreshIfChanged && isPaneVisible()) {
      if (state.syncing) {
        state.pendingResync = true;
      } else {
        void fetchBootstrap({ silent: true });
      }
    }
  }
  return nextWs;
}

function startWorkspaceProbe() {
  if (workspaceProbePromise) return workspaceProbePromise;
  if (typeof window.sidecar?.getWorkspaceUris !== 'function') {
    state.workspaceReady = true;
    workspaceProbePromise = Promise.resolve('');
    return workspaceProbePromise;
  }
  workspaceProbePromise = Promise.resolve()
    .then(() => window.sidecar.getWorkspaceUris())
    .then((uris) => applyWorkspaceUris(uris, { refreshIfChanged: Boolean(state.bootstrap) }))
    .catch(() => {
      state.workspaceReady = true;
      return '';
    });
  return workspaceProbePromise;
}

async function readActiveWorkspacePath({ timeoutMs = WORKSPACE_URI_TIMEOUT_MS } = {}) {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('workspacePath');
  if (fromQuery && fromQuery.trim()) return fromQuery.trim();
  if (state.workspaceReady) {
    return state.workspacePath || state.bootstrap?.workspacePath || '';
  }
  if (timeoutMs <= 0) {
    void startWorkspaceProbe();
    return state.workspacePath || state.bootstrap?.workspacePath || '';
  }
  let timerId = null;
  try {
    const resolved = await Promise.race([
      startWorkspaceProbe(),
      new Promise((resolve) => {
        timerId = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (typeof resolved === 'string' && resolved) return resolved;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
  return state.workspacePath || state.bootstrap?.workspacePath || '';
}

async function postApi(route, payload = {}, { timeoutMs = API_TIMEOUT_MS } = {}) {
  const token = readUiToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { 'X-Sidecar-Token': token } : {}),
  };
  const controller = typeof AbortController === 'function' && timeoutMs > 0 ? new AbortController() : null;
  const init = {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    ...(controller ? { signal: controller.signal } : {}),
  };
  let timerId = null;
  if (controller) {
    timerId = setTimeout(() => controller.abort(), timeoutMs);
  }
  let res;
  try {
    res =
      typeof window.sidecar?.fetch === 'function'
        ? await window.sidecar.fetch(route, init)
        : await window.fetch(route, init);
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(uiT('error.requestTimeout'));
    }
    throw err;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || uiT('error.requestFailed', { status: res.status }));
  }
  return data;
}

function renderBootstrapError() {
  const stripEl = $('bootstrap-error-strip');
  const textEl = $('bootstrap-error-text');
  const msg = state.bootstrapError || '';
  if (!msg) {
    if (stripEl) stripEl.hidden = true;
    if (textEl) textEl.textContent = '';
    return;
  }
  if (textEl) textEl.textContent = uiT('header.syncFailedBanner', { msg });
  if (stripEl) stripEl.hidden = false;
  if (!state.bootstrap) {
    const nameEl = $('header-pair-name');
    const pillEl = $('header-source-pill');
    const subEl = $('header-subline');
    if (nameEl) nameEl.textContent = uiT('header.syncFailedTitle');
    if (pillEl) {
      pillEl.textContent = uiT('header.disconnectedPill');
      pillEl.classList.add('is-paused');
    }
    if (subEl) subEl.textContent = msg;
  }
}

// ---------------- Data Loading & Synchronization ----------------
function applyBootstrapData(data, { preservePairDraft = true } = {}) {
  const prevLang = state.lastRenderedLang;
  state.bootstrapError = '';
  renderBootstrapError();
  state.bootstrap = data;
  const nextLang = getUiLang();
  const langChanged = prevLang !== nextLang;
  state.lastRenderedLang = nextLang;
  if (Number.isInteger(data?.stateRevision)) {
    state.lastStateRevision = data.stateRevision;
  }
  if (typeof data?.deliveryFingerprint === 'string') {
    state.lastDeliveryFingerprint = data.deliveryFingerprint;
  }
  if (data.conversationId) {
    state.conversationId = data.conversationId;
  }
  if (data.workspacePath) {
    state.workspacePath = data.workspacePath;
  }

  // Keep 'conversation' available even on blank new chats (operates on pendingDraft);
  // only fall back when 'workspace' is unavailable.
  if (state.scope === 'workspace' && !state.workspacePath) {
    state.scope = 'conversation';
  }

  // Sync pair draft only when active pair changes or user hasn't edited
  const nextPairKey =
    data.resolved?.characterId && data.resolved?.userId
      ? `${data.resolved.characterId}__${data.resolved.userId}`
      : '';
  if (nextPairKey !== state.pairKey || !preservePairDraft || !state.pairDirty) {
    state.pairKey = nextPairKey;
    state.pairDraft = data.pair?.body || '';
    state.pairDirty = false;
  }

  // Sync journal target & pendingReflection dot
  const j = state.journal;
  const prevTargetKey = `${j.characterId}__${j.userId}`;
  j.pendingReflection = Boolean(data.memorySummary?.pendingReflection);
  if (!j.manualTarget) {
    j.characterId = data.resolved?.characterId || '';
    j.userId = data.resolved?.userId || '';
  }
  const nextTargetKey = `${j.characterId}__${j.userId}`;
  if (nextTargetKey !== prevTargetKey) {
    j.editingId = '';
    j.editDraft = null;
    j.confirmDeleteId = '';
  } else if (langChanged) {
    syncInlineJournalDraftFromDom();
  }

  applyStaticI18n();
  renderHeader();
  renderStageTab();
  renderLibraryList();
  renderJournalTab({ preserveInlineEdit: !langChanged });
  renderSettingsTab();

  if (state.activeTab === 'journal' && (nextTargetKey !== prevTargetKey || !j.bundle)) {
    void fetchMemoryBundle({ silent: true, preserveDrafts: nextTargetKey === prevTargetKey });
  }

  // Initialize library editor selection on first load if empty
  if (!state.editor.id && !state.editor.isNew) {
    const list = getCardsByKind(state.libKind);
    if (list.length > 0) {
      loadCardIntoEditor(state.libKind, list[0]);
    } else {
      startNewCardEditor(state.libKind);
    }
  } else if (langChanged) {
    renderEditorForm();
  }

  if (data.hasPendingIntent) {
    void consumePendingIntent();
  }
}

async function fetchBootstrap({ silent = false, preservePairDraft = true } = {}) {
  if (state.syncing) return;
  state.syncing = true;
  if (!state.bootstrap && !silent) {
    const nameEl = $('header-pair-name');
    const subEl = $('header-subline');
    if (nameEl) nameEl.textContent = uiT('common.loading');
    if (subEl) subEl.textContent = uiT('common.syncingSubline');
  }
  try {
    const convId = readActiveConversationId();
    const wsPath = await readActiveWorkspacePath({
      timeoutMs: state.bootstrap ? 100 : WORKSPACE_URI_TIMEOUT_MS,
    });
    state.conversationId = convId;
    if (wsPath) state.workspacePath = wsPath;
    const data = await postApi('/api/bootstrap', {
      conversationId: convId,
      workspacePath: state.workspacePath,
    });
    applyBootstrapData(data, { preservePairDraft });
  } catch (err) {
    const message = err?.message || uiT('header.syncFailedFallback');
    state.bootstrapError = message;
    renderBootstrapError();
    if (!silent) showToast(message, true);
  } finally {
    state.syncing = false;
    if (state.pendingResync) {
      state.pendingResync = false;
      if (isPaneVisible()) void fetchBootstrap({ silent: true, preservePairDraft: true });
    }
  }
}

function isPaneVisible() {
  return !document.hidden && window.innerWidth > 0 && window.innerHeight > 0;
}

async function applyStudioIntent(intent) {
  if (!intent || typeof intent !== 'object') return;
  const tab = typeof intent.tab === 'string' ? intent.tab.trim() : '';
  const action = typeof intent.action === 'string' ? intent.action.trim() : '';

  if (tab === 'library') {
    const kind = intent.kind === 'user' ? 'user' : 'character';
    if (action === 'new' || action === 'ai-new') {
      const aiFirst = action === 'ai-new';
      guardUnsavedEditor(() => {
        state.libKind = kind;
        switchTab('library');
        startNewCardEditor(kind, { aiFirst });
      });
      return;
    }
    if (action === 'edit') {
      const targetId = typeof intent.id === 'string' ? intent.id.trim() : '';
      // If the requested card is already open in the editor, just focus it without discarding edits.
      if (
        targetId &&
        !state.editor.isNew &&
        state.editor.kind === kind &&
        state.editor.id === targetId
      ) {
        state.libKind = kind;
        switchTab('library');
        renderLibraryList();
        $(state.editor.rawMode ? 'field-card-raw' : 'field-card-body')?.focus();
        return;
      }
      guardUnsavedEditor(async () => {
        state.libKind = kind;
        switchTab('library');
        const cards = getCardsByKind(kind);
        const found = targetId ? cards.find((c) => c.id === targetId) : null;
        if (found) {
          loadCardIntoEditor(kind, found);
          $('field-card-body')?.focus();
        } else if (targetId) {
          try {
            const res = await postApi('/api/cards/get', { kind, id: targetId });
            if (res?.card) {
              loadCardIntoEditor(kind, res.card);
              $('field-card-body')?.focus();
            } else {
              renderLibraryList();
            }
          } catch {
            renderLibraryList();
          }
        } else {
          renderLibraryList();
        }
      });
      return;
    }
    if (intent.kind === 'character' || intent.kind === 'user') {
      state.libKind = intent.kind;
    }
    switchTab('library');
    renderLibraryList();
    return;
  }

  if (tab === 'journal') {
    if (intent.subview === 'journal' || intent.subview === 'core' || intent.subview === 'shared') {
      state.journal.subview = intent.subview;
    }
    switchTab('journal');
    renderJournalTab();
    return;
  }

  if (tab === 'settings') {
    switchTab('settings');
    return;
  }

  if (tab === 'stage') {
    switchTab('stage');
  }
}

async function consumePendingIntent() {
  if (state.consumingIntent) return null;
  state.consumingIntent = true;
  try {
    const res = await postApi('/api/intent/consume', {});
    if (res?.intent && typeof res.intent === 'object') {
      await applyStudioIntent(res.intent);
      return res.intent;
    }
    return null;
  } catch {
    return null;
  } finally {
    state.consumingIntent = false;
  }
}

async function checkConversationSync() {
  if (!isPaneVisible()) return;
  if (!state.bootstrap) {
    await fetchBootstrap({ silent: true, preservePairDraft: true });
    return;
  }
  const currentConv = readActiveConversationId();
  const currentWs = await readActiveWorkspacePath({
    timeoutMs: state.workspaceReady ? 100 : 0,
  });
  if (currentConv !== state.conversationId || (currentWs && currentWs !== state.workspacePath)) {
    state.conversationId = currentConv;
    if (currentWs) state.workspacePath = currentWs;
    if (currentConv && state.scope !== 'conversation') {
      state.scope = 'conversation';
    }
    await fetchBootstrap({ silent: true, preservePairDraft: true });
    return;
  }
  try {
    const sync = await postApi('/api/sync/status', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
    });
    if (
      (Number.isInteger(sync?.stateRevision) && sync.stateRevision !== state.lastStateRevision) ||
      (typeof sync?.deliveryFingerprint === 'string' &&
        sync.deliveryFingerprint !== state.lastDeliveryFingerprint)
    ) {
      await fetchBootstrap({ silent: true, preservePairDraft: true });
    }
    if (sync?.hasPendingIntent) {
      await consumePendingIntent();
    }
  } catch {
    await consumePendingIntent();
  }
}

function startContextSyncLoop() {
  if (state.syncTimer) return;
  if (typeof window.sidecar?.onWorkspaceChange === 'function') {
    window.sidecar.onWorkspaceChange((uris) => {
      applyWorkspaceUris(uris, { refreshIfChanged: Boolean(state.bootstrap) });
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (isPaneVisible()) void checkConversationSync();
  });
  window.addEventListener('focus', () => {
    if (isPaneVisible()) void checkConversationSync();
  });
  window.addEventListener('resize', () => {
    if (isPaneVisible()) void checkConversationSync();
  });

  state.syncTimer = setInterval(() => {
    if (!isPaneVisible()) return;
    void checkConversationSync();
  }, POLL_INTERVAL_MS);
}

// ---------------- Rendering: Sticky Header Console ----------------
function renderHeader() {
  const data = state.bootstrap;
  if (!data) return;
  const resolved = data.resolved || {};
  const paused = Boolean(resolved.paused);
  const charCard = resolved.character || null;
  const userCard = resolved.user || null;

  // Dual avatar / monogram
  const avatarHost = $('header-avatars');
  const pausedCls = paused ? 'is-paused' : '';
  const charGlyph = uiT('avatar.charGlyph');
  const userGlyph = uiT('avatar.userGlyph');
  if (charCard && userCard) {
    avatarHost.innerHTML =
      renderAvatarCircleHtml(charCard, charGlyph, pausedCls) +
      renderAvatarCircleHtml(userCard, userGlyph, pausedCls);
  } else if (charCard) {
    avatarHost.innerHTML = renderAvatarCircleHtml(charCard, charGlyph, pausedCls);
  } else if (userCard) {
    avatarHost.innerHTML = renderAvatarCircleHtml(userCard, userGlyph, pausedCls);
  } else {
    avatarHost.innerHTML = renderAvatarCircleHtml(null, '✦', '');
  }

  // Title + source pill
  const names = [charCard?.name, userCard?.name].filter(Boolean);
  const pairLabel = names.length > 0 ? names.join(' × ') : uiT('common.vanillaAgy');
  $('header-pair-name').textContent = paused
    ? uiT('header.pausedTitle', { pair: pairLabel })
    : pairLabel;

  const sourcePill = $('header-source-pill');
  const isDraftActive = Boolean(resolved.isDraft || resolved.source === 'draft');
  if (paused) {
    sourcePill.textContent = uiT('header.pausedPill');
    sourcePill.classList.add('is-paused');
    sourcePill.classList.remove('is-draft');
  } else {
    const sourceKey = isDraftActive ? 'draft' : resolved.source || 'none';
    sourcePill.textContent = uiT(`source.${sourceKey}`) || uiT('common.vanillaShort');
    sourcePill.classList.remove('is-paused');
    sourcePill.classList.toggle('is-draft', isDraftActive);
  }

  const ds = data.deliveryStatus || {
    state: resolved.active ? 'pending_inject' : 'inactive',
    tone: resolved.active ? 'pending' : 'muted',
    label: resolved.active ? uiT('feedback.suffixPendingInject').replace(/^ · /, '') : uiT('header.deliveryDefault'),
    detail: '',
  };
  const deliveryPill = $('header-delivery-pill');
  if (deliveryPill) {
    deliveryPill.textContent = ds.label || uiT('header.deliveryDefault');
    deliveryPill.dataset.tone = ds.tone || 'muted';
    deliveryPill.title = ds.detail || ds.label || '';
  }

  // Subline
  const subParts = [];
  if (resolved.active) {
    subParts.push(
      resolved.mode === 'immersive'
        ? uiT('header.modeImmersiveFull')
        : uiT('header.modeCompanionFull'),
    );
  } else if (paused) {
    subParts.push(uiT('header.sublinePaused'));
  } else {
    subParts.push(uiT('header.sublineVanilla'));
  }
  if (state.conversationId) {
    subParts.push(uiT('header.sublineConv', { id: state.conversationId.slice(0, 8) }));
  } else if (isDraftActive) {
    subParts.push(uiT('subline.draftActive'));
  } else {
    subParts.push(uiT('subline.draftInherit'));
  }
  $('header-subline').textContent = subParts.join(' · ');

  // Live token gauge pill
  const tokens = Number(data.estimatedTokens || 0);
  const chars = Number(data.charCount || 0);
  const level = data.tokenLevel || 'green';
  const dot = $('header-token-dot');
  dot.dataset.level = level;
  $('header-token-text').textContent = `${tokens} tok`;
  $('btn-open-preview').title = uiT('header.previewTooltip', {
    tokens,
    chars,
    budget: getBudgetLabel(level),
  });

  // Quick mode buttons
  const hasChar = Boolean(charCard);
  const btnComp = $('btn-mode-companion');
  const btnImm = $('btn-mode-immersive');
  btnComp.disabled = !hasChar;
  btnImm.disabled = !hasChar;
  btnComp.classList.toggle('is-active', hasChar && resolved.mode !== 'immersive');
  btnImm.classList.toggle('is-active', hasChar && resolved.mode === 'immersive');

  // Pause & Reanchor buttons
  const hasConv = Boolean(state.conversationId);
  const btnPause = $('btn-toggle-pause');
  btnPause.disabled = !hasConv;
  btnPause.classList.toggle('is-active-warn', paused);
  $('pause-btn-label').textContent = paused ? uiT('header.btnResume') : uiT('header.btnPause');

  const btnReanchor = $('btn-reanchor');
  btnReanchor.disabled = !hasConv || !resolved.active;

  // Warnings
  const warnings = Array.isArray(resolved.warnings) ? [...resolved.warnings] : [];
  if (ds.state === 'drop_detected' && ds.detail) {
    warnings.push({ message: ds.detail });
  }
  const warnEl = $('warning-strip');
  if (warnings.length > 0) {
    warnEl.hidden = false;
    warnEl.textContent = warnings.map((w) => w.message).join(uiT('common.listSep'));
  } else {
    warnEl.hidden = true;
    warnEl.textContent = '';
  }

  // Phase 2 reflection indicator dot on Memory Journal tab
  const dotEl = $('journal-tab-dot');
  if (dotEl) {
    dotEl.hidden = !state.journal.pendingReflection;
  }

  syncLanguageControls();
  renderUpdateControls();
}

// ---------------- Rendering: Stage Tab ----------------
function getCardsByKind(kind) {
  const cards = state.bootstrap?.cards;
  if (!cards) return [];
  return kind === 'character' ? cards.characters || [] : cards.users || [];
}

function isDraftScope(scope = state.scope) {
  return scope === 'conversation' && !state.conversationId;
}

function getScopeEntry(scope) {
  const bindings = state.bootstrap?.bindings;
  if (!bindings) return {};
  if (scope === 'global') return bindings.global || {};
  if (scope === 'workspace') {
    return (state.workspacePath && bindings.workspaces?.[state.workspacePath]) || {};
  }
  if (state.conversationId) {
    return bindings.conversations?.[state.conversationId] || {};
  }
  return state.bootstrap?.pendingDraft || {};
}

function getSelectedFieldValue(scope, key) {
  const entry = getScopeEntry(scope);
  if (scope === 'global') {
    return entry[key] ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(entry, key) && entry[key] !== undefined) {
    return entry[key];
  }
  return INHERIT_SENTINEL;
}

function getParentModeLabel(scope) {
  const bindings = state.bootstrap?.bindings;
  if (!bindings || scope === 'global') return uiT('scope.modeCardDefault');
  let mode = null;
  if (scope === 'conversation') {
    const ws = state.workspacePath ? bindings.workspaces?.[state.workspacePath] : null;
    if (ws && Object.prototype.hasOwnProperty.call(ws, 'mode') && ws.mode !== undefined) {
      mode = ws.mode;
    } else {
      mode = bindings.global?.mode ?? null;
    }
  } else if (scope === 'workspace') {
    mode = bindings.global?.mode ?? null;
  }
  if (mode === 'immersive') return uiT('mode.immersiveShort');
  if (mode === 'companion') return uiT('mode.companionShort');
  return uiT('scope.modeCardDefault');
}

function getParentPreviewName(scope, kind) {
  const key = kind === 'character' ? 'characterId' : 'userId';
  const bindings = state.bootstrap?.bindings;
  if (!bindings) return uiT('common.noCardVanilla');

  let id = null;
  if (scope === 'conversation') {
    const ws = state.workspacePath ? bindings.workspaces?.[state.workspacePath] : null;
    if (ws && Object.prototype.hasOwnProperty.call(ws, key) && ws[key] !== undefined) {
      id = ws[key];
    } else {
      id = bindings.global?.[key] ?? null;
    }
  } else if (scope === 'workspace') {
    id = bindings.global?.[key] ?? null;
  }

  if (!id) return uiT('common.noCardVanilla');
  const card = getCardsByKind(kind).find((c) => c.id === id);
  return card ? card.name : id;
}

function renderFavoritesBar() {
  const host = $('favorites-bar');
  const favorites = state.bootstrap?.favorites || [];
  const resolved = state.bootstrap?.resolved || {};

  $('btn-start-add-favorite').disabled = favorites.length >= MAX_FAVORITES;

  if (favorites.length === 0) {
    host.innerHTML = `<div class="fav-empty">${escapeHtml(uiT('stage.favoritesEmpty'))}</div>`;
    return;
  }

  host.innerHTML = favorites
    .map((fav) => {
      const isCurrent =
        (fav.characterId || null) === (resolved.characterId || null) &&
        (fav.userId || null) === (resolved.userId || null) &&
        (!fav.mode || fav.mode === resolved.mode);
      const modeTag =
        fav.mode === 'immersive'
          ? uiT('mode.immersiveShort')
          : fav.mode === 'companion'
            ? uiT('mode.companionShort')
            : '';
      const applyTitle = escapeHtml(uiT('stage.favApplyTitle', { label: fav.label }));
      const removeAria = escapeHtml(uiT('stage.favRemoveAria', { label: fav.label }));
      const removeTitle = escapeHtml(uiT('stage.favRemoveTitle'));
      return `
        <div class="fav-pill ${isCurrent ? 'is-current' : ''}">
          <button type="button" class="fav-apply-btn" data-fav-apply="${escapeHtml(fav.id)}" title="${applyTitle}">
            <span>${escapeHtml(fav.label)}</span>
            ${modeTag ? `<span class="fav-mode-tag">${escapeHtml(modeTag)}</span>` : ''}
          </button>
          <button type="button" class="fav-del-btn" data-fav-delete="${escapeHtml(fav.id)}" aria-label="${removeAria}" title="${removeTitle}">×</button>
        </div>
      `;
    })
    .join('');
}

function renderStageGrid(kind, containerId) {
  const container = $(containerId);
  const key = kind === 'character' ? 'characterId' : 'userId';
  const selectedVal = getSelectedFieldValue(state.scope, key);
  const cards = getCardsByKind(kind);
  const tiles = [];

  if (state.scope !== 'global') {
    const parentName = getParentPreviewName(state.scope, kind);
    const isSel = selectedVal === INHERIT_SENTINEL;
    tiles.push(`
      <button type="button" class="persona-tile is-special ${isSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="${INHERIT_SENTINEL}">
        ${isSel ? '<span class="tile-check">✓</span>' : ''}
        <div class="tile-head">
          <span class="avatar-circle is-vanilla">↳</span>
          <div class="tile-title-col">
            <div class="tile-name">${escapeHtml(uiT('common.inheritParent'))}</div>
          </div>
        </div>
        <div class="tile-tagline">${escapeHtml(uiT('stage.tileInheritSub', { parent: parentName }))}</div>
      </button>
    `);
  }

  const isNoneSel = selectedVal === null;
  tiles.push(`
    <button type="button" class="persona-tile is-special ${isNoneSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="__none__">
      ${isNoneSel ? '<span class="tile-check">✓</span>' : ''}
      <div class="tile-head">
        <span class="avatar-circle is-vanilla">∅</span>
        <div class="tile-title-col">
          <div class="tile-name">${escapeHtml(uiT('common.noCardVanilla'))}</div>
        </div>
      </div>
      <div class="tile-tagline">${escapeHtml(kind === 'character' ? uiT('stage.tileNoCharSub') : uiT('stage.tileNoUserSub'))}</div>
    </button>
  `);

  const fallbackGlyph = kind === 'character' ? uiT('avatar.charGlyph') : uiT('avatar.userGlyph');
  for (const card of cards) {
    const isSel = selectedVal === card.id;
    const modePill =
      kind === 'character'
        ? `<span class="mini-pill">${escapeHtml(card.defaultMode === 'immersive' ? uiT('mode.immersiveShort') : uiT('mode.companionShort'))}</span>`
        : '';
    tiles.push(`
      <button type="button" class="persona-tile ${isSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="${escapeHtml(card.id)}">
        ${isSel ? '<span class="tile-check">✓</span>' : ''}
        <div class="tile-head">
          ${renderAvatarCircleHtml(card, fallbackGlyph)}
          <div class="tile-title-col">
            <div class="tile-name">${escapeHtml(card.name)}</div>
            ${modePill ? `<div class="tile-badge-row">${modePill}</div>` : ''}
          </div>
        </div>
        <div class="tile-tagline">${escapeHtml(card.tagline || uiT('stage.tileDefaultTagline'))}</div>
      </button>
    `);
  }

  container.innerHTML = tiles.join('');
}

function renderStageTab() {
  if (!state.bootstrap) return;
  renderFavoritesBar();

  // Scope selector state
  const draftMode = isDraftScope();
  const hasActiveDraft = Boolean(state.bootstrap?.pendingDraft);
  const convScopeBtn = $('btn-scope-conversation');
  if (convScopeBtn) {
    convScopeBtn.textContent = state.conversationId
      ? uiT('scope.conversation')
      : uiT('scope.newChatDraft');
  }
  const scopeButtons = document.querySelectorAll('#scope-selector .seg-btn');
  for (const btn of scopeButtons) {
    const s = btn.dataset.scope;
    btn.classList.toggle('is-active', s === state.scope);
    if (s === 'conversation') btn.disabled = false;
    if (s === 'workspace') btn.disabled = !state.workspacePath;
  }

  const clearDraftBtn = $('btn-clear-draft');
  if (clearDraftBtn) {
    clearDraftBtn.textContent = uiT('scope.clearDraft');
    clearDraftBtn.hidden = !(draftMode && hasActiveDraft);
  }

  const hintEl = $('scope-context-hint');
  const captionEl = $('scope-caption');
  if (state.scope === 'conversation') {
    if (state.conversationId) {
      hintEl.textContent = `ID: ${state.conversationId.slice(0, 12)}`;
      captionEl.textContent = uiT('scope.convCaption');
    } else {
      hintEl.textContent = hasActiveDraft
        ? uiT('scope.draftHintActive')
        : uiT('scope.draftHintEmpty');
      captionEl.textContent = uiT('scope.draftCaption');
    }
  } else if (state.scope === 'workspace') {
    hintEl.textContent = shortPathName(state.workspacePath) || uiT('scope.wsHintEmpty');
    captionEl.textContent = uiT('scope.wsCaption');
  } else {
    hintEl.textContent = uiT('scope.globalHint');
    captionEl.textContent = uiT('scope.globalCaption');
  }

  // Per-scope playing mode tri-state selector (User decision A3)
  const scopeModeLabelEl = $('scope-mode-label');
  if (scopeModeLabelEl) {
    scopeModeLabelEl.textContent = uiT('scope.modeLabel');
  }
  const modeVal = getSelectedFieldValue(state.scope, 'mode');
  const btnScopeInherit = $('btn-scope-mode-inherit');
  const btnScopeCompanion = $('btn-scope-mode-companion');
  const btnScopeImmersive = $('btn-scope-mode-immersive');
  const modeHintEl = $('scope-mode-hint');
  if (btnScopeInherit && btnScopeCompanion && btnScopeImmersive) {
    btnScopeCompanion.textContent = uiT('scope.modeCompanion');
    btnScopeImmersive.textContent = uiT('scope.modeImmersive');
    if (state.scope === 'global') {
      btnScopeInherit.textContent = uiT('scope.modeCardDefault');
      btnScopeInherit.dataset.scopeMode = '__default__';
      btnScopeInherit.classList.toggle('is-active', modeVal === null);
    } else {
      btnScopeInherit.textContent = uiT('scope.modeInherit');
      btnScopeInherit.dataset.scopeMode = INHERIT_SENTINEL;
      btnScopeInherit.classList.toggle('is-active', modeVal === INHERIT_SENTINEL || modeVal === null);
    }
    btnScopeCompanion.classList.toggle('is-active', modeVal === 'companion');
    btnScopeImmersive.classList.toggle('is-active', modeVal === 'immersive');
  }
  if (modeHintEl) {
    if (modeVal === 'companion') {
      modeHintEl.textContent = uiT('scope.modeHintCompanion');
    } else if (modeVal === 'immersive') {
      modeHintEl.textContent = uiT('scope.modeHintImmersive');
    } else if (state.scope === 'global') {
      modeHintEl.textContent = uiT('scope.modeCardDefault');
    } else {
      modeHintEl.textContent = uiT('scope.modeHintInherit', {
        parent: getParentModeLabel(state.scope),
      });
    }
  }

  // Scope status hints
  const charVal = getSelectedFieldValue(state.scope, 'characterId');
  const userVal = getSelectedFieldValue(state.scope, 'userId');
  $('char-scope-status').textContent =
    charVal === INHERIT_SENTINEL
      ? uiT('common.inheritParent')
      : charVal === null
        ? uiT('common.noCard')
        : uiT('common.pinned');
  $('user-scope-status').textContent =
    userVal === INHERIT_SENTINEL
      ? uiT('common.inheritParent')
      : userVal === null
        ? uiT('common.noCard')
        : uiT('common.pinned');

  renderStageGrid('character', 'stage-character-grid');
  renderStageGrid('user', 'stage-user-grid');

  // Pair relationship notes section
  const resolved = state.bootstrap.resolved || {};
  const hasPair = Boolean(resolved.character && resolved.user);
  $('pair-empty-hint').hidden = hasPair;
  $('pair-editor-active').hidden = !hasPair;
  if (hasPair) {
    const label = `${resolved.character.name} × ${resolved.user.name}`;
    $('pair-summary-badge').textContent = state.pairDraft.trim()
      ? uiT('pair.written')
      : uiT('pair.blank');
    $('pair-active-label').textContent = label;
    const input = $('pair-body-input');
    if (document.activeElement !== input && input.value !== state.pairDraft) {
      input.value = state.pairDraft;
    }
    $('pair-save-status').textContent = state.pairDirty
      ? uiT('pair.statusUnsaved')
      : state.bootstrap.pair?.updatedAt
        ? uiT('pair.statusSaved')
        : uiT('pair.statusNotCreated');
  } else {
    $('pair-summary-badge').textContent = uiT('pair.needBoth');
  }
}

// ---------------- Rendering: Library Tab ----------------
function renderLibraryList() {
  const kindBtns = document.querySelectorAll('[data-lib-kind]');
  for (const btn of kindBtns) {
    btn.classList.toggle('is-active', btn.dataset.libKind === state.libKind);
  }

  const listEl = $('lib-card-list');
  const cards = getCardsByKind(state.libKind);
  const q = state.libSearch.trim().toLowerCase();
  const filtered = q
    ? cards.filter((c) => {
        const hay = `${c.name} ${c.id} ${c.tagline} ${(c.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
    : cards;

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="fav-empty">${escapeHtml(
      q ? uiT('library.emptySearch') : uiT('library.emptyList'),
    )}</div>`;
    return;
  }

  const fallbackGlyph = state.libKind === 'character' ? uiT('avatar.charGlyph') : uiT('avatar.userGlyph');
  listEl.innerHTML = filtered
    .map((card) => {
      const isSelected = !state.editor.isNew && state.editor.kind === state.libKind && state.editor.id === card.id;
      const modePill =
        state.libKind === 'character'
          ? `<span class="mini-pill">${escapeHtml(card.defaultMode === 'immersive' ? uiT('mode.immersiveShort') : uiT('mode.companionShort'))}</span>`
          : '';
      return `
        <button type="button" class="lib-item ${isSelected ? 'is-selected' : ''}" data-lib-select="${escapeHtml(card.id)}">
          ${renderAvatarCircleHtml(card, fallbackGlyph)}
          <div class="lib-item-main">
            <div class="lib-item-title">
              <span>${escapeHtml(card.name)}</span>
              ${modePill}
            </div>
            <div class="lib-item-sub">${escapeHtml(card.tagline || card.id)}</div>
          </div>
        </button>
      `;
    })
    .join('');
}

function renderUnsavedConfirmBanner() {
  const banner = $('editor-unsaved-confirm');
  if (!banner) return;
  const visible = Boolean(state.editor.dirty && state.editor.pendingAction);
  banner.hidden = !visible;
}

function clearEditorPendingAction() {
  state.editor.pendingAction = null;
  renderUnsavedConfirmBanner();
}

function guardUnsavedEditor(actionFn) {
  if (typeof actionFn !== 'function') return;
  if (!state.editor.dirty) {
    clearEditorPendingAction();
    void actionFn();
    return;
  }
  state.editor.confirmDelete = false;
  state.editor.pendingAction = actionFn;
  if (state.activeTab !== 'library') {
    switchTab('library');
  }
  const delEl = $('editor-delete-confirm');
  if (delEl) delEl.hidden = true;
  renderUnsavedConfirmBanner();
  $('editor-unsaved-confirm')?.scrollIntoView?.({ block: 'nearest' });
}

function renderAiGenPanel() {
  const ai = state.aiGen;
  const cardEl = $('ai-gen-card');
  const toggleBar = $('manual-editor-toggle-bar');
  const manualBody = $('manual-editor-body');
  if (!cardEl || !manualBody) return;

  cardEl.hidden = !ai.open;
  const kindLabelEl = $('ai-gen-kind-label');
  if (kindLabelEl) {
    kindLabelEl.textContent = state.editor.kind === 'character' ? uiT('card.characterKind') : uiT('card.userKind');
  }
  const promptInput = $('ai-gen-prompt');
  if (promptInput && document.activeElement !== promptInput && promptInput.value !== ai.prompt) {
    promptInput.value = ai.prompt;
  }

  const hasRef = Boolean(ai.refFilePath);
  const previewWrap = $('ai-ref-preview-wrap');
  if (previewWrap) previewWrap.hidden = !hasRef;
  if (hasRef) {
    if ($('ai-ref-preview-img')) $('ai-ref-preview-img').src = ai.refUrl;
    if ($('ai-ref-filename')) $('ai-ref-filename').textContent = ai.refFileName || 'reference';
  }
  const submitBtn = $('btn-ai-gen-submit');
  if (submitBtn) {
    submitBtn.disabled = ai.sending;
    submitBtn.textContent = ai.sending ? uiT('ai.submittingBtn') : uiT('ai.submitBtn');
  }
  const statusEl = $('ai-gen-status');
  if (statusEl) {
    statusEl.textContent = uiT(ai.statusKey || 'ai.statusDefault');
  }

  if (toggleBar) {
    toggleBar.hidden = !ai.open;
  }
  const expanded = !ai.open || ai.manualExpanded;
  manualBody.hidden = !expanded;
  const toggleBtn = $('btn-toggle-manual-editor');
  if (toggleBtn) {
    toggleBtn.textContent = expanded ? uiT('ai.manualCollapse') : uiT('ai.manualExpand');
  }
}

function loadCardIntoEditor(kind, card) {
  state.aiGen.open = false;
  state.aiGen.manualExpanded = true;
  state.editor = {
    kind,
    id: card.id,
    isNew: false,
    rawMode: false,
    name: card.name || '',
    tagline: card.tagline || '',
    defaultMode: card.defaultMode === 'immersive' ? 'immersive' : 'companion',
    anchor: card.anchor || '',
    tagsText: Array.isArray(card.tags) ? card.tags.join(', ') : '',
    avatar: card.avatar || '',
    avatarUrl: card.avatarUrl || '',
    updatedAt: card.updatedAt || '',
    body: card.body || '',
    rawMarkdown: card.rawMarkdown || '',
    dirty: false,
    confirmDelete: false,
    pendingAction: null,
  };
  renderEditorForm();
  renderLibraryList();
}

function startNewCardEditor(kind, { aiFirst = true } = {}) {
  state.aiGen.open = true;
  state.aiGen.manualExpanded = !aiFirst;
  state.aiGen.prompt = '';
  state.aiGen.refFilePath = '';
  state.aiGen.refFileName = '';
  state.aiGen.refUrl = '';
  state.aiGen.sending = false;
  state.aiGen.statusKey = 'ai.statusDefault';
  state.editor = {
    kind,
    id: '',
    isNew: true,
    rawMode: false,
    name: '',
    tagline: '',
    defaultMode: 'companion',
    anchor: '',
    tagsText: '',
    avatar: '',
    avatarUrl: '',
    updatedAt: '',
    body: '',
    rawMarkdown: '',
    dirty: false,
    confirmDelete: false,
    pendingAction: null,
  };
  renderEditorForm();
  renderLibraryList();
  if (aiFirst) {
    $('ai-gen-prompt')?.focus?.();
  } else {
    $('field-card-name')?.focus?.();
  }
}

function updateEditorMetrics() {
  const ed = state.editor;
  const body = ed.body || '';
  const tokens = estimateTokensClient(body);
  $('editor-body-metric').textContent = uiT('editor.metricBody', { chars: body.length, tokens });
  $('editor-raw-metric').textContent = uiT('editor.metricRaw', { chars: (ed.rawMarkdown || '').length });
  $('btn-insert-skeleton').hidden = Boolean(body.trim());
  $('editor-dirty-dot').hidden = !ed.dirty;
  $('editor-save-status').textContent = ed.dirty
    ? uiT('editor.statusDirty')
    : ed.isNew
      ? uiT('editor.statusNew')
      : uiT('editor.statusSynced');
}

function renderEditorForm() {
  const ed = state.editor;
  const isChar = ed.kind === 'character';

  $('editor-kind-tag').textContent = isChar ? uiT('card.characterKind') : uiT('card.userKind');
  $('editor-id-label').textContent = ed.isNew ? uiT('editor.newCardId') : ed.id;

  // Buttons state
  const refineBtn = $('btn-editor-ai-refine');
  if (refineBtn) {
    refineBtn.hidden = ed.isNew;
    refineBtn.classList.toggle('is-active', !ed.isNew && state.aiGen.open);
  }
  const rawBtn = $('btn-editor-raw-toggle');
  rawBtn.classList.toggle('is-active', ed.rawMode);
  rawBtn.disabled = ed.isNew;
  $('btn-editor-clone').disabled = ed.isNew;
  $('btn-editor-delete').disabled = ed.isNew;

  renderAiGenPanel();

  // Inline delete confirm & unsaved draft guard
  const confirmEl = $('editor-delete-confirm');
  confirmEl.hidden = !ed.confirmDelete || ed.isNew;
  $('editor-delete-confirm-text').textContent = uiT('editor.deleteConfirm', { name: ed.name || ed.id });
  renderUnsavedConfirmBanner();

  // Structured vs Raw toggle
  $('editor-structured-view').hidden = ed.rawMode;
  $('editor-raw-view').hidden = !ed.rawMode;

  // Avatar preview
  const previewCard = ed.name || ed.avatar ? { id: ed.id || ed.name, name: ed.name || uiT('avatar.newGlyph'), avatarUrl: ed.avatarUrl, updatedAt: ed.updatedAt } : null;
  $('editor-avatar-preview').innerHTML = renderAvatarCircleHtml(
    previewCard,
    isChar ? uiT('avatar.charGlyph') : uiT('avatar.userGlyph'),
  );
  $('btn-clear-avatar').hidden = !ed.avatar;
  const uploadInput = $('input-avatar-file');
  uploadInput.disabled = ed.isNew;
  $('label-avatar-upload').classList.toggle('is-disabled', ed.isNew);
  $('avatar-upload-hint').textContent = ed.isNew
    ? uiT('editor.avatarHintNew')
    : uiT('editor.avatarHint');

  // Character-only fields
  $('field-default-mode-wrap').hidden = !isChar;
  $('field-anchor-wrap').hidden = !isChar;

  // Field values
  $('field-card-name').value = ed.name;
  $('field-card-tagline').value = ed.tagline;
  $('field-card-default-mode').value = ed.defaultMode;
  $('field-card-anchor').value = ed.anchor;
  $('field-card-tags').value = ed.tagsText;
  $('field-card-body').value = ed.body;
  $('field-card-raw').value = ed.rawMarkdown;

  updateEditorMetrics();
}

// ---------------- Rendering: Journal Tab (Phase 2) ----------------
function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseTagsCsv(raw) {
  return String(raw || '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function getCardName(kind, id) {
  if (!id) return '';
  const found = getCardsByKind(kind).find((c) => c.id === id);
  return found ? found.name : id;
}

function applyMemoryResponse(res, { preserveDrafts = false, preserveInlineEdit = preserveDrafts } = {}) {
  const j = state.journal;
  if (res.bundle) {
    j.bundle = res.bundle;
    if (!preserveDrafts || !j.sharedDirty) {
      j.sharedDraft = res.bundle.shared?.content || '';
      j.sharedDirty = false;
    }
    if (!preserveDrafts || !j.coreDirty) {
      j.coreDraft = res.bundle.core?.content || '';
      j.coreDirty = false;
    }
    // If the entry being edited inline was deleted externally, clear edit state cleanly
    if (j.editingId) {
      const stillExists =
        Array.isArray(res.bundle.journal) && res.bundle.journal.some((e) => e.id === j.editingId);
      if (!stillExists) {
        j.editingId = '';
        j.editDraft = null;
      }
    }
  }
  if (typeof res.pendingReflection === 'boolean') {
    j.pendingReflection = res.pendingReflection;
    if (state.bootstrap?.memorySummary) {
      state.bootstrap.memorySummary.pendingReflection = res.pendingReflection;
    }
  }
  if (res.previewMeta && state.bootstrap) {
    state.bootstrap.charCount = res.previewMeta.charCount;
    state.bootstrap.estimatedTokens = res.previewMeta.estimatedTokens;
    state.bootstrap.tokenLevel = res.previewMeta.tokenLevel;
  }
  renderHeader();
  renderJournalTab({ preserveInlineEdit });
}

async function fetchMemoryBundle({ silent = false, preserveDrafts = true } = {}) {
  const j = state.journal;
  if (j.loading) return;
  j.loading = true;
  try {
    const res = await postApi('/api/memory/get', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId || null,
      userId: j.userId || null,
    });
    applyMemoryResponse(res, { preserveDrafts });
  } catch (err) {
    if (!silent) showToast(err.message || uiT('journal.loadFailed'), true);
  } finally {
    j.loading = false;
  }
}

function renderJournalSelectors() {
  const j = state.journal;
  const chars = getCardsByKind('character');
  const users = getCardsByKind('user');
  const resolved = state.bootstrap?.resolved || {};

  const charSel = $('mem-select-char');
  const userSel = $('mem-select-user');
  if (!charSel || !userSel) return;

  const charOptions = [
    `<option value="">${escapeHtml(uiT('journal.noCharOption'))}</option>`,
    ...chars.map(
      (c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`,
    ),
  ];
  const userOptions = [
    `<option value="">${escapeHtml(uiT('journal.noUserOption'))}</option>`,
    ...users.map(
      (u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`,
    ),
  ];

  charSel.innerHTML = charOptions.join('');
  userSel.innerHTML = userOptions.join('');
  charSel.value = j.characterId || '';
  userSel.value = j.userId || '';

  const activeDiffers =
    (j.characterId || '') !== (resolved.characterId || '') ||
    (j.userId || '') !== (resolved.userId || '');
  $('btn-mem-follow-active').hidden = !j.manualTarget || !activeDiffers;
}

function syncInlineJournalDraftFromDom(cardEl) {
  const j = state.journal;
  if (!j.editingId) return;
  const targetCard =
    cardEl ||
    $('journal-entry-list')?.querySelector?.('[data-edit-content]')?.closest?.('.journal-card') ||
    null;
  if (!targetCard) return;
  if (targetCard.dataset?.journalCard && targetCard.dataset.journalCard !== j.editingId) return;
  const contentEl = targetCard.querySelector('[data-edit-content]');
  const dateEl = targetCard.querySelector('[data-edit-date]');
  const tagsEl = targetCard.querySelector('[data-edit-tags]');
  const pinnedEl = targetCard.querySelector('[data-edit-pinned]');
  if (!contentEl) return;
  j.editDraft = {
    id: j.editingId,
    content: contentEl.value,
    date: dateEl ? dateEl.value : todayIsoDate(),
    tagsText: tagsEl ? tagsEl.value : '',
    pinned: Boolean(pinnedEl?.checked),
    dirty: true,
  };
}

function renderJournalEntries({ preserveInlineEdit = true } = {}) {
  const j = state.journal;
  const entries = Array.isArray(j.bundle?.journal) ? j.bundle.journal : [];

  // Build unique tags for filter pills
  const tagSet = new Set();
  for (const entry of entries) {
    if (Array.isArray(entry.tags)) {
      for (const tg of entry.tags) {
        if (tg) tagSet.add(tg);
      }
    }
  }
  const allTags = [...tagSet].sort((a, b) => a.localeCompare(b));
  if (j.tagFilter !== 'all' && j.tagFilter !== '__pinned__' && !tagSet.has(j.tagFilter)) {
    j.tagFilter = 'all';
  }

  const pinnedCount = entries.filter((e) => e.pinned).length;
  $('mem-journal-count-label').textContent =
    uiT('journal.countLabel', { count: entries.length }) +
    (pinnedCount > 0 ? uiT('journal.countPinnedSuffix', { pinned: pinnedCount }) : '');

  const tagBar = $('journal-tag-bar');
  const filterPills = [
    `<button type="button" class="tag-filter-pill ${j.tagFilter === 'all' ? 'is-active' : ''}" data-journal-tag="all">${escapeHtml(uiT('journal.filterAll', { count: entries.length }))}</button>`,
    `<button type="button" class="tag-filter-pill ${j.tagFilter === '__pinned__' ? 'is-active' : ''}" data-journal-tag="__pinned__">${escapeHtml(uiT('journal.filterPinned', { count: pinnedCount }))}</button>`,
    ...allTags.map(
      (tg) =>
        `<button type="button" class="tag-filter-pill ${j.tagFilter === tg ? 'is-active' : ''}" data-journal-tag="${escapeHtml(tg)}">#${escapeHtml(tg)}</button>`,
    ),
  ];
  tagBar.innerHTML = filterPills.join('');

  const filtered = entries.filter((entry) => {
    if (j.tagFilter === 'all') return true;
    if (j.tagFilter === '__pinned__') return Boolean(entry.pinned);
    return Array.isArray(entry.tags) && entry.tags.includes(j.tagFilter);
  });

  const listEl = $('journal-entry-list');
  // Protect an active inline journal edit box from background polling / sync refreshes
  if (preserveInlineEdit && j.editingId) {
    const activeEditCard = listEl.querySelector?.('[data-edit-content]')?.closest?.('.journal-card');
    const mountedId = activeEditCard?.dataset?.journalCard || '';
    if (activeEditCard && mountedId === j.editingId) {
      syncInlineJournalDraftFromDom(activeEditCard);
      return;
    }
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="fav-empty">${escapeHtml(
      entries.length === 0 ? uiT('journal.emptyEntries') : uiT('journal.emptyFiltered'),
    )}</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((entry) => {
      const safeId = escapeHtml(entry.id);
      const isEditing = j.editingId === entry.id;
      const isConfirmDel = j.confirmDeleteId === entry.id;
      const tagsHtml = Array.isArray(entry.tags) && entry.tags.length > 0
        ? `<div class="journal-tags-row">${entry.tags
            .map((tg) => `<span class="mini-pill">#${escapeHtml(tg)}</span>`)
            .join('')}</div>`
        : '';

      if (isEditing) {
        const draft = j.editDraft && j.editDraft.id === entry.id ? j.editDraft : null;
        const editContent = draft ? draft.content : entry.content;
        const editDate = draft ? draft.date : entry.date || todayIsoDate();
        const tagsStr = draft ? draft.tagsText : Array.isArray(entry.tags) ? entry.tags.join(', ') : '';
        const editPinned = draft ? Boolean(draft.pinned) : Boolean(entry.pinned);
        return `
          <article class="journal-card ${editPinned ? 'is-pinned' : ''}" data-journal-card="${safeId}">
            <div class="editor-mini-bar">
              <span class="mini-label">${escapeHtml(uiT('journal.editTitle', { id: entry.id }))}</span>
            </div>
            <textarea class="md-textarea md-textarea-sm" data-edit-content="${safeId}" rows="4">${escapeHtml(editContent)}</textarea>
            <div class="journal-meta-grid">
              <label class="form-field">
                <span class="field-label">${escapeHtml(uiT('journal.dateLabel'))}</span>
                <input type="date" class="input-control" data-edit-date="${safeId}" value="${escapeHtml(editDate)}" />
              </label>
              <label class="form-field">
                <span class="field-label">${escapeHtml(uiT('journal.tagsShort'))}</span>
                <input type="text" class="input-control" data-edit-tags="${safeId}" value="${escapeHtml(tagsStr)}" placeholder="${escapeHtml(uiT('journal.tagsCsvPlaceholder'))}" />
              </label>
            </div>
            <div class="editor-footer">
              <label class="inline-check">
                <input type="checkbox" data-edit-pinned="${safeId}" ${editPinned ? 'checked' : ''} />
                <span>${escapeHtml(uiT('journal.pinShort'))}</span>
              </label>
              <div class="inline-confirm-actions">
                <button type="button" class="btn-ghost btn-xs" data-journal-edit-cancel="${safeId}">${escapeHtml(uiT('common.cancel'))}</button>
                <button type="button" class="btn-primary btn-xs" data-journal-edit-save="${safeId}">${escapeHtml(uiT('common.save'))}</button>
              </div>
            </div>
          </article>
        `;
      }

      const confirmHtml = isConfirmDel
        ? `
          <div class="inline-confirm">
            <span class="inline-confirm-text">${escapeHtml(uiT('journal.deleteEntryConfirm'))}</span>
            <div class="inline-confirm-actions">
              <button type="button" class="btn-danger btn-xs" data-journal-del-confirm="${safeId}">${escapeHtml(uiT('common.confirmDelete'))}</button>
              <button type="button" class="btn-ghost btn-xs" data-journal-del-cancel="${safeId}">${escapeHtml(uiT('common.cancel'))}</button>
            </div>
          </div>
        `
        : '';

      return `
        <article class="journal-card ${entry.pinned ? 'is-pinned' : ''}" data-journal-card="${safeId}">
          <div class="journal-card-head">
            <div class="journal-card-meta">
              ${entry.pinned ? `<span class="journal-pin-badge">${escapeHtml(uiT('journal.pinShort'))}</span>` : ''}
              <span class="journal-date">${escapeHtml(entry.date || '')}</span>
            </div>
            <div class="journal-card-actions">
              <button type="button" class="btn-ghost btn-xs" data-journal-pin="${safeId}" title="${escapeHtml(entry.pinned ? uiT('journal.unpin') : uiT('journal.pinTitle'))}">
                ${escapeHtml(entry.pinned ? uiT('journal.unpin') : uiT('journal.pinShort'))}
              </button>
              <button type="button" class="btn-ghost btn-xs" data-journal-edit="${safeId}">${escapeHtml(uiT('common.edit'))}</button>
              <button type="button" class="btn-ghost btn-xs btn-danger-text" data-journal-del="${safeId}">${escapeHtml(uiT('common.delete'))}</button>
            </div>
          </div>
          ${confirmHtml}
          <p class="journal-card-body">${escapeHtml(entry.content)}</p>
          ${tagsHtml}
        </article>
      `;
    })
    .join('');
}

function updateMemoryTextMetrics() {
  const j = state.journal;
  const sharedLen = (j.sharedDraft || '').length;
  const coreLen = (j.coreDraft || '').length;
  $('mem-shared-metric').textContent = uiT('editor.metricBody', {
    chars: sharedLen,
    tokens: estimateTokensClient(j.sharedDraft),
  });
  $('mem-core-metric').textContent = uiT('editor.metricBody', {
    chars: coreLen,
    tokens: estimateTokensClient(j.coreDraft),
  });
  $('mem-shared-status').textContent = j.sharedDirty
    ? uiT('editor.statusDirty')
    : uiT('journal.sharedStatusClean');
  $('mem-core-status').textContent = j.coreDirty
    ? uiT('editor.statusDirty')
    : uiT('journal.coreStatusClean');
}

function renderJournalTab({ preserveInlineEdit = true } = {}) {
  if (!state.bootstrap) return;
  const j = state.journal;

  // Reflection banner
  $('journal-reflection-banner').hidden = !j.pendingReflection;

  // Target pair selectors
  renderJournalSelectors();

  // Stats line
  const stats = j.bundle?.stats;
  const memEnabled = state.bootstrap.settings?.memoryEnabled !== false;
  if (!memEnabled) {
    $('mem-stats-line').textContent = uiT('journal.statsDisabled');
  } else if (stats) {
    $('mem-stats-line').textContent = uiT('journal.statsSummary', {
      shared: stats.sharedChars,
      core: stats.coreChars,
      count: stats.journalCount,
      pinned: stats.pinnedCount,
    });
  } else {
    $('mem-stats-line').textContent = uiT('journal.statsSelectHint');
  }

  // Subview pills & panels
  document.querySelectorAll('#journal-subview-bar [data-mem-subview]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.memSubview === j.subview);
  });
  $('mem-view-journal').hidden = j.subview !== 'journal';
  $('mem-view-core').hidden = j.subview !== 'core';
  $('mem-view-shared').hidden = j.subview !== 'shared';

  const hasPair = Boolean(j.characterId && j.userId);
  const hasUser = Boolean(j.userId);
  const charName = getCardName('character', j.characterId);
  const userName = getCardName('user', j.userId);

  // Journal subview
  $('mem-journal-empty-pair').hidden = hasPair;
  $('mem-journal-active').hidden = !hasPair;
  $('journal-add-form').hidden = !j.showAddForm || !hasPair;
  if (hasPair) {
    renderJournalEntries({ preserveInlineEdit });
  }

  // Core subview
  $('mem-core-empty-pair').hidden = hasPair;
  $('mem-core-active').hidden = !hasPair;
  if (hasPair) {
    $('mem-core-pair-label').textContent = uiT('journal.corePairLabel', {
      char: charName,
      user: userName,
    });
    const coreInput = $('mem-core-input');
    if (document.activeElement !== coreInput && coreInput.value !== j.coreDraft) {
      coreInput.value = j.coreDraft;
    }
  }

  // Shared subview
  $('mem-shared-empty-user').hidden = hasUser;
  $('mem-shared-active').hidden = !hasUser;
  if (hasUser) {
    $('mem-shared-user-label').textContent = uiT('journal.sharedUserLabel', { user: userName });
    const sharedInput = $('mem-shared-input');
    if (document.activeElement !== sharedInput && sharedInput.value !== j.sharedDraft) {
      sharedInput.value = j.sharedDraft;
    }
  }

  updateMemoryTextMetrics();
}

// ---------------- Rendering: Settings Tab ----------------
function renderPillStatus() {
  const settings = state.bootstrap?.settings;
  const pillEnabled = settings?.composerPillEnabled !== false;
  const status = state.bootstrap?.pillStatus || {
    enabled: pillEnabled,
    state: pillEnabled ? 'standby' : 'disabled',
    cdpPort: null,
    targetCount: 0,
    connectedClients: 0,
    lastError: '',
  };

  const toggleEl = $('setting-composer-pill');
  if (toggleEl) toggleEl.checked = pillEnabled;

  const badgeEl = $('pill-status-badge');
  const detailEl = $('pill-status-detail');
  const reattachBtn = $('btn-pill-reattach');

  const rawState = !pillEnabled || status.enabled === false ? 'disabled' : status.state || 'standby';
  let badgeText = uiT('settings.pillStandby');
  let detailText = '';

  if (rawState === 'active') {
    badgeText = status.cdpPort
      ? uiT('settings.pillActivePort', { port: status.cdpPort })
      : uiT('settings.pillActive');
    if (status.targetCount > 0) {
      detailText = uiT('settings.pillConnectedWindows', { count: status.targetCount });
    }
  } else if (rawState === 'disabled') {
    badgeText = uiT('settings.pillDisabled');
  } else if (rawState === 'error') {
    badgeText = uiT('settings.pillError');
    detailText = status.lastError ? String(status.lastError) : uiT('settings.pillErrorDetail');
  } else {
    badgeText = uiT('settings.pillStandby');
    if (status.lastError) {
      detailText = String(status.lastError);
    }
  }

  if (badgeEl) {
    badgeEl.dataset.state = rawState;
    badgeEl.textContent = badgeText;
    badgeEl.title = detailText || badgeText;
  }
  if (detailEl) {
    detailEl.textContent = detailText;
    detailEl.hidden = !detailText;
  }
  if (reattachBtn) {
    reattachBtn.disabled = !pillEnabled || state.pillReattaching;
    reattachBtn.textContent = state.pillReattaching
      ? uiT('settings.pillConnecting')
      : uiT('settings.pillReconnect');
  }
}

async function refreshPillStatus({ action = 'status', silent = true } = {}) {
  if (action === 'reattach') {
    if (state.pillReattaching) return;
    state.pillReattaching = true;
    renderPillStatus();
  }
  try {
    const res = await postApi('/api/pill/status', { action });
    if (state.bootstrap && res?.pillStatus) {
      state.bootstrap.pillStatus = res.pillStatus;
    }
    renderPillStatus();
    if (!silent) {
      const st = res?.pillStatus;
      if (st?.state === 'active') {
        showToast(
          st.cdpPort
            ? uiT('toast.pillReattachedPort', { port: st.cdpPort })
            : uiT('toast.pillReattached'),
        );
      } else if (st?.state === 'disabled') {
        showToast(uiT('toast.pillDisabled'));
      } else if (st?.state === 'error') {
        showToast(st.lastError || uiT('toast.pillError'), true);
      } else {
        showToast(uiT('toast.pillStandby'));
      }
    }
  } catch (err) {
    if (!silent) showToast(err.message || uiT('toast.pillRefreshFailed'), true);
  } finally {
    if (action === 'reattach') {
      state.pillReattaching = false;
      renderPillStatus();
    }
  }
}

function renderSettingsTab() {
  const settings = state.bootstrap?.settings;
  if (!settings) return;

  syncLanguageControls();

  $('btn-badge-inline').classList.toggle('is-active', settings.chatBadgeStyle !== 'native_collapsible');
  $('btn-badge-native').classList.toggle('is-active', settings.chatBadgeStyle === 'native_collapsible');

  const compat = state.bootstrap?.hostCompat || null;
  const noticeEl = $('badge-compat-notice');
  if (noticeEl) {
    if (compat?.degraded) {
      const verLabel = compat.version ? `Antigravity ${compat.version}` : uiT('compat.currentHost');
      noticeEl.textContent = uiT('compat.badgeDegraded', { version: verLabel });
      noticeEl.hidden = false;
    } else if (settings.chatBadgeStyle === 'inline_badge') {
      noticeEl.textContent = uiT('compat.badgeInlineAdvisory');
      noticeEl.hidden = false;
    } else {
      noticeEl.hidden = true;
      noticeEl.textContent = '';
    }
  }

  renderPillStatus();

  $('setting-reinject-compact').checked = Boolean(settings.reinjectOnCompact);
  const anchorInput = $('setting-periodic-anchor');
  if (document.activeElement !== anchorInput) {
    anchorInput.value = String(settings.periodicAnchorTurns ?? 0);
  }

  $('setting-temporal-awareness').checked = Boolean(settings.temporalAwareness);
  const gapInput = $('setting-reunion-gap');
  if (document.activeElement !== gapInput) {
    gapInput.value = String(settings.reunionGapMinutes ?? 240);
  }
  $('setting-reunion-row').style.opacity = settings.temporalAwareness ? '1' : '0.5';
  gapInput.disabled = !settings.temporalAwareness;

  $('setting-apply-subagents').checked = Boolean(settings.applyToSubagents);
  $('setting-data-dir').textContent = state.bootstrap?.dataDir || '~/.gemini/config/agy-soul';

  // Phase 2 Memory Preferences
  const memEnabled = settings.memoryEnabled !== false;
  $('setting-memory-enabled').checked = memEnabled;
  const maxCharsInput = $('setting-memory-max-chars');
  if (document.activeElement !== maxCharsInput) {
    maxCharsInput.value = String(settings.memoryMaxChars ?? 3200);
  }
  const recentInput = $('setting-memory-recent-count');
  if (document.activeElement !== recentInput) {
    recentInput.value = String(settings.memoryRecentJournalCount ?? 5);
  }
  const flashbackInput = $('setting-memory-flashback');
  flashbackInput.checked = settings.memoryFlashbackEnabled !== false;
  const reflectInput = $('setting-reflection-turns');
  if (document.activeElement !== reflectInput) {
    reflectInput.value = String(settings.reflectionSuggestTurns ?? 10);
  }

  $('setting-memory-subcontrols').style.opacity = memEnabled ? '1' : '0.5';
  maxCharsInput.disabled = !memEnabled;
  recentInput.disabled = !memEnabled;
  flashbackInput.disabled = !memEnabled;
  reflectInput.disabled = !memEnabled;

  renderUpdateControls();
}

function renderUpdateControls() {
  const status = state.bootstrap?.updateStatus || null;
  const checking = Boolean(state.updateChecking);
  const applying = Boolean(state.updateApplying || status?.updateInProgress);
  const busy = checking || applying;
  const hasUpdate = Boolean(status?.updateAvailable && status?.latestVersion);
  const curVer = status?.currentVersion || '';
  const latestVer = status?.latestVersion || '';
  const canAuto = Boolean(status?.canAutoUpdate);

  // Header compact update pill
  const headerBtn = $('btn-header-update');
  const headerLabel = $('header-update-label');
  const headerDot = $('header-update-dot');
  const headerIcon = $('header-update-icon');
  if (headerBtn) {
    headerBtn.disabled = busy;
    headerBtn.classList.toggle('is-busy', busy);
    headerBtn.classList.toggle('has-update', hasUpdate && !busy);
    if (headerIcon) {
      headerIcon.textContent = applying ? '↻' : hasUpdate ? '↑' : '↻';
    }
    if (headerLabel) {
      if (applying) {
        headerLabel.textContent = uiT('update.applyingShort');
        headerLabel.hidden = false;
      } else if (hasUpdate) {
        headerLabel.textContent = `v${latestVer}`;
        headerLabel.hidden = false;
      } else {
        headerLabel.textContent = '';
        headerLabel.hidden = true;
      }
    }
    if (headerDot) {
      headerDot.hidden = !hasUpdate || busy;
    }
    if (applying) {
      headerBtn.title = uiT('update.tooltipApplying');
    } else if (checking) {
      headerBtn.title = uiT('update.tooltipChecking');
    } else if (hasUpdate) {
      headerBtn.title = canAuto
        ? uiT('update.tooltipAvailableAuto', { latest: latestVer, current: curVer })
        : uiT('update.tooltipAvailableManual', { latest: latestVer, current: curVer });
    } else {
      headerBtn.title = curVer
        ? uiT('update.tooltipCurrent', { current: curVer })
        : uiT('update.tooltipDefault');
    }
  }

  // Settings tab updater card
  const titleEl = $('update-card-title');
  if (titleEl) {
    titleEl.textContent = uiT('update.title');
  }
  const badgeEl = $('update-version-badge');
  const detailEl = $('update-status-detail');
  const checkBtn = $('btn-check-update');
  const applyBtn = $('btn-apply-update');

  if (badgeEl) {
    badgeEl.textContent = curVer ? `v${curVer}` : 'v—';
    badgeEl.classList.toggle('has-update', hasUpdate);
  }
  if (detailEl) {
    if (applying) {
      detailEl.textContent = latestVer
        ? uiT('update.detailApplyingVer', { latest: latestVer })
        : uiT('update.detailApplying');
    } else if (checking) {
      detailEl.textContent = uiT('update.detailChecking');
    } else if (!status) {
      detailEl.textContent = uiT('update.detailDefault');
    } else if (hasUpdate) {
      const suffix = canAuto
        ? uiT('update.detailAvailableAuto')
        : status.reason || uiT('update.detailManualFallback');
      detailEl.textContent = uiT('update.detailAvailable', { latest: latestVer, suffix });
    } else if (status.offline) {
      detailEl.textContent = status.reason || uiT('update.detailOffline');
    } else if (status.rateLimited) {
      detailEl.textContent = status.reason || uiT('update.detailRateLimited');
    } else if (status.checkedAt) {
      const modeHint = !canAuto && status.reason ? ` · ${status.reason}` : '';
      detailEl.textContent = uiT('update.detailUpToDate', {
        current: curVer || '0.0.0',
        modeHint,
      });
    } else {
      detailEl.textContent =
        !canAuto && status.reason
          ? uiT('update.detailCurrentMode', {
              current: curVer || '0.0.0',
              reason: status.reason,
            })
          : uiT('update.detailDefault');
    }
  }
  if (checkBtn) {
    checkBtn.disabled = busy;
    checkBtn.textContent = checking ? uiT('update.btnChecking') : uiT('update.btnCheck');
  }
  if (applyBtn) {
    applyBtn.hidden = !hasUpdate;
    applyBtn.disabled = busy || !canAuto;
    applyBtn.textContent = applying
      ? uiT('update.btnApplying')
      : latestVer
        ? uiT('update.btnApplyVer', { latest: latestVer })
        : uiT('update.btnApply');
    applyBtn.title = canAuto ? '' : status?.reason || uiT('update.detailManualFallback');
  }
}

async function handleCheckForUpdates({ silent = false } = {}) {
  if (state.updateChecking || state.updateApplying) return;
  state.updateChecking = true;
  renderUpdateControls();
  try {
    const res = await postApi('/api/update/check', { force: true });
    if (state.bootstrap && res.status) {
      state.bootstrap.updateStatus = res.status;
    }
    renderUpdateControls();
    if (!silent && res.status) {
      if (res.status.updateAvailable && res.status.latestVersion) {
        showToast(
          res.status.canAutoUpdate
            ? uiT('update.toastAvailableAuto', { latest: res.status.latestVersion })
            : uiT('update.toastAvailableManual', { latest: res.status.latestVersion }),
        );
      } else if (res.status.offline) {
        showToast(res.status.reason || uiT('update.toastOffline'), true);
      } else if (res.status.rateLimited) {
        showToast(res.status.reason || uiT('update.toastRateLimited'), true);
      } else {
        showToast(uiT('update.toastUpToDate', { current: res.status.currentVersion || '' }));
      }
    }
  } catch (err) {
    if (!silent) showToast(err?.message || uiT('update.toastCheckFailed'), true);
  } finally {
    state.updateChecking = false;
    renderUpdateControls();
  }
}

async function handleApplyUpdate() {
  if (state.updateApplying) return;
  const status = state.bootstrap?.updateStatus;
  if (!status?.updateAvailable) {
    await handleCheckForUpdates();
    return;
  }
  if (!status.canAutoUpdate) {
    switchTab('settings');
    showToast(status.reason || uiT('update.detailManualFallback'), true);
    return;
  }
  state.updateApplying = true;
  renderUpdateControls();
  try {
    const res = await postApi('/api/update/apply', {
      expectedVersion: status.latestVersion || '',
      targetTag: status.latestTag || '',
    });
    if (state.bootstrap && res.status) {
      state.bootstrap.updateStatus = res.status;
    }
    if (res.willRestart) {
      showToast(uiT('update.toastRestarting', { version: res.toVersion || status.latestVersion }));
      setTimeout(() => {
        try {
          window.location.reload();
        } catch {
          void fetchBootstrap({ silent: true, preservePairDraft: true });
        }
      }, 1800);
    } else if (res.updated) {
      showToast(uiT('update.toastUpdatedReload', { version: res.toVersion || status.latestVersion }));
    } else {
      showToast(res.message || uiT('update.toastAlreadyLatest'));
    }
  } catch (err) {
    showToast(err?.message || uiT('update.toastApplyFailed'), true);
  } finally {
    state.updateApplying = false;
    renderUpdateControls();
  }
}

async function handleHeaderUpdateClick() {
  const status = state.bootstrap?.updateStatus;
  if (status?.updateAvailable) {
    if (status.canAutoUpdate) {
      await handleApplyUpdate();
    } else {
      switchTab('settings');
      showToast(status.reason || uiT('update.detailManualFallback'), true);
    }
    return;
  }
  await handleCheckForUpdates();
}

// ---------------- User Actions ----------------
async function setBinding(scope, patch) {
  const data = await postApi('/api/binding/set', {
    scope,
    conversationId: state.conversationId,
    workspacePath: state.workspacePath,
    patch,
  });
  applyBootstrapData(data, { preservePairDraft: true });
}

async function setDraft(patch) {
  const data = await postApi('/api/draft/set', {
    conversationId: state.conversationId,
    workspacePath: state.workspacePath,
    patch,
  });
  applyBootstrapData(data, { preservePairDraft: true });
}

async function handleClearDraft() {
  try {
    const data = await postApi('/api/draft/clear', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
    });
    applyBootstrapData(data, { preservePairDraft: true });
    showToast(uiT('toast.draftCleared'));
  } catch (err) {
    showToast(err.message, true);
  }
}

function getDeliveryTimingSuffix({ reinject = false } = {}) {
  const ds = state.bootstrap?.deliveryStatus;
  if (ds?.state === 'pending_clear') return uiT('feedback.suffixPendingClear');
  if (ds?.state === 'pending_inject') {
    if (!state.conversationId) return uiT('feedback.suffixDraft');
    return reinject ? uiT('feedback.suffixPendingReinject') : uiT('feedback.suffixPendingInject');
  }
  if (ds?.state === 'verified') return uiT('feedback.suffixVerified');
  return '';
}

function describeBindingFeedback(scope, kind, rawVal, chosenName) {
  const data = state.bootstrap;
  const resolved = data?.resolved || {};
  const sourceKey = kind === 'user' ? 'user' : 'character';
  const effectiveSource = resolved.sources?.[sourceKey];

  if (
    (scope === 'global' && (state.conversationId || state.workspacePath) && effectiveSource && effectiveSource !== 'global' && effectiveSource !== 'none') ||
    (scope === 'workspace' && state.conversationId && effectiveSource === 'conversation')
  ) {
    const scopeLabel = scope === 'global' ? uiT('scope.global') : uiT('scope.workspace');
    return uiT('feedback.savedToOverridden', { scope: scopeLabel });
  }

  let subject;
  if (rawVal === INHERIT_SENTINEL) {
    subject = uiT('feedback.revertedInherit');
  } else if (rawVal === '__none__' || rawVal === null) {
    subject = kind === 'character' ? uiT('feedback.clearedChar') : uiT('feedback.clearedUser');
  } else {
    subject = uiT('feedback.selectedCard', { name: chosenName || rawVal });
  }

  return `${subject}${getDeliveryTimingSuffix()}`;
}

async function handleModeSwitch(mode) {
  try {
    if (state.conversationId) {
      await setBinding('conversation', { mode });
      const base = uiT('toast.modeSwitched', {
        mode: mode === 'immersive' ? uiT('header.modeImmersiveFull') : uiT('header.modeCompanionFull'),
      });
      showToast(`${base}${getDeliveryTimingSuffix()}`);
    } else {
      await setDraft({ mode });
      const base = uiT('toast.draftModeSet', {
        mode: mode === 'immersive' ? uiT('mode.immersiveShort') : uiT('mode.companionShort'),
      });
      showToast(`${base}${getDeliveryTimingSuffix()}`);
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleScopeModeClick(rawMode) {
  try {
    if (state.scope === 'global') {
      const val = rawMode === '__default__' || rawMode === INHERIT_SENTINEL ? null : rawMode;
      await setBinding('global', { mode: val });
      const base =
        val === null
          ? uiT('toast.globalModeDefault')
          : uiT('toast.globalModeSet', {
              mode: val === 'immersive' ? uiT('mode.immersiveShort') : uiT('mode.companionShort'),
            });
      showToast(`${base}${getDeliveryTimingSuffix()}`);
      return;
    }
    const val = rawMode === INHERIT_SENTINEL ? INHERIT_SENTINEL : rawMode;
    const modeLabel = val === 'immersive' ? uiT('mode.immersiveShort') : uiT('mode.companionShort');
    if (isDraftScope()) {
      await setDraft({ mode: val });
      const base =
        val === INHERIT_SENTINEL
          ? uiT('toast.scopeModeInherit', { scope: uiT('scope.newChatDraft') })
          : uiT('toast.draftModeSet', { mode: modeLabel });
      showToast(`${base}${getDeliveryTimingSuffix()}`);
    } else {
      await setBinding(state.scope, { mode: val });
      const scopeLabel =
        state.scope === 'workspace'
          ? uiT('scopeLabel.workspace')
          : uiT('scopeLabel.conversation');
      const base =
        val === INHERIT_SENTINEL
          ? uiT('toast.scopeModeInherit', { scope: scopeLabel })
          : uiT('toast.scopeModeSet', { scope: scopeLabel, mode: modeLabel });
      showToast(`${base}${getDeliveryTimingSuffix()}`);
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handlePauseToggle() {
  if (!state.conversationId) return;
  const nextPaused = !state.bootstrap?.resolved?.paused;
  try {
    await setBinding('conversation', { paused: nextPaused });
    const base = nextPaused ? uiT('toast.paused') : uiT('toast.resumed');
    showToast(`${base}${getDeliveryTimingSuffix({ reinject: !nextPaused })}`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleReanchor() {
  if (!state.conversationId) return;
  try {
    const data = await postApi('/api/conversation/reanchor', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
    });
    applyBootstrapData(data, { preservePairDraft: true });
    showToast(uiT('toast.reanchored'));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function openPreviewModal() {
  const modal = $('preview-modal');
  modal.hidden = false;
  $('preview-modal-metrics').textContent = uiT('preview.compiling');
  try {
    const res = await postApi('/api/preview', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
    });
    state.lastPreviewPrompt = res.promptText || '';
    const levelLabel = getBudgetLabel(res.tokenLevel);
    $('preview-modal-metrics').textContent = uiT('preview.metrics', {
      chars: res.charCount,
      tokens: res.estimatedTokens,
      budget: levelLabel,
    });
    $('preview-badge-text').textContent = res.badgeMarkdown || '—';
    $('preview-prompt-text').textContent = res.promptText || uiT('preview.emptyPrompt');
  } catch (err) {
    $('preview-modal-metrics').textContent = uiT('preview.failed');
    $('preview-prompt-text').textContent = err.message;
  }
}

function closePreviewModal() {
  $('preview-modal').hidden = true;
}

async function handleSavePair() {
  const resolved = state.bootstrap?.resolved;
  if (!resolved?.characterId || !resolved?.userId) return;
  try {
    const res = await postApi('/api/pair/save', {
      characterId: resolved.characterId,
      userId: resolved.userId,
      body: state.pairDraft,
    });
    state.pairDirty = false;
    state.bootstrap.pair = res.pair;
    await fetchBootstrap({ silent: true });
    showToast(uiT('toast.pairSaved'));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleSelectLibraryCard(id) {
  try {
    const res = await postApi('/api/cards/get', { kind: state.libKind, id });
    loadCardIntoEditor(state.libKind, res.card);
  } catch (err) {
    showToast(err.message, true);
  }
}

function extractRawFrontmatterName(rawMarkdown) {
  if (typeof rawMarkdown !== 'string' || !rawMarkdown) return '';
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(rawMarkdown);
  if (!fmMatch) return '';
  const nameMatch = /^name\s*:\s*(.+)$/m.exec(fmMatch[1]);
  if (!nameMatch) return '';
  let val = nameMatch[1].trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    try {
      val = val.startsWith('"') ? JSON.parse(val) : val.slice(1, -1);
    } catch {
      val = val.slice(1, -1);
    }
  }
  return String(val || '').trim();
}

async function handleSaveCard() {
  const ed = state.editor;
  try {
    let payload;
    if (ed.rawMode && !ed.isNew) {
      payload = {
        kind: ed.kind,
        id: ed.id,
        rawMarkdown: ed.rawMarkdown,
      };
    } else {
      const name = ed.name.trim();
      if (!name) {
        showToast(uiT('toast.cardNameRequired'), true);
        $('field-card-name')?.focus();
        return false;
      }
      const meta = {
        name,
        tagline: ed.tagline.trim(),
        avatar: ed.avatar,
        tags: ed.tagsText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (ed.kind === 'character') {
        meta.defaultMode = ed.defaultMode === 'immersive' ? 'immersive' : 'companion';
        meta.anchor = ed.anchor.trim();
      }
      payload = {
        kind: ed.kind,
        ...(ed.isNew ? { createNew: true } : { id: ed.id }),
        meta,
        body: ed.body,
      };
    }

    const res = await postApi('/api/cards/save', payload);
    loadCardIntoEditor(ed.kind, res.card);
    await fetchBootstrap({ silent: true });
    showToast(uiT('toast.cardSaved'));
    return true;
  } catch (err) {
    showToast(err.message, true);
    return false;
  }
}

async function handleCloneCard() {
  const ed = state.editor;
  if (ed.isNew) return;
  try {
    let payload;
    if (ed.rawMode && typeof ed.rawMarkdown === 'string' && ed.rawMarkdown.trim()) {
      const baseName = extractRawFrontmatterName(ed.rawMarkdown) || ed.name || ed.id;
      payload = {
        kind: ed.kind,
        createNew: true,
        rawMarkdown: ed.rawMarkdown,
        meta: {
          name: uiT('editor.cloneSuffix', { name: baseName }),
        },
      };
    } else {
      const meta = {
        name: uiT('editor.cloneSuffix', { name: ed.name || ed.id }),
        tagline: ed.tagline,
        avatar: ed.avatar || '',
        tags: ed.tagsText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (ed.kind === 'character') {
        meta.defaultMode = ed.defaultMode;
        meta.anchor = ed.anchor;
      }
      payload = {
        kind: ed.kind,
        createNew: true,
        meta,
        body: ed.body,
      };
    }
    const res = await postApi('/api/cards/save', payload);
    loadCardIntoEditor(ed.kind, res.card);
    await fetchBootstrap({ silent: true });
    showToast(uiT('toast.cardCloned', { name: res.card.name }));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleConfirmDeleteCard() {
  const ed = state.editor;
  if (ed.isNew || !ed.id) return;
  try {
    await postApi('/api/cards/delete', { kind: ed.kind, id: ed.id });
    state.editor.confirmDelete = false;
    await fetchBootstrap({ silent: true });
    const remaining = getCardsByKind(state.libKind);
    if (remaining.length > 0) {
      loadCardIntoEditor(state.libKind, remaining[0]);
    } else {
      startNewCardEditor(state.libKind);
    }
    showToast(uiT('toast.cardDeleted'));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleAvatarUpload(file) {
  const ed = state.editor;
  if (!file || ed.isNew || !ed.id) return;
  if (file.size > MAX_AVATAR_BYTES) {
    showToast(uiT('toast.avatarTooLarge'), true);
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const dataUrl = String(reader.result || '');
      const res = await postApi('/api/avatar/upload', {
        kind: ed.kind,
        id: ed.id,
        mimeType: file.type || '',
        base64: dataUrl,
      });
      state.editor.avatar = res.fileName;
      state.editor.avatarUrl = res.url;
      state.editor.updatedAt = res.card?.updatedAt || new Date().toISOString();
      state.editor.rawMarkdown = res.card?.rawMarkdown || state.editor.rawMarkdown;
      renderEditorForm();
      await fetchBootstrap({ silent: true });
      showToast(uiT('toast.avatarUpdated'));
    } catch (err) {
      showToast(err.message, true);
    }
  };
  reader.readAsDataURL(file);
}

async function handleClearAvatar() {
  const ed = state.editor;
  if (ed.isNew || !ed.id || !ed.avatar) return;
  ed.avatar = '';
  ed.avatarUrl = '';
  ed.dirty = true;
  renderEditorForm();
  await handleSaveCard();
}

async function saveSettingsPatch(patch) {
  const isLangChange = Boolean(patch && Object.prototype.hasOwnProperty.call(patch, 'language'));
  if (isLangChange) {
    if (state.langSwitching) return;
    state.langSwitching = true;
    syncLanguageControls();
  }
  try {
    const res = await postApi('/api/settings/save', { patch });
    if (state.bootstrap) {
      state.bootstrap.settings = res.settings;
      if (Number.isInteger(res.stateRevision)) {
        state.lastStateRevision = res.stateRevision;
      }
      if (res.pillStatus) {
        state.bootstrap.pillStatus = res.pillStatus;
      }
      if (res.hostCompat) {
        state.bootstrap.hostCompat = res.hostCompat;
      }
    }
    if (isLangChange) {
      state.lastRenderedLang = getUiLang();
      applyStaticI18n();
      renderHeader();
      renderStageTab();
      renderLibraryList();
      renderEditorForm();
      renderJournalTab();
      renderSettingsTab();
    } else {
      renderSettingsTab();
    }
    await fetchBootstrap({ silent: true, preservePairDraft: true });
    showToast(uiT('toast.settingsSaved'));
  } catch (err) {
    showToast(err.message, true);
  } finally {
    if (isLangChange) {
      state.langSwitching = false;
      syncLanguageControls();
    }
  }
}

async function handleSetLanguage(nextLang) {
  const target = nextLang === 'zh-CN' ? 'zh-CN' : 'en';
  if (target === getUiLang() && state.bootstrap?.settings?.language === target) return;
  await saveSettingsPatch({ language: target });
}

async function handleToggleLanguage() {
  const nextLang = getUiLang() === 'zh-CN' ? 'en' : 'zh-CN';
  await saveSettingsPatch({ language: nextLang });
}

function insertTextAtCursor(textarea, text) {
  if (!textarea) return;
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  textarea.value = before + text + after;
  const cursor = start + text.length;
  textarea.focus();
  textarea.setSelectionRange(cursor, cursor);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const active = panel.dataset.panel === tabName;
    panel.hidden = !active;
    panel.classList.toggle('is-active', active);
  });
  if (tabName === 'journal') {
    void fetchMemoryBundle({ silent: true, preserveDrafts: true });
  } else if (tabName === 'settings') {
    void refreshPillStatus({ action: 'status', silent: true });
  }
}

async function handleSaveSharedMemory() {
  const j = state.journal;
  if (!j.userId) return;
  try {
    const res = await postApi('/api/memory/save', {
      target: 'shared',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId || null,
      userId: j.userId,
      content: j.sharedDraft,
    });
    j.sharedDirty = false;
    applyMemoryResponse(res, { preserveDrafts: false });
    showToast(uiT('toast.sharedSaved'));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleSaveCoreMemory() {
  const j = state.journal;
  if (!j.characterId || !j.userId) return;
  try {
    const res = await postApi('/api/memory/save', {
      target: 'core',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId,
      userId: j.userId,
      content: j.coreDraft,
    });
    j.coreDirty = false;
    applyMemoryResponse(res, { preserveDrafts: false });
    showToast(uiT('toast.coreSaved'));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleAddJournalEntry() {
  const j = state.journal;
  if (!j.characterId || !j.userId) return;
  const content = $('journal-add-content').value.trim();
  if (!content) {
    showToast(uiT('toast.journalContentRequired'), true);
    $('journal-add-content')?.focus();
    return;
  }
  const date = $('journal-add-date').value || todayIsoDate();
  const tags = parseTagsCsv($('journal-add-tags').value);
  const pinned = Boolean($('journal-add-pinned').checked);
  try {
    const res = await postApi('/api/memory/save', {
      target: 'journal_add',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId,
      userId: j.userId,
      content,
      date,
      tags,
      pinned,
    });
    j.showAddForm = false;
    $('journal-add-content').value = '';
    $('journal-add-tags').value = '';
    $('journal-add-pinned').checked = false;
    syncInlineJournalDraftFromDom();
    applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: false });
    showToast(uiT('toast.journalAdded'));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function saveInlineJournalEdit(id, cardEl = null) {
  const j = state.journal;
  const targetId = id || j.editingId;
  if (!targetId || !j.characterId || !j.userId) return false;
  const card =
    cardEl ||
    $('journal-entry-list')?.querySelector?.('[data-edit-content]')?.closest?.('.journal-card') ||
    null;
  if (card) {
    syncInlineJournalDraftFromDom(card);
  }
  const draft = j.editDraft && j.editDraft.id === targetId ? j.editDraft : null;
  const content = (card?.querySelector('[data-edit-content]')?.value ?? draft?.content ?? '').trim();
  const date = card?.querySelector('[data-edit-date]')?.value || draft?.date || todayIsoDate();
  const tags = parseTagsCsv(card?.querySelector('[data-edit-tags]')?.value ?? draft?.tagsText ?? '');
  const pinned = card?.querySelector('[data-edit-pinned]')
    ? Boolean(card.querySelector('[data-edit-pinned]').checked)
    : Boolean(draft?.pinned);
  if (!content) {
    showToast(uiT('toast.journalEmptyEdit'), true);
    return false;
  }
  try {
    const res = await postApi('/api/memory/save', {
      target: 'journal_update',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId,
      userId: j.userId,
      id: targetId,
      patch: { content, date, tags, pinned },
    });
    j.editingId = '';
    j.editDraft = null;
    applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: false });
    showToast(uiT('toast.journalUpdated'));
    return true;
  } catch (err) {
    showToast(err.message, true);
    return false;
  }
}

async function handleDismissReflection() {
  const j = state.journal;
  try {
    const res = await postApi('/api/memory/save', {
      target: 'ack_reflection',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId || null,
      userId: j.userId || null,
    });
    applyMemoryResponse(res, { preserveDrafts: true });
    showToast(uiT('toast.reflectionDismissed'));
  } catch (err) {
    showToast(err.message, true);
  }
}

// ---------------- Event Wiring ----------------
function bindEvents() {
  // Tabs
  document.querySelector('.tab-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (btn && btn.dataset.tab) {
      switchTab(btn.dataset.tab);
    }
  });

  // Bootstrap error retry
  $('btn-retry-bootstrap').addEventListener('click', () => {
    state.bootstrapError = '';
    renderBootstrapError();
    void fetchBootstrap({ silent: false });
  });

  // Top Status Console Actions
  $('btn-lang-toggle')?.addEventListener('click', () => void handleToggleLanguage());
  $('btn-open-preview').addEventListener('click', () => void openPreviewModal());
  $('btn-close-preview').addEventListener('click', closePreviewModal);
  $('btn-done-preview').addEventListener('click', closePreviewModal);
  $('preview-modal').addEventListener('click', (e) => {
    if (e.target === $('preview-modal')) closePreviewModal();
  });
  $('btn-copy-preview').addEventListener('click', async () => {
    if (!state.lastPreviewPrompt) {
      showToast(uiT('toast.noPromptToCopy'));
      return;
    }
    const ok = await copyText(state.lastPreviewPrompt);
    showToast(ok ? uiT('toast.previewCopied') : uiT('common.copyFailed'), !ok);
  });

  $('btn-mode-companion').addEventListener('click', () => void handleModeSwitch('companion'));
  $('btn-mode-immersive').addEventListener('click', () => void handleModeSwitch('immersive'));
  $('btn-toggle-pause').addEventListener('click', () => void handlePauseToggle());
  $('btn-reanchor').addEventListener('click', () => void handleReanchor());

  // Favorites Quick Bar (A5)
  $('btn-start-add-favorite').addEventListener('click', () => {
    const resolved = state.bootstrap?.resolved || {};
    const names = [resolved.character?.name, resolved.user?.name].filter(Boolean);
    const bar = $('favorite-add-bar');
    const input = $('input-favorite-label');
    input.value = names.length > 0 ? names.join(' × ') : uiT('common.vanillaAgy');
    bar.hidden = false;
    input.focus();
    input.select();
  });
  $('btn-cancel-add-favorite').addEventListener('click', () => {
    $('favorite-add-bar').hidden = true;
  });
  const submitFavorite = async () => {
    const label = $('input-favorite-label').value.trim();
    const resolved = state.bootstrap?.resolved || {};
    if (!label) {
      showToast(uiT('toast.favLabelRequired'), true);
      return;
    }
    try {
      const data = await postApi('/api/favorites/save', {
        action: 'add',
        conversationId: state.conversationId,
        workspacePath: state.workspacePath,
        favorite: {
          label,
          characterId: resolved.characterId ?? null,
          userId: resolved.userId ?? null,
          mode: resolved.characterId ? resolved.mode : null,
        },
      });
      $('favorite-add-bar').hidden = true;
      applyBootstrapData(data, { preservePairDraft: true });
      showToast(uiT('toast.favAdded', { label }));
    } catch (err) {
      showToast(err.message, true);
    }
  };
  $('btn-confirm-add-favorite').addEventListener('click', () => void submitFavorite());
  $('input-favorite-label').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitFavorite();
    } else if (e.key === 'Escape') {
      $('favorite-add-bar').hidden = true;
    }
  });

  $('favorites-bar').addEventListener('click', async (e) => {
    const applyBtn = e.target.closest('[data-fav-apply]');
    if (applyBtn) {
      try {
        const targetScope = isDraftScope() ? 'draft' : state.scope;
        const data = await postApi('/api/favorites/save', {
          action: 'apply',
          id: applyBtn.dataset.favApply,
          scope: targetScope,
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
        });
        applyBootstrapData(data, { preservePairDraft: true });
        const favBase = targetScope === 'draft' ? uiT('toast.draftFavApplied') : uiT('toast.favApplied');
        showToast(`${favBase}${getDeliveryTimingSuffix()}`);
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }
    const delBtn = e.target.closest('[data-fav-delete]');
    if (delBtn) {
      try {
        const data = await postApi('/api/favorites/save', {
          action: 'delete',
          id: delBtn.dataset.favDelete,
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
        });
        applyBootstrapData(data, { preservePairDraft: true });
        showToast(uiT('toast.favRemoved'));
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  // Scope Selector
  $('scope-selector').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scope]');
    if (!btn || btn.disabled) return;
    state.scope = btn.dataset.scope;
    renderStageTab();
  });

  // Clear New-Chat Draft
  $('btn-clear-draft').addEventListener('click', () => void handleClearDraft());

  // Per-Scope Playing Mode Selector
  $('scope-mode-selector').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scope-mode]');
    if (!btn || btn.disabled) return;
    void handleScopeModeClick(btn.dataset.scopeMode);
  });

  // Stage Persona Tile Selection
  const handleStageGridClick = async (e) => {
    const tile = e.target.closest('.persona-tile');
    if (!tile) return;
    const kind = tile.dataset.bindKind;
    const rawVal = tile.dataset.bindValue;
    const field = kind === 'character' ? 'characterId' : 'userId';
    const val = rawVal === '__none__' ? null : rawVal;
    const chosenName = tile.querySelector('.tile-name')?.textContent || '';
    try {
      if (isDraftScope()) {
        await setDraft({ [field]: val });
        showToast(describeBindingFeedback('conversation', kind, rawVal, chosenName));
      } else {
        await setBinding(state.scope, { [field]: val });
        showToast(describeBindingFeedback(state.scope, kind, rawVal, chosenName));
      }
    } catch (err) {
      showToast(err.message, true);
    }
  };
  $('stage-character-grid').addEventListener('click', (e) => void handleStageGridClick(e));
  $('stage-user-grid').addEventListener('click', (e) => void handleStageGridClick(e));

  // Pair Relationship Notes
  $('pair-body-input').addEventListener('input', (e) => {
    state.pairDraft = e.target.value;
    state.pairDirty = true;
    $('pair-save-status').textContent = uiT('pair.statusUnsaved');
  });
  $('btn-save-pair').addEventListener('click', () => void handleSavePair());

  // Macro Insert Buttons (shared by Pair & Card editors)
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-insert-text]');
    if (!chip) return;
    const target = chip.dataset.insertTarget === 'pair' ? $('pair-body-input') : $('field-card-body');
    insertTextAtCursor(target, chip.dataset.insertText);
  });

  // Library Kind Switch & Search & New (guarded against unsaved editor changes)
  document.querySelectorAll('[data-lib-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextKind = btn.dataset.libKind;
      if (nextKind === state.libKind) return;
      guardUnsavedEditor(() => {
        state.libKind = nextKind;
        const list = getCardsByKind(nextKind);
        if (list.length > 0) {
          loadCardIntoEditor(nextKind, list[0]);
        } else {
          startNewCardEditor(nextKind);
        }
      });
    });
  });

  $('lib-search-input').addEventListener('input', (e) => {
    state.libSearch = e.target.value;
    renderLibraryList();
  });

  $('btn-lib-new').addEventListener('click', () => {
    guardUnsavedEditor(() => startNewCardEditor(state.libKind));
  });

  $('lib-card-list').addEventListener('click', (e) => {
    const item = e.target.closest('[data-lib-select]');
    if (!item) return;
    const targetId = item.dataset.libSelect;
    if (!state.editor.isNew && state.editor.kind === state.libKind && state.editor.id === targetId) {
      return;
    }
    guardUnsavedEditor(() => handleSelectLibraryCard(targetId));
  });

  // Unsaved Draft Confirmation Actions
  $('btn-unsaved-save-continue')?.addEventListener('click', async () => {
    const nextAction = state.editor.pendingAction;
    const ok = await handleSaveCard();
    if (ok && typeof nextAction === 'function') {
      await nextAction();
    }
  });
  $('btn-unsaved-discard')?.addEventListener('click', () => {
    const nextAction = state.editor.pendingAction;
    state.editor.dirty = false;
    clearEditorPendingAction();
    if (typeof nextAction === 'function') {
      void nextAction();
    }
  });
  $('btn-unsaved-cancel')?.addEventListener('click', () => {
    clearEditorPendingAction();
  });

  // Editor Toolbar Actions
  $('btn-editor-raw-toggle').addEventListener('click', () => {
    if (state.editor.isNew) return;
    if (state.editor.dirty) {
      showToast(uiT('toast.saveBeforeRawToggle'), true);
      return;
    }
    state.editor.rawMode = !state.editor.rawMode;
    renderEditorForm();
  });
  $('btn-editor-ai-refine')?.addEventListener('click', () => {
    if (state.editor.isNew) return;
    state.aiGen.open = !state.aiGen.open;
    state.aiGen.manualExpanded = true;
    renderEditorForm();
    if (state.aiGen.open) {
      $('ai-gen-prompt')?.focus?.();
    }
  });
  $('btn-toggle-manual-editor')?.addEventListener('click', () => {
    state.aiGen.manualExpanded = !state.aiGen.manualExpanded;
    renderAiGenPanel();
    if (state.aiGen.manualExpanded) {
      $('field-card-name')?.focus?.();
    }
  });
  $('ai-gen-prompt')?.addEventListener('input', (e) => {
    state.aiGen.prompt = e.target.value;
  });
  $('input-ai-ref-image')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleAiRefUpload(file);
  });
  $('btn-ai-ref-clear')?.addEventListener('click', () => {
    state.aiGen.refFilePath = '';
    state.aiGen.refFileName = '';
    state.aiGen.refUrl = '';
    state.aiGen.statusKey = 'ai.statusDefault';
    renderAiGenPanel();
  });
  $('btn-ai-gen-submit')?.addEventListener('click', () => void handleAiGenerateCard());
  $('btn-editor-clone').addEventListener('click', () => void handleCloneCard());
  $('btn-editor-delete').addEventListener('click', () => {
    if (state.editor.isNew) return;
    state.editor.confirmDelete = !state.editor.confirmDelete;
    renderEditorForm();
  });
  $('btn-cancel-delete').addEventListener('click', () => {
    state.editor.confirmDelete = false;
    renderEditorForm();
  });
  $('btn-confirm-delete').addEventListener('click', () => void handleConfirmDeleteCard());

  // Avatar Upload & Clear
  $('input-avatar-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleAvatarUpload(file);
  });
  $('btn-clear-avatar').addEventListener('click', () => void handleClearAvatar());

  // AI-Native Card Generation helpers
  async function handleAiRefUpload(file) {
    if (!file) return;
    if (file.size > MAX_AVATAR_BYTES) {
      showToast(uiT('toast.refTooLarge'), true);
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await postApi('/api/cards/stage-reference', {
          mimeType: file.type || '',
          base64: String(reader.result || ''),
        });
        state.aiGen.refFilePath = res.filePath || '';
        state.aiGen.refFileName = res.fileName || file.name || 'reference';
        state.aiGen.refUrl = res.url || '';
        state.aiGen.statusKey = 'ai.statusRefReady';
        renderAiGenPanel();
        showToast(uiT('toast.refStaged'));
      } catch (err) {
        showToast(err.message, true);
      }
    };
    reader.readAsDataURL(file);
  }

  function buildAiGenerateInstruction() {
    const ai = state.aiGen;
    const ed = state.editor;
    const lang = getUiLang();
    const kind = ed.kind === 'user' ? 'user' : 'character';
    const isUpdate = !ed.isNew && Boolean(ed.id);
    const autoBind = Boolean($('ai-gen-autobind')?.checked) && Boolean(state.conversationId);
    const idea = ai.prompt.trim();
    const cliPath = state.bootstrap?.cardCliPath || 'scripts/card-cli.mjs';

    const cmdFlags = [
      `--kind ${kind}`,
      ...(isUpdate ? [`--id "${ed.id}"`] : ['--name "<Card Name>"']),
      '--tagline "<One-line tagline>"',
      ...(kind === 'character' ? ['--mode companion', '--anchor "<One-line light anchor>"'] : []),
      '--tags "<comma,separated,tags>"',
      ...(ai.refFilePath ? [`--avatar-file "${ai.refFilePath}"`] : []),
      ...(autoBind ? [`--bind conversation --conv "${state.conversationId}"`] : []),
    ];

    if (lang === 'zh-CN') {
      const lines = [
        isUpdate
          ? `请使用 agy-soul 技能（skills/soul/SKILL.md）帮我润色/更新现有的${kind === 'character' ? '角色卡' : '用户卡'}（id: \`${ed.id}\`，当前名称：「${ed.name || ed.id}」）。`
          : `请使用 agy-soul 技能（skills/soul/SKILL.md）帮我生成一张新的${kind === 'character' ? '角色卡' : '用户卡'}。`,
      ];
      if (idea) {
        lines.push(`我的想法 / 要求：${idea}`);
      }
      if (ai.refFilePath) {
        lines.push(
          `请先用 read_file 查看这张参考图，提取人物气质、视觉特征、口吻与人设细节：\`${ai.refFilePath}\``,
        );
      }
      lines.push(
        `完成后请执行 \`node "${cliPath}" save ${cmdFlags.join(' ')} --stdin\` 原子保存纯自由 Markdown 正文（可自由使用 {{char}} 与 {{user}} 宏）。`,
      );
      return lines.join('\n\n');
    }

    const lines = [
      isUpdate
        ? `Please use the agy-soul skill (skills/soul/SKILL.md) to refine/update my existing ${kind} card (id: \`${ed.id}\`, current name: "${ed.name || ed.id}").`
        : `Please use the agy-soul skill (skills/soul/SKILL.md) to generate a new ${kind} card.`,
    ];
    if (idea) {
      lines.push(`Idea / requirements: ${idea}`);
    }
    if (ai.refFilePath) {
      lines.push(
        `First inspect this reference image via read_file to extract appearance cues, vibe, voice, and personality traits: \`${ai.refFilePath}\``,
      );
    }
    lines.push(
      `Then save the free-form Markdown body atomically via \`node "${cliPath}" save ${cmdFlags.join(' ')} --stdin\` (feel free to use {{char}} and {{user}} macros).`,
    );
    return lines.join('\n\n');
  }

  async function handleAiGenerateCard() {
    const ai = state.aiGen;
    if (ai.sending) return;
    if (!ai.prompt.trim() && !ai.refFilePath) {
      showToast(uiT('toast.aiPromptRequired'), true);
      $('ai-gen-prompt')?.focus?.();
      return;
    }

    const instruction = buildAiGenerateInstruction();
    ai.sending = true;
    ai.statusKey = 'ai.statusSending';
    renderAiGenPanel();

    try {
      if (state.conversationId) {
        await postApi('/_sidecar/send-message', {
          conversationId: state.conversationId,
          message: instruction,
        });
      } else {
        await postApi('/_sidecar/new-conversation', {
          message: instruction,
        });
      }
      ai.statusKey = 'ai.statusSent';
      showToast(uiT('toast.aiSent'));
    } catch {
      const copied = await copyText(instruction);
      ai.statusKey = copied ? 'ai.statusCopiedFallback' : 'ai.statusFallback';
      showToast(copied ? uiT('toast.aiCopiedFallback') : uiT('toast.aiFailed'), !copied);
    } finally {
      ai.sending = false;
      renderAiGenPanel();
    }
  }

  // Structured Editor Fields (update draft without re-rendering textarea!)
  $('field-card-name').addEventListener('input', (e) => {
    state.editor.name = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-tagline').addEventListener('input', (e) => {
    state.editor.tagline = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-default-mode').addEventListener('change', (e) => {
    state.editor.defaultMode = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-anchor').addEventListener('input', (e) => {
    state.editor.anchor = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-tags').addEventListener('input', (e) => {
    state.editor.tagsText = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-body').addEventListener('input', (e) => {
    state.editor.body = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });
  $('field-card-raw').addEventListener('input', (e) => {
    state.editor.rawMarkdown = e.target.value;
    state.editor.dirty = true;
    updateEditorMetrics();
  });

  // Optional Inspiration Skeleton (only visible when body is empty)
  $('btn-insert-skeleton').addEventListener('click', () => {
    const skeleton = getCardSkeleton(state.editor.kind);
    const ta = $('field-card-body');
    ta.value = skeleton;
    state.editor.body = skeleton;
    state.editor.dirty = true;
    updateEditorMetrics();
    ta.focus();
  });

  $('btn-save-card').addEventListener('click', () => void handleSaveCard());

  // Global Ctrl/Cmd + S shortcut inside Library, Stage pair, and Journal editors
  // Ctrl/Cmd + S shortcut (always prevent browser Save Page dialog inside Soul Studio)
  document.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (state.activeTab === 'library') {
        if (state.editor.dirty || state.editor.isNew) {
          void handleSaveCard();
        }
      } else if (state.activeTab === 'stage') {
        if (state.pairDirty) {
          void handleSavePair();
        }
      } else if (state.activeTab === 'journal') {
        if (state.journal.subview === 'shared') {
          if (state.journal.sharedDirty) {
            void handleSaveSharedMemory();
          }
        } else if (state.journal.subview === 'core') {
          if (state.journal.coreDirty) {
            void handleSaveCoreMemory();
          }
        } else if (state.journal.subview === 'journal') {
          if (state.journal.editingId) {
            void saveInlineJournalEdit(state.journal.editingId);
          } else if (state.journal.showAddForm) {
            void handleAddJournalEntry();
          }
        }
      }
    } else if (e.key === 'Escape' && !$('preview-modal').hidden) {
      closePreviewModal();
    }
  });

  // Journal Tab Controls (Phase 2)
  $('btn-copy-reflection-prompt').addEventListener('click', async () => {
    const ok = await copyText(getReflectionCopyPrompt());
    showToast(ok ? uiT('toast.reflectionCopied') : uiT('common.copyFailed'), !ok);
  });
  $('btn-dismiss-reflection').addEventListener('click', () => void handleDismissReflection());

  $('mem-select-char').addEventListener('change', (e) => {
    state.journal.manualTarget = true;
    state.journal.characterId = e.target.value;
    state.journal.editingId = '';
    state.journal.editDraft = null;
    state.journal.confirmDeleteId = '';
    state.journal.coreDirty = false;
    void fetchMemoryBundle({ silent: false, preserveDrafts: false });
  });
  $('mem-select-user').addEventListener('change', (e) => {
    state.journal.manualTarget = true;
    state.journal.userId = e.target.value;
    state.journal.editingId = '';
    state.journal.editDraft = null;
    state.journal.confirmDeleteId = '';
    state.journal.sharedDirty = false;
    state.journal.coreDirty = false;
    void fetchMemoryBundle({ silent: false, preserveDrafts: false });
  });
  $('btn-mem-follow-active').addEventListener('click', () => {
    const resolved = state.bootstrap?.resolved || {};
    state.journal.manualTarget = false;
    state.journal.characterId = resolved.characterId || '';
    state.journal.userId = resolved.userId || '';
    state.journal.editingId = '';
    state.journal.editDraft = null;
    state.journal.confirmDeleteId = '';
    state.journal.sharedDirty = false;
    state.journal.coreDirty = false;
    void fetchMemoryBundle({ silent: false, preserveDrafts: false });
  });

  $('journal-subview-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mem-subview]');
    if (!btn) return;
    syncInlineJournalDraftFromDom();
    state.journal.subview = btn.dataset.memSubview;
    renderJournalTab();
  });

  $('btn-journal-new-toggle').addEventListener('click', () => {
    state.journal.showAddForm = !state.journal.showAddForm;
    if (state.journal.showAddForm) {
      $('journal-add-date').value = todayIsoDate();
    }
    renderJournalTab();
    if (state.journal.showAddForm) {
      $('journal-add-content')?.focus();
    }
  });
  $('btn-journal-add-cancel').addEventListener('click', () => {
    state.journal.showAddForm = false;
    renderJournalTab();
  });
  $('btn-journal-add-save').addEventListener('click', () => void handleAddJournalEntry());

  $('journal-tag-bar').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-journal-tag]');
    if (!pill) return;
    syncInlineJournalDraftFromDom();
    state.journal.tagFilter = pill.dataset.journalTag;
    renderJournalEntries({ preserveInlineEdit: false });
  });

  const handleJournalInlineDraftInput = (e) => {
    const card = e.target?.closest?.('.journal-card');
    if (card && state.journal.editingId) {
      syncInlineJournalDraftFromDom(card);
    }
  };
  $('journal-entry-list').addEventListener('input', handleJournalInlineDraftInput);
  $('journal-entry-list').addEventListener('change', handleJournalInlineDraftInput);

  $('journal-entry-list').addEventListener('click', async (e) => {
    const j = state.journal;
    const pinBtn = e.target.closest('[data-journal-pin]');
    if (pinBtn) {
      try {
        syncInlineJournalDraftFromDom();
        const res = await postApi('/api/memory/save', {
          target: 'journal_pin',
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
          characterId: j.characterId,
          userId: j.userId,
          id: pinBtn.dataset.journalPin,
        });
        applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: false });
        showToast(res.entry?.pinned ? uiT('toast.journalPinned') : uiT('toast.journalUnpinned'));
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }

    const editBtn = e.target.closest('[data-journal-edit]');
    if (editBtn) {
      j.editingId = editBtn.dataset.journalEdit;
      j.editDraft = null;
      j.confirmDeleteId = '';
      renderJournalEntries({ preserveInlineEdit: false });
      $('journal-entry-list')?.querySelector?.('[data-edit-content]')?.focus?.();
      return;
    }

    const cancelEditBtn = e.target.closest('[data-journal-edit-cancel]');
    if (cancelEditBtn) {
      j.editingId = '';
      j.editDraft = null;
      renderJournalEntries({ preserveInlineEdit: false });
      return;
    }

    const saveEditBtn = e.target.closest('[data-journal-edit-save]');
    if (saveEditBtn) {
      const id = saveEditBtn.dataset.journalEditSave;
      const card = saveEditBtn.closest('.journal-card');
      await saveInlineJournalEdit(id, card);
      return;
    }

    const delBtn = e.target.closest('[data-journal-del]');
    if (delBtn) {
      const targetId = delBtn.dataset.journalDel;
      j.confirmDeleteId = j.confirmDeleteId === targetId ? '' : targetId;
      j.editingId = '';
      j.editDraft = null;
      renderJournalEntries({ preserveInlineEdit: false });
      return;
    }

    const cancelDelBtn = e.target.closest('[data-journal-del-cancel]');
    if (cancelDelBtn) {
      j.confirmDeleteId = '';
      renderJournalEntries({ preserveInlineEdit: false });
      return;
    }

    const confirmDelBtn = e.target.closest('[data-journal-del-confirm]');
    if (confirmDelBtn) {
      try {
        syncInlineJournalDraftFromDom();
        const res = await postApi('/api/memory/save', {
          target: 'journal_delete',
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
          characterId: j.characterId,
          userId: j.userId,
          id: confirmDelBtn.dataset.journalDelConfirm,
        });
        j.confirmDeleteId = '';
        applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: false });
        showToast(uiT('toast.journalDeleted'));
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  $('mem-core-input').addEventListener('input', (e) => {
    state.journal.coreDraft = e.target.value;
    state.journal.coreDirty = true;
    updateMemoryTextMetrics();
  });
  $('btn-mem-core-save').addEventListener('click', () => void handleSaveCoreMemory());

  $('mem-shared-input').addEventListener('input', (e) => {
    state.journal.sharedDraft = e.target.value;
    state.journal.sharedDirty = true;
    updateMemoryTextMetrics();
  });
  $('btn-mem-shared-save').addEventListener('click', () => void handleSaveSharedMemory());

  // Settings Tab Controls
  $('btn-lang-en')?.addEventListener('click', () => void handleSetLanguage('en'));
  $('btn-lang-zh')?.addEventListener('click', () => void handleSetLanguage('zh-CN'));
  $('btn-badge-inline').addEventListener('click', () =>
    void saveSettingsPatch({ chatBadgeStyle: 'inline_badge' }),
  );
  $('btn-badge-native').addEventListener('click', () =>
    void saveSettingsPatch({ chatBadgeStyle: 'native_collapsible' }),
  );
  $('setting-composer-pill').addEventListener('change', (e) =>
    void saveSettingsPatch({ composerPillEnabled: Boolean(e.target.checked) }),
  );
  $('btn-pill-reattach').addEventListener('click', () =>
    void refreshPillStatus({ action: 'reattach', silent: false }),
  );
  $('setting-reinject-compact').addEventListener('change', (e) =>
    void saveSettingsPatch({ reinjectOnCompact: Boolean(e.target.checked) }),
  );
  $('setting-periodic-anchor').addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
    e.target.value = String(n);
    void saveSettingsPatch({ periodicAnchorTurns: n });
  });
  $('setting-temporal-awareness').addEventListener('change', (e) =>
    void saveSettingsPatch({ temporalAwareness: Boolean(e.target.checked) }),
  );
  $('setting-reunion-gap').addEventListener('change', (e) => {
    const n = Math.max(1, Math.min(10080, parseInt(e.target.value, 10) || 240));
    e.target.value = String(n);
    void saveSettingsPatch({ reunionGapMinutes: n });
  });
  $('setting-apply-subagents').addEventListener('change', (e) =>
    void saveSettingsPatch({ applyToSubagents: Boolean(e.target.checked) }),
  );
  $('setting-memory-enabled').addEventListener('change', (e) =>
    void saveSettingsPatch({ memoryEnabled: Boolean(e.target.checked) }),
  );
  $('setting-memory-max-chars').addEventListener('change', (e) => {
    const n = Math.max(200, Math.min(12000, parseInt(e.target.value, 10) || 3200));
    e.target.value = String(n);
    void saveSettingsPatch({ memoryMaxChars: n });
  });
  $('setting-memory-recent-count').addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(30, parseInt(e.target.value, 10) || 0));
    e.target.value = String(n);
    void saveSettingsPatch({ memoryRecentJournalCount: n });
  });
  $('setting-memory-flashback').addEventListener('change', (e) =>
    void saveSettingsPatch({ memoryFlashbackEnabled: Boolean(e.target.checked) }),
  );
  $('setting-reflection-turns').addEventListener('change', (e) => {
    const n = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 10));
    e.target.value = String(n);
    void saveSettingsPatch({ reflectionSuggestTurns: n });
  });
  $('btn-copy-datadir').addEventListener('click', async () => {
    const dir = state.bootstrap?.dataDir || '';
    if (!dir) return;
    const ok = await copyText(dir);
    showToast(ok ? uiT('toast.dataDirCopied') : uiT('common.copyFailed'), !ok);
  });

  // Header & Settings Update Controls
  $('btn-header-update')?.addEventListener('click', () => void handleHeaderUpdateClick());
  $('btn-check-update')?.addEventListener('click', () => void handleCheckForUpdates());
  $('btn-apply-update')?.addEventListener('click', () => void handleApplyUpdate());
}

// ---------------- Boot ----------------
async function boot() {
  try {
    installThemeObserver();
    applyStaticI18n();
    bindEvents();
    startContextSyncLoop();
    await fetchBootstrap();
  } catch (err) {
    state.bootstrapError = err?.message || uiT('header.bootFailed');
    renderBootstrapError();
  }
}

void boot();
})();
