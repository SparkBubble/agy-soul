#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  addJournalEntry,
  deleteJournalEntry,
  getMemoryBundle,
  getPairCoreMemory,
  getSharedMemory,
  savePairCoreMemory,
  saveSharedMemory,
  togglePinJournalEntry,
} from '../core/memory.mjs';
import { accessGuidance, isAccessError, runCliCheck } from '../core/cli-access.mjs';
import { runForegroundTool } from '../core/memory-tools.mjs';
import { migrateMemory, previewMigration } from '../core/memory-migration.mjs';
import {
  hasMissingIdentity, isMemoryPair, resolvePairMemoryDir, sharedMemoryFile, withMemoryLock,
} from '../core/memory-storage.mjs';
import { getPairStorageKeys, getPaths, isValidId, normalizeWorkspacePath, safeConversationFilename } from '../core/paths.mjs';
import { getLegacyPairNotice } from '../core/pairs.mjs';
import { resolveEffectiveConfig } from '../core/resolver.mjs';
import { getCard, hasConversationBinding, listCards, readBindings, readRuntime, readSettings } from '../core/store.mjs';

const HELP_TEXT = `agy-soul 记忆手账 CLI (零依赖 · 单写者安全)

用法:
  node scripts/memory-cli.mjs    检查当前数据目录的访问权限
  node scripts/memory-cli.mjs <command> [options]

子命令:
  recall          当前前台会话检索，stdin 包含 expectedTarget 和 action
                  search + queries，recent，around + ref，或 get + id
                  --conv <conversationId> --stdin --json
  apply           当前前台会话写入，stdin 包含 expectedTarget、source 和 ops
                  source 为 current-user-turn，可批量提交 add、replace、journal、close、
                  dismiss、mentioned、reschedule。exclude 单独提交，排除本轮
                  --conv <conversationId> --stdin --json
  migration-preview  用户提出迁移时，检查当前身份的旧资料，不写入正文
                  --conv <conversationId> --json
  migrate         按预览版本复制旧资料，保留原件及新库编辑。stdin 输入 {"revision":"..."}
                  --conv <conversationId> --stdin --json
  仅有角色卡时，--conv 的核心印象和日记属于本地身份，不创建用户卡。

  resolve         解析当前会话实时生效的角色卡/用户卡绑定与记忆存储键（只读）
                  --conv <conversationId> [--workspace <path>] [--json]

  add-journal     为「角色 × 用户」追加一条第一人称角色日记
                  (--conv <conversationId> [--workspace <path>] | --char <id> --user <id>)
                  (--content <text> | --stdin)
                  [--tags "a,b"] [--pinned] [--date YYYY-MM-DD] [--force]

  set-shared      覆盖或追加跨角色共享的用户基础事实 (memory-v2/shared/<userId>.md)
                  (--conv <conversationId> [--workspace <path>] | --user <id>)
                  (--content <text> | --append <text> | --stdin) [--force]

  set-core        覆盖或追加「角色 × 用户」核心印象 (memory-v2/pairs/<pairKey>/core.md)
                  (--conv <conversationId> [--workspace <path>] | --char <id> --user <id>)
                  (--content <text> | --append <text> | --stdin) [--force]

  list            查看记忆概览与角色日记列表
                  (--conv <conversationId> [--workspace <path>] | [--char <id>] --user <id>)
                  [--tag <tag>] [--force] [--json]

  pin             置顶或取消置顶指定日记条目
                  (--conv <conversationId> [--workspace <path>] | --char <id> --user <id>)
                  --id <entryId> [--unpin] [--force]

  delete-journal  删除指定日记条目
                  (--conv <conversationId> [--workspace <path>] | --char <id> --user <id>)
                  --id <entryId> [--force]

安全解析与校验:
  --conv <id>       推荐：自动从当前会话的有效绑定解析 characterId 与 userId；
                    若同时传入 --char / --user 且与当前会话激活绑定不一致，将返回
                    ERR_PAIR_MISMATCH 拒绝写入（防止误写入旧组合目录）。
  --workspace <p>   可选：配合 --conv 指定项目路径（默认自动读取 runtime.workspacePath）
  --force           显式跳过绑定一致性校验与本地卡片存在性校验（仅在有意跨组合操作时使用）

通用选项:
  --data-dir <dir>  覆盖数据目录（默认读取 AGY_SOUL_DATA_DIR 或 ~/.gemini/config/agy-soul）
  --json            以 JSON 格式输出结果
  --help, -h        显示本帮助信息
`;

