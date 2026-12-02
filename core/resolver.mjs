import crypto from 'node:crypto';
import { normalizeLanguage, t } from './i18n.mjs';
import { findWorkspaceBindingEntry, normalizeWorkspacePath } from './paths.mjs';
import { getCard, getPair, readBindings } from './store.mjs';

const SOURCE_PRECEDENCE = {
  draft: 4,
  conversation: 3,
  workspace: 2,
  global: 1,
  none: 0,
};

function resolveTriStateField(key, convScope, convSource, wsScope, globalScope) {
  if (convScope && Object.prototype.hasOwnProperty.call(convScope, key) && convScope[key] !== undefined) {
    return { value: convScope[key], source: convSource };
  }
  if (wsScope && Object.prototype.hasOwnProperty.call(wsScope, key) && wsScope[key] !== undefined) {
    return { value: wsScope[key], source: 'workspace' };
  }
  if (globalScope && Object.prototype.hasOwnProperty.call(globalScope, key) && globalScope[key] !== undefined) {
    return { value: globalScope[key], source: globalScope[key] === null ? 'none' : 'global' };
  }
  return { value: null, source: 'none' };
}

/**
 * Compute the deterministic SHA-256 fingerprint for an active resolved configuration.
 * Intentionally excludes timestamps, turn counts, and temporal context so steady-state KV Cache stays intact.
 *
 * @param {{ active: boolean, mode: string, charId: string | null, charName: string, charBody: string, userId: string | null, userName: string, userBody: string, pairBody: string, memorySnapshotHash?: string }} payload
 * @returns {string}
 */
