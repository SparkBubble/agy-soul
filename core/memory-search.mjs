import fs from 'node:fs';
import { checkedPath } from './memory-storage.mjs';

// A rebuildable, contentless index. Queries are translated to quoted terms,
// then checked against the authoritative, permission-filtered text in each block.
const WORDS = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]+|(?:(?![\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー])[\p{L}\p{N}_])+/gu;
const EAST_ASIAN = /^[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]/u;
const INDEX_VERSION = '1';

export const foldText = text => text.normalize('NFKC').toLowerCase();

export function terms(text) {
  const set = new Set();
  for (const token of foldText(text).match(WORDS) || []) {
    if (EAST_ASIAN.test(token)) {
      const chars = [...token];
      for (let i = 1; i < chars.length; i++) set.add(chars[i - 1] + chars[i]);
    } else {
      if (token.length <= 100) set.add(token);
      for (const part of token.split('_')) if (part && part.length <= 100) set.add(part);
    }
  }
  return [...set];
}

// Anchor excerpts at the evidence, including a late match in a long answer.
export function excerpt(text, queries = [], cap = 420) {
  if (text.length <= cap) return text;
  const haystack = foldText(text);
  const hits = queries.map(q => haystack.indexOf(foldText(q))).filter(i => i >= 0);
  const center = hits.length ? Math.min(...hits) : 0;
  let from = Math.max(0, Math.min(text.length - cap + 2, center - Math.floor(cap / 3)));
  if (from && /[\uDC00-\uDFFF]/.test(text[from])) from--;
  let to = Math.min(text.length, from + cap - 2);
  if (/[\uD800-\uDBFF]/.test(text[to - 1])) to--;
  return (from ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '');
}

let engine;
export function supportsHistoryIndex() {
  if (engine !== undefined) return Boolean(engine);
  let db;
  try {
    const sqlite = process.getBuiltinModule?.('node:sqlite');
    if (sqlite?.DatabaseSync) {
      db = new sqlite.DatabaseSync(':memory:');
      db.exec("CREATE VIRTUAL TABLE probe USING fts5(terms, content='', detail=none, contentless_delete=1)");
      engine = sqlite;
    }
  } catch {
    // The first Node 22.5 builds expose SQLite without FTS5, even with the flag.
  } finally {
    try { db?.close(); } catch {}
  }
  engine ??= null;
  return Boolean(engine);
}

function open(dir, readOnly, opts) {
  if (opts?.sqlite === false || !supportsHistoryIndex()) return null;
  const file = checkedPath(dir, 'search.sqlite');
  if (readOnly && !fs.existsSync(file)) return null;
  const db = new engine.DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout=20');
    if (!readOnly) db.exec(`
      CREATE TABLE IF NOT EXISTS version(v TEXT);
      CREATE TABLE IF NOT EXISTS loc(id INTEGER PRIMARY KEY, block TEXT, at INTEGER);
      CREATE INDEX IF NOT EXISTS by_block ON loc(block);
      CREATE VIRTUAL TABLE IF NOT EXISTS hits USING fts5(terms, content='', detail=none, contentless_delete=1);`);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function version(db) {
  return db.prepare('SELECT v FROM version LIMIT 1').get()?.v || '';
}

// Update only if the index covered the complete previous catalog. An outdated
// index must never produce a confident "no results".
export function updateIndex(dir, previous, next, blocks, opts = {}) {
  let db;
  try {
    db = open(dir, false, opts);
    if (!db) return false;
    const current = version(db);
    if (previous && current !== INDEX_VERSION + previous) return false;
    db.exec('BEGIN IMMEDIATE');
    if (!previous) db.exec('DELETE FROM hits; DELETE FROM loc;');
    const clear = db.prepare('DELETE FROM hits WHERE rowid IN (SELECT id FROM loc WHERE block=?)');
    const remove = db.prepare('DELETE FROM loc WHERE block=?');
    const put = db.prepare('INSERT INTO loc(block,at) VALUES (?,?)');
    const index = db.prepare('INSERT INTO hits(rowid,terms) VALUES (?,?)');
    for (const { key, turns } of blocks) {
      clear.run(key);
      remove.run(key);
      for (const turn of turns) {
        const id = put.run(key, Date.parse(turn.closedAt)).lastInsertRowid;
        index.run(id, terms(turn.user + '\n' + turn.assistant).join(' '));
      }
    }
    db.exec('DELETE FROM version');
    db.prepare('INSERT INTO version(v) VALUES (?)').run(INDEX_VERSION + next);
    db.exec('COMMIT');
    return true;
  } catch {
    return false;
  } finally {
    try { db?.close(); } catch {}
  }
}

export function indexedBlocks(dir, revision, queries, opts) {
  // Single characters, emoji and punctuation use bounded literal scans.
  const groups = queries.map(q => terms(q).slice(0, 12));
  if (groups.some(group => !group.length)) return null;
  let db;
  try {
    db = open(dir, true, opts);
    if (!db || version(db) !== INDEX_VERSION + revision) return null;
    const match = groups.map(group => '(' + group.map(t => '"' + t + '"').join(' AND ') + ')').join(' OR ');
    const rows = db.prepare(`SELECT DISTINCT loc.block AS block FROM hits
      JOIN loc ON loc.id=hits.rowid WHERE hits MATCH ? LIMIT 4097`).all(match);
    if (rows.length > 4096) return null;
    return new Set(rows.map(row => row.block));
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch {}
  }
}
