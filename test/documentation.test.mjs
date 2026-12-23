import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { compileFullPromptDetailed } from '../core/compiler.mjs';
import { SUBMIT_GUIDE_URL } from '../core/market.mjs';
import { buildMemorySnapshot, listJournalEntries } from '../core/memory.mjs';
import { resolveEffectiveConfig } from '../core/resolver.mjs';
import { parseYamlMd } from '../core/yaml-md.mjs';

test('all manuals and both Studio submission links open the card contribution guide', () => {
  const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const guide = 'https://github.com/SparkBubble/agy-soul-cards/blob/main/CONTRIBUTING.md';
  assert.equal(SUBMIT_GUIDE_URL, guide);
  for (const file of ['README.md', 'README.zh-CN.md', 'README.ja.md']) {
    assert.ok(read(file).includes('](' + guide + ')'), file);
  }
  const links = read('sidecars/soul_studio/web/index.html').match(/<a\b[^>]*>/g);
  for (const id of ['link-market-community', 'link-share-submit-guide']) {
    const link = links.find(tag => tag.includes('id="' + id + '"'));
    assert.equal(link?.match(/\bhref="([^"]+)"/)?.[1], guide, id);
  }
});

for (const [lang, file] of [['en', 'README.md'], ['zh-CN', 'README.zh-CN.md'], ['ja', 'README.ja.md']]) {
  test(file + ' examples work together as a character, user, relationship and journal', t => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-manual-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const env = {
      AGY_SOUL_DATA_DIR: path.join(tmp, 'data'),
      AGY_SOUL_DB_DIR: path.join(tmp, 'db'),
      AGY_SOUL_BRAIN_DIR: path.join(tmp, 'brain'),
    };
    const opts = { env, dataDir: env.AGY_SOUL_DATA_DIR };
    const manual = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    // Read only the four example paths. Never execute commands from Markdown.
    const examples = new Map();
    const pattern = /^`((?:characters|users|pairs|memory-v2\/pairs)\/[a-z0-9_@/-]+\.md)`\n\n```markdown\n([\s\S]+?)^```$/gm;
    for (const [, relative, source] of manual.matchAll(pattern)) {
      const dest = path.join(opts.dataDir, relative);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, source);
      examples.set(relative, source);
    }
    const cardId = (kind) => {
      const sample = [...examples].find(([name]) => name.startsWith(kind + 's/'));
      assert.ok(sample, 'Missing ' + kind + ' example');
      const { meta } = parseYamlMd(sample[1]);
      assert.equal(meta.kind, kind);
      assert.equal(meta.id, path.basename(sample[0], '.md'));
      return meta.id;
    };
    const characterId = cardId('character');
    const userId = cardId('user');
    const settings = { language: lang };
    const bindings = { global: { characterId, userId } };
    const resolved = resolveEffectiveConfig({ bindings, opts, settings });
    assert.ok(resolved.active && resolved.pair?.body.trim());
    const pair = parseYamlMd(resolved.pair.rawMarkdown).meta;
    assert.equal(pair.characterId, characterId);
    assert.equal(pair.userId, userId);
    assert.match(resolved.character.body, /^---$/m);
    const [entry] = listJournalEntries(characterId, userId, opts);
    assert.ok(entry?.pinned && entry.content.trim());
    const snapshot = buildMemorySnapshot({ resolved, settings, opts });
    assert.ok(snapshot.includedIds.includes(entry.id));
    const { prompt } = compileFullPromptDetailed(resolved, { lang, memoryBlock: snapshot.memoryBlock });
    for (const body of [resolved.user.body, resolved.pair.body, entry.content]) {
      assert.ok(body.trim() && prompt.includes(body.trim()), body);
    }
    assert.doesNotMatch(prompt, /\{\{(?:char|user)\}\}/);
  });
}