export function computeConfigHash(payload) {
  if (!payload?.active) return '';
  const canonical = {
    active: true,
    mode: payload.mode === 'immersive' ? 'immersive' : 'companion',
    charId: payload.charId ?? null,
    charName: String(payload.charName ?? ''),
    charBody: String(payload.charBody ?? ''),
    userId: payload.userId ?? null,
    userName: String(payload.userName ?? ''),
    userBody: String(payload.userBody ?? ''),
    pairBody: String(payload.pairBody ?? ''),
    memorySnapshotHash: String(payload.memorySnapshotHash ?? ''),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/**
 * Resolve effective persona configuration using 3-tier tri-state inheritance:
 *   conversations[convId] (or draftOverride when unbound) > workspaces[normalizedWorkspacePath] > global
 *
 * Tri-state rules:
 * - `undefined` (key omitted): inherit from parent scope
 * - `null`: explicitly force vanilla (or card defaultMode for `mode`)
 * - `string`: activate card ID (degrades to `null` + warning if card file is missing)
 *
 * @param {{ conversationId?: string, workspacePath?: string, bindings?: object | null, settings?: object | null, memorySnapshotHash?: string, draftOverride?: object | null, opts?: object }} [params]
 */
export function resolveEffectiveConfig({
  conversationId = '',
  workspacePath = '',
  bindings = null,
  settings = null,
  memorySnapshotHash = '',
  draftOverride = null,
  opts = {},
} = {}) {
  const lang = normalizeLanguage(settings?.language);
  const effectiveBindings = bindings ?? readBindings(opts);
  const convId = typeof conversationId === 'string' ? conversationId.trim() : '';
  const normalizedWs = normalizeWorkspacePath(workspacePath);

  const globalScope = effectiveBindings?.global ?? { characterId: null, userId: null, mode: null };
  const wsScope = normalizedWs
    ? findWorkspaceBindingEntry(effectiveBindings?.workspaces, normalizedWs)?.entry ?? null
    : null;
  const explicitConvScope = convId ? effectiveBindings?.conversations?.[convId] ?? null : null;
  const usingDraft = Boolean(
    !explicitConvScope &&
    draftOverride &&
    typeof draftOverride === 'object' &&
    !Array.isArray(draftOverride),
  );
  const convScope = usingDraft ? draftOverride : explicitConvScope;
  const convSourceLabel = usingDraft ? 'draft' : 'conversation';

  const charRes = resolveTriStateField('characterId', convScope, convSourceLabel, wsScope, globalScope);
  const userRes = resolveTriStateField('userId', convScope, convSourceLabel, wsScope, globalScope);
  const modeRes = resolveTriStateField('mode', convScope, convSourceLabel, wsScope, globalScope);

  const warnings = [];

  let character = null;
  let characterId = typeof charRes.value === 'string' && charRes.value ? charRes.value : null;
  if (characterId) {
    const loaded = getCard('character', characterId, opts);
    if (loaded) {
      character = loaded;
    } else {
      warnings.push({
        code: 'MISSING_CHARACTER_CARD',
        id: characterId,
        message: t('warn.missingCharacter', { id: characterId }, lang),
      });
      characterId = null;
    }
  }

  let user = null;
  let userId = typeof userRes.value === 'string' && userRes.value ? userRes.value : null;
  if (userId) {
    const loaded = getCard('user', userId, opts);
    if (loaded) {
      user = loaded;
    } else {
      warnings.push({
        code: 'MISSING_USER_CARD',
        id: userId,
        message: t('warn.missingUser', { id: userId }, lang),
      });
      userId = null;
    }
  }

  // Mode resolution:
  // - If no character card (user-only or vanilla): fixed 'companion'.
  // - Otherwise: explicit scope override ('companion'|'immersive') -> character.defaultMode -> 'companion'.
  let mode = 'companion';
  let modeSource = 'default';
  if (character) {
    if (modeRes.value === 'companion' || modeRes.value === 'immersive') {
      mode = modeRes.value;
      modeSource = modeRes.source;
    } else {
      mode = character.defaultMode === 'immersive' ? 'immersive' : 'companion';
      modeSource = 'card';
    }
  }

  // Load pair notes only when both character and user cards exist.
  const pair = character && user ? getPair(character.id, user.id, opts) : null;

  const paused = Boolean(explicitConvScope?.paused === true);
  const hasAnyCard = Boolean(character || user);
  const active = !paused && hasAnyCard;
  const isDraft = Boolean(
    usingDraft && (charRes.source === 'draft' || userRes.source === 'draft' || modeRes.source === 'draft'),
  );
  const draftToken = isDraft && typeof draftOverride?.token === 'string' ? draftOverride.token : '';

  // Summarize overall highest-precedence binding source for UI display.
  let source = 'none';
  if (hasAnyCard) {
    const activeSources = [];
    if (character) activeSources.push(charRes.source);
    if (user) activeSources.push(userRes.source);
    if (modeSource === 'draft') activeSources.push('draft');
    activeSources.sort((a, b) => (SOURCE_PRECEDENCE[b] || 0) - (SOURCE_PRECEDENCE[a] || 0));
    source = activeSources[0] || 'none';
  } else if (charRes.source === 'draft' || userRes.source === 'draft') {
    source = 'draft';
  } else if (charRes.source === 'conversation' || userRes.source === 'conversation') {
    source = 'conversation';
  } else if (charRes.source === 'workspace' || userRes.source === 'workspace') {
    source = 'workspace';
  }

  const hash = active
    ? computeConfigHash({
        active: true,
        mode,
        charId: character?.id ?? null,
        charName: character?.name ?? '',
        charBody: character?.body ?? '',
        userId: user?.id ?? null,
        userName: user?.name ?? '',
        userBody: user?.body ?? '',
        pairBody: pair?.body ?? '',
        memorySnapshotHash,
      })
    : '';

  return {
    active,
    paused,
    hash,
    conversationId: convId,
    workspacePath: normalizedWs,
    characterId: character?.id ?? null,
    userId: user?.id ?? null,
    mode,
    character,
    user,
    pair,
    source,
    sources: {
      character: charRes.source,
      user: userRes.source,
      mode: modeSource,
    },
    isDraft,
    draftToken,
    reanchorToken: Number.isInteger(explicitConvScope?.reanchorToken) ? explicitConvScope.reanchorToken : 0,
    warnings,
  };
}
