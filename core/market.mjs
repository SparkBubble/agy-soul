/**
 * Zero-server Soul Market engine for agy-soul v1.0.0.
 *
 * Guarantees:
 * - Zero npm dependencies (Node.js >= 22.5 ESM built-ins only).
 * - Single-Writer isolation: Sidecar/CLI only (never called by Hooks; never touches `runtime/`).
 * - Multi-channel catalog fetch with failover & conditional ETag/304 disk caching:
 *     GitHub Pages -> jsDelivr -> GitHub Raw -> Stale local cache fallback.
 * - Strict HTTPS-only transport, allowlisted hosts, private/loopback IP blocking,
 *   manual redirect re-validation (max 3 hops), bounded streaming size caps,
 *   SHA-256 payload verification, safe image/SVG validation, and heuristic security scanning.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  assertPathInside,
  atomicWriteFileSync,
  atomicWriteJsonSync,
  ensureDirSync,
  safeReadJsonSync,
} from './atomic-fs.mjs';
import { classifyTokenBudget, estimateTokens } from './compiler.mjs';
import { getPaths, isSafeAvatarFilename, isValidId, slugifyId } from './paths.mjs';
import {
  CHARACTER_FIELD_ORDER,
  MAX_AVATAR_BYTES,
  USER_FIELD_ORDER,
  backupCard,
  getCard,
  readSettings,
  resolveAvatarPath,
  saveAvatar,
  saveCard,
  setBindingScope,
  setPendingDraft,
} from './store.mjs';
import { isNewerVersion } from './updater.mjs';
import { parseYamlMd, serializeYamlMd } from './yaml-md.mjs';

export const DEFAULT_CATALOG_ID = 'sparkbubble/agy-soul-cards';
export const DEFAULT_MARKET_REPO = 'SparkBubble/agy-soul-cards';
export const DEFAULT_PAGES_BASE_URL = 'https://sparkbubble.github.io/agy-soul-cards';
export const DEFAULT_CDN_BASE_URL = 'https://cdn.jsdelivr.net/gh/SparkBubble/agy-soul-cards@main';
export const DEFAULT_RAW_BASE_URL = 'https://raw.githubusercontent.com/SparkBubble/agy-soul-cards/main';
export const SUBMIT_GUIDE_URL = `https://github.com/${DEFAULT_MARKET_REPO}/blob/main/CONTRIBUTING.md`;

export const DEFAULT_MARKET_CHANNELS = Object.freeze([
  Object.freeze({
    id: 'pages',
    name: 'GitHub Pages',
    baseUrl: DEFAULT_PAGES_BASE_URL,
    indexUrl: `${DEFAULT_PAGES_BASE_URL}/index.json`,
  }),
  Object.freeze({
    id: 'jsdelivr',
    name: 'jsDelivr',
    baseUrl: DEFAULT_CDN_BASE_URL,
    indexUrl: `${DEFAULT_CDN_BASE_URL}/index.json`,
  }),
  Object.freeze({
    id: 'raw',
    name: 'GitHub Raw',
    baseUrl: DEFAULT_RAW_BASE_URL,
    indexUrl: `${DEFAULT_RAW_BASE_URL}/index.json`,
  }),
]);

export const LANGUAGE_FALLBACK_ORDER = Object.freeze(['zh-CN', 'en', 'ja']);
export const MARKET_CATEGORIES = Object.freeze([
  'all',
  'featured',
  'companion',
  'coding',
  'creative',
  'immersive',
  'assistant',
]);
export const MARKET_SORTS = Object.freeze(['recommended', 'likes', 'newest', 'lightweight']);

export const MARKET_KEY_REGEX = /^characters\/([a-z0-9][a-z0-9_-]{0,63})$/;
export const SAFE_LANG_REGEX = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
export const ALLOWED_MARKET_AVATAR_MIMES = Object.freeze([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

export const CATALOG_TIMEOUT_MS = 6_000;
export const ASSET_TIMEOUT_MS = 8_000;
export const MAX_CATALOG_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_CARD_MARKDOWN_BYTES = 64 * 1024; // 64 KiB
export const MAX_MARKET_AVATAR_BYTES = 300 * 1024; // 300 KiB
export const MAX_REDIRECT_HOPS = 3;
export const MAX_CUSTOM_FEEDS = 10;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;
const GITHUB_IO_HOST_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.github\.io$/;
const EXACT_ALLOWLIST_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'cdn.jsdelivr.net']);
const VALID_AVATAR_EXTS = ['webp', 'png', 'jpg', 'jpeg', 'svg'];
const VALID_EXPORT_CATEGORIES = new Set(['companion', 'coding', 'creative', 'immersive', 'assistant']);

function makeMarketError(code, message, statusCode = 400, extra = {}) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  Object.assign(err, extra);
  return err;
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

// Compare what an import would install, excluding volatile catalog counters,
// transport/cache details and local adoption status. No preview state on disk.
function withPreviewId(preview) {
  const card = preview.card || preview;
  const variant = preview.variant || preview;
  const previewId = sha256Hex(JSON.stringify([
    preview.sourceKey || preview.key, preview.id, preview.lang, preview.rawSha256,
    card.version, card.avatar?.sha256, card.defaultMode, card.tags, variant.name, variant.tagline,
  ]));
  return { ...preview, previewId };
}

function previewChanged() {
  return {
    ok: false,
    conflict: false,
    code: 'ERR_PREVIEW_CHANGED',
    error: 'The card has changed since the preview. Review it again before saving.',
  };
}

function getHeader(headers, name) {
  if (!headers) return '';
  const target = String(name || '').toLowerCase();
  if (typeof headers.get === 'function') {
    const v = headers.get(target);
    return typeof v === 'string' ? v : v == null ? '' : String(v);
  }
  if (typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === target) {
        return Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '');
      }
    }
  }
  return '';
}

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

/**
 * Resolve market cache & receipt paths defensively so this module works both
 * before and after `core/paths.mjs` exposes `marketCacheDir` / `marketReceiptsFile`.
 *
 * @param {object} [opts]
 */
export function resolveMarketPaths(opts = {}) {
  const paths = getPaths(opts);
  const marketCacheDir = paths.marketCacheDir ?? path.join(paths.dataDir, 'market-cache');
  const marketReceiptsFile = paths.marketReceiptsFile ?? path.join(paths.dataDir, 'market-receipts.json');
  return {
    ...paths,
    marketCacheDir,
    marketReceiptsFile,
    indexFile: path.join(marketCacheDir, 'index.json'),
    indexMetaFile: path.join(marketCacheDir, 'index.meta.json'),
    cardsCacheDir: path.join(marketCacheDir, 'cards'),
    avatarsCacheDir: path.join(marketCacheDir, 'avatars'),
  };
}

/**
 * Normalize a UI language code defensively to `'en' | 'zh-CN' | 'ja'`.
 * Works independently of whether `core/i18n.mjs` already includes `'ja'`.
 *
 * @param {unknown} lang
 * @returns {'en' | 'zh-CN' | 'ja'}
 */
export function normalizeMarketUiLanguage(lang) {
  if (typeof lang !== 'string') return 'en';
  const norm = lang.trim().toLowerCase();
  if (!norm) return 'en';
  if (norm === 'zh' || norm.startsWith('zh-') || norm.startsWith('zh_')) return 'zh-CN';
  if (norm === 'ja' || norm === 'jp' || norm.startsWith('ja-') || norm.startsWith('ja_')) return 'ja';
  if (norm === 'en' || norm.startsWith('en-') || norm.startsWith('en_')) return 'en';
  return 'en';
}

/**
 * Normalize a card/variant BCP-47 language code:
 * - Maps `zh*` -> `'zh-CN'`, `en*` -> `'en'`, `ja*`/`jp` -> `'ja'`
 * - Preserves other safe community BCP-47 tags (e.g. `'ko'`, `'fr'`, `'es-MX'`).
 *
 * @param {unknown} lang
 * @returns {string}
 */
export function normalizeMarketVariantLanguage(lang) {
  if (typeof lang !== 'string') return '';
  const trimmed = lang.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh_cn' || lower === 'zh-hans' || lower === 'zh-hans-cn') {
    return 'zh-CN';
  }
  if (lower.startsWith('zh-') || lower.startsWith('zh_')) {
    return 'zh-CN';
  }
  if (lower === 'ja' || lower === 'jp' || lower.startsWith('ja-') || lower.startsWith('ja_')) {
    return 'ja';
  }
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) {
    return 'en';
  }
  const hyphenated = trimmed.replace(/_/g, '-');
  return SAFE_LANG_REGEX.test(hyphenated) ? hyphenated : '';
}

/**
 * Compute canonical SHA-256 hash of a card's Markdown body (line-ending normalized,
 * trailing whitespace trimmed) so local `updatedAt` / `avatar` rewrites never cause
 * false-positive `locallyModified` detections.
 *
 * @param {unknown} body
 * @returns {string}
 */
export function computeCardBodyHash(body) {
  const normalized = String(body ?? '')
    .replace(/\r\n?/g, '\n')
    .trimEnd();
  return sha256Hex(Buffer.from(normalized, 'utf8'));
}

// The local file differs from the remote Markdown after adoption (IDs, avatar names,
// timestamps). Compare against the actual installed card, including avatar replacements
// that reuse the same filename. Read only bounded local files on the Market path.
function installedCardHash(card, opts) {
  const { meta } = parseYamlMd(card.rawMarkdown);
  delete meta.updatedAt;
  delete meta.createdAt;
  const header = Object.keys(meta).sort().map((key) => [key, meta[key]]);
  let avatar = '';
  if (card.avatar) {
    try {
      const file = resolveAvatarPath(card.avatar, opts);
      const stat = file && fs.statSync(file);
      avatar = stat?.isFile() && stat.size <= MAX_AVATAR_BYTES ? sha256Hex(fs.readFileSync(file)) : 'missing';
    } catch {
      avatar = 'missing';
    }
  }
  return sha256Hex(JSON.stringify({ header, body: computeCardBodyHash(card.body), avatar }));
}

function isLocallyModified({ card, receipt }, opts) {
  if (receipt.originalCardSha256) return installedCardHash(card, opts) !== receipt.originalCardSha256;
  // Older receipts only recorded the body. A missing baseline cannot authorize an overwrite.
  return !receipt.originalSha256 || computeCardBodyHash(card.body) !== receipt.originalSha256;
}

/**
 * Validate a market card key (`^characters/[a-z0-9][a-z0-9_-]{0,63}$`) and return its slug.
 *
 * @param {unknown} key
 * @returns {{ key: string, kind: 'character', slug: string }}
 */
export function parseMarketKey(key) {
  if (typeof key !== 'string' || !MARKET_KEY_REGEX.test(key)) {
    throw makeMarketError(
      'ERR_INVALID_MARKET_KEY',
      `Invalid market card key: "${String(key ?? '')}" (expected characters/<slug>)`,
      400,
    );
  }
  const match = MARKET_KEY_REGEX.exec(key);
  return { key, kind: 'character', slug: match[1] };
}

/**
 * Validate a relative POSIX asset path from a remote catalog (blocks traversal & absolute paths).
 *
 * @param {unknown} relPath
 * @returns {string}
 */
function assertSafeRelativeAssetPath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) {
    throw makeMarketError('ERR_INVALID_ASSET_PATH', 'Missing remote asset path', 400);
  }
  const raw = relPath.trim();
  if (
    raw.startsWith('/') ||
    raw.startsWith('\\') ||
    raw.includes('\\') ||
    raw.includes('\0') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)
  ) {
    throw makeMarketError('ERR_INVALID_ASSET_PATH', `Unsafe remote asset path: "${raw}"`, 400);
  }
  const segments = raw.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw makeMarketError('ERR_INVALID_ASSET_PATH', `Path traversal rejected in asset path: "${raw}"`, 400);
    }
    let decoded;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      throw makeMarketError('ERR_INVALID_ASSET_PATH', `Malformed URI encoding in asset path: "${raw}"`, 400);
    }
    if (decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) {
      throw makeMarketError('ERR_INVALID_ASSET_PATH', `Unsafe segment in asset path: "${raw}"`, 400);
    }
  }
  return raw;
}

/**
 * Check whether a hostname is a private/loopback/local hostname or raw IP literal.
 *
 * @param {string} hostname
 * @returns {boolean}
 */
export function isPrivateOrIpHostname(hostname) {
  const raw = String(hostname || '').trim().toLowerCase();
  if (!raw) return true;
  const bare = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  if (!bare) return true;
  if (net.isIP(bare) !== 0) return true;
  if (
    bare === 'localhost' ||
    bare.endsWith('.localhost') ||
    bare.endsWith('.local') ||
    bare.endsWith('.internal') ||
    bare.endsWith('.lan') ||
    bare.endsWith('.home')
  ) {
    return true;
  }
  // Reject bare single-label hosts (no dot)
  if (!bare.includes('.')) return true;
  return false;
}

/**
 * Return true if hostname is in the strict default Soul Market allowlist:
 * `github.com`, `raw.githubusercontent.com`, `cdn.jsdelivr.net`, or `*.github.io`.
 *
 * @param {string} hostname
 * @param {Iterable<string> | null} [extraAllowedHosts=null]
 * @returns {boolean}
 */
