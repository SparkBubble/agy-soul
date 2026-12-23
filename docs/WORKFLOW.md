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

- Stage related files by path. Inspect `git diff --cached` and run `git diff --cached --check`. Use Conventional Commits and keep the configured commit and tag signing settings. Keep local planning and review records in `docs/archive/local/`. Leave promotional files alone.
- Review external PRs in an isolated Git worktree. Compare the proposed revision with its target before running any contributor command. Run the [verification steps](#verify-a-change). Preserve any needed changes before removing the review worktree.
- Check [storage ownership](./ARCHITECTURE.md#storage-ownership), the empty library, host compatibility, language parity, paths and package contents. Keep chat sending out of Studio.
- Describe the impact, reproduction steps, expected result and evidence. Separate required fixes from suggestions. Get maintainer confirmation before posting. For Chinese-speaking contributors, consider a Chinese translation in `<details>` below the English review. Prefer a squash merge for a noisy history.
- When parallel work is requested, assign modules with their tests. Review shared resolver, storage, CLI and API behavior together.

## Prepare a release candidate

1. Match the version in `plugin.json`, [CHANGELOG.md](../CHANGELOG.md) and [releases.json](../releases.json). Match dates in both release records. Preserve historical versions and add highlights in English, Simplified Chinese and Japanese.
2. Check badges, filenames, install steps, button labels and examples in [English](../README.md), [简体中文](../README.zh-CN.md) and [日本語](../README.ja.md). Update the [skill](../skills/soul/SKILL.md) for CLI changes. Check the [documentation index](README.md) and [architecture](ARCHITECTURE.md) against the tested runtime. Keep private notes and issue drafts out of the GitHub release body.
3. Check `RUNTIME_ENTRIES` in [core/updater.mjs](../core/updater.mjs). Ship the three manuals and `LICENSE`. Exclude `releases.json`, `AGENTS.md`, tests, development files, `docs/` and `promo/`. Keep catalog metadata out of `plugin.json`.
4. Commit the release files. Check `git status --short` and record `git rev-parse HEAD`.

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
| Drafts | Edit an entry, its date or a relationship note. Change the file elsewhere. The draft survives. Reload waits. Replacing text requires reviewing the latest version. |
| Market and UI | Check `en`, `zh-CN` and `ja`, narrow panes, long names and keyboard navigation. Try Follow host with a transparent background, Dark and Light. Check official cards sort first, changed previews, local avatar edits and offline access to cached cards. |
| Update and removal | Check background notifications in the pane and pill. Dismiss one and check the other. Update with a draft open. Save and check reconnection. Uninstall, reinstall and compare test data. |

Run the suite on Node 22.5 with default flags, again with `node --experimental-sqlite --test` and on Node 24 or later. Record the OS, tool versions, passes, failures and skips. The Windows lock test needs Windows. Check live downloads after publication.

Test an upgrade from the preceding stable release with existing cards, presets, pair notes, shared facts and diaries. Include an installation with a marketplace prefix. Check that an update preserves settings and user files.

### Test upgrades from 0.x

| Installed version | Check |
| --- | --- |
| 0.1.0 | Install using the new archive. |
| 0.2.0 | The old updater can lose a marketplace prefix and omit the Chinese and Japanese manuals and license. |
| 0.2.1, 0.2.2, 0.3.0 | The old updater can omit the Japanese manual. |

Compare install names, skill links, badges and test data before and after each upgrade. Validate `agy-soul` separately. AGY CLI 1.5.30 can flag a double hyphen in a marketplace name even before the upgrade.

### Publish after maintainer review

1. Confirm the tested commit, version, date, notes and checksum. If the date changes, update both records and their tests, then rebuild.
2. Create an annotated tag with `git tag -a vX.Y.Z <tested-commit> -m "Release vX.Y.Z"`. Keep signing enabled when configured. Verify the branch and tag point to the tested commit. Push only that branch and tag.
3. Publish the reviewed GitHub Release with `agy-soul-vX.Y.Z.tar.gz` and `agy-soul-vX.Y.Z.tar.gz.sha256`. Download both files again. Verify the checksum, install in isolation and run strict validation.
4. Check the published version and update summary. Confirm issue status before sending approved replies. Earlier commits may have closed issues.
