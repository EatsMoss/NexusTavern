import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parsePluginManifest } from '../../../src/core/plugins/manifest.js';
import { validatePluginDocumentAssets } from '../../../src/core/plugins/documentContracts.js';

const failure = (code) => ({ ok: false, code, error: 'Check the manifest, self-contained activate export and package assets.', execution: 'not-performed' });
export async function checkDocumentPlugin(directory) {
  try {
    const root = await fs.realpath(directory);
    const manifestStat = await fs.lstat(path.join(root, 'manifest.json'));
    if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 16 * 1024) return failure('PLUGIN_DEV_MANIFEST_INVALID');
    const manifest = parsePluginManifest(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
    const file = path.join(root, manifest.entry.client);
    for (let index = 1; index <= manifest.entry.client.split('/').length; index += 1) {
      const current = path.join(root, ...manifest.entry.client.split('/').slice(0, index));
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) return failure('PLUGIN_DEV_PATH_UNSAFE');
    }
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > 1024 * 1024) return failure('PLUGIN_DOCUMENT_SOURCE_INVALID');
    const source = await fs.readFile(file, 'utf8');
    const cssPath = path.join(path.dirname(file), 'plugin.css');
    let css = '';
    try {
      const cssStat = await fs.lstat(cssPath);
      if (!cssStat.isFile() || cssStat.isSymbolicLink() || cssStat.size > 128 * 1024) return failure('PLUGIN_DOCUMENT_SOURCE_INVALID');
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
    return { ok: true, code: 'PLUGIN_DOCUMENT_CHECK_PASSED', plugin: { id: manifest.id, version: manifest.version },
      execution: 'not-performed', manifest, source, css };
  } catch (error) { return failure(error.code?.startsWith('PLUGIN_') ? error.code : 'PLUGIN_DEV_PACKAGE_INVALID'); }
}
