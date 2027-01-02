import DOMPurify from 'dompurify';
import { apiFetchJson } from '../api/apiClient.js';

const BUNDLED_ICON_URLS = import.meta.glob('./modelIconsBundled.json', {
  query: '?url',
  import: 'default',
  eager: true,
});
const bundledIconsUrl = Object.values(BUNDLED_ICON_URLS)[0] || '';

let bundledIcons = {};
let remoteIcons = {};
let bundledLoaded = false;
let bundledPromise = null;
let snapshot = bundledIcons;
let started = false;
const listeners = new Set();

function emit() {
  for (const listener of listeners) listener();
}

function rebuildSnapshot() {
  snapshot = Object.keys(remoteIcons).length > 0
    ? { ...bundledIcons, ...remoteIcons }
    : bundledIcons;
}

if (import.meta.env.SSR && typeof process?.getBuiltinModule === 'function') {
  try {
    const fs = process.getBuiltinModule('node:fs');
    const path = process.getBuiltinModule('node:path');
    const { fileURLToPath } = process.getBuiltinModule('node:url');
    const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'modelIconsBundled.json');
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed?.icons && typeof parsed.icons === 'object') {
      bundledIcons = parsed.icons;
      bundledLoaded = true;
      snapshot = bundledIcons;
    }
  } catch { /* Fallback to empty catalog in SSR if unreadable. */ }
}

export function loadBundledModelIcons() {
  if (bundledLoaded) return Promise.resolve(snapshot);
  if (!bundledPromise) {
    bundledPromise = fetch(bundledIconsUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((parsed) => {
        const icons = parsed?.icons;
        if (icons && typeof icons === 'object') {
          bundledIcons = icons;
          bundledLoaded = true;
          rebuildSnapshot();
          emit();
        }
        return snapshot;
      })
      .catch(() => snapshot);
  }
  return bundledPromise;
}

export const getModelIconSnapshot = () => snapshot;
export const getModelIconServerSnapshot = () => snapshot;
export const subscribeModelIcons = (listener) => {
  listeners.add(listener);
  if (!bundledLoaded && typeof window !== 'undefined') {
    void loadBundledModelIcons();
  }
  return () => listeners.delete(listener);
};

function applyCatalog(result) {
  if (!result?.icons || typeof result.icons !== 'object' || Array.isArray(result.icons)) return;
  const icons = {};
  for (const [key, raw] of Object.entries(result.icons).slice(0, 2000)) {
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(key) || typeof raw !== 'string' || raw.length > 128 * 1024) continue;
    const svg = DOMPurify.sanitize(raw, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['style', 'image', 'a', 'foreignObject'] });
    if (/<svg\b/.test(svg) && /<(?:path|rect|circle|ellipse|polygon|polyline|line|use)\b/.test(svg)) icons[key] = svg;
  }
  remoteIcons = { ...remoteIcons, ...icons };
  rebuildSnapshot();
  emit();
}

/** Called once after this tab has successfully authenticated with the server. */
export function startModelIconUpdates() {
  if (started || typeof window === 'undefined') return;
  started = true;
  void loadBundledModelIcons();
  const request = async (refresh = false) => {
    try {
      applyCatalog(await apiFetchJson(`/api/system/model-icons${refresh ? '/refresh' : ''}`, {
        method: refresh ? 'POST' : 'GET', signal: AbortSignal.timeout(35_000),
      }));
    } catch { /* Bundled icons and the last accepted response remain available. */ }
  };
  void request().then(() => request(true));
}