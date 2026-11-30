#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isDirectExecution, normalizeTags, readStdinUtf8 } from '../core/hook-io.mjs';
import {
  getCard,
  listCards,
  saveAvatar,
  saveCard,
  setBindingScope,
} from '../core/store.mjs';

const HELP_TEXT = `agy-soul 人格卡片 CLI (零依赖 · 单写者安全)

用法:
  node scripts/card-cli.mjs <command> [options]

子命令:
  save    新建或更新角色卡 / 用户卡（可附带头像图片并自动装配）
          --kind <character|user> [--id <slug>] [--name <name>] [--tagline <text>]
          [--mode <companion|immersive>] [--anchor <text>] [--tags "a,b"]
          [--avatar-file <path>] (--body <text> | --stdin)
          [--bind <conversation|workspace|global>] [--conv <id>] [--ws <path>]

  list    查看已有角色卡与用户卡
          [--kind <character|user>] [--json]

  bind    切换或绑定指定作用域的人格卡片
          [--scope <conversation|workspace|global>] [--conv <id>] [--ws <path>]
          [--char <id|null|__inherit__>] [--user <id|null|__inherit__>]
          [--mode <companion|immersive|null|__inherit__>]

通用选项:
  --data-dir <dir>  覆盖数据目录（默认读取 AGY_SOUL_DATA_DIR 或 ~/.gemini/config/agy-soul）
  --json            以 JSON 格式输出结果
  --help, -h        显示本帮助信息
`;

function parseTriStateValue(raw) {
  if (raw === undefined) return undefined;
  const trimmed = String(raw).trim();
  if (trimmed === 'null' || trimmed === '__none__') return null;
  if (trimmed === '__inherit__') return '__inherit__';
  return trimmed;
}

function parseCardCliArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      kind: { type: 'string' },
      id: { type: 'string' },
      name: { type: 'string' },
      tagline: { type: 'string' },
      mode: { type: 'string' },
      anchor: { type: 'string' },
      tags: { type: 'string' },
      'avatar-file': { type: 'string' },
      body: { type: 'string' },
      stdin: { type: 'boolean', default: false },
      bind: { type: 'string' },
      scope: { type: 'string' },
      conv: { type: 'string' },
      ws: { type: 'string' },
      char: { type: 'string' },
      user: { type: 'string' },
      'data-dir': { type: 'string' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  return {
    command: positionals[0] || '',
    flags: values,
  };
}

