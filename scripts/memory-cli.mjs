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
  listJournalEntries,
  savePairCoreMemory,
  saveSharedMemory,
  togglePinJournalEntry,
} from '../core/memory.mjs';

const HELP_TEXT = `agy-soul 记忆手账 CLI (零依赖 · 单写者安全)

用法:
  node scripts/memory-cli.mjs <command> [options]

子命令:
  add-journal     为「角色 × 用户」追加一条第一人称角色日记
                  --char <id> --user <id> (--content <text> | --stdin)
                  [--tags "a,b"] [--pinned] [--date YYYY-MM-DD] [--conv <id>]

  set-shared      覆盖或追加跨角色共享的用户基础事实 (memories/shared/<userId>.md)
                  --user <id> (--content <text> | --append <text> | --stdin)

  set-core        覆盖或追加「角色 × 用户」核心印象 (memories/pairs/<char>__<user>/core.md)
                  --char <id> --user <id> (--content <text> | --append <text> | --stdin)

  list            查看记忆概览与角色日记列表
                  --char <id> --user <id> [--tag <tag>] [--json]

  pin             置顶或取消置顶指定日记条目
                  --char <id> --user <id> --id <entryId> [--unpin]

  delete-journal  删除指定日记条目
                  --char <id> --user <id> --id <entryId>

通用选项:
  --data-dir <dir>  覆盖数据目录（默认读取 AGY_SOUL_DATA_DIR 或 ~/.gemini/config/agy-soul）
  --json            以 JSON 格式输出结果
  --help, -h        显示本帮助信息
`;

const BOOLEAN_FLAGS = new Set(['pinned', 'unpin', 'stdin', 'json', 'help']);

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

function requireFlag(flags, name, label) {
  const val = flags[name];
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`缺少必填参数 --${name}${label ? `（${label}）` : ''}`);
  }
  return val.trim();
}

function mergeAppendedText(existing, addition) {
  const prev = typeof existing === 'string' ? existing.trimEnd() : '';
  const next = typeof addition === 'string' ? addition.trim() : '';
  if (!next) return existing ?? '';
  if (!prev) return `${next}\n`;
  return `${prev}\n\n${next}\n`;
}

export async function runMemoryCli(argv, { readStdin = readStdinUtf8 } = {}) {
  const { command, flags } = parseCliArgs(argv);

  if (flags.help || !command || command === 'help') {
    return { exitCode: 0, stdout: HELP_TEXT };
  }

  const opts = flags['data-dir'] ? { dataDir: flags['data-dir'] } : {};
  const asJson = Boolean(flags.json);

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
    const charId = requireFlag(flags, 'char', '角色卡 ID');
    const userId = requireFlag(flags, 'user', '用户卡 ID');
    const { text } = await resolveInputText({ allowAppend: false, allowEmpty: false });
    const res = addJournalEntry(
      charId,
      userId,
      {
        content: text,
        date: typeof flags.date === 'string' ? flags.date : undefined,
        pinned: Boolean(flags.pinned),
        tags: typeof flags.tags === 'string' ? flags.tags : [],
        conv: typeof flags.conv === 'string' ? flags.conv : '',
      },
      opts,
    );
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, command, entry: res.entry, count: res.entries.length, updatedAt: res.updatedAt, filePath: res.filePath }, null, 2)}\n`,
      };
    }
    const tagSummary = res.entry.tags.length > 0 ? ` [${res.entry.tags.join(', ')}]` : '';
    const pinSummary = res.entry.pinned ? ' 📌已置顶' : '';
    return {
      exitCode: 0,
      stdout: `已写入角色日记 ${res.entry.id}（${res.entry.date}${pinSummary}）${tagSummary}，当前共 ${res.entries.length} 条。\n`,
    };
  }

  if (command === 'set-shared') {
    const userId = requireFlag(flags, 'user', '用户卡 ID');
    const { mode, text } = await resolveInputText({ allowAppend: true, allowEmpty: true });
    let finalContent = text;
    if (mode === 'append') {
      const prev = getSharedMemory(userId, opts);
      finalContent = mergeAppendedText(prev.content, text);
    }
    const res = saveSharedMemory(userId, finalContent, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, command, mode, userId: res.userId, charCount: res.content.length, updatedAt: res.updatedAt, filePath: res.filePath }, null, 2)}\n`,
      };
    }
    const verb = mode === 'append' ? '已追加' : '已更新';
    return {
      exitCode: 0,
      stdout: `${verb}用户共享基础事实（${userId}，共 ${res.content.length} 字）。\n`,
    };
  }

  if (command === 'set-core') {
    const charId = requireFlag(flags, 'char', '角色卡 ID');
    const userId = requireFlag(flags, 'user', '用户卡 ID');
    const { mode, text } = await resolveInputText({ allowAppend: true, allowEmpty: true });
    let finalContent = text;
    if (mode === 'append') {
      const prev = getPairCoreMemory(charId, userId, opts);
      finalContent = mergeAppendedText(prev.content, text);
    }
    const res = savePairCoreMemory(charId, userId, finalContent, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, command, mode, characterId: res.characterId, userId: res.userId, charCount: res.content.length, updatedAt: res.updatedAt, filePath: res.filePath }, null, 2)}\n`,
      };
    }
    const verb = mode === 'append' ? '已追加' : '已更新';
    return {
      exitCode: 0,
      stdout: `${verb}核心印象（${charId} × ${userId}，共 ${res.content.length} 字）。\n`,
    };
  }

  if (command === 'list') {
    const charId = typeof flags.char === 'string' && flags.char.trim() ? flags.char.trim() : null;
    const userId = requireFlag(flags, 'user', '用户卡 ID');
    const tagFilter = typeof flags.tag === 'string' ? flags.tag.trim().toLowerCase() : '';

    const bundle = getMemoryBundle({ characterId: charId, userId }, opts);
    const filteredJournal = tagFilter
      ? bundle.journal.filter((entry) =>
          entry.tags.some((t) => t.toLowerCase() === tagFilter),
        )
      : bundle.journal;

    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, command, ...bundle, journal: filteredJournal, tagFilter: tagFilter || null }, null, 2)}\n`,
      };
    }

    const lines = [
      `记忆手账：${charId ? `${charId} × ${userId}` : userId}`,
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
    const charId = requireFlag(flags, 'char', '角色卡 ID');
    const userId = requireFlag(flags, 'user', '用户卡 ID');
    const id = requireFlag(flags, 'id', '日记条目 ID');
    const pinnedVal = flags.unpin ? false : true;
    const res = togglePinJournalEntry(charId, userId, id, pinnedVal, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, command, entry: res.entry, updatedAt: res.updatedAt }, null, 2)}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `${res.entry.pinned ? '已置顶' : '已取消置顶'}日记 ${res.entry.id}。\n`,
    };
  }

  if (command === 'delete-journal') {
    const charId = requireFlag(flags, 'char', '角色卡 ID');
    const userId = requireFlag(flags, 'user', '用户卡 ID');
    const id = requireFlag(flags, 'id', '日记条目 ID');
    const res = deleteJournalEntry(charId, userId, id, opts);
    if (!res.deleted) {
      throw new Error(`找不到日记条目：${id}`);
    }
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, command, deleted: true, id: res.id, remaining: res.entries.length, updatedAt: res.updatedAt }, null, 2)}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `已删除日记 ${res.id}，剩余 ${res.entries.length} 条。\n`,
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
    process.exit(res.exitCode ?? 0);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
    } else {
      process.stderr.write(`错误：${message}\n`);
    }
    process.exit(1);
  }
}

if (isDirectExecution()) {
  main();
}
