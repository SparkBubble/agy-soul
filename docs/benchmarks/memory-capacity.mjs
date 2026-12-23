// Design experiment only. No AGY process, model, transcript or real profile.
// From the project root, run: node docs/benchmarks/memory-capacity.mjs
// Repeat with --diverse for identifier-heavy text at 50 turns/day.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWriteFileSync } from '../../core/atomic-fs.mjs';

const here = fileURLToPath(import.meta.url);
const sqlite = process.getBuiltinModule('node:sqlite');
if (!sqlite) throw new Error('This experiment requires node:sqlite with FTS5.');
const { DatabaseSync } = sqlite;
const blockSize = 32;
const mib = bytes => +(bytes / 1048576).toFixed(2);
const time = start => +(performance.now() - start).toFixed(3);
const stat = values => {
  const sorted = values.slice().sort((a, b) => a - b);
  return [0.5, 0.95].map(p => sorted[Math.ceil(p * sorted.length) - 1]);
};
const blockPath = (base, block) => path.join(base, block + '.json');
const indexPath = base => path.join(base, 'search.sqlite');

// One FTS row per user + assistant exchange. The text lives only in JSON.
function terms(text) {
  const words = new Set();
  for (const [run] of text.normalize('NFKC').toLowerCase().matchAll(/[a-z0-9_]+|[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]+/gu)) {
    if (/^[a-z0-9_]/.test(run) || run.length === 1) words.add(run);
    else for (let i = 1; i < run.length; i++) words.add(run.slice(i - 1, i + 1));
  }
  return [...words].join(' ');
}

function lookup(db, base) {
  const stmt = db.prepare('SELECT block, pos FROM hits JOIN loc ON hits.rowid = loc.id WHERE hits MATCH ? ORDER BY rank LIMIT 5');
  return query => {
    const blocks = new Map();
    return stmt.all(query).map(({ block, pos }) => {
      if (!blocks.has(block)) blocks.set(block, JSON.parse(fs.readFileSync(blockPath(base, block), 'utf8')));
      const turns = blocks.get(block).turns;
      return turns.slice(Math.max(0, pos - 2), pos + 3);
    });
  };
}

function makeSample(diverse) {
  let seed = 12345;
  const random = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  const topics = ['项目', '主题', '键盘', '天气', '导出', '动画', '界面', '卡片', '周末', '设置', '收藏', '发布', '早餐', '焦点', '计划', '布局', '消息', '颜色', '测试', '日记'];
  const phrases = ['我们先从这里继续。', '这是第一个想法。', '等到下次见面时再讨论。', '还记得上次约好的事情吗？', '今天想换个角度。', 'I can check the latest revision. ', '次のステップを確認します。', '请检查下面的运行结果。', '先说说你的看法。', '今天就到这里吧。'];
  return (target, prefix) => {
    let result = prefix;
    let size = Buffer.byteLength(prefix);
    while (size < target) {
      const piece = diverse
        ? topics[random(topics.length)] + topics[random(topics.length)] + phrases[random(phrases.length)]
          + ' const task' + random(1000000) + ' = handle' + random(50000) + '(row' + random(5000) + ');\n'
        : topics[random(topics.length)] + phrases[random(phrases.length)]
          + (random(5) ? '' : ' file_' + random(90000) + '.mjs ');
      result += piece;
      size += Buffer.byteLength(piece);
    }
    return result;
  };
}

function run(root, n, target, diverse) {
  const base = path.join(root, String(n));
  fs.mkdirSync(base);
  const db = new DatabaseSync(indexPath(base));
  const sample = makeSample(diverse);
  try {
    db.exec(`CREATE TABLE loc(id INTEGER PRIMARY KEY, block INTEGER, pos INTEGER);
      CREATE VIRTUAL TABLE hits USING fts5(terms, content='', detail=none, contentless_delete=1);`);
    const put = db.prepare('INSERT INTO hits(rowid, terms) VALUES (?, ?)');
    const loc = db.prepare('INSERT INTO loc VALUES (?, ?, ?)');
    let raw = 0, saved = 0;
    const writes = [];
    for (let start = 0; start < n; start += blockSize) {
      const block = start / blockSize;
      const turns = [];
      for (let id = start; id < Math.min(start + blockSize, n); id++) {
        const user = sample(target * 0.2, id % 703 === 0 ? '纸船' : '');
        const assistant = sample(target * 0.8, 'entry' + id + ' ');
        raw += Buffer.byteLength(user) + Buffer.byteLength(assistant);
        turns.push({ id, at: 1790000000000 + id * 60000, step: id * 4, user, assistant });
      }
      const startMs = performance.now();
      const content = JSON.stringify({ v: 1, owner: 'example', session: 'example-' + block, turns });
      atomicWriteFileSync(blockPath(base, block), content);
      saved += Buffer.byteLength(content);
      db.exec('BEGIN');
      for (const [pos, item] of turns.entries()) {
        loc.run(item.id + 1, block, pos);
        put.run(item.id + 1, terms(item.user + ' ' + item.assistant));
      }
      db.exec('COMMIT');
      if (turns.length === blockSize) writes.push(time(startMs));
    }
    const index = fs.statSync(indexPath(base)).size;
    const search = lookup(db, base);
    const rare = [], common = [];
    for (let i = 0; i < 110; i++) {
      const query = i % 2 ? '纸船' : 'entry' + (i * 241 % n);
      let t = performance.now();
      const hit = search(query);
      if (i >= 10) rare.push(time(t));
      assert(hit.flat().some(x => (x.user + ' ' + x.assistant).includes(query + (i % 2 ? '' : ' '))));
      t = performance.now();
      const many = search('项目');
      if (i >= 10) common.push(time(t));
      assert(many.length > 0);
    }
    const child = [];
    for (let i = 0; i < 33; i++) {
      const t = performance.now();
      const out = execFileSync(process.execPath, ['--no-warnings', here, '--lookup', base], { encoding: 'utf8' });
      if (i >= 3) child.push(time(t));
      assert.equal(out, 'found');
    }
    return { turns: n, avgTextBytes: Math.round(raw / n), textMiB: mib(raw), jsonMiB: mib(saved),
      indexMiB: mib(index), totalMiB: mib(saved + index), batchMs: stat(writes),
      rareMs: stat(rare), commonMs: stat(common), childRareMs: stat(child) };
  } finally {
    db.close();
  }
}

if (process.argv[2] === '--lookup') {
  const base = process.argv[3];
  const db = new DatabaseSync(indexPath(base), { readOnly: true });
  try {
    if (lookup(db, base)('纸船').length) process.stdout.write('found');
  } finally {
    db.close();
  }
} else {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-'));
  try {
    for (const key of ['DATA', 'DB', 'BRAIN']) {
      const isolated = path.join(root, key.toLowerCase());
      process.env['AGY_SOUL_' + key + '_DIR'] = isolated;
      fs.mkdirSync(isolated);
    }
    const diverse = process.argv.includes('--diverse');
    console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, diverse, ms: ['p50', 'p95'] }));
    const profiles = diverse ? [[50, 2048]] : [[20, 512], [50, 2048], [100, 6144]];
    for (const [daily, bytes] of profiles) {
      console.log(JSON.stringify(run(process.env.AGY_SOUL_DATA_DIR, daily * 365, bytes, diverse)));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
