# Developing and releasing Soul Studio

Use Node.js 22.5 or later, the `agy` CLI and Git. The examples below use Bash. The plugin has no npm dependencies and no build step. Run commands from the repository root. See [Architecture](./ARCHITECTURE.md) for runtime behavior and [AGENTS.md](../AGENTS.md) for project conventions.

## Verify a change

The following block runs the full suite and validates a clean copy with an isolated data directory, host database directory and transcript directory. Expect exit code zero and `"findings": []`.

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

During iteration, substitute a focused command for `node --test` inside the block. Run the complete block again before committing code.

| Change | Focused tests | Check manually |
| --- | --- | --- |
| Cards, pairs, memory | `node --test test/store.test.mjs test/pair-isolation.test.mjs test/memory.test.mjs` | Recover a card, keep the current avatar and check both owners of an ambiguous old key. |
| CLI, skill, examples | `node --test test/card-cli.test.mjs test/memory-cli.test.mjs test/documentation.test.mjs` | Read the actual ID after saving. Resolve the conversation before journaling. |
| Hooks, compaction, delivery | `node --test test/inject.test.mjs test/reflect-signal.test.mjs test/delivery.test.mjs test/compiler.test.mjs` | Distinguish pending, emitted and verified states. Unchanged tool loops must produce `{}` with no writes. |
| Pane, pill, languages | `node --test test/studio-api.test.mjs test/pill-bridge.test.mjs test/i18n.test.mjs` | Check a narrow pane, focus, draft conflicts and three languages. |
| Market and updates | `node --test test/market.test.mjs test/updater.test.mjs` | Preview, change the source, retry adoption and preserve local edits. Exercise upgrades with synthetic data. |

**Test isolation.** Give each filesystem fixture its own `fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'))` directory. Pass `dataDir` or an isolated environment into all helpers and child processes. Set `AGY_SOUL_DATA_DIR`, `AGY_SOUL_DB_DIR` and `AGY_SOUL_BRAIN_DIR`. Use `path.join` for native file assertions. Use synthetic cards and conversations in screenshots, logs and reports.

**Validation target.** The source root contains contributor instructions. `agy plugin validate . --strict --json` can warn about `AGENTS.md` there. Keep it at the root and validate the installed runtime. Moving it into `rules/` would load developer instructions into users’ Layer 0 context.

**Common validation errors.** Check the manifest version, logo, supported fields and limit of three suggested prompts. Register hooks in the root `hooks.json` with relative `./hooks/...` commands. The skill frontmatter name must equal the folder name `soul`.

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

Open the printed loopback URL. Stop with Ctrl+C. This uses the development preload and a standalone HTTP server. Check the host menus, hooks and optional composer pill inside Antigravity separately.

