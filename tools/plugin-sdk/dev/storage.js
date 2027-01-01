import fs from 'node:fs/promises';
import path from 'node:path';
import { PluginExtensionError } from '../../../src/core/plugins/extensionErrors.js';
import { validatePluginStorageRecord, updatePluginStorageRecord, validatePluginStorageKey, PLUGIN_STORAGE_MAX_NAMESPACE_BYTES } from '../../../src/core/plugins/storageContracts.js';
import { withFileMutation } from '../../../server/utils/fileMutation.js';
import { createSafeFileWriter } from '../../../server/utils/safeWriteFile.js';
import writeFileAtomic from 'write-file-atomic';

/** Synthetic dev data only, explicit root. Reuses canonical serialization, backups and atomic writes. */
export function createPluginFixtureStorage(directory) {
  const fileFor = (id) => {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(id) || id.length > 128) {
      throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
    }
    return path.join(directory, id + '.json');
  };
  const readRecord = async (file) => {
    try {
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > PLUGIN_STORAGE_MAX_NAMESPACE_BYTES + 1) throw new PluginExtensionError('PLUGIN_STORAGE_INVALID');
      return validatePluginStorageRecord(JSON.parse(await fs.readFile(file, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') return { schemaVersion: 1, revision: 0, values: {} };
      throw new PluginExtensionError('PLUGIN_STORAGE_INVALID');
    }
  };
  return Object.freeze({
    async read(id, key, authorize = () => {}) {
      validatePluginStorageKey(key); const file = fileFor(id);
      return withFileMutation(file, async () => {
        const record = await readRecord(file); authorize();
        return { revision: record.revision, value: structuredClone(record.values[key] ?? null) };
      });
    },
    async write(id, key, value, revision, authorize = () => {}) {
      const file = fileFor(id);
      return withFileMutation(file, async () => {
        const record = await readRecord(file);
        const next = updatePluginStorageRecord(record, key, value, revision);
        await fs.mkdir(directory, { recursive: true }); authorize();
        const write = createSafeFileWriter({ atomicWrite(filename, data, options) {
          authorize(); return writeFileAtomic(filename, data, options);
        } });
        try { await write(file, JSON.stringify(next) + '\n'); }
        catch (error) {
          if (error?.name === 'PluginAccessError') throw error;
          throw new PluginExtensionError('PLUGIN_STORAGE_FAILED');
        }
        return { revision: next.revision, value: structuredClone(next.values[key]) };
      });
    },
  });
}
