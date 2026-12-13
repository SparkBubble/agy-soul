# `agy-soul` Development, Review & Release Workflow

This guide covers day-to-day verification, PR review practices, release packaging, and parallel development tips for `agy-soul`.

---

## 1. Local Development & Verification

### Running Tests
```bash
# Run the full zero-dependency test suite
node --test

# Run a single suite while iterating
node --test test/compiler.test.mjs
```

For a minimum-version check, run the suite on Node 22.5 both with its default flags and with `node --experimental-sqlite --test`. The default run covers the fallback without SQLite and skips the SQLite-specific fixtures. Also check the recommended Node 24 or later. The Windows directory-lock test requires Windows.

- **Isolation rule**: Every test that touches the filesystem should isolate state via `fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-...'))`, `AGY_SOUL_DATA_DIR`, and `AGY_SOUL_DB_DIR` (or `opts.dataDir`). Never read or mutate the developer's real `~/.gemini/config/agy-soul/` or `~/.gemini/antigravity/` directories.
- **Cross-platform assertions**: Construct expected file paths with `path.join(...)` rather than hardcoded `'/'` separators so tests pass cleanly on Windows as well as Linux/macOS.
- **Trilingual i18n parity (`en` / `zh-CN` / `ja`)**: When adding or editing UI strings, update all three languages in lockstep across `core/i18n.mjs`, `sidecars/soul_studio/web/app.mjs` (`UI_I18N`), and `sidecars/soul_studio/host_pill_script.mjs`, and verify `test/i18n.test.mjs`, `test/studio-api.test.mjs`, `test/pill-bridge.test.mjs`, and `test/compiler.test.mjs` pass (they assert trilingual key parity and zero CJK/kana leakage in default `en` mode).

### Strict Plugin Validation
Validate the pure-copy runtime bundle (which matches what users install via `scripts/install.mjs`, AGY Market, or GitHub Releases):
```bash
TMP=$(mktemp -d)
node scripts/install.mjs --copy --plugins-dir "$TMP"
agy plugin validate "$TMP/agy-soul" --strict --json
rm -rf "$TMP"
```
Expect exit code `0` and `"findings": []`.

Validate the release archive under its original name, `agy-soul`. For a separate scoped upgrade test, compare the installed name, badge URL and skill links before and after the update. AGY CLI 1.5.30 flags a local name with a double hyphen, such as `sparkbubble--agy-soul`, in strict mode even before an upgrade. Preserve the local name for the host. The v0.2.0 updater drops the prefix, so use the original marketplace for that upgrade.

> **Note on validating `.` directly**: Running `agy plugin validate . --strict --json` on the source repository root emits one expected warning about root `AGENTS.md` (`plugins load rules only from rules/`). Keep `AGENTS.md` at the repository root—never move it into `rules/`, which would inject contributor rules into end users' Layer 0 context.

Other common causes of strict warnings:
- Unknown top-level keys or `> 3` `suggestedPrompts` in `plugin.json`.
- Missing `version` or `logo` in `plugin.json`.
- Using `${PLUGIN_ROOT}` or `$PLUGIN_ROOT` in `hooks.json` (use relative `./hooks/...` instead) or placing `hooks.json` inside `hooks/`.
- `skills/soul/SKILL.md` frontmatter `name` not matching the folder name `soul`.

### Standalone UI Dev Mode
You can run Soul Studio outside Antigravity using its built-in fallback HTTP server and `/preload.js` dev shim:
```bash
AGY_SOUL_DATA_DIR=/tmp/agy-soul-dev node sidecars/soul_studio/main.mjs --dev
```

### Local Pure-Copy Install & Hot Reload
```bash
# Install runtime files to ~/.gemini/config/plugins/agy-soul
node scripts/install.mjs

# Inspect install state and user data summary
node scripts/install.mjs --status

# Validate the installed copy
agy plugin validate ~/.gemini/config/plugins/agy-soul --strict --json
```
To hot-reload the Sidecar UI/server in Antigravity without restarting the app, toggle `agy-soul` off and on once in **Plugins Manager** (`customization://agy-soul`). Hooks pick up updated files automatically on the next turn.

---

## 2. Git & Commit Conventions

- **Logical atomic commits**: Split unrelated changes into clear, focused commits using Conventional Commits (`feat(scope):`, `fix(scope):`, `chore(scope):`, `docs:`, `refactor(scope):`, `test(scope):`).
- **Clean history**: Avoid leaving untracked temporary files, personal absolute home paths, or accidental edits under `promo/`.
- **Signing**: Respect the local Git configuration for commit and tag signing; use annotated tags (`git tag -a`) for releases so tags are signed when `tag.gpgsign` is enabled.

---

## 3. Reviewing External Pull Requests

When reviewing a PR from a contributor:

