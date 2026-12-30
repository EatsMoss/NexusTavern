import zlib from 'node:zlib';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parsePluginManifest } from '../../src/core/plugins/manifest.js';
import { resolvePluginPackageDescriptor } from '../../src/core/plugins/packageDescriptor.js';
import { pluginAssetType } from '../../src/core/plugins/packageAssets.js';
import { validatePluginDocumentAssets } from '../../src/core/plugins/documentContracts.js';
import { PLUGIN_BUNDLE_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';
import { PluginPackageError, PLUGIN_PACKAGE_MAX_BYTES, PLUGIN_PACKAGE_MAX_UNPACKED_BYTES,
  PLUGIN_PACKAGE_MAX_FILES, PLUGIN_PACKAGE_RUNTIME_CAPABILITIES } from '../../src/core/plugins/packageContracts.js';

const fail = (code = 'PLUGIN_PACKAGE_UNSAFE') => { throw new PluginPackageError(code); };
const workerSourceLimit = PLUGIN_BUNDLE_MAX_BYTES;
const decoder = new TextDecoder('utf-8', { fatal: true });
const text = (buffer) => { try { return decoder.decode(buffer); } catch { fail('PLUGIN_PACKAGE_INVALID'); } };
const safePath = (value, directory = false) => {
  const name = directory ? value.slice(0, -1) : value;
  if (!name || name.length > 240 || !/^[a-zA-Z0-9_./-]+$/.test(name)
    || name.split('/').some((segment) => !segment || segment === '.' || segment === '..' || segment.endsWith('.')
      || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment))) fail();
  return name;
};

/** Ignore only validated timestamp/Unix identity metadata; never ZIP64 or path overrides. */
const validateExtra = (bytes, central = false) => {
  const seen = new Set(); let offset = 0;
  while (offset < bytes.length) {
    if (offset + 4 > bytes.length) fail();
    const tag = bytes.readUInt16LE(offset); const size = bytes.readUInt16LE(offset + 2); offset += 4;
    if (offset + size > bytes.length || seen.has(tag)) fail();
    seen.add(tag); const data = bytes.subarray(offset, offset + size); offset += size;
    if (tag === 0x5455) {
      if (!size || data[0] & ~7) fail();
      const expected = 1 + 4 * [1, 2, 4].filter((flag) => data[0] & flag).length;
      if (size !== expected && !(central && size === 5 && (data[0] & 1))) fail();
    } else if (tag === 0x7875) {
      if (size < 5 || data[0] !== 1 || data[1] < 1 || data[1] > 8) fail();
      const gidOffset = 2 + data[1]; const gidSize = data[gidOffset];
      if (!gidSize || gidSize > 8 || gidOffset + 1 + gidSize !== size) fail();
    } else fail();
  }
};

