import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parsePluginManifest } from '../../src/core/plugins/manifest.js';
import { validatePluginPackage } from '../../server/services/pluginPackageArchive.js';
import { migratePluginPackageData } from '../../server/services/pluginPackageMigration.js';
import { PluginPackageError, PLUGIN_PACKAGE_MAX_BYTES } from '../../src/core/plugins/packageContracts.js';
import { PLUGIN_BUNDLE_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';
import { resolvePluginPackageDescriptor } from '../../src/core/plugins/packageDescriptor.js';
import { pluginAssetType } from '../../src/core/plugins/packageAssets.js';
import { PLUGIN_PACKAGE_MAX_FILES, PLUGIN_PACKAGE_MAX_UNPACKED_BYTES } from '../../src/core/plugins/packageContracts.js';

/** Ready built files only; no module execution, npm, cloning, build or archive dependency. */
export async function preparePluginPackage(directory) {
  const root = fs.realpathSync(directory); const entries = []; let total = 0;
  const read = (name, required = false) => {
    const filename = path.join(root, ...name.split('/'));
    for (let index = 1; index <= name.split('/').length; index += 1) {
      try { if (fs.lstatSync(path.join(root, ...name.split('/').slice(0, index))).isSymbolicLink()) throw new PluginPackageError('PLUGIN_PACKAGE_UNSAFE'); }
      catch (error) { if (error.code === 'ENOENT' && !required) return; throw error; }
    }
    const stat = fs.statSync(filename);
    if (!stat.isFile() || stat.size > PLUGIN_BUNDLE_MAX_BYTES) throw new PluginPackageError('PLUGIN_PACKAGE_LIMIT');
    total += stat.size;
    if (entries.length >= PLUGIN_PACKAGE_MAX_FILES || total > PLUGIN_PACKAGE_MAX_UNPACKED_BYTES) throw new PluginPackageError('PLUGIN_PACKAGE_LIMIT');
    entries.push([name, fs.readFileSync(filename)]);
  };
  read('manifest.json', true); const manifest = parsePluginManifest(entries[0][1].toString('utf8'));
  read(manifest.entry.client, true);
  for (const name of ['bookbound-package.json', path.posix.join(path.posix.dirname(manifest.entry.client), 'plugin.css'), 'README.md', 'LICENSE']) read(name);
  const descriptorEntry = entries.find(([name]) => name === 'bookbound-package.json');
  let legacy;
  if (descriptorEntry) try { legacy = JSON.parse(descriptorEntry[1].toString('utf8')); } catch { throw new PluginPackageError('PLUGIN_PACKAGE_INVALID'); }
  const metadata = resolvePluginPackageDescriptor(manifest, legacy);
  if (metadata.handler) read(metadata.handler, true);
  const walk = (name) => {
    const filename = path.join(root, ...name.split('/'));
    let stat;
    try { stat = fs.lstatSync(filename); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (stat.isSymbolicLink()) throw new PluginPackageError('PLUGIN_PACKAGE_UNSAFE');
    if (!stat.isDirectory()) {
      if (!pluginAssetType(name)) throw new PluginPackageError('PLUGIN_PACKAGE_INVALID');
      read(name, true); return;
    }
    for (const child of fs.readdirSync(filename).sort()) walk(`${name}/${child}`);
  };
  walk('dist/assets');
  const local = []; const central = []; let offset = 0;
  for (const [name, raw] of entries) {
    const filename = Buffer.from(name); const crc = zlib.crc32(raw); const compressed = zlib.deflateRawSync(raw);
    const bytes = compressed.length < raw.length ? compressed : raw; const method = bytes === raw ? 0 : 8;
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(method, 8); header.writeUInt32LE(crc, 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(raw.length, 22); header.writeUInt16LE(filename.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x800, 8); entry.writeUInt16LE(method, 10); entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(bytes.length, 20); entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(filename.length, 28); entry.writeUInt32LE(offset, 42);
    local.push(header, filename, bytes); central.push(entry, filename); offset += header.length + filename.length + bytes.length;
  }
  const directoryBytes = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directoryBytes.length, 12); end.writeUInt32LE(offset, 16);
  const buffer = Buffer.concat([...local, directoryBytes, end]);
  if (buffer.length > PLUGIN_PACKAGE_MAX_BYTES) throw new PluginPackageError('PLUGIN_PACKAGE_LIMIT');
  const { descriptor } = await validatePluginPackage(buffer);
  migratePluginPackageData({ schemaVersion: 1, revision: 0, values: {} }, 1, descriptor);
  return { buffer, manifest };
}

export async function packagePluginDirectory(directory, output) {
  const { buffer, manifest } = await preparePluginPackage(directory);
  // Exclusive write: never overwrite project sources, user data or an existing release package.
  fs.writeFileSync(path.resolve(output), buffer, { flag: 'wx' });
  return { ok: true, id: manifest.id, version: manifest.version, bytes: buffer.length, execution: 'not-performed' };
}
