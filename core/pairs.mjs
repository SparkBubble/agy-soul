import fs from 'node:fs';
import path from 'node:path';
import { assertPathInside, atomicWriteFileSync, ensureDirSync } from './atomic-fs.mjs';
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
    try {
      rawMarkdown = fs.readFileSync(filePath, 'utf8');
    } catch {
      return null;
    }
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
