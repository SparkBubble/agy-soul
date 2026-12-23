#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { assertPathInside } from '../core/atomic-fs.mjs';
import { getPaths, isValidId } from '../core/paths.mjs';
import {
  MAX_AVATAR_BYTES,
  backupCard,
  detectSafeImageFormat,
  getCard,
  listCardBackups,
  listCards,
  restoreCardMarkdown,
  saveAvatar,
  saveCard,
  setBindingScope,
} from '../core/store.mjs';

const MAX_RESTORE_BYTES = 512 * 1024;

const LEGACY_MODE_WARNING = '--mode is deprecated. It stores legacy metadata only and has no effect on chat behavior.';

const HELP_TEXT = `agy-soul Card CLI (zero dependencies · single-writer safe)

Usage:
  node scripts/card-cli.mjs <command> [options]

Commands:
  get     Read an existing character or user card (metadata + body)
          --kind <character|user> --id <slug> [--raw] [--json]

  save    Create or update a character or user card (optionally back up, attach avatar & bind)
          --kind <character|user> [--id <slug>] [--name <name>] [--tagline <text>]
          [--anchor <text>] [--tags "a,b"]
          [--avatar-file <path>] (--body <text> | --stdin) [--backup]
          [--bind <conversation|workspace|global>] [--conv <id>] [--ws <path>]

  backup  Save a timestamped backup snapshot of an existing card before editing
          --kind <character|user> --id <slug> [--json]

  restore Restore card text from a saved backup filename or path, keeping the current avatar
          --kind <character|user> --id <slug> --file <backupNameOrPath> [--json]

  list    List saved character and user cards
          [--kind <character|user>] [--json]

  bind    Bind or switch persona cards on a scope
          [--scope <conversation|workspace|global>] [--conv <id>] [--ws <path>]
          [--char <id|null|__inherit__>] [--user <id|null|__inherit__>]

Compatibility:
  ${LEGACY_MODE_WARNING}
  save accepts companion or immersive. bind also accepts null or __inherit__.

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
      raw: { type: 'boolean', default: false },
      backup: { type: 'boolean', default: false },
      file: { type: 'string' },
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

function requireValidKindAndId(flags, commandName) {
  const kind = String(flags.kind || '').trim();
  if (kind !== 'character' && kind !== 'user') {
    throw new Error(`${commandName} requires --kind character or --kind user`);
  }
  const id = typeof flags.id === 'string' ? flags.id.trim() : '';
  if (!isValidId(id)) {
    throw new Error(`${commandName} requires a valid --id <slug>`);
  }
  return { kind, id };
}

function resolveScopeLocation(scopeRaw, flags, env = process.env) {
  const scope =
    scopeRaw === 'global' || scopeRaw === 'workspace' || scopeRaw === 'conversation' ? scopeRaw : '';
  if (!scope) {
    throw new Error(`Invalid scope: ${String(scopeRaw)} (expected conversation | workspace | global)`);
  }
  const conversationId =
    typeof flags.conv === 'string' && flags.conv.trim()
      ? flags.conv.trim()
      : String(env?.ANTIGRAVITY_CONVERSATION_ID || '').trim();
  const workspacePath =
    typeof flags.ws === 'string' && flags.ws.trim() ? flags.ws.trim() : process.cwd();
  if (scope === 'conversation' && !conversationId) {
    throw new Error('conversation scope requires --conv <id> or ANTIGRAVITY_CONVERSATION_ID');
  }
  return { scope, conversationId, workspacePath };
}

function resolveRestoreBackupPath(rawFile, opts, { kind = '', id = '' } = {}) {
  const trimmed = String(rawFile || '').trim();
  if (!trimmed) {
    throw new Error('restore requires --file <backupNameOrPath>');
  }
  const isBareFilename = !trimmed.includes('/') && !trimmed.includes('\\') && !path.isAbsolute(trimmed);
  let targetPath;
  if (isBareFilename) {
    if (trimmed.includes('..') || trimmed.includes('\0')) {
      throw new Error(`Invalid backup filename: ${trimmed}`);
    }
    const expectedPrefix = kind && id ? `${kind}-${id}.` : '';
    if (expectedPrefix && (!trimmed.startsWith(expectedPrefix) || !trimmed.endsWith('.md'))) {
      throw new Error(`Backup filename "${trimmed}" does not belong to ${kind}/${id}`);
    }
    const paths = getPaths(opts);
    targetPath = assertPathInside(paths.cardBackupsDir, path.join(paths.cardBackupsDir, trimmed));
  } else {
    targetPath = path.resolve(trimmed);
  }
  let stat;
  try {
    stat = fs.statSync(targetPath);
  } catch {
    throw new Error(`Backup file not found: ${targetPath}`);
  }
  if (!stat.isFile()) {
    throw new Error(`Backup path is not a regular file: ${targetPath}`);
  }
  if (stat.size <= 0) {
    throw new Error(`Backup file is empty: ${targetPath}`);
  }
  if (stat.size > MAX_RESTORE_BYTES) {
    throw new Error(`Backup file exceeds maximum size of ${MAX_RESTORE_BYTES} bytes: ${targetPath}`);
  }
  return targetPath;
}

/**
 * Execute `card-cli.mjs` commands programmatically or from CLI.
 *
 * @param {string[]} argv
 * @param {{ readStdin?: () => Promise<string>, env?: Record<string, string | undefined> }} [deps]
 * @returns {Promise<{ exitCode: number, stdout: string }>}
 */
export async function runCardCli(argv, { readStdin = readStdinUtf8, env = process.env } = {}) {
  const { command, flags } = parseCardCliArgs(argv);
  if (flags.help || !command || command === 'help') {
    return { exitCode: 0, stdout: HELP_TEXT };
  }

  const opts = flags['data-dir'] ? { dataDir: flags['data-dir'] } : {};
  const asJson = Boolean(flags.json);
  const warning = flags.mode === undefined ? undefined : LEGACY_MODE_WARNING;

  if (command === 'get') {
    const { kind, id } = requireValidKindAndId(flags, 'get');
    const card = getCard(kind, id, opts);
    if (!card) {
      throw new Error(`Card not found: ${kind}/${id}`);
    }
    if (flags.raw) {
      return { exitCode: 0, stdout: card.rawMarkdown };
    }
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, card, backups: listCardBackups(kind, id, opts) }, null, 2)}\n`,
      };
    }
    const lines = [
      `id: ${card.id}`,
      `kind: ${card.kind}`,
      `name: ${card.name}`,
    ];
    if (card.kind === 'character') lines.push(`defaultMode: ${card.defaultMode}`);
    if (card.tagline) lines.push(`tagline: ${card.tagline}`);
    if (card.kind === 'character' && card.anchor) lines.push(`anchor: ${card.anchor}`);
    if (Array.isArray(card.tags) && card.tags.length > 0) lines.push(`tags: ${card.tags.join(', ')}`);
    if (card.avatar) lines.push(`avatar: ${card.avatar}`);
    lines.push(`filePath: ${card.filePath}`);
    lines.push('---');
    lines.push(card.body || '');
    return { exitCode: 0, stdout: `${lines.join('\n')}\n` };
  }

  if (command === 'backup') {
    const { kind, id } = requireValidKindAndId(flags, 'backup');
    const backup = backupCard(kind, id, opts);
    if (!backup) {
      throw new Error(`Card not found: ${kind}/${id}`);
    }
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, backup }, null, 2)}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `Backed up ${kind}/${id} to ${backup.filePath} (${backup.bytes} bytes).\n`,
    };
  }

  if (command === 'restore') {
    const { kind, id } = requireValidKindAndId(flags, 'restore');
    const backupPath = resolveRestoreBackupPath(flags.file, opts, { kind, id });
    const rawMarkdown = fs.readFileSync(backupPath, 'utf8');
    const { card } = restoreCardMarkdown(kind, id, rawMarkdown, opts);
    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, restoredFrom: backupPath, card }, null, 2)}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `Restored ${kind}/${id} ("${card.name}") from ${backupPath}.\n`,
    };
  }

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
      for (const c of characters) lines.push(`  - ${c.id} (${c.name})`);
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
      env,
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
        stdout: `${JSON.stringify({ ok: true, scope, conversationId, workspacePath, patch, bindings, warning }, null, 2)}\n`,
      };
    }
    return {
      exitCode: 0,
      stdout: `Updated ${scope} binding: ${JSON.stringify(patch)}.\n${warning ? warning + '\n' : ''}`,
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

    // Pre-validate --avatar-file before reading or mutating any card state
    let avatarData = null;
    if (typeof flags['avatar-file'] === 'string' && flags['avatar-file'].trim()) {
      const avatarPath = path.resolve(flags['avatar-file'].trim());
      let stat;
      try {
        stat = fs.statSync(avatarPath);
      } catch {
        throw new Error(`Avatar file not found: ${avatarPath}`);
      }
      if (!stat.isFile()) {
        throw new Error(`Avatar path is not a regular file: ${avatarPath}`);
      }
      if (stat.size <= 0) {
        throw new Error(`Avatar file is empty: ${avatarPath}`);
      }
      if (stat.size > MAX_AVATAR_BYTES) {
        throw new Error(`Avatar exceeds maximum size of ${MAX_AVATAR_BYTES} bytes (2MB): ${avatarPath}`);
      }
      avatarData = fs.readFileSync(avatarPath);
      detectSafeImageFormat(avatarData);
    }

    // Pre-validate --bind scope before mutating any card or backup state
    let bindTarget = null;
    if (typeof flags.bind === 'string' && flags.bind.trim()) {
      bindTarget = resolveScopeLocation(flags.bind.trim(), flags, env);
    }

    let backup = null;
    if (flags.backup && existing) {
      backup = backupCard(kind, existing.id, opts);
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
    if (avatarData) {
      const avatarRes = saveAvatar(
        {
          kind,
          id: card.id,
          base64: avatarData.toString('base64'),
        },
        opts,
      );
      card = avatarRes.card;
      avatar = { fileName: avatarRes.fileName, mimeType: avatarRes.mimeType, size: avatarRes.size };
    }

    let bound = null;
    if (bindTarget) {
      const field = kind === 'character' ? 'characterId' : 'userId';
      setBindingScope(
        {
          scope: bindTarget.scope,
          conversationId: bindTarget.conversationId,
          workspacePath: bindTarget.workspacePath,
          patch: { [field]: card.id },
        },
        opts,
      );
      bound = bindTarget;
    }

    if (asJson) {
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ ok: true, created: createNew, card, backup, avatar, bound, warning }, null, 2)}\n`,
      };
    }

    const parts = [`${createNew ? 'Created' : 'Updated'} ${kind} card "${card.name}" (id: ${card.id})`];
    if (backup) parts.push(`backup saved (${backup.fileName})`);
    if (avatar) parts.push(`avatar set (${avatar.fileName})`);
    if (bound) parts.push(`bound to ${bound.scope} (injects on next message)`);
    return { exitCode: 0, stdout: `${parts.join(', ')}.\n${warning ? warning + '\n' : ''}` };
  }

  throw new Error(`Unknown subcommand: ${command} (run with --help for usage)`);
}

async function main() {
  const wantsJson = process.argv.includes('--json');
  try {
    const res = await runCardCli(process.argv.slice(2));
    if (res.stdout) process.stdout.write(res.stdout);
    process.exitCode = res.exitCode ?? 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (wantsJson) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
    } else {
      process.stderr.write(`Error: ${message}\n`);
    }
    process.exitCode = 1;
  }
}

if (isDirectExecution(import.meta.url)) {
  main();
}