/** Strict ZIP subset plus ut/ux metadata. No extraction, ZIP64, links or path normalization. */
export function readPluginPackageZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) fail('PLUGIN_PACKAGE_INVALID');
  if (buffer.length > PLUGIN_PACKAGE_MAX_BYTES) fail('PLUGIN_PACKAGE_LIMIT');
  let end = -1;
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 65557); index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50 && index + 22 + buffer.readUInt16LE(index + 20) === buffer.length) { end = index; break; }
  }
  if (end < 0 || buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6)) fail();
  const count = buffer.readUInt16LE(end + 10); const size = buffer.readUInt32LE(end + 12); const offset = buffer.readUInt32LE(end + 16);
  if (!count || count > PLUGIN_PACKAGE_MAX_FILES || count !== buffer.readUInt16LE(end + 8)) fail('PLUGIN_PACKAGE_LIMIT');
  if (offset + size !== end) fail();
  const entries = new Map(); const names = new Set(); let pointer = offset; let total = 0; let localEnd = 0;
  for (let index = 0; index < count; index += 1) {
    if (pointer + 46 > end || buffer.readUInt32LE(pointer) !== 0x02014b50) fail();
    const flags = buffer.readUInt16LE(pointer + 8); const method = buffer.readUInt16LE(pointer + 10);
    const crc = buffer.readUInt32LE(pointer + 16); const compressed = buffer.readUInt32LE(pointer + 20);
    const unpacked = buffer.readUInt32LE(pointer + 24); const nameLength = buffer.readUInt16LE(pointer + 28);
    const extra = buffer.readUInt16LE(pointer + 30); const comment = buffer.readUInt16LE(pointer + 32);
    const local = buffer.readUInt32LE(pointer + 42); const attributes = buffer.readUInt32LE(pointer + 38);
    if ((flags & ~0x800) || ![0, 8].includes(method) || buffer.readUInt16LE(pointer + 34)
      || pointer + 46 + nameLength + extra + comment > end || ((attributes >>> 16) & 0xf000) === 0xa000) fail();
    validateExtra(buffer.subarray(pointer + 46 + nameLength, pointer + 46 + nameLength + extra), true);
    const rawName = buffer.subarray(pointer + 46, pointer + 46 + nameLength); const name = text(rawName);
    const directory = name.endsWith('/'); const normalized = safePath(name, directory).toLowerCase();
    if (names.has(normalized) || [...names].some((previous) => previous.startsWith(normalized + '/') && !directory)
      || [...entries.keys()].some((previous) => normalized.startsWith(previous.toLowerCase() + '/'))) fail();
    names.add(normalized);
    if (local !== localEnd || local + 30 > offset || buffer.readUInt32LE(local) !== 0x04034b50
      || buffer.readUInt16LE(local + 6) !== flags || buffer.readUInt16LE(local + 8) !== method
      || buffer.readUInt32LE(local + 14) !== crc || buffer.readUInt32LE(local + 18) !== compressed
      || buffer.readUInt32LE(local + 22) !== unpacked || buffer.readUInt16LE(local + 26) !== nameLength) fail();
    const localExtra = buffer.readUInt16LE(local + 28);
    const nameEnd = local + 30 + nameLength; const start = nameEnd + localExtra; const finish = start + compressed;
    if (finish > offset || !buffer.subarray(local + 30, nameEnd).equals(rawName)) fail();
    validateExtra(buffer.subarray(nameEnd, start));
    total += unpacked;
    if (total > PLUGIN_PACKAGE_MAX_UNPACKED_BYTES || unpacked > PLUGIN_BUNDLE_MAX_BYTES) fail('PLUGIN_PACKAGE_LIMIT');
    let content;
    try { if (method === 0) content = Buffer.from(buffer.subarray(start, finish));
      else { const result = zlib.inflateRawSync(buffer.subarray(start, finish), { maxOutputLength: Math.max(1, unpacked), info: true });
        if (result.engine.bytesWritten !== compressed) fail('PLUGIN_PACKAGE_INVALID'); content = result.buffer; } }
    catch { fail('PLUGIN_PACKAGE_INVALID'); }
    if (content.length !== unpacked || zlib.crc32(content) !== crc) fail('PLUGIN_PACKAGE_INVALID');
    if (directory) { if (content.length) fail(); } else entries.set(name, content);
    localEnd = finish; pointer += 46 + nameLength + extra + comment;
  }
  if (pointer !== end || localEnd !== offset) fail();
  return entries;
}

