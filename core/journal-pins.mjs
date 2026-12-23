// Large manual journals stay byte-for-byte compatible with older versions.
// A derived, disposable list of byte ranges points into the same journal.
// It contains no diary text, tags, identifiers or paths.
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJsonSync } from './atomic-fs.mjs';
import { checkedPath, readMemoryJson, withMemoryLock } from './memory-storage.mjs';

export const MARKDOWN_WINDOW = 192 * 1024;
const MAX_RANGES = 512;
const INDEX_BYTES = 32 * 1024;
const headers = raw => raw.matchAll(/^[ \t]*<!--[ \t]*soul-entry\b[^\r\n]*-->[ \t]*\r?$/gm);
const indexFile = file => checkedPath(path.dirname(file), 'journal-pins.json');
const stamp = st => [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs].join('/');

function rangesFor(raw) {
  let prev = 0, start = 0, pinned = false;
  const ranges = [];
  for (const match of headers(raw)) {
    const length = Buffer.byteLength(raw.slice(prev, match.index));
    if (pinned && length <= MARKDOWN_WINDOW) ranges.push([start, length]);
    if (ranges.length === MAX_RANGES) return ranges;
    pinned = /\spinned=(?:"true"|'true')/i.test(match[0]);
    prev = match.index;
    start += length;
  }
  const last = Buffer.byteLength(raw.slice(prev));
  if (pinned && last <= MARKDOWN_WINDOW) ranges.push([start, last]);
  return ranges;
}

function readRanges(file, st) {
  try {
    const data = readMemoryJson(indexFile(file), null, INDEX_BYTES);
    if (data?.stamp !== stamp(st) || !Array.isArray(data.ranges) || data.ranges.length > MAX_RANGES) return null;
    let end = 0;
    for (const [start, length] of data.ranges) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < end ||
        length <= 0 || length > MARKDOWN_WINDOW || start + length > st.size) return null;
      end = start + length;
    }
    return data.ranges;
  } catch { return null; }
}

// Called under the writer lock after the final journal mtime is known. Failure
// of a disposable accelerator must not turn a successful save into a retry.
export function refreshJournalPins(file, raw) {
  try {
    const st = fs.statSync(file);
    if (st.size <= MARKDOWN_WINDOW) {
      fs.rmSync(indexFile(file), { force: true });
    } else if (st.size === Buffer.byteLength(raw)) {
      atomicWriteJsonSync(indexFile(file), { stamp: stamp(st), ranges: rangesFor(raw) });
    }
  } catch { /* The bounded reader can still use the beginning and end. */ }
}

// Already-migrated and externally edited files may have no valid index.
// Only Studio may repair them, never the read-only hook.
export function repairJournalPins(file, opts) {
  try {
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st || st.size <= MARKDOWN_WINDOW || readRanges(file, st)) return;
    withMemoryLock({ ...opts, lockWaitMs: 0 }, () => {
      const raw = fs.readFileSync(file, 'utf8');
      if (stamp(st) === stamp(fs.statSync(file))) refreshJournalPins(file, raw);
    });
  } catch { /* A busy or read-only library is still usable. */ }
}

function readAt(fd, offset, length) {
  const buf = Buffer.alloc(length);
  if (fs.readSync(fd, buf, 0, length, offset) !== length) return '';
  return buf.toString('utf8');
}

// At most one prefix window and one window of additional pinned text.
// Parse complete entries only. A range cannot select another file.
export function readLargeJournal(file, parse) {
  const fd = fs.openSync(file, 'r');
  try {
    const st = fs.fstatSync(fd);
    if (st.size <= MARKDOWN_WINDOW) return parse(readAt(fd, 0, st.size));
    const prefix = readAt(fd, 0, MARKDOWN_WINDOW);
    let boundary = 0;
    for (const header of headers(prefix)) boundary = header.index;
    const head = prefix.slice(0, boundary);
    const entries = parse(head);
    const covered = Buffer.byteLength(head);
    const ranges = readRanges(file, st);
    if (ranges) {
      let remaining = MARKDOWN_WINDOW;
      for (const [offset, length] of ranges) {
        if (offset < covered || length > remaining) continue;
        remaining -= length;
        const extra = parse(readAt(fd, offset, length));
        if (extra.length === 1 && extra[0].pinned) entries.push(extra[0]);
      }
    } else {
      const tail = readAt(fd, st.size - MARKDOWN_WINDOW, MARKDOWN_WINDOW);
      const seen = new Set(entries.map(e => e.id));
      for (const e of parse(tail)) if (e.pinned && !seen.has(e.id)) entries.push(e);
    }
    return stamp(st) === stamp(fs.fstatSync(fd)) ? entries : [];
  } finally {
    fs.closeSync(fd);
  }
}