For an intentional local install, first inspect `node scripts/install.mjs --status` and the install name. A standard copy can be updated with `node scripts/install.mjs --copy`. Save drafts before closing the pane. A recent installed sidecar watches runtime files and reconnects after changes settle. A Git checkout skips that watcher. If the previous UI persists, toggle the plugin in **Plugins Manager**. For a prefixed install, follow the [marketplace guidance](../README.md#upgrade).

## Review and commit

- Group changes by behavior using Conventional Commits such as `fix(journal): preserve dates while filtering`. Stage explicit paths, inspect `git diff --cached` and run `git diff --cached --check`. Respect local commit and tag signing settings. Leave unrelated drafts and promotional materials alone.
- For an external PR, fetch the proposed revision, review it in an isolated Git worktree and compare against the target branch. Inspect the diff before running contributor commands. Use the isolated verification block. Remove the review worktree once finished and preserve any changes still needed.
- Check the [storage ownership table](./ARCHITECTURE.md#storage-ownership), empty-library behavior, native hook fallbacks, trilingual labels, cross-platform paths and the runtime allowlist. Keep chat orchestration out of the pane.
- Explain user impact, reproduction steps, expected behavior and evidence. Separate required fixes from optional suggestions. Draft feedback for maintainer review before posting. English with a collapsible Chinese translation works well for Chinese-speaking contributors. Prefer a squash merge for noisy history.
- When independent implementation work is requested, give one owner each to core and storage, hooks, Studio and the pill, or packaging and docs. Include matching tests in each area. Recheck the shared resolver, store, CLI and API contracts together.

## Prepare a release candidate

1. Set `plugin.json` to the target version. Match the date and version in [CHANGELOG.md](../CHANGELOG.md) and [releases.json](../releases.json). Include concise English, Simplified Chinese and Japanese highlights. Keep historical entries intact.
2. Check release badges, filenames, installation advice, button names and examples across [English](../README.md), [简体中文](../README.zh-CN.md) and [日本語](../README.ja.md). Update the [skill](../skills/soul/SKILL.md) when a CLI changes. Keep the [public release copy](./releases/v1.0.0.md) separate from private checklists and issue replies.
3. Confirm `RUNTIME_ENTRIES` in [core/updater.mjs](../core/updater.mjs). It includes all three manuals and `LICENSE`. Keep `releases.json`, `AGENTS.md`, tests, docs, development files and `promo/` outside the runtime. Avoid adding marketplace catalog metadata to `plugin.json`.
4. Commit and review the intended files. Record `git rev-parse HEAD` and `git status --short`. The next block uses exactly that commit. Uncommitted edits and untracked files stay outside the package.

### Build and verify locally

This block creates a temporary source tree, tests it, builds the runtime archive directly from the same Git revision and compares every extracted file to a clean installation. It prints the output directory and the two asset names. It does not tag or push anything.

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

Review `contents.txt` for one `agy-soul-vX.Y.Z/` root, relative paths only and the expected top-level entries. Run the checksum command from [the installation guide](../README.md#install) in the printed directory. Upload only the two files named at the end. Rebuild if the revision changes.

### Check the candidate in the host

| Test | Expected result |
| --- | --- |
| Fresh profile and first message | The library is empty. Choose a card in a blank chat, visit an older chat, return and send the first message. Only the intended new conversation receives the choice. |
| Stage and delivery | The preview follows the current chat. Its status progresses from pending to verified if the transcript is available. Pause and re-anchor affect the next message. |
| Card history and sharing | Edit from another window, keep both versions, then restore an older text. The current avatar survives. Both card kinds export Markdown. Only a character offers a submission template. |
| Pair ownership | Write an entry from chat and check it in Journal. Switch characters with the same user. Shared facts remain available, impressions and diary entries stay with each pair. |
| Concurrent changes | Edit an entry, its date or a relationship note. Change the saved text elsewhere. Check that reload waits, the original draft survives, and replacement requires reviewing the new text. |
| Market and languages | Test `en`, `zh-CN` and `ja`, a narrow pane, long names, both themes and keyboard navigation. Check a changed remote preview, local avatar changes and previously cached content while offline. |
| Update and removal | Check the banner and pill when available. Dismiss the version on one surface. Install with drafts open in a disposable profile. After saving, verify reconnect. Uninstall and reinstall that copy and compare the fixture data. |

Repeat the suite on Node 22.5 with default flags and with `node --experimental-sqlite --test` to cover both SQLite paths. Include a run on Node 24 or later. Record passed, failed and skipped tests separately with the operating system and tool versions. The Windows directory-lock case runs on Windows. A standalone pane and simulated release service cover useful paths, while real host behavior and live downloads need separate checks.

For 0.x migrations, use a disposable copy and synthetic data. The v0.1.0 path uses the new installer. The v0.2.0 updater can lose a marketplace prefix and omit Chinese and Japanese guides and the license. v0.2.1, v0.2.2 and v0.3.0 can omit the Japanese guide. Verify names, skill links, badges and preserved files. AGY CLI 1.5.30 can flag a double-hyphen marketplace name even before upgrading. Check the canonical package as `agy-soul` and compare the prefixed copy before and after separately.

### Publish after maintainer review

1. Confirm the tested commit, version, date, release text and checksums. If the date changes, update both release records and their tests, then rebuild. Keep temporary reports and private drafts local.
2. Create an annotated tag at the tested commit, for example `git tag -a vX.Y.Z <tested-commit> -m "Release vX.Y.Z"`. Respect configured signing. Confirm the tag and the intended branch both point to the reviewed revision before pushing only the intended branch and tag.
3. Use the reviewed notes for GitHub Releases. Attach `agy-soul-vX.Y.Z.tar.gz` and `agy-soul-vX.Y.Z.tar.gz.sha256`. Download the public assets, verify the digest and perform an isolated copy install and strict validation.
4. Verify the public version and summary source. Keep AGY Market category metadata in the catalog submission. Check issue state before posting approved replies. A closing reference in an earlier commit may have changed the issue already.