1. **Inspect in an isolated `git worktree`** so the main working tree stays untouched:
   ```bash
   git fetch origin pull/<PR_NUM>/head:pr-<PR_NUM>
   git worktree add /tmp/agy-soul-pr-<PR_NUM> pr-<PR_NUM>
   cd /tmp/agy-soul-pr-<PR_NUM> && node --test
   # Validate staged runtime bundle (expect findings: [])
   TMP=$(mktemp -d) && node scripts/install.mjs --copy --plugins-dir "$TMP" && agy plugin validate "$TMP/agy-soul" --strict --json && rm -rf "$TMP"
   ```
   Clean up the worktree and temporary branch after review (`git worktree remove ... && git branch -D pr-<PR_NUM>`).
2. **Review checklist**:
   - Fits project philosophy (zero npm dependencies, zero build step, Single-Writer isolation, Sidecar decoupled from chat orchestration, zero-seed onboarding & neutral defaults).
   - Preserves KV-cache / Lock L1 (no steady-state writes on `invocationNum > 0`) and Fail-Open hook behavior.
   - Cross-platform safe (Windows paths, lock-safe file ops, no hardcoded `/` path assertions).
   - Trilingual `en` / `zh-CN` / `ja` i18n parity across all dictionaries/READMEs, and `RUNTIME_ENTRIES` updated if new top-level runtime files were added (keeping source-only files like `releases.json` out of `RUNTIME_ENTRIES`).
   - No leaked personal local paths in code or docs.
3. **Constructive review communication**:
   - Draft the review and confirm with the maintainer before posting to GitHub.
   - Start with genuine appreciation for the contribution, clearly distinguish architectural preferences from concrete bugs, and use a non-blocking `COMMENT` review unless changes are strictly required.
   - If the contributor communicates in Chinese, consider posting the review in English with a collapsible `<details>` Chinese translation for clarity and international readability.
4. **Merging**: Prefer **Squash and merge** when a PR branch contains noisy intermediate or merge commits so `main` stays linear and readable.

---

## 4. Release & AGY Market Packaging Checklist

Releases are consumed both directly from GitHub Releases (including Soul Studio's built-in auto-updater) and via **AGY Market** (Track 1 verified catalog).

1. **Pre-release sync**:
   - Bump `version` in `plugin.json` (SemVer `X.Y.Z`).
   - Add the new version section to `CHANGELOG.md` (Keep a Changelog format).
   - Prepend the new release entry with concise trilingual highlights (`en`, `zh-CN`, `ja`) to root `releases.json` (keep `releases.json` source-only and **excluded** from `RUNTIME_ENTRIES` so strict plugin validation stays clean; the updater reads it remotely via `jsDelivr` / `GitHub Raw`).
   - Update version badges and any changed user-facing instructions across all three READMEs (`README.md`, `README.zh-CN.md`, and `README.ja.md`).
   - Confirm `RUNTIME_ENTRIES` in `core/updater.mjs` includes all intended runtime files/directories (including `README.ja.md`, and excluding `releases.json`, `AGENTS.md`, `docs/`, `test/`, `promo/`).
2. **Quality gate**:
   ```bash
   node --test
   TMP=$(mktemp -d) && node scripts/install.mjs --copy --plugins-dir "$TMP" && agy plugin validate "$TMP/agy-soul" --strict --json && rm -rf "$TMP"
   node scripts/install.mjs --status
   ```
3. **Tag & push**:
   ```bash
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin main --follow-tags
   ```
4. **Build a clean `.tar.gz` release archive** containing only `RUNTIME_ENTRIES` under a single top-level directory `agy-soul-vX.Y.Z/` (no `.git/`, `test/`, `docs/`, `promo/`, or `AGENTS.md`), generate its `.sha256` if desired, and verify extraction before uploading:
   ```bash
   # Verify archive entries contain no absolute paths, symlinks, or dev files
   tar -tzf agy-soul-vX.Y.Z.tar.gz
   ```
5. **Publish GitHub Release** with concise release notes and attach `agy-soul-vX.Y.Z.tar.gz` (this enables fast, clean downloads for both AGY Market and `core/updater.mjs`).
6. **AGY Market catalog**: Keep catalog category metadata in the `agy-market-catalog` submission PR YAML rather than adding `agy-market.json` to this repository.

---

## 5. Parallel / Swarm Development Tips

When splitting larger work across parallel agents, partition by clear file ownership to prevent merge conflicts:

- **Core engine**: `core/*.mjs` + matching `test/{yaml-md,store,resolver,temporal,compiler,delivery,memory,market,updater,i18n}.test.mjs`
- **Hooks**: `hooks/*.mjs` + `hooks.json` + `test/{inject,reflect-signal}.test.mjs`
- **Soul Studio & Pill**: `sidecars/soul_studio/**` + `test/{studio-api,pill-bridge}.test.mjs`
- **Packaging, CLIs, Skill & Docs**: `plugin.json`, `releases.json`, `scripts/*.mjs`, `test/{card-cli,memory-cli}.test.mjs`, `skills/soul/SKILL.md`, `README*.md`, `CHANGELOG.md`, `docs/*.md`, `AGENTS.md`
- **Verification**: Read-only audit + full `node --test` + pure-copy bundle `agy plugin validate ... --strict --json` + trilingual (`en` / `zh-CN` / `ja`) i18n parity check across `core/i18n.mjs`, `web/app.mjs`, and `host_pill_script.mjs`.
