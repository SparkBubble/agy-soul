# AGENTS.md — `agy-soul`

`agy-soul` (Soul Studio) is a zero-dependency, zero-bundler native persona and soul-memory plugin for **Google Antigravity** (Node.js `>= 22.5` ESM built-ins only).

Use this guide for changes to the plugin. The [user guide](./README.md) covers installation, the first chat and recovery. The [architecture guide](./docs/ARCHITECTURE.md) describes the current implementation.

---

## Design Philosophy

- **Zero overhead**: Use Node.js built-ins only (`node:test`, `node:sqlite`, `node:http`, etc.), no `npm install`, no frontend build step, no persistent MCP tools, and do not modify Layer 0 workspace rules.
- Keep `characters/<id>.md`, `users/<id>.md` and `pairs/<pairKey>.md` free-form. Preserve `---` inside bodies, JSON-quote frontmatter strings and keep card IDs immutable (`^[a-z0-9][a-z0-9_-]{0,63}$`). Resolve pair paths with `getPairStorageKeys` in `core/paths.mjs`. Ambiguous old keys use `@` for new writes. Leave unassigned legacy memories untouched.
- **Zero-seed onboarding & neutral defaults**: Fresh installs start cleanly with 0 pre-seeded cards (never deleting existing user cards) and guide new authors via the empty-state **Ghost Writing Guide** and **Soul Market** shortcuts. Keep Ghost Guide copy, editor placeholders, and documentation examples neutral and generic—avoid opinionated personal character names or hard-coded pet personas.
- **Clean UI & scope boundaries**:
  - Two surfaces only: the **right-hand half-screen Aux Pane (`/`)** (5 top-level tabs: `Stage`, `Cards`, `Market`, `Journal`, `Settings`) and the optional **Composer Status-Bar Pill** (the left full-screen sidebar `/studio` was intentionally retired).
  - The **Composer Pill** is scoped strictly to the current conversation (including `pendingDraft` pre-selection before message #1 in a blank chat) plus update notifications; workspace/global defaults and Soul Market browsing live in the half-screen Aux Pane. Keep both surfaces in two-way sync.
  - Keep **Soul Studio decoupled from chat orchestration**: treat the sidecar as a pure configuration, state, and journal surface rather than triggering or sending Antigravity chat messages from sidebar buttons. AI-assisted workflows (creating/refining cards, writing journals) fit better as zero-dependency CLIs (`scripts/*-cli.mjs`) paired with `skills/soul/SKILL.md`, initiated naturally by the user in chat (backing up existing cards before edits and confirming satisfaction afterward).
- **Restrained, English-first hook prompts**: Keep injected hook protocol text concise and in English (matching Antigravity's system prompt). Avoid adding stylistic or tone rules that might fight user-authored persona cards; let the card and user dictate voice and language. Preserve the **Artifact Purity Shield** in `companion` mode (in-character prose, strictly clean technical artifacts) and handle character-only / user-only combinations gracefully without dangling tags or pronoun inversion.
- **Respect host boundaries**: Do not patch `app.asar` or rely on fragile host hacks. Handle host regressions (such as Antigravity `2.37.0` `metadata.user_markdown`) with lightweight, Fail-Open compatibility shields (`core/host-compat.mjs`) that preserve working behavior on other versions.

---

## Engineering Conventions

- **Single-Writer storage isolation**: `bindings.json`, `settings.json`, and `host-env.json` are written by Sidecar/CLI (hooks read-only); `market-receipts.json`, `market-cache/`, `backups/cards/`, and `updates/` are written and read strictly by Sidecar/CLI (hooks never read); `runtime/<convId>.json` is written by that conversation's hooks (Sidecar/CLI read-only). Signal hooks from the UI via monotonic tokens/timestamps in `bindings.json` (e.g., `reanchorToken`, `reflectionAckAt`). Never delete or mutate user data under `~/.gemini/config/agy-soul/` during install, update, or uninstall.
- **KV-Cache & hook hot path**: Exclude volatile values (timestamps, turn counters) from the config fingerprint `hash`. In steady state on same-turn tool loops (`invocationNum > 0`), emit `{}` with zero disk writes. Hooks should stay Fail-Open (`try/catch` → `{}` + exit `0`), fast (`< 35ms` PreInvocation / `< 20ms` Stop), and keep `stdout` strictly reserved for the protocol JSON payload.
- **Cross-platform parity (Linux / macOS / Windows)**: Normalize and compare workspace paths through `core/paths.mjs` (`normalizeWorkspacePath`, `isSameWorkspacePath`, `findWorkspaceBindingEntry`) and avoid hardcoding `/` in path assertions. Use `core/atomic-fs.mjs` for atomic writes and keep installer/updater operations Windows lock-safe (`syncDirectoryLockSafe`, relative `tar` paths with `cwd: workDir`).
- **Trilingual i18n parity (`en` default + `zh-CN` + `ja`)**: English (`en`) is the default UI language with zero CJK/kana leakage; keep the header language popover (`🌐 EN ▾` / `🌐 中文 ▾` / `🌐 日本語 ▾`) synced across Aux Pane, Market filter, and Composer Pill. Update all relevant dictionaries in lockstep (`core/i18n.mjs`, `sidecars/soul_studio/web/app.mjs` `UI_I18N`, `sidecars/soul_studio/host_pill_script.mjs`) as well as `README.md`, `README.zh-CN.md`, and `README.ja.md`.
- **Scoped install & runtime packaging**: Resolve the installed plugin name dynamically (`resolveInstalledPluginName` / `buildSoulStudioBadgeLink`) instead of hardcoding `'agy-soul'` in `sidecar://` links or DOM matchers. Whenever adding a new top-level runtime file or directory, update `RUNTIME_ENTRIES` in `core/updater.mjs` (keep source-only files like `releases.json`, `AGENTS.md`, `docs/`, `test/`, and `promo/` out of `RUNTIME_ENTRIES`).
- Use `POST` for business and mutating Sidecar routes. The SDK skips `X-Sidecar-Token` on `GET`. Import `sidecar_sdk` dynamically and install `installAsyncHostRoutes(app)` and `installEpipeGuard()`. For the optional Composer Pill, use only short-lived loopback CDP connections. Never enable `Runtime.enable` or `Page.enable` or keep a WebSocket open. Fall back to standby if unavailable.
- Preserve dirty drafts through polling and late responses. Keep each draft attached to its original card, user or pair. Check the reviewed revision before replacement. For Market imports, verify the reviewed preview again before writing. Keep card history limited to Markdown and retain the current avatar on restore.
- **Manifest & hygiene**: Keep `hooks.json` at the repo root with relative `./hooks/...` commands (no `${PLUGIN_ROOT}`), `plugin.json` limited to valid fields and `<= 3` `suggestedPrompts`, `skills/soul/SKILL.md` `name: soul`, no personal absolute paths in committed files/docs, and leave `promo/` untouched unless asked.

---

## Verification, PR Review & Release Summary

Before finishing a code change, run the suite, install a pure copy and validate that copy. Expect exit code zero and `"findings": []`.

```bash
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  export AGY_SOUL_BRAIN_DIR="$QA_DIR/brain"
  mkdir -p "$AGY_SOUL_DB_DIR" "$AGY_SOUL_BRAIN_DIR"
  node --test
  node scripts/install.mjs --copy --plugins-dir /tmp/agy-soul-val
  agy plugin validate /tmp/agy-soul-val/agy-soul --strict --json
)
```

The source-root validator can warn about `AGENTS.md`. Keep it here. Moving it to `rules/` would inject contributor instructions into users’ Layer 0 context.

- Isolate filesystem tests with `fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'))`, `AGY_SOUL_DATA_DIR`, `AGY_SOUL_DB_DIR` and `AGY_SOUL_BRAIN_DIR`. Never use a real profile for tests. The [workflow](./docs/WORKFLOW.md) uses a fresh plugins directory for concurrent runs.
- **Align before large changes**: Discuss architectural trade-offs, UX boundaries, or public communications (such as PR reviews) with the maintainer before executing.
- **Commits**: Group changes logically by feature/fix using Conventional Commits (`feat(scope):`, `fix(scope):`, `chore(scope):`, `docs:`). Respect the repository's configured commit/tag signing settings.
- **PR reviews**: Inspect external PRs in an isolated `git worktree`, run `node --test`, and draft constructive, polite feedback for confirmation before posting (for Chinese-speaking contributors, English body + `<details>` Chinese translation works well; prefer **Squash and merge** for messy branch histories).
- For releases, sync `plugin.json`, `CHANGELOG.md`, the three README badges and the source-only `releases.json` highlights. Run the tests, install a pure copy and strictly validate it. Follow the [release workflow](./docs/WORKFLOW.md#prepare-a-release-candidate) to compare the extracted runtime and the installed copy, create an annotated tag at the tested revision, and attach the `.tar.gz` and `.sha256` files for GitHub Releases, AGY Market and in-panel updates.

---

## Reference Docs Index

Read only the guide relevant to your task.

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Current module map, data layout, Single-Writer matrix, Hook state machine, Sidecar/Pill sync, Host compatibility shield, and Updater architecture.
- [Development and releases](./docs/WORKFLOW.md) covers isolated tests, UI preview, review, packaging and the host checklist.
- [v1.0.0 release notes](./docs/releases/v1.0.0.md) contain the public English, Simplified Chinese and Japanese copy.
- [Metadata incident](./docs/BUGFIX_PREINVOCATION_METADATA_PANIC.md) explains the affected hosts and transcript verification.
- [`docs/SPIKE_NOTES.md`](docs/SPIKE_NOTES.md) — Empirical Antigravity `2.36.0` / `2.37.0` host contracts (Locks L1–L11, SQLite schemas, Sidecar preload/CSS tokens, DOM selectors).
- [`docs/PLAN.md`](docs/PLAN.md) — Historical `v0.1.0` design blueprint (archived reference; defer to `docs/ARCHITECTURE.md` and `docs/SPIKE_NOTES.md` for current contracts).
