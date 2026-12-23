# Contributing to agy-soul

Soul Studio is a native Google Antigravity plugin for character cards and memory. It uses Node.js 22.5+ ESM built-ins only. No npm dependencies, frontend build, persistent MCP tools or changes to Layer 0 workspace rules.

[User guide](./README.md) · [Documentation index](./docs/README.md) · [Development and releases](./docs/WORKFLOW.md)

## Design

- Keep `characters/<id>.md`, `users/<id>.md` and `pairs/<pairKey>.md` free-form. JSON-quote frontmatter strings and preserve `---` in the body. Card IDs are immutable and match `^[a-z0-9][a-z0-9_-]{0,63}$`.
- Resolve pair paths through `getPairStorageKeys` in `core/paths.mjs`. Use `@` for new writes when an old key has ambiguous splits. Leave unassigned legacy memories untouched.
- Start new libraries empty. Never delete existing cards on setup. Offer the Ghost Writing Guide and Soul Market. Keep placeholders, hints and examples neutral. Avoid named personal characters and fixed pet personas.
- Keep two synchronized surfaces. The right Aux Pane at `/` has Stage, Cards, Market, Journal and Settings. The optional composer pill handles only the current chat, `pendingDraft` before the first message and update notifications. Keep workspace defaults, global defaults and Market in the pane. The old `/studio` sidebar is retired.
- The pane manages configuration, state and journals. Never trigger chat messages from it. Use `scripts/*-cli.mjs` and `skills/soul/SKILL.md` for user-initiated work in chat. Back up cards before edits and check satisfaction afterward.
- Keep hook instructions short and in English. Users and cards control language and voice. Keep natural first-person dialogue and scene continuity. Respect the user's actions and requests to step out of character. Apply the Artifact Purity Shield to technical work by default. Keep the requested style in creative work and the character's voice in journals. Support either card alone without dangling tags or reversed pronouns.
- Resolve only card slots. Ignore retired fields on import, keep them out of new writes, prompts and UI, and leave originals untouched during an upgrade. Keep Market categories aligned with the card catalog.
- Never patch `app.asar` or rely on host hacks. Handle version-specific failures such as Antigravity 2.37.0–2.40.1 badge metadata in `core/host-compat.mjs`. Fail open and preserve working behavior elsewhere.

## Engineering

### Storage and hooks

| Files | Writer | Other access |
| --- | --- | --- |
| `bindings.json`, `settings.json`, `host-env.json` | Sidecar or CLI | Hooks read only |
| `market-receipts.json`, `market-cache/`, `backups/cards/`, `updates/` | Sidecar or CLI | No hook access |
| `runtime/<convId>.json` | That conversation’s hooks | Sidecar and CLI read only |
| `memories/` | Earlier versions only | Migration reads only on request. No live fallback. |
| `memory-v2/` | Studio or CLI | Hooks read bounded views, manual notes and receipt metadata. No archive searches in hooks. |

Signal hooks through monotonic tokens or timestamps in `bindings.json`, including `reanchorToken` and `reflectionAckAt`. Never change or delete user data in `~/.gemini/config/agy-soul/` during installation, updates or removal.

