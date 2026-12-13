import fs from 'node:fs';
import path from 'node:path';
import { assertPathInside, atomicWriteFileSync, ensureDirSync, safeReadTextSync } from './atomic-fs.mjs';
import { getPairFilename, getPairStorageKeys, getPaths, isValidId } from './paths.mjs';
import { parseYamlMd, serializeYamlMd } from './yaml-md.mjs';

export const PAIR_FIELD_ORDER = Object.freeze([
  'schemaVersion',
  'characterId',
  'userId',
  'updatedAt',
]);

function notePath(dir, fileName) {
  return assertPathInside(dir, path.join(dir, fileName));
}

/** Only a missing canonical note permits a fallback. A saved empty note wins. */
export function getPair(characterId, userId, opts = {}) {
  if (!isValidId(characterId) || !isValidId(userId)) return null;
  const { pairsDir } = getPaths(opts);
  const { pairKey, legacyKey } = getPairStorageKeys(characterId, userId);
  let filePath = notePath(pairsDir, `${pairKey}.md`);
  let rawMarkdown;
  let legacy = false;
  try {
    rawMarkdown = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT' || !legacyKey) return null;
    legacy = true;
    filePath = notePath(pairsDir, `${legacyKey}.md`);
    rawMarkdown = safeReadTextSync(filePath, null);
    if (rawMarkdown === null) return null;
  }
  const { meta, body } = parseYamlMd(rawMarkdown);
  if (legacy && (meta.characterId !== characterId || meta.userId !== userId)) return null;
  return {
    schemaVersion: 1,
    characterId,
    userId,
    updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : '',
    body,
    rawMarkdown,
    filePath,
  };
}

/** Write only the canonical path, leaving any old, ambiguous file untouched. */
export function savePair(characterId, userId, body = '', opts = {}) {
  const fileName = getPairFilename(characterId, userId);
  const { pairsDir } = getPaths(opts);
  ensureDirSync(pairsDir);
  const filePath = notePath(pairsDir, fileName);
  const meta = { schemaVersion: 1, characterId, userId, updatedAt: new Date().toISOString() };
  const bodyStr = typeof body === 'string' ? body : '';
  const rawMarkdown = serializeYamlMd(meta, bodyStr, PAIR_FIELD_ORDER);
  atomicWriteFileSync(filePath, rawMarkdown);
  return { ...meta, body: bodyStr, rawMarkdown, filePath };
}

/** Old core and journal files have no ownership metadata. Never guess their pair. */
export function resolvePairMemoryDir(characterId, userId, opts = {}) {
  const { pairMemoriesDir } = getPaths(opts);
  const { pairKey } = getPairStorageKeys(characterId, userId);
  return assertPathInside(pairMemoriesDir, path.join(pairMemoriesDir, pairKey));
}

/**
 * Sidecar and CLI only. Report paths for review without returning the contents
 * of any unassigned files. Keep this out of hooks and prompt fingerprints.
 */
export function getLegacyPairNotice(characterId, userId, opts = {}) {
  if (!isValidId(characterId) || !isValidId(userId)) return null;
  const { pairKey, legacyKey } = getPairStorageKeys(characterId, userId);
  if (!legacyKey) return null;

  const { dataDir, pairsDir, pairMemoriesDir } = getPaths(opts);
  const files = [];
  const note = notePath(pairsDir, `${legacyKey}.md`);
  const raw = safeReadTextSync(note, null);
  if (raw !== null) {
    const { meta } = parseYamlMd(raw);
    const hasOwner = isValidId(meta.characterId) && isValidId(meta.userId) &&
      getPairStorageKeys(meta.characterId, meta.userId).legacyKey === legacyKey;
    if (!hasOwner) files.push(path.relative(dataDir, note));
  }
  const unassignedNote = files.length > 0;
  for (const name of ['core.md', 'journal.md']) {
    const file = assertPathInside(pairMemoriesDir, path.join(pairMemoriesDir, legacyKey, name));
    try {
      if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) files.push(path.relative(dataDir, file));
    } catch {
      // A legacy path may be unavailable. New notes and journals must still work.
    }
  }
  return files.length ? { pairKey, files, unassignedNote } : null;
}
