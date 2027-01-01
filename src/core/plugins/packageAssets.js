/** Passive package assets only. Never imports executable files or expands networking permissions. */
export const PLUGIN_ASSET_TYPES = Object.freeze({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  svg: 'image/svg+xml', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm',
  json: 'application/json', wasm: 'application/wasm', bin: 'application/octet-stream',
});
export function pluginAssetType(name) {
  if (typeof name !== 'string' || !/^dist\/assets\/[a-zA-Z0-9_./-]+$/.test(name)
    || name.split('/').some((part) => !part || part === '.' || part === '..' || part.endsWith('.')
      || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) return null;
  return PLUGIN_ASSET_TYPES[name.split('.').pop().toLowerCase()] ?? null;
}

/** Vite library builds inline imported assets; this map also supports explicit package-relative URLs. */
export function embedPluginAssetReferences(source, css, assets = {}, entry = 'dist/plugin.js') {
  const directory = entry.slice(0, entry.lastIndexOf('/') + 1);
  const replace = (text) => {
    for (const [name, url] of Object.entries(assets)) {
      const relative = name.startsWith(directory) ? name.slice(directory.length) : name;
      // Only quoted JS/CSS strings or CSS url() values, never arbitrary source text.
      const escaped = [name, `/${name}`, relative, `./${relative}`].map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      text = text.replace(new RegExp(`(["'\x60])(?:${escaped})\\1`, 'g'), (_match, quote) => `${quote}${url}${quote}`)
        .replace(new RegExp(`url\\(\\s*(?:${escaped})\\s*\\)`, 'g'), `url("${url}")`);
    }
    return text;
  };
  return { source: replace(source), css: replace(css) };
}