- Resolve the memory owner from live card bindings. Keep character-only, pair and user-only scopes separate. Never infer ownership for ambiguous files. A card deleted through Soul retires its memory generation.
- Keep collection local and deterministic. Only the foreground model chooses what to write or mention. No background model calls, automatic migration or forced continuation. Review the [memory scenarios](./docs/PLAN_V1.1.0.md#跨新会话的体验验收) when changing this behavior.
- Exclude volatile timestamps and turn counters from `hash`. Unchanged same-turn calls (`invocationNum > 0`) return `{}` with no disk writes.
- Reserve stdout for protocol JSON. On failure, return `{}` and exit 0. Keep PreInvocation under 35 ms and Stop under 20 ms.
- Support Linux, macOS and Windows. Use `normalizeWorkspacePath`, `isSameWorkspacePath` and `findWorkspaceBindingEntry` in `core/paths.mjs`. Avoid hardcoded separators in tests. Use `core/atomic-fs.mjs` for writes, `syncDirectoryLockSafe` for installs and updates, and relative `tar` paths with `cwd: workDir`.

### Studio and packaging

- Keep `en` as the default with no CJK or kana in English UI strings. Sync the language menu (`🌐 EN ▾`, `🌐 中文 ▾`, `🌐 日本語 ▾`), Market filter and pill across `en`, `zh-CN` and `ja`. Update `core/i18n.mjs`, `UI_I18N` in `sidecars/soul_studio/web/app.mjs`, `sidecars/soul_studio/host_pill_script.mjs` and all three READMEs together.
- Use `POST` for business and mutating routes. The SDK skips `X-Sidecar-Token` on `GET`. Import `sidecar_sdk` dynamically. Install `installAsyncHostRoutes(app)` and `installEpipeGuard()`.
- Use short-lived loopback CDP connections for the optional pill. Never call `Runtime.enable` or `Page.enable` or keep a WebSocket open. Enter standby if unavailable.
- Preserve drafts and their card, user or pair through polling and late responses. Check the reviewed revision before replacing text. Verify Market previews again before writing. Card history covers Markdown only. Keep the current avatar on restore.
- Use `resolveInstalledPluginName` and `buildSoulStudioBadgeLink` for `sidecar://` links and DOM matching. Preserve marketplace prefixes.
- Keep `hooks.json` at the root with relative `./hooks/...` commands. Do not use `${PLUGIN_ROOT}`. Limit `plugin.json` to supported fields and at most three `suggestedPrompts`. Keep `name: soul` in `skills/soul/SKILL.md`.
- Update `RUNTIME_ENTRIES` in `core/updater.mjs` for each new top-level runtime item. Exclude `releases.json`, `AGENTS.md`, `docs/`, `test/` and `promo/`. Keep personal absolute paths out of committed files. Leave `promo/` untouched unless asked.

## Verification and review

Before finishing a code change, run the suite, install a copy and validate it. Expect exit code 0 and `"findings": []`.

```bash
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  export AGY_SOUL_BRAIN_DIR="$QA_DIR/brain"
  mkdir -p "$AGY_SOUL_DB_DIR" "$AGY_SOUL_BRAIN_DIR"
  node --test
  node scripts/install.mjs --copy --plugins-dir "$QA_DIR/plugins"
  agy plugin validate "$QA_DIR/plugins/agy-soul" --strict --json
)
```

- Isolate tests with `fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'))` and the three variables above. Never test against a real profile.
- The source root may trigger a warning for `AGENTS.md`. Keep it here. Moving it into `rules/` would inject contributor instructions into users’ Layer 0 context.
- Discuss architecture changes, UX boundaries and public communications with the maintainer before acting.
- Group changes by feature or fix using Conventional Commits. Respect configured commit and tag signing.
- Review external PRs in an isolated Git worktree. Run `node --test`. Draft constructive feedback for confirmation before posting. For Chinese-speaking contributors, consider an English review with a Chinese translation in `<details>`. Prefer squash merges for messy history.
- Keep product copy neutral. Follow the [interface writing style](./docs/WORKFLOW.md#interface-writing-style) for labels and notices and the [release writing style](./docs/WORKFLOW.md#release-writing-style) for the GitHub body and all three in-panel summaries.
- For a release, sync `plugin.json`, `CHANGELOG.md`, README badges and the three languages in `releases.json`. Run tests, install a copy and validate it strictly. Follow the [release workflow](./docs/WORKFLOW.md#prepare-a-release-candidate) to compare installed and extracted files, tag the tested commit with an annotated tag and attach the `.tar.gz` and `.sha256` files for GitHub Releases, AGY Market and in-panel updates.

## References

Read the relevant guide for the task.

- [Architecture](./docs/ARCHITECTURE.md) covers modules, files, hooks, Studio and updates.
- [Workflow](./docs/WORKFLOW.md) covers testing, previews, review and packaging.
- [Changelog](./CHANGELOG.md) records shipped behavior. [v1.1.0 memory plan](./docs/PLAN_V1.1.0.md) tracks the local candidate, measured costs and host acceptance.
- [Metadata incident](./docs/BUGFIX_PREINVOCATION_METADATA_PANIC.md) covers delivery failures.
- [Host observations](./docs/SPIKE_NOTES.md) record Antigravity 2.36.0, 2.37.0 and 2.41.1/2.42.0 behavior.