const BOOLEAN_FLAGS = new Set(['pinned', 'unpin', 'stdin', 'json', 'help', 'force']);

function createCliError(code, message) {
  const err = new Error(code ? `${code}: ${message}` : message);
  if (code) err.code = code;
  return err;
}

export function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '-h' || token === '--help') {
      flags.help = true;
      continue;
    }
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }

    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      const key = token.slice(2, eqIdx);
      const val = token.slice(eqIdx + 1);
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = val !== 'false' && val !== '0';
      } else {
        flags[key] = val;
      }
      continue;
    }

    const key = token.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      flags[key] = true;
      continue;
    }

    // Special case: `--append` followed by `--stdin` (boolean-like flag with stdin body)
    if (key === 'append' && (i + 1 >= argv.length || argv[i + 1].startsWith('--'))) {
      flags.append = true;
      continue;
    }

    if (i + 1 < argv.length) {
      flags[key] = argv[i + 1];
      i += 1;
    } else {
      throw new Error(`选项 --${key} 缺少参数值`);
    }
  }

  return {
    command: positionals[0] || '',
    positionals,
    flags,
  };
}

async function readStdinUtf8() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readToolInput(flags, readStdin) {
  if (flags.stdin !== true) throw createCliError('ERR_MEMORY_INPUT', 'Pass JSON through --stdin.');
  const raw = await readStdin();
  if (Buffer.byteLength(raw) > 64 * 1024) throw createCliError('ERR_MEMORY_INPUT', 'Input exceeds 64 KiB.');
  const input = JSON.parse(raw);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw createCliError('ERR_MEMORY_INPUT', 'Expected an object.');
  return input;
}

function requireFlag(flags, name, label) {
  const val = flags[name];
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`缺少必填参数 --${name}${label ? `（${label}）` : ''}`);
  }
  return val.trim();
}

function getWorkspaceFlag(flags) {
  if (typeof flags.workspace === 'string' && flags.workspace.trim()) {
    return flags.workspace.trim();
  }
  if (typeof flags.ws === 'string' && flags.ws.trim()) {
    return flags.ws.trim();
  }
  return '';
}

function mergeAppendedText(existing, addition) {
  const prev = typeof existing === 'string' ? existing.trimEnd() : '';
  const next = typeof addition === 'string' ? addition.trim() : '';
  if (!next) return existing ?? '';
  if (!prev) return `${next}\n`;
  return `${prev}\n\n${next}\n`;
}

/**
 * Resolve the effective persona binding and exact memory storage keys for a conversation.
 * Strictly read-only (Single-Writer safe: never writes runtime/, bindings.json, or settings.json).
 *
 * Note: `core/memory.mjs`, `hooks/inject.mjs`, and Soul Studio's Memory Journal tab all key
 * pair memories (`memory-v2/pairs/<pairKey>/`) on raw valid `(characterId, userId)`
 * without a character-only sentinel, so `memoryUserId` is `null` when no user card is active.
 *
 * @param {{ conversationId?: string, workspacePath?: string, opts?: object }} [params]
 */
