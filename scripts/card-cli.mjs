#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  getCard,
  listCards,
  saveAvatar,
  saveCard,
  setBindingScope,
} from '../core/store.mjs';

const HELP_TEXT = `agy-soul Card CLI (zero dependencies · single-writer safe)

Usage:
  node scripts/card-cli.mjs <command> [options]

Commands:
  save    Create or update a character or user card (optionally attach avatar & bind)
          --kind <character|user> [--id <slug>] [--name <name>] [--tagline <text>]
          [--mode <companion|immersive>] [--anchor <text>] [--tags "a,b"]
          [--avatar-file <path>] (--body <text> | --stdin)
          [--bind <conversation|workspace|global>] [--conv <id>] [--ws <path>]

  list    List saved character and user cards
          [--kind <character|user>] [--json]

  bind    Bind or switch persona cards on a scope
          [--scope <conversation|workspace|global>] [--conv <id>] [--ws <path>]
          [--char <id|null|__inherit__>] [--user <id|null|__inherit__>]
          [--mode <companion|immersive|null|__inherit__>]

Common options:
  --data-dir <dir>  Override data directory (default: AGY_SOUL_DATA_DIR or ~/.gemini/config/agy-soul)
  --json            Output machine-readable JSON
  --help, -h        Show help
`;

function isDirectExecution(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(metaUrl));
  } catch {
    try {
      return pathToFileURL(path.resolve(process.argv[1])).href === metaUrl;
    } catch {
      return false;
    }
  }
}

function normalizeTags(rawTags) {
  if (Array.isArray(rawTags)) {
    return rawTags.map((s) => String(s || '').trim()).filter(Boolean);
  }
  if (typeof rawTags === 'string') {
    return rawTags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

async function readStdinUtf8() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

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
  const scope =
    scopeRaw === 'global' || scopeRaw === 'workspace' || scopeRaw === 'conversation' ? scopeRaw : '';
  if (!scope) {
    throw new Error(`Invalid scope: ${String(scopeRaw)} (expected conversation | workspace | global)`);
  }
  const conversationId =
    typeof flags.conv === 'string' && flags.conv.trim()
      ? flags.conv.trim()
      : String(process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
  const workspacePath =
    typeof flags.ws === 'string' && flags.ws.trim() ? flags.ws.trim() : process.cwd();
  if (scope === 'conversation' && !conversationId) {
    throw new Error('conversation scope requires --conv <id> or ANTIGRAVITY_CONVERSATION_ID');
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
      throw new Error(`Invalid --kind: ${kind} (expected character or user)`);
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
      lines.push(`Characters (${characters.length}):`);
      for (const c of characters) lines.push(`  - ${c.id} (${c.name}) [${c.defaultMode}]`);
    }
    if (!kind || kind === 'user') {
      lines.push(`Users (${users.length}):`);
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
      throw new Error('bind requires at least one of --char, --user, or --mode');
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
      stdout: `Updated ${scope} binding: ${JSON.stringify(patch)} (applies on next message).\n`,
    };
  }

  if (command === 'save') {
    const kind = String(flags.kind || '').trim();
    if (kind !== 'character' && kind !== 'user') {
      throw new Error('save requires --kind character or --kind user');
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
          throw new Error(`Invalid --mode: ${flags.mode} (expected companion or immersive)`);
        }
        meta.defaultMode = flags.mode;
      }
      if (flags.anchor !== undefined) meta.anchor = String(flags.anchor);
    }

    if (createNew && !meta.name && !explicitId) {
      throw new Error('Creating a new card requires --name or --id');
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
        throw new Error(`Avatar file not found: ${avatarPath}`);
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

    const parts = [`${createNew ? 'Created' : 'Updated'} ${kind} card "${card.name}" (id: ${card.id})`];
    if (avatar) parts.push(`avatar set (${avatar.fileName})`);
    if (bound) parts.push(`bound to ${bound.scope} (injects on next message)`);
    return { exitCode: 0, stdout: `${parts.join(', ')}.\n` };
  }

  throw new Error(`Unknown subcommand: ${command} (run with --help for usage)`);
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
      process.stderr.write(`Error: ${message}\n`);
    }
    process.exit(1);
  }
}

if (isDirectExecution(import.meta.url)) {
  main();
}
