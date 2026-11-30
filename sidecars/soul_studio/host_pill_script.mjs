import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST_PILL_PATH = path.join(__dirname, 'web', 'host_pill.js');

let cachedPillSource = null;

function safeJsonLiteral(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function readHostPillSource() {
  if (cachedPillSource === null) {
    cachedPillSource = fs.readFileSync(HOST_PILL_PATH, 'utf8');
  }
  return cachedPillSource;
}

/**
 * Build the classic-JS IIFE served at `GET /host/<capToken>/pill.js`.
 *
 * @param {{ bridgeOrigin?: string, capToken?: string, rpcToken?: string }} [params]
 * @returns {string}
 */
export function buildHostPillScript({ bridgeOrigin = '', capToken = '', rpcToken = '' } = {}) {
  const cfgLit = safeJsonLiteral({
    bridgeOrigin: String(bridgeOrigin || '').replace(/\/+$/, ''),
    capToken: String(capToken || ''),
    rpcToken: String(rpcToken || ''),
  });
  return `;window.__AGY_SOUL_PILL_CFG__=${cfgLit};\n${readHostPillSource()}`;
}
