import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseYamlMd, serializeYamlMd } from '../core/yaml-md.mjs';

describe('core/yaml-md', () => {
  it('parses frontmatter at line 0 and preserves all --- horizontal rules in body verbatim', () => {
    const raw = [
      '---',
      'schemaVersion: 1',
      'id: "luna-architect"',
      'name: "露娜"',
      'tags:',
      '  - "coding"',
      '  - "assistant"',
      '---',
      '',
      '# 露娜的人格档案',
      '',
      '第一段正文。',
      '',
      '---',
      '',
      '下面甚至有一个伪装成 frontmatter 的段落：',
      '',
      '---',
      'id: "fake-id"',
      'name: "不应该被解析"',
      '---',
      '',
      '末尾正文。',
    ].join('\n');

    const parsed = parseYamlMd(raw);
    assert.equal(parsed.hasFrontmatter, true);
    assert.equal(parsed.meta.schemaVersion, 1);
    assert.equal(parsed.meta.id, 'luna-architect');
    assert.equal(parsed.meta.name, '露娜');
    assert.deepEqual(parsed.meta.tags, ['coding', 'assistant']);

    assert.ok(parsed.body.includes('\n---\n'));
    assert.ok(parsed.body.includes('id: "fake-id"'));
    assert.ok(parsed.body.endsWith('末尾正文。'));
  });

  it('ignores frontmatter if --- does not start at line 0', () => {
    const withLeadingBlank = '\n---\nid: "nope"\n---\nBody';
    const res1 = parseYamlMd(withLeadingBlank);
    assert.equal(res1.hasFrontmatter, false);
    assert.deepEqual(res1.meta, {});
    assert.equal(res1.body, withLeadingBlank);

    const withHeading = '# Pure Markdown\n\n---\n\nSection 2';
    const res2 = parseYamlMd(withHeading);
    assert.equal(res2.hasFrontmatter, false);
    assert.deepEqual(res2.meta, {});
    assert.equal(res2.body, withHeading);
  });

  it('treats unclosed frontmatter as plain markdown without truncating body', () => {
    const raw = '---\nid: "unclosed"\nname: "test"\nNo closing delimiter here';
    const parsed = parseYamlMd(raw);
    assert.equal(parsed.hasFrontmatter, false);
    assert.deepEqual(parsed.meta, {});
    assert.equal(parsed.body, raw);
  });

  it('handles UTF-8 BOM and CRLF line endings cleanly', () => {
    const raw = '\uFEFF---\r\nid: "crlf-card"\r\nname: "测试：带冒号"\r\n---\r\n\r\n第一行\r\n---\r\n第二行';
    const parsed = parseYamlMd(raw);
    assert.equal(parsed.hasFrontmatter, true);
    assert.equal(parsed.meta.id, 'crlf-card');
    assert.equal(parsed.meta.name, '测试：带冒号');
    assert.equal(parsed.body, '第一行\r\n---\r\n第二行');
  });

  it('parses double-quoted, single-quoted, plain, boolean, numeric, null, block arrays, and inline arrays', () => {
    const raw = [
      '---',
      '# comment line',
      'doubleQuoted: "hello: \\"world\\" # not a comment"',
      "singleQuoted: 'it''s a ''quoted'' string: ok'",
      'plainStr: plain text value # trailing comment',
      'boolTrue: true',
      'boolFalse: false',
      'intVal: 42',
      'negFloat: -3.14',
      'nullVal: null',
      'tildeNull: ~',
      'emptyKey:',
      'emptyArr: []',
      'inlineArr: ["alpha", \'beta, gamma\', plain, true, 7]',
      'blockArr:',
      '  - "first: item"',
      '  - \'second\'\'s item\'',
      '  - plain_item',
      '---',
      '',
      'Body text',
    ].join('\n');

    const { meta, body, hasFrontmatter } = parseYamlMd(raw);
    assert.equal(hasFrontmatter, true);
    assert.equal(meta.doubleQuoted, 'hello: "world" # not a comment');
    assert.equal(meta.singleQuoted, "it's a 'quoted' string: ok");
    assert.equal(meta.plainStr, 'plain text value');
    assert.equal(meta.boolTrue, true);
    assert.equal(meta.boolFalse, false);
    assert.equal(meta.intVal, 42);
    assert.equal(meta.negFloat, -3.14);
    assert.equal(meta.nullVal, null);
    assert.equal(meta.tildeNull, null);
    assert.equal(meta.emptyKey, null);
    assert.deepEqual(meta.emptyArr, []);
    assert.deepEqual(meta.inlineArr, ['alpha', 'beta, gamma', 'plain', true, 7]);
    assert.deepEqual(meta.blockArr, ['first: item', "second's item", 'plain_item']);
    assert.equal(body, 'Body text');
  });

  it('serializes strings safely with JSON quoting and round-trips special characters and fieldOrder', () => {
    const meta = {
      tags: ['a: b', '中文“引号”', 'hash #1'],
      name: '露娜: "架构师" — #1\n第二行',
      id: 'luna-architect',
      schemaVersion: 1,
      emptyList: [],
      enabled: true,
      nothing: null,
    };
    const body = '## 自由正文\n\n---\n\n段落二\n\n---\n\n段落三\n';
    const order = ['schemaVersion', 'id', 'name', 'tags'];

    const serialized = serializeYamlMd(meta, body, order);

    // Check field order in frontmatter
    const idxSchema = serialized.indexOf('schemaVersion:');
    const idxId = serialized.indexOf('id:');
    const idxName = serialized.indexOf('name:');
    const idxTags = serialized.indexOf('tags:');
    assert.ok(idxSchema < idxId && idxId < idxName && idxName < idxTags);
    assert.ok(serialized.includes('emptyList: []'));

    const roundTripped = parseYamlMd(serialized);
    assert.equal(roundTripped.hasFrontmatter, true);
    assert.deepEqual(roundTripped.meta, meta);
    assert.equal(roundTripped.body, body);
  });

  it('handles empty frontmatter and empty body cleanly', () => {
    const emptyFm = parseYamlMd('---\n---\nHello');
    assert.equal(emptyFm.hasFrontmatter, true);
    assert.deepEqual(emptyFm.meta, {});
    assert.equal(emptyFm.body, 'Hello');

    const noBodyRaw = serializeYamlMd({ id: 'empty-body' }, '');
    const noBodyParsed = parseYamlMd(noBodyRaw);
    assert.equal(noBodyParsed.hasFrontmatter, true);
    assert.equal(noBodyParsed.meta.id, 'empty-body');
    assert.equal(noBodyParsed.body, '');
  });
});