export function resolveConversationMemoryState({
  conversationId = '',
  workspacePath: workspaceFlag = '',
  opts = {},
} = {}) {
  const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
  const bindings = readBindings(opts);
  const settings = readSettings(opts);
  const runtime = convId ? readRuntime(convId, opts) : null;

  const rawWs =
    typeof workspaceFlag === 'string' && workspaceFlag.trim()
      ? workspaceFlag.trim()
      : runtime?.workspacePath || '';
  const workspacePath = rawWs ? normalizeWorkspacePath(rawWs) : '';

  const explicitConvScope = convId ? bindings?.conversations?.[convId] ?? null : null;
  const hasExplicitConvBinding = hasConversationBinding(explicitConvScope);

  // Mirror hooks/inject.mjs: if this conversation claimed pendingDraft in runtime before
  // Sidecar materialized it into bindings.conversations, honor that draft override.
  let draftOverride = null;
  const pendingDraft = bindings?.pendingDraft;
  if (
    !hasExplicitConvBinding &&
    pendingDraft &&
    typeof pendingDraft === 'object' &&
    typeof pendingDraft.token === 'string' &&
    pendingDraft.token &&
    runtime?.claimedDraftToken &&
    runtime.claimedDraftToken === pendingDraft.token
  ) {
    const alreadyClaimedInBindings = Object.values(bindings?.conversations || {}).some(
      (entry) => entry && typeof entry === 'object' && entry.claimedDraftToken === pendingDraft.token,
    );
    if (!alreadyClaimedInBindings) {
      draftOverride = pendingDraft;
    }
  }

  const resolved = resolveEffectiveConfig({
    conversationId: convId,
    workspacePath,
    bindings,
    settings,
    draftOverride,
    opts,
  });

  let active = Boolean(resolved.active);
  const paused = Boolean(resolved.paused);
  let characterId = resolved.characterId ?? null;
  let characterName = resolved.character?.name ?? null;
  let userId = resolved.userId ?? null;
  let userName = resolved.user?.name ?? null;
  let source = resolved.source || 'none';

  // Only legacy ID-only records lack a resolved fingerprint. A normal runtime
  // snapshot describes the previous injection and can outlive a cleared binding.
  if (
    !active &&
    !paused &&
    !hasExplicitConvBinding &&
    resolved.source === 'none' &&
    !runtime?.hash &&
    !workspacePath &&
    runtime?.active &&
    (runtime.characterId || runtime.userId)
  ) {
    const charCard =
      typeof runtime.characterId === 'string' && runtime.characterId
        ? getCard('character', runtime.characterId, opts)
        : null;
    const userCard =
      typeof runtime.userId === 'string' && runtime.userId
        ? getCard('user', runtime.userId, opts)
        : null;
    if (charCard || userCard) {
      active = true;
      characterId = charCard?.id ?? null;
      characterName = charCard?.name ?? null;
      userId = userCard?.id ?? null;
      userName = userCard?.name ?? null;
      source = 'runtime';
    }
  }

  const memoryUserId = isValidId(userId) ? userId : null;
  const pairKey =
    isValidId(characterId) && isValidId(memoryUserId) ? getPairStorageKeys(characterId, memoryUserId).pairKey : null;

  return {
    conversationId: convId,
    workspacePath,
    active,
    paused,
    memoryPaused: Boolean(bindings.conversations[convId]?.memoryPaused),
    memoryEnabled: Boolean(settings.memoryEnabled),
    archiveEnabled: Boolean(settings.archiveEnabled),
    characterId,
    characterName,
    userId,
    memoryUserId,
    ...(hasMissingIdentity(resolved) ? { missingIdentity: true } : {}),
    userName,
    source,
    pairKey,
  };
}

function formatPairSummary(charId, userId) {
  return `characterId=${charId ?? 'null'}, userId=${userId ?? 'null'}`;
}

function validateKnownCards({
  charId = null,
  userId = null,
  checkChar = false,
  checkUser = false,
  force = false,
  opts = {},
}) {
  if (force) return;
  const characters = listCards('character', opts);
  const users = listCards('user', opts);
  const hasCardLibrary = characters.length > 0 || users.length > 0;
  if (!hasCardLibrary) return;

  if (checkChar && charId && !getCard('character', charId, opts)) {
    const available = characters.map((c) => c.id).join(', ') || '(none)';
    throw createCliError(
      'ERR_UNKNOWN_CARD',
      `Character card "${charId}" does not exist. Available character IDs: [${available}]. Omit --char and use --conv <conversationId> to auto-resolve, or pass --force to override.`,
    );
  }
  if (checkUser && userId && !getCard('user', userId, opts)) {
    const available = users.map((u) => u.id).join(', ') || '(none)';
    throw createCliError(
      'ERR_UNKNOWN_CARD',
      `User card "${userId}" does not exist. Available user IDs: [${available}]. Omit --user and use --conv <conversationId> to auto-resolve, or pass --force to override.`,
    );
  }
}

