import DOMPurify from 'dompurify';
import { apiFetchJson } from '../api/apiClient.js';
import bundled from './modelIconsBundled.json';

let snapshot = bundled.icons;
let started = false;
const listeners = new Set();
export const getModelIconSnapshot = () => snapshot;
export const getModelIconServerSnapshot = () => bundled.icons;
export const subscribeModelIcons = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

function applyCatalog(result) {
  if (!result?.icons || typeof result.icons !== 'object' || Array.isArray(result.icons)) return;
  const icons = {};
  for (const [key, raw] of Object.entries(result.icons).slice(0, 2000)) {
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(key) || typeof raw !== 'string' || raw.length > 128 * 1024) continue;
    const svg = DOMPurify.sanitize(raw, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['style', 'image', 'a', 'foreignObject'] });
    if (/<svg\b/.test(svg) && /<(?:path|rect|circle|ellipse|polygon|polyline|line|use)\b/.test(svg)) icons[key] = svg;
  }
  snapshot = { ...snapshot, ...icons };
  for (const listener of listeners) listener();
}

/** Called once after this tab has successfully authenticated with the server. */
export function startModelIconUpdates() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const request = async (refresh = false) => {
    try {
      applyCatalog(await apiFetchJson(`/api/system/model-icons${refresh ? '/refresh' : ''}`, {
        method: refresh ? 'POST' : 'GET', signal: AbortSignal.timeout(35_000),
      }));
    } catch { /* Bundled icons and the last accepted response remain available. */ }
  };
  void request().then(() => request(true));
}