// Soul Studio v1.0.0 — Vanilla Frontend (Zero dependencies, zero build step)
(() => {
'use strict';
window.__AGY_SOUL_STUDIO_BOOTED__ = true;

const INHERIT_SENTINEL = '__inherit__';
const POLL_INTERVAL_MS = 1500;
const RESTART_RECONNECT_POLL_MS = 500;
const RESTART_RECONNECT_TIMEOUT_MS = 20000;
const WORKSPACE_URI_TIMEOUT_MS = 250;
const API_TIMEOUT_MS = 12000;
// A release check may need both GitHub endpoints and two summary mirrors.
const UPDATE_CHECK_TIMEOUT_MS = 25_000;
const MARKET_API_TIMEOUT_MS = 18000;
const MAX_FAVORITES = 12;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const DEFAULT_DISCUSSIONS_URL = 'https://github.com/SparkBubble/agy-soul-cards/discussions';
const DEFAULT_RELEASES_URL = 'https://github.com/SparkBubble/agy-soul/releases';
const DEFAULT_SUBMIT_GUIDE_URL = 'https://github.com/SparkBubble/agy-soul-cards/blob/main/CONTRIBUTING.md';
const MARKET_FALLBACK_ORDER = ['zh-CN', 'en', 'ja'];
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

const LANGUAGE_OPTIONS = Object.freeze([
  Object.freeze({ code: 'en', short: 'EN', label: 'English' }),
  Object.freeze({ code: 'zh-CN', short: '中文', label: '简体中文' }),
  Object.freeze({ code: 'ja', short: '日本語', label: '日本語' }),
]);

const SKELETON_CHARACTER_BY_LANG = {
  en: `I am {{char}}, … (describe identity or vibe in one line)

### Personality & Speaking Style
- Core personality and voice:
- How I address {{user}}:

### Dynamics & Boundaries
- Rhythm, boundaries, and habits when working or chatting together:

### Sample Voice Lines
- Greeting: ""
- Praising {{user}}: ""
- Catching a pitfall: ""`,
  'zh-CN': `我是{{char}}，……（一句话交代身份或气质）

### 性格与说话方式
- 核心性格与表达口吻：
- 称呼{{user}}的方式：

### 相处默契与边界
- 一起工作或聊天时希望保持的节奏与边界：

### 声线示例台词
- 打招呼：「」
- 夸奖{{user}}：「」
- 提醒避坑：「」`,
  ja: `私は{{char}}、……（ひとことで正体や雰囲気を紹介）

### 性格・話し方
- 基本の性格と口調：
- {{user}}の呼び方と一人称：

### 距離感とマイルール
- 作業中や雑談で大事にしたいペース・境界線：

### セリフ例
- あいさつ：「」
- ほめるとき：「」
- 注意・フォローするとき：「」`,
};

const SKELETON_USER_BY_LANG = {
  en: `I am {{user}}, … (briefly share your role, craft, or what you are working on)

### Tech Stack & Context
- Languages, frameworks, and tools I use daily:

### Communication Preferences
- Preferred pacing, depth, and how to address me:
- Habits or pet peeves I want characters to remember:`,
  'zh-CN': `我是{{user}}，……（简短介绍自己的身份、领域或当下在忙的事）

### 常用技术栈与背景
- 日常使用的语言、框架、工具链或项目类型：

### 沟通偏好
- 喜欢的回复节奏、深度与称呼方式：
- 希望角色记住的习惯或雷区：`,
  ja: `私は{{user}}、……（立場や取り組んでいることを簡潔に）

### 技術スタック・背景
- 普段使う言語・フレームワーク・ツール：

### コミュニケーションの好み
- 好みのテンポ・詳しさ・呼び方：
- 覚えておいてほしい習慣やNG事項：`,
};

const GHOST_GUIDE_BY_LANG = {
  en: {
    character: {
      items: [
        {
          title: 'Personality & vibe',
          body: 'What makes this character distinctive?',
        },
        {
          title: 'Names',
          body: 'What do they call themselves and {{user}}?',
        },
        {
          title: 'Style & boundaries',
          body: 'How do they speak? What do they avoid?',
        },
        {
          title: '2–3 sample voice lines',
          body: 'Try a greeting or a quick bug report.',
        },
      ],
      footer:
        'Describe the voice and perspective in Markdown. The Artifact Purity Shield asks the model to keep code, technical docs and commits professional by default.',
    },
    user: {
      items: [
        {
          title: 'Preferred name & role',
          body: 'How should characters address you (nickname, role, or persona)?',
        },
        {
          title: 'Tech stack & context',
          body: 'Daily languages, frameworks, toolchain, or the kinds of projects you build.',
        },
        {
          title: 'Communication preferences',
          body: 'Direct conclusions first, step-by-step explanations, or relaxed brainstorming?',
        },
      ],
      footer: 'Write in your own words. Any Markdown format works.',
    },
  },
  'zh-CN': {
    character: {
      items: [
        {
          title: '性格与底色',
          body: '这个角色最鲜明的特点是什么？',
        },
        {
          title: '称呼与自称',
          body: '角色怎么自称，又怎么称呼 {{user}}？',
        },
        {
          title: '说话习惯与边界',
          body: '常用什么表达？有哪些话不会说？',
        },
        {
          title: '写两三句台词',
          body: '试试用角色的口吻打招呼，或提醒你一处疏漏。',
        },
      ],
      footer:
        '用 Markdown 描述语气和视角。默认情况下，插件会提示模型在代码、技术文档和提交说明中保持专业表达。',
    },
    user: {
      items: [
        {
          title: '我的称呼与角色',
          body: '希望角色怎么称呼你（昵称、身份或角色设定）？',
        },
        {
          title: '常用技术栈与背景',
          body: '日常使用的语言、框架、工具链或正在做的项目类型。',
        },
        {
          title: '沟通偏好',
          body: '偏好直接给结论、分步讲原理，还是轻松边聊边写？',
        },
      ],
      footer: '用自己的话写就好，Markdown 格式不限。',
    },
  },
  ja: {
    character: {
      items: [
        {
          title: '性格と雰囲気',
          body: 'このキャラクターらしさはどんなところ？',
        },
        {
          title: '呼び方と一人称',
          body: '自分のことや {{user}} をどう呼びますか？',
        },
        {
          title: '話し方と距離感',
          body: 'よく使う表現や、避けたい話題は？',
        },
        {
          title: 'セリフを2〜3つ',
          body: 'あいさつや、ミスに気づいたときの一言を書いてみましょう。',
        },
      ],
      footer:
        'Markdown で口調や視点を指定できます。コード、技術文書、コミットメッセージには、既定で業務向けの文体を使うようモデルに伝えます。',
    },
    user: {
      items: [
        {
          title: '呼び方と立場',
          body: 'キャラクターに呼んでほしい名前や、あなたの役割・スタンス。',
        },
        {
          title: '普段の技術スタック・背景',
          body: 'よく使う言語・フレームワーク・ツールや取り組んでいる分野。',
        },
        {
          title: 'コミュニケーションの好み',
          body: '結論ファースト、段階的な解説、気軽に相談しながら進めるなど。',
        },
      ],
      footer: 'Markdown で自由に、自分の言葉で書けます。',
    },
  },
};

const REFLECTION_COPY_PROMPT_BY_LANG = {
  en: 'Based on our conversation just now, write any moments or agreements worth remembering into your first-person diary; if you have new long-term impressions, update your core impressions or my shared facts too.',
  'zh-CN':
    '请结合我们刚才的对话，用你的第一人称口吻把值得记住的瞬间或约定写进你的日记本；如果有新的长期认识，也顺手更新一下核心印象或我的基础事实。',
  ja: '今の会話をもとに、覚えておきたい瞬間や約束をあなたの一人称日記に書き留めてください。新しい長期的な印象があれば、コア印象や私の基本情報もあわせて更新してね。',
};

const UI_I18N = {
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
    'common.copy': 'Copy',
    'common.copied': 'Copied',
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

    // Language selector
    'lang.toggleTitle': 'Switch interface language',
    'lang.toggleAria': 'Switch interface language',

    // Navigation & Tabs
    'nav.ariaLabel': 'Soul Studio Navigation',
    'tab.stage': 'Stage',
    'tab.library': 'Cards',
    'tab.market': 'Market',
    'tab.journal': 'Journal',
    'tab.settings': 'Settings',

    // Zero-state welcome
    'zero.title': "Set up a character",
    'zero.desc': "Add a card from Soul Market or create one. Your selection takes effect on the next message.",
    'zero.exploreMarket': "Open Soul Market",
    'zero.createFirst': "+ Create a card",
    'zero.libCharDesc': "Create a character card or add one from Soul Market.",
    'zero.libUserDesc': "Create a user card to set a name, background and preferences.",

    // Header & Hero Console
    'header.pausedTitle': 'Paused ({pair})',
    'header.pausedPill': 'Paused',
    'header.sublinePaused': 'Paused (OOC); next message returns to vanilla',
    'header.sublineVanilla': 'Select a card below to get started.',
    'header.sublineConv': 'Chat {id}',
    'header.previewTooltipDefault': "Preview the prompt and token estimate",
    'header.previewTooltip': "Estimated prompt size ~{tokens} tokens ({chars} characters · {budget})",
    'header.pauseTooltip': 'Temporarily pause or resume persona for this chat',
    'header.reanchorTooltip': "Reload the full prompt on the next message",
    'header.btnPause': 'Pause',
    'header.btnResume': 'Resume',
    'header.btnReanchor': 'Re-anchor',
    'header.syncFailedTitle': 'Sync Failed',
    'header.disconnectedPill': 'Offline',
    'header.syncFailedBanner': 'Sync failed: {msg}',
    'header.syncFailedFallback': 'Failed to sync current conversation state',
    'header.bootFailed': 'UI initialization failed',
    'header.deliveryDefault': 'Vanilla · Zero Inject',

    // API errors
    'error.requestTimeout': 'Request timed out; please retry',
    'error.requestFailed': 'Request failed ({status})',
    'error.chatChanged': 'The chat or project changed. Check the current selection and try again.',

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
    'scope.globalCaption': "Default cards for all workspaces. Subagents are excluded by default.",
    'scope.clearDraft': 'Clear Draft',
    'scopeLabel.workspace': 'Project default',
    'scopeLabel.conversation': 'This chat',

    // Stage Tab
    'stage.favoritesTitle': 'Quick-Switch Dock',
    'stage.favoriteAddBtn': 'Save Current Combo',
    'stage.favoriteAddShort': 'Save',
    'stage.favoriteInputPlaceholder': 'Name this preset (e.g., Coding Partner)',
    'stage.favoriteConfirmBtn': 'Save',
    'stage.favoritesEmpty': "Select cards and click + to save the combination.",
    'stage.favoritesCount': '{count} / {max}',
    'stage.favApplyTitle': 'Apply preset: {label}',
    'stage.favRemoveAria': 'Remove favorite {label}',
    'stage.favRemoveTitle': 'Remove favorite',
    'stage.scopeTitle': 'Effective Scope',
    'stage.scopeGroupAria': 'Binding Scope',
    'stage.tileInheritSub': 'Inherits: {parent}',
    'stage.tileNoCharSub': 'No character persona active',
    'stage.tileNoUserSub': 'No user profile attached',
    'stage.tileDefaultTagline': 'Free-form Markdown persona card',
    'stage.inheritShort': 'Inherit',
    'stage.vanillaShort': 'Vanilla',
    'stage.noneShort': 'None',
    'stage.galleryEmptyChar': 'No character cards yet',
    'stage.galleryEmptyUser': 'No user cards yet',
    'stage.createCardLink': '+ Create',
    'stage.scopeConvTooltip': 'Conversation ID: {id}',
    'stage.scopeWsTooltip': 'Project: {path}',

    // Pair Relationship Notes
    'pair.title': 'Character × User Relationship Notes',
    'pair.needBoth': 'Select both cards',
    'pair.written': 'Notes added',
    'pair.blank': 'Empty',
    'pair.emptyHint': 'Activate both a Character Card and a User Card to write custom nicknames, backstory, and shared dynamics for this pair.',
    'pair.placeholder': 'Free-form Markdown: e.g., mutual nicknames, projects built together, unique dynamics…',
    'pair.saveBtn': 'Save Relationship Notes',
    'note.conflict': 'The saved text changed. Compare it below and edit your draft above before choosing which version to keep.',
    'note.empty': '(No saved text)',
    'note.discard': 'Discard draft',
    'note.replace': 'Replace saved text',
    'pair.statusUnsaved': 'Unsaved changes',
    'pair.previousDraft': 'These notes belong to {pair}. Save or discard them to show the active pair.',
    'pair.statusSaved': 'Saved',
    'pair.statusNotCreated': 'No relationship notes yet',

    // Cards & Editor Tab
    'card.characterKind': 'Character Card',
    'card.userKind': 'User Card',
    'card.marketBadge': 'Market',
    'library.kindGroupAria': 'Card Type',
    'library.newBtn': '+ New',
    'library.searchPlaceholder': 'Filter cards by name, tagline, or tags…',
    'library.emptySearch': 'No matching cards found.',
    'library.emptyList': 'No cards of this type yet. Click "+ New" to create one.',
    'editor.backToList': 'Cards',
    'editor.historyBtn': 'History',
    'editor.historyTitle': 'Backup History & Rollback',
    'editor.shareBtn': 'Share',
    'editor.shareTitle': 'Export Markdown or Market Submission Bundle',
    'editor.newCardId': 'New (ID generated on save)',
    'editor.unsavedTitle': 'Unsaved changes',
    'editor.rawToggle': 'Raw .md',
    'editor.rawToggleTitle': 'Toggle raw .md file view',
    'editor.clone': 'Clone',
    'editor.deleteConfirm': 'Permanently delete "{name}" and clean up its bindings?',
    'editor.unsavedConfirm': 'You have unsaved changes on this card. Save before leaving?',
    'editor.saveAndContinue': 'Save & Continue',
    'editor.fileChanged': 'This card changed on disk. Your draft is still here. Compare the saved text before replacing it.',
    'editor.fileRemoved': 'The original card is gone. Save this draft as a copy to give it a new ID.',
    'editor.viewOnDisk': 'View the version on disk',
    'editor.saveCopy': 'Save as copy',
    'editor.replaceText': 'Back up & replace text',
    'editor.reviewChanges': 'The card changed on disk. Check the latest version.',
    'editor.discardChanges': 'Discard',
    'editor.uploadAvatar': 'Upload Avatar',
    'editor.removeAvatar': 'Remove Avatar',
    'editor.avatarHint': 'Supports PNG / JPG / WebP / script-free SVG (≤ 2MB)',
    'editor.avatarHintNew': 'Save the card first before uploading a local avatar (≤ 2MB)',
    'editor.nameLabel': 'Name',
    'editor.namePlaceholder': 'Character name or your preferred name',
    'editor.bodyLabel': 'Card text in Markdown',
    'editor.taglineLabel': 'Tagline',
    'editor.taglinePlaceholder': 'Briefly capture character vibe or user profile',
    'editor.anchorLabel': 'Light Anchor (optional 1-liner for periodic reinforcement)',
    'editor.anchorPlaceholder': 'How does {{char}} speak to {{user}}?',
    'editor.tagsLabel': 'Tags (comma-separated)',
    'editor.tagsPlaceholder': 'e.g., coding, writing, calm',
    'editor.insertSkeleton': 'Insert Writing Skeleton',
    'editor.rawLabel': 'Full .md source (including YAML Frontmatter; immutable ID is preserved on save)',
    'editor.shortcutHint': 'Supports Ctrl/Cmd + S quick save',
    'editor.saveCard': 'Save Card',
    'editor.metricBody': '{chars} chars · ~{tokens} tok',
    'editor.metricRaw': '{chars} chars',
    'editor.statusDirty': 'Unsaved changes (Ctrl/Cmd + S to save)',
    'editor.statusNew': 'Fill in details and click "Save Card" to create',
    'editor.statusSynced': 'Synced to local .md file',
    'editor.useHere': 'Use in This Chat',
    'editor.useDraft': 'Use on First Message',
    'editor.selectedHere': 'Selected here',
    'editor.cloneSuffix': '{name} (Copy)',

    // Backup History Modal
    'history.title': 'Backup History',
    'history.loading': 'Loading backup snapshots…',
    'history.empty': 'No previous versions yet. Studio keeps the last 20 Markdown snapshots when you edit, update or restore this card.',
    'history.restoreBtn': 'Restore this version',
    'history.restoring': 'Restoring…',
    'history.restoreHint': 'Restoring backs up the current text first and keeps your current avatar.',
    'history.restoredToast': 'Restored card from backup snapshot',
    'history.loadFailed': 'Failed to load backup history',
    'history.previewLoading': 'Loading snapshot…',

    // Export / Share Modal
    'share.title': 'Export & Market Submission',
    'share.userTitle': 'Export User Card',
    'share.userNote': 'User cards can contain personal details. Review the Markdown before sharing.',
    'share.tabMarkdown': 'Pure Markdown Card',
    'share.tabSubmission': 'agy-soul-cards Submission',
    'share.copyMarkdown': 'Copy Markdown',
    'share.copyMeta': 'Copy meta.json',
    'share.copyCardMd': 'Copy card.md',
    'share.submitGuideLink': 'Open Submission Guide',
    'share.dirHint': 'Place {file} and meta.json inside {dir}/ in your PR to SparkBubble/agy-soul-cards.',
    'share.dirHintAvatar': 'Place {file}, meta.json, and {avatar} inside {dir}/ in your PR to SparkBubble/agy-soul-cards.',
    'share.copiedMd': 'Copied pure Markdown card',
    'share.copiedMeta': 'Copied meta.json submission template',
    'share.loadFailed': 'Failed to build export bundle',

    // Soul Market Tab
    'market.cacheBanner': 'Showing local cache (offline)',
    'market.cacheBannerStale': 'Offline · showing cached catalog',
    'market.searchPlaceholder': 'Search name, author, tags, or vibe…',
    'market.refreshTitle': 'Refresh catalog',
    'market.importUrlTitle': 'Import card from GitHub URL',
    'market.allLanguages': 'All Languages',
    'market.sortAria': 'Sort catalog',
    'market.sortRecommended': 'Recommended',
    'market.sortLikes': 'Most Liked',
    'market.sortNewest': 'Newest',
    'market.sortLightweight': 'Lightweight',
    'market.catAll': 'All',
    'market.catFeatured': 'Featured',
    'market.catCoding': 'Coding',
    'market.catCreative': 'Creative',
    'market.catAssistant': 'Assistant',
    'market.officialBadge': 'Official',
    'market.adoptedBadge': 'Adopted',
    'market.updateBadge': 'Update v{version}',
    'market.emptyLangFilter': 'No cards match this language and filter yet.',
    'market.showAllLangsBtn': 'Show All Languages',
    'market.emptyCatalog': 'No cards found in catalog.',
    'market.loadError': 'Unable to reach Soul Market catalog.',
    'market.backToCatalog': 'Market',
    'market.detailLoading': 'Loading card prompt…',
    'market.promptPreview': 'Full Prompt Preview',
    'market.upvoteDiscuss': 'Upvote / Discuss',
    'market.licenseLabel': 'License',
    'market.avatarCreditLabel': 'Avatar Credit',
    'market.inspirationsLabel': 'Inspirations',
    'market.adoptLibrary': 'Adopt to Library',
    'market.adoptAndUse': 'Adopt & Use in This Chat',
    'market.updateNow': 'Update to v{version} (Auto Backup)',
    'market.adopting': 'Adopting…',
    'market.updating': 'Updating…',
    'market.adoptedToast': 'Adopted "{name}" into your card library',
    'market.adoptedBoundToast': 'Adopted "{name}" for this chat',
    'market.updatedToast': 'Updated "{name}" to v{version} (previous version backed up)',
    'market.promptCopied': 'Copied card Markdown',
    'market.conflictTitle': 'Local Card Already Exists',
    'market.conflictLocallyModified': 'Your local card "{id}" has been customized since adoption. How would you like to proceed?',
    'market.conflictExisting': 'A local card with ID "{id}" already exists. Choose whether to save a new copy or back up and overwrite it.',
    'market.conflictDifferentSource': 'A local card "{id}" from another source already exists. Choose how to proceed.',
    'market.conflictSaveCopy': 'Save as New Copy ({id})',
    'market.conflictOverwrite': 'Backup Original & Overwrite',
    'market.importTitle': 'Import from GitHub URL',
    'market.importSub': 'Paste a GitHub card folder (/tree/...) or .md URL for safe preflight inspection',
    'market.importUrlPlaceholder': 'https://github.com/owner/repo/tree/main/cards/characters/...',
    'market.preflightBtn': 'Preflight',
    'market.preflighting': 'Checking…',
    'market.previewChanged': 'The card has changed. Review a fresh preview before saving.',
    'market.importToLib': 'Import to Library',
    'market.importAndUse': 'Import & Use Here',
    'market.importing': 'Importing…',
    'market.importUrlRequired': 'Please paste a GitHub HTTPS URL first',
    'market.securityBlockedTitle': 'Import Blocked by Security Scan',
    'market.securityWarnTitle': 'Security Advisory',
    'market.importConflictHint': 'Note: a local card with ID "{id}" already exists; you will be asked to copy or overwrite on import.',
    'market.importedToast': 'Imported "{name}" into your library',
    'market.importedBoundToast': 'Imported "{name}" for this chat',
    'market.communityTitle': 'Share a character card',
    'market.communityDesc': 'Get the template from Cards → Share, then open a pull request on GitHub.',
    'market.communityCta': 'Submission Guide',

    // Journal Tab
    'journal.pendingDotAria': "Memory review reminder",
    'journal.reflectionTitle': "Memory review reminder",
    'journal.reflectionDesc': "Add a diary entry or request a review in chat.",
    'journal.copyReflectionBtn': 'Copy Reflection Prompt',
    'journal.dismissReflectionBtn': 'Later',
    'journal.contextTitle': "Selected cards",
    'journal.followActive': 'Follow Active Chat',
    'pair.legacyHint': 'An older note has no confirmed owner. Open Journal to find the original file.',
    'memory.local': "Default user",
    'journal.appendChanged': "The note changed. Review the latest text below before adding your draft.",
    'memory.accessDismiss': "Dismiss",
    'memory.accessReview': "Command approval",
    'memory.accessHint': "A memory command could not access Soul Studio data.",
    'memory.accessTitle': "Memory access failed",
    'settings.memoryAccessHint': "In Turbo, Gemini can run both scripts directly. Turbo disables the sandbox for all terminal commands. In other modes, you can allow each script separately in Antigravity.",
    'settings.cliCard': "Cards · edit, restore and switch",
    'settings.cliMemory': "Memory · read, write, migrate and delete",
    'settings.cliCheck': "If Antigravity has a saved prefix for a script, Gemini requests it outside the sandbox. Otherwise Gemini checks access first and asks for your consent if blocked. Antigravity may still prompt.",
    'settings.cliScope': "Always Allow can cover every operation in that script. Check the full script path. Never allow node on its own.",
    'settings.memoryAccess': "Command approval",
    'settings.memoryRecentDays': "Temporary note lifetime (days)",
    'settings.memoryRecentDaysHint': "Expired notes remain available to view.",
    'settings.memoryCheckinCooldownDays': "Repeat follow-up interval (days)",
    'settings.memoryCheckinCooldownDaysHint': "Measured from the last recorded mention of the topic.",
    'settings.memoryCheckinDelayHours': "First follow-up delay (hours)",
    'settings.memoryCheckinDelayHoursHint': "For undated items, counted from when the note was saved.",
    'settings.memoryDetailedJournals': "Diary detail",
    'settings.diaryBrief': "Brief",
    'settings.diaryDetailed': "Detailed",
    'journal.appendLatest': "Add to latest",
    'journal.resumeCore': "Resume draft",
    'journal.emptyCore': "No impressions",
    'journal.manualCore': "My notes",
    'journal.newCore': "+ Add",
    'journal.newShared': "Add fact",
    'journal.resumeShared': "Resume draft",
    'journal.manualShared': "My facts",
    'journal.emptyShared': "No facts yet",
    'memory.handwritten': "Manual entry",
    'memory.updated': "Updated {date}",
    'memory.written': "Written {date}",
    'memory.collapse': "Collapse",
    'memory.migrateTitle': "Earlier memories retained",
    'memory.migrateHint': "The new library starts empty. To migrate these cards’ memories, copy the request and send it in chat. The original files are preserved.",
    'memory.migratePrompt': "Use the soul skill to migrate the earlier memories for the active cards. Keep the originals, skip conflicts and tell me what moved.",
    'memory.copyPrompt': "Copy request",
    'memory.copied': "Migration request copied.",
    'memory.hide': "Dismiss",
    'memory.pause': "Pause memory in this chat",
    'memory.resume': "Resume memory in this chat",
    'memory.paused': "Paused. Earlier messages may remain in the current model context.",
    'memory.history': "History",
    'memory.shortHistory': "History",
    'memory.archiveHint': "Local copies for this identity and workspace. Clearing them leaves Antigravity chat history in place.",
    'memory.archiveOff': "New chats are not being archived. You can still review existing copies.",
    'memory.noWorkspace': "Open a workspace with a character to see saved chats.",
    'memory.terms': "Search saved messages",
    'memory.search': "Search",
    'memory.more': "Continue search",
    'memory.empty': "No matching messages here.",
    'memory.archiveSize': "{count} turns · text {size} · index {index}",
    'memory.queue': "This chat · {pending} waiting · {skipped} skipped",
    'memory.you': "You",
    'memory.answer': "Character",
    'memory.redacted': "Sensitive text removed",
    'memory.read': "Full turn",
    'memory.source': "Source",
    'journal.details': "Details",
    'journal.manualSource': "This diary entry has no linked chat.",
    'journal.noSource': "No source messages are available in this workspace.",
    'memory.sourceMissing': "This turn was not archived or is no longer available.",
    'memory.clear': "Clear local archive",
    'memory.deleteTurn': "Delete this local copy and memories that cite it?",
    'memory.clearConfirm': "Delete this identity’s local archive and linked memories in this workspace? Manual notes and earlier files will stay.",
    'memory.deleteRecord': "Delete just this memory? The original chat copy stays searchable.",
    'memory.deleteFact': "Delete this fact for all characters using this user card?",
    'memory.saved': "Memory updated",
    'memory.stale': "This item changed. Review the latest copy before trying again.",
    'memory.edit': "Edit memory",
    'memory.preference': "Preference",
    'memory.habit': "Habit",
    'memory.detail': "Personal detail",
    'memory.impression': "Personal impression",
    'memory.bond': "Relationship change",
    'memory.fact': "Fact",
    'memory.shared': "Shared across characters",
    'memory.agreement': "Agreement",
    'memory.progress': "Progress",
    'memory.followup': "Follow-up",
    'memory.journal': "Diary",
    'memory.milestone': "Milestone",
    'memory.relationship': "Across workspaces",
    'memory.project': "This workspace",
    'memory.story': "Fiction",
    'memory.dismissed': "Muted",
    'memory.closed': "Concluded",
    'memory.expired': "Expired",
    'memory.dismiss': "Don’t bring up",
    'memory.close': "Mark done",
    'memory.restore': "Reactivate",
    'memory.date': "Event on {date}",
    'memory.after': "After {date}",
    'memory.until': "Until {date}",
    'settings.archiveTitle': "Save local chat copies",
    'settings.archiveDesc': "Visible messages are saved locally as plain text. The model can retrieve excerpts. Copies remain after Antigravity chats are deleted. Manage them in Journal → History.",
    'memory.stats': "{records} notes · {count} diary entries",
    'memory.statsOne': "{records} notes · 1 diary entry",
    'memory.returnHistory': "Back to all chats",
    'journal.legacyTitle': 'Review older files that may belong to this pair',
    'journal.legacyHint': 'Several pairs could share this filename. The originals are untouched and excluded from prompts. Check each entry before copying it into the right pair.',
    'journal.copyDataDir': 'Copy data folder path',
    'journal.switchConfirm': 'Switching will discard unsaved memory edits. Keep editing or discard and switch?',
    'journal.selectCharAria': 'Select Character Card',
    'journal.selectUserAria': 'Select User Card',
    'journal.noCharOption': '(No character selected)',
    'journal.noUserOption': "Default user (no user card)",
    'journal.loadingStats': "Loading memory…",
    'journal.statsDisabled': "Memory is off. Existing entries can still be edited.",
    'journal.statsSummary': 'Shared {shared} chars · Core {core} chars · Diary {count} ({pinned} pinned)',
    'journal.statsSelectHint': 'Select a character or user card to view memory archives',
    'journal.subviewAria': "Memory views",
    'journal.subviewJournal': "Diary",
    'journal.subviewCore': "Impressions",
    'journal.subviewShared': "Facts",
    'journal.shortDiary': "Diary",
    'journal.shortCore': "Impressions",
    'journal.shortShared': "Facts",
    'journal.draftHint': 'This draft stays in this pane until you save it. Closing the pane will discard it.',
    'journal.emptyPairJournal': "Select a character to view the diary. A user card is optional.",
    'journal.countLabel': '{count} entries',
    'journal.countOne': '1 entry',
    'journal.countPinnedSuffix': ' · {pinned} pinned',
    'journal.newEntryBtn': '+ Write Entry',
    'journal.collapseDraft': 'Collapse',
    'journal.resumeDraft': 'Resume draft',
    'journal.discardDraft': 'Discard this unsaved diary entry?',
    'journal.keepDraft': 'Keep editing',
    'journal.addHint': "Write in the character’s first person.",
    'journal.addPlaceholder': "Enter the diary entry",
    'journal.dateLabel': 'Date',
    'journal.tagsShort': 'Tags',
    'journal.tagsCsvPlaceholder': 'Comma-separated',
    'journal.tagsPlaceholder': 'e.g., design, pact',
    'journal.pinPriorityLabel': 'Pin (prioritized on every full injection)',
    'journal.saveEntryBtn': 'Save Entry',
    'journal.filterAll': 'All ({count})',
    'journal.filterPinned': 'Pinned ({count})',
    'journal.emptyEntries': "Entries written by the character or added manually appear here.",
    'journal.emptyFiltered': 'No diary entries match the current filter.',
    'journal.editTitle': 'Edit Entry · {id}',
    'journal.entryConflict': 'This entry changed or was deleted elsewhere. You can save your draft as a new entry.',
    'journal.saveNewEntry': 'Save as new entry',
    'journal.entryChanged': 'This entry changed or was deleted. Review the updated list.',
    'journal.finishEdit': 'Save or cancel this edit before changing another entry.',
    'journal.pinShort': 'Pin',
    'journal.unpin': 'Unpin',
    'journal.pinTitle': 'Pin this entry',
    'journal.deleteEntryConfirm': 'Delete this diary entry?',
    'journal.emptyPairCore': "Select a character to view impressions.",
    'journal.coreDefaultLabel': 'Core impressions of the user (recommended ≤ 1000 chars)',
    'journal.corePairLabel': "What {char} remembers about {user}",
    'journal.corePlaceholder': "Preferences and agreements for this character and user",
    'journal.coreStatusClean': "Only for this character and user",
    'journal.saveCoreBtn': "Save",
    'journal.emptyUserShared': "Select a user card to view facts shared across characters.",
    'journal.sharedDefaultLabel': 'Cross-character shared facts (recommended ≤ 800 chars)',
    'journal.sharedUserLabel': "Shared facts for {user}",
    'journal.sharedPlaceholder': "Background or preferences shared with every character using this card",
    'journal.sharedStatusClean': 'Shared across all characters for this user',
    'journal.saveSharedBtn': 'Save Basic Facts',
    'journal.loadFailed': "Could not load memory.",
    'journal.pickCharPlaceholder': 'Select Character',
    'journal.pickUserPlaceholder': 'Select User',
    'journal.statsCompact': 'Facts {shared} chars · Core {core} chars · Diary {count}',
    'journal.emptyHeroTitle': "Select a character",
    'journal.emptyHeroSharedTitle': "Select a user card",
    'journal.emptyPickCharHint': "Characters",
    'journal.emptyPickUserHint': "User cards",
    'journal.emptyNeedUserHint': "A user card is optional.",
    'journal.createUserBtn': '+ Create User Card',
    'journal.writeFirstBtn': '+ Write First Entry',
    'journal.emptyEntriesTitle': "No diary entries",

    // Settings Tab
    'settings.groupAppearance': 'Appearance & Surface',
    'settings.groupInjection': "Chat and prompts",
    'settings.groupMemory': "Memory",
    'settings.groupStorage': 'Storage & Updates',
    'settings.languageTitle': 'Interface Language',
    'settings.languageDesc': "Applies to Studio, the Market filter, the composer pill and chat badges.",
    'settings.themeTitle': 'Panel Theme',
    'settings.themeDesc': 'Only affects Soul Studio. Transparent backgrounds use a solid color for readability.',
    'settings.themeHost': 'Follow host',
    'settings.themeDark': 'Dark',
    'settings.themeLight': 'Light',
    'settings.badgeStyleTitle': 'Chat Badge Style',
    'settings.badgeStyleDesc': "Display style for injected messages in chat.",
    'settings.badgeInline': 'Inline Badge',
    'settings.badgeNative': 'Native Collapsible',
    'settings.pillTitle': 'Composer Status Bar Pill',
    'settings.pillDesc': "Show and switch cards in the chat input area.",
    'settings.pillStandby': 'Standby (CDP not detected)',
    'settings.pillActivePort': 'Attached (port {port})',
    'settings.pillActive': 'Attached',
    'settings.pillConnectedWindows': 'Connected to {count} host window(s)',
    'settings.pillDisabled': 'Disabled',
    'settings.pillError': 'Error',
    'settings.pillErrorDetail': 'CDP connection error; click Reconnect to retry',
    'settings.pillConnecting': 'Connecting…',
    'settings.pillReconnect': 'Reconnect',
    'settings.reinjectCompactTitle': "Reload after compaction",
    'settings.reinjectCompactDesc': "Reload the full prompt when the conversation context is compressed.",
    'settings.periodicAnchorTitle': "Persona reminder interval (turns)",
    'settings.periodicAnchorDesc': "Add a short reminder of the active cards to the model context. Set to 0 to disable.",
    'settings.temporalTitle': "Local time and chat intervals",
    'settings.temporalDesc': "Include local time and the elapsed time after longer gaps. A gap of two hours across midnight also qualifies.",
    'settings.reunionThreshold': "Chat interval (minutes)",
    'settings.subagentsTitle': "Apply global cards to subagents",
    'settings.subagentsDesc': "Subagents do not inherit global cards by default.",
    'settings.dataDirTitle': "Data folder",
    'settings.dataDirDesc': "Stores cards, avatars, relationship notes, memory and settings. Uninstalling the plugin preserves these files.",
    'settings.copyPath': 'Copy Path',
    'settings.memoryEnabledTitle': "Enable memory",
    'settings.memoryEnabledDesc': "Characters can recall past events, follow up on plans and update memories in chat.",
    'settings.memoryMaxChars': "Memory context limit (characters)",
    'settings.memoryMaxCharsHint': "Excludes character cards, user cards and relationship notes.",
    'settings.memoryRecentCount': "Recent diary entries per type",
    'settings.memoryRecentCountHint': "Automatic and handwritten entries are counted separately. Both share the memory limit.",
    'settings.reflectionTurns': "Review reminder (turns, 0 to disable)",

    // Preview Modal & Visual Soul Volume Meter
    'preview.title': "Prompt preview",
    'preview.closeAria': 'Close Preview',
    'preview.volumeTitle': 'Token Breakdown',
    'preview.segProtocol': 'Protocol',
    'preview.segCharacter': 'Character',
    'preview.segUser': 'User',
    'preview.segPair': 'Pair Notes',
    'preview.segMemory': "Memory",
    'preview.volumeEmpty': '0 tokens — Vanilla mode injects nothing.',
    'preview.kvSteady': 'KV-Cache Steady',
    'preview.kvPending': 'Injects Next Turn',
    'preview.kvIdle': 'Zero Inject',
    'preview.badgeLabel': 'Chat Badge Preview (metadata.user_markdown)',
    'preview.promptLabel': 'Injected System Prompt (systemMessage)',
    'preview.emptyPrompt': 'Currently in Vanilla or Paused state; no system prompt will be injected.',
    'preview.copyBtn': 'Copy Full Prompt',
    'preview.compiling': 'Compiling live preview…',
    'preview.metrics': '{chars} chars · ~{tokens} tokens ({budget})',
    'preview.failed': 'Preview failed',

    // Toasts
    'toast.draftCleared': 'Cleared new-chat draft; reverted to inherited default',
    'toast.draftFavApplied': 'Applied favorite preset to new-chat draft',
    'toast.paused': 'Persona paused for this chat (OOC)',
    'toast.resumed': "Persona resumed.",
    'toast.reanchored': "The full prompt will reload on the next message.",
    'toast.pairSaved': 'Relationship notes saved',
    'toast.cardNameRequired': 'Please enter a card name',
    'toast.cardSaved': 'Card saved',
    'toast.cardCreated': 'Saved to Cards',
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
    'toast.previewCopied': "Prompt copied.",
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

    // Compat & Updater
    'compat.badgeDegraded':
      'Detected {version} host metadata issue (affects macOS 2.36.0 and all platforms on 2.37.0–2.40.1); automatically degraded to Native Collapsible so persona injection succeeds (inline badge auto-enables on Antigravity 2.41.1+ or Linux 2.36.x).',
    'compat.badgeInlineAdvisory':
      'Compatibility note: Inline Badge attaches metadata.user_markdown, which triggers a host ScrubInternalFields panic on Antigravity 2.37.0–2.40.1 and macOS 2.36.0 (fixed in Antigravity 2.41.1+ / CLI 1.5.29+). Affected hosts are shielded automatically; switch back to Native Collapsible if injection is dropped.',
    'compat.currentHost': 'current Antigravity version',
    'feedback.savedToOverridden': 'Saved to {scope} (current chat is overridden by a narrower scope)',
    'feedback.revertedInherit': 'Reverted to inherit parent',
    'feedback.clearedChar': 'Switched to vanilla (no character)',
    'feedback.clearedUser': 'Cleared user card',
    'feedback.selectedCard': 'Selected "{name}"',
    'feedback.suffixPendingInject': ' · injects on next message',
    'feedback.suffixPendingClear': ' · returns to vanilla on next message',
    'feedback.suffixPendingReinject': ' · re-injects on next message',
    'feedback.suffixVerified': ' · verified in this chat',
    'feedback.suffixDraft': ' · applies on new chat message #1',
    'update.title': 'Plugin Version & Updates',
    'update.bannerTitle': 'Update available v{current} → v{latest}',
    'update.bannerTitleSingle': 'Update available v{latest}',
    'update.versionsSpan': '{count} versions',
    'update.breakingBadge': 'Breaking',
    'update.showSkipped': 'Show {count} skipped versions',
    'update.fallbackSummary': "An update is available. See the release notes for details.",
    'update.bannerUpdateNow': 'Update now',
    'update.bannerUpdating': 'Updating…',
    'update.bannerViewRelease': 'View Release',
    'update.bannerLater': 'Later',
    'update.bannerDismiss': 'Dismiss this version',
    'update.bannerReleaseNotes': 'Release Notes',
    'update.clearDismiss': 'Show Dismissed Alert',
    'update.dismissedToast': 'Dismissed alerts for v{version}',
    'update.dismissClearedToast': 'Update alerts re-enabled',
    'update.devRepoHint': 'Running from a Git checkout — pull updates manually with git pull.',
    'update.detailApplyingVer': 'Downloading and applying v{latest}…',
    'update.detailApplying': 'Applying update…',
    'update.detailChecking': 'Checking GitHub for the latest release…',
    'update.detailDefault': "Check GitHub for updates",
    'update.detailAvailableAuto': 'Click to auto-update (never touches your cards or memory data)',
    'update.detailAvailable': 'New version v{latest} available · {suffix}',
    'update.detailManualFallback': 'Auto-update is unavailable for this installation mode',
    'update.detailOffline': 'Unable to reach GitHub; please retry later',
    'update.detailRateLimited': 'GitHub API rate-limited; please retry later',
    'update.detailUpToDate': 'Already up to date (v{current}){modeHint}',
    'update.detailCurrentMode': 'Current version v{current} · {reason}',
    'update.btnCheck': 'Check Updates',
    'update.btnChecking': 'Checking…',
    'update.btnApplyVer': 'Update to v{latest}',
    'update.btnApply': 'Update Now',
    'update.btnApplying': 'Updating…',
    'update.toastAvailableAuto': 'New version v{latest} available — click Update now to apply',
    'update.toastAvailableManual': 'New version v{latest} available',
    'update.toastOffline': 'Unable to reach GitHub to check updates',
    'update.toastRateLimited': 'GitHub API rate-limited; please try again later',
    'update.toastUpToDate': 'Already up to date (v{current})',
    'update.toastCheckFailed': 'Update check failed',
    'update.toastRestarting': 'Updated to v{version}; restarting Soul Studio…',
    'update.toastUpdatedReload': 'Updated to v{version}; reload plugin to apply',
    'update.toastReloadWhenReady':
      'Soul Studio updated in the background — UI will refresh automatically once you save or discard your draft.',
    'update.toastAlreadyLatest': 'Already on the latest version',
    'update.toastApplyFailed': 'Auto-update failed',
  },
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
    'common.copy': '复制',
    'common.copied': '已复制',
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

    // Language selector
    'lang.toggleTitle': '切换界面语言',
    'lang.toggleAria': '切换界面语言',

    // Navigation & Tabs
    'nav.ariaLabel': 'Soul Studio 导航',
    'tab.stage': '装配',
    'tab.library': '卡片',
    'tab.market': '集市',
    'tab.journal': '记忆',
    'tab.settings': '设置',

    // Zero-state welcome
    'zero.title': "添加角色卡",
    'zero.desc': "可从集市添加角色卡或自行创建。选中的卡片将在下一条消息生效。",
    'zero.exploreMarket': "打开集市",
    'zero.createFirst': "+ 新建卡片",
    'zero.libCharDesc': "暂无角色卡。可新建卡片或从集市添加。",
    'zero.libUserDesc': "暂无用户卡。可创建用户卡，设置称呼、背景和偏好。",

    // Header & Hero Console
    'header.pausedTitle': '已暂停（{pair}）',
    'header.pausedPill': '已暂停',
    'header.sublinePaused': '暂停中（OOC），下条消息将回归原版',
    'header.sublineVanilla': '在下方选一张卡开始使用。',
    'header.sublineConv': '会话 {id}',
    'header.previewTooltipDefault': "查看提示词和预估用量",
    'header.previewTooltip': "提示词约 {tokens} tokens（{chars} 字符 · {budget}）",
    'header.pauseTooltip': '临时暂停或恢复当前会话扮演',
    'header.reanchorTooltip': "在下一条消息重新载入完整提示词",
    'header.btnPause': '暂停',
    'header.btnResume': '恢复',
    'header.btnReanchor': '巩固灵魂',
    'header.syncFailedTitle': '同步失败',
    'header.disconnectedPill': '未连接',
    'header.syncFailedBanner': '同步失败：{msg}',
    'header.syncFailedFallback': '同步当前会话状态失败',
    'header.bootFailed': '界面初始化失败',
    'header.deliveryDefault': '原版 · 零注入',

    // API errors
    'error.requestTimeout': '请求超时，请点击重试',
    'error.requestFailed': '请求失败 ({status})',
    'error.chatChanged': '对话或项目已切换，请确认当前选择后再试。',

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
    'scope.globalCaption': "所有工作区的默认卡片。默认不应用于子代理。",
    'scope.clearDraft': '清除预选',
    'scopeLabel.workspace': '项目默认',
    'scopeLabel.conversation': '本对话',

    // Stage Tab
    'stage.favoritesTitle': '快捷切换坞',
    'stage.favoriteAddBtn': '收藏当前搭配',
    'stage.favoriteAddShort': '收藏',
    'stage.favoriteInputPlaceholder': '给这组搭配起个名字（如：写代码搭档）',
    'stage.favoriteConfirmBtn': '收藏',
    'stage.favoritesEmpty': "选好卡片后，点击「+」保存为常用搭配。",
    'stage.favoritesCount': '{count} / {max}',
    'stage.favApplyTitle': '应用搭配：{label}',
    'stage.favRemoveAria': '移除收藏 {label}',
    'stage.favRemoveTitle': '移除收藏',
    'stage.scopeTitle': '生效范围',
    'stage.scopeGroupAria': '绑定作用域',
    'stage.tileInheritSub': '当前继承：{parent}',
    'stage.tileNoCharSub': '不使用模型人格扮演',
    'stage.tileNoUserSub': '不附带用户画像',
    'stage.tileDefaultTagline': '纯自由 Markdown 人格卡',
    'stage.inheritShort': '继承上级',
    'stage.vanillaShort': '无卡原版',
    'stage.noneShort': '无卡',
    'stage.galleryEmptyChar': '暂无模型人格卡',
    'stage.galleryEmptyUser': '暂无用户人格卡',
    'stage.createCardLink': '+ 去创建',
    'stage.scopeConvTooltip': '当前对话 ID：{id}',
    'stage.scopeWsTooltip': '项目路径：{path}',

    // Pair Relationship Notes
    'pair.title': '角色 × 用户关系备注',
    'pair.needBoth': '需选双卡',
    'pair.written': '已写备注',
    'pair.blank': '空白',
    'pair.emptyHint': '同时生效「模型人格卡」与「用户人格卡」后，即可为这对组合撰写专属称呼、认识背景与相处默契。',
    'pair.placeholder': '纯自由 Markdown：例如彼此的专属称呼、一起做过的项目、独特相处约定……',
    'pair.saveBtn': '保存关系备注',
    'note.conflict': '其他地方修改了这段文字。下方是最新版本，你可以先在上方合并改动，再决定保留哪一份。',
    'note.empty': '（目前没有已保存的文字）',
    'note.discard': '放弃草稿',
    'note.replace': '用草稿覆盖',
    'pair.statusUnsaved': '有未保存更改',
    'pair.previousDraft': '这份备注属于 {pair}。保存或放弃后将显示当前组合。',
    'pair.statusSaved': '已保存',
    'pair.statusNotCreated': '尚未创建关系备注',

    // Cards & Editor Tab
    'card.characterKind': '模型人格卡',
    'card.userKind': '用户人格卡',
    'card.marketBadge': '集市',
    'library.kindGroupAria': '卡片类型',
    'library.newBtn': '+ 新建',
    'library.searchPlaceholder': '按名称、标语或标签筛选卡片…',
    'library.emptySearch': '没有匹配的卡片。',
    'library.emptyList': '还没有此类卡片，点击「+ 新建」开始创作。',
    'editor.backToList': '卡片列表',
    'editor.historyBtn': '历史',
    'editor.historyTitle': '历史备份快照与一键回滚',
    'editor.shareBtn': '分享',
    'editor.shareTitle': '导出纯 Markdown 或生成集市投稿模板',
    'editor.newCardId': '新建（保存自动生成 ID）',
    'editor.unsavedTitle': '有未保存更改',
    'editor.rawToggle': '源码 .md',
    'editor.rawToggleTitle': '切换原始 .md 文件视图',
    'editor.clone': '克隆',
    'editor.deleteConfirm': '确认永久删除「{name}」并清理相关绑定？',
    'editor.unsavedConfirm': '当前卡片有未保存的改动，是否先保存再离开？',
    'editor.saveAndContinue': '保存并继续',
    'editor.fileChanged': '这张卡在其他地方改过了。草稿已保留，覆盖前可以先对照磁盘上的内容。',
    'editor.fileRemoved': '原卡已被移除。可以把这份草稿另存为副本，使用新的 ID。',
    'editor.viewOnDisk': '查看磁盘上的版本',
    'editor.saveCopy': '另存副本',
    'editor.replaceText': '备份并覆盖文本',
    'editor.reviewChanges': '卡片已在其他地方改动，请核对最新版本。',
    'editor.discardChanges': '放弃改动',
    'editor.uploadAvatar': '上传头像',
    'editor.removeAvatar': '移除头像',
    'editor.avatarHint': '支持 PNG / JPG / WebP / 无脚本 SVG（≤ 2MB）',
    'editor.avatarHintNew': '请先保存卡片，再上传本地头像（≤ 2MB）',
    'editor.nameLabel': '名称',
    'editor.namePlaceholder': '填写角色名或你希望使用的称呼',
    'editor.bodyLabel': '卡片正文（Markdown）',
    'editor.taglineLabel': '一句话标语',
    'editor.taglinePlaceholder': '简短勾勒角色气质或用户特点',
    'editor.anchorLabel': '轻锚点（可选 1 行，周期巩固时优先使用）',
    'editor.anchorPlaceholder': '{{char}} 常用什么口吻和 {{user}} 说话？',
    'editor.tagsLabel': '标签（逗号分隔）',
    'editor.tagsPlaceholder': '例如：编程，写作，冷静',
    'editor.insertSkeleton': '插入写作骨架',
    'editor.rawLabel': '完整 .md 源码（含 YAML Frontmatter；保存时仍保持不可变 id）',
    'editor.shortcutHint': '支持 Ctrl/Cmd + S 快捷保存',
    'editor.saveCard': '保存卡片',
    'editor.metricBody': '{chars} 字 · ~{tokens} tok',
    'editor.metricRaw': '{chars} 字',
    'editor.statusDirty': '有未保存更改（Ctrl/Cmd + S 保存）',
    'editor.statusNew': '填写后点击「保存卡片」创建',
    'editor.statusSynced': '已同步到本地 .md 文件',
    'editor.useHere': '用于本对话',
    'editor.useDraft': '为首条消息预选',
    'editor.selectedHere': '本对话已选用',
    'editor.cloneSuffix': '{name} (副本)',

    // Backup History Modal
    'history.title': '历史备份快照',
    'history.loading': '正在读取备份快照…',
    'history.empty': '还没有旧版本。编辑、更新或恢复这张卡时，面板会保留最近 20 份 Markdown 快照。',
    'history.restoreBtn': '恢复此版本',
    'history.restoring': '正在恢复…',
    'history.restoreHint': '恢复前会自动备份当前文本，头像保持不变。',
    'history.restoredToast': '已从历史快照恢复卡片',
    'history.loadFailed': '读取历史备份失败',
    'history.previewLoading': '正在读取快照正文…',

    // Export / Share Modal
    'share.title': '导出分享与集市投稿',
    'share.userTitle': '导出用户卡',
    'share.userNote': '用户卡可能包含个人信息，分享前请检查 Markdown 里的内容。',
    'share.tabMarkdown': '纯 Markdown 卡片',
    'share.tabSubmission': 'agy-soul-cards 投稿包',
    'share.copyMarkdown': '复制 Markdown',
    'share.copyMeta': '复制 meta.json',
    'share.copyCardMd': '复制 card.md',
    'share.submitGuideLink': '查看集市投稿指南',
    'share.dirHint': '向 SparkBubble/agy-soul-cards 提 PR 时，将 {file} 与 meta.json 放入 {dir}/ 目录即可。',
    'share.dirHintAvatar': '向 SparkBubble/agy-soul-cards 提 PR 时，将 {file}、meta.json 与 {avatar} 放入 {dir}/ 目录即可。',
    'share.copiedMd': '已复制纯 Markdown 卡片',
    'share.copiedMeta': '已复制 meta.json 投稿模板',
    'share.loadFailed': '生成导出包失败',

    // Soul Market Tab
    'market.cacheBanner': '当前展示本地缓存（离线模式）',
    'market.cacheBannerStale': '网络暂不可达 · 当前展示本地缓存',
    'market.searchPlaceholder': '搜索名称、作者、标签或气质…',
    'market.refreshTitle': '刷新集市目录',
    'market.importUrlTitle': '从 GitHub 链接预检导入卡片',
    'market.allLanguages': '全部语言',
    'market.sortAria': '集市排序',
    'market.sortRecommended': '综合推荐',
    'market.sortLikes': '最多点赞',
    'market.sortNewest': '最新收录',
    'market.sortLightweight': '轻盈 Token',
    'market.catAll': '全部',
    'market.catFeatured': '精选推荐',
    'market.catCoding': '编程',
    'market.catCreative': '创意',
    'market.catAssistant': '助手',
    'market.officialBadge': '官方推荐',
    'market.adoptedBadge': '已领养',
    'market.updateBadge': '有新版 v{version}',
    'market.emptyLangFilter': '当前语言与筛选条件下暂无匹配卡片。',
    'market.showAllLangsBtn': '显示全部语言',
    'market.emptyCatalog': '目录中暂无可用卡片。',
    'market.loadError': '暂时无法连接人格集市目录。',
    'market.backToCatalog': '返回集市',
    'market.detailLoading': '正在加载卡片完整正文…',
    'market.promptPreview': '完整 Prompt 原文试读',
    'market.upvoteDiscuss': '去点赞 / 讨论',
    'market.licenseLabel': '协议',
    'market.avatarCreditLabel': '头像署名',
    'market.inspirationsLabel': '灵感来源',
    'market.adoptLibrary': '领养到卡片库',
    'market.adoptAndUse': '领养并立即用于本对话',
    'market.updateNow': '更新至 v{version}（自动备份）',
    'market.adopting': '领养中…',
    'market.updating': '更新中…',
    'market.adoptedToast': '已将「{name}」领养到本地卡片库',
    'market.adoptedBoundToast': '已为本对话选中「{name}」',
    'market.updatedToast': '已将「{name}」更新至 v{version}（旧版已自动备份）',
    'market.promptCopied': '已复制卡片 Markdown 正文',
    'market.conflictTitle': '本地已存在同名卡片',
    'market.conflictLocallyModified': '检测到你对本地卡片「{id}」做过自定义修改，请选择处理方式：',
    'market.conflictExisting': '本地卡片库中已存在 ID 为「{id}」的卡片，请选择另存副本或备份覆盖：',
    'market.conflictDifferentSource': '本地已存在来自其他来源的同名卡片「{id}」，请选择处理方式：',
    'market.conflictSaveCopy': '另存为新副本（{id}）',
    'market.conflictOverwrite': '备份原卡后覆盖更新',
    'market.importTitle': '从 GitHub 链接导入',
    'market.importSub': '粘贴 GitHub 卡片目录 (/tree/...) 或 .md 链接，安全预检后导入',
    'market.importUrlPlaceholder': 'https://github.com/owner/repo/tree/main/cards/characters/...',
    'market.preflightBtn': '安全预检',
    'market.preflighting': '预检中…',
    'market.previewChanged': '卡片内容已更新，请重新预览后再保存。',
    'market.importToLib': '导入到卡片库',
    'market.importAndUse': '导入并立即使用',
    'market.importing': '导入中…',
    'market.importUrlRequired': '请先粘贴一个 GitHub HTTPS 链接',
    'market.securityBlockedTitle': '安全扫描拦截了本次导入',
    'market.securityWarnTitle': '安全提醒',
    'market.importConflictHint': '提示：本地已存在「{id}」，确认导入时可选择另存副本或备份覆盖。',
    'market.importedToast': '已将「{name}」导入到卡片库',
    'market.importedBoundToast': '已导入「{name}」并为本对话选中',
    'market.communityTitle': '分享角色卡',
    'market.communityDesc': '在「卡片 → 分享」中导出模板，再到 GitHub 提交 PR。',
    'market.communityCta': '查看投稿指南',

    // Journal Tab
    'journal.pendingDotAria': "记忆整理提醒",
    'journal.reflectionTitle': "记忆整理提醒",
    'journal.reflectionDesc': "可手动添加日记，或在对话中请求整理记忆。",
    'journal.copyReflectionBtn': '复制整理指令',
    'journal.dismissReflectionBtn': '稍后再说',
    'journal.contextTitle': "当前组合",
    'journal.followActive': '跟随当前对话',
    'pair.legacyHint': '有一份旧备注归属不明。请到「记忆」查看原文件位置。',
    'memory.local': "默认用户",
    'journal.appendChanged': "内容已更新。请核对下方最新内容后再追加。",
    'memory.accessDismiss': "关闭",
    'memory.accessReview': "命令授权",
    'memory.accessHint': "记忆命令未能访问 Soul Studio 数据。",
    'memory.accessTitle': "记忆访问失败",
    'settings.memoryAccessHint': "Turbo 模式下，Gemini 可以直接运行这两个脚本。Turbo 会关闭所有终端命令的沙盒。其他模式下，可在 Antigravity 中按需授权。",
    'settings.cliCard': "卡片 · 编辑、恢复和切换",
    'settings.cliMemory': "记忆 · 读写、迁移和删除",
    'settings.cliCheck': "检测到已保存的脚本前缀时，Gemini 会直接申请在沙盒外运行。未检测到时，Gemini 会先检查访问权限，受限后再征得你的同意。Antigravity 仍可能要求确认。",
    'settings.cliScope': "选择 Always Allow 前，请核对脚本的完整路径。授权可能涵盖该脚本的所有操作，请勿单独放行 node。",
    'settings.memoryAccess': "命令授权",
    'settings.memoryRecentDays': "临时印象有效期（天）",
    'settings.memoryRecentDaysHint': "到期后不再自动载入，仍可查看。",
    'settings.memoryCheckinCooldownDays': "同一事项跟进间隔（天）",
    'settings.memoryCheckinCooldownDaysHint': "从上次跟进记录起算。",
    'settings.memoryCheckinDelayHours': "首次跟进延迟（小时）",
    'settings.memoryCheckinDelayHoursHint': "未指定日期时，从记录时间起算。",
    'settings.memoryDetailedJournals': "日记记录详细程度",
    'settings.diaryBrief': "简略",
    'settings.diaryDetailed': "详细",
    'journal.appendLatest': "追加到最新内容",
    'journal.resumeCore': "继续写印象",
    'journal.emptyCore': "暂无印象",
    'journal.manualCore': "手写印象",
    'journal.newCore': "+ 添加印象",
    'journal.newShared': "补充事实",
    'journal.resumeShared': "继续写事实",
    'journal.manualShared': "手写事实",
    'journal.emptyShared': "暂无事实",
    'memory.handwritten': "手写日记",
    'memory.updated': "更新于 {date}",
    'memory.written': "写于 {date}",
    'memory.collapse': "收起",
    'memory.migrateTitle': "旧版记忆已保留",
    'memory.migrateHint': "新记忆库初始为空。如需迁移当前卡片的旧记忆，请复制迁移请求并在对话中发送。原文件保留。",
    'memory.migratePrompt': "请用 soul 技能把当前卡片的旧记忆迁入新版。保留原件，跳过冲突，告诉我迁移了哪些内容。",
    'memory.copyPrompt': "复制迁移请求",
    'memory.copied': "已复制迁移请求。",
    'memory.hide': "不再提示",
    'memory.pause': "暂停本次对话的记忆",
    'memory.resume': "恢复本次对话的记忆",
    'memory.paused': "记忆已暂停。当前模型上下文里可能仍有早先的信息。",
    'memory.history': "记录",
    'memory.shortHistory': "记录",
    'memory.archiveHint': "这里只显示当前身份在此工作区的本地副本，清理副本不会删除 Antigravity 的聊天记录。",
    'memory.archiveOff': "已停止保存新对话，仍可查看已有副本。",
    'memory.noWorkspace': "请在有工作区的对话中选择角色查看原文。",
    'memory.terms': "搜索已保存的消息",
    'memory.search': "查找",
    'memory.more': "继续查找",
    'memory.empty': "这里还没有匹配的消息。",
    'memory.archiveSize': "{count} 轮 · 正文 {size} · 索引 {index}",
    'memory.queue': "当前会话 · {pending} 轮待保存 · {skipped} 轮已跳过",
    'memory.you': "你",
    'memory.answer': "角色",
    'memory.redacted': "已遮盖部分敏感内容",
    'memory.read': "展开原文",
    'memory.source': "来源",
    'journal.details': "细节",
    'journal.manualSource': "这篇日记没有关联聊天原文。",
    'journal.noSource': "当前工作区没有可查看的关联原文。",
    'memory.sourceMissing': "这一轮没有保存原文，或原文已不可用。",
    'memory.clear': "清空本地原文",
    'memory.deleteTurn': "删除这轮本地原文和引用它的记忆？",
    'memory.clearConfirm': "清空此身份在本工作区的本地原文和相关记忆？手写内容和旧版文件会保留。",
    'memory.deleteRecord': "只删除这条记忆？已保存的对话原文仍可检索。",
    'memory.deleteFact': "删除这条事实？使用此用户卡的所有角色都将受到影响。",
    'memory.saved': "已更新记忆",
    'memory.stale': "内容已有变化，请核对最新记录后重试。",
    'memory.edit': "编辑记忆",
    'memory.preference': "偏好",
    'memory.habit': "习惯",
    'memory.detail': "个人信息",
    'memory.impression': "主观印象",
    'memory.bond': "关系变化",
    'memory.fact': "事实",
    'memory.shared': "跨角色共享",
    'memory.agreement': "约定",
    'memory.progress': "进展",
    'memory.followup': "跟进事项",
    'memory.journal': "角色日记",
    'memory.milestone': "共同经历",
    'memory.relationship': "跨工作区",
    'memory.project': "本工作区",
    'memory.story': "剧情",
    'memory.dismissed': "已静默",
    'memory.closed': "已结束",
    'memory.expired': "已过期",
    'memory.dismiss': "不再提起",
    'memory.close': "已完成",
    'memory.restore': "重新启用",
    'memory.date': "发生于 {date}",
    'memory.after': "{date} 之后",
    'memory.until': "截至 {date}",
    'settings.archiveTitle': "保存对话原文副本",
    'settings.archiveDesc': "可见消息以明文保存在本机，供模型检索。删除 Antigravity 对话后，副本仍会保留。可在「记忆 → 记录」中查看或删除。",
    'memory.stats': "印象 {records} 条 · 日记 {count} 条",
    'memory.statsOne': "印象 {records} 条 · 日记 1 条",
    'memory.returnHistory': "查看全部原文",
    'journal.legacyTitle': '有旧文件需要确认归属',
    'journal.legacyHint': '多组搭档可能共用这个旧文件名。原件保留在数据目录中，不会自动载入。请核对后，只把属于这对搭档的内容复制到对应位置。',
    'journal.copyDataDir': '复制数据目录路径',
    'journal.switchConfirm': '切换会丢弃尚未保存的记忆草稿。要放弃改动并切换吗？',
    'journal.selectCharAria': '选择模型人格卡',
    'journal.selectUserAria': '选择用户人格卡',
    'journal.noCharOption': '（未选角色）',
    'journal.noUserOption': "默认用户（不用用户卡）",
    'journal.loadingStats': "正在读取记忆…",
    'journal.statsDisabled': "记忆已关闭，仍可编辑已有内容。",
    'journal.statsSummary': '基础事实 {shared} 字 · 核心印象 {core} 字 · 日记 {count} 条（置顶 {pinned}）',
    'journal.statsSelectHint': '选择角色或用户查看对应记忆档案',
    'journal.subviewAria': "记忆视图",
    'journal.subviewJournal': "日记",
    'journal.subviewCore': "印象",
    'journal.subviewShared': "事实",
    'journal.shortDiary': "日记",
    'journal.shortCore': "印象",
    'journal.shortShared': "事实",
    'journal.draftHint': '草稿尚未保存，关闭面板会丢失内容。',
    'journal.emptyPairJournal': "选择角色后可查看日记，无需用户卡。",
    'journal.countLabel': '共 {count} 条日记',
    'journal.countOne': '共 1 条日记',
    'journal.countPinnedSuffix': ' · {pinned} 条置顶',
    'journal.newEntryBtn': '+ 写一条日记',
    'journal.collapseDraft': '收起',
    'journal.resumeDraft': '继续写日记',
    'journal.discardDraft': '丢弃这篇还没保存的日记吗？',
    'journal.keepDraft': '继续编辑',
    'journal.addHint': "以角色的第一人称记录。",
    'journal.addPlaceholder': "输入日记内容",
    'journal.dateLabel': '日期',
    'journal.tagsShort': '标签',
    'journal.tagsCsvPlaceholder': '逗号分隔',
    'journal.tagsPlaceholder': '例如：设计, 约定',
    'journal.pinPriorityLabel': '置顶（每次完整注入优先载入）',
    'journal.saveEntryBtn': '保存日记',
    'journal.filterAll': '全部 ({count})',
    'journal.filterPinned': '置顶 ({count})',
    'journal.emptyEntries': "这里显示角色记录和手动添加的日记。",
    'journal.emptyFiltered': '当前筛选条件下没有匹配的日记条目。',
    'journal.editTitle': '编辑日记 · {id}',
    'journal.entryConflict': '这篇日记已在其他地方修改或删除。你的草稿还在，可以另存为新日记。',
    'journal.saveNewEntry': '另存为新日记',
    'journal.entryChanged': '这篇日记已被修改或删除，请在刷新后的列表里确认。',
    'journal.finishEdit': '请先保存或取消正在编辑的日记，再改动其他条目。',
    'journal.pinShort': '置顶',
    'journal.unpin': '取消置顶',
    'journal.pinTitle': '置顶该条目',
    'journal.deleteEntryConfirm': '确认删除这条日记？',
    'journal.emptyPairCore': "选择角色后可查看印象。",
    'journal.coreDefaultLabel': '角色对用户的核心印象（建议 ≤ 1000 字）',
    'journal.corePairLabel': "{char} 对 {user} 的印象",
    'journal.corePlaceholder': "仅当前角色和用户可见的偏好或约定",
    'journal.coreStatusClean': "只对当前角色和用户生效",
    'journal.saveCoreBtn': "保存",
    'journal.emptyUserShared': "选择用户卡后可查看跨角色共享的事实。",
    'journal.sharedDefaultLabel': '跨角色共享基础事实（建议 ≤ 800 字）',
    'journal.sharedUserLabel': "{user} 的共享事实",
    'journal.sharedPlaceholder': "专业背景、常用语言等，使用此卡的所有角色均可查看。",
    'journal.sharedStatusClean': '所有角色共享同一份用户基础事实',
    'journal.saveSharedBtn': '保存基础事实',
    'journal.loadFailed': "记忆加载失败。",
    'journal.pickCharPlaceholder': '选择角色',
    'journal.pickUserPlaceholder': '选择用户',
    'journal.statsCompact': '事实 {shared} 字 · 印象 {core} 字 · 日记 {count} 条',
    'journal.emptyHeroTitle': "选择角色",
    'journal.emptyHeroSharedTitle': "选择用户卡",
    'journal.emptyPickCharHint': "角色卡",
    'journal.emptyPickUserHint': "用户卡",
    'journal.emptyNeedUserHint': "用户卡可选。",
    'journal.createUserBtn': '+ 创建用户卡',
    'journal.writeFirstBtn': '+ 写下第一篇日记',
    'journal.emptyEntriesTitle': "暂无日记",

    // Settings Tab
    'settings.groupAppearance': '外观与界面',
    'settings.groupInjection': "对话与提示词",
    'settings.groupMemory': "记忆",
    'settings.groupStorage': '存储与更新',
    'settings.languageTitle': '界面语言',
    'settings.languageDesc': "适用于面板、集市默认筛选、输入框胶囊和聊天徽章。",
    'settings.themeTitle': '面板配色',
    'settings.themeDesc': '仅影响 Soul Studio 面板。宿主背景透明或半透明时，自动使用实色背景。',
    'settings.themeHost': '跟随宿主',
    'settings.themeDark': '深色',
    'settings.themeLight': '浅色',
    'settings.badgeStyleTitle': '聊天区徽章样式',
    'settings.badgeStyleDesc': "设置聊天中注入提示的显示方式。",
    'settings.badgeInline': '行内轻徽章',
    'settings.badgeNative': '原生折叠块',
    'settings.pillTitle': '对话框状态栏胶囊',
    'settings.pillDesc': "在输入框下方显示和切换当前卡片。",
    'settings.pillStandby': '待机（未检测到 CDP）',
    'settings.pillActivePort': '已挂载（端口 {port}）',
    'settings.pillActive': '已挂载',
    'settings.pillConnectedWindows': '已连接 {count} 个宿主窗口',
    'settings.pillDisabled': '已关闭',
    'settings.pillError': '异常',
    'settings.pillErrorDetail': 'CDP 连接异常，可点击重新连接',
    'settings.pillConnecting': '连接中…',
    'settings.pillReconnect': '重新连接',
    'settings.reinjectCompactTitle': "压缩后重新载入",
    'settings.reinjectCompactDesc': "对话上下文压缩后，重新载入完整提示词。",
    'settings.periodicAnchorTitle': "角色设定提醒间隔（轮）",
    'settings.periodicAnchorDesc': "按间隔向模型补充一行当前卡片的简要设定。设为 0 关闭。",
    'settings.temporalTitle': "本地时间与对话间隔",
    'settings.temporalDesc': "向模型提供本地时间。间隔达到设定值或跨日满两小时时，附上对话间隔。",
    'settings.reunionThreshold': "对话间隔（分钟）",
    'settings.subagentsTitle': "对子代理应用全局卡片",
    'settings.subagentsDesc': "默认关闭。开启后，子代理也会使用全局默认卡片。",
    'settings.dataDirTitle': "数据目录",
    'settings.dataDirDesc': "存放卡片、头像、关系备注、记忆和设置。卸载插件会保留这些文件。",
    'settings.copyPath': '复制路径',
    'settings.memoryEnabledTitle': "启用记忆",
    'settings.memoryEnabledDesc': "角色可记录偏好、回顾往事并跟进近况。",
    'settings.memoryMaxChars': "单次记忆载入上限（字符）",
    'settings.memoryMaxCharsHint': "不含角色卡、用户卡和关系备注。",
    'settings.memoryRecentCount': "近期日记载入数（篇）",
    'settings.memoryRecentCountHint': "角色日记和手写日记分别计数，共用记忆载入上限。",
    'settings.reflectionTurns': "整理提醒间隔（轮，0 关闭）",

    // Preview Modal & Visual Soul Volume Meter
    'preview.title': "提示词预览",
    'preview.closeAria': '关闭预览',
    'preview.volumeTitle': 'Token 构成分布',
    'preview.segProtocol': '系统协议',
    'preview.segCharacter': '角色卡',
    'preview.segUser': '用户卡',
    'preview.segPair': '关系备注',
    'preview.segMemory': "记忆",
    'preview.volumeEmpty': '0 tokens — 当前原版模式不注入任何上下文。',
    'preview.kvSteady': 'KV-Cache 稳态',
    'preview.kvPending': '下条消息注入',
    'preview.kvIdle': '零注入',
    'preview.badgeLabel': '聊天区徽章预览（metadata.user_markdown）',
    'preview.promptLabel': '注入系统提示词（systemMessage）',
    'preview.emptyPrompt': '当前处于无卡原版或暂停状态，不会注入系统提示词。',
    'preview.copyBtn': '复制完整提示词',
    'preview.compiling': '正在实时编译预览…',
    'preview.metrics': '{chars} 字 · ~{tokens} tokens（{budget}）',
    'preview.failed': '预览失败',

    // Toasts
    'toast.draftCleared': '已清除新对话预选，恢复继承上级默认',
    'toast.draftFavApplied': '已为新对话预选常用搭配',
    'toast.paused': '已暂停本对话扮演（OOC）',
    'toast.resumed': "已恢复角色设定。",
    'toast.reanchored': "将在下一条消息重新载入完整提示词。",
    'toast.pairSaved': '关系备注已保存',
    'toast.cardNameRequired': '请填写卡片名称',
    'toast.cardSaved': '卡片已保存',
    'toast.cardCreated': '已存入卡片库',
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
    'toast.previewCopied': "已复制完整提示词。",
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

    // Compat & Updater
    'compat.badgeDegraded':
      '检测到 {version} 宿主 metadata 缺陷（影响 macOS 2.36.0 与全平台 2.37.0–2.40.1），已自动降级为原生折叠块以确保人格正常注入（升级至 Antigravity 2.41.1+ 后将自动生效）。',
    'compat.badgeInlineAdvisory':
      '兼容性提示：行内轻徽章会附带 metadata.user_markdown，在 Antigravity 2.37.0–2.40.1 与 macOS 2.36.0 上会触发宿主 ScrubInternalFields panic（Antigravity 2.41.1+ / CLI 1.5.29+ 已修复）。受影响版本会自动启用兼容护盾；若遇未注入可切回「原生折叠块」。',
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
    'update.bannerTitle': '发现新版本 v{current} → v{latest}',
    'update.bannerTitleSingle': '发现新版本 v{latest}',
    'update.versionsSpan': '跨越 {count} 个版本',
    'update.breakingBadge': '重要变更',
    'update.showSkipped': '展开中间 {count} 个版本更新',
    'update.fallbackSummary': "有可用更新。具体变更见发行说明。",
    'update.bannerUpdateNow': '立即更新',
    'update.bannerUpdating': '正在更新…',
    'update.bannerViewRelease': '查看 Release',
    'update.bannerLater': '稍后',
    'update.bannerDismiss': '忽略此版本',
    'update.bannerReleaseNotes': '更新日志',
    'update.clearDismiss': '重新显示更新提醒',
    'update.dismissedToast': '已忽略 v{version} 更新提醒',
    'update.dismissClearedToast': '已恢复显示更新提醒',
    'update.devRepoHint': '当前处于 Git 开发仓库模式，请通过 git pull 手动拉取更新。',
    'update.detailApplyingVer': '正在下载并应用 v{latest}，请稍候…',
    'update.detailApplying': '正在应用更新，请稍候…',
    'update.detailChecking': '正在连接 GitHub 检查最新版本…',
    'update.detailDefault': "在 GitHub 上检查更新",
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
    'update.toastAvailableAuto': '发现新版本 v{latest}，可点击立即更新',
    'update.toastAvailableManual': '发现新版本 v{latest}',
    'update.toastOffline': '无法连接 GitHub 检查更新',
    'update.toastRateLimited': 'GitHub API 限流，请稍后再试',
    'update.toastUpToDate': '已是最新版本 v{current}',
    'update.toastCheckFailed': '检查更新失败',
    'update.toastRestarting': '已更新至 v{version}，正在重启 Soul Studio…',
    'update.toastUpdatedReload': '已更新至 v{version}，重载插件后生效',
    'update.toastReloadWhenReady': 'Soul Studio 已在后台完成更新，保存或放弃当前草稿后将自动刷新界面。',
    'update.toastAlreadyLatest': '当前已是最新版本',
    'update.toastApplyFailed': '自动更新失败',
  },
  ja: {
    // Common
    'common.loading': '読み込み中…',
    'common.syncingSubline': '現在のチャット状態を同期しています',
    'common.retry': '再試行',
    'common.cancel': 'キャンセル',
    'common.save': '保存',
    'common.edit': '編集',
    'common.delete': '削除',
    'common.confirmDelete': '削除を確定',
    'common.close': '閉じる',
    'common.copy': 'コピー',
    'common.copied': 'コピーしました',
    'common.copyFailed': 'コピーに失敗しました',
    'common.vanillaAgy': 'バニラ AGY',
    'common.vanillaShort': 'バニラ',
    'common.noCard': 'なし',
    'common.noCardVanilla': 'カードなし（バニラ）',
    'common.inheritParent': '上位を継承',
    'common.pinned': '指定済み',
    'common.charsUnit': '文字',
    'common.listSep': '；',
    'avatar.charGlyph': '役',
    'avatar.userGlyph': '私',
    'avatar.newGlyph': '新',

    // Language selector
    'lang.toggleTitle': '表示言語を切り替え',
    'lang.toggleAria': '表示言語を切り替え',

    // Navigation & Tabs
    'nav.ariaLabel': 'Soul Studio ナビゲーション',
    'tab.stage': 'ステージ',
    'tab.library': 'カード',
    'tab.market': 'マーケット',
    'tab.journal': '記憶',
    'tab.settings': '設定',

    // Zero-state welcome
    'zero.title': "キャラクターカードの追加",
    'zero.desc': "マーケットからカードを追加するか、新規作成します。選んだカードは次のメッセージから適用されます。",
    'zero.exploreMarket': "マーケットを開く",
    'zero.createFirst': "+ カードを作成",
    'zero.libCharDesc': "キャラクターカードを作成するか、マーケットから追加してください。",
    'zero.libUserDesc': "ユーザーカードで呼び名、経歴、好みを設定できます。",

    // Header & Hero Console
    'header.pausedTitle': '一時停止中（{pair}）',
    'header.pausedPill': '一時停止',
    'header.sublinePaused': '一時停止中（OOC）・次の送信からバニラに戻ります',
    'header.sublineVanilla': '下のカードを選んで始めましょう。',
    'header.sublineConv': 'チャット {id}',
    'header.previewTooltipDefault': "プロンプトと推定トークン数を表示",
    'header.previewTooltip': "推定トークン数 {tokens}（{chars} 文字 · {budget}）",
    'header.pauseTooltip': 'このチャットのロールプレイを一時停止または再開',
    'header.reanchorTooltip': "次のメッセージでプロンプト全体を再読み込み",
    'header.btnPause': '一時停止',
    'header.btnResume': '再開',
    'header.btnReanchor': '魂を再固定',
    'header.syncFailedTitle': '同期エラー',
    'header.disconnectedPill': '未接続',
    'header.syncFailedBanner': '同期に失敗しました：{msg}',
    'header.syncFailedFallback': 'チャット状態の同期に失敗しました',
    'header.bootFailed': 'UI の初期化に失敗しました',
    'header.deliveryDefault': 'バニラ · 注入なし',

    // API errors
    'error.requestTimeout': 'リクエストがタイムアウトしました。再試行してください',
    'error.requestFailed': 'リクエスト失敗 ({status})',
    'error.chatChanged': 'チャットまたはプロジェクトが変わりました。現在の選択を確認してからもう一度お試しください。',

    // Budget levels
    'budget.green': '軽量',
    'budget.yellow': '標準',
    'budget.orange': '長め',

    // Sources & Scopes
    'source.conversation': 'このチャット',
    'source.draft': '新規下書き',
    'source.workspace': 'プロジェクト',
    'source.global': 'グローバル',
    'source.none': 'バニラ',
    'subline.draftActive': '新規チャット予約 · 1通目から適用',
    'subline.draftInherit': '新規チャット · 上位既定を継承',
    'scope.conversation': 'このチャット',
    'scope.workspace': 'プロジェクト',
    'scope.global': 'グローバル既定',
    'scope.newChatDraft': '新規下書き',
    'scope.draftHintActive': '事前選択済み（1通目で適用）',
    'scope.draftHintEmpty': '空白の新規チャット',
    'scope.draftCaption': 'これから始まるこの新規チャットだけに適用され、プロジェクトやグローバル既定は変更しません。',
    'scope.convCaption': 'このチャットだけに適用され、プロジェクトやグローバル設定を上書きします。',
    'scope.wsHintEmpty': 'プロジェクト未検出',
    'scope.wsCaption': 'このワークスペース内の全チャットに適用されます（個別上書きを除く）。',
    'scope.globalHint': '全プロジェクトの既定',
    'scope.globalCaption': "全ワークスペースの既定のカードです。既定ではサブエージェントに適用しません。",
    'scope.clearDraft': '予約をクリア',
    'scopeLabel.workspace': 'プロジェクト既定',
    'scopeLabel.conversation': 'このチャット',

    // Stage Tab
    'stage.favoritesTitle': 'クイック切替ドック',
    'stage.favoriteAddBtn': '現在の組み合わせを保存',
    'stage.favoriteAddShort': '保存',
    'stage.favoriteInputPlaceholder': 'プリセット名（例：開発パートナー）',
    'stage.favoriteConfirmBtn': '保存',
    'stage.favoritesEmpty': "カードを選択し、「+」で組み合わせを保存します。",
    'stage.favoritesCount': '{count} / {max}',
    'stage.favApplyTitle': 'プリセットを適用：{label}',
    'stage.favRemoveAria': 'お気に入り {label} を削除',
    'stage.favRemoveTitle': 'お気に入りを削除',
    'stage.scopeTitle': '適用スコープ',
    'stage.scopeGroupAria': 'バインドスコープ',
    'stage.tileInheritSub': '現在の継承：{parent}',
    'stage.tileNoCharSub': 'キャラクター人格を使用しない',
    'stage.tileNoUserSub': 'ユーザープロフィールを添付しない',
    'stage.tileDefaultTagline': '自由記述 Markdown 人格カード',
    'stage.inheritShort': '上位継承',
    'stage.vanillaShort': 'バニラ',
    'stage.noneShort': 'なし',
    'stage.galleryEmptyChar': 'キャラクターカードはまだありません',
    'stage.galleryEmptyUser': 'ユーザーカードはまだありません',
    'stage.createCardLink': '+ 作成',
    'stage.scopeConvTooltip': 'チャット ID：{id}',
    'stage.scopeWsTooltip': 'プロジェクト：{path}',

    // Pair Relationship Notes
    'pair.title': 'キャラクター × ユーザー関係メモ',
    'pair.needBoth': '両方を選択',
    'pair.written': 'メモあり',
    'pair.blank': '未記入',
    'pair.emptyHint': 'キャラクターカードとユーザーカードの両方を有効にすると、専用の呼び方や背景、関係性の約束を書けます。',
    'pair.placeholder': '自由記述 Markdown：お互いのあだ名、一緒に作ったプロジェクト、独自の約束など…',
    'pair.saveBtn': '関係メモを保存',
    'note.conflict': '保存済みの内容が変わりました。下の最新版と比較し、上の下書きを編集してから残す内容を選んでください。',
    'note.empty': '（保存済みの本文はありません）',
    'note.discard': '下書きを破棄',
    'note.replace': '下書きで上書き',
    'pair.statusUnsaved': '未保存の変更あり',
    'pair.previousDraft': 'このメモは {pair} のものです。保存または破棄すると現在のペアが表示されます。',
    'pair.statusSaved': '保存済み',
    'pair.statusNotCreated': '関係メモはまだありません',

    // Cards & Editor Tab
    'card.characterKind': 'キャラクターカード',
    'card.userKind': 'ユーザーカード',
    'card.marketBadge': 'マーケット',
    'library.kindGroupAria': 'カード種別',
    'library.newBtn': '+ 新規',
    'library.searchPlaceholder': '名前・キャッチコピー・タグで絞り込み…',
    'library.emptySearch': '一致するカードが見つかりません。',
    'library.emptyList': 'この種別のカードはまだありません。「+ 新規」から作成できます。',
    'editor.backToList': 'カード一覧',
    'editor.historyBtn': '履歴',
    'editor.historyTitle': 'バックアップ履歴と復元',
    'editor.shareBtn': '共有',
    'editor.shareTitle': 'Markdown 出力 / マーケット投稿テンプレート',
    'editor.newCardId': '新規（保存時に ID 自動発行）',
    'editor.unsavedTitle': '未保存の変更あり',
    'editor.rawToggle': 'Raw .md',
    'editor.rawToggleTitle': '生の .md ソース表示を切り替え',
    'editor.clone': '複製',
    'editor.deleteConfirm': '「{name}」を完全に削除し、関連バインドを整理しますか？',
    'editor.unsavedConfirm': '未保存の変更があります。移動する前に保存しますか？',
    'editor.saveAndContinue': '保存して続行',
    'editor.fileChanged': '別の場所でカードが変更されました。下書きは残っています。上書きする前に保存済みの内容を確認できます。',
    'editor.fileRemoved': '元のカードは削除されました。下書きをコピーとして保存すると新しい ID が割り当てられます。',
    'editor.viewOnDisk': 'ディスク上の内容を確認',
    'editor.saveCopy': 'コピーを保存',
    'editor.replaceText': 'バックアップして本文を上書き',
    'editor.reviewChanges': 'カードが変更されました。最新の内容を確認してください。',
    'editor.discardChanges': '破棄',
    'editor.uploadAvatar': 'アバター設定',
    'editor.removeAvatar': 'アバター削除',
    'editor.avatarHint': 'PNG / JPG / WebP / 安全な SVG に対応（≤ 2MB）',
    'editor.avatarHintNew': 'アバターを設定する前に一度カードを保存してください（≤ 2MB）',
    'editor.nameLabel': '名前',
    'editor.namePlaceholder': 'キャラクター名や希望の呼び名',
    'editor.bodyLabel': 'カード本文（Markdown）',
    'editor.taglineLabel': 'ひとこと紹介',
    'editor.taglinePlaceholder': 'キャラクターの雰囲気やユーザーの特徴を簡潔に',
    'editor.anchorLabel': 'ライトアンカー（任意1行・定期補強で使用）',
    'editor.anchorPlaceholder': '{{char}} は {{user}} にどんな口調で話しますか？',
    'editor.tagsLabel': 'タグ（カンマ区切り）',
    'editor.tagsPlaceholder': '例：開発, 執筆, 落ち着き',
    'editor.insertSkeleton': '書き出し雛形を挿入',
    'editor.rawLabel': '完全な .md ソース（YAML Frontmatter 含む・保存時に不変 ID を維持）',
    'editor.shortcutHint': 'Ctrl/Cmd + S でクイック保存',
    'editor.saveCard': 'カードを保存',
    'editor.metricBody': '{chars} 文字 · ~{tokens} tok',
    'editor.metricRaw': '{chars} 文字',
    'editor.statusDirty': '未保存の変更あり（Ctrl/Cmd + S で保存）',
    'editor.statusNew': '入力して「カードを保存」で作成',
    'editor.statusSynced': 'ローカル .md ファイルと同期済み',
    'editor.useHere': 'このチャットで使用',
    'editor.useDraft': '最初のメッセージから使用',
    'editor.selectedHere': 'このチャットで選択中',
    'editor.cloneSuffix': '{name} (コピー)',

    // Backup History Modal
    'history.title': 'バックアップ履歴',
    'history.loading': 'スナップショットを読み込み中…',
    'history.empty': '履歴はまだありません。カードの編集・更新・復元時に直近 20 件の Markdown を保存します。',
    'history.restoreBtn': 'このバージョンに戻す',
    'history.restoring': '復元中…',
    'history.restoreHint': '復元前に現在のテキストを自動でバックアップします。アバターは変わりません。',
    'history.restoredToast': 'バックアップからカードを復元しました',
    'history.loadFailed': 'バックアップ履歴の読み込みに失敗しました',
    'history.previewLoading': 'スナップショットを読み込み中…',

    // Export / Share Modal
    'share.title': '共有・マーケット投稿パッケージ',
    'share.userTitle': 'ユーザーカードを書き出す',
    'share.userNote': 'ユーザーカードには個人情報が含まれることがあります。共有する前に Markdown の内容をご確認ください。',
    'share.tabMarkdown': '純粋な Markdown カード',
    'share.tabSubmission': 'agy-soul-cards 投稿用',
    'share.copyMarkdown': 'Markdown をコピー',
    'share.copyMeta': 'meta.json をコピー',
    'share.copyCardMd': 'card.md をコピー',
    'share.submitGuideLink': '投稿ガイドを開く',
    'share.dirHint': 'SparkBubble/agy-soul-cards への PR で {dir}/ に {file} と meta.json を配置してください。',
    'share.dirHintAvatar': 'SparkBubble/agy-soul-cards への PR で {dir}/ に {file}・meta.json・{avatar} を配置してください。',
    'share.copiedMd': 'Markdown カードをコピーしました',
    'share.copiedMeta': 'meta.json テンプレートをコピーしました',
    'share.loadFailed': 'エクスポート生成に失敗しました',

    // Soul Market Tab
    'market.cacheBanner': 'ローカルキャッシュを表示中（オフライン）',
    'market.cacheBannerStale': 'オフライン · キャッシュ済みカタログを表示中',
    'market.searchPlaceholder': '名前・作者・タグ・雰囲気で検索…',
    'market.refreshTitle': 'カタログを更新',
    'market.importUrlTitle': 'GitHub URL から事前検査して導入',
    'market.allLanguages': '全言語',
    'market.sortAria': '並び替え',
    'market.sortRecommended': 'おすすめ順',
    'market.sortLikes': 'いいね順',
    'market.sortNewest': '新着順',
    'market.sortLightweight': '軽量トークン順',
    'market.catAll': 'すべて',
    'market.catFeatured': '注目',
    'market.catCoding': '開発',
    'market.catCreative': '創作',
    'market.catAssistant': 'アシスタント',
    'market.officialBadge': '公式',
    'market.adoptedBadge': '導入済み',
    'market.updateBadge': '更新 v{version}',
    'market.emptyLangFilter': 'この言語と条件に一致するカードはまだありません。',
    'market.showAllLangsBtn': '全言語を表示',
    'market.emptyCatalog': 'カタログにカードが見つかりません。',
    'market.loadError': 'Soul Market カタログに接続できませんでした。',
    'market.backToCatalog': 'マーケット',
    'market.detailLoading': 'プロンプト本文を読み込み中…',
    'market.promptPreview': 'プロンプト全文プレビュー',
    'market.upvoteDiscuss': 'いいね / 議論する',
    'market.licenseLabel': 'ライセンス',
    'market.avatarCreditLabel': 'アバター表記',
    'market.inspirationsLabel': '参考・インスピレーション',
    'market.adoptLibrary': 'ライブラリに追加',
    'market.adoptAndUse': '追加してこのチャットで使用',
    'market.updateNow': 'v{version} に更新（自動バックアップ）',
    'market.adopting': '導入中…',
    'market.updating': '更新中…',
    'market.adoptedToast': '「{name}」をライブラリに迎えました',
    'market.adoptedBoundToast': 'このチャットに「{name}」を選びました',
    'market.updatedToast': '「{name}」を v{version} に更新しました（旧版は自動バックアップ済み）',
    'market.promptCopied': 'カードの Markdown をコピーしました',
    'market.conflictTitle': '同名のローカルカードがあります',
    'market.conflictLocallyModified': 'ローカルカード「{id}」は導入後にカスタマイズされています。処理方法を選んでください。',
    'market.conflictExisting': 'ID「{id}」のローカルカードが既に存在します。別名コピーかバックアップ上書きを選んでください。',
    'market.conflictDifferentSource': '別ソース由来のローカルカード「{id}」が存在します。処理方法を選んでください。',
    'market.conflictSaveCopy': '新しいコピーとして保存（{id}）',
    'market.conflictOverwrite': '元をバックアップして上書き',
    'market.importTitle': 'GitHub URL からインポート',
    'market.importSub': 'GitHub のカードフォルダ (/tree/...) または .md の URL を貼り付けて安全検査を実行',
    'market.importUrlPlaceholder': 'https://github.com/owner/repo/tree/main/cards/characters/...',
    'market.preflightBtn': '事前検査',
    'market.preflighting': '検査中…',
    'market.previewChanged': 'カードが更新されました。保存する前にもう一度プレビューしてください。',
    'market.importToLib': 'ライブラリに導入',
    'market.importAndUse': '導入してすぐ使用',
    'market.importing': '導入中…',
    'market.importUrlRequired': 'GitHub の HTTPS URL を入力してください',
    'market.securityBlockedTitle': 'セキュリティスキャンにより導入をブロックしました',
    'market.securityWarnTitle': 'セキュリティ注意',
    'market.importConflictHint': '注意：ローカルに「{id}」が存在するため、導入時にコピーまたは上書きを選択できます。',
    'market.importedToast': '「{name}」をライブラリにインポートしました',
    'market.importedBoundToast': '「{name}」をインポートしてこのチャットに選びました',
    'market.communityTitle': 'キャラクターカードを共有',
    'market.communityDesc': '「カード → 共有」でテンプレートを作成し、GitHub でプルリクエストを送ります。',
    'market.communityCta': '投稿ガイドを見る',

    // Journal Tab
    'journal.pendingDotAria': "記憶の整理通知",
    'journal.reflectionTitle': "記憶の整理通知",
    'journal.reflectionDesc': "日記の追加、またはチャットでの記憶の整理を依頼できます。",
    'journal.copyReflectionBtn': '振り返り指示をコピー',
    'journal.dismissReflectionBtn': 'あとで',
    'journal.contextTitle': "選択中のカード",
    'journal.followActive': '現在のチャットに追従',
    'pair.legacyHint': 'どのペアのものか不明な旧メモがあります。「記憶」で元のファイルの場所を確認できます。',
    'memory.local': "デフォルトユーザー",
    'journal.appendChanged': "内容が変更されました。下の最新版を確認してから追記してください。",
    'memory.accessDismiss': "閉じる",
    'memory.accessReview': "コマンドの承認",
    'memory.accessHint': "記憶コマンドが Soul Studio のデータにアクセスできませんでした。",
    'memory.accessTitle': "記憶へのアクセスに失敗",
    'settings.memoryAccessHint': "Turbo では Gemini が両方のスクリプトを直接実行できます。すべてのターミナルコマンドでサンドボックスが無効になります。他のモードでは、Antigravity で個別に許可できます。",
    'settings.cliCard': "カード · 編集、復元、切り替え",
    'settings.cliMemory': "記憶 · 読み書き、移行、削除",
    'settings.cliCheck': "保存済みのコマンド接頭辞が見つかると、Gemini はサンドボックス外での実行を申請します。見つからない場合は先にアクセスを確認し、制限があれば同意を求めます。Antigravity が再度確認を求める場合があります。",
    'settings.cliScope': "Always Allow はスクリプトの全操作に適用される場合があります。フルパスを確認し、node 単体は許可しないでください。",
    'settings.memoryAccess': "コマンドの承認",
    'settings.memoryRecentDays': "一時的な印象の有効期間（日）",
    'settings.memoryRecentDaysHint': "期限が切れた後も一覧で確認できます。",
    'settings.memoryCheckinCooldownDays': "同じ話題の確認間隔（日）",
    'settings.memoryCheckinCooldownDaysHint': "前回この話題に触れた記録から数えます。",
    'settings.memoryCheckinDelayHours': "初回の確認までの時間（時間）",
    'settings.memoryCheckinDelayHoursHint': "日付が未指定の場合は記録時から数えます。",
    'settings.memoryDetailedJournals': "日記の詳しさ",
    'settings.diaryBrief': "簡潔",
    'settings.diaryDetailed': "詳細",
    'journal.appendLatest': "最新版に追記",
    'journal.resumeCore': "下書きを再開",
    'journal.emptyCore': "印象はありません",
    'journal.manualCore': "手書きの印象",
    'journal.newCore': "+ 印象を追加",
    'journal.newShared': "事実を追加",
    'journal.resumeShared': "下書きを再開",
    'journal.manualShared': "手書きの事実",
    'journal.emptyShared': "事実はありません",
    'memory.handwritten': "手書きの日記",
    'memory.updated': "更新日 {date}",
    'memory.written': "記入日 {date}",
    'memory.collapse': "閉じる",
    'memory.migrateTitle': "旧版の記憶を保持しています",
    'memory.migrateHint': "新しい記憶は空の状態で始まります。現在のカードの記憶を移行するには、依頼をコピーして会話で送信してください。元のファイルは保持されます。",
    'memory.migratePrompt': "soul スキルで現在のカードの古い記憶を新しい形式に移してください。元のファイルを残し、競合はスキップして、移行結果を教えてください。",
    'memory.copyPrompt': "依頼をコピー",
    'memory.copied': "移行の依頼をコピーしました。",
    'memory.hide': "今後は表示しない",
    'memory.pause': "このチャットの記憶を一時停止",
    'memory.resume': "このチャットの記憶を再開",
    'memory.paused': "一時停止中です。過去の情報がモデルの現在の文脈に残っている場合があります。",
    'memory.history': "記録",
    'memory.shortHistory': "記録",
    'memory.archiveHint': "現在の組み合わせとワークスペースのローカルコピーです。削除しても Antigravity の履歴は残ります。",
    'memory.archiveOff': "新しい会話の保存は停止中です。既存のコピーは引き続き閲覧できます。",
    'memory.noWorkspace': "ワークスペースを開いてキャラクターを選ぶと記録を確認できます。",
    'memory.terms': "保存したメッセージを検索",
    'memory.search': "検索",
    'memory.more': "続きを検索",
    'memory.empty': "該当するメッセージはありません。",
    'memory.archiveSize': "{count} ターン · 本文 {size} · 索引 {index}",
    'memory.queue': "このチャット · 保留 {pending} 件 · スキップ {skipped} 件",
    'memory.you': "あなた",
    'memory.answer': "キャラクター",
    'memory.redacted': "機密情報を一部非表示",
    'memory.read': "全文を表示",
    'memory.source': "出典",
    'journal.details': "詳細",
    'journal.manualSource': "この日記には会話が紐づいていません。",
    'journal.noSource': "このワークスペースで確認できる原文はありません。",
    'memory.sourceMissing': "このターンは未保存か、すでに削除されています。",
    'memory.clear': "ローカルの記録を消去",
    'memory.deleteTurn': "このターンのコピーと、それを参照する記憶を削除しますか？",
    'memory.clearConfirm': "この組み合わせの現在のワークスペースの記録と関連する記憶を消去しますか？手書きの内容と旧ファイルは残ります。",
    'memory.deleteRecord': "この記憶だけを削除しますか？保存済みの元の会話は引き続き検索できます。",
    'memory.deleteFact': "このユーザーカードを使うすべてのキャラクターから、この事実を削除しますか？",
    'memory.saved': "記憶を更新しました",
    'memory.stale': "内容が変更されました。最新版を確認してから再度お試しください。",
    'memory.edit': "記憶を編集",
    'memory.preference': "好み",
    'memory.habit': "習慣",
    'memory.detail': "個人情報",
    'memory.impression': "主観的な印象",
    'memory.bond': "関係の変化",
    'memory.fact': "事実",
    'memory.shared': "キャラクター間で共有",
    'memory.agreement': "約束",
    'memory.progress': "進捗",
    'memory.followup': "確認事項",
    'memory.journal': "日記",
    'memory.milestone': "節目",
    'memory.relationship': "ワークスペース共通",
    'memory.project': "このワークスペース",
    'memory.story': "物語",
    'memory.dismissed': "ミュート中",
    'memory.closed': "完了",
    'memory.expired': "期限切れ",
    'memory.dismiss': "話題にしない",
    'memory.close': "完了にする",
    'memory.restore': "再開",
    'memory.date': "出来事の日付 {date}",
    'memory.after': "{date} 以降",
    'memory.until': "{date} まで",
    'settings.archiveTitle': "会話のコピーを端末に保存",
    'settings.archiveDesc': "表示された会話を端末に平文で保存し、モデルが関連する箇所を参照します。Antigravity の会話を削除してもコピーは残ります。「記憶 → 記録」で確認、削除できます。",
    'memory.stats': "記憶 {records} 件 · 日記 {count} 件",
    'memory.statsOne': "記憶 {records} 件 · 日記 1 件",
    'memory.returnHistory': "会話一覧に戻る",
    'journal.legacyTitle': '旧ファイルの内容をご確認ください',
    'journal.legacyHint': '複数のペアが同じ旧ファイル名を使う可能性があります。元のファイルはそのまま残し、自動では読み込みません。内容を確認し、該当する記録だけを正しいペアにコピーしてください。',
    'journal.copyDataDir': 'データフォルダーのパスをコピー',
    'journal.switchConfirm': '切り替えると未保存の記憶の下書きが失われます。変更を破棄して切り替えますか？',
    'journal.selectCharAria': 'キャラクターカードを選択',
    'journal.selectUserAria': 'ユーザーカードを選択',
    'journal.noCharOption': '（キャラクター未選択）',
    'journal.noUserOption': "デフォルトユーザー（ユーザーカードなし）",
    'journal.loadingStats': "記憶を読み込み中…",
    'journal.statsDisabled': "記憶は無効です。保存済みの内容は編集できます。",
    'journal.statsSummary': '基本情報 {shared} 文字 · コア印象 {core} 文字 · 日記 {count} 件（ピン留め {pinned}）',
    'journal.statsSelectHint': 'キャラクターやユーザーを選ぶと記憶アーカイブが表示されます',
    'journal.subviewAria': "記憶の表示",
    'journal.subviewJournal': "日記",
    'journal.subviewCore': "印象",
    'journal.subviewShared': "事実",
    'journal.shortDiary': "日記",
    'journal.shortCore': "印象",
    'journal.shortShared': "事実",
    'journal.draftHint': '下書きは未保存です。このパネルを閉じると失われます。',
    'journal.emptyPairJournal': "キャラクターを選ぶと日記を確認できます。ユーザーカードは任意です。",
    'journal.countLabel': '全 {count} 件',
    'journal.countOne': '全 1 件',
    'journal.countPinnedSuffix': ' · ピン留め {pinned} 件',
    'journal.newEntryBtn': '+ 日記を書く',
    'journal.collapseDraft': '折りたたむ',
    'journal.resumeDraft': '続きを書く',
    'journal.discardDraft': '保存していない日記を破棄しますか？',
    'journal.keepDraft': '編集を続ける',
    'journal.addHint': "キャラクターの一人称で記入します。",
    'journal.addPlaceholder': "日記の内容を入力",
    'journal.dateLabel': '日付',
    'journal.tagsShort': 'タグ',
    'journal.tagsCsvPlaceholder': 'カンマ区切り',
    'journal.tagsPlaceholder': '例：設計, 約束',
    'journal.pinPriorityLabel': 'ピン留め（完全注入時に最優先で読込）',
    'journal.saveEntryBtn': '日記を保存',
    'journal.filterAll': 'すべて ({count})',
    'journal.filterPinned': 'ピン留め ({count})',
    'journal.emptyEntries': "キャラクターの日記と手動で追加した日記が表示されます。",
    'journal.emptyFiltered': '現在の絞り込み条件に一致する日記はありません。',
    'journal.editTitle': '日記を編集 · {id}',
    'journal.entryConflict': 'この日記は別の場所で変更または削除されました。下書きは新しい日記として保存できます。',
    'journal.saveNewEntry': '新しい日記として保存',
    'journal.entryChanged': 'この日記は変更または削除されました。最新の一覧をご確認ください。',
    'journal.finishEdit': '別の日記を変更する前に、編集中の日記を保存するか、編集をキャンセルしてください。',
    'journal.pinShort': 'ピン留め',
    'journal.unpin': '解除',
    'journal.pinTitle': 'この日記をピン留め',
    'journal.deleteEntryConfirm': 'この日記を削除しますか？',
    'journal.emptyPairCore': "キャラクターを選ぶと印象を確認できます。",
    'journal.coreDefaultLabel': 'ユーザーへのコア印象（目安 ≤ 1000 文字）',
    'journal.corePairLabel': "{char} が覚えている {user} のこと",
    'journal.corePlaceholder': "このキャラクターとユーザーの間の好みや約束",
    'journal.coreStatusClean': "この二人だけに適用",
    'journal.saveCoreBtn': "保存",
    'journal.emptyUserShared': "ユーザーカードを選ぶと、同じカードを使うキャラクター間で共有する情報を確認できます。",
    'journal.sharedDefaultLabel': '全キャラクター共通の基本情報（目安 ≤ 800 文字）',
    'journal.sharedUserLabel': "{user} の共有情報",
    'journal.sharedPlaceholder': "このカードを使う全キャラクターに共有する専門分野や使用言語など",
    'journal.sharedStatusClean': 'このユーザーの全キャラクターで共有されます',
    'journal.saveSharedBtn': '基本情報を保存',
    'journal.loadFailed': "記憶を読み込めませんでした。",
    'journal.pickCharPlaceholder': 'キャラクターを選択',
    'journal.pickUserPlaceholder': 'ユーザーを選択',
    'journal.statsCompact': '基本 {shared} 文字 · 印象 {core} 文字 · 日記 {count} 件',
    'journal.emptyHeroTitle': "キャラクターを選択",
    'journal.emptyHeroSharedTitle': "ユーザーカードを選択",
    'journal.emptyPickCharHint': "キャラクターカード",
    'journal.emptyPickUserHint': "ユーザーカード",
    'journal.emptyNeedUserHint': "ユーザーカードは任意です。",
    'journal.createUserBtn': '+ ユーザーカードを作成',
    'journal.writeFirstBtn': '+ 最初の日記を書く',
    'journal.emptyEntriesTitle': "日記はありません",

    // Settings Tab
    'settings.groupAppearance': '外観とサーフェス',
    'settings.groupInjection': "会話とプロンプト",
    'settings.groupMemory': "記憶",
    'settings.groupStorage': 'ストレージと更新',
    'settings.languageTitle': '表示言語',
    'settings.languageDesc': "パネル、マーケットの既定フィルター、入力欄とチャットのバッジに適用します。",
    'settings.themeTitle': 'パネルの配色',
    'settings.themeDesc': 'Soul Studio パネルにのみ適用されます。ホストの背景が透明または半透明の場合は、不透明な背景を使います。',
    'settings.themeHost': 'ホストに合わせる',
    'settings.themeDark': 'ダーク',
    'settings.themeLight': 'ライト',
    'settings.badgeStyleTitle': 'チャットバッジ形式',
    'settings.badgeStyleDesc': "チャットに追加されるシステムメッセージの表示形式です。",
    'settings.badgeInline': 'インラインバッジ',
    'settings.badgeNative': 'ネイティブ折りたたみ',
    'settings.pillTitle': 'コンポーザーステータスバーピル',
    'settings.pillDesc': "チャット入力欄の下で現在のカードの確認と切り替えができます。",
    'settings.pillStandby': '待機中（CDP 未検出）',
    'settings.pillActivePort': '接続済み（ポート {port}）',
    'settings.pillActive': '接続済み',
    'settings.pillConnectedWindows': '{count} 個のホストウィンドウに接続中',
    'settings.pillDisabled': 'オフ',
    'settings.pillError': 'エラー',
    'settings.pillErrorDetail': 'CDP 接続エラー。再接続をお試しください',
    'settings.pillConnecting': '接続中…',
    'settings.pillReconnect': '再接続',
    'settings.reinjectCompactTitle': "圧縮後に再読み込み",
    'settings.reinjectCompactDesc': "会話のコンテキストが圧縮された後にプロンプト全体を再読み込みします。",
    'settings.periodicAnchorTitle': "キャラクター設定の補足間隔（ターン）",
    'settings.periodicAnchorDesc': "指定した間隔で現在のカード設定をモデルに 1 行で補足します。0 で無効になります。",
    'settings.temporalTitle': "現地時刻と会話の間隔",
    'settings.temporalDesc': "現地時刻を伝えます。設定時間を超えた場合と、日付をまたいで 2 時間以上経った場合は経過時間も伝えます。",
    'settings.reunionThreshold': "会話の間隔（分）",
    'settings.subagentsTitle': "サブエージェントにグローバルカードを適用",
    'settings.subagentsDesc': "既定ではサブエージェントにグローバルカードを適用しません。",
    'settings.dataDirTitle': "データフォルダー",
    'settings.dataDirDesc': "カード、アバター、関係メモ、記憶、設定の保存先です。アンインストール後もファイルは残ります。",
    'settings.copyPath': 'パスをコピー',
    'settings.memoryEnabledTitle': "記憶を有効にする",
    'settings.memoryEnabledDesc': "会話中に記憶の記録、参照、更新を行い、以前の話題の経過を確認します。",
    'settings.memoryMaxChars': "読み込む記憶の上限（文字）",
    'settings.memoryMaxCharsHint': "キャラクターカード、ユーザーカード、関係メモは含みません。",
    'settings.memoryRecentCount': "最近の日記の読み込み件数",
    'settings.memoryRecentCountHint': "自動と手書きの日記は別々に数えます。記憶の文字数上限は共通です。",
    'settings.reflectionTurns': "記憶の整理通知（ターン、0 で無効）",

    // Preview Modal & Visual Soul Volume Meter
    'preview.title': "プロンプトのプレビュー",
    'preview.closeAria': 'プレビューを閉じる',
    'preview.volumeTitle': 'トークン内訳',
    'preview.segProtocol': 'プロトコル',
    'preview.segCharacter': 'キャラクター',
    'preview.segUser': 'ユーザー',
    'preview.segPair': '関係メモ',
    'preview.segMemory': "記憶",
    'preview.volumeEmpty': '0 tokens — バニラモードでは何も注入されません。',
    'preview.kvSteady': 'KV-Cache 安定',
    'preview.kvPending': '次回送信で注入',
    'preview.kvIdle': 'ゼロ注入',
    'preview.badgeLabel': 'チャットバッジプレビュー（metadata.user_markdown）',
    'preview.promptLabel': '注入システムプロンプト（systemMessage）',
    'preview.emptyPrompt': '現在バニラまたは一時停止状態のため、システムプロンプトは注入されません。',
    'preview.copyBtn': '完全プロンプトをコピー',
    'preview.compiling': 'リアルタイムコンパイル中…',
    'preview.metrics': '{chars} 文字 · ~{tokens} tokens（{budget}）',
    'preview.failed': 'プレビュー生成に失敗しました',

    // Toasts
    'toast.draftCleared': '新規下書きをクリアし、上位既定に戻しました',
    'toast.draftFavApplied': '新規下書きにお気に入りを適用しました',
    'toast.paused': 'このチャットの人格を一時停止しました（OOC）',
    'toast.resumed': "キャラクター設定を再開しました。",
    'toast.reanchored': "次のメッセージでプロンプト全体を再読み込みします。",
    'toast.pairSaved': '関係メモを保存しました',
    'toast.cardNameRequired': 'カード名を入力してください',
    'toast.cardSaved': 'カードを安全に保存しました',
    'toast.cardCreated': 'カードを保存しました',
    'toast.cardCloned': '「{name}」として複製しました',
    'toast.cardDeleted': 'カードを削除し関連バインドを整理しました',
    'toast.avatarTooLarge': 'アバター画像が 2MB 上限を超えています',
    'toast.avatarUpdated': 'アバターを更新しました',
    'toast.settingsSaved': '設定を保存しました',
    'toast.sharedSaved': 'ユーザー基本情報を保存しました',
    'toast.coreSaved': 'コア印象を保存しました',
    'toast.journalContentRequired': '日記の内容を入力してください',
    'toast.journalAdded': '一人称日記に追加しました',
    'toast.reflectionDismissed': '振り返り通知を閉じました',
    'toast.noPromptToCopy': 'コピーできるプロンプトがありません',
    'toast.previewCopied': "プロンプトをコピーしました。",
    'toast.favLabelRequired': 'プリセット名を入力してください',
    'toast.favAdded': 'お気に入り「{label}」を保存しました',
    'toast.favApplied': 'お気に入りを適用しました',
    'toast.favRemoved': 'お気に入りを削除しました',
    'toast.saveBeforeRawToggle': 'Raw / フォーム表示を切り替える前に変更を保存してください',
    'toast.reflectionCopied': '振り返り指示をコピーしました。チャットに貼り付けて送信してください',
    'toast.journalPinned': '日記をピン留めしました',
    'toast.journalUnpinned': 'ピン留めを解除しました',
    'toast.journalEmptyEdit': '日記の内容は空にできません',
    'toast.journalUpdated': '日記を更新しました',
    'toast.journalDeleted': '日記を削除しました',
    'toast.dataDirCopied': 'データディレクトリパスをコピーしました',
    'toast.pillReattachedPort': 'ステータスバーピルを再接続しました（ポート {port}）',
    'toast.pillReattached': 'ステータスバーピルを再接続しました',
    'toast.pillDisabled': 'ステータスバーピルはオフです',
    'toast.pillError': 'ステータスバーピル接続エラー',
    'toast.pillStandby': 'CDP ポート未検出のため待機中です',
    'toast.pillRefreshFailed': 'ピル状態の更新に失敗しました',

    // Compat & Updater
    'compat.badgeDegraded':
      '{version} ホストの metadata 制約（macOS 2.36.0 および全環境 2.37.0–2.40.1 が対象）を検出したため、正常注入を保つようネイティブ折りたたみへ自動フォールバックしました（Antigravity 2.41.1+ で自動有効化されます）。',
    'compat.badgeInlineAdvisory':
      '互換性の注意：インラインバッジは metadata.user_markdown を添付するため、Antigravity 2.37.0–2.40.1 および macOS 2.36.0 ではホストの ScrubInternalFields パニックが発生します（Antigravity 2.41.1+ / CLI 1.5.29+ で修正済み）。対象バージョンは自動で保護されますが、未注入が続く場合はネイティブ折りたたみをご利用ください。',
    'compat.currentHost': '現在の Antigravity バージョン',
    'feedback.savedToOverridden': '{scope}に保存しました（現在のチャットはより狭いスコープで上書きされています）',
    'feedback.revertedInherit': '上位継承に戻しました',
    'feedback.clearedChar': 'カードなし（バニラ）に切り替えました',
    'feedback.clearedUser': 'ユーザーカードを解除しました',
    'feedback.selectedCard': '「{name}」を選択しました',
    'feedback.suffixPendingInject': ' · 次の送信で注入されます',
    'feedback.suffixPendingClear': ' · 次の送信でバニラに戻ります',
    'feedback.suffixPendingReinject': ' · 次の送信で再注入されます',
    'feedback.suffixVerified': ' · このチャットで適用確認済み',
    'feedback.suffixDraft': ' · 新規チャット1通目で適用',
    'update.title': 'プラグインバージョンと更新',
    'update.bannerTitle': 'アップデート利用可能 v{current} → v{latest}',
    'update.bannerTitleSingle': 'アップデート利用可能 v{latest}',
    'update.versionsSpan': '{count} バージョン分',
    'update.breakingBadge': '破壊的変更',
    'update.showSkipped': 'スキップされた {count} バージョンの詳細を表示',
    'update.fallbackSummary': "更新があります。変更内容はリリースノートをご確認ください。",
    'update.bannerUpdateNow': '今すぐ更新',
    'update.bannerUpdating': '更新中…',
    'update.bannerViewRelease': 'リリースを見る',
    'update.bannerLater': 'あとで',
    'update.bannerDismiss': 'このバージョンを無視',
    'update.bannerReleaseNotes': 'リリースノート',
    'update.clearDismiss': '無視した通知を再表示',
    'update.dismissedToast': 'v{version} の更新通知を非表示にしました',
    'update.dismissClearedToast': '更新通知を再有効化しました',
    'update.devRepoHint': 'Git 開発リポジトリ構成のため、git pull で手動更新してください。',
    'update.detailApplyingVer': 'v{latest} をダウンロードして適用中…',
    'update.detailApplying': 'アップデートを適用中…',
    'update.detailChecking': 'GitHub で最新リリースを確認中…',
    'update.detailDefault': "GitHub で更新を確認",
    'update.detailAvailableAuto': 'ワンクリックで自動更新（カードや記憶データは一切触れません）',
    'update.detailAvailable': '新バージョン v{latest} が利用可能 · {suffix}',
    'update.detailManualFallback': 'このインストール形式では自動更新できません',
    'update.detailOffline': 'GitHub に接続できません。後でお試しください',
    'update.detailRateLimited': 'GitHub API の回数制限に達しました。後でお試しください',
    'update.detailUpToDate': '最新バージョンです（v{current}）{modeHint}',
    'update.detailCurrentMode': '現在のバージョン v{current} · {reason}',
    'update.btnCheck': '更新を確認',
    'update.btnChecking': '確認中…',
    'update.btnApplyVer': 'v{latest} に更新',
    'update.btnApply': '今すぐ更新',
    'update.btnApplying': '更新中…',
    'update.toastAvailableAuto': '新バージョン v{latest} が利用可能です',
    'update.toastAvailableManual': '新バージョン v{latest} が利用可能です',
    'update.toastOffline': 'GitHub に接続できず更新を確認できませんでした',
    'update.toastRateLimited': 'GitHub API 制限中のため後でお試しください',
    'update.toastUpToDate': '最新バージョンです（v{current}）',
    'update.toastCheckFailed': '更新確認に失敗しました',
    'update.toastRestarting': 'v{version} に更新しました。Soul Studio を再起動中…',
    'update.toastUpdatedReload': 'v{version} に更新しました。プラグイン再読み込みで反映されます',
    'update.toastReloadWhenReady':
      'Soul Studio がバックグラウンドで更新されました。下書きを保存または破棄すると自動的に再読み込みされます。',
    'update.toastAlreadyLatest': 'すでに最新バージョンです',
    'update.toastApplyFailed': '自動更新に失敗しました',
  },
};

function normalizeUiLang(raw) {
  const s = String(raw || 'en').trim().toLowerCase();
  if (s === 'zh' || s.startsWith('zh-') || s.startsWith('zh_')) return 'zh-CN';
  if (s === 'ja' || s === 'jp' || s.startsWith('ja-') || s.startsWith('ja_')) return 'ja';
  return 'en';
}

function getUiLang() {
  return normalizeUiLang(state.bootstrap?.settings?.language || 'en');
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

function getGhostGuide(kind) {
  const lang = getUiLang();
  const byLang = GHOST_GUIDE_BY_LANG[lang] || GHOST_GUIDE_BY_LANG.en;
  return kind === 'user' ? byLang.user : byLang.character;
}

function getReflectionCopyPrompt() {
  const lang = getUiLang();
  return REFLECTION_COPY_PROMPT_BY_LANG[lang] || REFLECTION_COPY_PROMPT_BY_LANG.en;
}

function getBudgetLabel(level) {
  return uiT(`budget.${level}`) || uiT('budget.green');
}

function sanitizeExternalUrl(url, fallback = '') {
  if (typeof url !== 'string' || !url.trim()) return fallback;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch {
    // Reject malformed URLs
  }
  return fallback;
}

function formatLangChip(langCode) {
  const norm = String(langCode || '').trim();
  const lower = norm.toLowerCase();
  if (lower === 'zh-cn' || lower === 'zh' || lower.startsWith('zh-')) return getUiLang() === 'en' ? 'ZH' : '中';
  if (lower === 'ja' || lower.startsWith('ja-')) return getUiLang() === 'en' ? 'JA' : '日';
  if (lower === 'en' || lower.startsWith('en-')) return 'EN';
  return norm.toUpperCase().slice(0, 5) || '?';
}

function formatLangDisplayName(langCode) {
  const norm = String(langCode || '').trim();
  const lower = norm.toLowerCase();
  if (lower === 'zh-cn' || lower === 'zh' || lower.startsWith('zh-')) return '简体中文';
  if (lower === 'ja' || lower.startsWith('ja-')) return '日本語';
  if (lower === 'en' || lower.startsWith('en-')) return 'English';
  return norm.toUpperCase();
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n < 1024) return `${Math.max(0, Math.round(n))} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}

function formatDateTime(isoOrMs) {
  if (!isoOrMs) return '';
  try {
    const d = new Date(isoOrMs);
    if (Number.isNaN(d.getTime())) return String(isoOrMs);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return String(isoOrMs);
  }
}

const state = {
  activeTab: 'stage',
  conversationId: '',
  workspacePath: '',
  scope: 'conversation',
  bootstrap: null,
  notes: { pair: createNoteDraft(), shared: createNoteDraft(), core: createNoteDraft() },
  libKind: 'character',
  libView: 'list', // 'list' | 'editor'
  libSearch: '',
  libReadSeq: 0,
  editor: {
    kind: 'character',
    id: '',
    isNew: false,
    rawMode: false,
    name: '',
    tagline: '',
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
  },
  history: {
    open: false,
    loading: false,
    restoring: false,
    backups: [],
    selectedFile: '',
    previewMarkdown: '',
  },
  share: {
    open: false,
    loading: false,
    activeTab: 'markdown', // 'markdown' | 'submission'
    bundle: null,
  },
  market: {
    loaded: false,
    loading: false,
    cards: [],
    catalog: null,
    fromCache: false,
    stale: false,
    offline: false,
    warning: '',
    error: '',
    search: '',
    category: 'all',
    allLanguages: false,
    sort: 'recommended',
    view: 'browse', // 'browse' | 'detail'
    detailKey: '',
    detailLang: '',
    detailRequest: 0,
    detailLoading: false,
    detailData: null,
    detailError: '',
    adopting: false,
    conflict: null, // { mode: 'adopt' | 'import', data, retryParams }
    importModal: createImportDraft(),
  },
  journal: {
    subview: 'journal',
    manualTarget: false,
    pendingTarget: null,
    characterId: '',
    userId: '',
    bundle: null,
    history: null,
    historySeq: 0,
    listsRenderedAt: 0,
    recordDraft: null,
    memoryConfirm: null,
    pendingReflection: false,
    tagFilter: 'all',
    showAddForm: false,
    noteForms: { core: false, shared: false },
    composerInitialDate: '',
    adding: false,
    composerEntry: null,
    composerConflict: false,
    composerSeq: 0,
    renderedEntries: [],
    editDraft: null,
    confirmDelete: null,
    loading: false,
    fetchSeq: 0,
  },
  langPopoverOpen: false,
  marketSortPopoverOpen: false,
  memCharPopoverOpen: false,
  memUserPopoverOpen: false,
  updateSnoozedVersion: '',
  forceShowUpdateBanner: false,
  lastUpdateFingerprint: '',
  lastPreviewPrompt: '',
  previewRequest: 0,
  initialServerBuildId: '',
  pendingHotReload: false,
  pendingHotReloadNotified: false,
  hotReloadInFlight: false,
  reconnectActive: false,
  reconnectTimer: null,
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
  workspaceEmpty: false,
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

function classifyBudgetClient(tokens) {
  const n = Number(tokens) || 0;
  if (n < 1500) return 'green';
  if (n <= 3500) return 'yellow';
  return 'orange';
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

function renderMarketAvatarHtml(card, displayName, sizeClass = '') {
  const bg = hashColor(card?.id || displayName);
  const glyph = initialsOf(displayName || card?.id, '✦');
  const proxyUrl = typeof card?.avatarProxyUrl === 'string' && card.avatarProxyUrl.startsWith('/api/market/avatar?')
    ? card.avatarProxyUrl
    : '';
  const imgTag = proxyUrl
    ? `<img src="${escapeHtml(proxyUrl)}" alt="${escapeHtml(displayName || card?.id || '')}" loading="lazy" />`
    : '';
  return `<span class="market-avatar-box ${sizeClass}" style="background:${bg}"><span>${escapeHtml(glyph)}</span>${imgTag}</span>`;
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
  }, isError ? 3400 : 2200);
}

function showPersistentToast(message, isError = false) {
  const el = $('studio-toast');
  if (!el) return;
  el.textContent = String(message || '');
  el.classList.toggle('is-error', Boolean(isError));
  el.hidden = false;
  if (state.toastTimer) {
    clearTimeout(state.toastTimer);
    state.toastTimer = null;
  }
}

function hasUnsavedCardChanges() {
  return Boolean(state.editor?.dirty);
}

function hasJournalComposerDraft() {
  const initialDate = state.journal.composerInitialDate;
  return Boolean($('journal-add-content')?.value || $('journal-add-tags')?.value ||
    $('journal-add-pinned')?.checked || (initialDate && $('journal-add-date')?.value !== initialDate));
}

function hasActiveJournalEdit() {
  const j = state.journal;
  if (!j) return false;
  return Boolean(j.editDraft || j.recordDraft || state.notes.shared.dirty || state.notes.core.dirty || hasJournalComposerDraft());
}

function hasUnsavedDrafts() {
  return hasUnsavedCardChanges() || hasActiveJournalEdit() || state.notes.pair.dirty;
}

function performUiReload() {
  if (state.hotReloadInFlight) return;
  state.hotReloadInFlight = true;
  state.pendingHotReload = false;
  state.reconnectActive = false;
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  if (state.syncTimer) {
    clearInterval(state.syncTimer);
    state.syncTimer = null;
  }
  try {
    window.location.reload();
  } catch {
    state.hotReloadInFlight = false;
    void fetchBootstrap({ silent: true, preservePairDraft: true });
  }
}

function scheduleUiReloadForUpdate({ reason = 'server_restarted', targetVersion = '' } = {}) {
  void reason;
  void targetVersion;
  if (state.hotReloadInFlight) return;
  if (hasUnsavedDrafts()) {
    state.pendingHotReload = true;
    if (!state.pendingHotReloadNotified) {
      state.pendingHotReloadNotified = true;
      showPersistentToast(uiT('update.toastReloadWhenReady'));
    }
    return;
  }
  performUiReload();
}

function maybeFlushPendingHotReload() {
  if (!state.pendingHotReload || state.hotReloadInFlight) return;
  if (hasUnsavedDrafts()) return;
  performUiReload();
}

function waitForRestartedSidecarAndReload({
  previousBuildId = state.initialServerBuildId,
  pollMs = RESTART_RECONNECT_POLL_MS,
  timeoutMs = RESTART_RECONNECT_TIMEOUT_MS,
} = {}) {
  if (state.hotReloadInFlight || state.reconnectActive) return;
  state.reconnectActive = true;
  const effectivePollMs = Math.max(50, Number(pollMs) || RESTART_RECONNECT_POLL_MS);
  const effectiveTimeoutMs = Math.max(effectivePollMs, Number(timeoutMs) || RESTART_RECONNECT_TIMEOUT_MS);
  const deadline = Date.now() + effectiveTimeoutMs;

  const stopReconnect = () => {
    state.reconnectActive = false;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
  };

  const probe = async () => {
    if (!state.reconnectActive || state.hotReloadInFlight) {
      stopReconnect();
      return;
    }
    try {
      const sync = await postApi(
        '/api/sync/status',
        {
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
        },
        { timeoutMs: Math.min(2500, Math.max(500, effectiveTimeoutMs)) },
      );
      const nextBuildId = typeof sync?.serverBuildId === 'string' ? sync.serverBuildId.trim() : '';
      if (nextBuildId && nextBuildId !== previousBuildId) {
        stopReconnect();
        scheduleUiReloadForUpdate();
        return;
      }
    } catch {
      // Expected transient network error while the old sidecar exits and the new sidecar boots
    }

    if (!state.reconnectActive || state.hotReloadInFlight) {
      stopReconnect();
      return;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      // Resume normal polling. Reloading while the sidecar is down loses the
      // mounted editor and can strand the panel on a connection error page.
      stopReconnect();
      return;
    }
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      void probe();
    }, Math.min(effectivePollMs, remaining));
  };

  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    void probe();
  }, effectivePollMs);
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
  if (ta.style) {
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
  }
  document.body.appendChild(ta);
  ta.select?.();
  let ok = false;
  try {
    ok = Boolean(document.execCommand?.('copy'));
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

// ---------------- Custom Popovers & Static i18n ----------------
function setLanguagePopoverOpen(open) {
  const next = Boolean(open);
  if (next) closeAllPopovers('lang');
  state.langPopoverOpen = next;
  const pop = $('lang-popover');
  const btn = $('btn-lang-toggle');
  if (pop) pop.hidden = !next;
  if (btn) btn.setAttribute('aria-expanded', next ? 'true' : 'false');
}

function setMarketSortPopoverOpen(open) {
  const next = Boolean(open);
  if (next) closeAllPopovers('market-sort');
  state.marketSortPopoverOpen = next;
  const pop = $('market-sort-popover');
  const btn = $('btn-market-sort-toggle');
  if (pop) pop.hidden = !next;
  if (btn) btn.setAttribute('aria-expanded', next ? 'true' : 'false');
}

function setMemCharPopoverOpen(open) {
  const next = Boolean(open);
  if (next) closeAllPopovers('mem-char');
  state.memCharPopoverOpen = next;
  const pop = $('mem-char-popover');
  const btn = $('btn-mem-char-trigger');
  if (pop) pop.hidden = !next;
  if (btn) btn.setAttribute('aria-expanded', next ? 'true' : 'false');
}

function setMemUserPopoverOpen(open) {
  const next = Boolean(open);
  if (next) closeAllPopovers('mem-user');
  state.memUserPopoverOpen = next;
  const pop = $('mem-user-popover');
  const btn = $('btn-mem-user-trigger');
  if (pop) pop.hidden = !next;
  if (btn) btn.setAttribute('aria-expanded', next ? 'true' : 'false');
}

function closeAllPopovers(except = '') {
  if (except !== 'lang' && state.langPopoverOpen) setLanguagePopoverOpen(false);
  if (except !== 'market-sort' && state.marketSortPopoverOpen) setMarketSortPopoverOpen(false);
  if (except !== 'mem-char' && state.memCharPopoverOpen) setMemCharPopoverOpen(false);
  if (except !== 'mem-user' && state.memUserPopoverOpen) setMemUserPopoverOpen(false);
}

const MARKET_SORT_I18N_MAP = {
  recommended: 'market.sortRecommended',
  likes: 'market.sortLikes',
  newest: 'market.sortNewest',
  lightweight: 'market.sortLightweight',
};

function syncMarketSortControls() {
  const sortVal = state.market.sort || 'recommended';
  const labelEl = $('market-sort-label');
  if (labelEl) {
    labelEl.textContent = uiT(MARKET_SORT_I18N_MAP[sortVal] || 'market.sortRecommended');
  }
  const sortSel = $('market-sort-select');
  if (sortSel && sortSel.value !== sortVal) {
    sortSel.value = sortVal;
  }
  const pop = $('market-sort-popover');
  if (pop && typeof pop.querySelectorAll === 'function') {
    pop.querySelectorAll('[data-market-sort]').forEach((item) => {
      const active = item.dataset.marketSort === sortVal;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }
}

function syncLanguageControls() {
  const lang = getUiLang();
  const opt = LANGUAGE_OPTIONS.find((o) => o.code === lang) || LANGUAGE_OPTIONS[0];
  if (document.documentElement) {
    document.documentElement.lang = lang;
  }
  const toggleBtn = $('btn-lang-toggle');
  if (toggleBtn) {
    toggleBtn.dataset.lang = lang;
    toggleBtn.title = uiT('lang.toggleTitle');
    toggleBtn.setAttribute('aria-label', uiT('lang.toggleAria'));
    toggleBtn.disabled = Boolean(state.langSwitching);
  }
  const triggerLabel = $('lang-trigger-label');
  if (triggerLabel) {
    triggerLabel.textContent = opt.short;
  }
  const popover = $('lang-popover');
  if (popover && typeof popover.querySelectorAll === 'function') {
    popover.querySelectorAll('[data-lang-choice]').forEach((item) => {
      const active = item.dataset.langChoice === lang;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }
  const btnEn = $('btn-lang-en');
  const btnZh = $('btn-lang-zh');
  const btnJa = $('btn-lang-ja');
  if (btnEn) btnEn.classList.toggle('is-active', lang === 'en');
  if (btnZh) btnZh.classList.toggle('is-active', lang === 'zh-CN');
  if (btnJa) btnJa.classList.toggle('is-active', lang === 'ja');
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
  }
  const directTextMap = {
    'reanchor-btn-label': 'header.btnReanchor',
    'btn-retry-bootstrap': 'common.retry',
    'btn-scope-workspace': 'scope.workspace',
    'btn-scope-global': 'scope.global',
    'btn-save-pair': 'pair.saveBtn',
    'btn-lib-new': 'library.newBtn',
    'btn-editor-raw-toggle': 'editor.rawToggle',
    'btn-editor-clone': 'editor.clone',
    'btn-editor-delete': 'common.delete',
    'btn-confirm-delete': 'common.confirmDelete',
    'btn-cancel-delete': 'common.cancel',
    'editor-unsaved-confirm-text': 'editor.unsavedConfirm',
    'btn-unsaved-save-continue': 'editor.saveAndContinue',
    'btn-unsaved-discard': 'editor.discardChanges',
    'btn-unsaved-cancel': 'common.cancel',
    'label-avatar-upload': 'editor.uploadAvatar',
    'btn-clear-avatar': 'editor.removeAvatar',
    'btn-insert-skeleton': 'editor.insertSkeleton',
    'btn-save-card': 'editor.saveCard',
    'btn-copy-reflection-prompt': 'journal.copyReflectionBtn',
    'btn-dismiss-reflection': 'journal.dismissReflectionBtn',
    'btn-mem-follow-active': 'journal.followActive',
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
  syncMarketSortControls();
}

// ---------------- Host Theme Synchronization ----------------
const PANEL_THEME_KEY = 'agy-soul.panelTheme';
const PANEL_THEMES = ['host', 'dark', 'light'];
let panelTheme = 'host';

// Let the browser resolve CSS colors (including alpha hex, slash syntax and
// wide-gamut colors) to the same sRGB bytes before measuring brightness.
function readThemeColor(value) {
  if (!value) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = 'transparent'; // Invalid CSS leaves fillStyle unchanged.
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
    if (!alpha) return null;
    return {
      light: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.45,
      opaque: alpha === 255,
    };
  } catch {
    // A restricted webview may disallow reading pixels.
    return null;
  }
}

function syncThemeFromHost() {
  const root = document.documentElement;
  let theme = panelTheme;
  let palette = 'builtin';
  if (panelTheme === 'host') {
    const style = getComputedStyle(root);
    const bg = readThemeColor(style.getPropertyValue('--background').trim());
    if (bg?.opaque) {
      palette = 'host';
      theme = bg.light ? 'light' : 'dark';
    } else {
      // Wallpaper is outside the iframe. The host text gives a better hint
      // about the intended theme than the RGB of a transparent background.
      const fg = readThemeColor(style.getPropertyValue('--foreground').trim());
      const light = fg ? !fg.light : (bg?.light ?? window.matchMedia?.('(prefers-color-scheme: light)').matches);
      theme = light ? 'light' : 'dark';
    }
  }
  root.dataset.theme = theme;
  root.dataset.palette = palette;
  for (const mode of PANEL_THEMES) {
    const button = $('btn-theme-' + mode);
    button.classList.toggle('is-active', mode === panelTheme);
    button.setAttribute('aria-pressed', String(mode === panelTheme));
  }
}

function installThemeObserver() {
  try {
    const saved = window.localStorage.getItem(PANEL_THEME_KEY);
    if (PANEL_THEMES.includes(saved)) panelTheme = saved;
  } catch {
    // Some embedded panes block storage. Keep the preference in memory.
  }
  for (const mode of PANEL_THEMES) {
    $('btn-theme-' + mode).addEventListener('click', () => {
      panelTheme = mode;
      syncThemeFromHost();
      try {
        window.localStorage.setItem(PANEL_THEME_KEY, mode);
      } catch {
        // The selection still applies until the pane is closed.
      }
    });
  }
  syncThemeFromHost();
  const observer = new MutationObserver(syncThemeFromHost);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  });
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', syncThemeFromHost);
}

// ---------------- Avatar Ambient Aura (Creative 1) ----------------
const auraColorCache = new Map();
let activeAuraTargetUrl = '';

function sampleAvatarAuraColor(imageUrl) {
  if (!imageUrl || typeof Image !== 'function' || typeof document.createElement !== 'function') {
    return Promise.resolve(null);
  }
  if (auraColorCache.has(imageUrl)) {
    return Promise.resolve(auraColorCache.get(imageUrl));
  }
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          if (!canvas || typeof canvas.getContext !== 'function') {
            resolve(null);
            return;
          }
          canvas.width = 32;
          canvas.height = 32;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, 32, 32);
          const pixels = ctx.getImageData(0, 0, 32, 32).data;
          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let wSum = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            const a = pixels[i + 3];
            if (a < 96) continue;
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            if (max < 36 || min > 232) continue;
            const sat = max > 0 ? (max - min) / max : 0;
            const weight = (a / 255) * (0.25 + sat * sat * 2.5);
            rSum += r * weight;
            gSum += g * weight;
            bSum += b * weight;
            wSum += weight;
          }
          if (wSum <= 0.1) {
            auraColorCache.set(imageUrl, null);
            resolve(null);
            return;
          }
          const rgb = [
            Math.round(Math.min(255, Math.max(0, rSum / wSum))),
            Math.round(Math.min(255, Math.max(0, gSum / wSum))),
            Math.round(Math.min(255, Math.max(0, bSum / wSum))),
          ].join(', ');
          auraColorCache.set(imageUrl, rgb);
          resolve(rgb);
        } catch {
          auraColorCache.set(imageUrl, null);
          resolve(null);
        }
      };
      img.onerror = () => {
        auraColorCache.set(imageUrl, null);
        resolve(null);
      };
      img.src = imageUrl;
    } catch {
      resolve(null);
    }
  });
}

function applyHeroAvatarAura(charCard, paused) {
  const hero = $('stage-hero-card');
  if (!hero) return;
  const url = !paused && charCard ? avatarVersionedUrl(charCard) : '';
  activeAuraTargetUrl = url;
  if (!url) {
    hero.dataset.aura = 'default';
    hero.style?.removeProperty?.('--hero-aura-rgb');
    return;
  }
  void sampleAvatarAuraColor(url).then((rgb) => {
    if (activeAuraTargetUrl !== url) return;
    if (rgb) {
      hero.dataset.aura = 'custom';
      hero.style?.setProperty?.('--hero-aura-rgb', rgb);
    } else {
      hero.dataset.aura = 'default';
      hero.style?.removeProperty?.('--hero-aura-rgb');
    }
  });
}

// ---------------- Sidecar Context & Authenticated POST ----------------
function readUiToken() {
  const params = new URLSearchParams(window.location.search);
  return params.get('token') || window.sidecar?.token || window.__SIDECAR_BOOT__?.token || '';
}

function readActiveConversationId() {
  const hostId = window.sidecar?.conversationId;
  // A reused pane can still have its original query on the very first read.
  // Even then, an explicit empty live ID identifies a new chat.
  if (typeof hostId === 'string') return hostId.trim();
  return (new URLSearchParams(window.location.search).get('conversationId') || '').trim();
}

let workspaceProbePromise = null;

function applyWorkspaceUris(uris, { refreshIfChanged = false } = {}) {
  state.workspaceReady = true;
  const nextWs = Array.isArray(uris) && uris.length > 0 ? uriToPath(uris[0]) : '';
  const empty = Array.isArray(uris) && uris.length === 0;
  // A missing or failed probe is inconclusive. An empty list explicitly leaves the project.
  if (!nextWs && !empty) return '';
  const changed = nextWs !== state.workspacePath || empty !== state.workspaceEmpty;
  state.workspaceEmpty = empty;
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
    .then((uris) => state.workspaceReady
      ? state.workspacePath
      : applyWorkspaceUris(uris, { refreshIfChanged: Boolean(state.bootstrap) }))
    .catch(() => {
      state.workspaceReady = true;
      return '';
    });
  return workspaceProbePromise;
}

function currentWorkspacePath() {
  if (state.workspaceEmpty) return '';
  return state.workspacePath || state.bootstrap?.workspacePath || '';
}

async function readActiveWorkspacePath({ timeoutMs = WORKSPACE_URI_TIMEOUT_MS } = {}) {
  if (state.workspaceReady) return currentWorkspacePath();
  const fromQuery = new URLSearchParams(window.location.search).get('workspacePath');
  if (fromQuery?.trim()) {
    state.workspaceReady = true;
    return fromQuery.trim();
  }
  if (timeoutMs <= 0) {
    void startWorkspaceProbe();
    return currentWorkspacePath();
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
  return currentWorkspacePath();
}

async function postApi(route, payload = {}, { timeoutMs = API_TIMEOUT_MS, allowSoftFail = false } = {}) {
  const token = readUiToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { 'X-Sidecar-Token': token } : {}),
  };
  const controller = typeof AbortController === 'function' && timeoutMs > 0 ? new AbortController() : null;
  const init = {
    method: 'POST',
    headers,
    // Distinguish a confirmed blank workspace from the pill's unknown path ('').
    body: JSON.stringify(state.workspaceEmpty && payload.conversationId === '' && payload.workspacePath === ''
      ? { ...payload, workspacePath: null } : payload),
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
  if (allowSoftFail && res.ok && data && typeof data === 'object') {
    return data;
  }
  if (!res.ok || data?.ok === false) {
    const err = new Error(data?.error || uiT('error.requestFailed', { status: res.status }));
    err.data = data;
    err.status = res.status;
    throw err;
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

function updateFingerprint(status) {
  if (!status || typeof status !== 'object') return '';
  return [
    status.currentVersion || '',
    status.latestVersion || '',
    status.updateAvailable ? '1' : '0',
    status.dismissed ? '1' : '0',
    status.shouldNotify ? '1' : '0',
    status.dismissedVersion || '',
    status.summary?.lang || '',
    status.checkedAt || '',
    status.releasesFetchedAt || '',
    status.offline ? '1' : '0',
    status.rateLimited ? '1' : '0',
  ].join('|');
}

// ---------------- Data Loading & Synchronization ----------------
// The host may change chats between polls, including the transition to a
// blank chat. Never turn a click on the previous view into a new binding.
function isCurrentChat(target) {
  return target?.conversationId === readActiveConversationId() &&
    (target.workspacePath || '') === state.workspacePath;
}

async function postChatAction(route, payload = {}, options) {
  const target = { conversationId: state.conversationId, workspacePath: state.workspacePath };
  if (!isCurrentChat(state.bootstrap) || !isCurrentChat(target)) {
    void fetchBootstrap({ silent: true });
    showToast(uiT('error.chatChanged'), true);
    return null;
  }
  const data = await postApi(route, { ...payload, ...target }, options);
  if (!isCurrentChat(target)) {
    void fetchBootstrap({ silent: true });
    return null;
  }
  return data;
}

function applyBootstrapData(data, { preservePairDraft = true } = {}) {
  if (!data) return false;
  // Revisions are monotonic only within one sidecar process.
  if (data.serverBuildId && data.serverBuildId === state.bootstrap?.serverBuildId &&
      Number.isInteger(data.stateRevision) && data.stateRevision < state.lastStateRevision) {
    return false;
  }
  if (state.bootstrap && (data.conversationId !== state.bootstrap.conversationId ||
      data.workspacePath !== state.bootstrap.workspacePath)) {
    state.scope = 'conversation';
    resetMemoryHistory();
    state.journal.fetchSeq++;
    state.journal.loading = false;
    state.journal.bundle = null;
    closePreviewModal();
    closeConflictModal();
  }
  const prevLang = state.lastRenderedLang;
  state.bootstrapError = '';
  renderBootstrapError();
  state.bootstrap = data;
  const nextLang = getUiLang();
  const langChanged = prevLang !== nextLang;
  state.lastRenderedLang = nextLang;

  if (typeof data?.serverBuildId === 'string' && data.serverBuildId.trim()) {
    const nextBuildId = data.serverBuildId.trim();
    if (!state.initialServerBuildId) {
      state.initialServerBuildId = nextBuildId;
    } else if (nextBuildId !== state.initialServerBuildId) {
      scheduleUiReloadForUpdate({ reason: 'server_restarted' });
    }
  }
  if (Number.isInteger(data?.stateRevision)) {
    state.lastStateRevision = data.stateRevision;
  }
  if (typeof data?.deliveryFingerprint === 'string') {
    state.lastDeliveryFingerprint = data.deliveryFingerprint;
  }
  if (data?.updateStatus?.dismissed === true || !data?.updateStatus?.updateAvailable) {
    state.forceShowUpdateBanner = false;
  }
  state.lastUpdateFingerprint = updateFingerprint(data?.updateStatus);

  if (typeof data.conversationId === 'string') {
    state.conversationId = data.conversationId;
  }
  if (typeof data.workspacePath === 'string') {
    state.workspacePath = data.workspacePath;
  }

  if (state.scope === 'workspace' && !state.workspacePath) {
    state.scope = 'conversation';
  }

  // A background conversation or Pill switch must never reassign an open draft.
  if (!preservePairDraft || (!state.notes.pair.dirty && !state.notes.pair.saving)) resetPairDraft();

  // Sync journal target & pendingReflection dot
  const j = state.journal;
  j.pendingReflection = data.settings?.reflectionSuggestTurns !== 0 && Boolean(data.memorySummary?.pendingReflection);
  if (!j.manualTarget && !sameMemoryTarget(j, data.resolved)) {
    if (hasActiveJournalEdit()) {
      j.manualTarget = true;
    } else {
      setJournalTarget(data.resolved, false);
    }
  }
  if (langChanged) syncInlineJournalDraftFromDom();

  applyStaticI18n();
  renderHeaderAndHero();
  renderUpdateBanner();
  renderStageTab();
  renderLibraryTab();
  renderEditorSelection();
  if (state.market.loaded) {
    renderMarketBrowse();
    if (state.market.view === 'detail' && state.market.detailData) {
      renderMarketDetailView();
    }
  }
  renderJournalTab({ preserveInlineEdit: !langChanged });
  renderSettingsTab();

  if (state.activeTab === 'journal' && !j.bundle && !j.loading) {
    void fetchMemoryBundle({ silent: true });
  }

  // Populate editor backing state cleanly without forcing away from List View
  if (!state.editor.id && !state.editor.isNew) {
    const list = getCardsByKind(state.libKind);
    if (list.length > 0) {
      loadCardIntoEditor(state.libKind, list[0], { enterEditor: false });
    } else {
      startNewCardEditor(state.libKind, { enterEditor: false, focusName: false });
    }
  } else {
    const ed = state.editor;
    const current = !ed.dirty && !ed.saving && !ed.isNew && getCardsByKind(ed.kind).find((c) => c.id === ed.id);
    if (current && current.rawMarkdown !== ed.rawMarkdown) {
      loadCardIntoEditor(ed.kind, current, { enterEditor: false, rawMode: ed.rawMode });
    } else if (langChanged) {
      renderEditorForm();
    }
  }

  if (data.hasPendingIntent) {
    void consumePendingIntent();
  }
  return true;
}

async function fetchBootstrap({ silent = false, preservePairDraft = true } = {}) {
  if (state.syncing) {
    state.pendingResync = true;
    return;
  }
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
    state.workspacePath = wsPath;
    const workspaceEmpty = state.workspaceEmpty;
    const target = { conversationId: convId, workspacePath: wsPath };
    const data = await postApi('/api/bootstrap', target);
    // An unknown path and a confirmed empty workspace both render as ''.
    if (isCurrentChat(target) && workspaceEmpty === state.workspaceEmpty) {
      applyBootstrapData(data, { preservePairDraft });
    } else {
      state.pendingResync = true;
    }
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

function normalizeTabName(raw) {
  const t = String(raw || '').trim().toLowerCase();
  if (t === 'cards' || t === 'library') return 'library';
  if (t === 'stage' || t === 'market' || t === 'journal' || t === 'settings') return t;
  return '';
}

async function applyStudioIntent(intent) {
  if (!intent || typeof intent !== 'object') return;
  const action = typeof intent.action === 'string' ? intent.action.trim() : '';
  const tab = normalizeTabName(intent.tab);

  if (action === 'open_memory_access' && tab === 'settings') {
    openMemoryAccess();
    return;
  }

  if (action === 'open_update') {
    state.updateSnoozedVersion = '';
    state.forceShowUpdateBanner = true;
    renderUpdateBanner();
    const scrollEl = $('studio-scroll');
    if (scrollEl) scrollEl.scrollTop = 0;
    if (!state.bootstrap?.updateStatus?.updateAvailable) {
      void handleCheckForUpdates({ silent: true });
    }
    return;
  }

  if (action === 'open_tab' && tab) {
    switchTab(tab);
    return;
  }

  if (tab === 'library') {
    const kind = intent.kind === 'user' ? 'user' : 'character';
    if (action === 'new') {
      guardUnsavedEditor(() => {
        state.libKind = kind;
        switchTab('library');
        startNewCardEditor(kind, { enterEditor: true, focusName: true });
      });
      return;
    }
    if (action === 'edit') {
      const targetId = typeof intent.id === 'string' ? intent.id.trim() : '';
      openLibraryCard(kind, targetId, { focus: true });
      return;
    }
    if (intent.kind === 'character' || intent.kind === 'user') {
      state.libKind = intent.kind;
    }
    switchTab('library');
    renderLibraryTab();
    return;
  }

  if (tab === 'market') {
    switchTab('market');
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
  if (state.reconnectActive || state.hotReloadInFlight) return;
  if (!isPaneVisible()) return;
  if (state.pendingHotReload && !hasUnsavedDrafts()) {
    performUiReload();
    return;
  }
  if (!state.bootstrap) {
    await fetchBootstrap({ silent: true, preservePairDraft: true });
    return;
  }
  const currentConv = readActiveConversationId();
  const currentWs = await readActiveWorkspacePath({
    timeoutMs: state.workspaceReady ? 100 : 0,
  });
  if (currentConv !== state.conversationId || (currentWs && currentWs !== state.workspacePath) || !isCurrentChat(state.bootstrap)) {
    state.conversationId = currentConv;
    state.workspacePath = currentWs;
    await fetchBootstrap({ silent: true, preservePairDraft: true });
    return;
  }
  try {
    const inJournal = state.activeTab === 'journal';
    const { characterId, userId } = (inJournal ? state.journal : state.bootstrap.resolved) || {};
    // Selectors use an empty value while storage expects null for the default user.
    const memoryTarget = { characterId: characterId || null, userId: userId || null };
    const watchedHistory = recentHistoryPage();
    const sync = await postApi('/api/sync/status', {
      historyKey: watchedHistory ? memoryRequest().libraryKey : undefined,
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      memoryTarget,
    });
    const nextBuildId = typeof sync?.serverBuildId === 'string' ? sync.serverBuildId.trim() : '';
    if (nextBuildId && state.initialServerBuildId && nextBuildId !== state.initialServerBuildId) {
      scheduleUiReloadForUpdate({ reason: 'server_restarted' });
      if (state.hotReloadInFlight) return;
    }
    const nextUpdFp = updateFingerprint(sync?.updateStatus);
    if (sync?.updateStatus) {
      const shouldResetForceShow =
        state.forceShowUpdateBanner &&
        (sync.updateStatus.dismissed === true || !sync.updateStatus.updateAvailable);
      if (nextUpdFp !== state.lastUpdateFingerprint || shouldResetForceShow) {
        state.bootstrap.updateStatus = sync.updateStatus;
        if (sync.updateStatus.dismissed === true || !sync.updateStatus.updateAvailable) {
          state.forceShowUpdateBanner = false;
        }
        state.lastUpdateFingerprint = nextUpdFp;
        renderUpdateBanner();
        renderUpdateControls();
      }
    }
    if (!isCurrentChat(state.bootstrap) || currentConv !== state.conversationId) return;
    if (typeof sync.memoryAccessIssue === 'string' && state.bootstrap.memoryAccessIssue !== sync.memoryAccessIssue) {
      state.bootstrap.memoryAccessIssue = sync.memoryAccessIssue;
      renderAccessNotice();
    }
    const memoryChanged = typeof sync.memoryFingerprint === 'string' &&
      sameMemoryTarget(memoryTarget, state.bootstrap.resolved) &&
      sync.memoryFingerprint !== state.bootstrap.memoryFingerprint;
    if (
      memoryChanged ||
      (typeof sync?.hasPendingDraft === 'boolean' && sync.hasPendingDraft !== Boolean(state.bootstrap.pendingDraft)) ||
      (Number.isInteger(sync?.stateRevision) && sync.stateRevision !== state.lastStateRevision) ||
      (typeof sync?.deliveryFingerprint === 'string' &&
        sync.deliveryFingerprint !== state.lastDeliveryFingerprint)
    ) {
      await fetchBootstrap({ silent: true, preservePairDraft: true });
    }
    const j = state.journal;
    if (inJournal && state.activeTab === 'journal' && !j.loading && sameMemoryTarget(memoryTarget, j) &&
        typeof sync.memoryFingerprint === 'string' && j.fileFingerprint !== sync.memoryFingerprint) {
      await fetchMemoryBundle({ silent: true });
    }
    if (watchedHistory && sync.historyStamp && sync.historyStamp !== watchedHistory.historyStamp &&
        watchedHistory === recentHistoryPage()) {
      void loadMemoryHistory({ background: true });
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

// ---------------- Rendering: Header Bar + Stage Hero Console ----------------
function renderHeaderAndHero() {
  const data = state.bootstrap;
  if (!data) return;
  const resolved = data.resolved || {};
  const paused = Boolean(resolved.paused);
  const charCard = resolved.character || null;
  const userCard = resolved.user || null;
  const isDraftActive = Boolean(resolved.isDraft || resolved.source === 'draft');

  // Row 1 live status dot
  const liveDot = $('header-live-dot');
  if (liveDot) {
    const dotState = paused ? 'paused' : isDraftActive ? 'draft' : resolved.active ? 'active' : 'vanilla';
    liveDot.dataset.state = dotState;
    const names = [charCard?.name, userCard?.name].filter(Boolean);
    liveDot.title = names.length > 0 ? names.join(' × ') : uiT('common.vanillaAgy');
  }

  // Hero Avatar Ambient Aura (Creative 1)
  applyHeroAvatarAura(charCard, paused);

  // Dual avatar / monogram in Hero card
  const avatarHost = $('header-avatars');
  if (avatarHost) {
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
  }

  // Title + source pill
  const names = [charCard?.name, userCard?.name].filter(Boolean);
  const pairLabel = names.length > 0 ? names.join(' × ') : uiT('common.vanillaAgy');
  const pairNameEl = $('header-pair-name');
  if (pairNameEl) {
    const title = paused ? uiT('header.pausedTitle', { pair: pairLabel }) : pairLabel;
    pairNameEl.title = title;
    if (!paused && names.length === 2) {
      // Let the user name wrap as a unit, even if the character name is very long.
      pairNameEl.innerHTML = `<span>${escapeHtml(names[0])}</span><span> × ${escapeHtml(names[1])}</span>`;
    } else {
      pairNameEl.textContent = title;
    }
  }

  const sourcePill = $('header-source-pill');
  if (sourcePill) {
    sourcePill.hidden = !paused && !isDraftActive && resolved.source === 'none';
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

  // Calm subline (raw conversation UUID lives in hover tooltip, never printed visually)
  const subParts = [];
  if (paused) {
    subParts.push(uiT('header.sublinePaused'));
  } else if (!resolved.active) {
    subParts.push(uiT('header.sublineVanilla'));
  }
  if (!state.conversationId) {
    if (isDraftActive) {
      subParts.push(uiT('subline.draftActive'));
    } else {
      subParts.push(uiT('subline.draftInherit'));
    }
  }
  const sublineEl = $('header-subline');
  if (sublineEl) {
    sublineEl.hidden = subParts.length === 0;
    sublineEl.textContent = subParts.join(' · ');
    sublineEl.title = state.conversationId
      ? uiT('stage.scopeConvTooltip', { id: state.conversationId })
      : '';
  }

  // Live token volume pill (Row 1 right)
  const tokens = Number(data.estimatedTokens || 0);
  const chars = Number(data.charCount || 0);
  const level = data.tokenLevel || 'green';
  const dot = $('header-token-dot');
  if (dot) dot.dataset.level = level;
  const tokText = $('header-token-text');
  if (tokText) tokText.textContent = `${tokens} tok`;
  const openPrevBtn = $('btn-open-preview');
  if (openPrevBtn) {
    openPrevBtn.title = uiT('header.previewTooltip', {
      tokens,
      chars,
      budget: getBudgetLabel(level),
    });
  }

  // Hero Pause & Reanchor buttons
  const hasConv = Boolean(state.conversationId);
  const btnPause = $('btn-toggle-pause');
  if (btnPause) {
    btnPause.disabled = !hasConv;
    btnPause.classList.toggle('is-active-warn', paused);
  }
  const pauseLabel = $('pause-btn-label');
  if (pauseLabel) pauseLabel.textContent = paused ? uiT('header.btnResume') : uiT('header.btnPause');

  const btnReanchor = $('btn-reanchor');
  if (btnReanchor) {
    btnReanchor.disabled = !hasConv || !resolved.active;
  }

  // Warnings strip
  const warnings = Array.isArray(resolved.warnings) ? [...resolved.warnings] : [];
  if (ds.state === 'drop_detected' && ds.detail) {
    warnings.push({ message: ds.detail });
  }
  const warnEl = $('warning-strip');
  if (warnEl) {
    if (warnings.length > 0) {
      warnEl.hidden = false;
      warnEl.textContent = warnings.map((w) => w.message).join(uiT('common.listSep'));
    } else {
      warnEl.hidden = true;
      warnEl.textContent = '';
    }
  }

  // Journal pending reflection dot
  const dotEl = $('journal-tab-dot');
  if (dotEl) {
    dotEl.hidden = !state.journal.pendingReflection;
  }

  syncLanguageControls();
  renderUpdateControls();
}

// ---------------- Rendering: Full-Width Update Notification Banner ----------------
function renderUpdateBanner() {
  const banner = $('update-banner');
  if (!banner) return;
  const status = state.bootstrap?.updateStatus || null;
  const hasUpdate = Boolean(status?.updateAvailable && status?.latestVersion);
  const snoozed = Boolean(hasUpdate && state.updateSnoozedVersion === status.latestVersion);
  const shouldShow =
    hasUpdate &&
    (state.forceShowUpdateBanner || (status.shouldNotify !== false && !status.dismissed && !snoozed));

  if (!shouldShow) {
    banner.hidden = true;
    return;
  }

  banner.hidden = false;
  const curVer = status.currentVersion || '';
  const latestVer = status.latestVersion || '';
  const summary = status.summary || null;
  const canAuto = Boolean(status.canAutoUpdate);
  const applying = Boolean(state.updateApplying || status.updateInProgress);
  const releaseUrl = sanitizeExternalUrl(status.releaseUrl, DEFAULT_RELEASES_URL);

  const titleEl = $('update-banner-title');
  if (titleEl) {
    titleEl.textContent = curVer
      ? uiT('update.bannerTitle', { current: curVer, latest: latestVer })
      : uiT('update.bannerTitleSingle', { latest: latestVer });
  }

  const spanEl = $('update-banner-span');
  const versionsSkipped = Number(summary?.versionsSkipped || 0);
  if (spanEl) {
    if (versionsSkipped > 1) {
      spanEl.hidden = false;
      spanEl.textContent = uiT('update.versionsSpan', { count: versionsSkipped });
    } else {
      spanEl.hidden = true;
    }
  }

  const breakingEl = $('update-banner-breaking');
  if (breakingEl) {
    breakingEl.hidden = !summary?.hasBreaking;
  }

  // The updater reserves up to five lines for a single release.
  const listEl = $('update-banner-highlights');
  if (listEl) {
    const items = Array.isArray(summary?.headlineHighlights) ? summary.headlineHighlights.slice(0, 5) : [];
    if (items.length > 0) {
      listEl.innerHTML = items
        .map((item) => {
          const text = typeof item === 'string' ? item : item?.text || '';
          const ver = typeof item === 'object' && item?.version ? String(item.version) : '';
          const showTag = Boolean(summary?.isMultiVersion && ver && ver !== latestVer);
          return `<li>${showTag ? `<span class="update-highlight-ver">v${escapeHtml(ver)}</span>` : ''}${escapeHtml(text)}</li>`;
        })
        .join('');
    } else {
      listEl.innerHTML = `<li>${escapeHtml(uiT('update.fallbackSummary'))}</li>`;
    }
  }

  // Collapsible multi-version details
  const detailsWrap = $('update-banner-details-wrap');
  const detailsSummary = $('update-banner-details-summary');
  const groupedEl = $('update-banner-grouped');
  const grouped = Array.isArray(summary?.groupedDetails) ? summary.groupedDetails : [];
  if (detailsWrap && detailsSummary && groupedEl) {
    if (grouped.length > 1) {
      detailsWrap.hidden = false;
      detailsSummary.textContent = uiT('update.showSkipped', { count: grouped.length });
      groupedEl.innerHTML = grouped
        .map((entry) => {
          const bullets = Array.isArray(entry.highlights) ? entry.highlights : [];
          return `
            <div class="update-grouped-ver-block">
              <div class="update-grouped-ver-head">
                <span>v${escapeHtml(entry.version)}</span>
                ${entry.date ? `<span class="update-grouped-ver-date">${escapeHtml(entry.date)}</span>` : ''}
                ${entry.breaking ? `<span class="update-breaking-badge">${escapeHtml(uiT('update.breakingBadge'))}</span>` : ''}
              </div>
              <ul class="update-grouped-ver-list">
                ${bullets.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
              </ul>
            </div>
          `;
        })
        .join('');
    } else {
      detailsWrap.hidden = true;
      groupedEl.innerHTML = '';
    }
  }

  // Dev repo / non-auto hint
  const devHintEl = $('update-banner-dev-hint');
  if (devHintEl) {
    if (!canAuto) {
      devHintEl.hidden = false;
      devHintEl.textContent =
        status.installMode === 'git'
          ? uiT('update.devRepoHint')
          : status.reason || uiT('update.detailManualFallback');
    } else {
      devHintEl.hidden = true;
      devHintEl.textContent = '';
    }
  }

  // Action buttons
  const applyBtn = $('btn-banner-apply-update');
  const relPrimary = $('link-banner-release-primary');
  const relSecondary = $('link-banner-release-secondary');
  if (applyBtn) {
    applyBtn.hidden = !canAuto;
    applyBtn.disabled = applying;
    applyBtn.textContent = applying ? uiT('update.bannerUpdating') : uiT('update.bannerUpdateNow');
  }
  if (relPrimary) {
    relPrimary.hidden = canAuto;
    relPrimary.href = releaseUrl;
  }
  if (relSecondary) {
    relSecondary.hidden = !canAuto;
    relSecondary.href = releaseUrl;
  }
}

async function handleDismissUpdate({ clear = false } = {}) {
  const status = state.bootstrap?.updateStatus;
  const version = clear ? '' : status?.latestVersion || '';
  if (!clear && !version) return;
  try {
    const res = await postApi('/api/update/dismiss', clear ? { clear: true } : { version });
    if (state.bootstrap) {
      if (res.settings) state.bootstrap.settings = res.settings;
      if (res.updateStatus) {
        state.bootstrap.updateStatus = res.updateStatus;
        state.lastUpdateFingerprint = updateFingerprint(res.updateStatus);
      }
      if (Number.isInteger(res.stateRevision)) {
        state.lastStateRevision = res.stateRevision;
      }
    }
    state.forceShowUpdateBanner = clear;
    if (clear) state.updateSnoozedVersion = '';
    renderUpdateBanner();
    renderUpdateControls();
    showToast(clear ? uiT('update.dismissClearedToast') : uiT('update.dismissedToast', { version }));
  } catch (err) {
    showToast(err?.message || uiT('error.requestFailed', { status: 500 }), true);
  }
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
    const key = state.bootstrap.workspaceBindingKey ?? state.workspacePath;
    return (key && bindings.workspaces?.[key]) || {};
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

function getParentPreviewName(scope, kind) {
  const key = kind === 'character' ? 'characterId' : 'userId';
  const bindings = state.bootstrap?.bindings;
  if (!bindings) return uiT('common.noCardVanilla');

  let id = null;
  if (scope === 'conversation') {
    const ws = getScopeEntry('workspace');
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

// Whisper-Quiet Quick-Switch Dock (auto-hidden when 0 favorites)
function renderFavoritesBar() {
  const host = $('favorites-bar');
  const section = $('favorites-dock-section');
  const favorites = state.bootstrap?.favorites || [];
  const resolved = state.bootstrap?.resolved || {};
  const charCards = getCardsByKind('character');
  const userCards = getCardsByKind('user');

  const addBtn = $('btn-start-add-favorite');
  if (addBtn) addBtn.disabled = favorites.length >= MAX_FAVORITES;

  const countHint = $('favorites-count-hint');
  if (countHint) {
    countHint.textContent = favorites.length > 0 ? uiT('stage.favoritesCount', { count: favorites.length, max: MAX_FAVORITES }) : '';
  }

  if (section) {
    section.hidden = favorites.length === 0;
  }
  if (!host) return;

  if (favorites.length === 0) {
    host.innerHTML = '';
    return;
  }

  host.innerHTML = favorites
    .map((fav) => {
      const isCurrent =
        (fav.characterId || null) === (resolved.characterId || null) &&
        (fav.userId || null) === (resolved.userId || null);
      const charCard = fav.characterId ? charCards.find((c) => c.id === fav.characterId) : null;
      const userCard = fav.userId ? userCards.find((c) => c.id === fav.userId) : null;
      const avatarCard = charCard || userCard || null;
      const applyTitle = escapeHtml(uiT('stage.favApplyTitle', { label: fav.label }));
      const removeAria = escapeHtml(uiT('stage.favRemoveAria', { label: fav.label }));
      const removeTitle = escapeHtml(uiT('stage.favRemoveTitle'));
      return `
        <div class="fav-dock-item ${isCurrent ? 'is-current' : ''}">
          <button type="button" class="fav-dock-btn" data-fav-apply="${escapeHtml(fav.id)}" title="${applyTitle}">
            <span class="fav-dock-avatar-wrap">
              ${renderAvatarCircleHtml(avatarCard, '✦')}
            </span>
            <span class="fav-dock-label">${escapeHtml(fav.label)}</span>
          </button>
          <button type="button" class="fav-dock-del" data-fav-delete="${escapeHtml(fav.id)}" aria-label="${removeAria}" title="${removeTitle}">×</button>
        </div>
      `;
    })
    .join('');
}

function renderStageSpecialPills(kind, containerId) {
  const container = $(containerId);
  if (!container) return;
  const key = kind === 'character' ? 'characterId' : 'userId';
  const selectedVal = getSelectedFieldValue(state.scope, key);
  const pills = [];

  if (state.scope !== 'global') {
    const parentName = getParentPreviewName(state.scope, kind);
    const isSel = selectedVal === INHERIT_SENTINEL;
    const tip = uiT('stage.tileInheritSub', { parent: parentName });
    pills.push(`
      <button type="button" class="special-pill ${isSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="${INHERIT_SENTINEL}" title="${escapeHtml(tip)}" aria-pressed="${isSel ? 'true' : 'false'}">
        ${isSel ? '<span class="special-pill-dot" aria-hidden="true"></span>' : ''}
        <span>${escapeHtml(uiT('stage.inheritShort'))}</span>
      </button>
    `);
  }

  const isNoneSel = selectedVal === null;
  const noneLabel = kind === 'character' ? uiT('stage.vanillaShort') : uiT('stage.noneShort');
  const noneTip = kind === 'character' ? uiT('stage.tileNoCharSub') : uiT('stage.tileNoUserSub');
  pills.push(`
    <button type="button" class="special-pill ${isNoneSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="__none__" title="${escapeHtml(noneTip)}" aria-pressed="${isNoneSel ? 'true' : 'false'}">
      ${isNoneSel ? '<span class="special-pill-dot" aria-hidden="true"></span>' : ''}
      <span>${escapeHtml(noneLabel)}</span>
    </button>
  `);

  container.innerHTML = pills.join('');
}

const CHECK_BADGE_SVG =
  '<span class="tile-check" aria-hidden="true"><svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5" /></svg></span>';

function renderStageGrid(kind, containerId) {
  const container = $(containerId);
  if (!container) return;
  const key = kind === 'character' ? 'characterId' : 'userId';
  const selectedVal = getSelectedFieldValue(state.scope, key);
  const cards = getCardsByKind(kind);

  if (cards.length === 0) {
    const emptyText = kind === 'character' ? uiT('stage.galleryEmptyChar') : uiT('stage.galleryEmptyUser');
    container.innerHTML = `
      <div class="gallery-empty-bar">
        <span>${escapeHtml(emptyText)}</span>
        <button type="button" class="btn-link" data-stage-create-kind="${kind}">${escapeHtml(uiT('stage.createCardLink'))}</button>
      </div>
    `;
    return;
  }

  const fallbackGlyph = kind === 'character' ? uiT('avatar.charGlyph') : uiT('avatar.userGlyph');
  container.innerHTML = cards
    .map((card) => {
      const isSel = selectedVal === card.id;
      const marketPill = card.marketSource
        ? `<span class="mini-pill mini-pill-market">${escapeHtml(uiT('card.marketBadge'))}</span>`
        : '';
      return `
        <button type="button" class="persona-tile ${isSel ? 'is-selected' : ''}" data-bind-kind="${kind}" data-bind-value="${escapeHtml(card.id)}" aria-pressed="${isSel ? 'true' : 'false'}">
          ${isSel ? CHECK_BADGE_SVG : ''}
          <div class="tile-head">
            ${renderAvatarCircleHtml(card, fallbackGlyph)}
            <div class="tile-title-col">
              <div class="tile-name" title="${escapeHtml(card.name)}">${escapeHtml(card.name)}</div>
              ${marketPill ? `<div class="tile-badge-row">${marketPill}</div>` : ''}
            </div>
          </div>
          <div class="tile-tagline">${escapeHtml(card.tagline || uiT('stage.tileDefaultTagline'))}</div>
        </button>
      `;
    })
    .join('');
}

function sameMemoryTarget(a, b) {
  return (a?.characterId || '') === (b?.characterId || '') && (a?.userId || '') === (b?.userId || '');
}

function resetPairDraft() {
  const data = state.bootstrap;
  const { characterId, userId } = data?.resolved || {};
  const target = characterId && userId ? { characterId, userId } : null;
  state.notes.pair = createNoteDraft(data?.pair, target);
}

function renderStageTab() {
  if (!state.bootstrap) return;

  // Zero-state welcome card when 0 characters AND 0 users
  const zeroEl = $('stage-zero-state');
  const isZeroCards = getCardsByKind('character').length === 0 && getCardsByKind('user').length === 0;
  if (zeroEl) {
    zeroEl.hidden = !isZeroCards;
  }
  // On first launch the welcome card already explains how to get started.
  // Keep delivery feedback and the Resume action available in existing chats.
  const hero = $('stage-hero-card');
  if (hero) {
    const { resolved, deliveryStatus } = state.bootstrap;
    hero.hidden = isZeroCards && !resolved?.paused && !resolved?.active && !resolved?.isDraft &&
      deliveryStatus?.state === 'inactive';
  }

  renderFavoritesBar();

  // Layer 2: Scope toolbar
  const draftMode = isDraftScope();
  const hasActiveDraft = Boolean(state.bootstrap?.pendingDraft);
  const convScopeBtn = $('btn-scope-conversation');
  if (convScopeBtn) {
    convScopeBtn.textContent = state.conversationId
      ? uiT('scope.conversation')
      : uiT('scope.newChatDraft');
    convScopeBtn.title = state.conversationId
      ? uiT('stage.scopeConvTooltip', { id: state.conversationId })
      : hasActiveDraft
        ? uiT('scope.draftHintActive')
        : uiT('scope.draftHintEmpty');
  }
  const wsScopeBtn = $('btn-scope-workspace');
  if (wsScopeBtn) {
    wsScopeBtn.title = state.workspacePath
      ? uiT('stage.scopeWsTooltip', { path: state.workspacePath })
      : uiT('scope.wsHintEmpty');
  }
  const globalScopeBtn = $('btn-scope-global');
  if (globalScopeBtn) {
    globalScopeBtn.title = uiT('scope.globalHint');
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

  const captionEl = $('scope-caption');
  if (captionEl) {
    if (state.scope === 'conversation') {
      captionEl.textContent = state.conversationId ? uiT('scope.convCaption') : uiT('scope.draftCaption');
    } else if (state.scope === 'workspace') {
      const wsShort = shortPathName(state.workspacePath);
      captionEl.textContent = wsShort ? `${wsShort} · ${uiT('scope.wsCaption')}` : uiT('scope.wsCaption');
    } else {
      captionEl.textContent = uiT('scope.globalCaption');
    }
  }

  // Layer 3: Section-Header Special Toggles + Pure Persona Galleries
  renderStageSpecialPills('character', 'stage-character-special');
  renderStageSpecialPills('user', 'stage-user-special');
  renderStageGrid('character', 'stage-character-grid');
  renderStageGrid('user', 'stage-user-grid');

  // Pair relationship notes section
  const resolved = state.bootstrap.resolved || {};
  const note = state.notes.pair;
  const hasPair = Boolean(note.target);
  renderNoteControls('pair');
  const pairEmpty = $('pair-empty-hint');
  const pairActive = $('pair-editor-active');
  if (pairEmpty) pairEmpty.hidden = hasPair;
  if (pairActive) pairActive.hidden = !hasPair;
  if (hasPair) {
    const { characterId, userId } = note.target;
    const label = `${getCardName('character', characterId)} × ${getCardName('user', userId)}`;
    const detached = !sameMemoryTarget(note.target, resolved);
    const legacyHint = $('pair-legacy-hint');
    if (legacyHint) legacyHint.hidden = detached || !state.bootstrap.memorySummary?.legacyPair?.unassignedNote;
    const badgeEl = $('pair-summary-badge');
    if (badgeEl) badgeEl.textContent = note.dirty ? uiT('pair.statusUnsaved') : note.text.trim() ? uiT('pair.written') : uiT('pair.blank');
    const actLabel = $('pair-active-label');
    if (actLabel) actLabel.textContent = detached ? uiT('pair.previousDraft', { pair: label }) : label;
    const saveStatus = $('pair-save-status');
    if (saveStatus) {
      saveStatus.textContent = note.dirty
        ? uiT('pair.statusUnsaved')
        : state.bootstrap.pair?.updatedAt
          ? uiT('pair.statusSaved')
          : uiT('pair.statusNotCreated');
    }
  } else {
    const badgeEl = $('pair-summary-badge');
    if (badgeEl) badgeEl.textContent = uiT('pair.needBoth');
  }
}

// ---------------- Rendering: Cards Tab (List <-> Focus Editor) ----------------
function renderLibraryTab() {
  const listView = $('lib-list-view');
  const editorView = $('lib-editor-view');
  if (listView) listView.hidden = state.libView !== 'list';
  if (editorView) editorView.hidden = state.libView !== 'editor';
  renderLibraryList();
}

function renderLibraryList() {
  const kindBtns = document.querySelectorAll('[data-lib-kind]');
  for (const btn of kindBtns) {
    btn.classList.toggle('is-active', btn.dataset.libKind === state.libKind);
  }

  const listEl = $('lib-card-list');
  if (!listEl) return;
  const cards = getCardsByKind(state.libKind);
  const q = state.libSearch.trim().toLowerCase();
  const filtered = q
    ? cards.filter((c) => {
        const hay = `${c.name} ${c.id} ${c.tagline} ${(c.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
    : cards;

  if (filtered.length === 0) {
    if (q) {
      listEl.innerHTML = `<div class="fav-empty">${escapeHtml(uiT('library.emptySearch'))}</div>`;
    } else {
      const isChar = state.libKind === 'character';
      listEl.innerHTML = `
        <div class="welcome-zero-card">
          <p class="welcome-zero-desc">${escapeHtml(isChar ? uiT('zero.libCharDesc') : uiT('zero.libUserDesc'))}</p>
          <div class="welcome-zero-actions">
            ${isChar ? `<button type="button" class="btn-primary btn-sm" data-lib-goto-market="1">${escapeHtml(uiT('zero.exploreMarket'))}</button>` : ''}
            <button type="button" class="${isChar ? 'btn-subtle' : 'btn-primary'} btn-sm" data-lib-create-new="1">${escapeHtml(uiT('zero.createFirst'))}</button>
          </div>
        </div>
      `;
    }
    return;
  }

  const fallbackGlyph = state.libKind === 'character' ? uiT('avatar.charGlyph') : uiT('avatar.userGlyph');
  listEl.innerHTML = filtered
    .map((card) => {
      const hasDirtyDraft =
        state.editor.dirty && !state.editor.isNew && state.editor.kind === state.libKind && state.editor.id === card.id;
      const marketPill = card.marketSource
        ? `<span class="mini-pill mini-pill-market">${escapeHtml(uiT('card.marketBadge'))}</span>`
        : '';
      const estTokens = Number.isFinite(Number(card.estimatedTokens))
        ? Number(card.estimatedTokens)
        : estimateTokensClient(card.body || '');
      const lvl = classifyBudgetClient(estTokens);
      return `
        <button type="button" class="lib-item" data-lib-select="${escapeHtml(card.id)}">
          ${renderAvatarCircleHtml(card, fallbackGlyph)}
          <div class="lib-item-main">
            <div class="lib-item-title">
              <span class="lib-item-name" title="${escapeHtml(card.name)}">${escapeHtml(card.name)}</span>
              ${hasDirtyDraft ? `<span class="dirty-dot" title="${escapeHtml(uiT('editor.unsavedTitle'))}"></span>` : ''}
              ${marketPill}
            </div>
            <div class="lib-item-sub">${escapeHtml(card.tagline || card.id)}</div>
          </div>
          <div class="lib-item-right">
            <span class="token-dot" data-level="${lvl}"></span>
            <span>~${estTokens}</span>
            <svg class="ui-icon lib-item-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 18l6-6-6-6" />
            </svg>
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
  state.libView = 'editor';
  if (state.activeTab !== 'library') {
    switchTab('library');
  } else {
    renderLibraryTab();
  }
  const delEl = $('editor-delete-confirm');
  if (delEl) delEl.hidden = true;
  renderUnsavedConfirmBanner();
  $('editor-unsaved-confirm')?.scrollIntoView?.({ block: 'nearest' });
}

function loadCardIntoEditor(kind, card, { enterEditor = true, rawMode = false } = {}) {
  state.editor = {
    kind,
    id: card.id,
    revision: card.revision,
    isNew: false,
    rawMode,
    name: card.name || '',
    tagline: card.tagline || '',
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
  if (enterEditor) {
    state.libView = 'editor';
  }
  renderEditorForm();
  renderLibraryTab();
}

function startNewCardEditor(kind, { enterEditor = true, focusName = true } = {}) {
  state.editor = {
    kind,
    id: '',
    isNew: true,
    rawMode: false,
    name: '',
    tagline: '',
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
  if (enterEditor) {
    state.libView = 'editor';
  }
  renderEditorForm();
  renderLibraryTab();
  if (enterEditor && focusName) {
    $('field-card-name')?.focus();
  }
}

function renderEditorGhostGuide() {
  const guideEl = $('editor-ghost-guide');
  if (!guideEl) return;
  const guide = getGhostGuide(state.editor.kind);
  guideEl.innerHTML =
    guide.items
      .map(
        (item) =>
          `<div class="ghost-guide-item"><strong>${escapeHtml(item.title)}</strong> ${escapeHtml(item.body)}</div>`,
      )
      .join('') +
    `<div class="ghost-guide-footer">${escapeHtml(guide.footer)}</div>`;
}

function markCardDirty() {
  const ed = state.editor;
  ed.dirty = true;
  ed.editSeq = (ed.editSeq || 0) + 1;
}

function renderEditorSelection() {
  const button = $('btn-use-card');
  if (!button) return;
  const ed = state.editor;
  button.hidden = !ed.id || ed.isNew || ed.dirty || !getCardsByKind(ed.kind).some(c => c.id === ed.id);
  if (button.hidden) return;
  const field = ed.kind === 'character' ? 'characterId' : 'userId';
  const selected = state.bootstrap?.resolved?.[field] === ed.id;
  button.disabled = Boolean(selected || ed.selecting || ed.saving || ed.cloning || ed.deleting);
  button.textContent = uiT(selected ? 'editor.selectedHere'
    : isDraftScope('conversation') ? 'editor.useDraft' : 'editor.useHere');
}

function updateEditorMetrics() {
  const ed = state.editor;
  renderEditorSelection();
  for (const id of ['btn-save-card', 'btn-unsaved-save-continue', 'btn-unsaved-discard',
    'btn-editor-conflict-copy', 'btn-editor-conflict-overwrite', 'btn-editor-conflict-cancel']) {
    const btn = $(id);
    if (btn) btn.disabled = Boolean(ed.saving || ed.cloning);
  }
  const body = ed.body || '';
  const tokens = estimateTokensClient(body);
  const bodyMetric = $('editor-body-metric');
  const rawMetric = $('editor-raw-metric');
  const skelBtn = $('btn-insert-skeleton');
  const dirtyDot = $('editor-dirty-dot');
  const saveStatus = $('editor-save-status');
  if (bodyMetric) bodyMetric.textContent = uiT('editor.metricBody', { chars: body.length, tokens });
  if (rawMetric) rawMetric.textContent = uiT('editor.metricRaw', { chars: (ed.rawMarkdown || '').length });
  if (skelBtn) skelBtn.hidden = Boolean(body.trim());
  if (dirtyDot) dirtyDot.hidden = !ed.dirty;
  if (saveStatus) {
    saveStatus.textContent = ed.dirty
      ? uiT('editor.statusDirty')
      : ed.isNew
        ? uiT('editor.statusNew')
        : uiT('editor.statusSynced');
  }
  const guideEl = $('editor-ghost-guide');
  if (guideEl) {
    guideEl.classList.toggle('is-hidden', body.length > 0);
    $('field-card-body')?.setAttribute('aria-describedby', body.length ? '' : 'editor-ghost-guide');
  }
}

function renderCardConflict() {
  const panel = $('editor-file-conflict');
  if (!panel) return;
  const conflict = state.editor.conflict;
  const current = conflict?.current;
  panel.hidden = !conflict;
  const preview = $('editor-conflict-preview');
  if (preview) preview.textContent = current?.rawMarkdown || '';
  if (!conflict) return;
  $('editor-conflict-message').textContent = uiT(current ? 'editor.fileChanged' : 'editor.fileRemoved');
  $('editor-conflict-details').hidden = !current;
  $('btn-editor-conflict-overwrite').hidden = !current;
}

function handleCardWriteError(ed, err) {
  if (err?.data?.code !== 'ERR_CARD_CHANGED') {
    showToast(err.message, true);
    return;
  }
  if (state.editor === ed) {
    ed.confirmDelete = false;
    ed.pendingAction = null;
    if (ed.dirty || !err.data.current) {
      ed.dirty = true;
      ed.conflict = err.data;
      renderEditorForm();
      $('editor-file-conflict')?.scrollIntoView?.({ block: 'nearest' });
    } else {
      loadCardIntoEditor(ed.kind, err.data.current, { enterEditor: false, rawMode: ed.rawMode });
      showToast(uiT('editor.reviewChanges'), true);
    }
  }
  void fetchBootstrap({ silent: true });
}

function renderEditorForm() {
  const ed = state.editor;
  renderCardConflict();
  const isChar = ed.kind === 'character';

  const kindTag = $('editor-kind-tag');
  const idLabel = $('editor-id-label');
  if (kindTag) kindTag.textContent = isChar ? uiT('card.characterKind') : uiT('card.userKind');
  if (idLabel) idLabel.textContent = ed.isNew ? uiT('editor.newCardId') : ed.id;

  const actions = $('editor-actions');
  if (actions) actions.hidden = ed.isNew;
  const rawBtn = $('btn-editor-raw-toggle');
  if (rawBtn) {
    rawBtn.classList.toggle('is-active', ed.rawMode);
    rawBtn.setAttribute('aria-pressed', String(ed.rawMode));
    rawBtn.disabled = ed.isNew;
  }
  const historyBtn = $('btn-editor-history');
  const shareBtn = $('btn-editor-share');
  const cloneBtn = $('btn-editor-clone');
  const deleteBtn = $('btn-editor-delete');
  if (historyBtn) historyBtn.disabled = ed.isNew;
  if (shareBtn) shareBtn.disabled = ed.isNew;
  if (cloneBtn) cloneBtn.disabled = ed.isNew;
  if (deleteBtn) deleteBtn.disabled = ed.isNew;

  const confirmEl = $('editor-delete-confirm');
  if (confirmEl) confirmEl.hidden = !ed.confirmDelete || ed.isNew;
  const confirmText = $('editor-delete-confirm-text');
  if (confirmText) confirmText.textContent = uiT('editor.deleteConfirm', { name: ed.name || ed.id });
  renderUnsavedConfirmBanner();

  const structView = $('editor-structured-view');
  const rawView = $('editor-raw-view');
  if (structView) structView.hidden = ed.rawMode;
  if (rawView) rawView.hidden = !ed.rawMode;

  const previewCard =
    ed.name || ed.avatar
      ? { id: ed.id || ed.name, name: ed.name || uiT('avatar.newGlyph'), avatarUrl: ed.avatarUrl, updatedAt: ed.updatedAt }
      : null;
  const avPreview = $('editor-avatar-preview');
  if (avPreview) {
    avPreview.innerHTML = renderAvatarCircleHtml(
      previewCard,
      isChar ? uiT('avatar.charGlyph') : uiT('avatar.userGlyph'),
    );
  }
  const clearAvBtn = $('btn-clear-avatar');
  if (clearAvBtn) clearAvBtn.hidden = !ed.avatar;
  const uploadInput = $('input-avatar-file');
  if (uploadInput) uploadInput.disabled = ed.isNew;
  const uploadLabel = $('label-avatar-upload');
  if (uploadLabel) uploadLabel.classList.toggle('is-disabled', ed.isNew);
  const uploadHint = $('avatar-upload-hint');
  if (uploadHint) uploadHint.textContent = ed.isNew ? uiT('editor.avatarHintNew') : uiT('editor.avatarHint');

  const anchorWrap = $('field-anchor-wrap');
  if (anchorWrap) anchorWrap.hidden = !isChar;

  const setVal = (id, v) => {
    const el = $(id);
    if (el && el.value !== v) el.value = v;
  };
  setVal('field-card-name', ed.name);
  setVal('field-card-tagline', ed.tagline);
  setVal('field-card-anchor', ed.anchor);
  setVal('field-card-tags', ed.tagsText);
  setVal('field-card-body', ed.body);
  setVal('field-card-raw', ed.rawMarkdown);

  renderEditorGhostGuide();
  updateEditorMetrics();
}

// ---------------- Card Backup History Modal (Creative 2) ----------------
function closeHistoryModal() {
  state.history.open = false;
  const modal = $('history-modal');
  if (modal) modal.hidden = true;
}

function renderHistoryModal() {
  const h = state.history;
  const listEl = $('history-backup-list');
  const previewBox = $('history-preview-box');
  const previewLabel = $('history-preview-label');
  const previewText = $('history-preview-text');
  const restoreBtn = $('btn-history-restore');

  if (listEl) {
    if (h.loading) {
      listEl.innerHTML = `<div class="fav-empty">${escapeHtml(uiT('history.loading'))}</div>`;
    } else if (h.backups.length === 0) {
      listEl.innerHTML = `<div class="fav-empty">${escapeHtml(uiT('history.empty'))}</div>`;
    } else {
      listEl.innerHTML = h.backups
        .map((bk) => {
          const isSel = bk.fileName === h.selectedFile;
          return `
            <button type="button" class="history-item ${isSel ? 'is-selected' : ''}" data-backup-file="${escapeHtml(bk.fileName)}">
              <span class="history-item-time">${escapeHtml(formatDateTime(bk.createdAt || bk.mtimeMs))}</span>
              <span class="history-item-meta">${escapeHtml(formatBytes(bk.size))}</span>
            </button>
          `;
        })
        .join('');
    }
  }

  if (previewBox) {
    previewBox.hidden = !h.selectedFile;
  }
  if (previewLabel && h.selectedFile) {
    previewLabel.textContent = h.selectedFile;
  }
  if (previewText) {
    previewText.textContent = h.previewMarkdown || uiT('history.previewLoading');
  }
  if (restoreBtn) {
    restoreBtn.disabled = h.restoring || !h.selectedFile || !h.previewMarkdown;
    restoreBtn.textContent = h.restoring ? uiT('history.restoring') : uiT('history.restoreBtn');
  }
}

async function openHistoryModal() {
  const ed = state.editor;
  if (ed.isNew || !ed.id) return;
  const modal = $('history-modal');
  if (!modal) return;
  const history = state.history = {
    open: true,
    loading: true,
    restoring: false,
    backups: [],
    selectedFile: '',
    previewMarkdown: '',
  };
  const subEl = $('history-modal-sub');
  if (subEl) subEl.textContent = `${ed.name || ed.id} (${ed.id})`;
  modal.hidden = false;
  renderHistoryModal();

  try {
    const res = await postApi('/api/cards/backups', { kind: ed.kind, id: ed.id });
    if (state.history !== history || !history.open) return;
    state.history.backups = Array.isArray(res.backups) ? res.backups : [];
    state.history.loading = false;
    renderHistoryModal();
    if (state.history.backups.length > 0) {
      void selectBackupSnapshot(state.history.backups[0].fileName);
    }
  } catch (err) {
    if (state.history !== history || !history.open) return;
    state.history.loading = false;
    renderHistoryModal();
    showToast(err?.message || uiT('history.loadFailed'), true);
  }
}

async function selectBackupSnapshot(fileName) {
  const ed = state.editor;
  const history = state.history;
  if (!fileName || ed.isNew || !ed.id || history.restoring) return;
  state.history.selectedFile = fileName;
  state.history.previewMarkdown = '';
  renderHistoryModal();
  try {
    const res = await postApi('/api/cards/backups', {
      kind: ed.kind,
      id: ed.id,
      previewFile: fileName,
    });
    if (state.history !== history || !history.open || history.selectedFile !== fileName) return;
    const prev = res.preview;
    state.history.previewMarkdown =
      typeof prev === 'string'
        ? prev
        : prev?.rawMarkdown || prev?.content || prev?.body || '';
    renderHistoryModal();
  } catch (err) {
    if (state.history !== history || !history.open || history.selectedFile !== fileName) return;
    showToast(err?.message || uiT('history.loadFailed'), true);
  }
}

async function handleRestoreBackup() {
  const ed = state.editor;
  const history = state.history;
  const fileName = history.selectedFile;
  if (ed.isNew || !ed.id || !fileName || !history.previewMarkdown || history.restoring) return;
  history.restoring = true;
  renderHistoryModal();
  try {
    const res = await postApi('/api/cards/restore', {
      kind: ed.kind,
      id: ed.id,
      expectedRevision: ed.revision,
      fileName,
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
    });
    if (isCurrentChat(res.bootstrap)) {
      applyBootstrapData(res.bootstrap, { preservePairDraft: true });
    } else {
      await fetchBootstrap({ silent: true });
    }
    if (res.card && state.editor === ed && !ed.dirty) {
      loadCardIntoEditor(ed.kind, res.card, { enterEditor: false, rawMode: ed.rawMode });
    }
    if (state.history === history) closeHistoryModal();
    showToast(uiT('history.restoredToast'));
  } catch (err) {
    if (err?.data?.code === 'ERR_CARD_CHANGED' && state.history === history) closeHistoryModal();
    handleCardWriteError(ed, err);
  } finally {
    history.restoring = false;
    if (state.history === history) renderHistoryModal();
  }
}

// ---------------- Export / Market Submission Modal (Creative 3) ----------------
function closeShareModal() {
  state.share.open = false;
  const modal = $('share-modal');
  if (modal) modal.hidden = true;
}

function renderShareModal() {
  const sh = state.share;
  const userCard = sh.kind === 'user';
  const title = $('share-modal-title');
  if (title) title.textContent = uiT(userCard ? 'share.userTitle' : 'share.title');
  const note = $('share-user-note');
  if (note) note.hidden = !userCard;
  const bar = $('share-mode-bar');
  if (bar) bar.hidden = userCard;
  if (bar && typeof bar.querySelectorAll === 'function') {
    bar.querySelectorAll('[data-share-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.shareTab === sh.activeTab);
    });
  }
  const mdPane = $('share-pane-markdown');
  const subPane = $('share-pane-submission');
  if (mdPane) mdPane.hidden = sh.activeTab !== 'markdown';
  if (subPane) subPane.hidden = sh.activeTab !== 'submission';

  const b = sh.bundle;
  if (!b) return;
  const fnEl = $('share-md-filename');
  const mdEl = $('share-md-content');
  const metaEl = $('share-meta-content');
  const dirEl = $('share-submission-dir');
  const guideLink = $('link-share-submit-guide');

  if (fnEl) fnEl.textContent = b.suggestedFilename || `card.${b.lang || 'en'}.md`;
  if (mdEl) mdEl.textContent = b.pureMarkdown || '';
  if (metaEl) metaEl.textContent = b.metaJson || '';
  if (dirEl) {
    dirEl.textContent = b.avatarFilename
      ? uiT('share.dirHintAvatar', {
          file: b.suggestedFilename || 'card.md',
          avatar: b.avatarFilename,
          dir: b.suggestedDirectory || `cards/characters/${b.id}`,
        })
      : uiT('share.dirHint', {
          file: b.suggestedFilename || 'card.md',
          dir: b.suggestedDirectory || `cards/characters/${b.id}`,
        });
  }
  if (guideLink) {
    guideLink.href = sanitizeExternalUrl(b.submitGuideUrl, DEFAULT_SUBMIT_GUIDE_URL);
  }
}

async function openShareModal() {
  const ed = state.editor;
  if (ed.isNew || !ed.id) return;
  const modal = $('share-modal');
  if (!modal) return;
  const share = state.share = {
    kind: ed.kind,
    open: true,
    loading: true,
    activeTab: 'markdown',
    bundle: null,
  };
  const subEl = $('share-modal-sub');
  if (subEl) subEl.textContent = `${ed.name || ed.id} (${ed.id})`;
  const mdEl = $('share-md-content');
  if (mdEl) mdEl.textContent = uiT('common.loading');
  for (const id of ['share-md-filename', 'share-meta-content', 'share-submission-dir']) {
    if ($(id)) $(id).textContent = '';
  }
  modal.hidden = false;
  renderShareModal();

  try {
    const res = await postApi('/api/cards/export-bundle', {
      kind: ed.kind,
      id: ed.id,
    });
    if (state.share !== share || !share.open) return;
    state.share.bundle = res.bundle || null;
    state.share.loading = false;
    renderShareModal();
  } catch (err) {
    if (state.share !== share || !share.open) return;
    state.share.loading = false;
    showToast(err?.message || uiT('share.loadFailed'), true);
    closeShareModal();
  }
}

// ---------------- Soul Market Tab ----------------
function normalizeVariantLang(lang) {
  const s = String(lang || '').trim();
  if (!s) return '';
  const l = s.toLowerCase();
  if (l === 'zh' || l.startsWith('zh-') || l.startsWith('zh_')) return 'zh-CN';
  if (l === 'ja' || l === 'jp' || l.startsWith('ja-') || l.startsWith('ja_')) return 'ja';
  if (l === 'en' || l.startsWith('en-') || l.startsWith('en_')) return 'en';
  return s.replace(/_/g, '-');
}

function findMatchingCardLang(langs, target) {
  if (!target || !Array.isArray(langs) || langs.length === 0) return null;
  const targetLower = String(target).toLowerCase();
  for (const l of langs) {
    if (String(l).toLowerCase() === targetLower) return l;
  }
  const targetNorm = normalizeVariantLang(target).toLowerCase();
  for (const l of langs) {
    if (normalizeVariantLang(l).toLowerCase() === targetNorm) return l;
  }
  return null;
}

function resolveMarketDisplayVariant(card, uiLang, allLanguages) {
  const langs = Array.isArray(card?.languages) && card.languages.length > 0
    ? card.languages
    : Object.keys(card?.variants || {});
  if (langs.length === 0) return null;

  const direct = findMatchingCardLang(langs, uiLang);
  if (direct) {
    return { lang: direct, variant: card.variants?.[direct] || {}, matchedUiLang: true, languages: langs };
  }
  if (!allLanguages) return null;

  const order = [...MARKET_FALLBACK_ORDER, ...langs];
  for (const cand of order) {
    const found = findMatchingCardLang(langs, cand);
    if (found) {
      return { lang: found, variant: card.variants?.[found] || {}, matchedUiLang: false, languages: langs };
    }
  }
  return null;
}

function getFilteredSortedMarketCards() {
  const m = state.market;
  const uiLang = getUiLang();
  const qTokens = m.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cat = m.category || 'all';
  const matched = [];

  for (const card of m.cards) {
    const display = resolveMarketDisplayVariant(card, uiLang, m.allLanguages);
    if (!display) continue;
    if (cat === 'featured') {
      if (!(card.featured || card.tier === 'official')) continue;
    } else if (cat !== 'all') {
      if (String(card.category || '').toLowerCase() !== cat) continue;
    }
    if (qTokens.length > 0) {
      const hay = [
        card.id,
        card.category,
        card.tier,
        display.variant?.name,
        display.variant?.tagline,
        display.variant?.summary,
        card.author?.name,
        card.author?.github,
        ...(Array.isArray(card.tags) ? card.tags : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!qTokens.every((t) => hay.includes(t))) continue;
    }
    matched.push({ card, display });
  }

  const ts = (iso) => {
    const n = Date.parse(iso || '');
    return Number.isFinite(n) ? n : 0;
  };

  matched.sort((a, b) => {
    const tierDiff = Number(b.card.tier === 'official') - Number(a.card.tier === 'official');
    if (tierDiff !== 0) return tierDiff;

    if (m.sort === 'likes') {
      const diff = (b.card.stats?.likes || 0) - (a.card.stats?.likes || 0);
      if (diff !== 0) return diff;
      return ts(b.card.updatedAt) - ts(a.card.updatedAt);
    }
    if (m.sort === 'newest') {
      const timeA = ts(a.card.updatedAt) || ts(a.card.createdAt);
      const timeB = ts(b.card.updatedAt) || ts(b.card.createdAt);
      if (timeB !== timeA) return timeB - timeA;
      const createdDiff = ts(b.card.createdAt) - ts(a.card.createdAt);
      if (createdDiff !== 0) return createdDiff;
      const likesDiff = (Number(b.card.stats?.likes) || 0) - (Number(a.card.stats?.likes) || 0);
      if (likesDiff !== 0) return likesDiff;
      return String(a.card.id || '').localeCompare(String(b.card.id || ''));
    }
    if (m.sort === 'lightweight') {
      const ta = Number(a.display.variant?.estimatedTokens || 999999);
      const tb = Number(b.display.variant?.estimatedTokens || 999999);
      if (ta !== tb) return ta - tb;
      return (b.card.stats?.likes || 0) - (a.card.stats?.likes || 0);
    }
    // recommended: featured within each tier -> likes -> updatedAt
    const featA = Number(Boolean(a.card.featured));
    const featB = Number(Boolean(b.card.featured));
    if (featB !== featA) return featB - featA;
    const likesDiff = (b.card.stats?.likes || 0) - (a.card.stats?.likes || 0);
    if (likesDiff !== 0) return likesDiff;
    return ts(b.card.updatedAt) - ts(a.card.updatedAt);
  });

  return matched;
}

function renderMarketTabVisibility() {
  const browseEl = $('market-browse-view');
  const detailEl = $('market-detail-view');
  if (browseEl) browseEl.hidden = state.market.view !== 'browse';
  if (detailEl) detailEl.hidden = state.market.view !== 'detail';
}

function renderMarketBrowse() {
  renderMarketTabVisibility();
  const m = state.market;

  // Offline / stale cache banner
  const cacheBanner = $('market-cache-banner');
  const cacheText = $('market-cache-text');
  if (cacheBanner) {
    const showCache = Boolean(m.loaded && (m.offline || (m.fromCache && m.stale)));
    cacheBanner.hidden = !showCache;
    if (cacheText && showCache) {
      cacheText.textContent = m.offline ? uiT('market.cacheBannerStale') : uiT('market.cacheBanner');
    }
  }

  // Toolbar state
  const refreshBtn = $('btn-market-refresh');
  if (refreshBtn) {
    refreshBtn.disabled = m.loading;
    refreshBtn.classList.toggle('is-spinning', m.loading);
  }
  const allLangBtn = $('btn-market-all-langs');
  if (allLangBtn) {
    allLangBtn.classList.toggle('is-active', m.allLanguages);
    allLangBtn.setAttribute('aria-pressed', m.allLanguages ? 'true' : 'false');
  }
  syncMarketSortControls();
  const catBar = $('market-category-bar');
  if (catBar && typeof catBar.querySelectorAll === 'function') {
    catBar.querySelectorAll('[data-market-cat]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.marketCat === m.category);
    });
  }

  const listEl = $('market-card-list');
  if (!listEl) return;

  if (m.loading && m.cards.length === 0) {
    listEl.innerHTML =
      '<div class="market-skeleton-card"></div><div class="market-skeleton-card"></div><div class="market-skeleton-card"></div>';
    return;
  }

  if (m.error && m.cards.length === 0) {
    listEl.innerHTML = `
      <div class="market-empty-card">
        <div>${escapeHtml(uiT('market.loadError'))}</div>
        <div class="field-caption">${escapeHtml(m.error)}</div>
        <button type="button" class="btn-primary btn-xs" data-market-retry="1">${escapeHtml(uiT('common.retry'))}</button>
      </div>
    `;
    return;
  }

  const rows = getFilteredSortedMarketCards();
  if (rows.length === 0) {
    const showAllCta = !m.allLanguages && m.cards.length > 0;
    listEl.innerHTML = `
      <div class="market-empty-card">
        <div>${escapeHtml(showAllCta ? uiT('market.emptyLangFilter') : uiT('market.emptyCatalog'))}</div>
        ${
          showAllCta
            ? `<button type="button" class="btn-primary btn-xs" data-market-enable-all-langs="1">${escapeHtml(uiT('market.showAllLangsBtn'))}</button>`
            : ''
        }
      </div>
    `;
    return;
  }

  const uiLang = getUiLang();
  listEl.innerHTML = rows
    .map(({ card, display }) => {
      const name = display.variant?.name || card.id;
      const summary = display.variant?.summary || display.variant?.tagline || '';
      const estTokens = Number(display.variant?.estimatedTokens || 0);
      const budgetLvl = display.variant?.budgetLevel || classifyBudgetClient(estTokens);
      const likes = Number(card.stats?.likes || 0);
      const adoption = card.adoption || {};

      const tierOrAuthor =
        card.tier === 'official'
          ? `<span class="mini-pill mini-pill-market">${escapeHtml(uiT('market.officialBadge'))}</span>`
          : card.author?.github || card.author?.name
            ? `<span class="market-author-badge">@${escapeHtml(card.author.github || card.author.name)}</span>`
            : '';

      let statusPill = '';
      if (adoption.adopted && adoption.hasUpdate) {
        statusPill = `<span class="mini-pill mini-pill-accent">${escapeHtml(uiT('market.updateBadge', { version: card.version }))}</span>`;
      } else if (adoption.adopted) {
        statusPill = `<span class="mini-pill mini-pill-ok">${escapeHtml(uiT('market.adoptedBadge'))}</span>`;
      }

      const langChips = (display.languages || [])
        .map((l) => {
          const isMatched = normalizeVariantLang(l) === uiLang;
          return `<span class="lang-chip ${isMatched ? 'is-matched' : ''}">${escapeHtml(formatLangChip(l))}</span>`;
        })
        .join('');

      return `
        <button type="button" class="market-card-row" data-market-open="${escapeHtml(card.key)}" data-market-lang="${escapeHtml(display.lang)}">
          ${renderMarketAvatarHtml(card, name)}
          <div class="market-card-main">
            <div class="market-card-head">
              <span class="market-card-name">${escapeHtml(name)}</span>
              ${tierOrAuthor}
              ${statusPill}
            </div>
            <div class="market-card-summary">${escapeHtml(summary)}</div>
            <div class="market-card-foot">
              <div class="market-lang-pills">${langChips}</div>
              <div class="market-card-metrics">
                <span class="market-metric-item">
                  <svg class="ui-icon" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M7 10v12" />
                    <path d="M15 5.88L14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88z" />
                  </svg>
                  <span>${likes}</span>
                </span>
                <span class="market-metric-item">
                  <span class="token-dot" data-level="${escapeHtml(budgetLvl)}"></span>
                  <span>~${estTokens}</span>
                </span>
              </div>
            </div>
          </div>
        </button>
      `;
    })
    .join('');
}

async function fetchMarketCatalog({ forceRefresh = false, silent = false } = {}) {
  const m = state.market;
  if (m.loading) return;
  m.loading = true;
  m.error = '';
  renderMarketBrowse();
  try {
    const res = await postApi(
      '/api/market/catalog',
      { forceRefresh: Boolean(forceRefresh) },
      { timeoutMs: MARKET_API_TIMEOUT_MS, allowSoftFail: true },
    );
    if (res.ok === false) {
      m.error = res.error || uiT('market.loadError');
      if (!silent) showToast(m.error, true);
    } else {
      m.loaded = true;
      m.catalog = res.catalog || null;
      m.cards = Array.isArray(res.cards) ? res.cards : Array.isArray(res.catalog?.cards) ? res.catalog.cards : [];
      m.fromCache = Boolean(res.fromCache);
      m.stale = Boolean(res.stale);
      m.offline = Boolean(res.offline);
      m.warning = res.warning || '';
      m.error = '';
    }
  } catch (err) {
    m.error = err?.message || uiT('market.loadError');
    if (!silent) showToast(m.error, true);
  } finally {
    m.loading = false;
    renderMarketBrowse();
  }
}

function renderMarketDetailView() {
  renderMarketTabVisibility();
  const m = state.market;
  const badgesEl = $('market-detail-badges');
  const contentEl = $('market-detail-content');
  const actionsEl = $('market-detail-actions');
  if (!contentEl || !actionsEl) return;

  const catalogCard = m.cards.find((c) => c.key === m.detailKey) || null;
  const detail = m.detailData;
  const card = detail?.card || catalogCard;

  if (m.detailError) {
    if (badgesEl) badgesEl.innerHTML = '';
    contentEl.innerHTML = `<div class="market-empty-card" role="alert">${escapeHtml(m.detailError)}</div>`;
    actionsEl.innerHTML = `<button type="button" class="btn-primary btn-sm" data-market-retry-detail>${escapeHtml(uiT('common.retry'))}</button>`;
    return;
  }
  if (!card) {
    if (badgesEl) badgesEl.innerHTML = '';
    contentEl.innerHTML = `<div class="market-empty-card">${escapeHtml(uiT('market.detailLoading'))}</div>`;
    actionsEl.innerHTML = '';
    return;
  }

  const activeLang = detail?.lang || m.detailLang || card.defaultLanguage || 'en';
  const variant = detail?.variant || card.variants?.[activeLang] || {};
  const languages = Array.isArray(detail?.languages) && detail.languages.length > 0
    ? detail.languages
    : Array.isArray(card.languages) && card.languages.length > 0
      ? card.languages
      : [activeLang];
  const adoption = detail?.adoption || card.adoption || {};
  const displayName = detail?.parsed?.meta?.name || variant.name || card.id;
  const tagline = detail?.parsed?.meta?.tagline || variant.tagline || variant.summary || '';
  const estTokens = Number(detail?.estimatedTokens || variant.estimatedTokens || 0);
  const budgetLvl = detail?.budgetLevel || variant.budgetLevel || classifyBudgetClient(estTokens);
  const likes = Number(card.stats?.likes || 0);
  const discussionUrl = sanitizeExternalUrl(card.stats?.discussionUrl, DEFAULT_DISCUSSIONS_URL);
  const authorUrl = sanitizeExternalUrl(card.author?.url, card.author?.github ? `https://github.com/${encodeURIComponent(card.author.github)}` : '');
  const avatarCardObj = { ...card, avatarProxyUrl: detail?.avatarProxyUrl || card.avatarProxyUrl || '' };

  if (badgesEl) {
    badgesEl.innerHTML = [
      card.tier === 'official' ? `<span class="mini-pill mini-pill-market">${escapeHtml(uiT('market.officialBadge'))}</span>` : '',
      `<span class="mini-pill">v${escapeHtml(card.version || '1.0.0')}</span>`,
    ]
      .filter(Boolean)
      .join('');
  }

  const authorHtml = card.author?.name || card.author?.github
    ? authorUrl
      ? `<a href="${escapeHtml(authorUrl)}" target="_blank" rel="noopener noreferrer">@${escapeHtml(card.author.github || card.author.name)}</a>`
      : `<span>@${escapeHtml(card.author.github || card.author.name)}</span>`
    : '';

  const creditParts = [];
  if (card.license) {
    creditParts.push(`<div><strong>${escapeHtml(uiT('market.licenseLabel'))}:</strong> ${escapeHtml(card.license)}</div>`);
  }
  if (card.avatar?.credit || card.avatar?.creditNote) {
    const creditText = [card.avatar.credit, card.avatar.creditNote].filter(Boolean).join(' · ');
    creditParts.push(`<div><strong>${escapeHtml(uiT('market.avatarCreditLabel'))}:</strong> ${escapeHtml(creditText)}</div>`);
  }
  if (Array.isArray(card.inspirations) && card.inspirations.length > 0) {
    const links = card.inspirations
      .map((insp) => {
        const safeHref = sanitizeExternalUrl(insp.url);
        return safeHref
          ? `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(insp.name)}</a>`
          : escapeHtml(insp.name);
      })
      .join(', ');
    creditParts.push(`<div><strong>${escapeHtml(uiT('market.inspirationsLabel'))}:</strong> ${links}</div>`);
  }

  const tagsHtml = Array.isArray(card.tags) && card.tags.length > 0
    ? `<div class="market-detail-tags">${card.tags.map((t) => `<span class="mini-pill">#${escapeHtml(t)}</span>`).join('')}</div>`
    : '';

  const langTabsHtml = languages
    .map(
      (l) =>
        `<button type="button" class="cat-pill ${l === activeLang ? 'is-active' : ''}" aria-pressed="${l === activeLang}" data-detail-lang="${escapeHtml(l)}">${escapeHtml(formatLangDisplayName(l))}</button>`,
    )
    .join('');

  const promptContent = m.detailLoading
    ? uiT('market.detailLoading')
    : detail?.rawMarkdown || detail?.parsed?.body || '';

  contentEl.innerHTML = `
    <div class="market-detail-hero">
      <div class="market-detail-profile">
        ${renderMarketAvatarHtml(avatarCardObj, displayName, 'is-lg')}
        <div class="market-detail-titles">
          <h3 class="market-detail-name">${escapeHtml(displayName)}</h3>
          <div class="market-detail-tagline">${escapeHtml(tagline)}</div>
          <div class="market-detail-meta-row">
            ${authorHtml}
            <span>👍 ${likes}</span>
            <span class="market-metric-item"><span class="token-dot" data-level="${escapeHtml(budgetLvl)}"></span>~${estTokens} tok</span>
          </div>
        </div>
      </div>
      ${tagsHtml}
      ${creditParts.length > 0 ? `<div class="market-detail-credits">${creditParts.join('')}</div>` : ''}
    </div>

    <div class="market-detail-lang-bar" role="group">
      ${langTabsHtml}
    </div>

    <div class="market-prompt-card">
      <div class="editor-mini-bar">
        <span class="preview-label">${escapeHtml(uiT('market.promptPreview'))}</span>
        <div class="market-prompt-actions">
          <button type="button" class="btn-subtle btn-xs" id="btn-market-copy-prompt" ${m.detailLoading ? 'disabled' : ''}>${escapeHtml(uiT('common.copy'))}</button>
          <a class="btn-subtle btn-xs" href="${escapeHtml(discussionUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(uiT('market.upvoteDiscuss'))}</a>
        </div>
      </div>
      <pre class="preview-pre" tabindex="0">${escapeHtml(promptContent)}</pre>
    </div>
  `;

  // Actions sit outside the scrollable preview.
  const busy = m.adopting || m.detailLoading;
  const canCleanUpdate = Boolean(adoption.adopted && adoption.hasUpdate && !adoption.locallyModified);
  if (canCleanUpdate) {
    actionsEl.innerHTML = `
      <button type="button" class="btn-subtle btn-sm" data-market-adopt="bind" ${busy ? 'disabled' : ''}>
        ${escapeHtml(uiT('market.adoptAndUse'))}
      </button>
      <button type="button" class="btn-primary btn-sm" data-market-adopt="update" ${busy ? 'disabled' : ''}>
        ${escapeHtml(m.adopting ? uiT('market.updating') : uiT('market.updateNow', { version: card.version }))}
      </button>
    `;
  } else {
    actionsEl.innerHTML = `
      <button type="button" class="btn-subtle btn-sm" data-market-adopt="library" ${busy ? 'disabled' : ''}>
        ${escapeHtml(m.adopting ? uiT('market.adopting') : uiT('market.adoptLibrary'))}
      </button>
      <button type="button" class="btn-primary btn-sm" data-market-adopt="bind" ${busy ? 'disabled' : ''}>
        ${escapeHtml(m.adopting ? uiT('market.adopting') : uiT('market.adoptAndUse'))}
      </button>
    `;
  }
}

async function openMarketDetail(key, preferredLang = '') {
  const m = state.market;
  const request = ++m.detailRequest;
  const changedCard = m.detailKey !== key;
  m.view = 'detail';
  m.detailKey = key;
  m.detailLang = preferredLang || getUiLang();
  m.detailData = null;
  m.detailError = '';
  m.detailLoading = true;
  renderMarketDetailView();
  if (changedCard) {
    const scrollEl = $('studio-scroll');
    const contentEl = $('market-detail-content');
    if (scrollEl) scrollEl.scrollTop = 0;
    if (contentEl) contentEl.scrollTop = 0;
  }

  try {
    const res = await postApi(
      '/api/market/card-detail',
      { key, lang: m.detailLang },
      { timeoutMs: MARKET_API_TIMEOUT_MS, allowSoftFail: true },
    );
    if (m.detailRequest !== request) return;
    if (res.ok === false) {
      m.detailError = res.error || uiT('error.requestFailed', { status: 500 });
    } else {
      m.detailData = res;
      if (res.lang) m.detailLang = res.lang;
    }
  } catch (err) {
    if (m.detailRequest !== request) return;
    m.detailError = err?.message || uiT('error.requestFailed', { status: 500 });
  } finally {
    if (m.detailRequest === request) {
      m.detailLoading = false;
      renderMarketDetailView();
    }
  }
}

function openConflictModal(conflictInfo, onResolve) {
  state.market.conflict = { info: conflictInfo, onResolve };
  const modal = $('market-conflict-modal');
  const descEl = $('market-conflict-desc');
  const copyBtn = $('btn-conflict-copy');
  if (!modal) return;
  const localId = conflictInfo.localId || '';
  const suggested = conflictInfo.suggestedCopyId || `${localId}-2`;
  const reason = conflictInfo.reason || 'existing_local_card';
  if (descEl) {
    if (reason === 'locally_modified') {
      descEl.textContent = uiT('market.conflictLocallyModified', { id: localId });
    } else if (reason === 'different_source') {
      descEl.textContent = uiT('market.conflictDifferentSource', { id: localId });
    } else {
      descEl.textContent = uiT('market.conflictExisting', { id: localId });
    }
  }
  if (copyBtn) {
    copyBtn.textContent = uiT('market.conflictSaveCopy', { id: suggested });
  }
  modal.hidden = false;
}

function closeConflictModal() {
  state.market.conflict = null;
  const modal = $('market-conflict-modal');
  if (modal) modal.hidden = true;
}

async function executeMarketAdopt({ key, lang, expectedPreviewId, bindNow = false, conflictStrategy = '', copyId = '' }) {
  const m = state.market;
  if (m.adopting) return;
  const request = m.detailRequest;
  m.adopting = true;
  renderMarketDetailView();
  try {
    const res = await postChatAction(
      '/api/market/adopt',
      {
        key,
        lang,
        expectedPreviewId,
        bindNow: Boolean(bindNow),
        ...(conflictStrategy ? { conflictStrategy } : {}),
        ...(copyId ? { copyId } : {}),
      },
      { timeoutMs: MARKET_API_TIMEOUT_MS, allowSoftFail: true },
    );
    if (!res) return;

    if (res.code === 'ERR_PREVIEW_CHANGED') {
      if (m.detailRequest === request) void openMarketDetail(key, lang);
      showToast(uiT('market.previewChanged'), true);
      return;
    }
    if (res.conflict) {
      if (m.detailRequest !== request) return;
      m.adopting = false;
      renderMarketDetailView();
      openConflictModal(res, (strategy) => {
        closeConflictModal();
        void executeMarketAdopt({
          key,
          lang,
          expectedPreviewId,
          bindNow,
          conflictStrategy: strategy,
          copyId: strategy === 'copy' ? res.suggestedCopyId || '' : '',
        });
      });
      return;
    }

    if (res.ok === false) {
      throw new Error(res.error || uiT('error.requestFailed', { status: 400 }));
    }

    if (res.bootstrap) {
      applyBootstrapData(res.bootstrap, { preservePairDraft: true });
    } else {
      await fetchBootstrap({ silent: true });
    }

    const cardName = res.card?.name || res.localId || key;
    if (bindNow) {
      showToast(uiT('market.adoptedBoundToast', { name: cardName }) + getMarketBindingSuffix());
    } else if (res.action === 'update') {
      showToast(uiT('market.updatedToast', { name: cardName, version: res.version || '' }));
    } else {
      showToast(uiT('market.adoptedToast', { name: cardName }));
    }

    // Refresh catalog adoption state and detail view
    void fetchMarketCatalog({ forceRefresh: false, silent: true }).then(() => {
      if (m.view === 'detail' && m.detailKey === key && m.detailRequest === request) {
        void openMarketDetail(key, lang);
      }
    });
  } catch (err) {
    showToast(err?.message || uiT('error.requestFailed', { status: 500 }), true);
  } finally {
    m.adopting = false;
    renderMarketDetailView();
  }
}

// ---------------- GitHub URL Preflight Import Modal ----------------
function createImportDraft(open = false) {
  return {
    open,
    request: 0,
    url: '',
    loading: false,
    importing: false,
    error: '',
    preflight: null,
    selectedLang: '',
  };
}

function openImportModal() {
  state.market.importModal = createImportDraft(true);
  const modal = $('market-import-modal');
  const input = $('input-market-import-url');
  if (input) input.value = '';
  if (modal) modal.hidden = false;
  renderImportModal();
  input?.focus();
}

function closeImportModal() {
  state.market.importModal.open = false;
  const modal = $('market-import-modal');
  if (modal) modal.hidden = true;
}

function renderImportModal() {
  const im = state.market.importModal;
  const input = $('input-market-import-url');
  if (input) input.disabled = im.importing;
  const preBtn = $('btn-market-preflight');
  const errEl = $('market-import-error');
  const prevEl = $('market-import-preview');
  const btnLib = $('btn-import-confirm-lib');
  const btnBind = $('btn-import-confirm-bind');

  if (preBtn) {
    preBtn.disabled = im.loading || im.importing;
    preBtn.textContent = im.loading ? uiT('market.preflighting') : uiT('market.preflightBtn');
  }
  if (errEl) {
    errEl.hidden = !im.error;
    errEl.textContent = im.error || '';
  }

  const pf = im.preflight;
  if (!pf) {
    if (prevEl) {
      prevEl.hidden = true;
      prevEl.innerHTML = '';
    }
    if (btnLib) btnLib.hidden = true;
    if (btnBind) btnBind.hidden = true;
    return;
  }

  if (prevEl) {
    prevEl.hidden = false;
    const warnings = Array.isArray(pf.securityWarnings) ? pf.securityWarnings : [];
    const securityHtml =
      warnings.length > 0
        ? `
          <div class="security-box ${pf.blocked ? 'is-blocked' : 'is-warn'}">
            <div class="security-box-title">${escapeHtml(pf.blocked ? uiT('market.securityBlockedTitle') : uiT('market.securityWarnTitle'))}</div>
            <ul>${warnings.map((w) => `<li>${escapeHtml(w.message || w.code || '')}</li>`).join('')}</ul>
          </div>
        `
        : '';

    const langs = Array.isArray(pf.availableLanguages) ? pf.availableLanguages : [];
    const langBar =
      langs.length > 1
        ? `<div class="market-detail-lang-bar">${langs
            .map(
              (l) =>
                `<button type="button" class="cat-pill ${l === (im.selectedLang || pf.lang) ? 'is-active' : ''}" data-import-lang="${escapeHtml(l)}">${escapeHtml(formatLangDisplayName(l))}</button>`,
            )
            .join('')}</div>`
        : '';

    const conflictNote = pf.existingLocalConflict
      ? `<div class="field-caption">${escapeHtml(uiT('market.importConflictHint', { id: pf.id }))}</div>`
      : '';

    const budgetLvl = pf.budgetLevel || classifyBudgetClient(pf.estimatedTokens || 0);
    prevEl.innerHTML = `
      <div class="tonal-card">
        <div class="market-card-head">
          <span class="market-card-name">${escapeHtml(pf.name || pf.id)}</span>
          <code class="share-path-pill">${escapeHtml(pf.id)}</code>
          <span class="market-metric-item"><span class="token-dot" data-level="${escapeHtml(budgetLvl)}"></span>~${Number(pf.estimatedTokens || 0)} tok</span>
        </div>
        ${pf.tagline ? `<div class="market-detail-tagline">${escapeHtml(pf.tagline)}</div>` : ''}
        ${conflictNote}
      </div>
      ${securityHtml}
      ${langBar}
      <pre class="preview-pre history-pre">${escapeHtml(pf.rawMarkdown || pf.body || '')}</pre>
    `;
  }

  const canImport = Boolean(pf.ok !== false && !pf.blocked);
  if (btnLib) {
    btnLib.hidden = false;
    btnLib.disabled = !canImport || im.importing || im.loading;
    btnLib.textContent = im.importing ? uiT('market.importing') : uiT('market.importToLib');
  }
  if (btnBind) {
    btnBind.hidden = false;
    btnBind.disabled = !canImport || im.importing || im.loading;
    btnBind.textContent = im.importing ? uiT('market.importing') : uiT('market.importAndUse');
  }
}

function syncImportUrl() {
  const im = state.market.importModal;
  const url = ($('input-market-import-url')?.value ?? im.url).trim();
  if (im.url !== url && !im.importing) {
    im.request++;
    im.url = url;
    im.preflight = null;
    im.selectedLang = '';
    im.loading = false;
    im.error = '';
    renderImportModal();
  }
  return im;
}

async function handlePreflightUrl(langOverride = '') {
  const im = syncImportUrl();
  if (!im.open || im.importing || (im.loading && !langOverride)) return;
  const { url } = im;
  if (!url) {
    im.error = uiT('market.importUrlRequired');
    renderImportModal();
    return;
  }
  const request = ++im.request;
  const isCurrent = () => im === state.market.importModal && im.open && im.request === request;
  im.loading = true;
  im.error = '';
  if (langOverride) im.selectedLang = langOverride;
  renderImportModal();
  try {
    const res = await postApi(
      '/api/market/import-url',
      {
        url,
        action: 'preflight',
        ...(im.selectedLang ? { lang: im.selectedLang } : {}),
      },
      { timeoutMs: MARKET_API_TIMEOUT_MS, allowSoftFail: true },
    );
    if (!isCurrent()) return;
    if (res.ok === false) {
      im.preflight = null;
      im.error = res.error || uiT('error.requestFailed', { status: 400 });
    } else {
      im.preflight = res;
      im.selectedLang = res.lang || im.selectedLang;
    }
  } catch (err) {
    if (!isCurrent()) return;
    im.preflight = null;
    im.error = err?.message || uiT('error.requestFailed', { status: 500 });
  } finally {
    if (isCurrent()) {
      im.loading = false;
      renderImportModal();
    }
  }
}

async function handleExecuteUrlImport({ bindNow = false, conflictStrategy = '', copyId = '' } = {}) {
  const im = syncImportUrl();
  if (!im.open || !im.url || !im.preflight || im.preflight.blocked || im.importing || im.loading) return;
  im.importing = true;
  im.error = '';
  renderImportModal();
  try {
    const res = await postChatAction(
      '/api/market/import-url',
      {
        url: im.url,
        action: 'import',
        expectedPreviewId: im.preflight.previewId,
        ...(im.selectedLang ? { lang: im.selectedLang } : {}),
        ...(conflictStrategy ? { conflictStrategy } : {}),
        ...(copyId ? { copyId } : {}),
        bindNow: Boolean(bindNow),
      },
      { timeoutMs: MARKET_API_TIMEOUT_MS, allowSoftFail: true },
    );
    if (!res) return;
    if (im !== state.market.importModal || !im.open) {
      if (res.ok) void fetchBootstrap({ silent: true });
      return;
    }
    if (res.code === 'ERR_PREVIEW_CHANGED') {
      im.preflight = null;
      im.error = uiT('market.previewChanged');
      return;
    }
    if (res.conflict) {
      im.importing = false;
      renderImportModal();
      openConflictModal(res, (strategy) => {
        closeConflictModal();
        void handleExecuteUrlImport({
          bindNow,
          conflictStrategy: strategy,
          copyId: strategy === 'copy' ? res.suggestedCopyId || '' : '',
        });
      });
      return;
    }
    if (res.ok === false) {
      im.error = res.error || uiT('error.requestFailed', { status: 400 });
      renderImportModal();
      return;
    }
    if (res.bootstrap) {
      applyBootstrapData(res.bootstrap, { preservePairDraft: true });
    } else {
      await fetchBootstrap({ silent: true });
    }
    const name = res.card?.name || res.localId || im.preflight.name;
    closeImportModal();
    showToast(bindNow ? uiT('market.importedBoundToast', { name }) + getMarketBindingSuffix() : uiT('market.importedToast', { name }));
  } catch (err) {
    im.error = err?.message || uiT('error.requestFailed', { status: 500 });
    renderImportModal();
  } finally {
    im.importing = false;
    if (im === state.market.importModal) renderImportModal();
  }
}

// ---------------- Rendering: Journal Tab ----------------
function localJournalDay(now = new Date()) {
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

// The journal selector is a viewing target. Neither browsing nor copying a
// migration request changes the active chat or sends a message to the model.
function memoryRequest() {
  const j = state.journal;
  return { conversationId: state.conversationId, workspacePath: state.workspacePath,
    characterId: j.characterId || null, userId: j.userId || null, libraryKey: j.bundle?.library?.key };
}

function resetMemoryHistory() {
  const j = state.journal;
  j.historySeq = (j.historySeq || 0) + 1;
  j.history = null;
  j.memoryConfirm = null;
  if ($('memory-query')) $('memory-query').value = '';
  if ($('memory-turns')) $('memory-turns').innerHTML = '';
}

function memoryDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Date(value).toLocaleDateString(state.bootstrap?.settings?.language || 'en');
}

const journalDateFormats = new Map();

function journalDate(value, time = false) {
  // A manually chosen calendar day has no timezone. Never shift it via UTC.
  if (!value) return '';
  const day = /^\d{4}-\d\d-\d\d$/.test(value);
  const date = new Date(day ? value + 'T12:00:00' : value);
  if (!Number.isFinite(+date)) return value;
  const lang = getUiLang();
  const key = lang + (time && !day ? '/time' : '/day');
  if (!journalDateFormats.has(key)) {
    journalDateFormats.set(key, new Intl.DateTimeFormat(lang, {
      year: 'numeric', month: 'short', day: 'numeric', weekday: 'short',
      ...(time && !day ? { hour: '2-digit', minute: '2-digit' } : {}),
    }));
  }
  return journalDateFormats.get(key).format(date);
}

function diaryMetadata(entry) {
  const details = [];
  const event = entry.eventAt || entry.date;
  if (entry.writtenAt) {
    details.push(uiT('memory.written', { date: journalDate(entry.writtenAt, true) }));
    if (event && journalDate(event) !== journalDate(entry.writtenAt)) {
      details.push(uiT('memory.date', { date: journalDate(event) }));
    }
  } else if (event) details.push(journalDate(event));
  if (entry.updatedAt && entry.updatedAt !== entry.writtenAt) {
    details.push(uiT('memory.updated', { date: journalDate(entry.updatedAt, true) }));
  }
  return details;
}

function memoryButton(action, label, attrs = '') {
  return `<button type="button" class="btn-ghost btn-xs" data-memory-action="${action}" ${attrs}>${escapeHtml(label)}</button>`;
}

function recordAttrs(record) {
  return `data-record-id="${escapeHtml(record.id)}" data-memory-revision="${escapeHtml(String(record.revision))}"`;
}

function recordStatus(record) {
  if (record.status === 'active' && record.expiresAt && Date.parse(record.expiresAt) <= Date.now()) return 'expired';
  return record.status;
}

function recordPresentation(record) {
  const { kind, notBefore, expiresAt } = record;
  const attrs = recordAttrs(record);
  const action = (op, key) => memoryButton(op, uiT(key), attrs);
  const status = recordStatus(record);
  const active = status === 'active';
  const details = [uiT('memory.' + record.scope)];
  if (kind === 'journal') details.push(...diaryMetadata(record));
  else details.push(memoryDate(record.writtenAt));
  if (kind !== 'journal' && record.eventAt && memoryDate(record.eventAt) !== memoryDate(record.writtenAt)) {
    details.push(uiT('memory.date', { date: memoryDate(record.eventAt) }));
  }
  if (!active) details.push(uiT('memory.' + status));
  if (active && notBefore) details.push(uiT('memory.after', { date: memoryDate(notBefore) }));
  if (active && expiresAt) details.push(uiT('memory.until', { date: memoryDate(expiresAt) }));
  const actions = `${action('edit', 'common.edit')}
      ${active && kind === 'followup' ? action('close', 'memory.close') : ''}
      ${active ? action('dismiss', 'memory.dismiss') : action('restore', 'memory.restore')}
      ${action('forget', 'common.delete')}`;
  return { details, actions };
}

function renderMemoryRecord(record) {
  const { kind, tags, sources } = record;
  const { details, actions } = recordPresentation(record);
  const sourceLinks = (sources || []).map((source, i) =>
    memoryButton('source', uiT('memory.source') + (sources.length > 1 ? ' ' + (i + 1) : ''),
      recordAttrs(record) + ` data-source-index="${i}"`)).join('');
  return `<article class="journal-card">
    <div class="journal-card-meta">
      <span class="journal-pin-badge">${escapeHtml(uiT('memory.' + kind))}</span>
      <span class="journal-date">${escapeHtml(details.join(' · '))}</span>
    </div>
    <p class="journal-card-body">${escapeHtml(record.text)}</p>
    ${tags?.length ? `<div class="journal-tags-row">${tags.map(t => `<span class="mini-pill">#${escapeHtml(t)}</span>`).join('')}</div>` : ''}
    <div class="memory-actions">${sourceLinks}${actions}</div>
  </article>`;
}

// Only use the references supplied for this workspace. Older and handwritten
// entries may have no verifiable conversation, even when they have a date.
function journalInfoHtml(entry, section) {
  if (section === 'sources') {
    if (!entry.auto) return escapeHtml(uiT('journal.manualSource'));
    if (!entry.sources?.length) return escapeHtml(uiT('journal.noSource'));
    return entry.sources.map((source, i) =>
      `<button type="button" class="btn-ghost btn-xs journal-source" data-memory-action="source"
        ${recordAttrs(entry)} data-source-index="${i}">${i + 1} · ${escapeHtml(journalDate(source.at, true))}</button>`
    ).join('');
  }
  const lines = items => items.map(item => `<div>${escapeHtml(item)}</div>`).join('');
  if (entry.auto) {
    const { details, actions } = recordPresentation(entry);
    return `${lines(details)}<div class="memory-actions">${actions}</div>`;
  }
  const id = escapeHtml(entry.id);
  return `${lines(diaryMetadata(entry))}
    <div class="memory-actions">
      <button type="button" class="btn-ghost btn-xs" data-journal-pin="${id}" title="${escapeHtml(entry.pinned ? uiT('journal.unpin') : uiT('journal.pinTitle'))}">
        ${escapeHtml(entry.pinned ? uiT('journal.unpin') : uiT('journal.pinShort'))}
      </button>
      <button type="button" class="btn-ghost btn-xs" data-journal-edit="${id}">${escapeHtml(uiT('common.edit'))}</button>
      <button type="button" class="btn-ghost btn-xs btn-danger-text" data-journal-del="${id}">${escapeHtml(uiT('common.delete'))}</button>
    </div>`;
}

function journalFooter(entry, index) {
  const panel = 'journal-info-' + index;
  const toggle = (section, key) =>
    `<button type="button" class="btn-ghost btn-xs" data-journal-info="${section}" aria-expanded="false"
      aria-controls="${panel}">${escapeHtml(uiT(key))}</button>`;
  const source = entry.auto && entry.sources?.length === 1
    ? memoryButton('source', uiT('memory.source'), recordAttrs(entry) + ' data-source-index="0"')
    : toggle('sources', 'memory.source');
  return `<div class="journal-footer" data-journal-index="${index}">
    ${source}${toggle('details', 'journal.details')}
    <div id="${panel}" class="journal-info" hidden></div>
  </div>`;
}

// Keep the long list cheap. Opening a disclosure changes only that card.
function toggleJournalInfo(button) {
  const footer = button.closest('.journal-footer');
  const entry = state.journal.renderedEntries[Number(footer?.dataset.journalIndex)];
  const panel = footer?.querySelector('.journal-info');
  if (!entry || !panel) return;
  const open = button.getAttribute('aria-expanded') !== 'true';
  for (const control of footer.querySelectorAll('[data-journal-info]')) {
    control.setAttribute('aria-expanded', String(open && control === button));
  }
  panel.innerHTML = open ? journalInfoHtml(entry, button.dataset.journalInfo) : '';
  panel.hidden = !open;
}

function renderMemoryTurn(turn) {
  const attrs = `data-turn-ref="${escapeHtml(turn.ref)}" data-memory-revision="${escapeHtml(turn.revision)}"`;
  const text = (key, value) => value
    ? `<span class="mini-label">${escapeHtml(uiT(key))}</span><p class="journal-card-body">${escapeHtml(value)}</p>` : '';
  return `<article class="journal-card memory-turn${turn.full ? '' : ' is-collapsed'}">
    <div class="journal-card-meta">
      <span class="journal-date">${escapeHtml(new Date(turn.at).toLocaleString(state.bootstrap?.settings?.language || 'en'))}</span>
      ${turn.redacted ? `<span class="journal-pin-badge">${escapeHtml(uiT('memory.redacted'))}</span>` : ''}
    </div>
    ${text('memory.you', turn.user)}
    ${text('memory.answer', turn.assistant)}
    <div class="memory-actions">
      ${turn.preview ? memoryButton('collapse', uiT('memory.collapse'), attrs) : turn.full ? '' : memoryButton('read', uiT('memory.read'), attrs)}
      ${memoryButton('deleteTurn', uiT('common.delete'), attrs)}
    </div>
  </article>`;
}

function memorySize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KiB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MiB';
}

function renderMemoryHistory() {
  const j = state.journal;
  const view = $('mem-view-history');
  if (!view) return;
  view.hidden = j.subview !== 'history';
  if (view.hidden) return;
  const library = j.bundle?.library;
  const valid = Boolean(library?.hasWorkspace);
  if (valid && !j.history && state.activeTab === 'journal') {
    void loadMemoryHistory();
    return;
  }
  const h = j.history;
  const stats = h?.stats;
  const settings = state.bootstrap?.settings;
  $('memory-archive-off').hidden = settings?.archiveEnabled !== false && settings?.memoryEnabled !== false;
  $('memory-search').hidden = !valid;
  $('btn-memory-recent').hidden = !valid || !h?.source;
  $('btn-memory-clear').hidden = !valid || !stats?.count || h?.loading;
  $('btn-memory-more').hidden = !valid || !h?.nextCursor || h?.loading;
  const lines = [];
  if (!valid) lines.push(uiT(j.loading ? 'common.loading' : 'memory.noWorkspace'));
  if (stats) lines.push(uiT('memory.archiveSize', { count: stats.count,
    size: memorySize(stats.bytes), index: memorySize(stats.indexBytes) }));
  if (h?.queue?.pending || h?.queue?.skipped) lines.push(uiT('memory.queue', h.queue));
  if (h?.loading) lines.push(uiT('common.loading'));
  if (h?.error) lines.push(h.error);
  if (valid && h && !h.error && !h.loading && !h.results.length) lines.push(uiT('memory.empty'));
  $('memory-size').textContent = lines.join(' · ');
  $('memory-turns').innerHTML = valid && h ? h.results.map(renderMemoryTurn).join('') : '';
}

// Only follow the live first page. Keep searches, expanded evidence, older
// pages and pending decisions stable while the user is reading or editing.
function recentHistoryPage() {
  const j = state.journal;
  const h = j.history;
  if (state.activeTab !== 'journal' || j.subview !== 'history' || !h?.historyStamp ||
      h.loading || h.query || h.paged || h.source || j.memoryConfirm || j.recordDraft ||
      $('memory-query')?.value || h.results.some(turn => turn.full)) return null;
  return h;
}

async function loadMemoryHistory({ more = false, source = null, expand = false, background = false } = {}) {
  const j = state.journal;
  const target = memoryRequest();
  if (!target.libraryKey || !j.bundle.library.hasWorkspace) return;
  const seq = ++j.historySeq;
  const old = j.history;
  const query = more || expand ? old.query : $('memory-query').value.trim();
  const cursor = more ? old.nextCursor : undefined;
  // Keep the reviewed source and revision together, including on slow requests.
  if (!background) {
    j.history = { ...(more || expand ? old : { results: [], query }), loading: true, error: '' };
    j.memoryConfirm = null;
    if ($('memory-confirm')) $('memory-confirm').hidden = true;
    renderMemoryHistory();
  }
  try {
    const res = await postApi('/api/memory/history', {
      ...target, query, cursor, ref: source?.ref, revision: source?.revision,
    });
    if (seq !== j.historySeq || res.libraryKey !== memoryRequest().libraryKey) return;
    if (background && old !== recentHistoryPage()) return;
    if (source) {
      const full = { ...res.turn, full: true };
      if (expand) j.history = { ...old, results: old.results.map(r => r.ref === full.ref ? { ...full, preview: r } : r) };
      else {
        j.history = { query: '', results: [full], source: true };
        $('memory-query').value = '';
        j.subview = 'history';
      }
    } else {
      j.history = { query, stats: res.stats, queue: res.queue, nextCursor: res.nextCursor,
        historyStamp: res.historyStamp, paged: more,
        results: more ? old.results.concat(res.results) : res.results };
    }
    if (background) return renderMemoryHistory();
    renderJournalTab();
    if (source && !expand) $('mem-view-history').scrollIntoView?.({ block: 'nearest' });
  } catch (err) {
    if (background || seq !== j.historySeq) return;
    const message = source ? uiT('memory.sourceMissing') : err.status === 409 ? uiT('memory.stale') : err.message;
    j.history = source ? old : { results: [], query, error: message };
    if (source) showToast(message, true);
    renderMemoryHistory();
  }
}

function openMemoryAccess() {
  switchTab('settings');
  const details = $('memory-access');
  details.open = true;
  details.scrollIntoView?.({ block: 'center' });
  details.querySelector?.('summary')?.focus();
}

function renderAccessNotice() {
  const issue = state.bootstrap?.memoryAccessIssue;
  const banner = $('memory-access-notice');
  if (banner) banner.hidden = !issue || state.dismissedAccessIssue === issue;
}

function isImpressionRecord(record) {
  return record.kind !== 'journal' && record.kind !== 'fact';
}

function renderMemoryControls({ reuseLists = false } = {}) {
  renderAccessNotice();
  const j = state.journal;
  const info = state.bootstrap?.memorySummary;
  const migration = $('memory-migration');
  if (migration) migration.hidden = !info?.migration;
  const pause = $('btn-memory-pause');
  if (pause) {
    pause.hidden = !state.conversationId || !info?.enabled || !sameMemoryTarget(j, state.bootstrap.resolved);
    pause.textContent = uiT(info?.paused ? 'memory.resume' : 'memory.pause');
    if ($('memory-paused')) $('memory-paused').hidden = pause.hidden || !info?.paused;
  }
  if (!reuseLists) {
    const entries = j.bundle?.library?.records || [];
    for (const [id, rows] of [['memory-records', entries.filter(isImpressionRecord)],
      ['memory-facts', entries.filter(r => r.kind === 'fact')]]) {
      const list = $(id);
      if (!list) continue;
      list.hidden = !rows.length;
      list.innerHTML = rows.map(renderMemoryRecord).join('');
    }
  }
  const editor = $('memory-editor');
  if (editor) {
    editor.hidden = !j.recordDraft;
    $('btn-memory-save').disabled = Boolean(j.recordDraft?.saving);
    $('memory-edit-text').readOnly = Boolean(j.recordDraft?.saving);
    if (!j.recordDraft) $('memory-edit-text').value = '';
  }
  const confirm = $('memory-confirm');
  if (confirm) {
    confirm.hidden = !j.memoryConfirm;
    if (j.memoryConfirm) $('memory-confirm-text').textContent = uiT(j.memoryConfirm.message);
  }
  renderMemoryHistory();
}

function confirmMemoryChange(message, patch) {
  state.journal.memoryConfirm = { message, patch, target: memoryRequest() };
  renderMemoryControls();
  $('memory-confirm').scrollIntoView?.({ block: 'nearest' });
  $('btn-memory-keep').focus();
}

async function changeMemory(target, patch, draft = null) {
  const j = state.journal;
  if (!target.libraryKey || target.libraryKey !== memoryRequest().libraryKey) {
    showToast(uiT('memory.stale'), true);
    return;
  }
  if (draft) draft.saving = true;
  j.memoryConfirm = null;
  renderMemoryControls();
  try {
    const result = await postApi('/api/memory/change', { ...target, ...patch });
    if (target.libraryKey !== memoryRequest().libraryKey || target.conversationId !== state.conversationId) return;
    if (draft && j.recordDraft === draft) j.recordDraft = null;
    if (patch.action !== 'record') resetMemoryHistory();
    applyMemoryResponse(result, { preserveDrafts: true });
    showToast(uiT('memory.saved'));
    maybeFlushPendingHotReload();
  } catch (err) {
    if (target.libraryKey !== memoryRequest().libraryKey) return;
    showToast(err.status === 409 ? uiT('memory.stale') : err.message, true);
    if (err.status === 409) {
      resetMemoryHistory();
      void fetchMemoryBundle({ silent: true });
    }
  } finally {
    if (draft && j.recordDraft === draft) {
      draft.saving = false;
      renderMemoryControls();
    }
  }
}

function onMemoryAction(event) {
  const button = event.target?.closest?.('[data-memory-action]');
  if (!button) return;
  const j = state.journal;
  const { memoryAction: op, recordId: id, memoryRevision: revision, sourceIndex, turnRef: ref } = button.dataset;
  if (ref) {
    const source = j.history?.results.find(t => t.ref === ref && t.revision === revision);
    if (!source) return;
    if (op === 'read' && !source.full) void loadMemoryHistory({ source, expand: true });
    if (op === 'collapse' && source.preview && !j.history.loading) {
      j.history.results = j.history.results.map(r => r === source ? source.preview : r);
      renderMemoryHistory();
    }
    if (op === 'deleteTurn') confirmMemoryChange('memory.deleteTurn', { action: 'forget', ref, revision });
    return;
  }
  const record = j.bundle?.library?.records?.find(r => r.id === id && r.revision === Number(revision));
  if (!record) return showToast(uiT('memory.stale'), true);
  const patch = { action: 'record', op, id, ifRevision: record.revision };
  if (op === 'edit') {
    if (j.recordDraft) return showToast(uiT('journal.finishEdit'), true);
    j.recordDraft = { target: memoryRequest(), patch: { ...patch, op: 'replace' } };
    $('memory-edit-text').value = record.text;
    renderMemoryControls();
    $('memory-editor').scrollIntoView?.({ block: 'nearest' });
    $('memory-edit-text').focus();
  } else if (op === 'source') {
    const source = record.sources[Number(sourceIndex)];
    if (source && j.bundle.library.hasWorkspace) void loadMemoryHistory({ source });
    else showToast(uiT('memory.sourceMissing'), true);
  } else if (op === 'forget') {
    confirmMemoryChange(record.kind === 'fact' ? 'memory.deleteFact' : 'memory.deleteRecord', patch);
  } else if (['close', 'dismiss', 'restore'].includes(op)) {
    void changeMemory(memoryRequest(), patch);
  }
}

function bindMemoryControls() {
  $('btn-memory-recent')?.addEventListener('click', () => {
    $('memory-query').value = '';
    void loadMemoryHistory();
  });
  $('btn-memory-migrate')?.addEventListener('click', async () => {
    const copied = await copyText(uiT('memory.migratePrompt'));
    $('memory-migrate-prompt').hidden = copied;
    showToast(uiT(copied ? 'memory.copied' : 'common.copyFailed'), !copied);
  });
  $('btn-memory-dismiss')?.addEventListener('click', async () => {
    const info = state.bootstrap?.memorySummary;
    if (!info?.migration) return;
    try {
      await postApi('/api/memory/migration-dismiss', {
        conversationId: state.conversationId, workspacePath: state.workspacePath, key: info.migration.key,
      });
      info.migration = null;
      renderMemoryControls();
    } catch (err) { showToast(err.message, true); }
  });
  $('btn-memory-pause')?.addEventListener('click', async () => {
    if (!state.conversationId) return;
    try { await setBinding('conversation', { memoryPaused: !state.bootstrap.memorySummary.paused }); }
    catch (err) { showToast(err.message, true); }
  });
  $('memory-search')?.addEventListener('submit', event => {
    event.preventDefault();
    void loadMemoryHistory();
  });
  $('btn-memory-more')?.addEventListener('click', () => void loadMemoryHistory({ more: true }));
  $('btn-memory-clear')?.addEventListener('click', () => {
    const revision = state.journal.history?.stats?.revision;
    if (revision) confirmMemoryChange('memory.clearConfirm', { action: 'clear', confirm: true, revision });
  });
  $('btn-memory-keep')?.addEventListener('click', () => {
    state.journal.memoryConfirm = null;
    renderMemoryControls();
  });
  $('btn-memory-delete')?.addEventListener('click', () => {
    const confirmed = state.journal.memoryConfirm;
    if (confirmed) void changeMemory(confirmed.target, confirmed.patch);
  });
  $('btn-memory-cancel')?.addEventListener('click', () => {
    state.journal.recordDraft = null;
    renderMemoryControls();
    maybeFlushPendingHotReload();
  });
  $('btn-memory-save')?.addEventListener('click', () => {
    const draft = state.journal.recordDraft;
    if (draft && !draft.saving) void changeMemory(draft.target, { ...draft.patch, text: $('memory-edit-text').value }, draft);
  });
  $('panel-journal')?.addEventListener('click', onMemoryAction);
}

function applyMemoryResponse(res, { preserveDrafts = false, preserveInlineEdit = preserveDrafts } = {}) {
  const j = state.journal;
  if (res.bundle) {
    if (!sameMemoryTarget(j, res.bundle)) return;
    if (res.target) {
      // A write has already returned a newer bundle than any read still in flight.
      j.fetchSeq += 1;
      j.loading = false;
    }
    if (preserveDrafts && !preserveInlineEdit) syncInlineJournalDraftFromDom();
    if (j.bundle?.library?.key && (j.bundle.library.key !== res.bundle.library?.key ||
        j.bundle.library.historyRevision !== res.bundle.library?.historyRevision)) resetMemoryHistory();
    j.fileFingerprint = res.memoryFingerprint;
    j.bundle = res.bundle;
    const { characterId, userId } = res.bundle;
    for (const kind of ['shared', 'core']) {
      const note = state.notes[kind];
      if (preserveDrafts && (note.dirty || note.saving || (j.noteForms[kind] && note.target))) continue;
      const valid = kind === 'shared' ? userId : characterId;
      state.notes[kind] = createNoteDraft(res.bundle[kind], valid ? { characterId, userId } : null);
    }
  }
  if (typeof res.pendingReflection === 'boolean') {
    j.pendingReflection = state.bootstrap?.settings?.reflectionSuggestTurns !== 0 && res.pendingReflection;
    if (state.bootstrap?.memorySummary) {
      state.bootstrap.memorySummary.pendingReflection = res.pendingReflection;
    }
  }
  if (res.previewMeta && state.bootstrap) {
    state.bootstrap.charCount = res.previewMeta.charCount;
    state.bootstrap.estimatedTokens = res.previewMeta.estimatedTokens;
    state.bootstrap.tokenLevel = res.previewMeta.tokenLevel;
  }
  renderHeaderAndHero();
  renderJournalTab({ preserveInlineEdit });
}

async function fetchMemoryBundle({ silent = false, preserveDrafts = true } = {}) {
  const j = state.journal;
  const seq = (j.fetchSeq || 0) + 1;
  j.fetchSeq = seq;
  j.loading = true;
  try {
    const res = await postApi('/api/memory/get', {
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId || null,
      userId: j.userId || null,
    });
    if (j.fetchSeq !== seq) return;
    applyMemoryResponse(res, { preserveDrafts });
  } catch (err) {
    if (j.fetchSeq !== seq) return;
    if (!silent) showToast(err.message || uiT('journal.loadFailed'), true);
  } finally {
    if (j.fetchSeq === seq) {
      j.loading = false;
    }
  }
}

const POPOVER_CHECK_SVG =
  '<svg class="lux-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>';

const FEATHER_EMBLEM_SVG =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" /><line x1="16" y1="8" x2="2" y2="22" /><line x1="17.5" y1="15" x2="9" y2="15" /></svg>';

function renderJournalSelectors() {
  const j = state.journal;
  const chars = getCardsByKind('character');
  const users = getCardsByKind('user');
  const resolved = state.bootstrap?.resolved || {};

  // Sync hidden native selects for programmatic & test compatibility
  const charSel = $('mem-select-char');
  const userSel = $('mem-select-user');
  if (charSel) {
    charSel.innerHTML = [
      `<option value="">${escapeHtml(uiT('journal.noCharOption'))}</option>`,
      ...chars.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`),
    ].join('');
    charSel.value = j.characterId || '';
  }
  if (userSel) {
    userSel.innerHTML = [
      `<option value="">${escapeHtml(uiT('journal.noUserOption'))}</option>`,
      ...users.map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`),
    ].join('');
    userSel.value = j.userId || '';
  }

  // Render sleek custom avatar-chip triggers & popovers
  const charCard = j.characterId ? chars.find((c) => c.id === j.characterId) || null : null;
  const userCard = j.userId ? users.find((u) => u.id === j.userId) || null : null;

  const charTrigger = $('btn-mem-char-trigger');
  const charAvatar = $('mem-char-avatar');
  const charLabel = $('mem-char-label');
  if (charTrigger) charTrigger.classList.toggle('is-placeholder', !j.characterId);
  if (charAvatar) charAvatar.innerHTML = renderAvatarCircleHtml(charCard, uiT('avatar.charGlyph'));
  if (charLabel) {
    charLabel.textContent = j.characterId ? charCard?.name || j.characterId : uiT('journal.pickCharPlaceholder');
    if (charTrigger) charTrigger.title = charLabel.textContent;
  }

  const userTrigger = $('btn-mem-user-trigger');
  const userAvatar = $('mem-user-avatar');
  const userLabel = $('mem-user-label');
  if (userTrigger) userTrigger.classList.toggle('is-placeholder', !j.userId);
  if (userAvatar) userAvatar.innerHTML = renderAvatarCircleHtml(userCard, uiT('avatar.userGlyph'));
  if (userLabel) {
    userLabel.textContent = j.userId ? userCard?.name || j.userId : uiT(j.characterId ? 'memory.local' : 'journal.pickUserPlaceholder');
    if (userTrigger) userTrigger.title = userLabel.textContent;
  }

  const charPop = $('mem-char-popover');
  if (charPop) {
    const noneActive = !j.characterId;
    charPop.innerHTML = [
      `<button type="button" class="lux-option ${noneActive ? 'is-active' : ''}" role="menuitemradio" aria-checked="${noneActive ? 'true' : 'false'}" data-mem-pick-char="">
        <span class="lux-option-main">${renderAvatarCircleHtml(null, '∅')}<span class="lux-option-name">${escapeHtml(uiT('journal.noCharOption'))}</span></span>
        ${POPOVER_CHECK_SVG}
      </button>`,
      ...chars.map((c) => {
        const active = c.id === j.characterId;
        return `<button type="button" class="lux-option ${active ? 'is-active' : ''}" role="menuitemradio" aria-checked="${active ? 'true' : 'false'}" data-mem-pick-char="${escapeHtml(c.id)}">
          <span class="lux-option-main">${renderAvatarCircleHtml(c, uiT('avatar.charGlyph'))}<span class="lux-option-name">${escapeHtml(c.name)}</span></span>
          ${POPOVER_CHECK_SVG}
        </button>`;
      }),
    ].join('');
  }

  const userPop = $('mem-user-popover');
  if (userPop) {
    const noneActive = !j.userId;
    userPop.innerHTML = [
      `<button type="button" class="lux-option ${noneActive ? 'is-active' : ''}" role="menuitemradio" aria-checked="${noneActive ? 'true' : 'false'}" data-mem-pick-user="">
        <span class="lux-option-main">${renderAvatarCircleHtml(null, '∅')}<span class="lux-option-name">${escapeHtml(uiT('journal.noUserOption'))}</span></span>
        ${POPOVER_CHECK_SVG}
      </button>`,
      ...users.map((u) => {
        const active = u.id === j.userId;
        return `<button type="button" class="lux-option ${active ? 'is-active' : ''}" role="menuitemradio" aria-checked="${active ? 'true' : 'false'}" data-mem-pick-user="${escapeHtml(u.id)}">
          <span class="lux-option-main">${renderAvatarCircleHtml(u, uiT('avatar.userGlyph'))}<span class="lux-option-name">${escapeHtml(u.name)}</span></span>
          ${POPOVER_CHECK_SVG}
        </button>`;
      }),
    ].join('');
  }

  const activeDiffers =
    (j.characterId || '') !== (resolved.characterId || '') ||
    (j.userId || '') !== (resolved.userId || '');
  const followBtn = $('btn-mem-follow-active');
  if (followBtn) followBtn.hidden = !j.manualTarget || !activeDiffers;
}

function renderJournalEmptyHero(mode) {
  const j = state.journal;
  const chars = getCardsByKind('character');
  const users = getCardsByKind('user');
  const isShared = mode === 'shared';
  const title = isShared ? uiT('journal.emptyHeroSharedTitle') : uiT('journal.emptyHeroTitle');
  const desc = isShared
    ? uiT('journal.emptyUserShared')
    : mode === 'core'
      ? uiT('journal.emptyPairCore')
      : uiT('journal.emptyPairJournal');

  let quickHtml = '';
  if (isShared) {
    if (users.length > 0) {
      const pills = users
        .map(
          (u) => `
            <button type="button" class="quick-pick-pill" data-journal-quick-user="${escapeHtml(u.id)}">
              ${renderAvatarCircleHtml(u, uiT('avatar.userGlyph'))}
              <span>${escapeHtml(u.name)}</span>
            </button>
          `,
        )
        .join('');
      quickHtml = `
        <div class="journal-quick-pick-block">
          <span class="journal-quick-pick-label">${escapeHtml(uiT('journal.emptyPickUserHint'))}</span>
          <div class="journal-quick-picks">${pills}</div>
        </div>
      `;
    } else {
      quickHtml = `
        <div class="journal-empty-actions">
          <button type="button" class="btn-primary btn-sm" data-journal-create-user="1">${escapeHtml(uiT('journal.createUserBtn'))}</button>
        </div>
      `;
    }
  } else if (!j.characterId && chars.length > 0) {
    const pills = chars
      .map(
        (c) => `
          <button type="button" class="quick-pick-pill" data-journal-quick-char="${escapeHtml(c.id)}">
            ${renderAvatarCircleHtml(c, uiT('avatar.charGlyph'))}
            <span>${escapeHtml(c.name)}</span>
          </button>
        `,
      )
      .join('');
    quickHtml = `
      <div class="journal-quick-pick-block">
        <span class="journal-quick-pick-label">${escapeHtml(uiT('journal.emptyPickCharHint'))}</span>
        <div class="journal-quick-picks">${pills}</div>
      </div>
    `;
  } else {
    quickHtml = `
      <div class="journal-empty-actions">
        <button type="button" class="btn-primary btn-sm" data-journal-goto-market="1">${escapeHtml(uiT('zero.exploreMarket'))}</button>
        <button type="button" class="btn-subtle btn-sm" data-journal-create-char="1">${escapeHtml(uiT('zero.createFirst'))}</button>
      </div>
    `;
  }

  return `
    <div class="journal-empty-emblem">${FEATHER_EMBLEM_SVG}</div>
    <h3 class="journal-empty-title">${escapeHtml(title)}</h3>
    <p class="journal-empty-desc">${escapeHtml(desc)}</p>
    ${quickHtml}
  `;
}

function setJournalComposerOpen(open) {
  const j = state.journal;
  j.showAddForm = open;
  const confirm = $('journal-discard-confirm');
  if (confirm) confirm.hidden = true;
  if (open && !j.composerInitialDate) {
    j.composerInitialDate = localJournalDay();
    const date = $('journal-add-date');
    if (date) date.value = j.composerInitialDate;
  }
  if (!open && !hasJournalComposerDraft()) j.composerInitialDate = '';
  renderJournalTab();
  if (open) $('journal-add-content')?.focus();
}

function clearJournalComposer() {
  const j = state.journal;
  j.showAddForm = false;
  j.composerInitialDate = '';
  const confirm = $('journal-discard-confirm');
  if (confirm) confirm.hidden = true;
  j.composerEntry = null;
  j.composerConflict = false;
  j.composerSeq += 1;
  for (const id of ['journal-add-content', 'journal-add-tags', 'journal-add-date']) {
    const el = $(id);
    if (el) el.value = '';
  }
  const pin = $('journal-add-pinned');
  if (pin) pin.checked = false;
}

function setJournalTarget(target, manual) {
  const j = state.journal;
  j.manualTarget = manual;
  j.pendingTarget = null;
  if (sameMemoryTarget(j, target)) return;
  // Invalidate any older read and clear the previous pair before the next read
  // starts. A failed or slow response must not leave editable text under new IDs.
  j.fetchSeq += 1;
  j.loading = false;
  resetMemoryHistory();
  j.recordDraft = null;
  j.characterId = target?.characterId || '';
  j.userId = target?.userId || '';
  j.bundle = null;
  j.fileFingerprint = '';
  state.notes.shared = createNoteDraft();
  state.notes.core = createNoteDraft();
  j.noteForms = { core: false, shared: false };
  j.renderedEntries = [];
  j.editDraft = null;
  j.confirmDelete = null;
  j.tagFilter = 'all';
  clearJournalComposer();
}

function requestJournalTarget(target, { manual = true, discard = false } = {}) {
  const j = state.journal;
  setMemCharPopoverOpen(false);
  setMemUserPopoverOpen(false);
  if (!discard && !sameMemoryTarget(j, target) && hasActiveJournalEdit()) {
    j.pendingTarget = { characterId: target?.characterId, userId: target?.userId, manual };
    renderJournalTab();
    $('journal-switch-confirm')?.scrollIntoView?.({ block: 'nearest' });
    return;
  }
  setJournalTarget(target, manual);
  renderJournalTab();
  maybeFlushPendingHotReload();
  if (!state.hotReloadInFlight) void fetchMemoryBundle({ silent: false });
}

function selectJournalCharacter(nextCharId) {
  requestJournalTarget({ characterId: nextCharId, userId: state.journal.userId });
}

function selectJournalUser(nextUserId) {
  requestJournalTarget({ characterId: state.journal.characterId, userId: nextUserId });
}

function syncInlineJournalDraftFromDom(cardEl) {
  const draft = state.journal.editDraft;
  if (!draft) return;
  const targetCard =
    cardEl ||
    $('journal-entry-list')?.querySelector?.('[data-edit-content]')?.closest?.('.journal-card') ||
    null;
  if (!targetCard) return;
  if (targetCard.dataset?.journalCard && targetCard.dataset.journalCard !== draft.id) return;
  const contentEl = targetCard.querySelector('[data-edit-content]');
  const dateEl = targetCard.querySelector('[data-edit-date]');
  const tagsEl = targetCard.querySelector('[data-edit-tags]');
  const pinnedEl = targetCard.querySelector('[data-edit-pinned]');
  if (!contentEl) return;
  draft.content = contentEl.value;
  if (dateEl) draft.date = dateEl.value;
  if (tagsEl) draft.tagsText = tagsEl.value;
  if (pinnedEl) draft.pinned = pinnedEl.checked;
}

function canLeaveJournalEdit() {
  const draft = state.journal.editDraft;
  if (!draft) return true;
  syncInlineJournalDraftFromDom();
  const { source } = draft;
  if (!draft.saving && draft.content === source.content && draft.date === source.date &&
      draft.tagsText === source.tags.join(', ') && draft.pinned === source.pinned) return true;
  showToast(uiT('journal.finishEdit'), true);
  $('journal-entry-list')?.querySelector?.('[data-edit-content]')?.focus?.();
  return false;
}

function renderJournalEntries({ preserveInlineEdit = true } = {}) {
  const j = state.journal;
  const manual = Array.isArray(j.bundle?.journal) ? j.bundle.journal : [];
  const automatic = (j.bundle?.library?.records || []).filter(r => r.kind === 'journal')
    .map(r => ({ ...r, auto: true, content: r.text, pinned: r.milestone, date: localJournalDay(new Date(r.writtenAt)) }));
  const entries = [...automatic, ...manual].sort((a, b) => String(b.date).localeCompare(String(a.date)));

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
  const countLabel = $('mem-journal-count-label');
  if (countLabel) {
    countLabel.textContent =
      uiT(entries.length === 1 ? 'journal.countOne' : 'journal.countLabel', { count: entries.length }) +
      (pinnedCount > 0 ? uiT('journal.countPinnedSuffix', { pinned: pinnedCount }) : '');
  }

  const tagBar = $('journal-tag-bar');
  if (tagBar) {
    const filterPills = [
      `<button type="button" class="tag-filter-pill ${j.tagFilter === 'all' ? 'is-active' : ''}" data-journal-tag="all">${escapeHtml(uiT('journal.filterAll', { count: entries.length }))}</button>`,
      `<button type="button" class="tag-filter-pill ${j.tagFilter === '__pinned__' ? 'is-active' : ''}" data-journal-tag="__pinned__">${escapeHtml(uiT('journal.filterPinned', { count: pinnedCount }))}</button>`,
      ...allTags.map(
        (tg) =>
          `<button type="button" class="tag-filter-pill ${j.tagFilter === tg ? 'is-active' : ''}" data-journal-tag="${escapeHtml(tg)}">#${escapeHtml(tg)}</button>`,
      ),
    ];
    tagBar.innerHTML = filterPills.join('');
  }

  const filterRow = $('journal-filter-row');
  if (filterRow) {
    filterRow.hidden = entries.length === 0;
  }

  const filtered = entries.filter((entry) => {
    if (j.tagFilter === 'all') return true;
    if (j.tagFilter === '__pinned__') return Boolean(entry.pinned);
    return Array.isArray(entry.tags) && entry.tags.includes(j.tagFilter);
  });

  const listEl = $('journal-entry-list');
  if (!listEl) return;
  if (preserveInlineEdit && j.editDraft) {
    const activeEditCard = listEl.querySelector?.('[data-edit-content]')?.closest?.('.journal-card');
    const mountedId = activeEditCard?.dataset?.journalCard || '';
    if (activeEditCard && mountedId === j.editDraft.id) {
      syncInlineJournalDraftFromDom(activeEditCard);
      return;
    }
  }

  // Keep an active editor visible even if another filter or an external
  // deletion has removed its source from the list of saved entries.
  if (j.editDraft && !filtered.some(entry => entry.id === j.editDraft.id)) {
    filtered.unshift(j.editDraft.source);
  }
  j.renderedEntries = filtered;
  if (filtered.length === 0) {
    if (entries.length === 0 && (j.showAddForm || hasJournalComposerDraft())) {
      listEl.innerHTML = j.showAddForm ? '' : `<p class="section-hint">${escapeHtml(uiT('journal.draftHint'))}</p>`;
    } else if (entries.length === 0) {
      listEl.innerHTML = `
        <div class="journal-empty-hero">
          <div class="journal-empty-emblem">${FEATHER_EMBLEM_SVG}</div>
          <h3 class="journal-empty-title">${escapeHtml(uiT('journal.emptyEntriesTitle'))}</h3>
          <p class="journal-empty-desc">${escapeHtml(uiT('journal.emptyEntries'))}</p>
          <div class="journal-empty-actions">
            <button type="button" class="btn-primary btn-sm" data-journal-quick-new="1">${escapeHtml(uiT('journal.writeFirstBtn'))}</button>
          </div>
        </div>
      `;
    } else {
      listEl.innerHTML = `<div class="fav-empty">${escapeHtml(uiT('journal.emptyFiltered'))}</div>`;
    }
    return;
  }

  listEl.innerHTML = filtered
    .map((entry, index) => {
      const safeId = escapeHtml(entry.id);
      const isEditing = !entry.auto && j.editDraft?.id === entry.id;
      const isConfirmDel = !entry.auto && j.confirmDelete?.id === entry.id && j.confirmDelete.revision === entry.revision;
      const tagsHtml = Array.isArray(entry.tags) && entry.tags.length > 0
        ? `<div class="journal-tags-row">${entry.tags
            .map((tg) => `<span class="mini-pill">#${escapeHtml(tg)}</span>`)
            .join('')}</div>`
        : '';

      if (isEditing) {
        const { content: editContent, date: editDate, tagsText: tagsStr, pinned: editPinned } = j.editDraft;
        return `
          <article class="journal-card ${editPinned ? 'is-pinned' : ''}" data-journal-card="${safeId}">
            <div class="editor-mini-bar">
              <span class="mini-label">${escapeHtml(uiT('journal.editTitle', { id: entry.id }))}</span>
            </div>
            <textarea class="md-textarea md-textarea-sm" data-edit-content="${safeId}" aria-label="${escapeHtml(uiT('journal.editTitle', { id: entry.id }))}" rows="4">${escapeHtml(editContent)}</textarea>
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
                ${j.editDraft.conflict ? '' : `<button type="button" class="btn-primary btn-xs" data-journal-edit-save="${safeId}">${escapeHtml(uiT('common.save'))}</button>`}
              </div>
            </div>
            ${j.editDraft.conflict ? `
              <div class="inline-confirm is-warn" role="alert">
                <span class="inline-confirm-text">${escapeHtml(uiT('journal.entryConflict'))}</span>
                <button type="button" class="btn-tonal btn-xs" data-journal-edit-copy="${safeId}">${escapeHtml(uiT('journal.saveNewEntry'))}</button>
              </div>` : ''}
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

      const badge = entry.auto ? 'memory.journal' : 'memory.handwritten';
      const pinned = entry.auto ? 'memory.milestone' : 'journal.pinShort';
      const status = entry.auto ? recordStatus(entry) : 'active';
      return `
        <article class="journal-card ${entry.pinned ? 'is-pinned' : ''}" data-journal-card="${safeId}">
          <div class="journal-card-meta">
            <span class="journal-pin-badge">${escapeHtml(uiT(badge))}</span>
            <span class="journal-date">${escapeHtml(journalDate(entry.date))}</span>
            ${entry.pinned ? `<span class="journal-pin-badge">${escapeHtml(uiT(pinned))}</span>` : ''}
            ${status !== 'active' ? `<span class="journal-pin-badge">${escapeHtml(uiT('memory.' + status))}</span>` : ''}
          </div>
          <p class="journal-card-body">${escapeHtml(entry.content)}</p>
          ${tagsHtml}
          ${journalFooter(entry, index)}
          ${confirmHtml}
        </article>
      `;
    })
    .join('');
}

function updateMemoryTextMetrics() {
  for (const kind of ['shared', 'core']) {
    const note = state.notes[kind];
    const metric = $('mem-' + kind + '-metric');
    if (metric) metric.textContent = uiT('editor.metricBody', {
      chars: note.text.length, tokens: estimateTokensClient(note.text),
    });
    const status = $('mem-' + kind + '-status');
    if (status) status.textContent = uiT(note.dirty ? 'editor.statusDirty' : 'journal.' + kind + 'StatusClean');
  }
}

function renderJournalTab({ preserveInlineEdit = true, switchingView = false } = {}) {
  if (!state.bootstrap) return;
  const j = state.journal;

  const reflBanner = $('journal-reflection-banner');
  if (reflBanner) reflBanner.hidden = !j.pendingReflection || !sameMemoryTarget(j, state.bootstrap.resolved);
  if (j.pendingTarget && !hasActiveJournalEdit()) j.pendingTarget = null;
  const switchConfirm = $('journal-switch-confirm');
  if (switchConfirm) switchConfirm.hidden = !j.pendingTarget;

  // A subview switch changes visibility, not the lists. Rebuild for a new
  // response, changed editor, language change or an intervening expiry.
  const now = Date.now();
  const reuseLists = switchingView && j.listsRenderedAt && !j.editDraft && !j.confirmDelete &&
    !j.bundle?.library?.records.some(row => {
      const expiry = row.expiresAt && Date.parse(row.expiresAt);
      return expiry > j.listsRenderedAt && expiry <= now;
    });
  if (!reuseLists) j.listsRenderedAt = now;
  renderJournalSelectors();
  renderMemoryControls({ reuseLists });

  const legacy = j.bundle?.legacyPair;
  const notice = $('journal-legacy-files');
  if (notice) {
    notice.hidden = !legacy;
    if (!legacy) notice.open = false;
  }
  const paths = $('journal-legacy-paths');
  if (paths) paths.textContent = legacy?.files?.join('\n') || '';

  const stats = j.bundle?.stats;
  const memEnabled = state.bootstrap.settings?.memoryEnabled !== false;
  const statsLine = $('mem-stats-line');
  if (statsLine) {
    statsLine.classList.toggle('is-warn', !memEnabled);
    if (!memEnabled) {
      statsLine.textContent = uiT('journal.statsDisabled');
      statsLine.title = statsLine.textContent;
    } else if (stats) {
      statsLine.textContent = uiT('journal.statsCompact', {
        shared: stats.sharedChars,
        core: stats.coreChars,
        count: stats.journalCount,
      });
      const records = j.bundle.library?.records.filter(isImpressionRecord).length || 0;
      if (records > 0) statsLine.textContent = uiT(stats.journalCount === 1 ? 'memory.statsOne' : 'memory.stats',
        { records, count: stats.journalCount });
      statsLine.title = uiT('journal.statsSummary', {
        shared: stats.sharedChars,
        core: stats.coreChars,
        count: stats.journalCount,
        pinned: stats.pinnedCount,
      });
    } else {
      statsLine.textContent = uiT('journal.statsCompact', { shared: 0, core: 0, count: 0 });
      statsLine.title = uiT('journal.statsSelectHint');
    }
  }

  document.querySelectorAll('#journal-subview-bar [data-mem-subview]').forEach((btn) => {
    const active = btn.dataset.memSubview === j.subview;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const vj = $('mem-view-journal');
  const vc = $('mem-view-core');
  const vs = $('mem-view-shared');
  if (vj) vj.hidden = j.subview !== 'journal';
  if (vc) vc.hidden = j.subview !== 'core';
  if (vs) vs.hidden = j.subview !== 'shared';

  const hasCharacter = Boolean(j.characterId);
  const hasUser = Boolean(j.userId);
  const charName = getCardName('character', j.characterId);
  const userName = j.userId ? getCardName('user', j.userId) : uiT('memory.local');

  const newEntryBtn = $('btn-journal-new-toggle');
  if (newEntryBtn) {
    const kind = j.subview;
    const note = kind === 'core' || kind === 'shared' ? state.notes[kind] : null;
    const open = note ? j.noteForms[kind] : j.showAddForm;
    newEntryBtn.hidden = kind === 'shared' ? !hasUser : !hasCharacter || (!note && kind !== 'journal');
    newEntryBtn.disabled = !!note && (!note.target || note.saving);
    newEntryBtn.setAttribute('aria-controls', note ? 'mem-' + kind + '-active' : 'journal-add-form');
    newEntryBtn.setAttribute('aria-expanded', String(open));
    newEntryBtn.textContent = uiT(open ? 'journal.collapseDraft'
      : kind === 'core' ? (note.dirty ? 'journal.resumeCore' : 'journal.newCore')
      : kind === 'shared' ? (note.dirty ? 'journal.resumeShared' : 'journal.newShared')
      : hasJournalComposerDraft() ? 'journal.resumeDraft' : 'journal.newEntryBtn');
  }

  const emptyPairJ = $('mem-journal-empty-pair');
  const activeJ = $('mem-journal-active');
  const addForm = $('journal-add-form');
  if (emptyPairJ) {
    emptyPairJ.hidden = hasCharacter;
    if (!hasCharacter) emptyPairJ.innerHTML = renderJournalEmptyHero('journal');
  }
  if (activeJ) activeJ.hidden = !hasCharacter;
  if (addForm) addForm.hidden = !j.showAddForm || !hasCharacter;
  const composerConflict = $('journal-composer-conflict');
  if (composerConflict) composerConflict.hidden = !j.composerConflict;
  const composerSave = $('btn-journal-add-save');
  if (composerSave) composerSave.hidden = j.composerConflict;
  if (hasCharacter && !reuseLists) {
    renderJournalEntries({ preserveInlineEdit });
  }

  for (const kind of ['core', 'shared']) {
    const core = kind === 'core';
    const available = core ? hasCharacter : hasUser;
    const empty = $(core ? 'mem-core-empty-pair' : 'mem-shared-empty-user');
    if (empty) {
      empty.hidden = available;
      if (!available) empty.innerHTML = renderJournalEmptyHero(kind);
    }
    const prefix = 'mem-' + kind + '-';
    const open = j.noteForms[kind];
    const manual = j.bundle?.[kind]?.content || '';
    const note = state.notes[kind];
    const active = $(prefix + 'active');
    if (active) active.hidden = !available || !open;
    const card = $(prefix + 'manual');
    if (card) {
      card.hidden = !available || !manual || (open && note.appendBase === undefined);
      $(prefix + 'text').textContent = manual;
      $('btn-edit-' + kind).hidden = open || note.dirty;
    }
    const hint = $(prefix + 'empty');
    if (hint) hint.hidden = !available || !j.bundle || !!manual || open
      || j.bundle.library?.records?.some(core ? isImpressionRecord : r => r.kind === 'fact') === true;
    const label = $(core ? 'mem-core-pair-label' : 'mem-shared-user-label');
    if (label && available) label.textContent = uiT(core ? 'journal.corePairLabel' : 'journal.sharedUserLabel',
      { char: charName, user: userName });
    renderNoteControls(kind);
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

const diaryDetailChoices = [['btn-diary-brief', false], ['btn-diary-detailed', true]];
const memoryControls = {
  memoryCheckinDelayHours: 6, memoryCheckinCooldownDays: 7, memoryRecentDays: 30,
};

function renderSettingsTab() {
  const settings = state.bootstrap?.settings;
  if (!settings) return;

  syncLanguageControls();

  const btnInline = $('btn-badge-inline');
  const btnNative = $('btn-badge-native');
  if (btnInline) btnInline.classList.toggle('is-active', settings.chatBadgeStyle !== 'native_collapsible');
  if (btnNative) btnNative.classList.toggle('is-active', settings.chatBadgeStyle === 'native_collapsible');

  const compat = state.bootstrap?.hostCompat || null;
  const noticeEl = $('badge-compat-notice');
  if (noticeEl) {
    if (compat?.degraded) {
      const verLabel = compat.version ? `Antigravity ${compat.version}` : uiT('compat.currentHost');
      noticeEl.textContent = uiT('compat.badgeDegraded', { version: verLabel });
      noticeEl.hidden = false;
    } else if (settings.chatBadgeStyle === 'inline_badge' && compat?.metadataSafe !== true) {
      noticeEl.textContent = uiT('compat.badgeInlineAdvisory');
      noticeEl.hidden = false;
    } else {
      noticeEl.hidden = true;
      noticeEl.textContent = '';
    }
  }

  renderPillStatus();

  const reinjectEl = $('setting-reinject-compact');
  if (reinjectEl) reinjectEl.checked = Boolean(settings.reinjectOnCompact);
  const anchorInput = $('setting-periodic-anchor');
  if (anchorInput && document.activeElement !== anchorInput) {
    anchorInput.value = String(settings.periodicAnchorTurns ?? 0);
  }

  const temporalEl = $('setting-temporal-awareness');
  if (temporalEl) temporalEl.checked = Boolean(settings.temporalAwareness);
  const gapInput = $('setting-reunion-gap');
  if (gapInput && document.activeElement !== gapInput) {
    gapInput.value = String(settings.reunionGapMinutes ?? 240);
  }
  const reunionRow = $('setting-reunion-row');
  if (reunionRow && reunionRow.style) reunionRow.style.opacity = settings.temporalAwareness ? '1' : '0.5';
  if (gapInput) gapInput.disabled = !settings.temporalAwareness;

  const subagentEl = $('setting-apply-subagents');
  if (subagentEl) subagentEl.checked = Boolean(settings.applyToSubagents);
  const dataDirEl = $('setting-data-dir');
  for (const kind of ['card', 'memory']) {
    const command = state.bootstrap?.cliCommands?.[kind];
    const code = $('cli-' + kind + '-command');
    const button = $('btn-copy-cli-' + kind);
    if (code) code.textContent = command || '—';
    if (button) button.disabled = !command;
  }
  if (dataDirEl) dataDirEl.textContent = state.bootstrap?.dataDir || '~/.gemini/config/agy-soul';

  const memEnabled = settings.memoryEnabled !== false;
  const memEnabledEl = $('setting-memory-enabled');
  if (memEnabledEl) memEnabledEl.checked = memEnabled;
  const archive = $('setting-archive-enabled');
  if (archive) {
    archive.checked = settings.archiveEnabled !== false;
    archive.disabled = !memEnabled;
  }
  const maxCharsInput = $('setting-memory-max-chars');
  if (maxCharsInput && document.activeElement !== maxCharsInput) {
    maxCharsInput.value = String(settings.memoryMaxChars ?? 10000);
  }
  const recentInput = $('setting-memory-recent-count');
  if (recentInput && document.activeElement !== recentInput) {
    recentInput.value = String(settings.memoryRecentJournalCount ?? 5);
  }
  for (const [id, detailed] of diaryDetailChoices) {
    const button = $(id);
    if (!button) continue;
    const active = (settings.memoryDetailedJournals !== false) === detailed;
    button.disabled = !memEnabled;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  for (const [key, fallback] of Object.entries(memoryControls)) {
    const el = $('setting-' + key);
    if (!el) continue;
    if (document.activeElement !== el) el.value = String(settings[key] ?? fallback);
    el.disabled = !memEnabled;
  }
  const reflectInput = $('setting-reflection-turns');
  if (reflectInput && document.activeElement !== reflectInput) {
    reflectInput.value = String(settings.reflectionSuggestTurns ?? 0);
  }

  const memSub = $('setting-memory-subcontrols');
  if (memSub && memSub.style) memSub.style.opacity = memEnabled ? '1' : '0.5';
  if (maxCharsInput) maxCharsInput.disabled = !memEnabled;
  if (recentInput) recentInput.disabled = !memEnabled;
  if (reflectInput) reflectInput.disabled = !memEnabled;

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

  const titleEl = $('update-card-title');
  if (titleEl) titleEl.textContent = uiT('update.title');

  const badgeEl = $('update-version-badge');
  const detailEl = $('update-status-detail');
  const checkBtn = $('btn-check-update');
  const applyBtn = $('btn-apply-update');
  const clearDismissBtn = $('btn-clear-dismiss-update');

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
    } else if (status.offline || (status.rateLimited && !status.checkedViaWeb)) {
      const suffix = uiT(status.offline ? 'update.detailOffline' : 'update.detailRateLimited');
      detailEl.textContent = hasUpdate ? uiT('update.detailAvailable', { latest: latestVer, suffix }) : suffix;
    } else if (hasUpdate) {
      const suffix = canAuto
        ? uiT('update.detailAvailableAuto')
        : status.reason || uiT('update.detailManualFallback');
      detailEl.textContent = uiT('update.detailAvailable', { latest: latestVer, suffix });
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
  if (clearDismissBtn) {
    clearDismissBtn.hidden = !(hasUpdate && status?.dismissed);
  }
}

async function handleCheckForUpdates({ silent = false } = {}) {
  if (state.updateChecking || state.updateApplying) return;
  state.updateChecking = true;
  renderUpdateControls();
  try {
    const res = await postApi('/api/update/check', { force: true }, { timeoutMs: UPDATE_CHECK_TIMEOUT_MS });
    if (state.bootstrap && res.status) {
      state.bootstrap.updateStatus = res.status;
      if (res.status.dismissed === true || !res.status.updateAvailable) {
        state.forceShowUpdateBanner = false;
      }
      state.lastUpdateFingerprint = updateFingerprint(res.status);
    }
    state.updateSnoozedVersion = '';
    renderUpdateBanner();
    renderUpdateControls();
    if (!silent && res.status) {
      if (res.status.offline) {
        showToast(uiT('update.toastOffline'), true);
      } else if (res.status.rateLimited && !res.status.checkedViaWeb) {
        showToast(uiT('update.toastRateLimited'), true);
      } else if (res.status.updateAvailable && res.status.latestVersion) {
        showToast(
          res.status.canAutoUpdate
            ? uiT('update.toastAvailableAuto', { latest: res.status.latestVersion })
            : uiT('update.toastAvailableManual', { latest: res.status.latestVersion }),
        );
      } else {
        showToast(uiT('update.toastUpToDate', { current: res.status.currentVersion || '' }));
      }
    }
  } catch (err) {
    if (!silent) showToast(err?.message || uiT('update.toastCheckFailed'), true);
  } finally {
    state.updateChecking = false;
    renderUpdateBanner();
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
  renderUpdateBanner();
  renderUpdateControls();
  try {
    const res = await postApi('/api/update/apply', {
      expectedVersion: status.latestVersion || '',
      targetTag: status.latestTag || '',
    });
    if (state.bootstrap && res.status) {
      state.bootstrap.updateStatus = res.status;
      state.lastUpdateFingerprint = updateFingerprint(res.status);
    }
    state.forceShowUpdateBanner = false;
    if (res.willRestart) {
      showToast(uiT('update.toastRestarting', { version: res.toVersion || status.latestVersion }));
      waitForRestartedSidecarAndReload({
        previousBuildId: state.initialServerBuildId,
      });
    } else if (res.updated) {
      showToast(uiT('update.toastUpdatedReload', { version: res.toVersion || status.latestVersion }));
    } else {
      showToast(res.message || uiT('update.toastAlreadyLatest'));
    }
  } catch (err) {
    showToast(err?.message || uiT('update.toastApplyFailed'), true);
  } finally {
    state.updateApplying = false;
    renderUpdateBanner();
    renderUpdateControls();
  }
}

// ---------------- User Actions ----------------
async function updateChat(route, payload) {
  return applyBootstrapData(await postChatAction(route, payload));
}

function setBinding(scope, patch) {
  return isDraftScope(scope)
    ? updateChat('/api/draft/set', { patch })
    : updateChat('/api/binding/set', { scope, patch });
}

async function handleClearDraft() {
  try {
    if (!await updateChat('/api/draft/clear')) return;
    showToast(uiT('toast.draftCleared'));
  } catch (err) {
    showToast(err.message, true);
  }
}

function getMarketBindingSuffix() {
  if (state.bootstrap?.resolved?.paused) return ` · ${uiT('header.pausedPill')}`;
  return getDeliveryTimingSuffix();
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

async function selectCard(scope, kind, rawVal, name) {
  const field = kind === 'character' ? 'characterId' : 'userId';
  const val = rawVal === '__none__' ? null : rawVal;
  try {
    if (!await setBinding(scope, { [field]: val })) return;
    showToast(describeBindingFeedback(scope, kind, rawVal, name));
  } catch (err) {
    showToast(err.message, true);
  }
}

async function useSavedCard() {
  const ed = state.editor;
  const button = $('btn-use-card');
  if (!button || button.hidden || button.disabled || ed.selecting || ed.dirty || ed.isNew) return;
  ed.selecting = true;
  renderEditorSelection();
  try {
    // The editor always targets the visible chat, regardless of Stage scope.
    await selectCard('conversation', ed.kind, ed.id, ed.name);
  } finally {
    ed.selecting = false;
    renderEditorSelection();
  }
}

async function handlePauseToggle() {
  if (!state.conversationId) return;
  const nextPaused = !state.bootstrap?.resolved?.paused;
  try {
    if (!await setBinding('conversation', { paused: nextPaused })) return;
    const base = nextPaused ? uiT('toast.paused') : uiT('toast.resumed');
    showToast(`${base}${getDeliveryTimingSuffix({ reinject: !nextPaused })}`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleReanchor() {
  if (!state.conversationId) return;
  try {
    if (!await updateChat('/api/conversation/reanchor')) return;
    showToast(uiT('toast.reanchored'));
  } catch (err) {
    showToast(err.message, true);
  }
}

// ---------------- Visual Soul Volume Meter & Preview Modal (Creative 4) ----------------
function renderVolumeMeter(breakdown, deliveryStatus, active) {
  const barEl = $('volume-meter-bar');
  const legendEl = $('volume-meter-legend');
  const delPill = $('preview-delivery-pill');
  const kvPill = $('preview-kv-pill');

  if (delPill) {
    const ds = deliveryStatus || state.bootstrap?.deliveryStatus || null;
    delPill.textContent = ds?.label || uiT('header.deliveryDefault');
    delPill.title = ds?.detail || ds?.label || '';
    delPill.dataset.tone = ds?.tone || 'muted';
  }
  if (kvPill) {
    const dsState = deliveryStatus?.state || state.bootstrap?.deliveryStatus?.state || 'inactive';
    if (dsState === 'verified') {
      kvPill.dataset.kv = 'steady';
      kvPill.textContent = uiT('preview.kvSteady');
    } else if (active || dsState === 'pending_inject') {
      kvPill.dataset.kv = 'pending';
      kvPill.textContent = uiT('preview.kvPending');
    } else {
      kvPill.dataset.kv = 'idle';
      kvPill.textContent = uiT('preview.kvIdle');
    }
  }

  const segments = [
    { key: 'protocol', label: uiT('preview.segProtocol'), tokens: Number(breakdown?.protocol || 0) },
    { key: 'character', label: uiT('preview.segCharacter'), tokens: Number(breakdown?.character || 0) },
    { key: 'user', label: uiT('preview.segUser'), tokens: Number(breakdown?.user || 0) },
    { key: 'pair', label: uiT('preview.segPair'), tokens: Number(breakdown?.pair || 0) },
    { key: 'memory', label: uiT('preview.segMemory'), tokens: Number(breakdown?.memory || 0) },
  ];
  const sumSegs = segments.reduce((acc, s) => acc + Math.max(0, s.tokens), 0);
  const total = Math.max(Number(breakdown?.total || 0), sumSegs);

  if (barEl) {
    if (total <= 0) {
      barEl.innerHTML = '';
    } else {
      barEl.innerHTML = segments
        .filter((s) => s.tokens > 0)
        .map((s) => {
          const pct = ((s.tokens / total) * 100).toFixed(2);
          return `<span class="volume-bar-seg" data-seg="${s.key}" style="width:${pct}%" title="${escapeHtml(`${s.label}: ~${s.tokens} tok (${Math.round((s.tokens / total) * 100)}%)`)}"></span>`;
        })
        .join('');
    }
  }

  if (legendEl) {
    if (total <= 0) {
      legendEl.innerHTML = `<div class="field-caption">${escapeHtml(uiT('preview.volumeEmpty'))}</div>`;
    } else {
      legendEl.innerHTML = segments
        .map((s) => {
          const pct = total > 0 ? Math.round((s.tokens / total) * 100) : 0;
          return `
            <div class="volume-legend-item">
              <span class="volume-legend-dot" data-seg="${s.key}"></span>
              <span>${escapeHtml(s.label)}</span>
              <span class="volume-legend-val">${s.tokens} (${pct}%)</span>
            </div>
          `;
        })
        .join('');
    }
  }
}

function renderPreviewBadge(el, res) {
  if (!el) return;
  const view = res?.badgeView;
  if (!view || typeof view !== 'object') {
    el.textContent = res?.badgeMarkdown || '—';
    return;
  }

  const avatars = Array.isArray(view.avatars) ? view.avatars.filter((a) => a && a.avatarUrl) : [];
  let avatarHtml = '';
  if (avatars.length > 0) {
    const items = avatars.map((a, idx) => {
      const cls = idx > 0 ? 'preview-badge-avatar preview-badge-avatar--overlap' : 'preview-badge-avatar';
      return `<img class="${cls}" src="${escapeHtml(a.avatarUrl)}" width="20" height="20" alt="${escapeHtml(a.name || '')}" />`;
    });
    avatarHtml =
      items.length > 1
        ? `<span class="preview-badge-avatars">${items.join('')}</span>`
        : items[0];
  } else {
    const glyph = view.showPair && view.initial ? view.initial : view.icon || '✨';
    avatarHtml = `<span class="preview-badge-initial">${escapeHtml(glyph)}</span>`;
  }

  const rowParts = [avatarHtml];
  if (view.showPair && view.pair) {
    rowParts.push(`<span class="preview-badge-name">${escapeHtml(view.pair)}</span>`);
  }
  const isMidTurn =
    view.type === 'anchor' || view.type === 'reunion' || view.type === 'flashback';
  const statusLabel = `${isMidTurn && view.icon ? `${view.icon} ` : ''}${view.statusText || ''}`;
  rowParts.push(`<span class="preview-badge-status">${escapeHtml(statusLabel)}</span>`);
  if (view.studioLink) {
    rowParts.push(`<span class="preview-badge-sep">·</span><span class="preview-badge-link">Soul Studio</span>`);
  }

  const desc = typeof view.description === 'string' ? view.description.trim() : '';
  if (desc) {
    const cardCls = avatars.length > 1 ? 'preview-badge-pill preview-badge-pill--card preview-badge-pill--dual' : 'preview-badge-pill preview-badge-pill--card';
    el.innerHTML = `<span class="${cardCls}"><span class="preview-badge-row">${rowParts.join('')}</span><span class="preview-badge-desc">${escapeHtml(desc)}</span></span>`;
    return;
  }
  el.innerHTML = `<span class="preview-badge-pill"><span class="preview-badge-row">${rowParts.join('')}</span></span>`;
}

function resetPromptPreview() {
  state.previewRequest += 1;
  state.lastPreviewPrompt = '';
  const copy = $('btn-copy-preview');
  if (copy) copy.disabled = true;
  const badgeEl = $('preview-badge-text');
  if (badgeEl) badgeEl.innerHTML = '';
  const promptEl = $('preview-prompt-text');
  if (promptEl) promptEl.textContent = '';
}

async function openPreviewModal() {
  const modal = $('preview-modal');
  if (!modal) return;
  resetPromptPreview();
  const request = state.previewRequest;
  modal.hidden = false;
  const metricsEl = $('preview-modal-metrics');
  if (metricsEl) metricsEl.textContent = uiT('preview.compiling');
  renderVolumeMeter(state.bootstrap?.previewMetrics?.tokenBreakdown || null, state.bootstrap?.deliveryStatus || null, Boolean(state.bootstrap?.resolved?.active));

  try {
    const res = await postChatAction('/api/preview');
    if (request !== state.previewRequest) return;
    if (!res) return closePreviewModal();
    state.lastPreviewPrompt = res.promptText || '';
    const copy = $('btn-copy-preview');
    if (copy) copy.disabled = !state.lastPreviewPrompt;
    const levelLabel = getBudgetLabel(res.tokenLevel);
    if (metricsEl) {
      metricsEl.textContent = uiT('preview.metrics', {
        chars: res.charCount,
        tokens: res.estimatedTokens,
        budget: levelLabel,
      });
    }
    renderVolumeMeter(res.tokenBreakdown || null, res.deliveryStatus || state.bootstrap?.deliveryStatus || null, Boolean(res.active));
    const badgeText = $('preview-badge-text');
    const promptText = $('preview-prompt-text');
    renderPreviewBadge(badgeText, res);
    if (promptText) promptText.textContent = res.promptText || uiT('preview.emptyPrompt');
  } catch (err) {
    if (request !== state.previewRequest) return;
    if (metricsEl) metricsEl.textContent = uiT('preview.failed');
    const promptText = $('preview-prompt-text');
    if (promptText) promptText.textContent = err.message;
  }
}

function closePreviewModal() {
  resetPromptPreview();
  const modal = $('preview-modal');
  if (modal) modal.hidden = true;
}

// Notes use the text and target that were visible when editing began. Polls
// may update other fields while a save or conflict review is in progress.
function createNoteDraft(source, target = null) {
  return {
    target,
    text: source?.content ?? source?.body ?? '',
    revision: source?.revision ?? '',
    dirty: false,
    saving: false,
    conflict: null,
  };
}

const NOTE_CONTROLS = {
  pair: { input: 'pair-body-input', save: 'btn-save-pair', toast: 'toast.pairSaved' },
  shared: { input: 'mem-shared-input', save: 'btn-mem-shared-save', toast: 'toast.sharedSaved' },
  core: { input: 'mem-core-input', save: 'btn-mem-core-save', toast: 'toast.coreSaved' },
};

function toggleNoteComposer(kind, edit = false) {
  const j = state.journal;
  const note = state.notes[kind];
  if (!note.target || note.saving || (edit && note.dirty)) return;
  j.noteForms[kind] = !j.noteForms[kind];
  if (!note.dirty) {
    const current = createNoteDraft(j.bundle[kind], note.target);
    if (j.noteForms[kind] && !edit) {
      current.appendBase = current.text;
      current.text = '';
    }
    state.notes[kind] = current;
  }
  renderJournalTab();
  if (j.noteForms[kind]) $(NOTE_CONTROLS[kind].input)?.focus();
}

function renderNoteControls(kind) {
  const note = state.notes[kind];
  const controls = NOTE_CONTROLS[kind];
  const save = $(controls.save);
  const input = $(controls.input);
  const panel = $(kind + '-note-conflict');
  if (input) {
    input.disabled = !note.target;
    if (kind !== 'pair') input.readOnly = note.saving && note.appendBase !== undefined;
    if (input.value !== note.text) input.value = note.text;
  }
  if (save) {
    save.hidden = Boolean(note.conflict);
    save.disabled = !note.target || note.saving || (note.appendBase !== undefined && !note.text.trim());
  }
  if (kind === 'pair') {
    const discard = $('btn-discard-pair');
    if (discard) {
      discard.hidden = !note.dirty || Boolean(note.conflict);
      discard.disabled = note.saving;
    }
  }
  if (!panel) return;
  panel.hidden = !note.conflict;
  if (!note.conflict) {
    if (panel.dataset.version) {
      panel.innerHTML = '';
      delete panel.dataset.version;
    }
    return;
  }
  const version = getUiLang() + ':' + note.conflict.revision;
  if (panel.dataset.version !== version) {
    panel.dataset.version = version;
    panel.innerHTML = `
      <span class="inline-confirm-text">${escapeHtml(uiT(note.appendBase !== undefined ? 'journal.appendChanged' : 'note.conflict'))}</span>
      <pre class="note-comparison" tabindex="0">${escapeHtml(note.conflict.text || uiT('note.empty'))}</pre>
      <div class="inline-confirm-actions">
        <button type="button" class="btn-ghost btn-xs" data-note-choice="discard">${escapeHtml(uiT('note.discard'))}</button>
        <button type="button" class="btn-danger btn-xs" data-note-choice="replace">${escapeHtml(uiT(note.appendBase !== undefined ? 'journal.appendLatest' : 'note.replace'))}</button>
      </div>`;
  }
  for (const btn of panel.querySelectorAll('[data-note-choice]')) btn.disabled = note.saving;
}

async function saveNote(kind, { replace = false } = {}) {
  const note = state.notes[kind];
  if (!note.target || note.saving) return;
  const panel = $(kind + '-note-conflict');
  if (Boolean(note.conflict) !== replace) {
    panel?.scrollIntoView?.({ block: 'nearest' });
    return;
  }
  const pair = kind === 'pair';
  const { target, text } = note;
  const append = note.appendBase !== undefined;
  if (append && !text.trim()) return;
  // On conflict the reviewed latest revision becomes the base for the append.
  const content = append ? [note.conflict?.text ?? note.appendBase, text.trim()].filter(Boolean).join('\n\n') : text;
  const expectedRevision = note.conflict?.revision ?? note.revision;
  note.saving = true;
  renderNoteControls(kind);
  try {
    const res = pair
      ? await postApi('/api/pair/save', { ...target, body: text, expectedRevision })
      : await postApi('/api/memory/save', {
          ...target, target: kind, content, expectedRevision,
          conversationId: state.conversationId, workspacePath: state.workspacePath,
        });
    if (state.notes[kind] !== note) return;
    if (!pair && !sameMemoryTarget(target, res.bundle)) return;
    note.conflict = null;
    note.revision = (pair ? res.pair : res.bundle[kind]).revision;
    note.dirty = note.text !== text;
    if (!pair && !note.dirty) {
      state.journal.noteForms[kind] = false;
      note.text = res.bundle[kind].content;
      delete note.appendBase;
    }
    if (pair) {
      if (sameMemoryTarget(target, state.bootstrap.resolved)) state.bootstrap.pair = res.pair;
      if (!note.dirty) resetPairDraft();
      renderStageTab();
      await fetchBootstrap({ silent: true });
    } else {
      applyMemoryResponse(res, { preserveDrafts: true });
    }
    showToast(uiT(NOTE_CONTROLS[kind].toast));
    maybeFlushPendingHotReload();
  } catch (err) {
    if (state.notes[kind] !== note) return;
    if (err.data?.code !== 'ERR_NOTE_CHANGED') return showToast(err.message, true);
    note.dirty = true;
    note.conflict = err.data.current;
    renderNoteControls(kind);
    panel?.scrollIntoView?.({ block: 'nearest' });
  } finally {
    note.saving = false;
    if (state.notes[kind] === note) {
      renderNoteControls(kind);
      if (!pair && state.journal.subview === kind) $('btn-journal-new-toggle').disabled = !note.target;
    }
  }
}

function discardNote(kind) {
  const note = state.notes[kind];
  if (note.saving) return;
  const latest = note.conflict && { content: note.conflict.text, revision: note.conflict.revision };
  if (kind === 'pair') {
    resetPairDraft();
    if (latest && sameMemoryTarget(note.target, state.notes.pair.target)) {
      state.notes.pair = createNoteDraft(latest, note.target);
    }
    renderStageTab();
    void fetchBootstrap({ silent: true });
  } else {
    state.journal.noteForms[kind] = false;
    state.notes[kind] = createNoteDraft(latest, note.target);
    renderJournalTab();
    void fetchMemoryBundle({ silent: true });
  }
  maybeFlushPendingHotReload();
}

// A deep link and a list click are competing selections. Neither may replace
// a draft started after the request or reopen the editor after navigation.
function openLibraryCard(kind, id, { focus = false } = {}) {
  const show = view => {
    if (state.activeTab !== 'library') switchTab('library');
    if (state.libKind === kind && state.libView === view) return;
    state.libKind = kind;
    state.libView = view;
    renderLibraryTab();
  };
  if (id && !state.editor.isNew && state.editor.kind === kind && state.editor.id === id) {
    state.libReadSeq++;
    show('editor');
    if (focus) $(state.editor.rawMode ? 'field-card-raw' : 'field-card-body')?.focus();
    return;
  }
  guardUnsavedEditor(async () => {
    const editor = state.editor;
    const seq = ++state.libReadSeq;
    show('list');
    if (!id) return;
    const stillSelected = () => state.libReadSeq === seq && state.libKind === kind &&
      state.libView === 'list' && state.editor === editor && !editor.dirty;
    try {
      const res = await postApi('/api/cards/get', { kind, id });
      if (!stillSelected() || !res?.card) return;
      loadCardIntoEditor(kind, res.card);
      if (focus) $('field-card-body')?.focus();
    } catch (err) {
      if (stillSelected()) showToast(err.message, true);
    }
  });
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

async function handleSaveCard({ replace = null } = {}) {
  const ed = state.editor;
  if (ed.saving || ed.deleting || ed.cloning) return false;
  if (ed.conflict && !replace) {
    $('editor-file-conflict')?.scrollIntoView?.({ block: 'nearest' });
    return false;
  }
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
        meta.anchor = ed.anchor.trim();
      }
      payload = {
        kind: ed.kind,
        ...(ed.isNew ? { createNew: true } : { id: ed.id }),
        meta,
        body: ed.body,
      };
    }

    if (!ed.isNew) payload.expectedRevision = replace?.revision || ed.revision;
    // Resolving a text conflict must not remove a newer avatar on disk.
    if (replace) payload.meta = { ...payload.meta, avatar: replace.avatar || '' };
    ed.saving = true;
    updateEditorMetrics();
    const editSeq = ed.editSeq;
    const res = await postApi('/api/cards/save', payload);
    if (state.editor !== ed || ed.editSeq !== editSeq) {
      // Keep newer input, including the draft of a card that has just received its first id.
      if (state.editor === ed) {
        ed.id = res.card.id;
        ed.isNew = false;
        ed.revision = res.card.revision;
        ed.conflict = null;
        ed.updatedAt = res.card.updatedAt;
        ed.avatar = res.card.avatar || '';
        ed.avatarUrl = res.card.avatarUrl || '';
        if (!ed.rawMode) ed.rawMarkdown = res.card.rawMarkdown;
        renderEditorForm();
      }
      await fetchBootstrap({ silent: true });
      return false;
    }
    loadCardIntoEditor(ed.kind, res.card, { enterEditor: state.libView === 'editor', rawMode: ed.rawMode });
    const savedEditor = state.editor;
    await fetchBootstrap({ silent: true });
    if (state.editor !== savedEditor || savedEditor.dirty) return false;
    if (ed.isNew && state.libView === 'editor' && state.activeTab === 'library' && !ed.pendingAction) {
      $('btn-use-card')?.scrollIntoView?.({ block: 'nearest' });
    } else {
      showToast(uiT(ed.isNew ? 'toast.cardCreated' : 'toast.cardSaved'));
    }
    maybeFlushPendingHotReload();
    return true;
  } catch (err) {
    handleCardWriteError(ed, err);
    return false;
  } finally {
    ed.saving = false;
    if (state.editor === ed) updateEditorMetrics();
  }
}

async function handleCloneCard() {
  const ed = state.editor;
  if (ed.isNew || ed.cloning || ed.saving || ed.deleting) return;
  ed.cloning = true;
  updateEditorMetrics();
  const editSeq = ed.editSeq;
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
        meta.anchor = ed.anchor;
      }
      payload = {
        kind: ed.kind,
        createNew: true,
        // Preserve custom header fields, then overlay unsaved form edits.
        rawMarkdown: ed.rawMarkdown,
        meta,
        body: ed.body,
      };
    }
    const res = await postApi('/api/cards/save', { ...payload, copyOf: ed.id });
    if (state.editor === ed && ed.editSeq === editSeq) {
      loadCardIntoEditor(ed.kind, res.card, { enterEditor: true });
    }
    await fetchBootstrap({ silent: true });
    showToast(uiT('toast.cardCloned', { name: res.card.name }));
  } catch (err) {
    showToast(err.message, true);
  } finally {
    ed.cloning = false;
    if (state.editor === ed) updateEditorMetrics();
  }
}

async function handleConfirmDeleteCard() {
  const ed = state.editor;
  if (ed.isNew || !ed.id || ed.saving || ed.deleting) return;
  const editSeq = ed.editSeq;
  ed.deleting = true;
  try {
    await postApi('/api/cards/delete', { kind: ed.kind, id: ed.id, expectedRevision: ed.revision });
    ed.confirmDelete = false;
    await fetchBootstrap({ silent: true });
    if (state.editor === ed && ed.editSeq === editSeq && state.libKind === ed.kind) {
      state.libView = 'list';
      const remaining = getCardsByKind(ed.kind).find((c) => c.id !== ed.id);
      if (remaining) loadCardIntoEditor(ed.kind, remaining, { enterEditor: false });
      else startNewCardEditor(ed.kind, { enterEditor: false, focusName: false });
    }
    showToast(uiT('toast.cardDeleted'));
    maybeFlushPendingHotReload();
  } catch (err) {
    handleCardWriteError(ed, err);
  } finally {
    ed.deleting = false;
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
        expectedRevision: ed.revision,
        mimeType: file.type || '',
        base64: dataUrl,
      });
      if (state.editor === ed && !ed.rawMode) {
        ed.avatar = res.fileName;
        ed.avatarUrl = res.url;
        ed.revision = res.card?.revision;
        ed.updatedAt = res.card?.updatedAt || new Date().toISOString();
        ed.rawMarkdown = res.card?.rawMarkdown || ed.rawMarkdown;
        renderEditorForm();
      }
      await fetchBootstrap({ silent: true });
      showToast(uiT('toast.avatarUpdated'));
    } catch (err) {
      handleCardWriteError(ed, err);
    }
  };
  reader.readAsDataURL(file);
}

async function handleClearAvatar() {
  const ed = state.editor;
  if (ed.isNew || !ed.id || !ed.avatar) return;
  ed.avatar = '';
  ed.avatarUrl = '';
  markCardDirty();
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
    if (Number.isInteger(res.stateRevision) && res.stateRevision < state.lastStateRevision) {
      await fetchBootstrap({ silent: true });
      return;
    }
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
      if (res.updateStatus) {
        state.bootstrap.updateStatus = res.updateStatus;
        if (res.updateStatus.dismissed === true || !res.updateStatus.updateAvailable) {
          state.forceShowUpdateBanner = false;
        }
        state.lastUpdateFingerprint = updateFingerprint(res.updateStatus);
      }
    }
    if (isLangChange) {
      state.lastRenderedLang = getUiLang();
      applyStaticI18n();
      renderHeaderAndHero();
      renderUpdateBanner();
      renderStageTab();
      renderLibraryTab();
      renderEditorForm();
      if (state.market.loaded) {
        renderMarketBrowse();
        if (state.market.view === 'detail' && state.market.detailData) {
          renderMarketDetailView();
        }
      }
      renderJournalTab();
      renderSettingsTab();
    } else {
      renderUpdateBanner();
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
  setLanguagePopoverOpen(false);
  const target = normalizeUiLang(nextLang);
  if (target === getUiLang() && state.bootstrap?.settings?.language === target) return;
  await saveSettingsPatch({ language: target });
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

function switchTab(rawTabName) {
  const tabName = normalizeTabName(rawTabName) || 'stage';
  if (state.activeTab === 'library' && tabName !== 'library') state.libReadSeq++;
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
  if (tabName === 'market') {
    if (!state.market.loaded && !state.market.loading) {
      void fetchMarketCatalog({ forceRefresh: false });
    } else {
      renderMarketBrowse();
    }
  } else if (tabName === 'journal') {
    void fetchMemoryBundle({ silent: true, preserveDrafts: true });
  } else if (tabName === 'settings') {
    void refreshPillStatus({ action: 'status', silent: true });
  }
}

// ---------------- Journal Actions ----------------
async function handleAddJournalEntry(asCopy = false) {
  const j = state.journal;
  if (j.composerConflict !== asCopy) {
    $('journal-composer-conflict')?.scrollIntoView?.({ block: 'nearest' });
    return;
  }
  if (!j.characterId || j.adding) return;
  const content = $('journal-add-content').value.trim();
  if (!content) {
    showToast(uiT('toast.journalContentRequired'), true);
    $('journal-add-content')?.focus();
    return;
  }
  const date = $('journal-add-date').value || localJournalDay();
  const tagsText = $('journal-add-tags').value;
  const tags = parseTagsCsv(tagsText);
  const pinned = Boolean($('journal-add-pinned').checked);
  const { composerEntry, composerSeq } = j;
  const updating = composerEntry && !asCopy;
  j.adding = true;
  $('btn-journal-add-save').disabled = true;
  $('btn-journal-add-copy').disabled = true;
  try {
    const res = await postApi('/api/memory/save', {
      target: updating ? 'journal_update' : 'journal_add',
      ...(updating ? { id: composerEntry.id, expectedRevision: composerEntry.revision } : {}),
      ...(asCopy ? { conv: composerEntry.conv } : {}),
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId,
      userId: j.userId,
      content,
      date,
      tags,
      pinned,
    });
    if (!sameMemoryTarget(j, res.bundle)) return;
    if (j.composerSeq === composerSeq) {
      if ($('journal-add-content').value.trim() === content && $('journal-add-tags').value === tagsText &&
          ($('journal-add-date').value || localJournalDay()) === date && Boolean($('journal-add-pinned').checked) === pinned) {
        clearJournalComposer();
      } else {
        // The next Save finishes the same entry if the author kept typing.
        j.composerEntry = res.entry;
        j.composerConflict = false;
      }
    }
    applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: false });
    showToast(uiT(updating ? 'toast.journalUpdated' : 'toast.journalAdded'));
    maybeFlushPendingHotReload();
  } catch (err) {
    if (err.data?.code === 'ERR_JOURNAL_CHANGED' && j.composerSeq === composerSeq) {
      j.composerConflict = true;
      renderJournalTab();
      $('journal-composer-conflict')?.scrollIntoView?.({ block: 'nearest' });
      void fetchMemoryBundle({ silent: true });
    } else {
      showToast(err.message, true);
    }
  } finally {
    j.adding = false;
    $('btn-journal-add-save').disabled = false;
    $('btn-journal-add-copy').disabled = false;
  }
}

async function saveInlineJournalEdit(id, cardEl = null, asCopy = false) {
  const j = state.journal;
  const draft = j.editDraft;
  if (!draft || draft.saving || draft.id !== id || !j.characterId) return false;
  if (Boolean(draft.conflict) !== asCopy) {
    $('journal-entry-list')?.querySelector?.('[data-journal-edit-copy]')?.focus?.();
    return false;
  }
  const card =
    cardEl ||
    $('journal-entry-list')?.querySelector?.('[data-edit-content]')?.closest?.('.journal-card') ||
    null;
  if (card) {
    syncInlineJournalDraftFromDom(card);
  }
  const content = draft.content.trim();
  const date = draft.date || localJournalDay();
  const tags = parseTagsCsv(draft.tagsText);
  const pinned = draft.pinned;
  if (!content) {
    showToast(uiT('toast.journalEmptyEdit'), true);
    return false;
  }
  draft.saving = true;
  try {
    const res = await postApi('/api/memory/save', {
      target: asCopy ? 'journal_add' : 'journal_update',
      conversationId: state.conversationId,
      workspacePath: state.workspacePath,
      characterId: j.characterId,
      userId: j.userId,
      ...(asCopy ? { conv: draft.source.conv } : { id, expectedRevision: draft.source.revision }),
      content, date, tags, pinned,
    });
    if (!sameMemoryTarget(j, res.bundle)) return false;
    syncInlineJournalDraftFromDom();
    if (j.editDraft === draft && draft.content.trim() === content && draft.date === date && draft.pinned === pinned &&
        JSON.stringify(parseTagsCsv(draft.tagsText)) === JSON.stringify(tags)) {
      j.editDraft = null;
    } else if (res.entry) {
      draft.source = res.entry;
      draft.id = res.entry.id;
      draft.conflict = false;
    }
    applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: !asCopy });
    showToast(uiT(asCopy ? 'toast.journalAdded' : 'toast.journalUpdated'));
    maybeFlushPendingHotReload();
    return true;
  } catch (err) {
    if (err.data?.code === 'ERR_JOURNAL_CHANGED' && j.editDraft === draft) {
      syncInlineJournalDraftFromDom();
      draft.conflict = true;
      renderJournalEntries({ preserveInlineEdit: false });
      $('journal-entry-list')?.querySelector?.('[data-journal-edit-copy]')?.focus?.();
      void fetchMemoryBundle({ silent: true });
    } else {
      showToast(err.message, true);
    }
    return false;
  } finally {
    draft.saving = false;
  }
}

function handleJournalActionError(err) {
  if (err.data?.code !== 'ERR_JOURNAL_CHANGED') return showToast(err.message, true);
  state.journal.confirmDelete = null;
  showToast(uiT('journal.entryChanged'), true);
  void fetchMemoryBundle({ silent: true });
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
  document.querySelector('.tab-bar')?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('.tab-btn');
    if (btn && btn.dataset?.tab) {
      switchTab(btn.dataset.tab);
    }
  });

  // Custom Popovers (Header Language, Market Sort, Journal Pickers)
  $('btn-lang-toggle')?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    setLanguagePopoverOpen(!state.langPopoverOpen);
  });
  $('lang-popover')?.addEventListener('click', (e) => {
    const opt = e.target?.closest?.('[data-lang-choice]');
    if (opt && opt.dataset?.langChoice) {
      void handleSetLanguage(opt.dataset.langChoice);
    }
  });
  $('btn-market-sort-toggle')?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    setMarketSortPopoverOpen(!state.marketSortPopoverOpen);
  });
  $('market-sort-popover')?.addEventListener('click', (e) => {
    const opt = e.target?.closest?.('[data-market-sort]');
    if (opt && opt.dataset?.marketSort) {
      state.market.sort = opt.dataset.marketSort;
      setMarketSortPopoverOpen(false);
      renderMarketBrowse();
    }
  });
  $('btn-mem-char-trigger')?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    setMemCharPopoverOpen(!state.memCharPopoverOpen);
  });
  $('mem-char-popover')?.addEventListener('click', (e) => {
    const opt = e.target?.closest?.('[data-mem-pick-char]');
    if (opt && opt.dataset?.memPickChar !== undefined) {
      selectJournalCharacter(opt.dataset.memPickChar);
    }
  });
  $('btn-mem-user-trigger')?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    setMemUserPopoverOpen(!state.memUserPopoverOpen);
  });
  $('mem-user-popover')?.addEventListener('click', (e) => {
    const opt = e.target?.closest?.('[data-mem-pick-user]');
    if (opt && opt.dataset?.memPickUser !== undefined) {
      selectJournalUser(opt.dataset.memPickUser);
    }
  });
  document.addEventListener('click', (e) => {
    if (state.langPopoverOpen && !e.target?.closest?.('#lang-popover-wrap')) {
      setLanguagePopoverOpen(false);
    }
    if (state.marketSortPopoverOpen && !e.target?.closest?.('#market-sort-wrap')) {
      setMarketSortPopoverOpen(false);
    }
    if (state.memCharPopoverOpen && !e.target?.closest?.('#mem-char-wrap')) {
      setMemCharPopoverOpen(false);
    }
    if (state.memUserPopoverOpen && !e.target?.closest?.('#mem-user-wrap')) {
      setMemUserPopoverOpen(false);
    }
  });

  // Bootstrap error retry
  $('btn-retry-bootstrap')?.addEventListener('click', () => {
    state.bootstrapError = '';
    renderBootstrapError();
    void fetchBootstrap({ silent: false });
  });

  // Update Banner actions
  $('btn-banner-apply-update')?.addEventListener('click', () => void handleApplyUpdate());
  $('btn-banner-snooze')?.addEventListener('click', () => {
    state.updateSnoozedVersion = state.bootstrap?.updateStatus?.latestVersion || '';
    state.forceShowUpdateBanner = false;
    renderUpdateBanner();
  });
  $('btn-banner-dismiss')?.addEventListener('click', () => void handleDismissUpdate({ clear: false }));

  // Zero-state welcome CTAs
  $('btn-zero-explore-market')?.addEventListener('click', () => switchTab('market'));
  $('btn-zero-create-card')?.addEventListener('click', () => {
    state.libKind = 'character';
    switchTab('library');
    startNewCardEditor('character', { enterEditor: true, focusName: true });
  });

  // Preview Modal (Visual Soul Volume Meter)
  $('btn-open-preview')?.addEventListener('click', () => void openPreviewModal());
  $('btn-close-preview')?.addEventListener('click', closePreviewModal);
  $('btn-done-preview')?.addEventListener('click', closePreviewModal);
  $('preview-modal')?.addEventListener('click', (e) => {
    if (e.target === $('preview-modal')) closePreviewModal();
  });
  $('btn-copy-preview')?.addEventListener('click', async () => {
    if (!state.lastPreviewPrompt) {
      showToast(uiT('toast.noPromptToCopy'));
      return;
    }
    const ok = await copyText(state.lastPreviewPrompt);
    showToast(ok ? uiT('toast.previewCopied') : uiT('common.copyFailed'), !ok);
  });

  // Hero Console Actions
  $('btn-toggle-pause')?.addEventListener('click', () => void handlePauseToggle());
  $('btn-reanchor')?.addEventListener('click', () => void handleReanchor());

  // Avatar Quick-Switch Dock (Favorites)
  $('btn-start-add-favorite')?.addEventListener('click', () => {
    const resolved = state.bootstrap?.resolved || {};
    const names = [resolved.character?.name, resolved.user?.name].filter(Boolean);
    const bar = $('favorite-add-bar');
    const input = $('input-favorite-label');
    if (input) input.value = names.length > 0 ? names.join(' × ') : uiT('common.vanillaAgy');
    if (bar) bar.hidden = false;
    input?.focus();
    input?.select();
  });
  $('btn-cancel-add-favorite')?.addEventListener('click', () => {
    const bar = $('favorite-add-bar');
    if (bar) bar.hidden = true;
  });
  const submitFavorite = async () => {
    const label = ($('input-favorite-label')?.value || '').trim();
    const resolved = state.bootstrap?.resolved || {};
    if (!label) {
      showToast(uiT('toast.favLabelRequired'), true);
      return;
    }
    try {
      const saved = await updateChat('/api/favorites/save', {
        action: 'add',
        favorite: {
          label,
          characterId: resolved.characterId ?? null,
          userId: resolved.userId ?? null,
        },
      });
      if (!saved) return;
      const bar = $('favorite-add-bar');
      if (bar) bar.hidden = true;
      showToast(uiT('toast.favAdded', { label }));
    } catch (err) {
      showToast(err.message, true);
    }
  };
  $('btn-confirm-add-favorite')?.addEventListener('click', () => void submitFavorite());
  $('input-favorite-label')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitFavorite();
    } else if (e.key === 'Escape') {
      const bar = $('favorite-add-bar');
      if (bar) bar.hidden = true;
    }
  });

  $('favorites-bar')?.addEventListener('click', async (e) => {
    const applyBtn = e.target?.closest?.('[data-fav-apply]');
    if (applyBtn) {
      try {
        const targetScope = isDraftScope() ? 'draft' : state.scope;
        const applied = await updateChat('/api/favorites/save', {
          action: 'apply',
          id: applyBtn.dataset.favApply,
          scope: targetScope,
        });
        if (!applied) return;
        const favBase = targetScope === 'draft' ? uiT('toast.draftFavApplied') : uiT('toast.favApplied');
        showToast(`${favBase}${getDeliveryTimingSuffix()}`);
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }
    const delBtn = e.target?.closest?.('[data-fav-delete]');
    if (delBtn) {
      try {
        const deleted = await updateChat('/api/favorites/save', {
          action: 'delete',
          id: delBtn.dataset.favDelete,
        });
        if (!deleted) return;
        showToast(uiT('toast.favRemoved'));
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  // Scope Selector
  $('scope-selector')?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-scope]');
    if (!btn || btn.disabled) return;
    state.scope = btn.dataset.scope;
    renderStageTab();
  });
  $('btn-clear-draft')?.addEventListener('click', () => void handleClearDraft());

  // Stage Persona Tile & Header-Special Pill Selection
  const handleStageBindClick = async (e) => {
    const createBtn = e.target?.closest?.('[data-stage-create-kind]');
    if (createBtn) {
      const targetKind = createBtn.dataset.stageCreateKind === 'user' ? 'user' : 'character';
      guardUnsavedEditor(() => {
        state.libKind = targetKind;
        switchTab('library');
        startNewCardEditor(targetKind, { enterEditor: true, focusName: true });
      });
      return;
    }
    const target = e.target?.closest?.('[data-bind-kind]');
    if (!target) return;
    const kind = target.dataset.bindKind;
    const rawVal = target.dataset.bindValue;
    const chosenName = target.querySelector?.('.tile-name')?.textContent || '';
    await selectCard(state.scope, kind, rawVal, chosenName);
  };
  $('stage-character-grid')?.addEventListener('click', (e) => void handleStageBindClick(e));
  $('stage-user-grid')?.addEventListener('click', (e) => void handleStageBindClick(e));
  $('stage-character-special')?.addEventListener('click', (e) => void handleStageBindClick(e));
  $('stage-user-special')?.addEventListener('click', (e) => void handleStageBindClick(e));

  for (const [kind, controls] of Object.entries(NOTE_CONTROLS)) {
    $(controls.input)?.addEventListener('input', e => {
      const note = state.notes[kind];
      note.text = e.target.value;
      note.dirty = true;
      if (kind === 'pair') {
        const badge = $('pair-summary-badge');
        if (badge) badge.textContent = uiT('pair.statusUnsaved');
        const status = $('pair-save-status');
        if (status) status.textContent = uiT('pair.statusUnsaved');
        renderNoteControls(kind);
      } else {
        if (note.appendBase !== undefined) {
          note.dirty = Boolean(note.text.trim());
          renderNoteControls(kind);
        }
        updateMemoryTextMetrics();
      }
    });
    $(controls.save)?.addEventListener('click', () => void saveNote(kind));
    $(kind + '-note-conflict')?.addEventListener('click', e => {
      const action = e.target?.closest?.('[data-note-choice]')?.dataset.noteChoice;
      if (!state.notes[kind].conflict) return;
      if (action === 'discard') discardNote(kind);
      if (action === 'replace') void saveNote(kind, { replace: true });
    });
  }
  $('btn-discard-pair')?.addEventListener('click', () => discardNote('pair'));

  // Macro Insert Buttons
  document.addEventListener('click', (e) => {
    const chip = e.target?.closest?.('[data-insert-text]');
    if (!chip) return;
    const target = chip.dataset.insertTarget === 'pair' ? $('pair-body-input') : $('field-card-body');
    insertTextAtCursor(target, chip.dataset.insertText);
  });

  // Cards Tab: List View <-> Focus Editor View
  document.querySelectorAll('[data-lib-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextKind = btn.dataset.libKind;
      if (nextKind === state.libKind) return;
      guardUnsavedEditor(() => {
        state.libReadSeq++;
        state.libKind = nextKind;
        state.libView = 'list';
        renderLibraryTab();
      });
    });
  });

  $('lib-search-input')?.addEventListener('input', (e) => {
    state.libSearch = e.target.value;
    renderLibraryList();
  });

  $('btn-lib-new')?.addEventListener('click', () => {
    guardUnsavedEditor(() => startNewCardEditor(state.libKind, { enterEditor: true, focusName: true }));
  });

  $('lib-card-list')?.addEventListener('click', (e) => {
    if (e.target?.closest?.('[data-lib-goto-market]')) {
      switchTab('market');
      return;
    }
    if (e.target?.closest?.('[data-lib-create-new]')) {
      guardUnsavedEditor(() => startNewCardEditor(state.libKind, { enterEditor: true, focusName: true }));
      return;
    }
    const item = e.target?.closest?.('[data-lib-select]');
    if (!item) return;
    openLibraryCard(state.libKind, item.dataset.libSelect);
  });

  $('btn-editor-back')?.addEventListener('click', () => {
    guardUnsavedEditor(() => {
      state.libView = 'list';
      renderLibraryTab();
    });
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
    const ed = state.editor;
    if (ed.saving || ed.cloning) return;
    const nextAction = ed.pendingAction;
    const current = !ed.isNew && getCardsByKind(ed.kind).find((c) => c.id === ed.id);
    if (current) loadCardIntoEditor(ed.kind, current, { enterEditor: false, rawMode: ed.rawMode });
    else startNewCardEditor(ed.kind, { enterEditor: false, focusName: false });
    maybeFlushPendingHotReload();
    if (!state.hotReloadInFlight && typeof nextAction === 'function') {
      void nextAction();
    }
  });
  $('btn-unsaved-cancel')?.addEventListener('click', () => clearEditorPendingAction());

  // Editor Toolbar Actions (History, Share, Raw, Clone, Delete)
  $('btn-editor-history')?.addEventListener('click', () => guardUnsavedEditor(openHistoryModal));
  $('btn-editor-share')?.addEventListener('click', () => guardUnsavedEditor(openShareModal));
  $('btn-editor-raw-toggle')?.addEventListener('click', () => {
    if (state.editor.isNew) return;
    if (state.editor.dirty) {
      showToast(uiT('toast.saveBeforeRawToggle'), true);
      return;
    }
    state.editor.rawMode = !state.editor.rawMode;
    renderEditorForm();
  });
  $('btn-editor-clone')?.addEventListener('click', () => void handleCloneCard());
  $('btn-editor-conflict-copy')?.addEventListener('click', () => void handleCloneCard());
  $('btn-editor-conflict-overwrite')?.addEventListener('click', () => {
    const replace = state.editor.conflict?.current;
    if (replace) void handleSaveCard({ replace });
  });
  $('btn-editor-conflict-cancel')?.addEventListener('click', () => {
    state.editor.conflict = null;
    renderCardConflict();
    $(state.editor.rawMode ? 'field-card-raw' : 'field-card-body')?.focus();
  });
  $('btn-editor-delete')?.addEventListener('click', () => {
    if (state.editor.isNew) return;
    state.editor.confirmDelete = !state.editor.confirmDelete;
    renderEditorForm();
  });
  $('btn-cancel-delete')?.addEventListener('click', () => {
    state.editor.confirmDelete = false;
    renderEditorForm();
  });
  $('btn-confirm-delete')?.addEventListener('click', () => void handleConfirmDeleteCard());

  // History Modal events
  $('btn-close-history')?.addEventListener('click', closeHistoryModal);
  $('btn-done-history')?.addEventListener('click', closeHistoryModal);
  $('history-modal')?.addEventListener('click', (e) => {
    if (e.target === $('history-modal')) closeHistoryModal();
  });
  $('history-backup-list')?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-backup-file]');
    if (btn && btn.dataset?.backupFile) {
      void selectBackupSnapshot(btn.dataset.backupFile);
    }
  });
  $('btn-history-restore')?.addEventListener('click', () => void handleRestoreBackup());

  // Share Modal events
  $('btn-close-share')?.addEventListener('click', closeShareModal);
  $('btn-done-share')?.addEventListener('click', closeShareModal);
  $('share-modal')?.addEventListener('click', (e) => {
    if (e.target === $('share-modal')) closeShareModal();
  });
  $('share-mode-bar')?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-share-tab]');
    if (!btn || !btn.dataset?.shareTab || state.share.kind === 'user') return;
    state.share.activeTab = btn.dataset.shareTab;
    renderShareModal();
  });
  const copyShareMd = async () => {
    const text = state.share.bundle?.pureMarkdown || '';
    if (!text) return;
    const ok = await copyText(text);
    showToast(ok ? uiT('share.copiedMd') : uiT('common.copyFailed'), !ok);
  };
  $('btn-share-copy-md')?.addEventListener('click', () => void copyShareMd());
  $('btn-share-copy-md-alt')?.addEventListener('click', () => void copyShareMd());
  $('btn-share-copy-meta')?.addEventListener('click', async () => {
    const text = state.share.bundle?.metaJson || '';
    if (!text) return;
    const ok = await copyText(text);
    showToast(ok ? uiT('share.copiedMeta') : uiT('common.copyFailed'), !ok);
  });

  // Avatar Upload & Clear
  $('input-avatar-file')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleAvatarUpload(file);
  });
  $('btn-clear-avatar')?.addEventListener('click', () => void handleClearAvatar());

  // Structured Editor Fields
  $('field-card-name')?.addEventListener('input', (e) => {
    state.editor.name = e.target.value;
    markCardDirty();
    updateEditorMetrics();
  });
  $('field-card-tagline')?.addEventListener('input', (e) => {
    state.editor.tagline = e.target.value;
    markCardDirty();
    updateEditorMetrics();
  });
  $('field-card-anchor')?.addEventListener('input', (e) => {
    state.editor.anchor = e.target.value;
    markCardDirty();
    updateEditorMetrics();
  });
  $('field-card-tags')?.addEventListener('input', (e) => {
    state.editor.tagsText = e.target.value;
    markCardDirty();
    updateEditorMetrics();
  });
  $('field-card-body')?.addEventListener('input', (e) => {
    state.editor.body = e.target.value;
    markCardDirty();
    updateEditorMetrics();
  });
  $('field-card-raw')?.addEventListener('input', (e) => {
    state.editor.rawMarkdown = e.target.value;
    markCardDirty();
    updateEditorMetrics();
  });

  $('btn-insert-skeleton')?.addEventListener('click', () => {
    const skeleton = getCardSkeleton(state.editor.kind);
    const ta = $('field-card-body');
    if (ta) ta.value = skeleton;
    state.editor.body = skeleton;
    markCardDirty();
    updateEditorMetrics();
    ta?.focus();
  });

  $('btn-save-card')?.addEventListener('click', () => void handleSaveCard());
  $('btn-use-card')?.addEventListener('click', () => void useSavedCard());

  // Soul Market Events
  $('market-search-input')?.addEventListener('input', (e) => {
    state.market.search = e.target.value;
    renderMarketBrowse();
  });
  $('btn-market-refresh')?.addEventListener('click', () => void fetchMarketCatalog({ forceRefresh: true }));
  $('btn-market-retry')?.addEventListener('click', () => void fetchMarketCatalog({ forceRefresh: true }));
  $('btn-market-open-import')?.addEventListener('click', openImportModal);
  $('btn-market-all-langs')?.addEventListener('click', () => {
    state.market.allLanguages = !state.market.allLanguages;
    renderMarketBrowse();
  });
  $('market-sort-select')?.addEventListener('change', (e) => {
    state.market.sort = e.target.value || 'recommended';
    renderMarketBrowse();
  });
  $('market-category-bar')?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-market-cat]');
    if (!btn || !btn.dataset?.marketCat) return;
    state.market.category = btn.dataset.marketCat;
    renderMarketBrowse();
  });

  // Safe avatar fallback on broken market proxy image (capture phase, no inline onerror)
  const handleBrokenMarketImg = (e) => {
    if (e.target && e.target.tagName === 'IMG') {
      e.target.hidden = true;
    }
  };
  $('market-card-list')?.addEventListener('error', handleBrokenMarketImg, true);
  $('market-detail-content')?.addEventListener('error', handleBrokenMarketImg, true);

  $('market-card-list')?.addEventListener('click', (e) => {
    if (e.target?.closest?.('[data-market-retry]')) {
      void fetchMarketCatalog({ forceRefresh: true });
      return;
    }
    if (e.target?.closest?.('[data-market-enable-all-langs]')) {
      state.market.allLanguages = true;
      renderMarketBrowse();
      return;
    }
    const row = e.target?.closest?.('[data-market-open]');
    if (row && row.dataset?.marketOpen) {
      void openMarketDetail(row.dataset.marketOpen, row.dataset.marketLang || getUiLang());
    }
  });

  $('btn-market-detail-back')?.addEventListener('click', () => {
    state.market.detailRequest++;
    state.market.view = 'browse';
    state.market.detailKey = '';
    renderMarketBrowse();
  });

  $('market-detail-content')?.addEventListener('click', async (e) => {
    const langBtn = e.target?.closest?.('[data-detail-lang]');
    if (langBtn && langBtn.dataset?.detailLang) {
      const nextLang = langBtn.dataset.detailLang;
      if (nextLang !== state.market.detailLang) {
        void openMarketDetail(state.market.detailKey, nextLang);
      }
      return;
    }
    if (e.target?.closest?.('#btn-market-copy-prompt')) {
      const text = state.market.detailData?.rawMarkdown || state.market.detailData?.parsed?.body || '';
      if (!text) return;
      const ok = await copyText(text);
      showToast(ok ? uiT('market.promptCopied') : uiT('common.copyFailed'), !ok);
    }
  });

  $('market-detail-actions')?.addEventListener('click', (e) => {
    const m = state.market;
    if (m.detailError && e.target?.closest?.('[data-market-retry-detail]')) {
      void openMarketDetail(m.detailKey, m.detailLang);
      return;
    }
    if (!m.detailData || m.detailLoading) return;
    const btn = e.target?.closest?.('[data-market-adopt]');
    if (!btn || btn.disabled) return;
    const mode = btn.dataset.marketAdopt;
    const key = state.market.detailKey;
    const lang = state.market.detailLang || getUiLang();
    if (!key) return;
    void executeMarketAdopt({
      key,
      lang,
      expectedPreviewId: m.detailData.previewId,
      bindNow: mode === 'bind',
    });
  });

  // Market Conflict Modal Events
  $('btn-close-conflict')?.addEventListener('click', closeConflictModal);
  $('btn-conflict-cancel')?.addEventListener('click', closeConflictModal);
  $('market-conflict-modal')?.addEventListener('click', (e) => {
    if (e.target === $('market-conflict-modal')) closeConflictModal();
  });
  $('btn-conflict-copy')?.addEventListener('click', () => {
    state.market.conflict?.onResolve?.('copy');
  });
  $('btn-conflict-overwrite')?.addEventListener('click', () => {
    state.market.conflict?.onResolve?.('overwrite_with_backup');
  });

  // GitHub URL Preflight Import Modal Events
  $('btn-close-import')?.addEventListener('click', closeImportModal);
  $('btn-import-cancel')?.addEventListener('click', closeImportModal);
  $('market-import-modal')?.addEventListener('click', (e) => {
    if (e.target === $('market-import-modal')) closeImportModal();
  });
  $('btn-market-preflight')?.addEventListener('click', () => void handlePreflightUrl());
  $('input-market-import-url')?.addEventListener('input', syncImportUrl);
  $('input-market-import-url')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handlePreflightUrl();
    }
  });
  $('market-import-preview')?.addEventListener('click', (e) => {
    const langBtn = e.target?.closest?.('[data-import-lang]');
    if (langBtn && langBtn.dataset?.importLang) {
      void handlePreflightUrl(langBtn.dataset.importLang);
    }
  });
  $('btn-import-confirm-lib')?.addEventListener('click', () => void handleExecuteUrlImport({ bindNow: false }));
  $('btn-import-confirm-bind')?.addEventListener('click', () => void handleExecuteUrlImport({ bindNow: true }));

  // Global keyboard shortcuts (Ctrl/Cmd + S & Escape)
  document.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (state.activeTab === 'library') {
        if (state.editor.dirty || state.editor.isNew) {
          void handleSaveCard();
        }
      } else if (state.activeTab === 'stage') {
        if (state.notes.pair.dirty) {
          void saveNote('pair');
        }
      } else if (state.activeTab === 'journal') {
        if (state.journal.subview === 'shared') {
          if (state.notes.shared.dirty) void saveNote('shared');
        } else if (state.journal.subview === 'core') {
          if (state.notes.core.dirty) void saveNote('core');
        } else if (state.journal.subview === 'journal') {
          if (state.journal.editDraft) void saveInlineJournalEdit(state.journal.editDraft.id);
          else if (state.journal.showAddForm) void handleAddJournalEntry();
        }
      }
    } else if (e.key === 'Escape') {
      if (state.langPopoverOpen || state.marketSortPopoverOpen || state.memCharPopoverOpen || state.memUserPopoverOpen) {
        closeAllPopovers();
      } else if ($('market-conflict-modal') && !$('market-conflict-modal').hidden) {
        closeConflictModal();
      } else if ($('market-import-modal') && !$('market-import-modal').hidden) {
        closeImportModal();
      } else if ($('history-modal') && !$('history-modal').hidden) {
        closeHistoryModal();
      } else if ($('share-modal') && !$('share-modal').hidden) {
        closeShareModal();
      } else if ($('preview-modal') && !$('preview-modal').hidden) {
        closePreviewModal();
      }
    }
  });

  // Journal Tab Controls
  $('btn-copy-reflection-prompt')?.addEventListener('click', async () => {
    const ok = await copyText(getReflectionCopyPrompt());
    showToast(ok ? uiT('toast.reflectionCopied') : uiT('common.copyFailed'), !ok);
  });
  $('btn-dismiss-reflection')?.addEventListener('click', () => void handleDismissReflection());

  $('mem-select-char')?.addEventListener('change', (e) => {
    selectJournalCharacter(e.target.value);
  });
  $('mem-select-user')?.addEventListener('change', (e) => {
    selectJournalUser(e.target.value);
  });

  const handleJournalEmptyClick = (e) => {
    const pickChar = e.target?.closest?.('[data-journal-quick-char]');
    if (pickChar && pickChar.dataset?.journalQuickChar) {
      selectJournalCharacter(pickChar.dataset.journalQuickChar);
      return;
    }
    const pickUser = e.target?.closest?.('[data-journal-quick-user]');
    if (pickUser && pickUser.dataset?.journalQuickUser) {
      selectJournalUser(pickUser.dataset.journalQuickUser);
      return;
    }
    if (e.target?.closest?.('[data-journal-create-user]')) {
      guardUnsavedEditor(() => {
        state.libKind = 'user';
        switchTab('library');
        startNewCardEditor('user', { enterEditor: true, focusName: true });
      });
      return;
    }
    if (e.target?.closest?.('[data-journal-create-char]')) {
      guardUnsavedEditor(() => {
        state.libKind = 'character';
        switchTab('library');
        startNewCardEditor('character', { enterEditor: true, focusName: true });
      });
      return;
    }
    if (e.target?.closest?.('[data-journal-goto-market]')) {
      switchTab('market');
    }
  };
  $('mem-journal-empty-pair')?.addEventListener('click', handleJournalEmptyClick);
  $('mem-core-empty-pair')?.addEventListener('click', handleJournalEmptyClick);
  $('mem-shared-empty-user')?.addEventListener('click', handleJournalEmptyClick);
  $('btn-mem-follow-active')?.addEventListener('click', () => {
    requestJournalTarget(state.bootstrap?.resolved, { manual: false });
  });
  $('btn-journal-switch-cancel')?.addEventListener('click', () => {
    state.journal.pendingTarget = null;
    renderJournalTab();
  });
  $('btn-journal-switch-discard')?.addEventListener('click', () => {
    const pending = state.journal.pendingTarget;
    if (!pending) return;
    requestJournalTarget(pending.manual ? pending : state.bootstrap?.resolved, { manual: pending.manual, discard: true });
  });

  bindMemoryControls();
  $('journal-subview-bar')?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-mem-subview]');
    if (!btn) return;
    syncInlineJournalDraftFromDom();
    state.journal.memoryConfirm = null;
    state.journal.subview = btn.dataset.memSubview;
    renderJournalTab({ switchingView: true });
  });

  for (const kind of ['core', 'shared']) {
    $('btn-edit-' + kind)?.addEventListener('click', () => toggleNoteComposer(kind, true));
  }
  $('btn-journal-new-toggle')?.addEventListener('click', () => {
    const kind = state.journal.subview;
    if (kind === 'core' || kind === 'shared') return toggleNoteComposer(kind);
    setJournalComposerOpen(!state.journal.showAddForm);
  });
  const discardJournalDraft = () => {
    clearJournalComposer();
    renderJournalTab();
    maybeFlushPendingHotReload();
    $('btn-journal-new-toggle')?.focus();
  };
  $('btn-journal-add-cancel')?.addEventListener('click', () => {
    if (!hasJournalComposerDraft()) return discardJournalDraft();
    $('journal-discard-confirm').hidden = false;
    $('btn-journal-keep-draft')?.focus();
  });
  $('btn-journal-keep-draft')?.addEventListener('click', () => setJournalComposerOpen(true));
  $('btn-journal-discard-draft')?.addEventListener('click', discardJournalDraft);
  $('journal-add-form')?.addEventListener('input', () => {
    $('journal-discard-confirm').hidden = true;
  });
  $('btn-journal-add-save')?.addEventListener('click', () => void handleAddJournalEntry());
  $('btn-journal-add-copy')?.addEventListener('click', () => void handleAddJournalEntry(true));

  $('journal-tag-bar')?.addEventListener('click', (e) => {
    const pill = e.target?.closest?.('[data-journal-tag]');
    if (!pill) return;
    syncInlineJournalDraftFromDom();
    state.journal.tagFilter = pill.dataset.journalTag;
    renderJournalEntries({ preserveInlineEdit: false });
  });

  const handleJournalInlineDraftInput = (e) => {
    const card = e.target?.closest?.('.journal-card');
    if (card && state.journal.editDraft) {
      syncInlineJournalDraftFromDom(card);
    }
  };
  $('journal-entry-list')?.addEventListener('input', handleJournalInlineDraftInput);
  $('journal-entry-list')?.addEventListener('change', handleJournalInlineDraftInput);

  $('journal-entry-list')?.addEventListener('click', async (e) => {
    const j = state.journal;
    const infoButton = e.target?.closest?.('[data-journal-info]');
    if (infoButton) return toggleJournalInfo(infoButton);
    if (e.target?.closest?.('[data-journal-quick-new]')) {
      setJournalComposerOpen(true);
      return;
    }
    const pinBtn = e.target?.closest?.('[data-journal-pin]');
    if (pinBtn) {
      const entry = j.renderedEntries.find(e => e.id === pinBtn.dataset.journalPin);
      if (!entry) return;
      try {
        syncInlineJournalDraftFromDom();
        const res = await postApi('/api/memory/save', {
          target: 'journal_pin',
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
          characterId: j.characterId,
          userId: j.userId,
          id: entry.id,
          pinned: !entry.pinned,
          expectedRevision: entry.revision,
        });
        if (!sameMemoryTarget(j, res.bundle)) return;
        applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: false });
        showToast(res.entry?.pinned ? uiT('toast.journalPinned') : uiT('toast.journalUnpinned'));
      } catch (err) {
        handleJournalActionError(err);
      }
      return;
    }

    const editBtn = e.target?.closest?.('[data-journal-edit]');
    if (editBtn) {
      const source = j.renderedEntries.find(entry => entry.id === editBtn.dataset.journalEdit);
      if (!source || !canLeaveJournalEdit()) return;
      j.editDraft = { source, id: source.id, content: source.content, date: source.date,
        tagsText: source.tags.join(', '), pinned: source.pinned };
      j.confirmDelete = null;
      renderJournalEntries({ preserveInlineEdit: false });
      $('journal-entry-list')?.querySelector?.('[data-edit-content]')?.focus?.();
      return;
    }

    const cancelEditBtn = e.target?.closest?.('[data-journal-edit-cancel]');
    if (cancelEditBtn) {
      if (j.editDraft?.saving) return;
      j.editDraft = null;
      renderJournalEntries({ preserveInlineEdit: false });
      maybeFlushPendingHotReload();
      return;
    }

    const saveEditBtn = e.target?.closest?.('[data-journal-edit-save]');
    const copyEditBtn = e.target?.closest?.('[data-journal-edit-copy]');
    if (saveEditBtn || copyEditBtn) {
      const id = copyEditBtn?.dataset.journalEditCopy || saveEditBtn.dataset.journalEditSave;
      const card = (saveEditBtn || copyEditBtn).closest('.journal-card');
      await saveInlineJournalEdit(id, card, Boolean(copyEditBtn));
      return;
    }

    const delBtn = e.target?.closest?.('[data-journal-del]');
    if (delBtn) {
      if (!canLeaveJournalEdit()) return;
      const targetId = delBtn.dataset.journalDel;
      j.confirmDelete = j.confirmDelete?.id === targetId ? null : j.renderedEntries.find(e => e.id === targetId);
      j.editDraft = null;
      renderJournalEntries({ preserveInlineEdit: false });
      return;
    }

    const cancelDelBtn = e.target?.closest?.('[data-journal-del-cancel]');
    if (cancelDelBtn) {
      j.confirmDelete = null;
      renderJournalEntries({ preserveInlineEdit: false });
      return;
    }

    const confirmDelBtn = e.target?.closest?.('[data-journal-del-confirm]');
    if (confirmDelBtn) {
      const entry = j.confirmDelete;
      if (!entry || entry.id !== confirmDelBtn.dataset.journalDelConfirm) return;
      try {
        syncInlineJournalDraftFromDom();
        const res = await postApi('/api/memory/save', {
          target: 'journal_delete',
          conversationId: state.conversationId,
          workspacePath: state.workspacePath,
          characterId: j.characterId,
          userId: j.userId,
          id: entry.id,
          expectedRevision: entry.revision,
        });
        if (!sameMemoryTarget(j, res.bundle)) return;
        if (j.confirmDelete === entry) j.confirmDelete = null;
        applyMemoryResponse(res, { preserveDrafts: true, preserveInlineEdit: false });
        showToast(uiT('toast.journalDeleted'));
      } catch (err) {
        handleJournalActionError(err);
      }
    }
  });

  // Settings Tab Controls
  $('btn-lang-en')?.addEventListener('click', () => void handleSetLanguage('en'));
  $('btn-lang-zh')?.addEventListener('click', () => void handleSetLanguage('zh-CN'));
  $('btn-lang-ja')?.addEventListener('click', () => void handleSetLanguage('ja'));
  $('btn-badge-inline')?.addEventListener('click', () =>
    void saveSettingsPatch({ chatBadgeStyle: 'inline_badge' }),
  );
  $('btn-badge-native')?.addEventListener('click', () =>
    void saveSettingsPatch({ chatBadgeStyle: 'native_collapsible' }),
  );
  $('setting-composer-pill')?.addEventListener('change', (e) =>
    void saveSettingsPatch({ composerPillEnabled: Boolean(e.target.checked) }),
  );
  $('btn-pill-reattach')?.addEventListener('click', () =>
    void refreshPillStatus({ action: 'reattach', silent: false }),
  );
  $('setting-reinject-compact')?.addEventListener('change', (e) =>
    void saveSettingsPatch({ reinjectOnCompact: Boolean(e.target.checked) }),
  );
  $('setting-periodic-anchor')?.addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
    e.target.value = String(n);
    void saveSettingsPatch({ periodicAnchorTurns: n });
  });
  $('setting-temporal-awareness')?.addEventListener('change', (e) =>
    void saveSettingsPatch({ temporalAwareness: Boolean(e.target.checked) }),
  );
  $('setting-reunion-gap')?.addEventListener('change', (e) => {
    const n = Math.max(1, Math.min(10080, parseInt(e.target.value, 10) || 240));
    e.target.value = String(n);
    void saveSettingsPatch({ reunionGapMinutes: n });
  });
  $('setting-apply-subagents')?.addEventListener('change', (e) =>
    void saveSettingsPatch({ applyToSubagents: Boolean(e.target.checked) }),
  );
  $('setting-memory-enabled')?.addEventListener('change', (e) =>
    void saveSettingsPatch({ memoryEnabled: Boolean(e.target.checked) }),
  );
  $('setting-archive-enabled')?.addEventListener('change', (e) =>
    void saveSettingsPatch({ archiveEnabled: Boolean(e.target.checked) }),
  );
  $('setting-memory-max-chars')?.addEventListener('change', (e) => {
    const n = Math.max(200, Math.min(32000, parseInt(e.target.value, 10) || 10000));
    e.target.value = String(n);
    void saveSettingsPatch({ memoryMaxChars: n });
  });
  $('setting-memory-recent-count')?.addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(30, parseInt(e.target.value, 10) || 0));
    e.target.value = String(n);
    void saveSettingsPatch({ memoryRecentJournalCount: n });
  });
  for (const [id, detailed] of diaryDetailChoices) {
    $(id)?.addEventListener('click', () => {
      if ($(id).disabled || $(id).getAttribute('aria-pressed') === 'true') return;
      void saveSettingsPatch({ memoryDetailedJournals: detailed });
    });
  }
  for (const [key, fallback] of Object.entries(memoryControls)) {
    $('setting-' + key)?.addEventListener('change', e => {
      const el = e.target;
      const parsed = Number(el.value);
      const value = el.value && Number.isInteger(parsed)
        ? Math.min(Number(el.max), Math.max(Number(el.min), parsed)) : fallback;
      el.value = String(value);
      void saveSettingsPatch({ [key]: value });
    });
  }
  const dismissAccessNotice = () => {
    state.dismissedAccessIssue = state.bootstrap?.memoryAccessIssue;
    renderAccessNotice();
  };
  $('btn-memory-access-dismiss')?.addEventListener('click', dismissAccessNotice);
  $('btn-memory-access')?.addEventListener('click', () => {
    dismissAccessNotice();
    openMemoryAccess();
  });
  $('setting-reflection-turns')?.addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
    e.target.value = String(n);
    void saveSettingsPatch({ reflectionSuggestTurns: n });
  });
  async function copyDataDir() {
    const dir = state.bootstrap?.dataDir || '';
    if (!dir) return;
    const ok = await copyText(dir);
    showToast(ok ? uiT('toast.dataDirCopied') : uiT('common.copyFailed'), !ok);
  }
  for (const kind of ['card', 'memory']) {
    $('btn-copy-cli-' + kind)?.addEventListener('click', async () => {
      const command = state.bootstrap?.cliCommands?.[kind];
      if (!command) return;
      const ok = await copyText(command);
      showToast(uiT(ok ? 'common.copied' : 'common.copyFailed'), !ok);
    });
  }
  $('btn-copy-datadir')?.addEventListener('click', copyDataDir);
  $('btn-legacy-copy-dir')?.addEventListener('click', copyDataDir);

  // Settings Update Controls
  $('btn-check-update')?.addEventListener('click', () => void handleCheckForUpdates());
  $('btn-apply-update')?.addEventListener('click', () => void handleApplyUpdate());
  $('btn-clear-dismiss-update')?.addEventListener('click', () => void handleDismissUpdate({ clear: true }));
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