function resolveMemoryTarget(flags, opts, { kind = 'pair' } = {}) {
  const convId = typeof flags.conv === 'string' && flags.conv.trim() ? flags.conv.trim() : '';
  const workspaceFlag = getWorkspaceFlag(flags);
  const explicitChar = typeof flags.char === 'string' && flags.char.trim() ? flags.char.trim() : '';
  const explicitUser = typeof flags.user === 'string' && flags.user.trim() ? flags.user.trim() : '';
  const force = Boolean(flags.force);

  const convState = convId
    ? resolveConversationMemoryState({ conversationId: convId, workspacePath: workspaceFlag, opts })
    : null;

  // 1. Mismatch Protection Guard: when --conv is active and explicit --char / --user disagrees
  if (convState && convState.active && !force) {
    const charMismatch =
      kind !== 'shared' && Boolean(explicitChar) && explicitChar !== convState.characterId;
    const userMismatch = Boolean(explicitUser) && explicitUser !== convState.memoryUserId;
    if (charMismatch || userMismatch) {
      const passedDesc =
        kind === 'shared'
          ? `userId=${explicitUser}`
          : formatPairSummary(explicitChar || '(omitted)', explicitUser || '(omitted)');
      const activeDesc =
        kind === 'shared'
          ? `userId=${convState.memoryUserId ?? 'null'}`
          : formatPairSummary(convState.characterId, convState.memoryUserId);
      const omitHint =
        kind === 'shared'
          ? `Omit --user and let --conv "${convId}" auto-resolve, or pass --force to override intentionally.`
          : `Omit --char/--user and let --conv "${convId}" auto-resolve, or pass --force to override intentionally.`;
      throw createCliError(
        'ERR_PAIR_MISMATCH',
        `Passed target (${passedDesc}) disagrees with active binding for conversation "${convId}" (${activeDesc}, source=${convState.source}). ${omitHint}`,
      );
    }
  }

  // 2. Shared-memory target resolution (set-shared)
  if (kind === 'shared') {
    let userId = explicitUser;
    let source = convState?.active ? convState.source : 'explicit';
    if (!userId) {
      if (!convState) {
        throw new Error('缺少必填参数 --user（用户卡 ID），或传入 --conv <conversationId> 自动解析');
      }
      if (convState.paused || !convState.active) {
        throw createCliError(
          'ERR_CONVERSATION_INACTIVE',
          `Conversation "${convId}" is ${convState.paused ? 'paused (OOC)' : 'inactive (vanilla)'}; cannot auto-resolve active userId. Activate a user card or pass --user <id> explicitly.`,
        );
      }
      if (!convState.memoryUserId) {
        throw createCliError(
          'ERR_UNRESOLVED_USER',
          `Conversation "${convId}" has no active user card (characterId=${convState.characterId ?? 'null'}, userId=null); bind a user card or pass --user <id> explicitly.`,
        );
      }
      userId = convState.memoryUserId;
      source = convState.source;
    }
    validateKnownCards({ userId, checkUser: Boolean(explicitUser), force, opts });
    return {
      convId,
      characterId: null,
      userId,
      pairKey: null,
      source,
      convState,
    };
  }

  // 3. Pair & list target resolution
  let charId = explicitChar || null;
  let userId = explicitUser || null;
  let source = convState?.active ? convState.source : 'explicit';

  if (convState) {
    if (kind === 'list' && !explicitChar && explicitUser) {
      // Explicit --user with --conv on list: enrich with active characterId if present.
      if (convState.active && convState.characterId) {
        charId = convState.characterId;
        source = convState.source;
      }
    } else if (!charId || !userId) {
      if (convState.paused || !convState.active) {
        throw createCliError(
          'ERR_CONVERSATION_INACTIVE',
          `Conversation "${convId}" is ${convState.paused ? 'paused (OOC)' : 'inactive (vanilla)'}; cannot auto-resolve active pair. Activate a persona or specify --char and --user explicitly.`,
        );
      }
      if (!charId) charId = convState.characterId;
      if (!userId) userId = convState.memoryUserId;
      source = convState.source;

      if (!charId) {
        throw createCliError(
          'ERR_UNRESOLVED_PAIR',
          `Conversation "${convId}" has no active character card (characterId=null, userId=${convState.userId ?? 'null'}); a diary or core impression requires a character card.`,
        );
      }
      if (convState.missingIdentity) {
        throw createCliError('ERR_UNRESOLVED_PAIR', 'An assigned card is missing. Review the active cards.');
      }
    }
  } else {
    if (kind === 'pair' && !charId) {
      throw new Error('缺少必填参数 --char（角色卡 ID），或传入 --conv <conversationId> 自动解析');
    }
    if (!userId) {
      throw new Error('缺少必填参数 --user（用户卡 ID），或传入 --conv <conversationId> 自动解析');
    }
  }

  validateKnownCards({
    charId,
    userId,
    checkChar: Boolean(explicitChar),
    checkUser: Boolean(explicitUser),
    force,
    opts,
  });

  const pairKey = charId && userId ? getPairStorageKeys(charId, userId).pairKey : null;
  return {
    convId,
    characterId: charId,
    userId,
    pairKey,
    source,
    convState,
  };
}