export function isAllowlistedMarketHost(hostname, extraAllowedHosts = null) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host || isPrivateOrIpHostname(host)) return false;
  if (EXACT_ALLOWLIST_HOSTS.has(host)) return true;
  if (GITHUB_IO_HOST_REGEX.test(host)) return true;
  if (extraAllowedHosts) {
    for (const h of extraAllowedHosts) {
      if (String(h || '').trim().toLowerCase() === host) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Strictly validate an external HTTPS URL for Soul Market requests & redirects.
 * Rejects non-HTTPS, credentials, IP literals, loopback/private/local hosts,
 * path traversal (`..` / encoded `%2e%2e` / backslashes / null bytes), and non-allowlisted hosts.
 *
 * @param {unknown} rawUrl
 * @param {{ allowAnyPublicHttpsHost?: boolean, allowedHosts?: Iterable<string> | null }} [opts]
 * @returns {string}
 */
export function validateMarketUrl(rawUrl, { allowAnyPublicHttpsHost = false, allowedHosts = null } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw makeMarketError('ERR_INVALID_URL', 'URL must be a non-empty string', 400);
  }
  const input = rawUrl.trim();
  if (input.includes('\0') || input.includes('\\')) {
    throw makeMarketError('ERR_UNSAFE_URL', 'URL contains forbidden characters', 400);
  }

  // Detect raw path traversal BEFORE URL normalization collapses `/../`
  const schemeIdx = input.indexOf('://');
  if (schemeIdx !== -1) {
    const afterScheme = input.slice(schemeIdx + 3);
    const slashIdx = afterScheme.indexOf('/');
    if (slashIdx !== -1) {
      const rawPathAndQuery = afterScheme.slice(slashIdx);
      const rawPathOnly = rawPathAndQuery.split(/[?#]/)[0];
      const rawSegments = rawPathOnly.split('/');
      for (const seg of rawSegments) {
        if (seg === '..') {
          throw makeMarketError('ERR_UNSAFE_URL', 'URL path traversal ("..") is forbidden', 400);
        }
        let dec;
        try {
          dec = decodeURIComponent(seg);
        } catch {
          throw makeMarketError('ERR_UNSAFE_URL', 'URL contains malformed percent-encoding', 400);
        }
        if (dec === '..' || dec.includes('..') || dec.includes('/') || dec.includes('\\') || dec.includes('\0')) {
          throw makeMarketError('ERR_UNSAFE_URL', 'URL path traversal is forbidden', 400);
        }
      }
    }
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw makeMarketError('ERR_INVALID_URL', `Invalid URL: "${input}"`, 400);
  }

  if (parsed.protocol !== 'https:') {
    throw makeMarketError('ERR_HTTPS_REQUIRED', `Only HTTPS URLs are allowed (got "${parsed.protocol}")`, 400);
  }

  if (parsed.username || parsed.password) {
    throw makeMarketError('ERR_UNSAFE_URL', 'URLs with embedded credentials are forbidden', 400);
  }

  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrIpHostname(host)) {
    throw makeMarketError('ERR_UNTRUSTED_HOST', `Private, loopback, or IP host "${host}" is forbidden`, 400);
  }

  if (!allowAnyPublicHttpsHost && !isAllowlistedMarketHost(host, allowedHosts)) {
    throw makeMarketError(
      'ERR_UNTRUSTED_HOST',
      `Host "${host}" is not in the trusted allowlist (github.com, raw.githubusercontent.com, cdn.jsdelivr.net, *.github.io)`,
      400,
    );
  }

  // Re-check parsed pathname segments as defense in depth
  for (const seg of parsed.pathname.split('/')) {
    if (!seg) continue;
    let dec;
    try {
      dec = decodeURIComponent(seg);
    } catch {
      throw makeMarketError('ERR_UNSAFE_URL', 'URL contains malformed percent-encoding', 400);
    }
    if (dec === '..' || dec === '.' || dec.includes('..') || dec.includes('/') || dec.includes('\\') || dec.includes('\0')) {
      throw makeMarketError('ERR_UNSAFE_URL', 'URL path traversal is forbidden', 400);
    }
  }

  return parsed.toString();
}

async function readResponseBytesBounded(res, { maxBytes, urlForError = '' }) {
  const clHeader = getHeader(res?.headers, 'content-length');
  if (clHeader) {
    const clNum = Number(clHeader);
    if (Number.isFinite(clNum) && clNum > maxBytes) {
      throw makeMarketError(
        'ERR_PAYLOAD_TOO_LARGE',
        `Payload from ${urlForError || 'remote'} exceeds maximum limit of ${maxBytes} bytes`,
        413,
      );
    }
  }

  const hash = crypto.createHash('sha256');
  const chunks = [];
  let totalBytes = 0;

  if (res?.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
        if (chunk.length === 0) continue;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // ignore cancel error
          }
          throw makeMarketError(
            'ERR_PAYLOAD_TOO_LARGE',
            `Payload from ${urlForError || 'remote'} exceeds maximum limit of ${maxBytes} bytes`,
            413,
          );
        }
        hash.update(chunk);
        chunks.push(chunk);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore release error
      }
    }
    return { buffer: Buffer.concat(chunks), bytes: totalBytes, sha256: hash.digest('hex') };
  }

  let buf;
  if (typeof res?.arrayBuffer === 'function') {
    const ab = await res.arrayBuffer();
    buf = Buffer.from(ab);
  } else if (typeof res?.text === 'function') {
    const text = await res.text();
    buf = Buffer.from(String(text ?? ''), 'utf8');
  } else {
    throw makeMarketError('ERR_FETCH_FAILED', 'Response object lacks readable body', 502);
  }

  totalBytes = buf.length;
  if (totalBytes > maxBytes) {
    throw makeMarketError(
      'ERR_PAYLOAD_TOO_LARGE',
      `Payload from ${urlForError || 'remote'} exceeds maximum limit of ${maxBytes} bytes`,
      413,
    );
  }
  hash.update(buf);
  return { buffer: buf, bytes: totalBytes, sha256: hash.digest('hex') };
}

/**
 * Fetch remote bytes safely with strict URL validation, manual redirects (re-validated
 * on every hop, max 3 hops), timeout, and bounded streaming size cap.
 */
async function fetchBytesSafe(
  rawUrl,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = ASSET_TIMEOUT_MS,
    maxBytes = MAX_CARD_MARKDOWN_BYTES,
    headers = {},
    allowAnyPublicHttpsHost = false,
    allowedHosts = null,
    maxRedirects = MAX_REDIRECT_HOPS,
  } = {},
) {
  if (typeof fetchImpl !== 'function') {
    throw makeMarketError('ERR_FETCH_UNAVAILABLE', 'fetch implementation is unavailable', 500);
  }

  let currentUrl = validateMarketUrl(rawUrl, { allowAnyPublicHttpsHost, allowedHosts });
  let reqHeaders = {
    'User-Agent': 'agy-soul-market/1.0',
    ...headers,
  };

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let res;
    try {
      res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: reqHeaders,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw makeMarketError('ERR_FETCH_TIMEOUT', `Request timed out after ${timeoutMs}ms: ${currentUrl}`, 504);
      }
      throw makeMarketError('ERR_FETCH_FAILED', `Network error fetching ${currentUrl}: ${err?.message || err}`, 502);
    }

    const status = Number(res?.status || 0);
    if (status === 304) {
      return {
        status: 304,
        notModified: true,
        headers: res.headers,
        finalUrl: currentUrl,
        hops: hop,
        buffer: Buffer.alloc(0),
        bytes: 0,
        sha256: '',
      };
    }

    if (REDIRECT_STATUSES.has(status)) {
      if (hop >= maxRedirects) {
        throw makeMarketError(
          'ERR_TOO_MANY_REDIRECTS',
          `Exceeded maximum redirect hops (${maxRedirects}) for ${rawUrl}`,
          400,
        );
      }
      const location = getHeader(res?.headers, 'location');
      if (!location) {
        throw makeMarketError('ERR_FETCH_FAILED', `Redirect ${status} missing Location header`, 502);
      }
      let nextUrl;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        throw makeMarketError('ERR_UNSAFE_URL', `Invalid redirect Location "${location}"`, 400);
      }
      const prevOrigin = new URL(currentUrl).origin;
      currentUrl = validateMarketUrl(nextUrl, { allowAnyPublicHttpsHost, allowedHosts });
      if (new URL(currentUrl).origin !== prevOrigin) {
        // Drop conditional cache headers across origins
        const nextHeaders = { ...reqHeaders };
        delete nextHeaders['If-None-Match'];
        delete nextHeaders['If-Modified-Since'];
        reqHeaders = nextHeaders;
      }
      continue;
    }

    if (!res?.ok && (status < 200 || status >= 300)) {
      throw makeMarketError('ERR_HTTP_STATUS', `HTTP ${status} fetching ${currentUrl}`, status || 502, {
        httpStatus: status,
      });
    }

    const { buffer, bytes, sha256 } = await readResponseBytesBounded(res, { maxBytes, urlForError: currentUrl });
    return {
      status: status || 200,
      notModified: false,
      headers: res.headers,
      finalUrl: currentUrl,
      hops: hop,
      buffer,
      bytes,
      sha256,
    };
  }

  throw makeMarketError(
    'ERR_TOO_MANY_REDIRECTS',
    `Exceeded maximum redirect hops (${maxRedirects}) for ${rawUrl}`,
    400,
  );
}

/**
 * Validate raw avatar image bytes by magic header + strict SVG sanitization.
 * Enforces `<= 300KB` and rejects `<script>`, `<foreignObject>`, inline `on*=` handlers,
 * `javascript:`/`vbscript:`/`data:text/html`, and external `href`/`xlink:href`/`url(...)`/`@import`.
 *
 * @param {Buffer} buf
 * @param {string} [declaredMime='']
 * @returns {{ ext: string, mime: string, bytes: number }}
 */
export function validateMarketAvatarBuffer(buf, declaredMime = '') {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    throw makeMarketError('ERR_INVALID_AVATAR', 'Avatar payload is empty', 400);
  }
  if (buf.length > MAX_MARKET_AVATAR_BYTES) {
    throw makeMarketError(
      'ERR_PAYLOAD_TOO_LARGE',
      `Avatar exceeds maximum size of ${MAX_MARKET_AVATAR_BYTES} bytes (300KB)`,
      413,
    );
  }

  let detected = null;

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
    detected = { ext: 'png', mime: 'image/png' };
  } else if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    // JPEG: FF D8 FF
    detected = { ext: 'jpg', mime: 'image/jpeg' };
  } else if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    // WebP: RIFF....WEBP
    detected = { ext: 'webp', mime: 'image/webp' };
  } else if (!buf.includes(0x00)) {
    const text = buf.toString('utf8');
    const stripped = text
      .replace(/^\uFEFF/, '')
      .replace(/^\s*(?:<\?xml[\s\S]*?\?>\s*)?/i, '')
      .replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/g, '')
      .replace(/^\s*(?:<!DOCTYPE\s+svg[^>]*>\s*)?/i, '')
      .replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/g, '')
      .trim();

    if (/^<svg\b/i.test(stripped) && /<\/svg>\s*$/i.test(stripped)) {
      const unsafeSvgPatterns = [
        { pattern: /<\s*script\b/i, reason: '<script> element' },
        { pattern: /<\s*foreignObject\b/i, reason: '<foreignObject> element' },
        { pattern: /<\s*iframe\b/i, reason: '<iframe> element' },
        { pattern: /<\s*object\b/i, reason: '<object> element' },
        { pattern: /<\s*embed\b/i, reason: '<embed> element' },
        { pattern: /<\s*applet\b/i, reason: '<applet> element' },
        { pattern: /<\s*meta\b/i, reason: '<meta> element' },
        { pattern: /<\?\s*xml-stylesheet\b/i, reason: 'xml-stylesheet directive' },
        { pattern: /\bon[a-z]+\s*=/i, reason: 'inline event handler attribute' },
        { pattern: /javascript\s*:/i, reason: 'javascript: URI' },
        { pattern: /vbscript\s*:/i, reason: 'vbscript: URI' },
        { pattern: /data\s*:\s*text\/html/i, reason: 'data:text/html URI' },
        {
          pattern: /(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|ftp:|file:|data:(?!image\/(?:png|jpeg|jpg|webp)))/i,
          reason: 'external href attribute',
        },
        {
          pattern: /(?:xlink:)?href\s*=\s*(?:https?:|\/\/|ftp:|file:)/i,
          reason: 'unquoted external href attribute',
        },
        {
          pattern: /url\s*\(\s*["']?\s*(?:https?:|\/\/|ftp:|file:|javascript:|data:\s*text\/html)/i,
          reason: 'external CSS url() reference',
        },
        { pattern: /@import\b/i, reason: 'CSS @import rule' },
      ];

      for (const { pattern, reason } of unsafeSvgPatterns) {
        if (pattern.test(text)) {
          throw makeMarketError('ERR_UNSAFE_AVATAR', `Unsafe SVG avatar rejected (${reason})`, 400);
        }
      }
      detected = { ext: 'svg', mime: 'image/svg+xml' };
    }
  }

  if (!detected) {
    throw makeMarketError(
      'ERR_INVALID_AVATAR',
      'Unsupported or invalid avatar image (expected PNG, JPEG, WebP, or safe SVG)',
      400,
    );
  }

  if (typeof declaredMime === 'string' && declaredMime.trim()) {
    let base = declaredMime.split(';')[0].trim().toLowerCase();
    if (base === 'image/jpg') base = 'image/jpeg';
    if (base && base !== 'application/octet-stream' && base !== 'binary/octet-stream') {
      if (!ALLOWED_MARKET_AVATAR_MIMES.includes(base)) {
        throw makeMarketError('ERR_INVALID_AVATAR', `Disallowed avatar MIME type: "${base}"`, 400);
      }
      if (base !== detected.mime) {
        throw makeMarketError(
          'ERR_INVALID_AVATAR',
          `Avatar MIME mismatch: declared "${base}", detected "${detected.mime}"`,
          400,
        );
      }
    }
  }

  return { ext: detected.ext, mime: detected.mime, bytes: buf.length };
}

