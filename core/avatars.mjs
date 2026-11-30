import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertPathInside,
  atomicWriteFileSync,
  ensureDirSync,
} from './atomic-fs.mjs';
import {
  getPaths,
  isSafeAvatarFilename,
  isSafeReferenceFilename,
  isValidId,
} from './paths.mjs';

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_REFERENCE_FILES = 10;

function normalizeDeclaredMime(mimeType) {
  if (typeof mimeType !== 'string' || !mimeType.trim()) return '';
  const base = mimeType.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return base;
}

/**
 * Inspect binary magic bytes or SVG markup to validate safe image formats (PNG/JPEG/WebP/safe SVG).
 *
 * @param {Buffer} buf
 * @returns {{ ext: string, mimeType: string }}
 */
export function detectSafeImageFormat(buf) {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }

  // Safe SVG XML (strictly disallow scripts, foreignObject, inline event handlers, javascript:/data:text/html)
  if (!buf.includes(0x00)) {
    const text = buf.toString('utf8');
    const stripped = text
      .replace(/^\uFEFF/, '')
      .replace(/^\s*(?:<\?xml[\s\S]*?\?>\s*)?/i, '')
      .replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/g, '')
      .replace(/^\s*(?:<!DOCTYPE\s+svg[^>]*>\s*)?/i, '')
      .replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/g, '')
      .trim();

    if (/^<svg\b/i.test(stripped) && /<\/svg>\s*$/i.test(stripped)) {
      const unsafePatterns = [
        /<\s*script\b/i,
        /<\s*foreignObject\b/i,
        /<\s*iframe\b/i,
        /<\s*object\b/i,
        /<\s*embed\b/i,
        /\bon[a-z]+\s*=/i,
        /javascript\s*:/i,
        /vbscript\s*:/i,
        /data\s*:\s*text\/html/i,
      ];
      for (const pattern of unsafePatterns) {
        if (pattern.test(text)) {
          throw new Error('Unsafe SVG content rejected (active scripts or event handlers are forbidden)');
        }
      }
      return { ext: 'svg', mimeType: 'image/svg+xml' };
    }
  }

  throw new Error('Unsupported or invalid avatar image format (expected PNG, JPEG, WebP, or safe SVG)');
}

/**
 * Decode a base64 / data-URL image payload and validate size, magic bytes, and MIME consistency.
 *
 * @param {{ base64: string, mimeType?: string }} params
 * @returns {{ buf: Buffer, ext: string, mimeType: string }}
 */
export function decodeAndValidateImage({ base64, mimeType = '' } = {}) {
  if (typeof base64 !== 'string' || !base64.trim()) {
    throw new Error('Avatar base64 payload is required');
  }

  let dataPart = base64.trim();
  let embeddedMime = '';
  const dataUrlMatch = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(dataPart);
  if (dataUrlMatch) {
    embeddedMime = dataUrlMatch[1];
    dataPart = dataUrlMatch[2];
  }
  const cleanB64 = dataPart.replace(/\s+/g, '');
  if (cleanB64.length > Math.ceil((MAX_AVATAR_BYTES * 4) / 3) + 16) {
    throw new Error(`Avatar exceeds maximum size of ${MAX_AVATAR_BYTES} bytes (2MB)`);
  }

  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0) {
    throw new Error('Avatar payload decoded to empty buffer');
  }
  if (buf.length > MAX_AVATAR_BYTES) {
    throw new Error(`Avatar exceeds maximum size of ${MAX_AVATAR_BYTES} bytes (2MB)`);
  }

  const detected = detectSafeImageFormat(buf);
  const declared = normalizeDeclaredMime(mimeType || embeddedMime);
  if (declared && declared !== detected.mimeType) {
    throw new Error(`Avatar MIME type mismatch: declared ${declared}, detected ${detected.mimeType}`);
  }

  return { buf, ext: detected.ext, mimeType: detected.mimeType };
}

