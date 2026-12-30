import zlib from 'node:zlib';
import { buildZipBuffer } from '../server/utils/zipBuilder.js';

export const packageManifest = (options = {}) => ({ manifestVersion: 1, id: 'fixture.package', name: 'Fixture extension', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'plugin.js' }, permissions: { required: [], optional: [] }, ...options });

export function packageZip({ manifest = packageManifest(), source = 'export function activate() {}', descriptor,
  entries = [], compress = false } = {}) {
  return buildZipBuffer([{ fileName: 'manifest.json', buffer: JSON.stringify(manifest), compress },
    { fileName: manifest.entry.client, buffer: source, compress },
    ...(descriptor ? [{ fileName: 'bookbound-package.json', buffer: JSON.stringify(descriptor), compress }] : []), ...entries]);
}

/** Preserve paths verbatim for malicious ZIP and nested self-contained package fixtures. */
export function rawPackageZip(entries, extra = Buffer.alloc(0)) {
  const locals = []; const central = []; let offset = 0;
  for (const [name, value] of entries) {
    const bytes = Buffer.from(value); const filename = Buffer.from(name); const crc = zlib.crc32(bytes);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(bytes.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(filename.length, 26);
    const header = Buffer.alloc(46); header.writeUInt32LE(0x02014b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x800, 8); header.writeUInt32LE(crc, 16); header.writeUInt32LE(bytes.length, 20); header.writeUInt32LE(bytes.length, 24);
    header.writeUInt16LE(filename.length, 28); header.writeUInt32LE(offset, 42);
    local.writeUInt16LE(extra.length, 28); header.writeUInt16LE(extra.length, 30);
    locals.push(local, filename, extra, bytes); central.push(header, filename, extra); offset += local.length + filename.length + extra.length + bytes.length;
  }
  const directory = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
