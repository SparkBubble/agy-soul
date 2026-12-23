// Translate old catalog values on input. Never rewrite a user's files during
// an upgrade or a read. The original Markdown stays available for backups.
const retired = new Map([['companion', 'assistant'], ['immersive', 'creative']]);

export function catalogCategory(value) {
  const key = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return retired.get(key) || key || 'assistant';
}

export function catalogTags(tags) {
  return Array.isArray(tags)
    ? tags.map(tag => String(tag ?? '').trim()).filter(tag => tag && !retired.has(tag.toLowerCase()))
    : [];
}

export function currentCardFields(value) {
  if (!value || typeof value !== 'object') return value;
  const { mode, defaultMode, ...fields } = value;
  if (fields.category && retired.has(fields.category)) fields.category = catalogCategory(fields.category);
  if ((defaultMode !== undefined || mode !== undefined) && Array.isArray(fields.tags)) fields.tags = catalogTags(fields.tags);
  return fields;
}
