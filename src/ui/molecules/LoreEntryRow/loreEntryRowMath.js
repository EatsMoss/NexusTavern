/**
 * Pure formatting helpers for `LoreEntryRow`.
 * Kept in plain `.js` so Node's native test runner can import without JSX transpilation.
 */

export function resolveLoreEntryDisplayTitle({
  title = '',
  keys = [],
  fallbackIndex = 0,
} = {}) {
  const cleanTitle = String(title || '').trim();
  if (cleanTitle) return { text: cleanTitle, fromKeys: false };

  const cleanKeys = (Array.isArray(keys) ? keys : [])
    .map((k) => String(k || '').trim())
    .filter(Boolean);
  if (cleanKeys.length > 0) {
    const head = cleanKeys.slice(0, 2).join(', ');
    const more = cleanKeys.length > 2 ? ` +${cleanKeys.length - 2}` : '';
    return { text: `${head}${more}`, fromKeys: true };
  }

  return { text: `Untitled Entry #${fallbackIndex + 1}`, fromKeys: true };
}