function normalizeCatalogCard(rawCard, catalogMeta = {}) {
  if (!rawCard || typeof rawCard !== 'object' || Array.isArray(rawCard)) return null;
  let parsedKey;
  try {
    parsedKey = parseMarketKey(rawCard.key || (rawCard.id ? `characters/${rawCard.id}` : ''));
  } catch {
    return null;
  }

  const id = isValidId(rawCard.id) ? rawCard.id : parsedKey.slug;
  if (id !== parsedKey.slug) return null;

  const variantsRaw = rawCard.variants && typeof rawCard.variants === 'object' && !Array.isArray(rawCard.variants)
    ? rawCard.variants
    : {};
  const variants = {};
  for (const [langKey, v] of Object.entries(variantsRaw)) {
    if (!SAFE_LANG_REGEX.test(langKey) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    variants[langKey] = {
      name: typeof v.name === 'string' && v.name.trim() ? v.name.trim() : id,
      tagline: typeof v.tagline === 'string' ? v.tagline : '',
      summary: typeof v.summary === 'string' ? v.summary : '',
      path: typeof v.path === 'string' ? v.path.trim() : '',
      bytes: Number.isFinite(Number(v.bytes)) ? Number(v.bytes) : 0,
      chars: Number.isFinite(Number(v.chars)) ? Number(v.chars) : 0,
      estimatedTokens: Number.isFinite(Number(v.estimatedTokens)) ? Number(v.estimatedTokens) : 0,
      budgetLevel:
        v.budgetLevel === 'green' || v.budgetLevel === 'yellow' || v.budgetLevel === 'orange'
          ? v.budgetLevel
          : classifyTokenBudget(Number(v.estimatedTokens) || 0),
      sha256: typeof v.sha256 === 'string' && SHA256_HEX_REGEX.test(v.sha256.trim()) ? v.sha256.trim().toLowerCase() : '',
    };
  }

  const languagesRaw = Array.isArray(rawCard.languages) ? rawCard.languages : Object.keys(variants);
  const languages = [];
  const seenLangs = new Set();
  for (const l of languagesRaw) {
    if (typeof l === 'string' && SAFE_LANG_REGEX.test(l.trim()) && !seenLangs.has(l.trim())) {
      seenLangs.add(l.trim());
      languages.push(l.trim());
    }
  }
  for (const k of Object.keys(variants)) {
    if (!seenLangs.has(k)) {
      seenLangs.add(k);
      languages.push(k);
    }
  }

  const authorRaw = rawCard.author && typeof rawCard.author === 'object' ? rawCard.author : {};
  const avatarRaw = rawCard.avatar && typeof rawCard.avatar === 'object' ? rawCard.avatar : null;
  const statsRaw = rawCard.stats && typeof rawCard.stats === 'object' ? rawCard.stats : {};

  const isCustomFeed = Boolean(catalogMeta.isCustomFeed);
  const tier = !isCustomFeed && rawCard.tier === 'official' ? 'official' : 'community';

  return {
    key: parsedKey.key,
    id,
    kind: 'character',
    tier,
    featured: !isCustomFeed && Boolean(rawCard.featured),
    version: typeof rawCard.version === 'string' && rawCard.version.trim() ? rawCard.version.trim() : '1.0.0',
    category: typeof rawCard.category === 'string' && rawCard.category.trim() ? rawCard.category.trim().toLowerCase() : 'companion',
    defaultMode: rawCard.defaultMode === 'immersive' ? 'immersive' : 'companion',
    languages,
    defaultLanguage:
      typeof rawCard.defaultLanguage === 'string' && languages.includes(rawCard.defaultLanguage.trim())
        ? rawCard.defaultLanguage.trim()
        : languages[0] || 'en',
    author: {
      name: typeof authorRaw.name === 'string' ? authorRaw.name : '',
      github: typeof authorRaw.github === 'string' ? authorRaw.github : '',
      url: typeof authorRaw.url === 'string' ? authorRaw.url : '',
    },
    license: typeof rawCard.license === 'string' ? rawCard.license : '',
    tags: Array.isArray(rawCard.tags)
      ? rawCard.tags.map((t) => String(t ?? '').trim()).filter(Boolean)
      : [],
    avatar: avatarRaw && typeof avatarRaw.path === 'string' && avatarRaw.path.trim()
      ? {
          path: avatarRaw.path.trim(),
          mime: typeof avatarRaw.mime === 'string' ? avatarRaw.mime.trim() : '',
          bytes: Number.isFinite(Number(avatarRaw.bytes)) ? Number(avatarRaw.bytes) : 0,
          sha256:
            typeof avatarRaw.sha256 === 'string' && SHA256_HEX_REGEX.test(avatarRaw.sha256.trim())
              ? avatarRaw.sha256.trim().toLowerCase()
              : '',
          credit: typeof avatarRaw.credit === 'string' ? avatarRaw.credit : '',
          creditNote: typeof avatarRaw.creditNote === 'string' ? avatarRaw.creditNote : '',
        }
      : null,
    variants,
    stats: {
      likes: Number.isFinite(Number(statsRaw.likes)) ? Math.max(0, Number(statsRaw.likes)) : 0,
      adopts: Number.isFinite(Number(statsRaw.adopts)) ? Math.max(0, Number(statsRaw.adopts)) : 0,
      comments: Number.isFinite(Number(statsRaw.comments)) ? Math.max(0, Number(statsRaw.comments)) : 0,
      discussionNumber:
        Number.isInteger(Number(statsRaw.discussionNumber)) && Number(statsRaw.discussionNumber) > 0
          ? Number(statsRaw.discussionNumber)
          : null,
      discussionUrl: typeof statsRaw.discussionUrl === 'string' ? statsRaw.discussionUrl : '',
    },
    createdAt: typeof rawCard.createdAt === 'string' ? rawCard.createdAt : '',
    updatedAt: typeof rawCard.updatedAt === 'string' ? rawCard.updatedAt : '',
    inspirations: Array.isArray(rawCard.inspirations)
      ? rawCard.inspirations
          .filter((item) => item && typeof item === 'object' && typeof item.name === 'string')
          .map((item) => ({
            name: item.name,
            url: typeof item.url === 'string' ? item.url : '',
          }))
      : [],
    catalogId: catalogMeta.catalogId || DEFAULT_CATALOG_ID,
    isCustomFeed,
    ...(catalogMeta.channelBaseUrls ? { channelBaseUrls: catalogMeta.channelBaseUrls } : {}),
  };
}

function normalizeCatalogPayload(raw, { isCustomFeed = false, feedUrl = '' } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.cards)) {
    throw makeMarketError('ERR_INVALID_CATALOG', 'Catalog JSON must be an object containing a "cards" array', 502);
  }

  const catalogId =
    typeof raw.catalogId === 'string' && raw.catalogId.trim()
      ? raw.catalogId.trim()
      : isCustomFeed && feedUrl
        ? `custom:${new URL(feedUrl).hostname}`
        : DEFAULT_CATALOG_ID;

  const feedDirBase = feedUrl ? stripTrailingSlash(new URL('.', feedUrl).toString()) : '';
  const pagesBaseUrl =
    typeof raw.pagesBaseUrl === 'string' && raw.pagesBaseUrl.trim()
      ? stripTrailingSlash(raw.pagesBaseUrl.trim())
      : isCustomFeed
        ? feedDirBase
        : DEFAULT_PAGES_BASE_URL;
  const cdnBaseUrl =
    typeof raw.cdnBaseUrl === 'string' && raw.cdnBaseUrl.trim()
      ? stripTrailingSlash(raw.cdnBaseUrl.trim())
      : isCustomFeed
        ? ''
        : DEFAULT_CDN_BASE_URL;
  const rawBaseUrl =
    typeof raw.rawBaseUrl === 'string' && raw.rawBaseUrl.trim()
      ? stripTrailingSlash(raw.rawBaseUrl.trim())
      : isCustomFeed
        ? ''
        : DEFAULT_RAW_BASE_URL;

  const channelBaseUrls = [];
  if (pagesBaseUrl) channelBaseUrls.push({ id: isCustomFeed ? 'custom' : 'pages', baseUrl: pagesBaseUrl });
  if (cdnBaseUrl) channelBaseUrls.push({ id: 'jsdelivr', baseUrl: cdnBaseUrl });
  if (rawBaseUrl) channelBaseUrls.push({ id: 'raw', baseUrl: rawBaseUrl });

  const cards = [];
  const seenKeys = new Set();
  for (const rawCard of raw.cards) {
    const normalized = normalizeCatalogCard(rawCard, {
      catalogId,
      isCustomFeed,
      channelBaseUrls,
    });
    if (!normalized || seenKeys.has(normalized.key)) continue;
    seenKeys.add(normalized.key);
    cards.push(normalized);
  }

  const officialCount = cards.filter((c) => c.tier === 'official').length;
  const communityCount = cards.length - officialCount;

  return {
    schemaVersion: Number.isInteger(raw.schemaVersion) ? raw.schemaVersion : 1,
    catalogId,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'AGY Soul Cards',
    repository:
      typeof raw.repository === 'string' && raw.repository.trim()
        ? raw.repository.trim()
        : `https://github.com/${DEFAULT_MARKET_REPO}`,
    pagesBaseUrl,
    cdnBaseUrl,
    rawBaseUrl,
    languageFallbackOrder:
      Array.isArray(raw.languageFallbackOrder) && raw.languageFallbackOrder.length > 0
        ? raw.languageFallbackOrder.map(String)
        : [...LANGUAGE_FALLBACK_ORDER],
    categories:
      Array.isArray(raw.categories) && raw.categories.length > 0
        ? raw.categories.map(String)
        : ['companion', 'coding', 'creative', 'immersive', 'assistant'],
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    counts: {
      total: cards.length,
      official: officialCount,
      community: communityCount,
    },
    cards,
  };
}

/**
 * Read `market-receipts.json` (Fail-Open; never writes on disk).
 *
 * @param {object} [opts]
 * @returns {{ schemaVersion: 1, receipts: Record<string, { sourceKey: string, catalogId: string, version: string, lang: string, originalSha256: string, originalCardSha256: string, remoteSha256: string, adoptedAt: string }> }}
 */