function legacyPairLines(notice) {
  if (!notice) return [];
  return ['旧文件归属不明，已保留原件并暂停载入。请核对后再逐条复制到正确的组合。', ...notice.files];
}

// Hook readers intentionally tolerate missing files. Diagnose an invisible
// profile only in the CLI, without retrying against a different identity.
function foregroundError(err, convId) {
  let code = err.code;
  if (code === 'MEMORY_INACTIVE' && /^[a-zA-Z0-9_-]{1,160}$/.test(convId)) {
    const p = getPaths();
    let missing = 'The Soul data directory is not visible to this command.';
    try {
      // An unmounted directory on Linux looks just like an absent file.
      // Probe only after a failure. Never create a profile or try other paths.
      fs.accessSync(p.dataDir);
      missing = 'The Soul runtime directory is not visible to this command.';
      fs.accessSync(p.runtimeDir);
      missing = 'The foreground turn file is not visible in the Soul runtime directory.';
      fs.accessSync(path.join(p.runtimeDir, safeConversationFilename(convId)), fs.constants.R_OK);
      missing = 'A Soul configuration file became unavailable.';
      for (const file of [p.bindingsFile, p.settingsFile]) {
        if (fs.statSync(file, { throwIfNoEntry: false })) fs.accessSync(file, fs.constants.R_OK);
      }
    } catch (e) {
      if (e.code === 'ENOENT') return createCliError('MEMORY_UNAVAILABLE',
        missing + ' Verify the active profile. ' + accessGuidance);
      code = e.code;
    }
  }
  if (isAccessError(code)) return createCliError('MEMORY_ACCESS',
    'Soul data access failed. ' + accessGuidance);
  return err;
}

