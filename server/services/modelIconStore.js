import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import writeFileAtomic from 'write-file-atomic';
import { fileURLToPath } from 'node:url';
import { DEFAULT_USER_DIR } from '../utils/paths.js';
import { MAX_ICON_BYTES, validateModelIconSvg } from './modelIconValidation.js';

const bundledPath = fileURLToPath(new URL('../../src/core/models/modelIconsBundled.json', import.meta.url));
const prefix = 'https://unpkg.com/@lobehub/icons-static-svg@';

export function createModelIconStore({ cacheFile = path.join(DEFAULT_USER_DIR, '.nexustavern', 'model-icons.json'),
  fetchImpl = fetch, now = Date.now, checkIntervalMs = 60 * 60 * 1000, bundled } = {}) {
  let snapshot, loading, refreshing;
  let lastAttempt = -Infinity;
  const load = () => loading ||= (async () => {
    snapshot = bundled || JSON.parse(await fs.readFile(bundledPath, 'utf8'));
    try {
      const cached = JSON.parse(await fs.readFile(cacheFile, 'utf8'));
      if (!/^\d+\.\d+\.\d+$/.test(cached.version) || !cached.icons || Object.keys(cached.icons).length > 2000) throw new Error('Invalid cache');
      const icons = {}, hashes = {};
      for (const [key, svg] of Object.entries(cached.icons)) {
        if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(key)) throw new Error('Invalid icon key');
        icons[key] = validateModelIconSvg(svg);
        if (/^sha256-[A-Za-z0-9+/]{43}=$/.test(cached.hashes?.[key])) hashes[key] = cached.hashes[key];
      }
      snapshot = { version: cached.version, icons: { ...snapshot.icons, ...icons }, hashes: { ...snapshot.hashes, ...hashes } };
    } catch { /* Missing, corrupt or unreadable cache must never hide bundled icons. */ }
    return snapshot;
  })();

  async function read(url, signal, maxBytes) {
    const response = await fetchImpl(url, { signal, redirect: 'error' });
    if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) throw new Error('Icon source unavailable');
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxBytes) throw new Error('Icon response too large');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async function refresh() {
    await load();
    if (refreshing) return refreshing;
    if (now() - lastAttempt < checkIntervalMs) return snapshot;
    lastAttempt = now();
    refreshing = (async () => {
      try {
        const signal = AbortSignal.timeout(25_000);
        const pkg = JSON.parse(await read('https://registry.npmjs.org/@lobehub%2ficons-static-svg/latest', signal, 64 * 1024));
        if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error('Invalid package version');
        if (pkg.version === snapshot.version) return snapshot;
        const manifest = JSON.parse(await read(`${prefix}${pkg.version}/?meta`, signal, 1024 * 1024));
        if (manifest.version !== pkg.version || !Array.isArray(manifest.files)) throw new Error('Invalid icon manifest');
        const files = manifest.files.filter((file) => /^\/icons\/[a-z0-9][a-z0-9-]{0,79}\.svg$/.test(file.path) &&
          !/-(?:text|brand|brand-color)\.svg$/.test(file.path));
        if (!files.length || files.length > 2000) throw new Error('Invalid icon count');
        const next = { version: pkg.version, icons: { ...snapshot.icons }, hashes: { ...snapshot.hashes } };
        let cursor = 0;
        const worker = async () => {
          while (cursor < files.length) {
            const file = files[cursor++];
            const key = file.path.slice(7, -4);
            if (!/^sha256-[A-Za-z0-9+/]{43}=$/.test(file.integrity) || file.size > MAX_ICON_BYTES) throw new Error('Invalid icon integrity');
            if (snapshot.hashes[key] === file.integrity) continue;
            const raw = await read(`${prefix}${pkg.version}${file.path}`, signal, MAX_ICON_BYTES);
            if (`sha256-${createHash('sha256').update(raw).digest('base64')}` !== file.integrity) throw new Error('Icon integrity mismatch');
            next.icons[key] = validateModelIconSvg(raw);
            next.hashes[key] = file.integrity;
          }
        };
        // Wait for every worker even if one fails; never publish a partial catalog.
        const results = await Promise.allSettled(Array.from({ length: 6 }, worker));
        if (results.some((result) => result.status === 'rejected')) throw new Error('Icon update incomplete');
        await fs.mkdir(path.dirname(cacheFile), { recursive: true });
        await writeFileAtomic(cacheFile, JSON.stringify(next), { encoding: 'utf8' });
        snapshot = next;
      } catch { /* Keep the last working catalog on network, validation or disk failure. */ }
      return snapshot;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  return { getSnapshot: async () => { await load(); return snapshot; }, refresh };
}

export const modelIconStore = createModelIconStore();