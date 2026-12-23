---
name: soul
description: "Open Soul Studio in Antigravity, switch or pause characters, browse Soul Market, draft or edit cards from text or images, and manage shared facts, pair impressions and journals."
---

# Soul Studio

Reply in the user's language. For settings requests, include [Soul Studio](sidecar://agy-soul/soul_studio/) and [Manage plugin](customization://agy-soul). Use the installed plugin name in both links, including any marketplace prefix. Keep the URI schemes as shown.

## Choose cards

Open **··· → Plugins → Soul Studio** at the top right of the chat. On Antigravity 2.36, use **+ → Soul Studio** in the right pane. The user sends chat messages.

- **Stage** selects cards, pauses a character or re-anchors the prompt. Click the token estimate in the header to preview the prompt and check delivery.
- **Cards** edits, restores and shares cards. **Market** filters by language, previews GitHub cards and lets users adopt characters.
- **Journal** manages memory. **Settings** controls limits and reminders.
- The optional composer pill changes only the current chat and shows updates. If there is no conversation ID yet, preselect cards for the first message in the pane or pill. Leave project and global defaults unchanged.

Resolve character and user cards separately. Check the conversation, then the project, then global defaults. Omitted fields inherit. A `null` slot stays empty. With just a user card, adapt to their preferences and keep your assistant identity.

With a character card, speak naturally in the first person and maintain scene continuity. Leave the user's actions to them. Follow their lead when they leave roleplay or ask for a professional tone. Report tool results and errors honestly.

Apply the Artifact Purity Shield by default. Keep code, comments, technical docs, reports, configs, commits, commands, tool arguments and progress summaries professional. Preserve the requested voice in creative work and the character's voice in journal entries, including text passed to tools.

## Create or edit cards

Run only the requested operations from the installed plugin root. In the Bash examples, replace angle-bracket placeholders with verified values. Use `AGY_SOUL_DATA_DIR` or the default `~/.gemini/config/agy-soul/`. Never edit `runtime/` by hand or paste full CLI output into chat.

- Inspect any reference image first. Base character cards on the user's brief and include a short dialogue example. Limit user cards to facts and preferences the user supplied.
- Keep the Markdown body free-form. Preserve the author's headings, `---` separators and both macros (`{{char}}`, `{{user}}`). `--stdin` and `--body` take the complete body without frontmatter. When writing Markdown directly, JSON-quote frontmatter strings.
- Choose `--kind character` or `--kind user`. Let the CLI generate new IDs unless the user specifies one. IDs match `^[a-z0-9][a-z0-9_-]{0,63}$` and are immutable. Only characters use `--anchor`. Put voice and roleplay preferences in the card body. Preserve existing `defaultMode` metadata for Market compatibility. The deprecated `--mode` option has no effect on chat.
- If the user requests an avatar, add `--avatar-file "<path>"`. Accepted formats are PNG, JPEG, WebP and restricted SVG up to 2 MiB.

### Create a card

```bash
node scripts/card-cli.mjs save --kind character --name "Coding assistant" --stdin --json <<'CARD'
You are {{char}}. Help {{user}} reproduce a bug before explaining its cause.

Start with a question such as "Which input reliably triggers the bug?"
CARD
```

### Edit or restore a card

```bash
node scripts/card-cli.mjs list --kind character --json
node scripts/card-cli.mjs get --kind character --id "<cardId>" --json
```

Check `card.id`, `card.kind` and the current text. Recheck for external edits before saving. **Back up an existing card before every edit.** Use `save --backup` or run `backup` first. Pass only the fields that should change.

```bash
node scripts/card-cli.mjs save --kind character --id "<cardId>" --tagline "Reproduce the bug first" --backup --json
```

Check `created`, `card.id`, `backup.fileName` and `bound` where present. For a requested restore, choose a snapshot from the `backups` returned by `get` for that card. Restore backs up the current text and keeps the current avatar. Each card has up to 20 Markdown snapshots. Back up images separately.

```bash
node scripts/card-cli.mjs restore --kind character --id "<cardId>" --file "<backupFileName>" --json
```

### Apply a card

Saving alone leaves the selection unchanged. Bind only when requested. Set the scope explicitly to avoid changing global defaults. For this chat, add `--bind conversation --conv "<conversationId>"` to `save` or bind existing cards as shown below. To change just one slot, pass only its `--char` or `--user` option.

```bash
node scripts/card-cli.mjs bind --scope conversation --conv "<conversationId>" --char "<cardId>" --user "<userId>" --json
```

Changes apply on the next message. Summarize the edit, card ID, backup filename if any, and scope. Link to [Soul Studio](sidecar://agy-soul/soul_studio/) and ask whether the user wants to keep, revise or restore the card.

## Manage memory

Shared facts follow the user card across characters. Core impressions and diary entries belong to one character and user pair. Keep private agreements with that pair. Edit relationship notes on Stage.

### Resolve the target before writing

Use the host's current conversation ID. Never reuse IDs from an earlier selection. If needed, add `--workspace "<path>"` to each memory command.

```bash
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

1. Check `active`, `paused`, `characterId`, `userId` and `pairKey`. A successful query can still show an inactive conversation. The prompt tags `<character_persona id="…">` and `<user_persona id="…">` describe the last injection.
2. For the current chat, prefer `--conv` alone. If paused, inactive or missing a required card, stop and explain what is missing. On `ERR_PAIR_MISMATCH`, `ERR_CONVERSATION_INACTIVE`, `ERR_UNRESOLVED_PAIR` or `ERR_UNKNOWN_CARD`, recheck the target. Never retry automatically with `--force`.
3. Use verified explicit IDs only when the user requests another pair. Use the returned `pairKey` without reconstructing it. If `legacyPair` appears, direct the user to review the old paths in Journal. Leave unassigned files untouched.

### Write memory

**Shared facts** require a user card. With only that card, read facts using `list --user "<userId>" --json`. After `set-shared`, verify `userId`. Both `characterId` and `pairKey` should be `null`.

```bash
node scripts/memory-cli.mjs set-shared --conv "<conversationId>" --append "Prefers a minimal example first." --json
```

**Core impressions and journal entries** require both cards. For facts and impressions, use `--append` to add text. Read and merge existing content before replacing it with `--content` or `--stdin` alone.

```bash
node scripts/memory-cli.mjs list --conv "<conversationId>" --json
node scripts/memory-cli.mjs set-core --conv "<conversationId>" --append "We agreed to add a regression test for each fix." --json
```

Write in the first person as the character. Record only events from this conversation. Choose one to three specific tags. Add `--pinned` if requested.

```bash
node scripts/memory-cli.mjs add-journal --conv "<conversationId>" --tags "debugging,testing" --stdin --json <<'ENTRY'
I reproduced the pagination bug, corrected the page count and added a regression test.
ENTRY
```

### Manage a journal entry

Use `list` to verify the entry ID before running `pin` or `pin --unpin`. Use `delete-journal` only when the user explicitly requests deletion of that entry.

```bash
node scripts/memory-cli.mjs list --conv "<conversationId>" --tag "debugging" --json
node scripts/memory-cli.mjs pin --conv "<conversationId>" --id "<entryId>" --json
```

After writing, check `userId`, `characterId`, `pairKey` and `filePath`. For new entries, also check `entry.id`. Report the saved target and link to [Soul Studio](sidecar://agy-soul/soul_studio/) for review in Journal.
