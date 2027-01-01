import path from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';

export function resourceSizes(content) {
  const bytes = Buffer.from(content);
  return { raw: bytes.length, gzip: gzipSync(bytes).length, brotli: brotliCompressSync(bytes).length };
}

/** Follow static imports only; dynamic editors must not count as initial resources. */
export function staticChunkClosure(chunks, entries) {
  const visited = new Set();
  const visit = (name) => {
    if (visited.has(name) || !chunks[name]) return;
    visited.add(name);
    for (const imported of chunks[name].imports) visit(imported);
  };
  for (const name of entries) visit(name);
  return [...visited].sort();
}

export function collectBuildProfile(bundle, root) {
  const chunks = {};
  const assets = {};
  for (const [name, output] of Object.entries(bundle)) {
    if (output.type === 'chunk') {
      chunks[name] = {
        entry: output.isEntry, imports: output.imports, dynamicImports: output.dynamicImports,
        css: [...(output.viteMetadata?.importedCss || [])].sort(), sizes: resourceSizes(output.code),
        modules: Object.entries(output.modules).filter(([, info]) => info.renderedLength > 0)
          .map(([id, info]) => ({ id: path.relative(root, id).replaceAll('\\', '/'), bytes: info.renderedLength }))
          .sort((a, b) => b.bytes - a.bytes),
      };
    } else if (name.endsWith('.css')) assets[name] = resourceSizes(output.source);
  }
  const initialJs = staticChunkClosure(chunks, Object.keys(chunks).filter((name) => chunks[name].entry));
  const initialCss = [...new Set(initialJs.flatMap((name) => chunks[name].css))].sort();
  const total = (resources) => resources.reduce((sum, sizes) => ({
    raw: sum.raw + sizes.raw, gzip: sum.gzip + sizes.gzip, brotli: sum.brotli + sizes.brotli,
  }), { raw: 0, gzip: 0, brotli: 0 });
  return { initialJs, initialCss, initialSizes: {
    js: total(initialJs.map((name) => chunks[name].sizes)),
    css: total(initialCss.map((name) => assets[name]).filter(Boolean)),
  }, initialModules: [...new Set(initialJs.flatMap((name) => chunks[name].modules.map((module) => module.id)))].sort(), chunks, assets };
}