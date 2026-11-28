/**
 * Sanitize a user-provided label into a safe cross-platform filename stem.
 */
export function sanitizeDownloadFilename(name = 'export', fallback = 'export') {
  return (
    String(name || fallback)
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim()
      .slice(0, 80) || fallback
  );
}

/**
 * Trigger a browser download of a JSON-serializable payload.
 */
export function downloadJsonFile(filename, payload) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const safeName = String(filename || 'export.json').endsWith('.json')
    ? String(filename)
    : `${filename}.json`;
  const jsonText =
    typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
