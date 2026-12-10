const PREFIX = 'nexustavern_editor_width_v1:';

export function loadEditorModalWidth(key, storage) {
  if (!key) return null;
  try {
    const width = Number((storage ?? globalThis.localStorage)?.getItem(`${PREFIX}${key}`));
    return Number.isFinite(width) && width >= 600 ? Math.round(width) : null;
  } catch {
    return null;
  }
}

export function saveEditorModalWidth(key, width, storage) {
  if (!key) return;
  try {
    storage ??= globalThis.localStorage;
    if (width === null) storage?.removeItem(`${PREFIX}${key}`);
    else if (Number.isFinite(width) && width >= 600) {
      storage?.setItem(`${PREFIX}${key}`, String(Math.round(width)));
    }
  } catch {
    // Resizing remains available when browser storage is unavailable.
  }
}