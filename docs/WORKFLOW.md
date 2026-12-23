# Development and releases

Run commands from the repository root in Bash. Use Git, Node.js 22.5 or later and the `agy` CLI. No dependency installation or build is needed.

[Documentation index](README.md) · [Project conventions](../AGENTS.md) · [Architecture](ARCHITECTURE.md) · [Release checklist](#prepare-a-release-candidate)

## Verify a change

Run the full suite with temporary data. Validate the installed copy. Expect exit code 0 and `"findings": []`.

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

For a focused run, replace `node --test` in the block with `node --test test/<file>.test.mjs`. Run the full block before committing code.

| Area | Test files in `test/` | Manual check |
| --- | --- | --- |
| Cards and memory | `store.test.mjs`, `pair-isolation.test.mjs`, `memory.test.mjs` | Restore text without changing the avatar. Check both pairs with an ambiguous old name. |
| Foreground memory | `memory-archive.test.mjs`, `memory-state.test.mjs`, `memory-migration.test.mjs`, `memory-studio.test.mjs`, `memory-access.test.mjs`, `cli-prefixes.test.mjs` | Verify stale targets, isolated histories, deletion, repeat migration, corrections and evidence. Check the [acceptance scenarios](PLAN_V1.1.0.md#跨新会话的体验验收). |
| CLI and examples | `card-cli.test.mjs`, `memory-cli.test.mjs`, `documentation.test.mjs` | Check the saved card ID. Resolve the chat before writing a journal entry. |
| Hooks | `inject.test.mjs`, `reflect-signal.test.mjs`, `delivery.test.mjs`, `compiler.test.mjs` | Check delivery and compaction. Unchanged tool calls in the same turn return `{}` without writes. |
| UI | `studio-api.test.mjs`, `pill-bridge.test.mjs`, `i18n.test.mjs` | Check narrow panes, keyboard focus, draft conflicts and all three languages. |
| Market and updates | `market.test.mjs`, `updater.test.mjs` | Change the source after preview. Check adoption, local edits and upgrades with test data. |

Give each filesystem test its own `fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'))` directory. Pass the isolated paths to helpers and child processes. Use `path.join` in assertions. Keep personal data out of fixtures, logs and screenshots.

The source root can trigger a warning about `AGENTS.md`. Keep it there. Moving it into `rules/` would load contributor instructions into user conversations. If the **installed copy** fails validation, check these files.

- Check the version, logo and allowed fields in `plugin.json`. Use at most three suggested prompts.
- Keep `hooks.json` at the root with relative `./hooks/...` commands.
- Set `name: soul` in `skills/soul/SKILL.md`.

## Run the pane locally

```bash
(
  set -e
  PREVIEW=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$PREVIEW/data" AGY_SOUL_DB_DIR="$PREVIEW/db"
  export AGY_SOUL_BRAIN_DIR="$PREVIEW/brain"
  mkdir -p "$AGY_SOUL_DB_DIR" "$AGY_SOUL_BRAIN_DIR"
  node sidecars/soul_studio/main.mjs --dev --port 4731
)
```

Open the printed loopback URL. Stop with Ctrl+C. This preview uses a development preload. Test menus, hooks and the optional pill in Antigravity.

For a local installation, check `node scripts/install.mjs --status` first. Use `--copy` for a standard install or follow the [marketplace instructions](../README.md#upgrade) for a prefixed name. Save drafts before closing. Installed copies watch runtime changes. Git checkouts skip this watcher. If an older pane stays open, toggle the plugin in **Plugins Manager**.

## Review and commit

- Keep local maintainer changes on a linear `main`. Group related fixes, fold in experiments and rebase unpublished work on the current remote tip. Push only when requested.
- Stage related files by path. Inspect `git diff --cached` and run `git diff --cached --check`. Use Conventional Commits and keep the configured commit and tag signing settings. Keep local planning and review records in `docs/archive/local/`. Leave promotional files alone.
- Review external PRs in an isolated Git worktree. Compare the proposed revision with its target before running any contributor command. Run the [verification steps](#verify-a-change). Preserve any needed changes before removing the review worktree.
- Check [storage ownership](./ARCHITECTURE.md#storage-ownership), the empty library, host compatibility, language parity, paths and package contents. Keep chat sending out of Studio.
- Describe the impact, reproduction steps, expected result and evidence. Separate required fixes from suggestions. Get maintainer confirmation before posting. For Chinese-speaking contributors, consider a Chinese translation in `<details>` below the English review. Prefer a squash merge for a noisy history.
- When parallel work is requested, assign modules with their tests. Review shared resolver, storage, CLI and API behavior together.

## Prepare a release candidate

1. Match the version in `plugin.json`, [CHANGELOG.md](../CHANGELOG.md) and [releases.json](../releases.json). Match dates in both release records. Keep all past stable versions. Keep only the current RC for its release line in candidate metadata. Replace that entry with one cumulative release entry before advancing the default branch to stable. Older installed updaters may include every intermediate RC in the summary. Add highlights in English, Simplified Chinese and Japanese.
2. Check badges, filenames, install steps, button labels and examples in [English](../README.md), [简体中文](../README.zh-CN.md) and [日本語](../README.ja.md). Update the [skill](../skills/soul/SKILL.md) for CLI changes. Check the [documentation index](README.md) and [architecture](ARCHITECTURE.md) against the tested runtime. Keep private notes and issue drafts out of the GitHub release body.
3. Check `RUNTIME_ENTRIES` in [core/updater.mjs](../core/updater.mjs). Ship the three manuals and `LICENSE`. Exclude `releases.json`, `AGENTS.md`, tests, development files, `docs/` and `promo/`. Keep catalog metadata out of `plugin.json`.
4. Commit the release files. Check `git status --short` and record `git rev-parse HEAD`.

### Release writing style

Use the [stable example](releases/v1.1.0.md) or [RC example](releases/v1.1.0-rc.1.md) for both the GitHub body and the in-panel summary. Write for existing users in a concise, neutral tone. State what changed, which problem each fix resolves and what the user needs to do when upgrading. Omit marketing claims, conversational filler, emoticons, exaggerated apologies and decorative punctuation.

- Start the GitHub body with `## Soul Studio vX.Y.Z · Short title`. Follow it with **新功能**, **修复** and, when needed, **从 X.Y.x 升级**. Omit empty sections. Provide English and Japanese in separate expandable sections. Skip the README links, install guide and asset list. Keep installation steps in the manuals. For an opt-in RC, mention manual downloads and later updates briefly. Link the manuals to that tag and pin source installs to the same revision. Double hyphens in the version portion of static Shields badge URLs.
- Use one concrete change or symptom per bullet. For a breaking change, include a brief apology for the disruption in both the release and the in-panel summary. State which data is preserved, which feature starts empty and how to restore access. Use the actual UI labels or a short request the user can send in chat.
- Write the same message for `releases.json` in all three languages. Use up to five plain-text bullets with no headings or Markdown. A multi-version summary shows up to four bullets and reserves the first two for the latest version. The pill previews two. Put the main feature first and any essential upgrade action second. Fill the remaining slots with fixes. Check both a one-version and a multi-version update.
- Check any changed default, permission and migration path against the candidate. Keep the changelog technical and complete. Keep the public text a draft until maintainer acceptance.

### Interface writing style

- Use short, neutral labels for settings, prompts, empty states and operation results in all three languages. Put units next to the field and describe the effect under it only if needed. A setting label should name the value. For example, use “首次跟进延迟（小时）” and “同一事项跟进间隔（天）”.
- Describe what happened and the next useful action. For example, “记忆命令未能访问 Soul Studio 数据。” Avoid assuming an unverified cause or promising a result.
- Keep character voice in dialogue and diary content. Studio and release text use product language. Match the same terms in the panel, pill, manuals and permission hints.

### Build and verify locally

The block below tests the committed source, packages that same revision and compares the archive with two clean installs. It leaves local edits and untracked files out of the archive. It creates no tags or remote changes.

```bash
(
  set -euo pipefail
  REV=$(git rev-parse --verify HEAD)
  OUT=$(mktemp -d)
  mkdir -p "$OUT/source" "$OUT/extracted" "$OUT/db" "$OUT/brain"
  export AGY_SOUL_DATA_DIR="$OUT/data" AGY_SOUL_DB_DIR="$OUT/db"
  export AGY_SOUL_BRAIN_DIR="$OUT/brain"
  git archive --format=tar "$REV" | tar -xf - -C "$OUT/source"
  (
    cd "$OUT/source"
    node --test
    node scripts/install.mjs --copy --plugins-dir "$OUT/plugins"
    agy plugin validate "$OUT/plugins/agy-soul" --strict --json
  )

  VERSION=$(cd "$OUT/source" && node -p "require('./plugin.json').version")
  DIST="agy-soul-v$VERSION"
  ASSET="$DIST.tar.gz"
  (
    cd "$OUT/source"
    node --input-type=module <<'NODE'
import { RUNTIME_ENTRIES } from './core/updater.mjs'
import { readdirSync } from 'node:fs'
import { deepStrictEqual } from 'node:assert/strict'
deepStrictEqual(readdirSync('../plugins/agy-soul').sort(), [...RUNTIME_ENTRIES].sort())
console.log(RUNTIME_ENTRIES.join('\n'))
NODE
  ) > "$OUT/runtime-list.txt"
  FILES=()
  while IFS= read -r ENTRY; do FILES+=("$ENTRY"); done < "$OUT/runtime-list.txt"
  test "${#FILES[@]}" -gt 0
  git archive --format=tar.gz --prefix="$DIST/" --output="$OUT/$ASSET" "$REV" -- "${FILES[@]}"

  cd "$OUT"
  tar -tzf "$ASSET" > contents.txt
  tar -xzf "$ASSET" -C extracted
  test -z "$(find extracted -type l -print -quit)"
  diff -qr plugins/agy-soul "extracted/$DIST"
  node "extracted/$DIST/scripts/install.mjs" --copy --plugins-dir "$OUT/reinstalled"
  diff -qr plugins/agy-soul reinstalled/agy-soul
  agy plugin validate "$OUT/reinstalled/agy-soul" --strict --json
  node --input-type=module - "$ASSET" <<'NODE'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const file = process.argv[2]
const digest = createHash('sha256').update(readFileSync(file)).digest('hex')
writeFileSync(file + '.sha256', digest + '  ' + file + '\n')
console.log(digest)
NODE
  printf 'Commit %s\nAssets in %s\n%s\n%s.sha256\n' "$REV" "$OUT" "$ASSET" "$ASSET"
)
```

Check `contents.txt` for a single `agy-soul-vX.Y.Z/` root and relative paths. In the printed directory, [verify the checksum](../README.md#install). Rebuild if the commit changes.

### Check the candidate in the host

Use a disposable profile and synthetic cards.

| Test | Expected result |
| --- | --- |
| First message | A new library is empty. Try Stage and the pill separately. Select a card in a blank chat, visit an old chat and return. Confirm the first message receives the full prompt in the new chat only. Check the transcript independently of the UI and confirm no duplicate prompt on an unchanged second turn. |
| Delivery | The preview follows the active chat. Verify the inline badge and native fallback on the appropriate builds. Check delivery separately. Pause and re-anchor apply on the next message. |
| Card history | Edit in two windows, keep both versions and restore earlier text. The current avatar stays. Both card types export Markdown. Only characters offer a submission template. |
| Memory | Write from chat and check Journal. Browsing another pair leaves Stage unchanged. Switch characters with the same user. Facts follow the user. Impressions and diaries stay with the pair. Check that relationship notes remain when memory is disabled. |
| Foreground tools | With only a character, talk about a future event without asking to remember it. Reopen the chat, switch to an urgent task, then start a relaxed chat. Review actual replies, diary voice, calls, prompts and latency separately. |
| Blank chat and scratch folders | Start without an open folder in chat A. From a blank composer, preselect a card and send the first message. Check B receives that card immediately, returning to the blank view clears the preselection, and A retains its own binding. Repeat using the pill alone and with a project literally named `scratch`. |
| Command approval | Test the two standalone script checks separately. In an isolated desktop profile verify saved prefixes for neither, one and both scripts, then remove one. Check the first real call in a fresh chat, the preview and revocation in a live chat on Linux, macOS and Windows. Verify Turbo, a hidden directory, explanation and consent before a host request, the displayed prefix, one-time approval, refusal, a user asking about repeat prompts after a successful check, later operations, fresh chats, restart and a changed install path. Verify exact-match hosts still prompt as needed. Never grant Node alone or change host policy. A read cannot clear a write warning. |
| Independent copies | Check actual log shapes, late flushes, a closed pane, host deletion after archiving, a disabled archive, per-chat pause, switching projects, deletion of evidence and a blocked secret. Check only disposable profiles. |
| Migration | Start with 1.0.x shared notes, impressions and a pinned diary. Verify a blank new library. Dismissing or copying the request leaves it blank. Ask for migration in chat. Repeat after a correction and after deletion. Downgrade and re-upgrade. Compare the old files byte for byte. |
| Drafts | Edit an entry, its date or a relationship note. Change the file elsewhere. The draft survives. Reload waits. Replacing text requires reviewing the latest version. |
| Market and UI | Check `en`, `zh-CN` and `ja`, narrow panes, long names and keyboard navigation. Try Follow host with a transparent background, Dark and Light. Check official cards sort first, changed previews, local avatar edits and offline access to cached cards. |
| Update and removal | Check background notifications in the pane and pill. Dismiss one and check the other. Update with a draft open. Save and check reconnection. Uninstall, reinstall and compare test data. |

Keep candidate archives and checksums outside version control. Present the GitHub page, changelog, in-panel text and tested build for maintainer approval before pushing, tagging or publishing.

Run the suite on Node 22.5 with default flags, again with `node --experimental-sqlite --test` and on Node 24 or later. Record the OS, tool versions, passes, failures and skips. The Windows lock test needs Windows. Check live downloads after publication.

Test an upgrade from the preceding stable release with existing cards, presets, pair notes, shared facts and diaries. Include an installation with a marketplace prefix. Check that an update preserves settings and user files.

Check installer ownership separately from the plugin name. Use the [marketplace channel comparison](AUDIT_V1.1.0_RC3.md#两条更新路径) and a temporary installation with a synthetic `.agy-market-receipt.json`. Compare managed files, version, digest and removal behavior. A marketplace plugin can have an unprefixed name. Direct users of an existing marketplace copy back to the same marketplace.

Run `node docs/benchmarks/memory-continuity.mjs` on both the tested candidate and any proposed correction. Review the reported cases even when the script exits successfully. The selection experiment does not change the runtime. Record [actual replies and diary behavior](PLAN_V1.1.0.md#跨新会话的体验验收) separately.

### Test upgrades from 0.x

| Installed version | Check |
| --- | --- |
| 0.1.0 | Install using the new archive. |
| 0.2.0 | The old updater can lose a marketplace prefix and omit the Chinese and Japanese manuals and license. |
| 0.2.1, 0.2.2, 0.3.0 | The old updater can omit the Japanese manual. |

Compare install names, skill links, badges and test data before and after each upgrade. Validate `agy-soul` separately. AGY CLI 1.5.30 can flag a double hyphen in a marketplace name even before the upgrade.

### Publish after maintainer review

1. Confirm the tested commit, version, date, notes and checksum. If the date changes, update both records and their tests, then rebuild.
2. Create an annotated tag with `git tag -a vX.Y.Z <tested-commit> -m "Release vX.Y.Z"`. Keep signing enabled when configured. Verify the tag points to the tested commit on the local main line.
   - For an opt-in test such as `v1.1.0-rc.1`, review the history reachable from the tag. Push only that tag. Leave remote `main` on the stable version. Mark the GitHub release **Pre-release** and keep the stable release as **Latest**. Older clients and source installs can read the default branch directly.
   - For a stable release, check that the public release summaries contain no RC entries. Fast-forward `main` and push the tested stable tag. Keep one linear history.
3. Publish the reviewed GitHub Release with `agy-soul-vX.Y.Z.tar.gz` and `agy-soul-vX.Y.Z.tar.gz.sha256`. Download both files again. Verify the checksum, install in isolation and run strict validation.
4. Check the published version and update summary. For a preview, verify that GitHub Latest, ordinary plugin update checks and the AGY Market catalog still offer the stable version. Test the stable upgrade from an RC as well as from the previous stable release. Confirm issue status before sending approved replies. Earlier commits may have closed issues.