function resolveWhitelistedImage(fileName, dirPath, validator) {
  if (!validator(fileName)) {
    return null;
  }
  try {
    const candidate = assertPathInside(dirPath, path.join(dirPath, fileName));
    if (fs.existsSync(candidate) && fs.existsSync(dirPath)) {
      const realRoot = fs.realpathSync(dirPath);
      const realTarget = fs.realpathSync(candidate);
      assertPathInside(realRoot, realTarget);
    }
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Validate and write `<kind>-<id>.<ext>` inside avatarsDir, removing stale extensions.
 *
 * @param {{ kind: 'character' | 'user', id: string, mimeType?: string, base64: string }} params
 * @param {object} [opts]
 */
export function writeAvatarFile({ kind, id, mimeType = '', base64 }, opts = {}) {
  if (kind !== 'character' && kind !== 'user') {
    throw new Error(`Invalid card kind: ${String(kind)}. Expected "character" or "user".`);
  }
  if (!isValidId(id)) {
    throw new Error(`Invalid card id: ${String(id)}`);
  }

  const { buf, ext, mimeType: detectedMime } = decodeAndValidateImage({ base64, mimeType });
  const paths = getPaths(opts);
  ensureDirSync(paths.avatarsDir);
  const fileName = `${kind}-${id}.${ext}`;
  const filePath = assertPathInside(paths.avatarsDir, path.join(paths.avatarsDir, fileName));
  atomicWriteFileSync(filePath, buf);

  // Clean stale extensions for <kind>-<id>.*
  const exts = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
  for (const otherExt of exts) {
    if (otherExt === ext) continue;
    const stalePath = assertPathInside(paths.avatarsDir, path.join(paths.avatarsDir, `${kind}-${id}.${otherExt}`));
    if (fs.existsSync(stalePath)) {
      try {
        fs.unlinkSync(stalePath);
      } catch {
        // Best-effort cleanup
      }
    }
  }

  return {
    fileName,
    mimeType: detectedMime,
    size: buf.length,
    filePath,
  };
}

/**
 * Resolve an avatar filename to a verified path inside avatarsDir.
 * Returns null if the filename fails whitelist validation or escapes avatarsDir.
 *
 * @param {string} fileName
 * @param {object} [opts]
 * @returns {string | null}
 */
export function resolveAvatarPath(fileName, opts = {}) {
  const paths = getPaths(opts);
  return resolveWhitelistedImage(fileName, paths.avatarsDir, isSafeAvatarFilename);
}

function pruneReferenceFiles(referencesDir, maxFiles = MAX_REFERENCE_FILES) {
  let names;
  try {
    names = fs.readdirSync(referencesDir);
  } catch {
    return;
  }
  const files = [];
  for (const name of names) {
    if (!isSafeReferenceFilename(name)) continue;
    const fullPath = assertPathInside(referencesDir, path.join(referencesDir, name));
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) {
        files.push({ name, fullPath, mtimeMs: stat.mtimeMs });
      }
    } catch {
      // Ignore concurrent removal
    }
  }
  if (files.length <= maxFiles) return;
  files.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
  const toRemove = files.length - maxFiles;
  for (let i = 0; i < toRemove; i += 1) {
    try {
      fs.unlinkSync(files[i].fullPath);
    } catch {
      // Ignore concurrent removal
    }
  }
}

/**
 * Validate and stage a user-uploaded reference image for AI card creation (`references/ref_<ts>_<hex>.<ext>`).
 * Automatically prunes oldest files beyond `MAX_REFERENCE_FILES`.
 *
 * @param {{ base64: string, mimeType?: string }} params
 * @param {object} [opts]
 */
export function stageReferenceImage({ base64, mimeType = '' } = {}, opts = {}) {
  const { buf, ext, mimeType: detectedMime } = decodeAndValidateImage({ base64, mimeType });
  const paths = getPaths(opts);
  ensureDirSync(paths.referencesDir);
  const fileName = `ref_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const filePath = assertPathInside(paths.referencesDir, path.join(paths.referencesDir, fileName));
  atomicWriteFileSync(filePath, buf);
  pruneReferenceFiles(paths.referencesDir, MAX_REFERENCE_FILES);
  return {
    fileName,
    mimeType: detectedMime,
    size: buf.length,
    filePath,
  };
}

/**
 * Resolve a staged reference image filename to a verified path inside referencesDir.
 *
 * @param {string} fileName
 * @param {object} [opts]
 * @returns {string | null}
 */
export function resolveReferencePath(fileName, opts = {}) {
  const paths = getPaths(opts);
  return resolveWhitelistedImage(fileName, paths.referencesDir, isSafeReferenceFilename);
}
