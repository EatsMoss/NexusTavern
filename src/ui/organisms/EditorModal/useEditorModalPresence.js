import { useEffect, useState } from 'react';

export const EDITOR_MODAL_EXIT_MS = 120;

/** Retain the last editor target only while its exit animation is visible. */
export function useEditorModalPresence(value, enabled = true) {
  const [retained, setRetained] = useState(value);
  if (value && retained !== value) setRetained(value);

  useEffect(() => {
    if (value || !retained) return undefined;
    if (!enabled) {
      setRetained(null);
      return undefined;
    }
    const timer = setTimeout(() => setRetained(null), EDITOR_MODAL_EXIT_MS);
    return () => clearTimeout(timer);
  }, [value, retained, enabled]);

  return value || (enabled ? retained : null);
}