export async function runMemoryCli(argv, { readStdin = readStdinUtf8 } = {}) {
  if (!argv.length) return runCliCheck('memory');
  const { command, flags, positionals } = parseCliArgs(argv);

  if (flags.help || !command || command === 'help') {
    return { exitCode: 0, stdout: HELP_TEXT };
  }

  const opts = flags['data-dir'] ? { dataDir: flags['data-dir'] } : {};
  const asJson = Boolean(flags.json);

  if (command === 'recall' || command === 'apply') {
    const convId = requireFlag(flags, 'conv', '会话 ID');
    if (positionals.length !== 1 || Object.keys(flags).some(key => !['conv', 'json', 'stdin'].includes(key))) {
      throw createCliError('ERR_MEMORY_FLAGS', 'Foreground memory tools only accept --conv, --stdin and --json.');
    }
    const input = await readToolInput(flags, readStdin);
    let result;
    try {
      result = runForegroundTool(command, convId, input, { env: process.env });
    } catch (err) {
      throw foregroundError(err, convId);
    }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, command, ...result }) + '\n' };
  }

  if (['migration-preview', 'migrate'].includes(command)) {
    const convId = requireFlag(flags, 'conv', '会话 ID');
    if (positionals.length !== 1 || Object.keys(flags).some(key => !['conv', 'json', 'stdin'].includes(key))) {
      throw createCliError('ERR_MEMORY_FLAGS', 'Migration only accepts the active conversation.');
    }
    const input = command === 'migrate' ? await readToolInput(flags, readStdin) : {};
    const run = () => {
      const state = resolveConversationMemoryState({ conversationId: convId, opts });
      if (!state.active || state.paused || state.source === 'runtime' || state.missingIdentity || !readSettings(opts).memoryEnabled
        || readBindings(opts).conversations[convId]?.memoryPaused
        || (process.env.ANTIGRAVITY_CONVERSATION_ID && process.env.ANTIGRAVITY_CONVERSATION_ID !== convId)) {
        throw createCliError('ERR_CONVERSATION_INACTIVE', 'Select the original cards and enable memory first.');
      }
      return command === 'migrate' ? migrateMemory(state, input, opts) : previewMigration(state, opts);
    };
    const result = command === 'migrate' ? withMemoryLock(opts, run) : run();
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, command, ...result }) + '\n' };
  }

  if (command === 'resolve') {
    const convId = requireFlag(flags, 'conv', '会话 ID');
    const workspaceFlag = getWorkspaceFlag(flags);
    const state = resolveConversationMemoryState({
      conversationId: convId,
      workspacePath: workspaceFlag,
      opts,
    });
    const legacyPair = getLegacyPairNotice(state.characterId, state.userId, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, command, ...state, ...(legacyPair ? { legacyPair } : {}) }, null, 2)}\n`,
      };
    }
    const statusText = state.paused
      ? 'paused (OOC)'
      : state.active
        ? `active (source: ${state.source})`
        : `inactive (vanilla, source: ${state.source})`;
    const lines = [
      `conversationId: ${state.conversationId}`,
      `status: ${statusText}`,
      `workspacePath: ${state.workspacePath || '(none)'}`,
      `characterId: ${state.characterId ?? '(none)'}${state.characterName ? ` (${state.characterName})` : ''}`,
      `userId: ${state.userId ?? '(none)'}${state.userName ? ` (${state.userName})` : ''}`,
      `memoryUserId: ${state.memoryUserId ?? '(none)'}`,
      `pairKey: ${state.pairKey ?? '(none)'}`,
      ...legacyPairLines(legacyPair),
    ];
    return { exitCode: 0, stdout: `${lines.join('\n')}\n` };
  }

  const resolveInputText = async ({ allowAppend = false, allowEmpty = false } = {}) => {
    const useStdin = Boolean(flags.stdin);
    const hasAppend = Object.prototype.hasOwnProperty.call(flags, 'append');
    const hasContent = Object.prototype.hasOwnProperty.call(flags, 'content');

    if (allowAppend && hasAppend) {
      let text = '';
      if (typeof flags.append === 'string') {
        text = flags.append;
      } else if (useStdin) {
        text = await readStdin();
      }
      if (!allowEmpty && !text.trim()) {
        throw new Error('追加内容不能为空（请通过 --append <text> 或 --append --stdin 提供内容）');
      }
      return { mode: 'append', text };
    }

    if (useStdin) {
      const text = await readStdin();
      if (!allowEmpty && !text.trim()) {
        throw new Error('标准输入内容为空');
      }
      return { mode: 'set', text };
    }

    if (hasContent && typeof flags.content === 'string') {
      if (!allowEmpty && !flags.content.trim()) {
        throw new Error('内容不能为空');
      }
      return { mode: 'set', text: flags.content };
    }

    throw new Error(
      allowAppend
        ? '请提供 --content <text>、--append <text> 或 --stdin'
        : '请提供 --content <text> 或 --stdin',
    );
  };

  if (command === 'add-journal') {
    const target = resolveMemoryTarget(flags, opts, { kind: 'pair' });
    const { text } = await resolveInputText({ allowAppend: false, allowEmpty: false });
    const res = addJournalEntry(
      target.characterId,
      target.userId,
      {
        content: text,
        date: typeof flags.date === 'string' ? flags.date : undefined,
        pinned: Boolean(flags.pinned),
        tags: typeof flags.tags === 'string' ? flags.tags : [],
        conv: target.convId,
      },
      opts,
    );
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify(
          {
            ok: true,
            command,
            characterId: target.characterId,
            userId: target.userId,
            pairKey: target.pairKey,
            source: target.source,
            entry: res.entry,
            count: res.entries.length,
            updatedAt: res.updatedAt,
            filePath: res.filePath,
          },
          null,
          2,
        )}\n`,
      };
    }
    const tagSummary = res.entry.tags.length > 0 ? ` [${res.entry.tags.join(', ')}]` : '';
    const pinSummary = res.entry.pinned ? ' 📌已置顶' : '';
    return {
      exitCode: 0,
      stdout: `已写入角色日记 ${res.entry.id}（${res.entry.date}${pinSummary}）${tagSummary}，目标：${target.characterId} × ${target.userId}（pairKey: ${target.pairKey}，文件：${res.filePath}），当前共 ${res.entries.length} 条。\n`,
    };
  }

  if (command === 'set-shared') {
    const target = resolveMemoryTarget(flags, opts, { kind: 'shared' });
    const { mode, text } = await resolveInputText({ allowAppend: true, allowEmpty: true });
    let finalContent = text;
    if (mode === 'append') {
      const prev = getSharedMemory(target.userId, opts);
      finalContent = mergeAppendedText(prev.content, text);
    }
    const res = saveSharedMemory(target.userId, finalContent, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify(
          {
            ok: true,
            command,
            mode,
            characterId: null,
            userId: res.userId,
            pairKey: null,
            source: target.source,
            charCount: res.content.length,
            updatedAt: res.updatedAt,
            filePath: res.filePath,
          },
          null,
          2,
        )}\n`,
      };
    }
    const verb = mode === 'append' ? '已追加' : '已更新';
    return {
      exitCode: 0,
      stdout: `${verb}用户共享基础事实（userId: ${res.userId}，文件：${res.filePath}，共 ${res.content.length} 字）。\n`,
    };
  }

  if (command === 'set-core') {
    const target = resolveMemoryTarget(flags, opts, { kind: 'pair' });
    const { mode, text } = await resolveInputText({ allowAppend: true, allowEmpty: true });
    let finalContent = text;
    if (mode === 'append') {
      const prev = getPairCoreMemory(target.characterId, target.userId, opts);
      finalContent = mergeAppendedText(prev.content, text);
    }
    const res = savePairCoreMemory(target.characterId, target.userId, finalContent, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify(
          {
            ok: true,
            command,
            mode,
            characterId: res.characterId,
            userId: res.userId,
            pairKey: target.pairKey,
            source: target.source,
            charCount: res.content.length,
            updatedAt: res.updatedAt,
            filePath: res.filePath,
          },
          null,
          2,
        )}\n`,
      };
    }
    const verb = mode === 'append' ? '已追加' : '已更新';
    return {
      exitCode: 0,
      stdout: `${verb}核心印象（${res.characterId} × ${res.userId}，pairKey: ${target.pairKey}，文件：${res.filePath}，共 ${res.content.length} 字）。\n`,
    };
  }

  if (command === 'list') {
    const target = resolveMemoryTarget(flags, opts, { kind: 'list' });
    const charId = target.characterId;
    const userId = target.userId;
    const tagFilter = typeof flags.tag === 'string' ? flags.tag.trim().toLowerCase() : '';

    const bundle = getMemoryBundle({ characterId: charId, userId }, opts);
    const filteredJournal = tagFilter
      ? bundle.journal.filter((entry) =>
          entry.tags.some((t) => t.toLowerCase() === tagFilter),
        )
      : bundle.journal;

    const targetFilePath = isMemoryPair(charId, userId)
      ? path.join(resolvePairMemoryDir(charId, userId, opts), 'journal.md')
      : isValidId(userId) ? sharedMemoryFile(userId, opts) : '';

    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify(
          {
            ok: true,
            command,
            ...bundle,
            pairKey: target.pairKey,
            source: target.source,
            filePath: targetFilePath,
            journal: filteredJournal,
            tagFilter: tagFilter || null,
          },
          null,
          2,
        )}\n`,
      };
    }

    const lines = [
      `记忆手账：${charId ? `${charId} × ${userId}` : userId}${target.pairKey ? `（pairKey: ${target.pairKey}）` : ''}`,
      `- 目标文件：${targetFilePath || '(none)'}`,
      ...legacyPairLines(bundle.legacyPair),
      `- 共享用户事实：${bundle.stats.sharedChars} 字`,
      `- 羁绊核心印象：${bundle.stats.coreChars} 字`,
      `- 角色日记：${filteredJournal.length}${tagFilter ? ` / ${bundle.stats.journalCount}（筛选标签：#${flags.tag.trim()}）` : ''} 条（置顶 ${bundle.stats.pinnedCount} 条）`,
    ];
    for (const entry of filteredJournal) {
      const pin = entry.pinned ? ' 📌' : '';
      const tags = entry.tags.length > 0 ? ` [${entry.tags.join(', ')}]` : '';
      const preview = entry.content.replace(/\s+/g, ' ').slice(0, 80);
      const ellipsis = entry.content.replace(/\s+/g, ' ').length > 80 ? '…' : '';
      lines.push(`  • ${entry.id} (${entry.date}${pin})${tags}: ${preview}${ellipsis}`);
    }
    return { exitCode: 0, stdout: `${lines.join('\n')}\n` };
  }

  if (command === 'pin') {
    const target = resolveMemoryTarget(flags, opts, { kind: 'pair' });
    const id = requireFlag(flags, 'id', '日记条目 ID');
    const pinnedVal = flags.unpin ? false : true;
    const res = togglePinJournalEntry(target.characterId, target.userId, id, pinnedVal, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify(
          {
            ok: true,
            command,
            characterId: target.characterId,
            userId: target.userId,
            pairKey: target.pairKey,
            source: target.source,
            entry: res.entry,
            updatedAt: res.updatedAt,
            filePath: res.filePath,
          },
          null,
          2,
        )}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `${res.entry.pinned ? '已置顶' : '已取消置顶'}日记 ${res.entry.id}（${target.characterId} × ${target.userId}，pairKey: ${target.pairKey}，文件：${res.filePath}）。\n`,
    };
  }

  if (command === 'delete-journal') {
    const target = resolveMemoryTarget(flags, opts, { kind: 'pair' });
    const id = requireFlag(flags, 'id', '日记条目 ID');
    const res = deleteJournalEntry(target.characterId, target.userId, id, opts);
    if (!res.deleted) {
      throw new Error(`找不到日记条目：${id}`);
    }
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify(
          {
            ok: true,
            command,
            characterId: target.characterId,
            userId: target.userId,
            pairKey: target.pairKey,
            source: target.source,
            deleted: true,
            id: res.id,
            remaining: res.entries.length,
            updatedAt: res.updatedAt,
            filePath: res.filePath,
          },
          null,
          2,
        )}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `已删除日记 ${res.id}（${target.characterId} × ${target.userId}，pairKey: ${target.pairKey}，文件：${res.filePath}），剩余 ${res.entries.length} 条。\n`,
    };
  }

  throw new Error(`未知子命令：${command}（使用 --help 查看用法）`);
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    const entryReal = fs.realpathSync(path.resolve(process.argv[1]));
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
    return entryReal === selfReal;
  } catch {
    try {
      return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
    } catch {
      return false;
    }
  }
}

async function main() {
  const wantsJson = process.argv.includes('--json');
  try {
    const res = await runMemoryCli(process.argv.slice(2));
    if (res.stdout) process.stdout.write(res.stdout);
    process.exitCode = res.exitCode ?? 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code =
      err && typeof err === 'object' && typeof err.code === 'string' ? err.code : undefined;
    if (wantsJson) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, ...(code ? { code } : {}), error: message })}\n`,
      );
    } else {
      process.stderr.write(`错误：${message}\n`);
    }
    process.exitCode = 1;
  }
}

if (isDirectExecution()) {
  main();
}
