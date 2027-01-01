import fs from 'node:fs/promises';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { PLUGIN_API_VERSION } from '../../src/core/plugins/apiVersion.js';
import { getPluginCapabilityCatalog } from '../../src/core/plugins/capabilities.js';
import { PluginContractError } from '../../src/core/plugins/errors.js';
import { parsePluginManifest } from '../../src/core/plugins/manifest.js';
import { PLUGIN_MANIFEST_MAX_BYTES } from '../../src/core/plugins/manifestSchema.js';

const operations = Object.freeze({ 'context.chat.read': Object.freeze([
  'context.getSelectedChat', 'events.subscribeSelectedChat',
]) });
const definitions = Object.freeze({
  PLUGIN_DEV_DIRECTORY_INVALID: 'Supply an accessible local plugin directory.',
  PLUGIN_DEV_MANIFEST_UNAVAILABLE: 'The plugin directory must contain a readable regular manifest.json file.',
  PLUGIN_DEV_MANIFEST_TOO_LARGE: 'The manifest exceeds the experimental manifest byte limit.',
  PLUGIN_DEV_ENTRY_UNAVAILABLE: 'Build the declared client entry as a regular local .js or .mjs file.',
  PLUGIN_DEV_PATH_UNSAFE: 'Use regular local files and directories without symbolic links or junctions inside the plugin directory.',
  PLUGIN_DEV_REQUIRED_UNAVAILABLE: 'A required capability has no implemented operations in the current development host.',
  PLUGIN_DEV_CHECK_FAILED: 'The development check could not be completed.',
});

function failure(code, details = {}) {
  return { ok: false, code, error: definitions[code], ...details, execution: 'not-performed' };
}

/** Availability in the current trusted read-only dev preset, never actual grants or runtime authentication. */
export function getPluginDevCapabilityCatalog() {
  return getPluginCapabilityCatalog().map(({ id, scope }) => ({ id, scope,
    status: operations[id] ? 'experimental-implemented' : 'unavailable', operations: [...(operations[id] || [])] }));
}

function contained(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

async function inspectFile(root, relative, field, unavailable) {
  const segments = relative.split('/');
  let current = root;
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    let stat;
    try { stat = await fs.lstat(current); }
    catch { return { error: failure(unavailable, { field }) }; }
    if (stat.isSymbolicLink()) return { error: failure('PLUGIN_DEV_PATH_UNSAFE', { field }) };
    if (index < segments.length - 1 ? !stat.isDirectory() : !stat.isFile()) {
      return { error: failure(unavailable, { field }) };
    }
    let canonical;
    try { canonical = await fs.realpath(current); }
    catch { return { error: failure(unavailable, { field }) }; }
    if (!contained(root, canonical)) return { error: failure('PLUGIN_DEV_PATH_UNSAFE', { field }) };
  }
  return { file: current };
}

async function readManifest(file) {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return { error: failure('PLUGIN_DEV_MANIFEST_UNAVAILABLE', { field: 'manifest' }) };
    if (stat.size > PLUGIN_MANIFEST_MAX_BYTES) return { error: failure('PLUGIN_DEV_MANIFEST_TOO_LARGE', { field: 'manifest' }) };
    // Bound reads independently of the size check in case the file grows or returns short reads.
    const buffer = Buffer.alloc(PLUGIN_MANIFEST_MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > PLUGIN_MANIFEST_MAX_BYTES) return { error: failure('PLUGIN_DEV_MANIFEST_TOO_LARGE', { field: 'manifest' }) };
    try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, size)) }; }
    catch { return { error: new PluginContractError('PLUGIN_MANIFEST_INVALID').toJSON() }; }
  } finally { await handle.close(); }
}

/** Read-only local author check. Does not inspect/import entry source, install, grant or activate a plugin. */
export async function checkPluginDirectory(directory) {
  if (typeof directory !== 'string' || !directory.trim() || directory.includes('\0')) return failure('PLUGIN_DEV_DIRECTORY_INVALID');
  let root;
  try {
    const supplied = path.resolve(directory);
    const stat = await fs.lstat(supplied);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return failure('PLUGIN_DEV_DIRECTORY_INVALID');
    root = await fs.realpath(supplied);
  } catch { return failure('PLUGIN_DEV_DIRECTORY_INVALID'); }
  try {
    const source = await inspectFile(root, 'manifest.json', 'manifest', 'PLUGIN_DEV_MANIFEST_UNAVAILABLE');
    if (source.error) return source.error;
    let content;
    try { content = await readManifest(source.file); }
    catch { return failure('PLUGIN_DEV_MANIFEST_UNAVAILABLE', { field: 'manifest' }); }
    if (content.error) return { ...content.error, execution: 'not-performed' };
    let manifest;
    try { manifest = parsePluginManifest(content.text); }
    catch (error) {
      if (error instanceof PluginContractError) return { ...error.toJSON(), execution: 'not-performed' };
      return failure('PLUGIN_DEV_CHECK_FAILED');
    }
    const catalog = getPluginDevCapabilityCatalog();
    const capabilities = [...manifest.permissions.required, ...manifest.permissions.optional].map((id) => ({
      ...catalog.find((entry) => entry.id === id), required: manifest.permissions.required.includes(id),
    }));
    const unavailable = capabilities.filter((entry) => entry.required && entry.status === 'unavailable');
    if (unavailable.length) return failure('PLUGIN_DEV_REQUIRED_UNAVAILABLE', {
      field: 'permissions.required', capabilities: unavailable.map(({ id }) => id),
    });
    const entry = await inspectFile(root, manifest.entry.client, 'entry.client', 'PLUGIN_DEV_ENTRY_UNAVAILABLE');
    if (entry.error) return entry.error;
    return { ok: true, code: 'PLUGIN_DEV_CHECK_PASSED', plugin: { id: manifest.id, version: manifest.version },
      api: { ...PLUGIN_API_VERSION }, checks: { manifest: 'valid', entry: 'present-local-file' }, capabilities,
      warnings: capabilities.filter((value) => !value.required && value.status === 'unavailable').map(({ id }) => ({
        code: 'PLUGIN_DEV_OPTIONAL_UNAVAILABLE', capability: id,
      })), execution: 'not-performed' };
  } catch { return failure('PLUGIN_DEV_CHECK_FAILED'); }
}