function resolveScopeLocation(scopeRaw, flags) {
  const scope = scopeRaw === 'global' || scopeRaw === 'workspace' || scopeRaw === 'conversation'
    ? scopeRaw
    : '';
  if (!scope) {
    throw new Error(`无效作用域: ${String(scopeRaw)}（支持 conversation | workspace | global）`);
  }
  const conversationId =
    typeof flags.conv === 'string' && flags.conv.trim()
      ? flags.conv.trim()
      : String(process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
  const workspacePath =
    typeof flags.ws === 'string' && flags.ws.trim() ? flags.ws.trim() : process.cwd();
  if (scope === 'conversation' && !conversationId) {
    throw new Error('conversation 作用域需要 --conv <id> 或 ANTIGRAVITY_CONVERSATION_ID 环境变量');
  }
  return { scope, conversationId, workspacePath };
}

/**
 * Execute `card-cli.mjs` commands programmatically or from CLI.
 *
 * @param {string[]} argv
 * @param {{ readStdin?: () => Promise<string> }} [deps]
 * @returns {Promise<{ exitCode: number, stdout: string }>}
 */
export async function runCardCli(argv, { readStdin = readStdinUtf8 } = {}) {
  const { command, flags } = parseCardCliArgs(argv);
  if (flags.help || !command || command === 'help') {
    return { exitCode: 0, stdout: HELP_TEXT };
  }

  const opts = flags['data-dir'] ? { dataDir: flags['data-dir'] } : {};
  const asJson = Boolean(flags.json);

  if (command === 'list') {
    const kind = flags.kind ? String(flags.kind).trim() : '';
    if (kind && kind !== 'character' && kind !== 'user') {
      throw new Error(`无效 --kind: ${kind}（期望 character 或 user）`);
    }
    const characters = !kind || kind === 'character' ? listCards('character', opts) : [];
    const users = !kind || kind === 'user' ? listCards('user', opts) : [];
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, characters, users }, null, 2)}\n`,
      };
    }
    const lines = [];
    if (!kind || kind === 'character') {
      lines.push(`角色卡 (${characters.length}):`);
      for (const c of characters) lines.push(`  - ${c.id} (${c.name}) [${c.defaultMode}]`);
    }
    if (!kind || kind === 'user') {
      lines.push(`用户卡 (${users.length}):`);
      for (const u of users) lines.push(`  - ${u.id} (${u.name})`);
    }
    return { exitCode: 0, stdout: `${lines.join('\n')}\n` };
  }

  if (command === 'bind') {
    const { scope, conversationId, workspacePath } = resolveScopeLocation(
      flags.scope || (flags.conv ? 'conversation' : 'global'),
      flags,
    );
    const patch = {};
    if (flags.char !== undefined) patch.characterId = parseTriStateValue(flags.char);
    if (flags.user !== undefined) patch.userId = parseTriStateValue(flags.user);
    if (flags.mode !== undefined) patch.mode = parseTriStateValue(flags.mode);
    if (Object.keys(patch).length === 0) {
      throw new Error('bind 至少需要指定 --char、--user 或 --mode 之一');
    }
    const bindings = setBindingScope({ scope, conversationId, workspacePath, patch }, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, scope, conversationId, workspacePath, patch, bindings }, null, 2)}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `已更新 ${scope} 绑定：${JSON.stringify(patch)}（下条消息生效）。\n`,
    };
  }

  if (command === 'save') {
    const kind = String(flags.kind || '').trim();
    if (kind !== 'character' && kind !== 'user') {
      throw new Error('save 必须指定 --kind character 或 --kind user');
    }

    const explicitId = typeof flags.id === 'string' && flags.id.trim() ? flags.id.trim() : '';
    const existing = explicitId ? getCard(kind, explicitId, opts) : null;
    const createNew = !existing;

    let bodyText;
    if (flags.stdin) {
      bodyText = await readStdin();
    } else if (flags.body !== undefined) {
      bodyText = String(flags.body);
    }

    const meta = {};
    if (flags.name !== undefined) meta.name = String(flags.name).trim();
    if (flags.tagline !== undefined) meta.tagline = String(flags.tagline);
    if (flags.tags !== undefined) meta.tags = normalizeTags(flags.tags);
    if (kind === 'character') {
      if (flags.mode !== undefined) {
        if (flags.mode !== 'companion' && flags.mode !== 'immersive') {
          throw new Error(`无效 --mode: ${flags.mode}（期望 companion 或 immersive）`);
        }
        meta.defaultMode = flags.mode;
      }
      if (flags.anchor !== undefined) meta.anchor = String(flags.anchor);
    }

    if (createNew && !meta.name && !explicitId) {
      throw new Error('新建卡片至少需要提供 --name 或 --id');
    }

    let card = saveCard(
      kind,
      {
        ...(explicitId ? { id: explicitId } : {}),
        createNew,
        meta,
        ...(bodyText !== undefined ? { body: bodyText } : {}),
      },
      opts,
    );

    let avatar = null;
    if (typeof flags['avatar-file'] === 'string' && flags['avatar-file'].trim()) {
      const avatarPath = path.resolve(flags['avatar-file'].trim());
      if (!fs.existsSync(avatarPath)) {
        throw new Error(`头像文件不存在: ${avatarPath}`);
      }
      const buf = fs.readFileSync(avatarPath);
      const avatarRes = saveAvatar(
        {
          kind,
          id: card.id,
          base64: buf.toString('base64'),
        },
        opts,
      );
      card = avatarRes.card;
      avatar = { fileName: avatarRes.fileName, mimeType: avatarRes.mimeType, size: avatarRes.size };
    }

    let bound = null;
    if (typeof flags.bind === 'string' && flags.bind.trim()) {
      const loc = resolveScopeLocation(flags.bind.trim(), flags);
      const field = kind === 'character' ? 'characterId' : 'userId';
      setBindingScope(
        {
          scope: loc.scope,
          conversationId: loc.conversationId,
          workspacePath: loc.workspacePath,
          patch: { [field]: card.id },
        },
        opts,
      );
      bound = loc;
    }

    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, created: createNew, card, avatar, bound }, null, 2)}\n`,
      };
    }

    const parts = [`已${createNew ? '创建' : '更新'}${kind === 'character' ? '角色卡' : '用户卡'}「${card.name}」(id: ${card.id})`];
    if (avatar) parts.push(`已设置头像 ${avatar.fileName}`);
    if (bound) parts.push(`已装配到 ${bound.scope}（下条消息注入生效）`);
    return { exitCode: 0, stdout: `${parts.join('，')}。\n` };
  }

  throw new Error(`未知子命令：${command}（使用 --help 查看用法）`);
}

async function main() {
  const wantsJson = process.argv.includes('--json');
  try {
    const res = await runCardCli(process.argv.slice(2));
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

if (isDirectExecution(import.meta.url)) {
  main();
}
