import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parsePluginManifest } from '../../../src/core/plugins/manifest.js';
import { validatePluginDocumentAssets, PLUGIN_DOCUMENT_MAX_SOURCE_BYTES, PLUGIN_DOCUMENT_MAX_CSS_BYTES } from '../../../src/core/plugins/documentContracts.js';
import { preparePluginPackage } from '../../plugin-dev/packageDirectory.js';
import { embedPluginAssetReferences } from '../../../src/core/plugins/packageAssets.js';
import { PLUGIN_MANIFEST_MAX_BYTES } from '../../../src/core/plugins/manifestSchema.js';
import { validatePluginPackage } from '../../../server/services/pluginPackageArchive.js';

const failure = (code) => ({ ok: false, code, error: 'Check the manifest, self-contained activate export and package assets.', execution: 'not-performed' });
export async function checkDocumentPlugin(directory) {
  try {
    const root = await fs.realpath(directory);
    const manifestStat = await fs.lstat(path.join(root, 'manifest.json'));
    if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > PLUGIN_MANIFEST_MAX_BYTES) return failure('PLUGIN_DEV_MANIFEST_INVALID');
    const manifest = parsePluginManifest(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
    const file = path.join(root, manifest.entry.client);
    for (let index = 1; index <= manifest.entry.client.split('/').length; index += 1) {
      const current = path.join(root, ...manifest.entry.client.split('/').slice(0, index));
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) return failure('PLUGIN_DEV_PATH_UNSAFE');
    }
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > PLUGIN_DOCUMENT_MAX_SOURCE_BYTES) return failure('PLUGIN_DOCUMENT_SOURCE_INVALID');
    const source = await fs.readFile(file, 'utf8');
    const cssPath = path.join(path.dirname(file), 'plugin.css');
    let css = '';
    try {
      const cssStat = await fs.lstat(cssPath);
      if (!cssStat.isFile() || cssStat.isSymbolicLink() || cssStat.size > PLUGIN_DOCUMENT_MAX_CSS_BYTES) return failure('PLUGIN_DOCUMENT_SOURCE_INVALID');
      css = await fs.readFile(cssPath, 'utf8');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    validatePluginDocumentAssets(source, css);
    const parser = "const vm=require('node:vm'),fs=require('node:fs');(async()=>{const m=new vm.SourceTextModule(fs.readFileSync(0,'utf8'));const dependencies=m.dependencySpecifiers;let exports=[];if(!dependencies.length){await m.link(()=>{throw new Error()});exports=Object.getOwnPropertyNames(m.namespace)}process.stdout.write(JSON.stringify({dependencies,exports}))})().catch(()=>{process.exitCode=1});";
    const syntax = spawnSync(process.execPath, ['--experimental-vm-modules', '-e', parser], { input: source, encoding: 'utf8', timeout: 5000 });
    if (syntax.status !== 0) return failure('PLUGIN_DEV_SOURCE_SYNTAX');
    const metadata = JSON.parse(syntax.stdout);
    if (metadata.dependencies.length || /\bimport\s*\(/.test(source)) return failure('PLUGIN_DEV_NOT_SELF_CONTAINED');
    // Inspect the namespace's export names without reading/evaluating export values.
    if (!metadata.exports.includes('activate')) {
      return failure('PLUGIN_DEV_ACTIVATE_MISSING');
    }
    const prepared = await preparePluginPackage(directory);
    const pack = await validatePluginPackage(prepared.buffer);
    return { ok: true, code: 'PLUGIN_DOCUMENT_CHECK_PASSED', plugin: { id: manifest.id, version: manifest.version },
      execution: 'not-performed', manifest, runtime: pack.descriptor.runtime, handler: pack.descriptor.handler, handlerSource: pack.handlerSource,
      assets: pack.assets, ...embedPluginAssetReferences(source, css, pack.assets, manifest.entry.client) };
  } catch (error) { return failure(error.code?.startsWith('PLUGIN_') ? error.code : 'PLUGIN_DEV_PACKAGE_INVALID'); }
}