/** Parse/link in a bounded child process; never evaluate package code or read export values. */
export function inspectPluginEsm(source, signal) {
  const parser = "const vm=require('node:vm'),fs=require('node:fs');(async()=>{const m=new vm.SourceTextModule(fs.readFileSync(0,'utf8'));if(m.dependencySpecifiers.length)throw Error();await m.link(()=>{throw Error()});process.stdout.write(JSON.stringify(Object.getOwnPropertyNames(m.namespace)))})().catch(()=>{process.exitCode=1});";
  return new Promise((resolve, reject) => {
    let output = ''; let settled = false;
    const child = spawn(process.execPath, ['--experimental-vm-modules', '-e', parser], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const finish = (valid) => {
      if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); child.kill();
      if (signal?.aborted) reject(new PluginPackageError('PLUGIN_PACKAGE_CANCELLED'));
      else if (valid) resolve(); else reject(new PluginPackageError('PLUGIN_PACKAGE_SOURCE'));
    };
    const abort = () => finish(false); const timer = setTimeout(abort, 3000);
    signal?.addEventListener('abort', abort, { once: true });
    child.on('error', abort); child.stdin.on('error', abort);
    child.stdout.on('data', (chunk) => { output += chunk; if (output.length > 4096) finish(false); });
    child.on('close', (code) => { let exports = []; try { exports = JSON.parse(output); } catch { /* Invalid parser response. */ }
      finish(code === 0 && exports.includes('activate') && !/\bimport\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\r\n]*(?:\r?\n|$))\s*)*\(/.test(source)); });
    if (signal?.aborted) abort(); else child.stdin.end(source);
  });
}

export async function validatePluginPackage(buffer, signal) {
  signal?.throwIfAborted();
  const files = readPluginPackageZip(buffer);
  let manifest;
  try { manifest = parsePluginManifest(text(files.get('manifest.json'))); } catch { fail('PLUGIN_PACKAGE_INVALID'); }
  let legacy;
  if (files.has('bookbound-package.json')) {
    try { legacy = JSON.parse(text(files.get('bookbound-package.json'))); } catch { fail('PLUGIN_PACKAGE_INVALID'); }
  }
  const descriptor = resolvePluginPackageDescriptor(manifest, legacy);
  if (manifest.permissions.required.some((capability) => !PLUGIN_PACKAGE_RUNTIME_CAPABILITIES[descriptor.runtime].includes(capability))) fail('PLUGIN_PACKAGE_UNSUPPORTED');
  const cssName = path.posix.join(path.posix.dirname(manifest.entry.client), 'plugin.css');
  const allowed = new Set(['manifest.json', 'bookbound-package.json', manifest.entry.client, cssName, 'README.md', 'LICENSE']);
  if (descriptor.handler) allowed.add(descriptor.handler);
  const assets = {};
  for (const [name, bytes] of files) if (!allowed.has(name)) {
    const type = pluginAssetType(name);
    if (!type) fail('PLUGIN_PACKAGE_INVALID');
    if (bytes.length > PLUGIN_BUNDLE_MAX_BYTES) fail('PLUGIN_PACKAGE_LIMIT');
    assets[name] = `data:${type};base64,${bytes.toString('base64')}`;
  }
  if (!files.has(manifest.entry.client)) fail('PLUGIN_PACKAGE_INVALID');
  const source = text(files.get(manifest.entry.client)); const css = files.has(cssName) ? text(files.get(cssName)) : '';
  try { validatePluginDocumentAssets(source, css); } catch { fail('PLUGIN_PACKAGE_LIMIT'); }
  if (descriptor.runtime === 'worker' && (Buffer.byteLength(source) > workerSourceLimit || css)) fail('PLUGIN_PACKAGE_LIMIT');
  await inspectPluginEsm(source, signal);
  let handlerSource;
  if (descriptor.handler) {
    if (!files.has(descriptor.handler)) fail('PLUGIN_PACKAGE_INVALID');
    handlerSource = text(files.get(descriptor.handler));
    if (Buffer.byteLength(handlerSource) > workerSourceLimit) fail('PLUGIN_PACKAGE_LIMIT');
    await inspectPluginEsm(handlerSource, signal);
  }
  return { manifest, descriptor, source, css, ...(Object.keys(assets).length ? { assets } : {}), ...(handlerSource === undefined ? {} : { handlerSource }) };
}