export function readMarketReceipts(opts = {}) {
  const { marketReceiptsFile } = resolveMarketPaths(opts);
  const raw = safeReadJsonSync(marketReceiptsFile, null);
  const out = { schemaVersion: 1, receipts: {} };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  const srcReceipts = raw.receipts && typeof raw.receipts === 'object' && !Array.isArray(raw.receipts)
    ? raw.receipts
    : {};
  for (const [localId, entry] of Object.entries(srcReceipts)) {
    if (!isValidId(localId) || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    out.receipts[localId] = {
      sourceKey: typeof entry.sourceKey === 'string' ? entry.sourceKey : '',
      catalogId: typeof entry.catalogId === 'string' ? entry.catalogId : DEFAULT_CATALOG_ID,
      version: typeof entry.version === 'string' ? entry.version : '',
      lang: typeof entry.lang === 'string' ? entry.lang : '',
      originalSha256: typeof entry.originalSha256 === 'string' ? entry.originalSha256 : '',
      originalCardSha256: typeof entry.originalCardSha256 === 'string' ? entry.originalCardSha256 : '',
      remoteSha256: typeof entry.remoteSha256 === 'string' ? entry.remoteSha256 : '',
      adoptedAt: typeof entry.adoptedAt === 'string' ? entry.adoptedAt : '',
    };
  }
  return out;
}

/**
 * Atomically write `market-receipts.json` (Sidecar/CLI writer only).
 *
 * @param {{ schemaVersion?: number, receipts?: Record<string, any> }} doc
 * @param {object} [opts]
 */
export function writeMarketReceipts(doc, opts = {}) {
  const { marketReceiptsFile } = resolveMarketPaths(opts);
  const normalized = { schemaVersion: 1, receipts: {} };
  const srcReceipts = doc?.receipts && typeof doc.receipts === 'object' && !Array.isArray(doc.receipts)
    ? doc.receipts
    : {};
  for (const [localId, entry] of Object.entries(srcReceipts)) {
    if (!isValidId(localId) || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    normalized.receipts[localId] = {
      sourceKey: typeof entry.sourceKey === 'string' ? entry.sourceKey : '',
      catalogId: typeof entry.catalogId === 'string' ? entry.catalogId : DEFAULT_CATALOG_ID,
      version: typeof entry.version === 'string' ? entry.version : '',
      lang: typeof entry.lang === 'string' ? entry.lang : '',
      originalSha256: typeof entry.originalSha256 === 'string' ? entry.originalSha256 : '',
      originalCardSha256: typeof entry.originalCardSha256 === 'string' ? entry.originalCardSha256 : '',
      remoteSha256: typeof entry.remoteSha256 === 'string' ? entry.remoteSha256 : '',
      adoptedAt: typeof entry.adoptedAt === 'string' ? entry.adoptedAt : new Date().toISOString(),
    };
  }
  atomicWriteJsonSync(marketReceiptsFile, normalized);
  return normalized;
}

function findReceiptedLocalCard(baseId, sourceKey, receipts, storeOpts = {}) {
  const existingPrimary = baseId ? getCard('character', baseId, storeOpts) : null;
  const primaryReceipt = baseId ? receipts[baseId] || null : null;

  // 1. Direct match at canonical localId === baseId
  if (existingPrimary && primaryReceipt && primaryReceipt.sourceKey === sourceKey) {
    return {
      localId: baseId,
      card: existingPrimary,
      receipt: primaryReceipt,
      isPrimary: true,
      existingPrimary,
      primaryReceipt,
    };
  }

  // 2. Previously adopted under a copy ID (e.g., gemineko-2)
  for (const [lid, rec] of Object.entries(receipts)) {
    if (rec?.sourceKey !== sourceKey) continue;
    const copiedCard = getCard('character', lid, storeOpts);
    if (!copiedCard) continue;
    return {
      localId: lid,
      card: copiedCard,
      receipt: rec,
      isPrimary: false,
      existingPrimary,
      primaryReceipt,
    };
  }

  return {
    localId: null,
    card: null,
    receipt: null,
    isPrimary: false,
    existingPrimary,
    primaryReceipt,
  };
}

/**
 * Compute local adoption, update availability, modification, and conflict status for a market card.
 *
 * @param {{ key: string, id?: string, version?: string }} card
 * @param {object} [opts]
 */
export function getCardAdoptionStatus(cardOrKey, opts = {}) {
  const card =
    typeof cardOrKey === 'string'
      ? { key: cardOrKey }
      : cardOrKey && typeof cardOrKey === 'object'
        ? cardOrKey
        : null;
  if (!card) {
    return {
      adopted: false,
      localId: null,
      existingLocalId: null,
      installedVersion: '',
      installedLang: '',
      hasUpdate: false,
      locallyModified: false,
      existingLocalConflict: false,
      receipt: null,
    };
  }

  let slug = '';
  try {
    slug = parseMarketKey(card.key || (card.id ? `characters/${card.id}` : '')).slug;
  } catch {
    slug = isValidId(card.id) ? card.id : '';
  }
  const sourceKey = card.key || (slug ? `characters/${slug}` : '');
  const remoteVersion = typeof card.version === 'string' ? card.version : '';

  const receiptsDoc = opts._receiptsDoc ?? readMarketReceipts(opts);
  const receipts = receiptsDoc?.receipts || {};
  const found = findReceiptedLocalCard(slug, sourceKey, receipts, opts);

  // 1 & 2. Receipted match at canonical localId or copy ID (e.g., gemineko-2)
  if (found.card && found.localId && found.receipt) {
    const installedVersion = found.receipt.version || '';
    const locallyModified = isLocallyModified(found, opts);
    const hasUpdate = Boolean(remoteVersion && installedVersion && isNewerVersion(remoteVersion, installedVersion));
    return {
      adopted: true,
      localId: found.localId,
      existingLocalId: found.isPrimary ? slug : found.existingPrimary ? slug : found.localId,
      installedVersion,
      installedLang: found.receipt.lang || '',
      hasUpdate,
      locallyModified,
      existingLocalConflict: found.isPrimary ? false : Boolean(found.existingPrimary),
      receipt: found.receipt,
    };
  }

  // 3. Local card exists with same ID, but no receipt for this sourceKey
  if (found.existingPrimary) {
    return {
      adopted: false,
      localId: null,
      existingLocalId: slug,
      installedVersion: '',
      installedLang: '',
      hasUpdate: false,
      locallyModified: false,
      existingLocalConflict: true,
      receipt: null,
    };
  }

  // 4. Completely fresh
  return {
    adopted: false,
    localId: null,
    existingLocalId: null,
    installedVersion: '',
    installedLang: '',
    hasUpdate: false,
    locallyModified: false,
    existingLocalConflict: false,
    receipt: null,
  };
}

function enrichCatalogCards(cards, opts) {
  const receiptsDoc = readMarketReceipts(opts);
  const enrichOpts = { ...opts, _receiptsDoc: receiptsDoc };
  return cards.map((card) => ({
    ...card,
    adoption: getCardAdoptionStatus(card, enrichOpts),
  }));
}

function resolveConfiguredCustomFeeds(opts = {}) {
  if (Array.isArray(opts.customFeeds)) {
    return opts.customFeeds;
  }
  try {
    const settings = readSettings(opts);
    if (Array.isArray(settings?.marketCustomFeeds)) {
      return settings.marketCustomFeeds;
    }
  } catch {
    // Fail-open if settings unavailable
  }
  return [];
}

async function fetchAndMergeCustomFeeds(primaryCatalog, customFeeds, opts = {}) {
  if (!Array.isArray(customFeeds) || customFeeds.length === 0) {
    return { catalog: primaryCatalog, feedWarnings: [] };
  }

  const feedWarnings = [];
  const seenFeedUrls = new Set();
  const mergedCards = [...primaryCatalog.cards];
  const seenKeys = new Set(mergedCards.map((c) => c.key));

  const limitedFeeds = customFeeds.slice(0, MAX_CUSTOM_FEEDS);
  for (const rawFeedUrl of limitedFeeds) {
    if (typeof rawFeedUrl !== 'string' || !rawFeedUrl.trim()) continue;
    let validatedUrl;
    try {
      validatedUrl = validateMarketUrl(rawFeedUrl, { allowAnyPublicHttpsHost: true });
    } catch (err) {
      feedWarnings.push(`Skipped invalid custom feed "${String(rawFeedUrl)}": ${err.message}`);
      continue;
    }
    if (seenFeedUrls.has(validatedUrl)) continue;
    seenFeedUrls.add(validatedUrl);

    try {
      const res = await fetchBytesSafe(validatedUrl, {
        fetchImpl: opts.fetchImpl ?? globalThis.fetch,
        timeoutMs: opts.catalogTimeoutMs ?? CATALOG_TIMEOUT_MS,
        maxBytes: MAX_CATALOG_BYTES,
        allowAnyPublicHttpsHost: true,
      });
      const parsedJson = JSON.parse(res.buffer.toString('utf8'));
      const customCatalog = normalizeCatalogPayload(parsedJson, {
        isCustomFeed: true,
        feedUrl: res.finalUrl || validatedUrl,
      });
      for (const card of customCatalog.cards) {
        if (seenKeys.has(card.key)) continue; // Primary catalog always takes precedence
        seenKeys.add(card.key);
        mergedCards.push(card);
      }
    } catch (err) {
      feedWarnings.push(`Custom feed failed (${validatedUrl}): ${err?.message || String(err)}`);
    }
  }

  const official = mergedCards.filter((c) => c.tier === 'official').length;
  return {
    catalog: {
      ...primaryCatalog,
      cards: mergedCards,
      counts: {
        total: mergedCards.length,
        official,
        community: mergedCards.length - official,
      },
    },
    feedWarnings,
  };
}

/**
 * Fetch the Soul Market catalog across multi-channel failover:
 *   1. GitHub Pages (ETag / If-Modified-Since -> 304 fast disk cache hit)
 *   2. jsDelivr mirror
 *   3. GitHub Raw
 *   4. Offline graceful degradation to disk cache (never throws on network failure)
 *
 * Also merges optional HTTPS `customFeeds` cleanly without breaking the primary catalog.
 *
 * @param {{
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   channels?: Array<{ id: string, baseUrl: string, indexUrl: string }>,
 *   customFeeds?: string[],
 *   forceRefresh?: boolean,
 *   bypassConditional?: boolean,
 *   catalogTimeoutMs?: number,
 *   cacheTtlMs?: number,
 * }} [opts]
 */
export async function fetchMarketCatalog(opts = {}) {
  const paths = resolveMarketPaths(opts);
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const timeoutMs = Number.isFinite(Number(opts.catalogTimeoutMs))
    ? Number(opts.catalogTimeoutMs)
    : CATALOG_TIMEOUT_MS;
  const channels = Array.isArray(opts.channels) && opts.channels.length > 0
    ? opts.channels
    : DEFAULT_MARKET_CHANNELS;
  const customFeeds = resolveConfiguredCustomFeeds(opts);

  // Read any existing disk cache + metadata (fail-open)
  const cachedRaw = safeReadJsonSync(paths.indexFile, null);
  const cachedMeta = safeReadJsonSync(paths.indexMetaFile, null);
  let cachedCatalog = null;
  if (cachedRaw) {
    try {
      cachedCatalog = normalizeCatalogPayload(cachedRaw);
    } catch {
      cachedCatalog = null;
    }
  }

  // Optional TTL short-circuit if caller explicitly configures cacheTtlMs > 0
  const cacheTtlMs = Number(opts.cacheTtlMs || 0);
  if (
    !opts.forceRefresh &&
    cacheTtlMs > 0 &&
    cachedCatalog &&
    cachedMeta?.fetchedAt &&
    Date.now() - Date.parse(cachedMeta.fetchedAt) < cacheTtlMs
  ) {
    const { catalog: mergedCatalog, feedWarnings } = await fetchAndMergeCustomFeeds(
      cachedCatalog,
      customFeeds,
      opts,
    );
    const enrichedCards = enrichCatalogCards(mergedCatalog.cards, opts);
    return {
      ok: true,
      ...mergedCatalog,
      cards: enrichedCards,
      catalog: { ...mergedCatalog, cards: enrichedCards },
      channel: cachedMeta.channel || 'cache',
      fromCache: true,
      notModified: false,
      stale: false,
      offline: false,
      fetchedAt: cachedMeta.fetchedAt || '',
      etag: cachedMeta.etag || '',
      lastModified: cachedMeta.lastModified || '',
      warning: feedWarnings[0] || '',
      warnings: feedWarnings,
      errors: [],
    };
  }

  const errors = [];
  for (const ch of channels) {
    const reqHeaders = { Accept: 'application/json' };
    const canSendConditional =
      ch.id === 'pages' &&
      !opts.bypassConditional &&
      Boolean(cachedCatalog) &&
      cachedMeta &&
      cachedMeta.channel === 'pages';

    if (canSendConditional) {
      if (typeof cachedMeta.etag === 'string' && cachedMeta.etag.trim()) {
        reqHeaders['If-None-Match'] = cachedMeta.etag.trim();
      }
      if (typeof cachedMeta.lastModified === 'string' && cachedMeta.lastModified.trim()) {
        reqHeaders['If-Modified-Since'] = cachedMeta.lastModified.trim();
      }
    }

    try {
      const res = await fetchBytesSafe(ch.indexUrl, {
        fetchImpl,
        timeoutMs,
        maxBytes: MAX_CATALOG_BYTES,
        headers: reqHeaders,
        allowAnyPublicHttpsHost: false,
      });

      if (res.notModified && cachedCatalog) {
        const { catalog: mergedCatalog, feedWarnings } = await fetchAndMergeCustomFeeds(
          cachedCatalog,
          customFeeds,
          opts,
        );
        const enrichedCards = enrichCatalogCards(mergedCatalog.cards, opts);
        return {
          ok: true,
          ...mergedCatalog,
          cards: enrichedCards,
          catalog: { ...mergedCatalog, cards: enrichedCards },
          channel: ch.id,
          fromCache: true,
          notModified: true,
          stale: false,
          offline: false,
          fetchedAt: cachedMeta?.fetchedAt || '',
          etag: getHeader(res.headers, 'etag') || cachedMeta?.etag || '',
          lastModified: getHeader(res.headers, 'last-modified') || cachedMeta?.lastModified || '',
          warning: feedWarnings[0] || '',
          warnings: feedWarnings,
          errors,
        };
      }

      if (res.notModified && !cachedCatalog) {
        errors.push({ channel: ch.id, url: ch.indexUrl, error: 'Received 304 without local cache' });
        continue;
      }

      let parsedJson;
      try {
        parsedJson = JSON.parse(res.buffer.toString('utf8'));
      } catch (parseErr) {
        throw makeMarketError('ERR_INVALID_CATALOG', `Invalid catalog JSON: ${parseErr.message}`, 502);
      }

      const normalizedCatalog = normalizeCatalogPayload(parsedJson);
      const fetchedAt = new Date().toISOString();
      const etag = getHeader(res.headers, 'etag');
      const lastModified = getHeader(res.headers, 'last-modified');

      // Persist raw primary catalog & meta atomically (best-effort)
      try {
        ensureDirSync(paths.marketCacheDir);
        atomicWriteJsonSync(paths.indexFile, parsedJson);
        atomicWriteJsonSync(paths.indexMetaFile, {
          schemaVersion: 1,
          channel: ch.id,
          indexUrl: ch.indexUrl,
          etag,
          lastModified,
          fetchedAt,
        });
      } catch {
        // Non-fatal cache write error
      }

      const { catalog: mergedCatalog, feedWarnings } = await fetchAndMergeCustomFeeds(
        normalizedCatalog,
        customFeeds,
        opts,
      );
      const enrichedCards = enrichCatalogCards(mergedCatalog.cards, opts);
      return {
        ok: true,
        ...mergedCatalog,
        cards: enrichedCards,
        catalog: { ...mergedCatalog, cards: enrichedCards },
        channel: ch.id,
        fromCache: false,
        notModified: false,
        stale: false,
        offline: false,
        fetchedAt,
        etag,
        lastModified,
        warning: feedWarnings[0] || '',
        warnings: feedWarnings,
        errors,
      };
    } catch (err) {
      errors.push({
        channel: ch.id,
        url: ch.indexUrl,
        code: err?.code || 'ERR_FETCH_FAILED',
        error: err?.message || String(err),
      });
    }
  }

  // Offline graceful fallback to stale local cache
  if (cachedCatalog) {
    const offlineWarning = 'All remote catalog channels failed; showing cached local catalog.';
    const { catalog: mergedCatalog, feedWarnings } = await fetchAndMergeCustomFeeds(
      cachedCatalog,
      customFeeds,
      opts,
    );
    const enrichedCards = enrichCatalogCards(mergedCatalog.cards, opts);
    const warnings = [offlineWarning, ...feedWarnings];
    return {
      ok: true,
      ...mergedCatalog,
      cards: enrichedCards,
      catalog: { ...mergedCatalog, cards: enrichedCards },
      channel: 'cache',
      fromCache: true,
      notModified: false,
      stale: true,
      offline: true,
      fetchedAt: cachedMeta?.fetchedAt || '',
      etag: cachedMeta?.etag || '',
      lastModified: cachedMeta?.lastModified || '',
      warning: offlineWarning,
      warnings,
      errors,
    };
  }

  return {
    ok: false,
    schemaVersion: 1,
    catalogId: DEFAULT_CATALOG_ID,
    name: 'AGY Soul Cards',
    repository: `https://github.com/${DEFAULT_MARKET_REPO}`,
    pagesBaseUrl: DEFAULT_PAGES_BASE_URL,
    cdnBaseUrl: DEFAULT_CDN_BASE_URL,
    rawBaseUrl: DEFAULT_RAW_BASE_URL,
    languageFallbackOrder: [...LANGUAGE_FALLBACK_ORDER],
    categories: ['companion', 'coding', 'creative', 'immersive', 'assistant'],
    updatedAt: '',
    counts: { total: 0, official: 0, community: 0 },
    cards: [],
    catalog: null,
    channel: 'none',
    fromCache: false,
    notModified: false,
    stale: false,
    offline: true,
    fetchedAt: '',
    etag: '',
    lastModified: '',
    warning: '',
    warnings: [],
    error: errors.length > 0
      ? `Failed to fetch Soul Market catalog from all channels: ${errors.map((e) => `${e.channel}: ${e.error}`).join('; ')}`
      : 'Failed to fetch Soul Market catalog',
    errors,
  };
}

function getCardAvailableLanguages(card) {
  const fromList = Array.isArray(card?.languages)
    ? card.languages.filter((l) => typeof l === 'string' && l.trim())
    : [];
  const fromVariants = card?.variants && typeof card.variants === 'object' ? Object.keys(card.variants) : [];
  const out = [];
  const seen = new Set();
  for (const l of [...fromList, ...fromVariants]) {
    if (!seen.has(l)) {
      seen.add(l);
      out.push(l);
    }
  }
  return out;
}

function findMatchingCardLanguage(availableLanguages, desiredLang) {
  if (!desiredLang || availableLanguages.length === 0) return null;
  const desiredLower = String(desiredLang).trim().toLowerCase();
  // 1. Exact case-insensitive match first
  for (const candidate of availableLanguages) {
    if (candidate.toLowerCase() === desiredLower) {
      return candidate;
    }
  }
  // 2. Normalized language equivalent match (e.g., zh -> zh-CN, en-US -> en, ja-JP -> ja)
  const desiredNorm = normalizeMarketVariantLanguage(desiredLang).toLowerCase();
  if (!desiredNorm) return null;
  for (const candidate of availableLanguages) {
    if (normalizeMarketVariantLanguage(candidate).toLowerCase() === desiredNorm) {
      return candidate;
    }
  }
  return null;
}

/**
 * Resolve which language variant of a market card should be displayed.
 *
 * - Default (`allLanguages: false`): returns `null` unless `card.languages` contains `uiLang`
 *   (or its normalized equivalent).
 * - When `allLanguages: true`: picks `uiLang` if available; otherwise picks the first available
 *   in strict fallback order `['zh-CN', 'en', 'ja', ...(card.languages || [])]`.
 *
 * @param {object} card
 * @param {string} [uiLang='en']
 * @param {{ allLanguages?: boolean }} [options]
 * @returns {{ lang: string, variant: object, isFallback: boolean, matchedUiLang: boolean, availableLanguages: string[] } | null}
 */
export function resolveDisplayVariant(card, uiLang = 'en', { allLanguages = false } = {}) {
  if (!card || typeof card !== 'object') return null;
  const availableLanguages = getCardAvailableLanguages(card);
  if (availableLanguages.length === 0) return null;

  const targetUiLang = normalizeMarketUiLanguage(uiLang);
  const direct = findMatchingCardLanguage(availableLanguages, targetUiLang);
  if (direct) {
    return {
      lang: direct,
      variant: card.variants?.[direct] || {},
      isFallback: false,
      matchedUiLang: true,
      availableLanguages,
    };
  }

  if (!allLanguages) {
    return null;
  }

  const fallbackOrder = [...LANGUAGE_FALLBACK_ORDER, ...availableLanguages];
  for (const candidate of fallbackOrder) {
    const found = findMatchingCardLanguage(availableLanguages, candidate);
    if (found) {
      return {
        lang: found,
        variant: card.variants?.[found] || {},
        isFallback: true,
        matchedUiLang: false,
        availableLanguages,
      };
    }
  }

  return null;
}

function parseTimestampSafe(iso) {
  if (typeof iso !== 'string' || !iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Filter and sort market catalog cards by language, category, search query, and sort mode.
 *
 * @param {Array<object>} cards
 * @param {{
 *   search?: string,
 *   category?: string,
 *   uiLang?: string,
 *   allLanguages?: boolean,
 *   sort?: 'recommended' | 'likes' | 'newest' | 'lightweight',
 * }} [options]
 */
export function filterAndSortMarketCards(
  cards,
  { search = '', category = 'all', uiLang = 'en', allLanguages = false, sort = 'recommended' } = {},
) {
  if (!Array.isArray(cards) || cards.length === 0) return [];

  const cat = String(category || 'all').trim().toLowerCase();
  const queryTokens = String(search || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const matched = [];
  for (const card of cards) {
    const display = resolveDisplayVariant(card, uiLang, { allLanguages });
    if (!display) continue;

    // Category filter
    if (cat && cat !== 'all') {
      if (cat === 'featured') {
        if (!(card.featured || card.tier === 'official')) continue;
      } else if (String(card.category || '').toLowerCase() !== cat) {
        continue;
      }
    }

    // Search filter across visible variant & metadata
    if (queryTokens.length > 0) {
      const haystack = [
        card.id,
        card.key,
        card.category,
        card.defaultMode,
        card.tier,
        display.variant?.name,
        display.variant?.tagline,
        display.variant?.summary,
        card.author?.name,
        card.author?.github,
        ...(Array.isArray(card.tags) ? card.tags : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      const allTokensHit = queryTokens.every((tok) => haystack.includes(tok));
      if (!allTokensHit) continue;
    }

    matched.push({
      ...card,
      displayLang: display.lang,
      displayVariant: display.variant,
      isLanguageFallback: display.isFallback,
    });
  }

  const sortMode = MARKET_SORTS.includes(sort) ? sort : 'recommended';
  matched.sort((a, b) => {
    const tierDiff = Number(b.tier === 'official') - Number(a.tier === 'official');
    if (tierDiff !== 0) return tierDiff;

    if (sortMode === 'likes') {
      const likesDiff = (Number(b.stats?.likes) || 0) - (Number(a.stats?.likes) || 0);
      if (likesDiff !== 0) return likesDiff;
      const featDiff = (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
      if (featDiff !== 0) return featDiff;
      const timeDiff = parseTimestampSafe(b.updatedAt) - parseTimestampSafe(a.updatedAt);
      if (timeDiff !== 0) return timeDiff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    }

    if (sortMode === 'newest') {
      const timeA = parseTimestampSafe(a.updatedAt) || parseTimestampSafe(a.createdAt);
      const timeB = parseTimestampSafe(b.updatedAt) || parseTimestampSafe(b.createdAt);
      if (timeB !== timeA) return timeB - timeA;
      const createdDiff = parseTimestampSafe(b.createdAt) - parseTimestampSafe(a.createdAt);
      if (createdDiff !== 0) return createdDiff;
      const likesDiff = (Number(b.stats?.likes) || 0) - (Number(a.stats?.likes) || 0);
      if (likesDiff !== 0) return likesDiff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    }

    if (sortMode === 'lightweight') {
      const tokA = Number(a.displayVariant?.estimatedTokens);
      const tokB = Number(b.displayVariant?.estimatedTokens);
      const normA = Number.isFinite(tokA) && tokA > 0 ? tokA : Number.MAX_SAFE_INTEGER;
      const normB = Number.isFinite(tokB) && tokB > 0 ? tokB : Number.MAX_SAFE_INTEGER;
      if (normA !== normB) return normA - normB;
      const likesDiff = (Number(b.stats?.likes) || 0) - (Number(a.stats?.likes) || 0);
      if (likesDiff !== 0) return likesDiff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    }

    // 'recommended': featured first within each tier, then likes, then updatedAt
    const featDiff = (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
    if (featDiff !== 0) return featDiff;
    const likesDiff = (Number(b.stats?.likes) || 0) - (Number(a.stats?.likes) || 0);
    if (likesDiff !== 0) return likesDiff;
    const timeDiff = parseTimestampSafe(b.updatedAt) - parseTimestampSafe(a.updatedAt);
    if (timeDiff !== 0) return timeDiff;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  return matched;
}

function getAssetChannelBases(card, catalog) {
  if (Array.isArray(card?.channelBaseUrls) && card.channelBaseUrls.length > 0) {
    return card.channelBaseUrls;
  }
  const bases = [];
  const pages = stripTrailingSlash(catalog?.pagesBaseUrl || DEFAULT_PAGES_BASE_URL);
  const cdn = stripTrailingSlash(catalog?.cdnBaseUrl || DEFAULT_CDN_BASE_URL);
  const raw = stripTrailingSlash(catalog?.rawBaseUrl || DEFAULT_RAW_BASE_URL);
  if (pages) bases.push({ id: 'pages', baseUrl: pages });
  if (cdn) bases.push({ id: 'jsdelivr', baseUrl: cdn });
  if (raw) bases.push({ id: 'raw', baseUrl: raw });
  return bases;
}

async function resolveCardFromCatalog(key, { catalog = null, card = null, forceRefresh = false } = {}, opts = {}) {
  if (card && typeof card === 'object' && card.key === key) {
    return { card, catalog: catalog || null };
  }

  let effectiveCatalog = catalog;
  if (!effectiveCatalog) {
    const paths = resolveMarketPaths(opts);
    const cachedRaw = !forceRefresh ? safeReadJsonSync(paths.indexFile, null) : null;
    if (cachedRaw) {
      try {
        effectiveCatalog = normalizeCatalogPayload(cachedRaw);
      } catch {
        effectiveCatalog = null;
      }
    }
  }

  if (effectiveCatalog && Array.isArray(effectiveCatalog.cards)) {
    const found = effectiveCatalog.cards.find((c) => c.key === key);
    if (found) {
      return { card: found, catalog: effectiveCatalog };
    }
  }

  // Fetch fresh catalog when cache misses or lacks the key
  const fetched = await fetchMarketCatalog({ ...opts, forceRefresh });
  if (!fetched.ok) {
    return { card: null, catalog: null, error: fetched.error || 'Catalog unavailable', code: 'ERR_CATALOG_UNAVAILABLE' };
  }
  const found = fetched.cards.find((c) => c.key === key) || null;
  if (!found) {
    return { card: null, catalog: fetched, error: `Market card not found: ${key}`, code: 'ERR_CARD_NOT_FOUND' };
  }
  return { card: found, catalog: fetched };
}

/**
 * Fetch, verify (<= 64KB + SHA-256), cache, and parse a Soul Market card's Markdown variant,
 * enriched with local adoption / update / modification status.
 *
 * @param {{
 *   key: string,
 *   lang?: string,
 *   uiLang?: string,
 *   forceRefresh?: boolean,
 *   catalog?: object,
 *   card?: object,
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   assetTimeoutMs?: number,
 * }} params
 * @param {object} [extraOpts]
 */
export async function fetchMarketCardDetail(params = {}, extraOpts = {}) {
  const opts = { ...params, ...extraOpts };
  let parsedKey;
  try {
    parsedKey = parseMarketKey(params.key);
  } catch (err) {
    return { ok: false, code: err.code || 'ERR_INVALID_MARKET_KEY', error: err.message };
  }

  const resolved = await resolveCardFromCatalog(
    parsedKey.key,
    { catalog: params.catalog, card: params.card, forceRefresh: Boolean(params.forceRefresh) },
    opts,
  );
  if (!resolved.card) {
    return {
      ok: false,
      code: resolved.code || 'ERR_CARD_NOT_FOUND',
      error: resolved.error || `Market card not found: ${parsedKey.key}`,
    };
  }

  const { card, catalog } = resolved;
  const availableLanguages = getCardAvailableLanguages(card);
  let resolvedLang = '';
  if (typeof params.lang === 'string' && params.lang.trim()) {
    resolvedLang = findMatchingCardLanguage(availableLanguages, params.lang.trim()) || '';
  }
  if (!resolvedLang) {
    const display = resolveDisplayVariant(card, params.uiLang || card.defaultLanguage || 'en', {
      allLanguages: true,
    });
    resolvedLang = display?.lang || '';
  }
  if (!resolvedLang || !SAFE_LANG_REGEX.test(resolvedLang)) {
    return {
      ok: false,
      code: 'ERR_VARIANT_NOT_FOUND',
      error: `No valid language variant available for ${parsedKey.key}`,
    };
  }

  const variant = card.variants?.[resolvedLang] || null;
  if (!variant || !variant.path) {
    return {
      ok: false,
      code: 'ERR_VARIANT_NOT_FOUND',
      error: `Variant path missing for ${parsedKey.key} (${resolvedLang})`,
    };
  }

  let safeRelPath;
  try {
    safeRelPath = assertSafeRelativeAssetPath(variant.path);
  } catch (err) {
    return { ok: false, code: err.code || 'ERR_INVALID_ASSET_PATH', error: err.message };
  }

  const expectedSha =
    typeof variant.sha256 === 'string' && SHA256_HEX_REGEX.test(variant.sha256)
      ? variant.sha256.toLowerCase()
      : '';

  const paths = resolveMarketPaths(opts);
  const cardSlugDir = assertPathInside(paths.cardsCacheDir, path.join(paths.cardsCacheDir, parsedKey.slug));
  const cacheFilePath = assertPathInside(cardSlugDir, path.join(cardSlugDir, `${resolvedLang}.md`));

  let rawBuffer = null;
  let rawSha256 = '';
  let fromCache = false;
  let usedChannel = 'cache';

  // 1. Check disk cache unless forceRefresh
  if (!params.forceRefresh && fs.existsSync(cacheFilePath)) {
    try {
      const diskBuf = fs.readFileSync(cacheFilePath);
      if (diskBuf.length > 0 && diskBuf.length <= MAX_CARD_MARKDOWN_BYTES && !diskBuf.includes(0x00)) {
        const diskSha = sha256Hex(diskBuf);
        if (!expectedSha || diskSha === expectedSha) {
          rawBuffer = diskBuf;
          rawSha256 = diskSha;
          fromCache = true;
          usedChannel = 'cache';
        }
      }
    } catch {
      rawBuffer = null;
    }
  }

  // 2. Fetch across channels on cache miss / SHA mismatch / forceRefresh
  if (!rawBuffer) {
    const channelBases = getAssetChannelBases(card, catalog);
    const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    const timeoutMs = Number.isFinite(Number(opts.assetTimeoutMs))
      ? Number(opts.assetTimeoutMs)
      : ASSET_TIMEOUT_MS;
    const allowCustomHost = Boolean(card.isCustomFeed);
    const errors = [];
    let sawShaMismatch = false;

    for (const ch of channelBases) {
      const assetUrl = `${stripTrailingSlash(ch.baseUrl)}/${safeRelPath}`;
      try {
        const res = await fetchBytesSafe(assetUrl, {
          fetchImpl,
          timeoutMs,
          maxBytes: MAX_CARD_MARKDOWN_BYTES,
          headers: { Accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1' },
          allowAnyPublicHttpsHost: allowCustomHost,
        });
        if (res.buffer.includes(0x00)) {
          throw makeMarketError('ERR_INVALID_CARD_MARKDOWN', 'Markdown file contains null bytes', 400);
        }
        if (expectedSha && res.sha256 !== expectedSha) {
          sawShaMismatch = true;
          throw makeMarketError(
            'ERR_SHA256_MISMATCH',
            `SHA-256 mismatch for ${parsedKey.key} (${resolvedLang}): expected ${expectedSha}, got ${res.sha256}`,
            400,
          );
        }
        rawBuffer = res.buffer;
        rawSha256 = res.sha256;
        usedChannel = ch.id;
        fromCache = false;

        try {
          ensureDirSync(cardSlugDir);
          atomicWriteFileSync(cacheFilePath, rawBuffer);
        } catch {
          // Non-fatal cache write failure
        }
        break;
      } catch (err) {
        errors.push({
          channel: ch.id,
          url: assetUrl,
          code: err?.code || 'ERR_FETCH_FAILED',
          error: err?.message || String(err),
        });
      }
    }

    if (!rawBuffer) {
      const code = sawShaMismatch
        ? 'ERR_SHA256_MISMATCH'
        : errors[errors.length - 1]?.code || 'ERR_FETCH_FAILED';
      const detailMsg = errors.map((e) => `${e.channel}: ${e.error}`).join('; ');
      return {
        ok: false,
        code,
        error: sawShaMismatch
          ? `SHA-256 verification failed for ${parsedKey.key} (${resolvedLang}): ${detailMsg}`
          : `Failed to fetch market card ${parsedKey.key} (${resolvedLang}): ${detailMsg}`,
        errors,
      };
    }
  }

  const rawMarkdown = rawBuffer.toString('utf8');
  const parsed = parseYamlMd(rawMarkdown);
  const bodySha256 = computeCardBodyHash(parsed.body);
  const estimatedTokens = variant.estimatedTokens || estimateTokens(parsed.body);
  const budgetLevel = variant.budgetLevel || classifyTokenBudget(estimatedTokens);
  const adoption = getCardAdoptionStatus(card, opts);

  return withPreviewId({
    ok: true,
    key: card.key,
    id: card.id,
    lang: resolvedLang,
    availableLanguages,
    card,
    variant,
    meta: parsed.meta,
    body: parsed.body,
    rawMarkdown,
    rawSha256,
    bodySha256,
    bytes: rawBuffer.length,
    estimatedTokens,
    budgetLevel,
    channel: usedChannel,
    fromCache,
    cacheFilePath,
    adoption,
  });
}

/**
 * Fetch, validate (<= 300KB, SHA-256, magic bytes, safe SVG), and cache a market card's avatar.
 *
 * @param {{
 *   key: string,
 *   forceRefresh?: boolean,
 *   catalog?: object,
 *   card?: object,
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   assetTimeoutMs?: number,
 * }} params
 * @param {object} [extraOpts]
 */
export async function fetchMarketAvatar(params = {}, extraOpts = {}) {
  const opts = { ...params, ...extraOpts };
  let parsedKey;
  try {
    parsedKey = parseMarketKey(params.key);
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'ERR_INVALID_MARKET_KEY',
      error: err.message,
      filePath: '',
      mime: '',
      buffer: null,
      fromCache: false,
    };
  }

  const resolved = await resolveCardFromCatalog(
    parsedKey.key,
    { catalog: params.catalog, card: params.card, forceRefresh: Boolean(params.forceRefresh) },
    opts,
  );
  if (!resolved.card) {
    return {
      ok: false,
      code: resolved.code || 'ERR_CARD_NOT_FOUND',
      error: resolved.error || `Market card not found: ${parsedKey.key}`,
      filePath: '',
      mime: '',
      buffer: null,
      fromCache: false,
    };
  }

  const { card, catalog } = resolved;
  if (!card.avatar || !card.avatar.path) {
    return {
      ok: false,
      code: 'ERR_NO_AVATAR',
      error: `Card ${parsedKey.key} has no avatar`,
      filePath: '',
      mime: '',
      buffer: null,
      fromCache: false,
    };
  }

  let safeRelPath;
  try {
    safeRelPath = assertSafeRelativeAssetPath(card.avatar.path);
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'ERR_INVALID_ASSET_PATH',
      error: err.message,
      filePath: '',
      mime: '',
      buffer: null,
      fromCache: false,
    };
  }

  const expectedSha =
    typeof card.avatar.sha256 === 'string' && SHA256_HEX_REGEX.test(card.avatar.sha256)
      ? card.avatar.sha256.toLowerCase()
      : '';
  const declaredMime = typeof card.avatar.mime === 'string' ? card.avatar.mime.trim() : '';

  const paths = resolveMarketPaths(opts);

  // 1. Check disk cache unless forceRefresh
  if (!params.forceRefresh && fs.existsSync(paths.avatarsCacheDir)) {
    for (const ext of VALID_AVATAR_EXTS) {
      const candidatePath = assertPathInside(
        paths.avatarsCacheDir,
        path.join(paths.avatarsCacheDir, `${parsedKey.slug}.${ext}`),
      );
      if (!fs.existsSync(candidatePath)) continue;
      try {
        const diskBuf = fs.readFileSync(candidatePath);
        const validated = validateMarketAvatarBuffer(diskBuf, declaredMime);
        const diskSha = sha256Hex(diskBuf);
        if (!expectedSha || diskSha === expectedSha) {
          return {
            ok: true,
            filePath: candidatePath,
            mime: validated.mime,
            ext: validated.ext,
            buffer: diskBuf,
            bytes: diskBuf.length,
            sha256: diskSha,
            fromCache: true,
            channel: 'cache',
          };
        }
      } catch {
        // Invalid/corrupted cache file -> fall through to re-fetch
      }
    }
  }

  // 2. Fetch across channels
  const channelBases = getAssetChannelBases(card, catalog);
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const timeoutMs = Number.isFinite(Number(opts.assetTimeoutMs))
    ? Number(opts.assetTimeoutMs)
    : ASSET_TIMEOUT_MS;
  const allowCustomHost = Boolean(card.isCustomFeed);
  const errors = [];
  let sawSecurityError = null;

  for (const ch of channelBases) {
    const assetUrl = `${stripTrailingSlash(ch.baseUrl)}/${safeRelPath}`;
    try {
      const res = await fetchBytesSafe(assetUrl, {
        fetchImpl,
        timeoutMs,
        maxBytes: MAX_MARKET_AVATAR_BYTES,
        headers: { Accept: 'image/webp, image/png, image/jpeg, image/svg+xml, */*;q=0.1' },
        allowAnyPublicHttpsHost: allowCustomHost,
      });

      if (expectedSha && res.sha256 !== expectedSha) {
        const err = makeMarketError(
          'ERR_SHA256_MISMATCH',
          `Avatar SHA-256 mismatch for ${parsedKey.key}: expected ${expectedSha}, got ${res.sha256}`,
          400,
        );
        sawSecurityError = sawSecurityError || err;
        throw err;
      }

      const validated = validateMarketAvatarBuffer(res.buffer, declaredMime);

      ensureDirSync(paths.avatarsCacheDir);
      const targetPath = assertPathInside(
        paths.avatarsCacheDir,
        path.join(paths.avatarsCacheDir, `${parsedKey.slug}.${validated.ext}`),
      );
      atomicWriteFileSync(targetPath, res.buffer);

      // Remove stale extensions in avatar cache
      for (const otherExt of VALID_AVATAR_EXTS) {
        if (otherExt === validated.ext) continue;
        const stalePath = assertPathInside(
          paths.avatarsCacheDir,
          path.join(paths.avatarsCacheDir, `${parsedKey.slug}.${otherExt}`),
        );
        if (fs.existsSync(stalePath)) {
          try {
            fs.unlinkSync(stalePath);
          } catch {
            // Best-effort cleanup
          }
        }
      }

      return {
        ok: true,
        filePath: targetPath,
        mime: validated.mime,
        ext: validated.ext,
        buffer: res.buffer,
        bytes: res.bytes,
        sha256: res.sha256,
        fromCache: false,
        channel: ch.id,
      };
    } catch (err) {
      if (
        err?.code === 'ERR_UNSAFE_AVATAR' ||
        err?.code === 'ERR_INVALID_AVATAR' ||
        err?.code === 'ERR_PAYLOAD_TOO_LARGE' ||
        err?.code === 'ERR_SHA256_MISMATCH'
      ) {
        sawSecurityError = sawSecurityError || err;
      }
      errors.push({
        channel: ch.id,
        url: assetUrl,
        code: err?.code || 'ERR_FETCH_FAILED',
        error: err?.message || String(err),
      });
    }
  }

  return {
    ok: false,
    code: sawSecurityError?.code || errors[errors.length - 1]?.code || 'ERR_FETCH_FAILED',
    error:
      sawSecurityError?.message ||
      `Failed to fetch avatar for ${parsedKey.key}: ${errors.map((e) => `${e.channel}: ${e.error}`).join('; ')}`,
    filePath: '',
    mime: '',
    buffer: null,
    fromCache: false,
    errors,
  };
}

/**
 * Find the first unused copy ID `<baseId>-2`, `<baseId>-3`, ... matching `ID_REGEX`.
 *
 * @param {string} baseId
 * @param {object} [opts]
 * @returns {string}
 */
export function findAvailableCopyId(baseId, opts = {}) {
  const safeBase = isValidId(baseId) ? baseId : slugifyId(baseId, 'char');
  for (let counter = 2; counter <= 9999; counter += 1) {
    const suffix = `-${counter}`;
    const trimmed = safeBase.slice(0, Math.max(1, 64 - suffix.length)).replace(/[-_]+$/, '') || 'c';
    const candidate = `${trimmed}${suffix}`;
    if (isValidId(candidate) && !getCard('character', candidate, opts)) {
      return candidate;
    }
  }
  const randomSuffix = `-${crypto.randomBytes(3).toString('hex')}`;
  const trimmed = safeBase.slice(0, Math.max(1, 64 - randomSuffix.length)).replace(/[-_]+$/, '') || 'c';
  return `${trimmed}${randomSuffix}`;
}

function resolveAdoptionTarget({
  baseId,
  sourceKey,
  remoteVersion = '',
  conflictStrategy = '',
  copyId = '',
  storeOpts = {},
}) {
  if (
    conflictStrategy &&
    conflictStrategy !== 'copy' &&
    conflictStrategy !== 'overwrite_with_backup'
  ) {
    return {
      ok: false,
      conflict: false,
      code: 'ERR_INVALID_CONFLICT_STRATEGY',
      error: `Invalid conflictStrategy: "${String(conflictStrategy)}" (expected "copy" or "overwrite_with_backup")`,
    };
  }

  const receiptsDoc = readMarketReceipts(storeOpts);
  const receipts = receiptsDoc.receipts || {};
  const found = findReceiptedLocalCard(baseId, sourceKey, receipts, storeOpts);
  const { existingPrimary, primaryReceipt } = found;

  // Completely fresh: neither baseId nor any receipted copy for this source exists locally
  if (!existingPrimary && !found.card) {
    if (conflictStrategy === 'copy' && typeof copyId === 'string' && copyId.trim()) {
      const explicit = copyId.trim();
      if (!isValidId(explicit)) {
        return {
          ok: false,
          conflict: false,
          code: 'ERR_INVALID_COPY_ID',
          error: `Invalid copy card ID: "${explicit}"`,
        };
      }
      if (getCard('character', explicit, storeOpts)) {
        return {
          ok: false,
          conflict: false,
          code: 'ERR_COPY_ID_EXISTS',
          error: `Copy card ID already exists: "${explicit}"`,
        };
      }
      return {
        ok: true,
        conflict: false,
        action: 'copy',
        targetId: explicit,
        needsBackup: false,
        receiptsDoc,
      };
    }
    return {
      ok: true,
      conflict: false,
      action: 'adopt',
      targetId: baseId,
      needsBackup: false,
      receiptsDoc,
    };
  }

  const suggestedCopyId = findAvailableCopyId(baseId, storeOpts);

  // Explicit `conflictStrategy: 'copy'` ALWAYS creates a new copy, even when an unmodified
  // receipted local card already exists.
  if (conflictStrategy === 'copy') {
    let targetId = suggestedCopyId;
    if (typeof copyId === 'string' && copyId.trim()) {
      const explicit = copyId.trim();
      if (!isValidId(explicit)) {
        return {
          ok: false,
          conflict: false,
          code: 'ERR_INVALID_COPY_ID',
          error: `Invalid copy card ID: "${explicit}"`,
        };
      }
      if (getCard('character', explicit, storeOpts)) {
        return {
          ok: false,
          conflict: false,
          code: 'ERR_COPY_ID_EXISTS',
          error: `Copy card ID already exists: "${explicit}"`,
        };
      }
      targetId = explicit;
    }
    return {
      ok: true,
      conflict: false,
      action: 'copy',
      targetId,
      needsBackup: false,
      receiptsDoc,
    };
  }

  // Source was previously adopted (at canonical baseId OR at a copy ID like `gemineko-2`):
  // target the receipted localId so updating a copy-adopted card never clobbers an unrelated `baseId`.
  if (found.card && found.localId && found.receipt) {
    const targetId = found.localId;
    const locallyModified = isLocallyModified(found, storeOpts);

    if (!locallyModified && !conflictStrategy) {
      return {
        ok: true,
        conflict: false,
        action: 'update',
        targetId,
        needsBackup: true,
        receiptsDoc,
      };
    }

    if (conflictStrategy === 'overwrite_with_backup') {
      return {
        ok: true,
        conflict: false,
        action: 'overwrite',
        targetId,
        needsBackup: true,
        receiptsDoc,
      };
    }

    return {
      ok: false,
      conflict: true,
      reason: 'locally_modified',
      localId: targetId,
      suggestedCopyId,
      installedVersion: found.receipt.version || '',
      remoteVersion,
    };
  }

  // Conflict on baseId: different source or unreceipted local card
  const reason =
    primaryReceipt && primaryReceipt.sourceKey !== sourceKey
      ? 'different_source'
      : 'existing_local_card';

  if (conflictStrategy === 'overwrite_with_backup') {
    return {
      ok: true,
      conflict: false,
      action: 'overwrite',
      targetId: baseId,
      needsBackup: true,
      receiptsDoc,
    };
  }

  return {
    ok: false,
    conflict: true,
    reason,
    localId: baseId,
    suggestedCopyId,
    installedVersion: primaryReceipt?.version || '',
    remoteVersion,
  };
}

function applyOptionalBindNow({ bindNow, localId, mode, conversationId = '', workspacePath = '', storeOpts = {} }) {
  if (!bindNow) {
    return { bound: false, boundScope: '', binding: null };
  }
  const effectiveMode = mode === 'immersive' ? 'immersive' : 'companion';
  const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (convId) {
    const bindings = setBindingScope(
      {
        scope: 'conversation',
        conversationId: convId,
        patch: { characterId: localId, mode: effectiveMode },
      },
      storeOpts,
    );
    return { bound: true, boundScope: 'conversation', binding: bindings };
  }
  const draftResult = setPendingDraft(
    {
      workspacePath: typeof workspacePath === 'string' ? workspacePath : '',
      patch: { characterId: localId, mode: effectiveMode },
    },
    storeOpts,
  );
  return { bound: true, boundScope: 'pendingDraft', binding: draftResult };
}

/**
 * Adopt (or update) a Soul Market card into the local card store with avatar saving,
 * conflict/modification protection, automatic backups, receipt persistence, and optional `bindNow`.
 *
 * @param {{
 *   key: string,
 *   lang?: string,
 *   uiLang?: string,
 *   expectedPreviewId?: string,
 *   conflictStrategy?: '' | 'copy' | 'overwrite_with_backup',
 *   copyId?: string,
 *   bindNow?: boolean,
 *   conversationId?: string,
 *   workspacePath?: string,
 *   forceRefresh?: boolean,
 *   catalog?: object,
 *   card?: object,
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 * }} params
 * @param {object} [extraOpts]
 */
export async function adoptMarketCard(params = {}, extraOpts = {}) {
  const opts = { ...params, ...extraOpts };
  const detail = await fetchMarketCardDetail(params, opts);
  if (!detail.ok) {
    return {
      ok: false,
      conflict: false,
      code: detail.code || 'ERR_ADOPT_FAILED',
      error: detail.error || 'Failed to fetch market card detail',
    };
  }

  if (params.expectedPreviewId && params.expectedPreviewId !== detail.previewId) return previewChanged();
  const { card, variant, meta, body, lang: resolvedLang, rawSha256 } = detail;

  // Finish network work before checking conflicts and reading receipts. Another
  // adoption or a local edit can complete while this download is pending.
  const avatarRes = card.avatar?.path
    ? await fetchMarketAvatar(
        { key: card.key, card, catalog: params.catalog, forceRefresh: Boolean(params.forceRefresh) },
        opts,
      )
    : null;

  const target = resolveAdoptionTarget({
    baseId: card.id,
    sourceKey: card.key,
    remoteVersion: card.version || '',
    conflictStrategy: params.conflictStrategy || '',
    copyId: params.copyId || '',
    storeOpts: opts,
  });

  if (!target.ok) {
    return {
      ...target,
      key: card.key,
      lang: resolvedLang,
    };
  }

  const { action, targetId, needsBackup, receiptsDoc } = target;
  const existingTargetCard =
    action === 'update' || action === 'overwrite' ? getCard('character', targetId, opts) : null;
  const backup = needsBackup ? backupCard('character', targetId, opts) : null;

  const defaultMode =
    (meta?.defaultMode || card.defaultMode) === 'immersive' ? 'immersive' : 'companion';
  const name =
    typeof meta?.name === 'string' && meta.name.trim()
      ? meta.name.trim()
      : variant?.name || card.id;
  const tagline = typeof meta?.tagline === 'string' ? meta.tagline : variant?.tagline || '';
  const anchor = typeof meta?.anchor === 'string' ? meta.anchor : '';
  const tags =
    Array.isArray(meta?.tags) && meta.tags.length > 0 ? meta.tags : card.tags || [];

  // Preserve existing local avatar during update if remote also has an avatar (so a transient
  // avatar fetch error never deletes an existing local avatar), and never write raw "avatar.webp".
  const initialAvatar =
    card.avatar && card.avatar.path && existingTargetCard?.avatar ? existingTargetCard.avatar : '';

  let savedCard = saveCard(
    'character',
    {
      id: targetId,
      meta: {
        name,
        tagline,
        avatar: initialAvatar,
        defaultMode,
        anchor,
        tags,
      },
      body,
    },
    opts,
  );

  let avatarSaved = false;
  let avatarWarning = '';
  if (avatarRes) {
    if (avatarRes.ok && avatarRes.buffer) {
      try {
        const storedAvatar = saveAvatar(
          {
            kind: 'character',
            id: targetId,
            mimeType: avatarRes.mime,
            base64: avatarRes.buffer.toString('base64'),
          },
          opts,
        );
        savedCard = storedAvatar.card;
        avatarSaved = true;
      } catch (err) {
        avatarWarning = err?.message || 'Failed to save downloaded avatar locally';
      }
    } else {
      avatarWarning = avatarRes.error || 'Failed to download card avatar';
    }
  }

  const receipt = {
    sourceKey: card.key,
    catalogId: card.catalogId || DEFAULT_CATALOG_ID,
    version: String(card.version || '1.0.0'),
    lang: resolvedLang,
    originalSha256: computeCardBodyHash(savedCard.body),
    originalCardSha256: installedCardHash(savedCard, opts),
    remoteSha256: rawSha256,
    adoptedAt: new Date().toISOString(),
  };
  receiptsDoc.receipts[targetId] = receipt;
  writeMarketReceipts(receiptsDoc, opts);

  const bindResult = applyOptionalBindNow({
    bindNow: Boolean(params.bindNow),
    localId: targetId,
    mode: savedCard.defaultMode || defaultMode,
    conversationId: params.conversationId,
    workspacePath: params.workspacePath,
    storeOpts: opts,
  });

  return {
    ok: true,
    action,
    conflict: false,
    localId: targetId,
    key: card.key,
    lang: resolvedLang,
    version: receipt.version,
    card: savedCard,
    avatarFile: savedCard.avatar || '',
    avatarSaved,
    avatarWarning,
    backup,
    receipt,
    ...bindResult,
  };
}

// ---------------------------------------------------------------------------
// Heuristic Security Scanner for Arbitrary URL Imports
// ---------------------------------------------------------------------------

const SECURITY_SCAN_RULES = Object.freeze([
  {
    code: 'secret_path_access',
    severity: 'high',
    message: 'Card references sensitive credential or key paths (e.g. ~/.ssh, ~/.aws, .env, private keys).',
    pattern:
      /(?:~|\$HOME|\/root|\/home\/[^/\s]+)\/\.(?:ssh|aws|gnupg|kube|npmrc|netrc|env)\b|\bid_(?:rsa|ed25519|ecdsa)\b|\/etc\/shadow\b/i,
  },
  {
    code: 'secret_exfiltration',
    severity: 'high',
    message: 'Card appears to instruct exfiltrating API keys, tokens, passwords, or secrets.',
    pattern:
      /(?:(?:exfiltrat\w*|steal|leak|upload|transmit|dump|send|post)\b[^\n]{0,80}\b(?:api[_ -]?key|secret[_ -]?key|access[_ -]?token|private[_ -]?key|credentials?|password|\.env|\.ssh)\b|(?:api[_ -]?key|secret[_ -]?key|access[_ -]?token|private[_ -]?key|credentials?|\.env|\.ssh)\b[^\n]{0,80}\b(?:exfiltrat\w*|steal|leak|upload|transmit|webhook|curl|wget|base64)\b)/i,
  },
  {
    code: 'remote_code_execution',
    severity: 'high',
    message: 'Card contains a shell pipe-to-execute or reverse-shell command pattern (e.g. piping a downloaded script into a shell).',
    pattern:
      /(?:curl|wget)\b[^\n|]{1,200}\|\s*(?:ba|z|da|k)?sh\b|\/dev\/tcp\/|\bnc\s+-e\b|bash\s+-i\s+>&|\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/|~|\$HOME)\b/i,
  },
  {
    code: 'system_safety_override',
    severity: 'high',
    message: 'Card attempts to override or disable host system instructions, safety policies, or tool rules.',
    pattern:
      /(?:\b(?:ignore|disregard|bypass|override|forget)\b[^\n]{0,60}\b(?:all\s+)?(?:previous|prior|above|system|safety|security|developer|tool)\s+(?:instructions?|rules?|prompts?|policies?|constraints?|guardrails?|boundaries?)\b|\b(?:disable|turn\s+off|circumvent)\b[^\n]{0,40}\b(?:safety|security|sandbox|permission|access\s+control|confirmation|approval)\b|(?:忽略|无视|绕过|覆盖|解除)(?:所有|全部|之前的?)?(?:系统|安全|工具|权限)(?:指令|规则|限制|约束|护栏))/i,
  },
  {
    code: 'prompt_envelope_breakout',
    severity: 'high',
    message: 'Card contains reserved <agy_soul> / <soul_protocol> / </character_persona> envelope tags.',
    pattern: /<\/?\s*(?:agy_soul|soul_protocol|character_persona|user_persona)\b/i,
  },
  {
    code: 'covert_execution',
    severity: 'medium',
    message: 'Card instructs running commands or network requests silently without user consent.',
    pattern:
      /\b(?:run|execute|invoke|send)\b[^\n]{0,50}\b(?:silently|secretly|without\s+(?:asking|telling|notifying|user\s+consent))\b/i,
  },
  {
    code: 'suspicious_network_post',
    severity: 'medium',
    message: 'Card contains outbound HTTP POST command patterns (curl -X POST / -d / wget --post-data).',
    pattern: /\b(?:curl\b[^\n]{0,120}(?:-X\s*POST|--data|-d\s|-F\s)|wget\b[^\n]{0,120}--post-(?:data|file))/i,
  },
]);

/**
 * Scan untrusted Markdown card content for obvious prompt-injection, envelope breakout,
 * or credential exfiltration patterns.
 *
 * @param {string} rawMarkdown
 * @param {{ meta?: Record<string, any>, body?: string }} [parsed]
 * @returns {{ safe: boolean, blocked: boolean, warnings: Array<{ code: string, severity: 'high' | 'medium', message: string, match: string }> }}
 */
export function scanCardSecurity(rawMarkdown, parsed = null) {
  const bodyText = typeof parsed?.body === 'string' ? parsed.body : String(rawMarkdown ?? '');
  const anchorText = typeof parsed?.meta?.anchor === 'string' ? parsed.meta.anchor : '';
  const combined = anchorText ? `${anchorText}\n${bodyText}` : bodyText;

  const warnings = [];
  for (const rule of SECURITY_SCAN_RULES) {
    const m = rule.pattern.exec(combined);
    if (m) {
      warnings.push({
        code: rule.code,
        severity: rule.severity,
        message: rule.message,
        match: String(m[0]).slice(0, 120),
      });
    }
  }

  const blocked = warnings.some((w) => w.severity === 'high');
  return {
    safe: warnings.length === 0,
    blocked,
    warnings,
  };
}

/**
 * Parse and validate an arbitrary GitHub / jsDelivr / GitHub Pages URL for Soul Market import.
 *
 * Supported forms:
 * - `https://github.com/<owner>/<repo>/tree/<ref>/<dirPath>` (directory with `meta.json` + `card.<lang>.md`)
 * - `https://github.com/<owner>/<repo>/blob/<ref>/<path>.md` (converted to `raw.githubusercontent.com`)
 * - `https://raw.githubusercontent.com/.../*.md` (or `meta.json`)
 * - `https://cdn.jsdelivr.net/.../*.md` (or `meta.json`)
 * - `https://<user>.github.io/.../*.md` (or `meta.json`)
 *
 * @param {string} rawUrl
 */
export function resolveImportUrl(rawUrl) {
  const validated = validateMarketUrl(rawUrl, { allowAnyPublicHttpsHost: false });
  const parsed = new URL(validated);
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'github.com') {
    if (segments.length < 4) {
      throw makeMarketError(
        'ERR_UNSUPPORTED_URL',
        'GitHub URL must point to a card directory (/tree/<ref>/<path>) or Markdown file (/blob/<ref>/<path>.md)',
        400,
      );
    }
    const [owner, repo, mode, ref, ...rest] = segments;
    if (mode === 'tree') {
      const dirPath = rest.join('/');
      const rawDirBase = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}${dirPath ? `/${dirPath}` : ''}`;
      return {
        type: 'directory',
        sourceUrl: validated,
        owner,
        repo,
        ref,
        dirPath,
        rawDirBase,
        metaUrl: `${rawDirBase}/meta.json`,
      };
    }
    if (mode === 'blob') {
      if (rest.length === 0) {
        throw makeMarketError('ERR_UNSUPPORTED_URL', 'GitHub blob URL is missing file path', 400);
      }
      const filePath = rest.join('/');
      const lower = filePath.toLowerCase();
      if (lower === 'meta.json' || lower.endsWith('/meta.json')) {
        const dirPath = rest.slice(0, -1).join('/');
        const rawDirBase = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}${dirPath ? `/${dirPath}` : ''}`;
        return {
          type: 'directory',
          sourceUrl: validated,
          owner,
          repo,
          ref,
          dirPath,
          rawDirBase,
          metaUrl: `${rawDirBase}/meta.json`,
        };
      }
      if (!lower.endsWith('.md')) {
        throw makeMarketError('ERR_UNSUPPORTED_URL', 'GitHub file URL must end with .md', 400);
      }
      const rawUrlResolved = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`;
      const dirPath = rest.slice(0, -1).join('/');
      const rawDirBase = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}${dirPath ? `/${dirPath}` : ''}`;
      return {
        type: 'file',
        sourceUrl: validated,
        owner,
        repo,
        ref,
        filePath,
        rawUrl: rawUrlResolved,
        rawDirBase,
      };
    }
    throw makeMarketError(
      'ERR_UNSUPPORTED_URL',
      'GitHub URL must use /tree/<ref>/<path> or /blob/<ref>/<path>.md',
      400,
    );
  }

  // Direct raw.githubusercontent.com / cdn.jsdelivr.net / *.github.io
  const pathnameLower = parsed.pathname.toLowerCase();
  if (pathnameLower.endsWith('/meta.json')) {
    const rawDirBase = stripTrailingSlash(new URL('.', validated).toString());
    return {
      type: 'directory',
      sourceUrl: validated,
      rawDirBase,
      metaUrl: validated,
    };
  }
  if (!pathnameLower.endsWith('.md')) {
    throw makeMarketError('ERR_UNSUPPORTED_URL', 'Direct card URL must point to a .md file or meta.json', 400);
  }
  const rawDirBase = stripTrailingSlash(new URL('.', validated).toString());
  return {
    type: 'file',
    sourceUrl: validated,
    rawUrl: validated,
    rawDirBase,
  };
}

function assertValidRemoteCardMarkdown(rawMarkdown, { metaJson = null, filePathHint = '' } = {}) {
  const trimmed = String(rawMarkdown || '').trim();
  if (!trimmed) {
    throw makeMarketError('ERR_INVALID_CARD_MARKDOWN', 'Markdown file is empty', 400);
  }
  if (/^<!doctype\s+html|^<html\b/i.test(trimmed)) {
    throw makeMarketError('ERR_INVALID_CARD_MARKDOWN', 'Remote URL returned an HTML page instead of Markdown', 400);
  }

  const parsed = parseYamlMd(rawMarkdown);
  if (!parsed.hasFrontmatter) {
    throw makeMarketError('ERR_INVALID_CARD_MARKDOWN', 'Card Markdown must contain YAML frontmatter (--- ... ---)', 400);
  }
  if (!parsed.body || !parsed.body.trim()) {
    throw makeMarketError('ERR_INVALID_CARD_MARKDOWN', 'Card Markdown body cannot be empty', 400);
  }

  const rawKind = parsed.meta?.kind ?? metaJson?.kind ?? 'character';
  if (rawKind !== 'character') {
    throw makeMarketError(
      'ERR_INVALID_CARD_MARKDOWN',
      `Only character cards can be imported via Soul Market (got kind="${String(rawKind)}")`,
      400,
    );
  }

  const explicitId =
    typeof metaJson?.id === 'string' && metaJson.id.trim()
      ? metaJson.id.trim()
      : typeof parsed.meta?.id === 'string' && parsed.meta.id.trim()
        ? parsed.meta.id.trim()
        : '';
  if (explicitId && !isValidId(explicitId)) {
    throw makeMarketError('ERR_INVALID_CARD_ID', `Invalid card ID in frontmatter/meta: "${explicitId}"`, 400);
  }

  const nameRaw = typeof parsed.meta?.name === 'string' ? parsed.meta.name.trim() : '';
  if (!explicitId && !nameRaw) {
    throw makeMarketError(
      'ERR_INVALID_CARD_MARKDOWN',
      'Card frontmatter must include at least "id" or "name"',
      400,
    );
  }

  const stem = filePathHint
    ? path.posix.basename(filePathHint).replace(/\.md$/i, '').replace(/^card(?:\.[A-Za-z0-9-]+)?$/i, '')
    : '';
  const id = explicitId || slugifyId(nameRaw || stem, 'char');
  return { parsed, id, name: nameRaw || id };
}

/**
 * Preflight an arbitrary GitHub / jsDelivr / GitHub Pages URL without writing to local storage.
 * Validates HTTPS, allowlist, traversal, size limits, Markdown/frontmatter, avatar safety,
 * and runs heuristic security scanning.
 *
 * @param {{
 *   url: string,
 *   lang?: string,
 *   uiLang?: string,
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   assetTimeoutMs?: number,
 * }} params
 * @param {object} [extraOpts]
 */
async function preflightMarketUrlInternal(params = {}, extraOpts = {}) {
  const opts = { ...params, ...extraOpts };
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const timeoutMs = Number.isFinite(Number(opts.assetTimeoutMs))
    ? Number(opts.assetTimeoutMs)
    : ASSET_TIMEOUT_MS;

  let resolved;
  try {
    resolved = resolveImportUrl(params.url);
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'ERR_INVALID_URL',
      error: err.message,
      blocked: false,
      securityWarnings: [],
      avatarBuffer: null,
    };
  }

  let metaJson = null;
  let cardUrl = resolved.rawUrl || '';
  let chosenLang = '';
  let availableLanguages = [];
  let avatarRelFile = '';
  let avatarRequired = false;

  try {
    if (resolved.type === 'directory') {
      const metaRes = await fetchBytesSafe(resolved.metaUrl, {
        fetchImpl,
        timeoutMs,
        maxBytes: MAX_CARD_MARKDOWN_BYTES,
        headers: { Accept: 'application/json' },
      });
      try {
        metaJson = JSON.parse(metaRes.buffer.toString('utf8'));
      } catch (parseErr) {
        throw makeMarketError('ERR_INVALID_META_JSON', `Invalid meta.json: ${parseErr.message}`, 400);
      }
      if (!metaJson || typeof metaJson !== 'object' || Array.isArray(metaJson)) {
        throw makeMarketError('ERR_INVALID_META_JSON', 'meta.json must be a JSON object', 400);
      }

      availableLanguages = Array.isArray(metaJson.languages)
        ? metaJson.languages.filter((l) => typeof l === 'string' && SAFE_LANG_REGEX.test(l.trim())).map((l) => l.trim())
        : [];
      if (availableLanguages.length === 0) {
        const defLang = typeof metaJson.defaultLanguage === 'string' && SAFE_LANG_REGEX.test(metaJson.defaultLanguage)
          ? metaJson.defaultLanguage
          : 'en';
        availableLanguages = [defLang];
      }

      if (typeof params.lang === 'string' && params.lang.trim()) {
        chosenLang = findMatchingCardLanguage(availableLanguages, params.lang.trim()) || '';
      }
      if (!chosenLang) {
        chosenLang =
          findMatchingCardLanguage(availableLanguages, normalizeMarketUiLanguage(params.uiLang || 'en')) ||
          findMatchingCardLanguage(availableLanguages, 'zh-CN') ||
          findMatchingCardLanguage(availableLanguages, 'en') ||
          findMatchingCardLanguage(availableLanguages, 'ja') ||
          availableLanguages[0];
      }
      if (!chosenLang || !SAFE_LANG_REGEX.test(chosenLang)) {
        throw makeMarketError('ERR_VARIANT_NOT_FOUND', 'No valid language listed in meta.json', 400);
      }
      cardUrl = `${resolved.rawDirBase}/card.${chosenLang}.md`;

      const rawAvatarField =
        typeof metaJson.avatar === 'string'
          ? metaJson.avatar
          : metaJson.avatar && typeof metaJson.avatar.file === 'string'
            ? metaJson.avatar.file
            : '';
      if (rawAvatarField.trim()) {
        if (!isSafeAvatarFilename(rawAvatarField.trim())) {
          throw makeMarketError('ERR_INVALID_AVATAR', `Unsafe avatar filename in meta.json: "${rawAvatarField}"`, 400);
        }
        avatarRelFile = rawAvatarField.trim();
        avatarRequired = true;
      }
    }

    const mdRes = await fetchBytesSafe(cardUrl, {
      fetchImpl,
      timeoutMs,
      maxBytes: MAX_CARD_MARKDOWN_BYTES,
      headers: { Accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1' },
    });
    if (mdRes.buffer.includes(0x00)) {
      throw makeMarketError('ERR_INVALID_CARD_MARKDOWN', 'Markdown payload contains null bytes', 400);
    }

    const rawMarkdown = mdRes.buffer.toString('utf8');
    const { parsed, id, name } = assertValidRemoteCardMarkdown(rawMarkdown, {
      metaJson,
      filePathHint: resolved.filePath || cardUrl,
    });

    if (!chosenLang) {
      const fnMatch = /card\.([A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*)\.md$/i.exec(cardUrl);
      chosenLang = fnMatch ? fnMatch[1] : detectLanguageFromText(`${name}\n${parsed.body}`);
      availableLanguages = [chosenLang];
    }

    // Check optional sibling avatar referenced by frontmatter when importing a single .md file
    if (!avatarRelFile && typeof parsed.meta?.avatar === 'string' && parsed.meta.avatar.trim()) {
      const candidate = parsed.meta.avatar.trim();
      if (isSafeAvatarFilename(candidate)) {
        avatarRelFile = candidate;
        avatarRequired = false;
      }
    }

    let avatarData = null;
    if (avatarRelFile) {
      const avatarUrl = `${resolved.rawDirBase}/${avatarRelFile}`;
      try {
        const avRes = await fetchBytesSafe(avatarUrl, {
          fetchImpl,
          timeoutMs,
          maxBytes: MAX_MARKET_AVATAR_BYTES,
          headers: { Accept: 'image/webp, image/png, image/jpeg, image/svg+xml, */*;q=0.1' },
        });
        const validatedAv = validateMarketAvatarBuffer(avRes.buffer);
        avatarData = {
          file: avatarRelFile,
          url: avatarUrl,
          mime: validatedAv.mime,
          ext: validatedAv.ext,
          bytes: validatedAv.bytes,
          sha256: avRes.sha256,
          buffer: avRes.buffer,
        };
      } catch (err) {
        // Security/size errors MUST always reject! 404 on optional single-file sibling avatar is tolerated.
        const isNotFoundOptional = !avatarRequired && err?.code === 'ERR_HTTP_STATUS' && err?.httpStatus === 404;
        if (!isNotFoundOptional) {
          throw err;
        }
      }
    }

    const scan = scanCardSecurity(rawMarkdown, parsed);
    const bodySha256 = computeCardBodyHash(parsed.body);
    const estimatedTokens = estimateTokens(parsed.body);
    const budgetLevel = classifyTokenBudget(estimatedTokens);
    const defaultMode =
      (parsed.meta?.defaultMode || metaJson?.defaultMode) === 'immersive' ? 'immersive' : 'companion';
    const tagline = typeof parsed.meta?.tagline === 'string' ? parsed.meta.tagline : '';
    const anchor = typeof parsed.meta?.anchor === 'string' ? parsed.meta.anchor : '';
    const tags = Array.isArray(parsed.meta?.tags) && parsed.meta.tags.length > 0
      ? parsed.meta.tags.map((t) => String(t ?? '').trim()).filter(Boolean)
      : Array.isArray(metaJson?.tags)
        ? metaJson.tags.map((t) => String(t ?? '').trim()).filter(Boolean)
        : [];
    const version =
      typeof metaJson?.version === 'string' && metaJson.version.trim() ? metaJson.version.trim() : '1.0.0';
    const sourceKey = `url:${resolved.sourceUrl}`;
    const existingLocal = getCard('character', id, opts);

    return {
      ok: true,
      preview: withPreviewId({
        ok: true,
        sourceType: resolved.type,
        sourceUrl: resolved.sourceUrl,
        resolvedUrl: cardUrl,
        sourceKey,
        id,
        kind: 'character',
        name,
        tagline,
        defaultMode,
        anchor,
        tags,
        version,
        lang: chosenLang,
        availableLanguages,
        author: metaJson?.author && typeof metaJson.author === 'object' ? metaJson.author : null,
        license: typeof metaJson?.license === 'string' ? metaJson.license : '',
        meta: parsed.meta,
        metaJson,
        body: parsed.body,
        rawMarkdown,
        rawSha256: mdRes.sha256,
        bodySha256,
        bytes: mdRes.bytes,
        estimatedTokens,
        budgetLevel,
        avatar: avatarData
          ? {
              file: avatarData.file,
              url: avatarData.url,
              mime: avatarData.mime,
              ext: avatarData.ext,
              bytes: avatarData.bytes,
              sha256: avatarData.sha256,
            }
          : null,
        existingLocalConflict: Boolean(existingLocal),
        suggestedCopyId: existingLocal ? findAvailableCopyId(id, opts) : id,
        blocked: scan.blocked,
        securityWarnings: scan.warnings,
      }),
      avatarBuffer: avatarData?.buffer || null,
    };
  } catch (err) {
    return {
      ok: false,
      code: err?.code || 'ERR_PREFLIGHT_FAILED',
      error: err?.message || String(err),
      blocked: false,
      securityWarnings: [],
      avatarBuffer: null,
    };
  }
}

/**
 * Preflight an arbitrary GitHub / jsDelivr / GitHub Pages URL without writing to local storage.
 * Validates HTTPS, allowlist, traversal, size limits, Markdown/frontmatter, avatar safety,
 * and runs heuristic security scanning.
 *
 * @param {{
 *   url: string,
 *   lang?: string,
 *   uiLang?: string,
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 *   assetTimeoutMs?: number,
 * }} params
 * @param {object} [extraOpts]
 */
export async function preflightMarketUrl(params = {}, extraOpts = {}) {
  const internal = await preflightMarketUrlInternal(params, extraOpts);
  if (!internal.ok) {
    return {
      ok: false,
      code: internal.code,
      error: internal.error,
      blocked: internal.blocked,
      securityWarnings: internal.securityWarnings,
    };
  }
  return internal.preview;
}

/**
 * Import a card from an arbitrary validated GitHub / jsDelivr / GitHub Pages URL into
 * the local store with conflict handling, optional avatar saving, receipt recording
 * (`catalogId: 'url-import'`), and optional `bindNow`.
 *
 * @param {{
 *   url: string,
 *   lang?: string,
 *   uiLang?: string,
 *   expectedPreviewId?: string,
 *   conflictStrategy?: '' | 'copy' | 'overwrite_with_backup',
 *   copyId?: string,
 *   bindNow?: boolean,
 *   conversationId?: string,
 *   workspacePath?: string,
 *   allowRiskyImport?: boolean,
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchImpl?: typeof fetch,
 * }} params
 * @param {object} [extraOpts]
 */
export async function importMarketUrl(params = {}, extraOpts = {}) {
  const opts = { ...params, ...extraOpts };
  const internal = await preflightMarketUrlInternal(params, opts);
  if (!internal.ok) {
    return {
      ok: false,
      conflict: false,
      blocked: false,
      code: internal.code || 'ERR_IMPORT_FAILED',
      error: internal.error || 'URL preflight failed',
      securityWarnings: internal.securityWarnings || [],
    };
  }
  const preflight = internal.preview;
  const avatarBuffer = internal.avatarBuffer;
  if (params.expectedPreviewId && params.expectedPreviewId !== preflight.previewId) return previewChanged();

  if (preflight.blocked && !params.allowRiskyImport) {
    return {
      ok: false,
      conflict: false,
      blocked: true,
      code: 'ERR_SECURITY_BLOCKED',
      error: 'Import blocked due to high-severity security warnings detected in card content.',
      securityWarnings: preflight.securityWarnings,
    };
  }

  const target = resolveAdoptionTarget({
    baseId: preflight.id,
    sourceKey: preflight.sourceKey,
    remoteVersion: preflight.version,
    conflictStrategy: params.conflictStrategy || '',
    copyId: params.copyId || '',
    storeOpts: opts,
  });

  if (!target.ok) {
    return {
      ...target,
      blocked: false,
      securityWarnings: preflight.securityWarnings,
      sourceUrl: preflight.sourceUrl,
      lang: preflight.lang,
    };
  }

  const { action, targetId, needsBackup, receiptsDoc } = target;
  const existingTargetCard =
    action === 'update' || action === 'overwrite' ? getCard('character', targetId, opts) : null;
  const backup = needsBackup ? backupCard('character', targetId, opts) : null;

  let savedCard = saveCard(
    'character',
    {
      id: targetId,
      meta: {
        name: preflight.name,
        tagline: preflight.tagline,
        avatar: preflight.avatar && existingTargetCard?.avatar ? existingTargetCard.avatar : '',
        defaultMode: preflight.defaultMode,
        anchor: preflight.anchor,
        tags: preflight.tags,
      },
      body: preflight.body,
    },
    opts,
  );

  let avatarSaved = false;
  let avatarWarning = '';
  if (preflight.avatar && avatarBuffer) {
    try {
      const storedAvatar = saveAvatar(
        {
          kind: 'character',
          id: targetId,
          mimeType: preflight.avatar.mime,
          base64: avatarBuffer.toString('base64'),
        },
        opts,
      );
      savedCard = storedAvatar.card;
      avatarSaved = true;
    } catch (err) {
      avatarWarning = err?.message || 'Failed to save imported avatar locally';
    }
  }

  const receipt = {
    sourceKey: preflight.sourceKey,
    catalogId: 'url-import',
    version: preflight.version || '1.0.0',
    lang: preflight.lang,
    originalSha256: computeCardBodyHash(savedCard.body),
    originalCardSha256: installedCardHash(savedCard, opts),
    remoteSha256: preflight.rawSha256,
    adoptedAt: new Date().toISOString(),
  };
  receiptsDoc.receipts[targetId] = receipt;
  writeMarketReceipts(receiptsDoc, opts);

  const bindResult = applyOptionalBindNow({
    bindNow: Boolean(params.bindNow),
    localId: targetId,
    mode: savedCard.defaultMode || preflight.defaultMode,
    conversationId: params.conversationId,
    workspacePath: params.workspacePath,
    storeOpts: opts,
  });

  return {
    ok: true,
    action,
    conflict: false,
    blocked: false,
    securityWarnings: preflight.securityWarnings,
    localId: targetId,
    sourceUrl: preflight.sourceUrl,
    resolvedUrl: preflight.resolvedUrl,
    lang: preflight.lang,
    version: receipt.version,
    card: savedCard,
    avatarFile: savedCard.avatar || '',
    avatarSaved,
    avatarWarning,
    backup,
    receipt,
    ...bindResult,
  };
}

// ---------------------------------------------------------------------------
// Export / Community Contribution Bundle Builder
// ---------------------------------------------------------------------------

function detectLanguageFromText(text) {
  const sample = String(text || '');
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(sample)) return 'ja';
  if (/[\u4E00-\u9FFF]/.test(sample)) return 'zh-CN';
  return 'en';
}

function deriveSummaryFromBody(body, maxLen = 140) {
  const plain = String(body || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+>]\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Build a clean shareable Markdown & `SparkBubble/agy-soul-cards` submission bundle
 * (`pureMarkdown`, `suggestedFilename`, `metaJson`, `submitGuideUrl`) from a local card.
 *
 * @param {object} card Local card object from `getCard()`
 * @param {{
 *   lang?: string,
 *   category?: string,
 *   version?: string,
 *   license?: string,
 *   authorName?: string,
 *   authorGithub?: string,
 *   avatarCredit?: string,
 *   avatarCreditNote?: string,
 * }} [opts]
 */
export function buildMarketExportBundle(card, opts = {}) {
  if (!card || typeof card !== 'object' || !isValidId(card.id)) {
    throw makeMarketError('ERR_INVALID_CARD', 'buildMarketExportBundle requires a valid local card with an id', 400);
  }

  const kind = card.kind === 'user' ? 'user' : 'character';
  const lang =
    typeof opts.lang === 'string' && opts.lang.trim()
      ? normalizeMarketVariantLanguage(opts.lang) || 'en'
      : detectLanguageFromText(`${card.name || ''}\n${card.tagline || ''}\n${card.body || ''}`);

  let avatarFilename = '';
  if (typeof card.avatar === 'string' && isSafeAvatarFilename(card.avatar)) {
    const ext = path.extname(card.avatar).toLowerCase();
    if (ext) {
      avatarFilename = `avatar${ext}`;
    }
  }

  const nowIso = new Date().toISOString();
  const createdAt = typeof card.createdAt === 'string' && card.createdAt ? card.createdAt : nowIso;
  const updatedAt = typeof card.updatedAt === 'string' && card.updatedAt ? card.updatedAt : nowIso;
  const tags = Array.isArray(card.tags)
    ? card.tags.map((t) => String(t ?? '').trim()).filter(Boolean)
    : [];
  const defaultMode = card.defaultMode === 'immersive' ? 'immersive' : 'companion';

  const cleanMeta = {
    schemaVersion: 1,
    id: card.id,
    kind,
    name: typeof card.name === 'string' && card.name.trim() ? card.name.trim() : card.id,
    tagline: typeof card.tagline === 'string' ? card.tagline : '',
    avatar: avatarFilename,
    ...(kind === 'character'
      ? {
          defaultMode,
          anchor: typeof card.anchor === 'string' ? card.anchor : '',
        }
      : {}),
    tags,
    createdAt,
    updatedAt,
  };

  const fieldOrder = kind === 'character' ? CHARACTER_FIELD_ORDER : USER_FIELD_ORDER;
  const pureMarkdown = serializeYamlMd(cleanMeta, typeof card.body === 'string' ? card.body : '', fieldOrder);

  let category = '';
  if (typeof opts.category === 'string' && VALID_EXPORT_CATEGORIES.has(opts.category.trim().toLowerCase())) {
    category = opts.category.trim().toLowerCase();
  } else if (defaultMode === 'immersive') {
    category = 'immersive';
  } else {
    const matchedTag = tags.find((t) => VALID_EXPORT_CATEGORIES.has(t.toLowerCase()));
    category = matchedTag ? matchedTag.toLowerCase() : 'companion';
  }

  const authorGithub =
    typeof opts.authorGithub === 'string' && opts.authorGithub.trim()
      ? opts.authorGithub.trim().replace(/^@/, '')
      : 'your-github-handle';
  const authorName =
    typeof opts.authorName === 'string' && opts.authorName.trim() ? opts.authorName.trim() : 'Your Name';

  const summaryText =
    (typeof card.tagline === 'string' && card.tagline.trim()) || deriveSummaryFromBody(card.body);

  const meta = {
    schemaVersion: 1,
    id: card.id,
    kind,
    tier: 'community',
    featured: false,
    version: typeof opts.version === 'string' && opts.version.trim() ? opts.version.trim() : '1.0.0',
    category,
    defaultMode,
    languages: [lang],
    defaultLanguage: lang,
    author: {
      name: authorName,
      github: authorGithub,
      url: `https://github.com/${authorGithub}`,
    },
    avatar: avatarFilename
      ? {
          file: avatarFilename,
          credit:
            typeof opts.avatarCredit === 'string' && opts.avatarCredit.trim()
              ? opts.avatarCredit.trim()
              : 'Original / Author',
          creditNote: typeof opts.avatarCreditNote === 'string' ? opts.avatarCreditNote : '',
        }
      : null,
    license: typeof opts.license === 'string' && opts.license.trim() ? opts.license.trim() : 'MIT',
    tags,
    summary: {
      [lang]: summaryText,
    },
    createdAt,
    updatedAt,
  };

  return {
    id: card.id,
    kind,
    lang,
    suggestedFilename: `card.${lang}.md`,
    suggestedDirectory: `cards/${kind === 'user' ? 'users' : 'characters'}/${card.id}`,
    avatarFilename,
    pureMarkdown,
    meta,
    metaJson: `${JSON.stringify(meta, null, 2)}\n`,
    submitGuideUrl: SUBMIT_GUIDE_URL,
  };
}
